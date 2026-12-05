"""Where the runs are kept.

The simulation produced numbers and nothing durable held them. localStorage kept a
few hundred rows in one browser, which is fine for watching and useless for the
thing actually wanted here: comparing iterations. "Did memory help?" is a question
about two runs, and you cannot ask it of a store that only knows about the current
one.

    SQLite      no DATABASE_URL set. A file, locally, free, zero setup.
    Postgres    DATABASE_URL set. Durable on a platform.

That split is not a preference, it is a hard constraint. **A platform dyno has an
ephemeral filesystem**: the disk is thrown away on every restart, which happens on
deploy and at least once a day on its own. A SQLite file there would collect data
all afternoon and be gone by morning, silently, with nothing in the logs — the
worst possible failure for a store whose entire purpose is history. So on a
platform this needs a real database, and locally it must not need one.

Everything below is written against the small intersection of the two dialects —
no RETURNING, no ON CONFLICT, no arrays — because one schema that works in both is
worth more than either dialect's conveniences.
"""

import json
import os
import sqlite3
import threading
import time
import uuid

# psycopg is imported lazily and only when a DATABASE_URL exists, so the local
# SQLite path keeps working on a machine that has no Postgres driver installed and
# no reason to want one.
_pg = None

URL = os.environ.get("DATABASE_URL", "")
# Heroku hands out "postgres://", which psycopg dropped support for years ago in
# favour of "postgresql://". Nobody sets this by hand, so rewriting it is strictly
# better than telling the operator their platform gave them the wrong string.
if URL.startswith("postgres://"):
    URL = "postgresql://" + URL[len("postgres://"):]

SQLITE_PATH = os.environ.get("EDEN_DB", os.path.join(
    os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "habitat.db"))

# One row per generation per run, and a public URL can hold several runs at once,
# so an upper bound stops a stuck client filling the disk.
MAX_ROWS_PER_RUN = 5000

# ── schema ─────────────────────────────────────────────────────────────────
#
# Written to be queryable by somebody who did not build it, which mostly means
# naming things after what they are rather than after the variable they came from.
#
# `runs` is the unit of comparison. Every question worth asking here — did memory
# help, did a longer generation help, is this model better at planning — is a
# comparison BETWEEN runs, so the run has to be a first-class row carrying the
# configuration that produced it. Without net_shape and plan_model on the run,
# two rows of generations are incomparable and the table is just numbers.
#
# `planner_on` sits on every generation rather than on the run because it can be
# toggled with O mid-run, and a fitness from a planned generation and one from a
# reflex generation are not the same quantity. Anything that averages across them
# without filtering is wrong, and the column is what makes that filterable.
SCHEMA = [
    """
    CREATE TABLE IF NOT EXISTS runs (
      id            TEXT PRIMARY KEY,
      started_at    TIMESTAMP NOT NULL,
      last_seen_at  TIMESTAMP NOT NULL,
      client        TEXT,
      net_shape     TEXT,
      plan_model    TEXT,
      chat_model    TEXT,
      provider      TEXT,
      app_version   TEXT,
      inherit       TEXT,
      note          TEXT
    )
    """,
    """
    CREATE TABLE IF NOT EXISTS generations (
      run_id          TEXT NOT NULL,
      generation      INTEGER NOT NULL,
      t_seconds       INTEGER,
      agreement       REAL,
      best_agreement  REAL,
      fitness         INTEGER,
      best_fitness    INTEGER,
      stones          INTEGER,
      branches        INTEGER,
      shelter_done    INTEGER,
      lessons         INTEGER,
      planner_on      INTEGER,
      population      INTEGER,
      born            INTEGER,
      died            INTEGER,
      recorded_at     TIMESTAMP NOT NULL,
      PRIMARY KEY (run_id, generation)
    )
    """,
    # Lineage. A family tree is the point of procreation, and a tree is edges — so
    # each row names its own parents rather than the schema implying a shape.
    """
    CREATE TABLE IF NOT EXISTS creatures (
      run_id      TEXT NOT NULL,
      creature_id INTEGER NOT NULL,
      name        TEXT,
      parent_a    TEXT,
      parent_b    TEXT,
      born_gen    INTEGER,
      born_at     REAL,
      inherited   TEXT,
      recorded_at TIMESTAMP NOT NULL,
      PRIMARY KEY (run_id, creature_id)
    )
    """,
    """
    CREATE TABLE IF NOT EXISTS milestones (
      run_id       TEXT NOT NULL,
      kind         TEXT NOT NULL,
      detail       TEXT,
      generation   INTEGER,
      t_seconds    INTEGER,
      agreement    REAL,
      times        INTEGER,
      recorded_at  TIMESTAMP NOT NULL,
      PRIMARY KEY (run_id, kind)
    )
    """,
    # The experiment's own table. Whether listening to the voice left them better
    # off than their own judgement is the question this project was built to ask,
    # and it deserves a row of its own rather than being buried in a blob.
    """
    CREATE TABLE IF NOT EXISTS voice_records (
      run_id       TEXT NOT NULL,
      generation   INTEGER NOT NULL,
      creature     TEXT NOT NULL,
      voice_rate   REAL,
      own_rate     REAL,
      occasions    INTEGER,
      recorded_at  TIMESTAMP NOT NULL,
      PRIMARY KEY (run_id, generation, creature)
    )
    """,
    "CREATE INDEX IF NOT EXISTS gen_run ON generations (run_id, generation)",
    "CREATE INDEX IF NOT EXISTS gen_time ON generations (recorded_at)",
    "CREATE INDEX IF NOT EXISTS mile_run ON milestones (run_id)",
]

# ── columns added after a table already existed ────────────────────────────
#
# CREATE TABLE IF NOT EXISTS does not add columns. It silently does nothing when the
# table is there, so a schema change ships, works perfectly against a database that
# was created fresh, and fails on the only database that matters — the one with the
# history in it. That is not a hypothetical: adding `inherit` to runs and
# `population` to generations broke every write to Postgres with "column does not
# exist", while SQLite locally was fine because the file gets deleted between test
# runs.
#
# So every column added after the fact is declared here and reconciled against what
# the database actually has. Additive only: this never drops or retypes anything,
# because a migration that can destroy data is a migration nobody will run.
ADDED_COLUMNS = {
    "runs": [("inherit", "TEXT")],
    "generations": [("population", "INTEGER"), ("born", "INTEGER"),
                    ("died", "INTEGER"), ("raised", "INTEGER"),
                    ("meals", "INTEGER")],
}


class Store:
    """One connection, serialised. Writes here are rare and tiny.

    A lock rather than a pool because the write rate is a handful of rows a minute
    and the cost of getting pooling subtly wrong is far larger than the cost of
    serialising something this small. SQLite in particular will raise "database is
    locked" under a threaded server, which surfaces as random lost rows — the kind
    of bug that only appears once there is data worth losing.
    """

    def __init__(self):
        self.kind = "postgres" if URL else "sqlite"
        self.lock = threading.Lock()
        self.conn = None
        self.error = ""
        try:
            self._connect()
            self._migrate()
        except Exception as e:
            # A broken store must never take the simulation down with it. The
            # garden is the product; this is bookkeeping, and bookkeeping that can
            # halt the thing it is recording is worse than no bookkeeping.
            self.error = f"{type(e).__name__}: {e}"[:200]
            self.conn = None

    # ── plumbing ───────────────────────────────────────────────────────
    def _connect(self):
        global _pg
        if self.kind == "postgres":
            import psycopg                      # noqa: PLC0415 — deliberate
            _pg = psycopg
            self.conn = psycopg.connect(URL, autocommit=True)
        else:
            # check_same_thread=False because a threaded server answers requests on
            # whichever thread it likes; every write goes through self.lock anyway.
            self.conn = sqlite3.connect(SQLITE_PATH, check_same_thread=False)
            # WAL so a reader (a report) never blocks a writer (a live run).
            self.conn.execute("PRAGMA journal_mode=WAL")
            self.conn.execute("PRAGMA synchronous=NORMAL")

    def _sql(self, q):
        """SQLite wants ?, Postgres wants %s. One dialect in the source.

        The subtlety that crashed the app: psycopg scans for % as a placeholder
        marker, so a literal percent in the SQL is a syntax error. LIKE '%SHELTER%'
        became "only '%s', '%b', '%t' are allowed as placeholders, got '%S'" — and
        SQLite, which has no such rule, ran the identical statement happily. A
        dialect difference that only one dialect can see.

        So literal % is doubled FIRST, then ? becomes %s. Doing it the other way
        round would double the placeholders we had just written.
        """
        if self.kind == "sqlite":
            return q
        return q.replace("%", "%%").replace("?", "%s")

    def _columns(self, table):
        """What columns this table actually has, right now."""
        if self.kind == "sqlite":
            cur = self.conn.cursor()
            cur.execute(f"PRAGMA table_info({table})")
            return {r[1] for r in cur.fetchall()}
        cur = self.conn.cursor()
        cur.execute("SELECT column_name FROM information_schema.columns"
                    " WHERE table_name = %s", (table,))
        return {r[0] for r in cur.fetchall()}

    def _migrate(self):
        with self.lock:
            cur = self.conn.cursor()
            for stmt in SCHEMA:
                cur.execute(stmt)
            # Reconcile columns added after a table already existed. Checked against
            # the live schema rather than using ALTER ... ADD COLUMN IF NOT EXISTS,
            # because SQLite has no such clause — and one code path that works on
            # both is worth more than two that each work on one.
            for table, cols in ADDED_COLUMNS.items():
                have = self._columns(table)
                for name, decl in cols:
                    if name in have:
                        continue
                    cur.execute(f"ALTER TABLE {table} ADD COLUMN {name} {decl}")
                    print(f"[store] added {table}.{name}", flush=True)
            if self.kind == "sqlite":
                self.conn.commit()

    def _run(self, cur, q, args):
        """Execute, passing no parameter sequence when there are no parameters.

        psycopg only scans the statement for placeholders when params are supplied,
        so a statement with none is safest sent with none — belt as well as braces
        alongside the escaping in _sql.
        """
        if args:
            cur.execute(self._sql(q), args)
        else:
            # Still escaped: a literal % is invalid to psycopg's parser regardless.
            cur.execute(self._sql(q))

    def ok(self):
        return self.conn is not None

    def execute(self, q, args=()):
        if not self.conn:
            return None
        with self.lock:
            cur = self.conn.cursor()
            self._run(cur, q, args)
            if self.kind == "sqlite":
                self.conn.commit()
            return cur

    def query(self, q, args=()):
        """Rows as dicts, so a caller never depends on column order."""
        if not self.conn:
            return []
        with self.lock:
            cur = self.conn.cursor()
            self._run(cur, q, args)
            cols = [d[0] for d in cur.description]
            return [dict(zip(cols, r)) for r in cur.fetchall()]

    # ── writing ────────────────────────────────────────────────────────
    def start_run(self, meta):
        """Create or touch a run, and return its id.

        The client supplies the id so that a reload does not fork one run into two.
        It is validated rather than trusted: a client-supplied primary key is a
        place where a stray string becomes a permanent row.
        """
        rid = str(meta.get("run") or "")[:64]
        if not rid or not all(c.isalnum() or c in "-_" for c in rid):
            rid = uuid.uuid4().hex
        now = _now()
        existing = self.query("SELECT id FROM runs WHERE id = ?", (rid,))
        if existing:
            self.execute("UPDATE runs SET last_seen_at = ? WHERE id = ?", (now, rid))
            return rid
        self.execute(
            "INSERT INTO runs (id, started_at, last_seen_at, client, net_shape,"
            " plan_model, chat_model, provider, app_version, inherit, note)"
            " VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
            (rid, now, now, str(meta.get("client") or "")[:64],
             str(meta.get("shape") or "")[:32],
             str(meta.get("planModel") or "")[:64],
             str(meta.get("chatModel") or "")[:64],
             str(meta.get("provider") or "")[:32],
             str(meta.get("version") or "")[:40],
             str(meta.get("inherit") or "")[:16],
             str(meta.get("note") or "")[:280]))
        return rid

    def put_generations(self, rid, rows):
        """Idempotent per (run, generation), so a client may safely resend."""
        n = 0
        have = self.query("SELECT COUNT(*) AS c FROM generations WHERE run_id = ?",
                          (rid,))
        count = (have[0]["c"] if have else 0) or 0
        for r in rows:
            if count + n >= MAX_ROWS_PER_RUN:
                break
            g = _int(r.get("g"))
            if g is None:
                continue
            # Delete-then-insert rather than an upsert: ON CONFLICT and MERGE differ
            # between the two dialects, and this is two statements on a table with a
            # primary key rather than a clever one that only works in one of them.
            self.execute("DELETE FROM generations WHERE run_id = ? AND generation = ?",
                         (rid, g))
            self.execute(
                "INSERT INTO generations (run_id, generation, t_seconds, agreement,"
                " best_agreement, fitness, best_fitness, stones, branches,"
                " shelter_done, lessons, planner_on, population, born, died,"
                " raised, meals, recorded_at)"
                " VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
                (rid, g, _int(r.get("t")), _float(r.get("ag")), _float(r.get("best")),
                 _int(r.get("fit")), _int(r.get("bf")), _int(r.get("st")),
                 _int(r.get("br")), _int(r.get("done")), _int(r.get("tau")),
                 _int(r.get("planned")), _int(r.get("population")),
                 _int(r.get("born")), _int(r.get("died")),
                 _int(r.get("raised")), _int(r.get("meals")), _now()))
            n += 1
        return n

    def put_milestones(self, rid, rows):
        n = 0
        for m in rows:
            kind = str(m.get("kind") or "")[:80]
            if not kind:
                continue
            self.execute("DELETE FROM milestones WHERE run_id = ? AND kind = ?",
                         (rid, kind))
            self.execute(
                "INSERT INTO milestones (run_id, kind, detail, generation,"
                " t_seconds, agreement, times, recorded_at)"
                " VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
                (rid, kind, str(m.get("detail") or "")[:280], _int(m.get("g")),
                 _int(m.get("t")), _float(m.get("ag")), _int(m.get("n")) or 1,
                 _now()))
            n += 1
        return n

    def put_creatures(self, rid, rows):
        """One row per creature ever born in this run. Idempotent per id."""
        n = 0
        for c in rows:
            cid = _int(c.get("id"))
            if cid is None:
                continue
            self.execute("DELETE FROM creatures WHERE run_id = ? AND creature_id = ?",
                         (rid, cid))
            self.execute(
                "INSERT INTO creatures (run_id, creature_id, name, parent_a,"
                " parent_b, born_gen, born_at, inherited, recorded_at)"
                " VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
                (rid, cid, str(c.get("name") or "")[:40],
                 str(c.get("parentA") or "")[:40] or None,
                 str(c.get("parentB") or "")[:40] or None,
                 _int(c.get("bornGen")), _float(c.get("bornAt")),
                 str(c.get("inherited") or "")[:16], _now()))
            n += 1
        return n

    def creatures(self, rid):
        return self.query(
            "SELECT creature_id, name, parent_a, parent_b, born_gen, inherited"
            " FROM creatures WHERE run_id = ? ORDER BY born_gen, creature_id",
            (rid,))

    def put_voice(self, rid, rows):
        n = 0
        for v in rows:
            g, who = _int(v.get("g")), str(v.get("creature") or "")[:32]
            if g is None or not who:
                continue
            self.execute("DELETE FROM voice_records WHERE run_id = ? AND"
                         " generation = ? AND creature = ?", (rid, g, who))
            self.execute(
                "INSERT INTO voice_records (run_id, generation, creature,"
                " voice_rate, own_rate, occasions, recorded_at)"
                " VALUES (?, ?, ?, ?, ?, ?, ?)",
                (rid, g, who, _float(v.get("voice")), _float(v.get("own")),
                 _int(v.get("n")), _now()))
            n += 1
        return n

    # ── reading ────────────────────────────────────────────────────────
    def runs(self, limit=40):
        return self.query(
            "SELECT r.id, r.started_at, r.last_seen_at, r.net_shape, r.plan_model,"
            " r.note,"
            " (SELECT COUNT(*) FROM generations g WHERE g.run_id = r.id) AS gens,"
            " (SELECT MAX(best_agreement) FROM generations g WHERE g.run_id = r.id)"
            "   AS best_agreement,"
            " (SELECT MAX(shelter_done) FROM generations g WHERE g.run_id = r.id)"
            "   AS ever_sheltered,"
            " (SELECT MIN(generation) FROM milestones m WHERE m.run_id = r.id"
            "   AND m.kind LIKE '%SHELTER%') AS shelter_at_gen"
            " , r.inherit,"
            " (SELECT COUNT(*) FROM creatures c WHERE c.run_id = r.id) AS born,"
            " (SELECT MAX(population) FROM generations g WHERE g.run_id = r.id)"
            "   AS peak_population"
            " FROM runs r ORDER BY r.started_at DESC LIMIT ?", (limit,))

    def series(self, rid):
        return self.query(
            "SELECT generation, t_seconds, agreement, best_agreement, fitness,"
            " stones, branches, shelter_done, lessons, planner_on,"
            " population, born, died, raised, meals"
            " FROM generations WHERE run_id = ? ORDER BY generation", (rid,))

    def voice(self, rid):
        """The experiment's rows, averaged per generation across creatures.

        Averaged because the chart asks one question per generation — was listening
        worth it — and the two creatures keep separate books. Where they disagree
        the mean is the honest summary, and the table view still carries both.
        """
        return self.query(
            "SELECT generation, AVG(voice_rate) AS voice_rate,"
            " AVG(own_rate) AS own_rate, SUM(occasions) AS occasions"
            " FROM voice_records WHERE run_id = ?"
            " GROUP BY generation ORDER BY generation", (rid,))

    def milestones(self, rid=None):
        if rid:
            return self.query("SELECT * FROM milestones WHERE run_id = ?"
                              " ORDER BY generation", (rid,))
        return self.query("SELECT * FROM milestones ORDER BY recorded_at DESC"
                          " LIMIT 200")

    def totals(self):
        """The one-line answer to "what is in here"."""
        q = lambda s, a=(): (self.query(s, a) or [{}])[0]      # noqa: E731
        return {
            "backend": self.kind,
            "where": SQLITE_PATH if self.kind == "sqlite" else "postgres",
            "ephemeral": self.kind == "sqlite" and bool(os.environ.get("PORT")),
            "runs": q("SELECT COUNT(*) AS c FROM runs").get("c", 0),
            "generations": q("SELECT COUNT(*) AS c FROM generations").get("c", 0),
            "milestones": q("SELECT COUNT(*) AS c FROM milestones").get("c", 0),
            "best_agreement": q("SELECT MAX(best_agreement) AS m FROM generations")
                               .get("m"),
            "shelters_built": q("SELECT COUNT(DISTINCT run_id) AS c FROM milestones"
                                " WHERE kind LIKE '%SHELTER%'").get("c", 0),
            "error": self.error,
        }


def _now():
    return time.strftime("%Y-%m-%d %H:%M:%S")


def _int(v):
    try:
        return None if v is None or v == "" else int(v)
    except (TypeError, ValueError):
        return None


def _float(v):
    try:
        return None if v is None or v == "" else float(v)
    except (TypeError, ValueError):
        return None


STORE = Store()
