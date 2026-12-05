"""Does the store keep what it was given, and keep it comparably?

The point of a database here is not storage, it is COMPARISON — "did memory help?"
is a question about two runs, and a store that cannot be trusted to keep them
distinct and idempotent cannot answer it. Three properties matter more than the
rest, and all three are easy to get wrong in ways that look fine:

  idempotence   a client resends on every sync, because the alternative is losing
                rows to a dropped response. If resending duplicates rows, every
                average computed later is silently wrong.
  run identity  a reload must continue a run and a reset must start a new one. Get
                that backwards and two configurations end up averaged into one
                series, which is precisely the comparison being sought.
  isolation     one run's rows must never leak into another's series.
"""
import importlib.util
import os
import sys
import tempfile

DB = os.path.join(tempfile.mkdtemp(), "t.db")
os.environ["EDEN_DB"] = DB
os.environ.pop("DATABASE_URL", None)

HERE = os.path.dirname(os.path.abspath(__file__))
spec = importlib.util.spec_from_file_location(
    "store", os.path.join(HERE, "..", "server", "store.py"))
store = importlib.util.module_from_spec(spec)
sys.modules["store"] = store
spec.loader.exec_module(store)
S = store.STORE

passed = failed = 0


def ok(name, cond):
    global passed, failed
    if cond:
        passed += 1
        print(f"    ok    {name}")
    else:
        failed += 1
        print(f"    FAIL  {name}")


def _fails_plain():
    """True when a bare json.dumps rejects a datetime — i.e. default=str is needed.

    Asserted rather than assumed, because the whole fix rests on it: if a future
    Python encoded datetimes natively, default=str would be harmless but this test
    would be meaningless and should say so.
    """
    import datetime as _dt
    import json as _j
    try:
        _j.dumps({"v": _dt.datetime.now()})
        return False
    except TypeError:
        return True


def rows(n, first=1, ag=0.3, step=0.0):
    return [{"g": g, "t": g * 150, "ag": ag + (g - first) * step, "best": ag,
             "fit": 100 + g, "bf": 200, "st": 0, "br": 0, "done": 0,
             "tau": g * 100, "planned": 1} for g in range(first, first + n)]


print("\n  IT OPENS AT ALL\n")
ok("the store connected", S.ok())
ok("with no error", S.error == "")
ok("and chose sqlite with no DATABASE_URL", S.kind == "sqlite")
ok("the file was actually created", os.path.exists(DB))

print("\n  A RESEND MUST NOT DUPLICATE\n")
r1 = S.start_run({"run": "alpha", "shape": "915x32x12", "note": "with memory"})
ok("a run gets an id", r1 == "alpha")
S.put_generations(r1, rows(10))
ok("ten rows landed", len(S.series(r1)) == 10)
# The client resends its tail on every sync, so this is the normal case and not an
# edge case. Duplicates here would corrupt every later average invisibly.
S.put_generations(r1, rows(10))
ok("resending the same ten changes nothing", len(S.series(r1)) == 10)
S.put_generations(r1, rows(5, first=8))       # overlapping tail
ok("an overlapping resend still leaves no duplicates", len(S.series(r1)) == 12)
ok("and the series stays ordered",
   [r["generation"] for r in S.series(r1)] == list(range(1, 13)))

print("\n  RUNS STAY SEPARATE\n")
r2 = S.start_run({"run": "beta", "shape": "883x32x12", "note": "before memory"})
S.put_generations(r2, rows(6, ag=0.2))
ok("the second run has only its own rows", len(S.series(r2)) == 6)
ok("and the first run is untouched", len(S.series(r1)) == 12)
# Touching an existing run must not create a second one — this is what a reload does.
before = len(S.runs())
S.start_run({"run": "alpha"})
ok("re-opening a run does not create another", len(S.runs()) == before)

print("\n  A CLIENT-SUPPLIED KEY IS NOT TRUSTED\n")
bad = S.start_run({"run": "../../etc/passwd"})
ok("a path-like id is replaced, not stored", bad != "../../etc/passwd")
ok("and the replacement is usable", len(bad) > 8)
blank = S.start_run({"run": ""})
ok("an empty id gets generated instead", len(blank) > 8)
longish = S.start_run({"run": "x" * 500})
ok("an absurd id does not land verbatim", len(longish) <= 64)

print("\n  MILESTONES ARE ONE ROW PER KIND PER RUN\n")
S.put_milestones(r1, [{"kind": "SHELTER COMPLETE", "detail": "3+6", "g": 8,
                       "t": 1200, "ag": 0.46, "n": 1}])
S.put_milestones(r1, [{"kind": "SHELTER COMPLETE", "detail": "3+6", "g": 8,
                       "t": 1200, "ag": 0.46, "n": 3}])
ms = S.milestones(r1)
ok("a repeated milestone stays one row", len(ms) == 1)
ok("the generation it first happened is kept", ms[0]["generation"] == 8)
# The same milestone in a different run is a different fact.
S.put_milestones(r2, [{"kind": "SHELTER COMPLETE", "g": 40, "t": 9, "ag": 0.2,
                       "n": 1}])
ok("the same kind in another run is its own row", len(S.milestones(r2)) == 1)
ok("and does not disturb the first", S.milestones(r1)[0]["generation"] == 8)

print("\n  THE COMPARISON VIEW ANSWERS THE QUESTION\n")
listing = {r["id"]: r for r in S.runs()}
ok("both runs are listed", "alpha" in listing and "beta" in listing)
ok("each carries its own configuration",
   listing["alpha"]["net_shape"] == "915x32x12"
   and listing["beta"]["net_shape"] == "883x32x12")
ok("generation counts are per run",
   listing["alpha"]["gens"] == 12 and listing["beta"]["gens"] == 6)
ok("the generation a shelter was first finished is queryable",
   listing["alpha"]["shelter_at_gen"] == 8)
# This is the whole product: two configurations, side by side, with the outcome.
ok("best agreement is per run and comparable",
   listing["alpha"]["best_agreement"] != listing["beta"]["best_agreement"])

print("\n  THE EXPERIMENT GETS ITS OWN TABLE\n")
S.put_voice(r1, [{"g": 9, "creature": "Atlas", "voice": 0.011, "own": 0.018, "n": 6}])
S.put_voice(r1, [{"g": 9, "creature": "Nova", "voice": 0.020, "own": 0.009, "n": 5}])
S.put_voice(r1, [{"g": 9, "creature": "Atlas", "voice": 0.012, "own": 0.018, "n": 7}])
v = S.query("SELECT * FROM voice_records WHERE run_id = ? ORDER BY creature",
            (r1,))
ok("one row per creature per generation", len(v) == 2)
ok("and a resend updates rather than duplicates",
   [x for x in v if x["creature"] == "Atlas"][0]["occasions"] == 7)
ok("the two creatures can disagree about the voice",
   v[0]["voice_rate"] != v[1]["voice_rate"])

print("\n  BAD INPUT IS DROPPED, NOT STORED\n")
n = len(S.series(r1))
S.put_generations(r1, [{"t": 1}, {"g": None}, {"g": "not a number"}])
ok("rows with no usable generation are skipped", len(S.series(r1)) == n)
S.put_generations(r1, [{"g": 99, "ag": "wat", "fit": "nope", "t": "later"}])
ok("unparseable values become null rather than failing the row",
   len(S.series(r1)) == n + 1)
row99 = [r for r in S.series(r1) if r["generation"] == 99][0]
ok("and that null is really null", row99["agreement"] is None)
S.put_milestones(r1, [{"kind": ""}])
ok("a milestone with no kind is skipped", len(S.milestones(r1)) == 1)

print("\n  TOTALS DESCRIBE WHAT IS THERE\n")
t = S.totals()
ok("the backend is reported", t["backend"] == "sqlite")
ok("runs are counted", t["runs"] >= 2)
ok("generations are counted", t["generations"] >= 18)
ok("shelters built counts distinct runs", t["shelters_built"] == 2)
# The single most expensive thing to learn the hard way about this deployment.
os.environ["PORT"] = "1234"
ok("sqlite on a platform is flagged ephemeral", S.totals()["ephemeral"] is True)
del os.environ["PORT"]
ok("and not flagged locally", S.totals()["ephemeral"] is False)

print("\n  THE DIALECT TRANSLATION, WHICH CRASHED PRODUCTION\n")
# The bug: psycopg scans for % as a placeholder marker, so LIKE '%SHELTER%' is a
# syntax error to it — "only '%s', '%b', '%t' are allowed as placeholders, got
# '%S'" — while SQLite ran the identical statement happily. A dialect difference
# only one dialect can see, which is exactly what a single-backend test suite
# cannot catch. These assertions test the translation itself, so the Postgres path
# is covered without needing a Postgres to point at.
_was = S.kind
like = "SELECT * FROM milestones WHERE kind LIKE '%SHELTER%' AND run_id = ?"
S.kind = "sqlite"
ok("sqlite is left exactly as written", S._sql(like) == like)
S.kind = "postgres"
pg = S._sql(like)
ok("postgres gets %s placeholders", "run_id = %s" in pg)
ok("and literal percents are doubled", "'%%SHELTER%%'" in pg)
ok("no single % survives outside a placeholder",
   "%S'" not in pg.replace("%%", ""))
# Order matters: doubling after substitution would corrupt the placeholders.
ok("placeholders are not themselves doubled", "%%s" not in pg)
plain = S._sql("SELECT 1 FROM runs")
ok("a statement with neither is unchanged", plain == "SELECT 1 FROM runs")
ok("a bare ? with no percent still converts",
   S._sql("SELECT 1 WHERE a = ?") == "SELECT 1 WHERE a = %s")
S.kind = _was
# And the query that actually crashed must run on the real backend.
ok("the crashing query runs", isinstance(S.totals().get("shelters_built"), int))

print("\n  AN OLD DATABASE GETS THE NEW COLUMNS\n")
# The third Postgres-only failure, and the most instructive. CREATE TABLE IF NOT
# EXISTS does not add columns — it silently does nothing when the table is there. So
# a schema change works perfectly against a database created fresh and fails on the
# only database that matters, the one with the history in it. Locally that stayed
# hidden because the test file is deleted between runs; Postgres persisted, which is
# the entire point of Postgres.
import sqlite3 as _sq
import tempfile as _tf

_old = os.path.join(_tf.mkdtemp(), "old.db")
_c = _sq.connect(_old)
_c.execute("CREATE TABLE runs (id TEXT PRIMARY KEY, started_at TIMESTAMP,"
           " last_seen_at TIMESTAMP, client TEXT, net_shape TEXT, plan_model TEXT,"
           " chat_model TEXT, provider TEXT, app_version TEXT, note TEXT)")
_c.execute("CREATE TABLE generations (run_id TEXT, generation INTEGER,"
           " t_seconds INTEGER, agreement REAL, best_agreement REAL,"
           " fitness INTEGER, best_fitness INTEGER, stones INTEGER,"
           " branches INTEGER, shelter_done INTEGER, lessons INTEGER,"
           " planner_on INTEGER, recorded_at TIMESTAMP,"
           " PRIMARY KEY (run_id, generation))")
_c.execute("INSERT INTO runs VALUES ('legacy','2026-01-01','2026-01-01','x',"
           "'883x32x12','m','m','OpenAI','v','history worth keeping')")
_c.commit()
ok("the old schema genuinely lacks the new column",
   "inherit" not in {r[1] for r in _c.execute("PRAGMA table_info(runs)")})
_c.close()

os.environ["EDEN_DB"] = _old
_spec = importlib.util.spec_from_file_location(
    "store_old", os.path.join(HERE, "..", "server", "store.py"))
_m = importlib.util.module_from_spec(_spec)
sys.modules["store_old"] = _m
_spec.loader.exec_module(_m)
_S = _m.STORE
ok("opening it adds the missing run column", "inherit" in _S._columns("runs"))
ok("and the missing generation columns",
   {"population", "born", "died"} <= _S._columns("generations"))
# Additive only. A migration that can destroy data is one nobody will run.
ok("existing rows survive untouched",
   (_S.query("SELECT note FROM runs WHERE id = ?", ("legacy",)) or [{}])[0]
   .get("note") == "history worth keeping")
_rid = _S.start_run({"run": "after", "inherit": "born"})
_S.put_generations(_rid, [{"g": 1, "population": 3, "born": 1, "died": 0, "ag": 0.4}])
ok("and a write using the new columns then works",
   (_S.series(_rid) or [{}])[0].get("population") == 3)
ok("running it twice is harmless",
   (_m.Store()._columns("runs") and True))
os.environ["EDEN_DB"] = DB

print("\n  EVERYTHING READ BACK MUST SURVIVE JSON\n")
# The second Postgres-only crash. TIMESTAMP columns come back as strings from
# SQLite and as real datetime objects from Postgres, so /runs encoded fine against
# the backend the tests use and raised "Object of type datetime is not JSON
# serializable" the moment a real database was attached. Same shape as the percent
# bug: a difference only the untested dialect can see.
import datetime
import json as _json
for label, value in [("a datetime", datetime.datetime(2026, 9, 30, 4, 37)),
                     ("a date", datetime.date(2026, 9, 30)),
                     ("a Decimal-like float", 0.37),
                     ("None", None)]:
    try:
        _json.dumps({"v": value}, default=str)
        ok(f"{label} encodes with default=str", True)
    except TypeError:
        ok(f"{label} encodes with default=str", False)
ok("a datetime does NOT encode without it", _fails_plain())
# Every row the report endpoints return has to be encodable as-is.
for name, rowset in [("runs", S.runs()), ("series", S.series("alpha")),
                     ("milestones", S.milestones("alpha")),
                     ("totals", [S.totals()])]:
    try:
        _json.dumps(rowset, default=str)
        ok(f"{name} rows are serialisable", True)
    except TypeError as e:
        ok(f"{name} rows are serialisable — {e}", False)

print(f"\n  {passed} passed, {failed} failed\n")
sys.exit(1 if failed else 0)
