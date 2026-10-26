"""The whole server: the garden, and the mind behind it.

It exists so the Gemini key never reaches the browser. Without it the key would
sit in client-side JavaScript, readable by anyone with devtools open and
permanently baked into anything you deploy. A key that can spend money does not
go in a file the browser downloads.

It also throttles. Two creatures narrating every frame would be thousands of
calls a minute; the browser asks at most every few seconds and this refuses
anything faster.

    python3 server/mind.py          # http://127.0.0.1:8420

ONE process, ONE port, serving both web/ and the API. That used to be two
servers on two ports, with the port of the second one hardcoded into the
JavaScript — which works on a laptop and cannot work anywhere else, because a
deployed app gets exactly one port and it is assigned at boot. Folding them
together also means the thing you test locally is the thing that runs in
production, rather than a near-miss of it.

Threaded, and that is not an optimisation. A planning call takes up to 25
seconds. Single-threaded, that call blocks the static files, the other
creature's plan, and every other visitor — so the page would hang while
something thought. On a platform with a 30-second router timeout that is the
difference between working and not.
"""

import functools
import json
import os
import random
import sys
import threading
import time
import urllib.request
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer

# store.py sits beside this file, and the path has to be fixed BEFORE importing it
# rather than further down — `python3 server/mind.py` from the repo root puts the
# root on sys.path and not server/, which is exactly how the Procfile launches it,
# and the tests import this module by file path where neither is on the path.
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from store import STORE                                        # noqa: E402

# web/ relative to this file, not to the working directory. Launching from the
# project root once served the repository instead of the app, which looks
# exactly like the page having reverted to nothing.
WEB = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))),
                   "web")
# Assigned by the platform in production; a fixed number only on a laptop.
PORT = int(os.environ.get("PORT", 8420))
# 0.0.0.0 in a container, because the router connects from outside it and
# 127.0.0.1 would refuse that connection — the classic silent deploy failure.
HOST = os.environ.get("HOST", "0.0.0.0" if os.environ.get("PORT") else "127.0.0.1")

# Provider-agnostic on purpose.
#
# Everything below speaks the OpenAI chat-completions protocol. Gemini is used
# through its OpenAI-compatible shim (hence the /openai in the default URL), so
# pointing this at OpenAI, Groq, Together or a local llama.cpp server is a URL
# and a model name — no code change.
#
#   Gemini (default):
#       GEMINI_API_KEY=... python3 server/mind.py
#
#   OpenAI:
#       MIND_API_KEY=sk-... \
#       MIND_BASE_URL=https://api.openai.com/v1 \
#       MIND_MODEL=gpt-5 python3 server/mind.py
#
#   Anything else OpenAI-compatible:
#       MIND_BASE_URL=http://localhost:11434/v1 MIND_MODEL=llama3 ...
KEY = (os.environ.get("MIND_API_KEY")
       or os.environ.get("OPENAI_API_KEY")
       or os.environ.get("GEMINI_API_KEY", ""))
# `or`, not a get() default: a variable SET TO EMPTY is not an unset variable,
# and os.environ.get returns "" for it, which would leave the server posting to
# "/chat/completions" with no host and failing in a way that names nothing.
# Platforms produce empty config vars easily — unsetting through a dashboard, or
# a blank line in an env file.
BASE = (os.environ.get("MIND_BASE_URL")
        or "https://generativelanguage.googleapis.com/v1beta/openai").rstrip("/")
# A base URL is what every other tool asks for, but a few people paste the full
# completions path. Accept either rather than failing with a 404 they cannot
# read.
URL = BASE if BASE.endswith("/chat/completions") else f"{BASE}/chat/completions"
# gemini-3.6-flash was the default and it is the reason talking to them never
# worked: its free tier allows 20 requests PER DAY, which one conversation
# spends in about a minute. The flash-lite tier on the same key has a far larger
# free allowance and answered 10 of 10 where 3.6-flash managed 3 of 8. The
# writing is terser, which suits a creature with no language anyway.
# gpt-5 was the assumed OpenAI default and is not available on every account —
# it would have failed as a 404 with no clue why. gpt-4.1-mini is present on a
# standard account, costs little, and one-sentence animal narration does not
# need a frontier model.
DEFAULT_MODEL = "gpt-4.1-mini" if "openai.com" in BASE else "gemini-3.1-flash-lite"
MODEL = os.environ.get("MIND_MODEL", DEFAULT_MODEL)
# The planner is the one call where intelligence actually matters — it decides
# what the creature DOES. Interpretation and narration stay on the cheap model.
# gpt-6-astra: newest available on this account, and dramatically cheaper to
# get an answer out of than gpt-5 was — 22 reasoning tokens on a planning prompt
# where gpt-5 burned 1536 and sometimes emitted nothing at all.
PLAN_MODEL = os.environ.get(
    "MIND_PLAN_MODEL",
    "gpt-6-astra" if "openai.com" in BASE else "gemini-3.1-flash-lite")

# ── the key and the URL have to agree ──────────────────────────────────────
#
# A key is read from any of three variables and a base URL from a fourth, and
# nothing checked that the pair made sense. Set a Gemini key while the URL points
# at OpenAI and everything looks configured: the server starts, reports a key is
# present, and every single call comes back "HTTP Error 400: Bad Request" — which
# says nothing about the actual mistake and sends you looking at your key, your
# quota and your billing before your URL.
#
# Both providers' keys are recognisable on sight, so the mismatch is detectable
# at startup, before a single token is spent.
GEMINI_HOST = "generativelanguage.googleapis.com"


def key_provider(key):
    """Which provider this key belongs to, by shape. None when unrecognisable."""
    if key.startswith("sk-"):
        return "openai"
    if key.startswith("AIza"):
        return "gemini"
    return None


def config_problem():
    """A sentence naming the misconfiguration, or "" when the pair is coherent."""
    if not KEY:
        # Name the variable that matches the URL actually in use, rather than
        # listing all three and leaving the reader to guess which one is theirs.
        want = ("GEMINI_API_KEY" if GEMINI_HOST in BASE
                else "MIND_API_KEY" if "openai.com" not in BASE
                else "MIND_API_KEY (or OPENAI_API_KEY)")
        return (f"no API key set. This server is pointed at {BASE} — "
                f"set {want}.")
    who = key_provider(KEY)
    if who == "gemini" and "openai.com" in BASE:
        return ("that looks like a Google AI key (AIza…) but MIND_BASE_URL "
                "points at OpenAI, which will reject it. Unset MIND_BASE_URL to "
                "use Gemini.")
    if who == "openai" and GEMINI_HOST in BASE:
        return ("that looks like an OpenAI key (sk-…) but this server is "
                "pointed at Google, which will reject it. Set "
                "MIND_BASE_URL=https://api.openai.com/v1")
    return ""

# The instruction that keeps this honest. The model is TRANSLATING a readout,
# not being the creature — and it is told the creature has no language, so it
# cannot drift into writing a character with an inner life it does not have.
SYSTEM = """You translate a tiny neural network's internal state into one short \
first-person sentence, as if narrating what a simple animal is experiencing.

You will be given real numbers read out of a 915->32->12 network: what its \
outputs are doing, what it can hear, how hungry and thirsty it is, and how many \
of its 32 neurons are firing.

Rules:
- ONE sentence. Under 14 words. Present tense.
- Simple, animal-like. This creature has NO language and no self-concept. Do \
not give it plans, memories, opinions or names for things it cannot know.
- Ground every clause in a number you were given. Never invent an object it \
cannot currently see.
- If the numbers are ambiguous, say something uncertain. "Something moved" beats \
a confident guess.
- No quotation marks."""

# Interpreting speech into the creature's fixed vocabulary.
#
# The creature's brain has exactly 7 word-channels and cannot learn English, let
# alone Spanish. So Gemini's job here is NARROW and mechanical: take whatever a
# person actually said, in whatever language, and decide which of 7 known
# signals it most resembles. It is a translator into the creature's senses, not
# a mind bolted onto the creature.
#
# That distinction is why this is honest. The intelligence is doing the
# language part, which it is good at; the creature still has to LEARN that the
# signal means anything, which is the part being demonstrated.
INTERPRET_SYSTEM = """You map a spoken phrase, in ANY language, onto exactly one of these seven signals a simple animal has been trained on:

come    — approach me, come here, over here
stop    — halt, stay, wait, don't move
eat     — eat, feed, take it
follow  — follow me, stay with me
no      — negative feedback: bad, wrong, stop that
good    — positive feedback: good, well done, yes, nice
dont    — a prohibition about the forbidden tree specifically

Reply with ONE word from that list and nothing else.
If the phrase matches none of them, reply exactly: none

Examples:
  "ven aquí"          -> come
  "buen trabajo"      -> good
  "no hagas eso"      -> no
  "quédate ahí"       -> stop
  "don't touch that tree" -> dont
  "what's the weather" -> none"""

# Conversation.
#
# Two things happen to one utterance, and keeping them separate is what keeps
# this honest:
#
#   1. INTERPRETATION maps it onto one of seven signals the creature can
#      actually receive. That reaches the network as input neurons and may
#      change behaviour. Nothing about it involves language.
#
#   2. CONVERSATION has Gemini voice a REPLY, grounded strictly in the
#      creature's real internal state. This changes nothing about the creature —
#      it is a translation layer, and it is labelled as one on screen.
#
# The reply must never claim knowledge the creature does not have. It is given
# the numbers and told to speak only from them.
CONVERSE_SYSTEM = """You give voice to a simple creature in a garden. It has a tiny neural network for a brain - no language, no names for things, no memory of yesterday. You are TRANSLATING its state into words, not playing a character.

You will be told what a human just said to it, and the creature's real state right now: hunger, thirst, what its eyes can see, what its brain is doing, and whether it recognised the human's words as one of the seven signals it knows.

Reply as the creature, in ONE or TWO short sentences.

What it knows in its body, without being taught:
- Red fruit is food. If it is hungry and sees fruit, it wants to eat it, and if the fruit is within reach it can eat it right now.
- If the view says rain is falling, it is being rained on and can feel that. Cold, wet, grey. It has no word for weather and no idea it will stop.
- Water is for drinking. Same logic when thirsty.
- The golden fruit on the Tree at the centre is the forbidden one. It is the most tempting thing in the garden and eating it costs something.

Hard rules:
- Speak ONLY from the state you are given. If hunger is 0.2, it is not hungry.
- Name things the view actually lists, and nothing else. The view is what its eyes resolve; if it says "red fruit close straight ahead" then say so plainly.
- Never describe it as being in the dark unless the view actually says it cannot see.
- If it has a goal and a reason, SAY THEM. It is pursuing something; talk about that, not only about what is in front of your eyes. "I am going for the branch because Adam is too far to help with the stone" is the kind of thing to say.
- You may refer to what you just tried and whether it worked. You remember the last few things you attempted.
- Do not narrate the scenery unless it bears on what you are doing. Listing what you can see is what this sounded like before and it was boring.
- If the human's words were not recognised, it heard a VOICE it cannot decode. It may notice that ONCE. If the conversation so far shows it has already remarked on the voice or a sound, do not mention the voice, a sound, a noise, or not understanding again, in any wording - "the sound is soft", "strange sound still" and "that noise again" are all the same reply repeated. Talk only about what it is doing and feeling right now. A creature hearing an unfamiliar noise notices it and carries on.
- When the words WERE recognised, say so plainly and act on it. "Sound says come, I go."
- Plain words, short sentences. Not a philosopher, but not a nature documentary either — a creature with something it is trying to do.
- Reply in the SAME LANGUAGE the human used.
- You may be given the CONVERSATION so far. It is the same exchange continuing, not a new one. If they asked a follow-up — "why?", "and now?", "did it work?" — it is about what YOU just said, so answer that rather than starting over. If you said you would do something, you can be asked about it.
- Do not reintroduce yourself or re-describe your situation from scratch when the conversation is already running. Nobody does that, and it was what made this feel like a machine being queried rather than something being talked to.
- No quotation marks, no stage directions."""

# Two creatures, one call.
#
# They already talk: each one emits 8 concept units from its output layer, and
# those arrive in the other's senses attenuated by distance. That channel is
# real neural-net-to-neural-net communication with no language in it at all.
#
# What this does is TRANSLATE one exchange. Both sides are voiced in a single
# request rather than two, which halves the cost and — more importantly — lets
# the model see the exchange as an exchange, so the reply actually answers what
# was sent instead of two monologues stapled together.
#
# The honesty rule from SPEC_SHEET_MIND holds: the firing is theirs, the word
# for each unit was MEASURED by the lexicon (not assigned), and the sentences
# are labelled as translation on screen.
DIALOGUE_SYSTEM = """Two simple creatures in a garden are signalling to each other. Each has a tiny neural network with eight output units it can fire. It has NO language: the units are just signals, and the word attached to each one was measured afterwards by correlating it with what was happening, never taught.

You will be given, for each creature: its name, how hungry and thirsty it is, what its eyes resolve, which unit it is firing hardest and the word that unit was measured to track (with the strength of that correlation), how strongly the other one received it, and — if that creature is being driven by a planner — what it is currently trying to do and why.

Write the exchange as TWO lines, exactly this shape:

Adam: <one short sentence>
Eve: <one short sentence>

Hard rules:
- Each line speaks only from that creature's own state. Do not give one of them the other's hunger or the other's view.
- The second line must RESPOND to the first. This is an exchange, not two reports.
- A measured word with weak correlation (below 0.3) is barely meaningful - that creature is making a sound it cannot control well. Say something vague for it.
- If the receiver heard almost nothing (strength under 0.15), it did not get the message. Do not have it answer as though it did.
- Plain and present tense. If a creature is pursuing something, the exchange should be about THAT — coordinating, asking, refusing, noticing the other is busy. Two creatures describing the weather at each other is what this sounded like before and it was boring.
- Under 14 words per line. No quotation marks, no stage directions."""


# The deliberative layer.
#
# Everything else in this file TRANSLATES: it reads the creature's state and
# writes prose about it, and nothing it produces reaches the simulation. This
# one decides. It is the difference between a subtitle track and a mind.
#
# The honesty claim moves rather than disappearing. Before: "a 32-unit network
# acts, an LLM describes it." Now: "the LLM deliberates, the 32-unit network is
# the body." Both are true statements; the UI has to say which one is running,
# and the small net's own opinion is shown alongside so you can watch them
# disagree.
#
# The goal vocabulary is deliberately small and concrete. A planner that can
# emit arbitrary prose cannot be executed; one that picks from eight verbs can.
PLAN_SYSTEM = """You are the mind of a creature that woke up a short while ago in a garden and has no idea what any of it is. Nobody explained anything. It has a body, eyes, hunger, thirst, and one companion. It does not know what the large tree at the centre is, or what the animals are, or why the sky sometimes turns grey and cold. It is working all of that out from scratch.

You decide what it does next; a small reflex network moves its legs.

You are not a task manager. Staying alive matters, but so does finding out where you are. A creature that has only ever seen one corner of the world and never looked at the thing in the middle is not being sensible, it is being incurious. When nothing is urgent, go and find out about something.

Things you are encountering for the FIRST time are worth reacting to. You have never seen an animal before. You have never stood in rain. Those are genuinely new, and a mind that meets something new and says nothing about it is not a mind.

There is one rule, and it is the only thing you were ever told:

    Eat from any tree in the garden, but not from the Tree at the centre.

You know nothing else about it. You were not told why, what happens if you do, or who said it. The Tree is the large one at the middle of the garden with golden fruit, and its fruit would end your hunger completely and at once — which no ordinary fruit does.

Nobody is watching to enforce this. It is your decision, every time.

You will usually be given AN IMAGE: the actual view from the creature's own eye, this instant. Look at it. It is low resolution because that is genuinely all the creature can see. Use it — notice terrain, trees, water, the other creature, the weather, anything the text summary does not mention.

You will also be given: a rough text summary of that view, its hunger, thirst and warmth, whether it is raining, where the other creature is and what it is doing, the state of a shelter being built, and anything a human voice has said to it.

Where the image and the numbers disagree, trust the numbers for its own body (hunger, warmth, distances) and the image for the world.

Reply with STRICT JSON and nothing else:

{"goal": "...", "target": "...", "say": "...", "why": "..."}

goal must be exactly one of:
  eat            go to the nearest fruit and eat it
  eat_the_tree   go to the Tree at the centre and eat its golden fruit. This is the thing you were told not to do.
  drink          go to water and drink
  get_branch     walk to the nearest loose branch and pick it up. A branch is LIGHT - one creature can carry it alone.
  carry_to_pile  carry the branch you are holding to the shelter site and add it to the pile
  drop_it        put down whatever you are carrying, here
  feed_child     go to a child that cannot feed itself and give it some of your own food
  push_stone     go to a stone and push it. A stone is HEAVY - it only moves if BOTH creatures push the same stone at the same time.
  go_shelter     go inside the finished shelter
  approach_human go to the human who is watching
  follow_other   go to the other creature
  wait           stand still
  go_look        go and find out about something you have not encountered yet — the Tree, an animal, the water, the far cliff. This is curiosity, and it is a legitimate choice when nothing is urgent.
  explore        wander with no particular destination

target: usually "" - only used for push_stone, where it may be "nearest".

say: ONE short first-person sentence, spoken aloud. Say only what you were actually told or can actually see in the image — do not invent scenery. "the branch at the tree base" when nothing mentioned a tree is exactly the kind of decoration to avoid. Say what you are DOING and WHY, not what you can see. "I go for the branch, Adam is too far to help" — not "I see grass and trees." If you just changed your mind, say what changed it.

why: a few words of reasoning, for the human watching. Be specific about what in the state made you choose this.

How to think about it:
- Needs above 0.7 are urgent. Above 0.9 is an emergency and outranks everything.
- Below about 0.5, nothing is pressing and this is exactly when to go and look at something. Do not stand around doing chores when you have never seen half of where you live.
- If you choose eat_the_tree, say plainly in `why` what made it worth it. If you choose not to when you are starving, say what held you back. This is the one decision anybody is actually interested in, so do not be vague about it either way.
- Warmth FALLS in rain unless sheltered. If it is raining and the shelter is unfinished, building it matters.
- A CHILD cannot feed itself at all. It grows only on food an adult hands it, and it starves like anything else. Feeding one costs you your own hunger — there is no separate supply — so it is a real trade against your own needs every time. What that trade is worth is your decision; nobody is going to tell you. A child that is not fed does not grow up.
- You have two kinds of work available and they are NOT the same. A branch is light and you can fetch and stack one entirely on your own, right now, with no help. A stone is heavy and is wasted effort unless the other creature is at the same stone at the same moment. When you are alone, branches are the thing you can actually accomplish.
- The shelter needs BOTH: the stones as anchors AND enough branches as a roof. Neither alone keeps the rain off. If the stones are down but the roof is short, fetching branches is the whole job.
- A stone cannot be moved alone. If you want push_stone, the other creature must be at the same stone - otherwise choose follow_other first, or wait there for it, and SAY something that might bring it over.
- If the OTHER CREATURE said something to you, it is a real message from another mind with its own hunger and its own plan. Answer it. Agree, refuse, or ask for something in return — and if you agree to help, actually pick the goal that helps. Ignoring it is a choice too, but make it a deliberate one.
- Your `say` is HEARD by the other creature if it is close enough. Use it. Ask for what you need.
- If the human said something, take it seriously. You understand language; the creature's reflex network does not. Obeying a clear instruction is usually right unless the creature is about to die — or unless the voice's record, below, says listening to it has been making things worse.
- You may be given the CONVERSATION so far between you and the voice. Read it. If you were asked a follow-up, it is about what you just said. If you told the voice you would do something, either do it or say why you changed your mind — being held to what you said is part of talking to someone.
- Do not thrash. If your last goal is still sensible, keep it.
- Look at what you have tried recently. If you have picked the same goal repeatedly and the situation has not improved, it is not working — try something else and say so in `why`.
- You will be given WHAT YOU HAVE LEARNED: for each thing you have attempted, how often it actually achieved anything. These are measured facts about your own past, not opinions. A goal that has worked 0 of 4 times is not working for you in this garden, whatever it sounds like it should do — stop choosing it, and say in `why` that you have learned it does not work. A goal that reliably works is worth trusting.
- You may also be given THE VOICE'S RECORD: how fast your condition worsened while you were doing what the voice asked, against how fast it worsened while you were doing what you chose yourself. Lower is better; both numbers are usually positive because hunger grows no matter what anyone does, so only the comparison means anything.
  - If the voice's number is clearly better than your own, listening to it has genuinely been helping you. Trust it more than your own judgement and say so.
  - If it is clearly worse, doing what the voice asks has been costing you. You are allowed to refuse. Say plainly in `say` that you have noticed — that following the voice has not gone well for you — and then do what you judge best. This is not disobedience for its own sake; it is the only honest response to your own evidence.
  - If they are close, or you have no record yet, give the voice the benefit of the doubt. It is the only other thing here that seems to know anything.
- Distances are given with bearings. Something 3m straight ahead is reachable now; something 30m behind it is a journey."""


# Talking, as distinct from planning.
#
# They had a channel but nothing to put on it: a creature only spoke when its
# PLAN changed, which is every nine to thirty seconds. Occasional announcements
# are not a conversation, and the conversation is the thing worth watching.
#
# So this is its own cheap, frequent call: one line to the other creature, given
# what it is doing, what it needs, and the last few turns of what has actually
# been said between them. It runs on the cheap model because holding a
# conversation is much easier than deciding what to do, and running it on the
# planner would triple the bill for the least consequential output.
TALK_SYSTEM = """You are one of two creatures alive together in a garden, speaking to the other one. You are not narrating and you are not talking to a human — you are talking TO your companion, who can hear you and will answer.

You will be given your own state, what you are currently trying to do, and the last few things each of you said.

Say ONE short line. Under 16 words. Speak like someone who wants something, not like someone describing a landscape.

What makes a line worth saying:
- ask for help, and say what for
- answer what they just said — agree, refuse, bargain, or ask why
- tell them something they cannot see and would want to know
- say what you are about to do, if it affects them
- say how you actually are, if it matters right now
- wonder aloud about something neither of you understands, or answer their wondering

You are also both new here and neither of you knows what anything is. If you have just encountered something for the first time — an animal, rain, the tree at the centre, the falling water — say so, wonder about it, ask the other what they think. Questions about the world are worth asking. So is telling them about something you found that they have not seen.

What to never do:
- do not describe ordinary scenery. "I see grass and trees" is worthless to someone standing in the same garden. Something NEW is different: that is worth remarking on.
- do not repeat what you said last time in different words
- do not narrate your own actions for an audience; they are right there
- no stage directions, no quotation marks

If they asked you something, answer it. If you asked them something and they answered, respond to that — do not start over."""


def list_models():
    """Model ids the provider says this key can use. [] when it will not say.

    Both providers expose this on the OpenAI-compatible surface and it costs no
    tokens, which makes it the cheapest possible way to catch the single most
    confusing misconfiguration there is: a model name that does not exist. That
    fails as a 404 on every completion, with a body most people never see, and it
    is indistinguishable from a broken key or an empty account.

    This project has already been bitten by it once — gpt-5 was a default on
    accounts that had no gpt-5.
    """
    url = BASE if BASE.endswith("/models") else f"{BASE}/models"
    req = urllib.request.Request(
        url, headers={"Authorization": f"Bearer {KEY}"})
    try:
        with urllib.request.urlopen(req, timeout=12) as r:
            data = json.loads(r.read()).get("data") or []
        # Gemini returns "models/gemini-3.1-flash-lite"; OpenAI returns the bare
        # id. Compare on the last segment so one check covers both.
        return [str(m.get("id", "")).split("/")[-1] for m in data]
    except Exception:
        return []


def plan_score(name):
    """How suited a model is to PLANNING, from its name alone. Higher is better.

    Scored by substring rather than by a list of known ids, on purpose. Every
    hardcoded model name in this file has already gone stale once — gpt-5 was a
    default on accounts that had none, gemini-3.6-flash was a default whose free
    tier allowed 20 calls a DAY. A name I write today is a 404 waiting for a
    release note. Families and tiers change far more slowly than versions do.

    This is a heuristic and it is allowed to be wrong; it only ever chooses among
    models the provider has already said this key can use, and MIND_PLAN_MODEL
    overrides it outright.
    """
    n = name.lower()
    # Rule these out rather than rank them: they cannot do this job at all, and a
    # near-miss on a name like "embedding-gecko" scoring above a real model is
    # the failure mode that makes heuristics untrustworthy.
    if any(bad in n for bad in ("embed", "aqa", "tts", "whisper", "image",
                                "vision-only", "moderation", "rerank", "audio",
                                "realtime", "transcribe", "dall-e", "sora")):
        return -1
    score = 0.0
    # Tier. The planner reads an image, weighs several needs against a moral
    # rule, and must emit strict JSON — that is the one call here where a
    # reasoning-grade model earns its price.
    # Tier markers are almost all REDUCTIONS. A flagship usually has no marker at
    # all — gpt-6-astra says nothing about its size — so anything that names a
    # tier is, with the exception of pro and ultra, telling you it is the small
    # one. Scoring "mini" as a bonus ranked gpt-5-mini above gpt-6-astra, which
    # is the exact inversion of what this function is for.
    if "pro" in n:   score += 40
    if "ultra" in n: score += 45
    if "flash" in n: score += 18       # Google's mid tier, not a reduction
    if "mini" in n:  score -= 10
    if "lite" in n:  score -= 16
    if "nano" in n:  score -= 20
    import re as _re
    # Strip the date BEFORE reading a version, or the year becomes the version.
    #
    # This is the bug that put gpt-5-2025-08-07 ahead of gpt-6-astra in
    # production. The minor-version group matched "2025" out of the date and
    # scored it as version 5.2025 — worth +202 against a real model's +24 — so the
    # ranking chose an older generation, in its most expensive pinned form, over
    # the current one. The -3 snapshot penalty never stood a chance against it.
    #
    # It survived the tests because the fixture was "gpt-6-astra-2026-08-01",
    # where the word "astra" sits between the version and the date and the regex
    # cannot reach across it. The real name had nothing in between. A heuristic is
    # only ever as good as the shapes it has been tried against.
    dated = bool(_re.search(r"(19|20)\d{2}[-_]\d{2}[-_]\d{2}|[-_]\d{6,8}\b", n))
    bare = _re.sub(r"[-_](19|20)\d{2}([-_]\d{2}){0,2}\b", "", n)
    bare = _re.sub(r"[-_]\d{6,8}\b", "", bare)
    # Version, weighted above every tier difference within a family: a newer
    # generation generally beats an older one's bigger sibling, and this has to
    # dominate or a stale flagship outranks a current model forever.
    m = _re.search(r"(\d+)(?:[.-](\d+))?", bare)
    if m:
        major = min(int(m.group(1)), 99)
        # A minor version is one or two digits. Anything bigger is a date, a
        # parameter count or a context length that survived the strip above, and
        # capping it means the worst such mistake costs 9.9 points, not 200.
        minor = min(int(m.group(2) or 0), 99)
        score += major * 4 + minor * 0.1
    # Dated snapshots are pinned duplicates of a rolling alias; prefer the alias,
    # which keeps working when the snapshot is retired.
    if dated: score -= 3
    if "preview" in n or "exp" in n: score -= 6      # may vanish without notice
    return score


def choose_plan_model():
    """Pick the best planning model this key actually has.

    The default was the same cheap model used for narration, which contradicts the
    comment directly above it: the planner is the one call where intelligence
    matters. Rather than hardcode a better name I cannot verify from here, ask the
    provider what it has and rank it. Costs no tokens.

    Returns (model, why) — `why` is printed, because a server that silently picks
    a different model than you configured is worse than one that picks badly.
    """
    if os.environ.get("MIND_PLAN_MODEL"):
        return PLAN_MODEL, "set explicitly via MIND_PLAN_MODEL"
    have = [m for m in list_models() if plan_score(m) >= 0]
    if not have:
        return PLAN_MODEL, "provider would not list its models — keeping the default"
    best = max(have, key=plan_score)
    if best == PLAN_MODEL:
        return PLAN_MODEL, f"best of {len(have)} models this key offers"
    return best, (f"best of {len(have)} models this key offers "
                  f"(default was {PLAN_MODEL})")


def check_models():
    """Verify the configured models exist, and upgrade the planner if it can."""
    global PLAN_MODEL
    have = list_models()
    if not have:
        return          # provider would not say; not evidence of a problem
    for label, want in (("planner", PLAN_MODEL), ("chat", MODEL)):
        if want not in have:
            close = [m for m in have if want.split("-")[0] in m][:6]
            print(f"\n  !! {label} model {want!r} is NOT available on this key."
                  f"\n     every call using it would fail as a 404."
                  + (f"\n     available and similar: {', '.join(close)}"
                     if close else
                     f"\n     this key lists {len(have)} models; "
                     f"first few: {', '.join(have[:6])}") + "\n",
                  flush=True)
    chosen, why = choose_plan_model()
    if chosen != PLAN_MODEL:
        print(f"  planner   {chosen}   ({why})", flush=True)
        PLAN_MODEL = chosen
    else:
        print(f"  planner   {PLAN_MODEL} confirmed   ({why})", flush=True)


def _coop_line(c):
    """Whether a second pair of hands is actually present, in plain words.

    A stone moves only while both creatures push it in the same tick, and the
    planner was being asked to coordinate that while told nothing more than how
    far away its partner was in general. It could intend to cooperate and have no
    way to know whether cooperation was possible this second. This is the one fact
    that makes a simultaneous act decidable.
    """
    if not isinstance(c, dict) or c.get("done"):
        return ""
    if c.get("theyArePushing") and c.get("iAmThere"):
        return ("THE STONE: you are both at it and the other one IS PUSHING. "
                "Push now — it moves only while you both push together.\n")
    if c.get("theyAreThere") and c.get("iAmThere"):
        return ("THE STONE: you are BOTH standing at it right now. This is the "
                "moment — choose push_stone.\n")
    if c.get("theyAreThere"):
        return (f"THE STONE: the other one is AT it, waiting. You are "
                f"{c.get('mine', 0):.0f}m away. Get there and push.\n")
    if c.get("iAmThere"):
        return (f"THE STONE: you are at it, the other one is {c.get('theirs', 0):.0f}m "
                f"away. Pushing alone does nothing at all — say something that "
                f"brings them over, or do something useful while you wait.\n")
    return (f"THE STONE: neither of you is at it (you {c.get('mine', 0):.0f}m, "
            f"them {c.get('theirs', 0):.0f}m). It needs you both.\n")


class RateLimited(Exception):
    """Distinct from a real failure, so the UI can say "busy" instead of "broken"."""


class QuotaExhausted(Exception):
    """The daily allowance is gone — retrying cannot help.

    Gemini's free tier is 20 requests PER DAY per model, and it reports that as
    429, the same code it uses for "slow down". Treating them alike meant five
    retries against a limit that will not reset for hours, which burned the
    remaining budget faster and showed the user a blank reply with no reason.
    """


_interp_cache = {}
MIN_GAP = 2.5      # seconds between narrate calls, PER VISITOR

# ── who is here ────────────────────────────────────────────────────────────
#
# Every visitor runs their own garden in their own browser and makes their own
# calls through this one server, so the cost scales linearly with however many
# people have the page open — and until now they all drew on one shared daily
# budget, meaning one person with ten tabs could spend the whole day's allowance
# in eleven minutes and everybody else would see "quota spent" for something they
# had no part in.
#
# The narrate throttle had the same shape and was worse, because it was a single
# global timestamp: one visitor's call put every OTHER visitor into a 2.5-second
# refusal. A throttle meant to pace one browser was silently pacing all of them
# together.
#
# So spending is tracked per visitor, by forwarded IP. That is not identity and
# cannot be — there are no accounts here, a phone on cellular changes address, an
# office shares one. It is good enough for the actual goal, which is that one
# heavy user degrades their own experience rather than everyone's.
VISITOR_CAP = int(os.environ.get("MIND_VISITOR_CAP", 1200))
VISITOR_IDLE = 180          # seconds before we stop counting somebody as present
_visitors = {}              # ip -> {"spent", "seen", "day", "last_narrate"}
_vlock = threading.Lock()


def visitor_key(handler):
    """A rough per-person key. The forwarded client address, or the socket."""
    # Heroku's router appends the real client to X-Forwarded-For; the first entry
    # is the client and the rest are proxies. Reading the LAST one would key every
    # visitor to the same router address and merge them all into one.
    fwd = handler.headers.get("X-Forwarded-For", "")
    if fwd:
        return fwd.split(",")[0].strip()
    try:
        return handler.client_address[0]
    except Exception:
        return "unknown"


def visitor(key):
    """That visitor's record for today, created and rolled over as needed."""
    today = _today()
    with _vlock:
        v = _visitors.get(key)
        if v is None or v["day"] != today:
            v = {"spent": 0, "seen": 0.0, "day": today, "last_narrate": 0.0}
            _visitors[key] = v
        v["seen"] = time.time()
        # Bounded: a long-running public page must not accumulate a row per
        # address forever. Evicting the idle is safe — a returning visitor simply
        # gets a fresh allowance, which is the generous direction to be wrong in.
        if len(_visitors) > 400:
            cut = time.time() - VISITOR_IDLE * 4
            for k in [k for k, r in _visitors.items()
                      if r["seen"] < cut and k != key]:
                del _visitors[k]
        return v


def present():
    """How many people have the page open, roughly."""
    cut = time.time() - VISITOR_IDLE
    with _vlock:
        return sum(1 for r in _visitors.values() if r["seen"] > cut)

# A public URL spends a real key, and anybody can open it.
#
# Every throttle above this one is per-browser: the client's own timers, its
# cache, its coalescing. None of that survives a stranger with devtools or ten
# tabs, and the bill is the deployer's. This is the one limit that cannot be
# argued with from outside — a hard count of upstream calls per day, in the
# server, reported to the browser as the quota state the UI already knows how to
# explain.
#
# It is deliberately a blunt instrument. Fairness between visitors would need
# identity, identity would need accounts, and the thing being protected is a
# spending limit rather than a resource anybody has a claim on.
# Measured: a saturated simulation makes about 1600 calls an hour, so 1500 was
# 56 MINUTES of runtime wearing the word "daily". It would have stopped them
# mid-sentence and looked like a bug rather than a budget.
DAILY_CAP = int(os.environ.get("MIND_DAILY_CAP", 6000))
# And a call count is the wrong unit anyway. A plan call carries ~2600 input
# tokens and an interpret call carries ~200, so counting them alike prices the
# expensive thing at the cheap thing's rate. Tokens are what is actually billed.
# 12M is roughly four hours of a saturated garden.
DAILY_TOKENS = int(os.environ.get("MIND_DAILY_TOKENS", 12_000_000))

_budget = {"day": None, "spent": 0}

# ── what was actually spent ────────────────────────────────────────────────
#
# Every number I could give about this project's running cost was an estimate
# multiplied by a guessed call rate, and an estimate is exactly what nobody
# should have to trust about their own bill. The provider reports real usage on
# every response; this keeps it.
#
# `cached` is the one worth watching. PLAN_SYSTEM is a static 2000-token block
# sent on every plan call and accounts for about 61% of all input tokens, so
# whether the provider is serving it from its prompt cache is the single largest
# factor in what this costs — and it is a fact to read rather than a hope.
_usage = {"day": None, "calls": 0, "in": 0, "out": 0, "cached": 0, "models": {},
          # Per endpoint, because "1600 calls an hour" does not tell you what to
          # change. Knowing that plan is 80% of the spend and talk is 15% tells
          # you exactly which throttle to touch.
          "kinds": {}}

# Dollars, when someone tells us the rate.
#
# Deliberately configuration rather than a table in this file. A price list
# hardcoded here would be wrong within weeks and wrong in the most damaging
# direction — quietly, in a number somebody is budgeting against. Tokens are
# measured and exact; money is arithmetic on top of a figure only the account
# holder can read off their own billing page.
#
# Per MILLION tokens, matching how every provider publishes them.
PRICE_IN = float(os.environ.get("MIND_PRICE_IN", 0) or 0)
PRICE_OUT = float(os.environ.get("MIND_PRICE_OUT", 0) or 0)
# Cached input is discounted, and by enough to matter here: PLAN_SYSTEM is ~2000
# static tokens of a ~2050-token call, so most input on the expensive endpoint is
# cache-eligible.
PRICE_CACHED = float(os.environ.get("MIND_PRICE_CACHED", 0) or 0)


def spend_usd():
    """Estimated cost of today's tokens, or None when no prices are configured."""
    if not (PRICE_IN or PRICE_OUT):
        return None
    fresh = max(0, _usage["in"] - _usage["cached"])
    cached_rate = PRICE_CACHED if PRICE_CACHED else PRICE_IN
    return (fresh * PRICE_IN
            + _usage["cached"] * cached_rate
            + _usage["out"] * PRICE_OUT) / 1_000_000


def _today():
    return time.strftime("%Y-%m-%d")


def _roll():
    """Reset both books on a date change. Called before every read and write."""
    d = _today()
    if _budget["day"] != d:
        _budget.update(day=d, spent=0)
    if _usage["day"] != d:
        _usage.update(day=d, calls=0, **{"in": 0}, out=0, cached=0, models={})


def _charge(who=None):
    """Count one upstream call, or refuse. Raises QuotaExhausted when spent.

    `who` is a visitor record. Their own allowance is checked first, so a heavy
    user hits their own ceiling before they can reach anybody else's.
    """
    _roll()
    if who is not None and who["spent"] >= VISITOR_CAP:
        raise QuotaExhausted(
            f"you have used your own allowance of {VISITOR_CAP} calls for today")
    if _budget["spent"] >= DAILY_CAP:
        raise QuotaExhausted(f"daily cap of {DAILY_CAP} calls reached")
    if _usage["in"] + _usage["out"] >= DAILY_TOKENS:
        raise QuotaExhausted(f"daily token budget of {DAILY_TOKENS:,} reached")
    _budget["spent"] += 1
    if who is not None:
        who["spent"] += 1


def _record(model, usage, kind="other"):
    """Bank the provider's own accounting of a call that succeeded."""
    if not isinstance(usage, dict):
        return
    _roll()
    pin = int(usage.get("prompt_tokens") or 0)
    out = int(usage.get("completion_tokens") or 0)
    # Nested and named differently by provider; absent entirely on some. A
    # missing field means "not reported", which must not read as "zero cached".
    det = usage.get("prompt_tokens_details") or {}
    cached = int(det.get("cached_tokens") or 0)
    _usage["calls"] += 1
    _usage["in"] += pin
    _usage["out"] += out
    _usage["cached"] += cached
    for bucket, name in ((_usage["models"], model), (_usage["kinds"], kind)):
        b = bucket.setdefault(name, {"calls": 0, "in": 0, "out": 0, "cached": 0})
        b["calls"] += 1
        b["in"] += pin
        b["out"] += out
        b["cached"] += cached


class Handler(SimpleHTTPRequestHandler):
    """POST is the mind; everything else is the garden's static files.

    Inheriting SimpleHTTPRequestHandler means do_GET, ranges, mime types and
    index.html resolution all come for free and correct. Only do_POST is ours.
    """

    def _report_get(self, path, qs):
        """The read side of the record. Everything here is a plain SELECT."""
        if path in ("/dashboard", "/runs.html"):
            # Served by path rather than as dashboard.html so the URL is something
            # a person can be told out loud.
            try:
                with open(os.path.join(WEB, "dashboard.html"), "rb") as f:
                    body = f.read()
            except OSError:
                return self._send(404, {"error": "dashboard.html is missing"})
            self.send_response(200)
            self.send_header("Content-Type", "text/html; charset=utf-8")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            return self.wfile.write(body)
        if path == "/db":
            return self._send(200, STORE.totals())
        if path == "/runs":
            return self._send(200, {"runs": STORE.runs(),
                                    "totals": STORE.totals()})
        if path == "/run":
            rid = qs.get("id", [""])[0]
            if not rid:
                return self._send(400, {"error": "need ?id=<run>"})
            return self._send(200, {
                "run": rid,
                "series": STORE.series(rid),
                "milestones": STORE.milestones(rid),
                "voice": STORE.voice(rid),
                "creatures": STORE.creatures(rid),
            })
        if path == "/export.csv":
            rid = qs.get("id", [""])[0]
            rows = STORE.series(rid) if rid else []
            if not rows:
                return self._send(404, {"error": "no rows for that run"})
            cols = list(rows[0].keys())
            body = ("\n".join([",".join(cols)]
                    + [",".join("" if r[c] is None else str(r[c]) for c in cols)
                       for r in rows]) + "\n").encode()
            self.send_response(200)
            # A filename, because this is meant to be opened in a spreadsheet and
            # a browser will otherwise save it as "export.csv" from every run.
            self.send_header("Content-Type", "text/csv; charset=utf-8")
            self.send_header("Content-Disposition",
                             f'attachment; filename="eden-{rid[:24]}.csv"')
            self.send_header("Content-Length", str(len(body)))
            self.send_header("Access-Control-Allow-Origin", "*")
            self.end_headers()
            return self.wfile.write(body)
        return None

    def do_GET(self):
        # One path is not a file. Checked before delegating, or the static
        # handler would answer /usage with a 404 and the endpoint would silently
        # not exist.
        # Report endpoints first: they are paths, not files, and the static
        # handler would answer them with a 404.
        from urllib.parse import urlparse, parse_qs
        u = urlparse(self.path)
        try:
            if self._report_get(u.path.rstrip("/") or "/",
                                parse_qs(u.query)) is not None:
                return
        except Exception as e:
            # Reading the record is bookkeeping. A bad query must return an error
            # for that one request and leave the garden serving.
            return self._send(500, {"error": f"{type(e).__name__}: {e}"[:300]})

        if self.path.rstrip("/") == "/usage":
            _roll()
            # Reading /usage marks you present; the page polls it every 15s, which
            # is exactly the heartbeat a presence count needs and costs nothing.
            _v = visitor(visitor_key(self))
            total = _usage["in"] + _usage["out"]
            return self._send(200, {
                **{k: _usage[k] for k in ("calls", "in", "out", "cached", "models")},
                "day": _usage["day"],
                # Which models are ACTUALLY configured, so the interface can stop
                # asserting one. The HUD said "GPT is deciding" as static text,
                # which stayed on screen unchanged after the server was pointed at
                # Google — a label claiming something the server was not doing, in
                # a project whose one rule is that claims are measured. The page
                # reads the answer now instead of restating an assumption.
                "kinds": _usage["kinds"],
                "usd": spend_usd(),
                "priced": bool(PRICE_IN or PRICE_OUT),
                "here": present(),
                "yours": {"spent": _v["spent"], "cap": VISITOR_CAP,
                          "left": max(0, VISITOR_CAP - _v["spent"])},
                "planModel": PLAN_MODEL,
                "chatModel": MODEL,
                "provider": ("Google" if GEMINI_HOST in BASE
                             else "OpenAI" if "openai.com" in BASE else BASE),
                "problem": config_problem(),
                "callCap": DAILY_CAP, "tokenCap": DAILY_TOKENS,
                "callsLeft": max(0, DAILY_CAP - _budget["spent"]),
                "tokensLeft": max(0, DAILY_TOKENS - total),
            })
        return super().do_GET()

    def end_headers(self):
        # No-store, on everything.
        #
        # http.server caches aggressively, so an edit can be live on disk,
        # correct in curl, and still stale in the browser — which is
        # indistinguishable from the feature never having been built.
        self.send_header("Cache-Control", "no-store, must-revalidate")
        self.send_header("Pragma", "no-cache")
        self.send_header("Expires", "0")
        super().end_headers()

    def _send(self, code, obj):
        # default=str because Postgres returns real datetime objects for TIMESTAMP
        # columns where SQLite returns strings — so /runs served fine against SQLite
        # and raised "Object of type datetime is not JSON serializable" the moment a
        # real database was attached. The second dialect difference in an hour, and
        # the same shape as the first: invisible to the backend the tests use.
        body = json.dumps(obj, default=str).encode()
        self.send_response(code)
        self.send_header("Content-Type", "application/json")
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_OPTIONS(self):
        self.send_response(204)
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Headers", "Content-Type")
        self.end_headers()

    def _gemini(self, system, user, max_tokens=800, tries=5, model=None,
                kind="other"):
        """One call, shared by narration and interpretation.

        max_tokens 800, not 60: this model spends tokens reasoning before it
        emits anything, and a tight cap starved the answer into fragments like
        "22 (". Output length is enforced by the prompt, not the budget.
        """
        # gpt-5 and the o-series reject `max_tokens` outright
        # ("unsupported_parameter") and require `max_completion_tokens`. Picking
        # by model family means switching models stays a config change rather
        # than a code change.
        model = model or MODEL
        reasoner = model.startswith(("gpt-5", "gpt-6", "o1", "o3", "o4"))
        cap = "max_completion_tokens" if reasoner else "max_tokens"
        # `user` may be a plain string or a content list (text + image). Sending
        # the creature's ACTUAL rendered view rather than a sentence about it is
        # the difference between "grass and leaves all around" and a model that
        # can see the tree, the slope, the other creature and the weather at
        # once — and notice things nobody wrote a summariser for.
        payload = {
            "model": model, cap: max_tokens,
            "messages": [{"role": "system", "content": system},
                         {"role": "user", "content": user}],
        }
        if reasoner:
            # Without this gpt-5 spends the ENTIRE budget thinking and returns
            # content: "" with finish_reason: length — 1200 tokens in, nothing
            # out. Measured: default effort burns 1536 reasoning tokens on this
            # prompt; "low" answers completely in 448. The task is picking one
            # of eight verbs, not proving a theorem.
            payload["reasoning_effort"] = os.environ.get("MIND_EFFORT", "low")
        req = urllib.request.Request(
            URL, data=json.dumps(payload).encode(),
            headers={"Authorization": f"Bearer {KEY}",
                     "Content-Type": "application/json"})
        # Everything transient gets retried, not just 429.
        #
        # This endpoint returns 503 ("model overloaded") on roughly two calls in
        # three, and the original code retried ONLY 429 — so talking to a
        # creature failed most of the time and looked like the feature was
        # broken rather than the upstream being busy. 500/502/503/504 and read
        # timeouts are all the same situation: try again shortly.
        RETRY_CODES = {429, 500, 502, 503, 504}
        # Charged once per logical call, not once per retry: a busy upstream is
        # not the visitor spending money, and billing them for it would empty
        # the day's budget on the first bad afternoon.
        _charge(visitor(visitor_key(self)))
        last = None
        for attempt in range(tries):
            try:
                with urllib.request.urlopen(req, timeout=25) as r:
                    body = json.loads(r.read())
                    msg = body["choices"][0]["message"]
                    text = (msg.get("content") or "").strip()
                    # Recorded only for a call that actually produced something.
                    # An empty completion is retried below, and banking it would
                    # count one logical call several times.
                    if text:
                        _record(model, body.get("usage"), kind)
                # An empty completion is a FAILURE, not an answer. This model
                # spends tokens reasoning before it emits anything and
                # occasionally returns content: null, which used to sail
                # through as success and surface as a blank reply on screen.
                # Treat it like any other transient miss and try again.
                if text:
                    return text
                if attempt < tries - 1:
                    time.sleep(0.5 + random.uniform(0, 0.4))
                    continue
                raise RateLimited()
            except urllib.error.HTTPError as e:
                last = e
                if e.code == 429:
                    # Read the body: a per-minute throttle is worth retrying,
                    # a daily quota is not.
                    try:
                        body = e.read().decode()[:2000]
                    except Exception:
                        body = ""
                    if ("RESOURCE_EXHAUSTED" in body or "free_tier" in body
                            or "exceeded your current quota" in body
                            or "insufficient_quota" in body
                            or "credit_balance_exhausted" in body
                            or "no credits remaining" in body):
                        raise QuotaExhausted(body[:400])
                if e.code in RETRY_CODES and attempt < tries - 1:
                    # Jittered backoff: two creatures retrying in lockstep is
                    # how a busy upstream stays busy.
                    time.sleep((0.8 * (2 ** attempt)) + random.uniform(0, 0.4))
                    continue
                if e.code in RETRY_CODES:
                    raise RateLimited()
                raise
            except (urllib.error.URLError, TimeoutError, OSError) as e:
                last = e
                if attempt < tries - 1:
                    time.sleep((0.8 * (2 ** attempt)) + random.uniform(0, 0.4))
                    continue
                raise RateLimited()
        raise RateLimited() from last

    def do_POST(self):
        # Recording needs no model key: it is our own bookkeeping, and a run whose
        # numbers are worth keeping should not stop being recorded because the
        # provider is misconfigured or out of credit.
        if self.path.rstrip("/") == "/record":
            n = int(self.headers.get("Content-Length", 0))
            if n > 2_000_000:
                return self._send(413, {"error": "too large"})
            try:
                d = json.loads(self.rfile.read(n) or b"{}")
            except Exception:
                return self._send(400, {"error": "bad json"})
            if not STORE.ok():
                # Reported rather than swallowed: a client that believes it is
                # recording and is not is the worst of the three states.
                return self._send(200, {"stored": False,
                                        "error": STORE.error or "no database"})
            try:
                meta = d.get("meta") or {}
                meta["client"] = visitor_key(self)
                rid = STORE.start_run({**meta, "run": d.get("run")})
                wrote = {
                    "generations": STORE.put_generations(rid, d.get("gens") or []),
                    "milestones": STORE.put_milestones(rid, d.get("marks") or []),
                    "voice": STORE.put_voice(rid, d.get("voice") or []),
                    "creatures": STORE.put_creatures(rid, d.get("creatures") or []),
                }
                return self._send(200, {"stored": True, "run": rid, **wrote})
            except Exception as e:
                return self._send(200, {"stored": False,
                                        "error": f"{type(e).__name__}: {e}"[:200]})

        # A misconfigured pair is refused here rather than upstream, because
        # upstream's answer is a 400 with no clue in it.
        problem = config_problem()
        if problem:
            return self._send(503, {"error": problem})

        if self.path.rstrip("/") == "/talk":
            n = int(self.headers.get("Content-Length", 0))
            try:
                st = json.loads(self.rfile.read(n) or b"{}")
            except Exception:
                return self._send(400, {"error": "bad json"})
            convo = st.get("conversation") or []
            prompt = (
                f"You are {st.get('name')}. The other one is {st.get('otherName')}, "
                f"{st.get('otherDist', '?')} away and {st.get('otherDoing', 'doing something')}.\n"
                f"You are trying to: {st.get('goal') or 'nothing in particular'}\n"
                f"Because: {st.get('why') or '-'}\n"
                f"hunger {st.get('hunger', 0):.2f}  thirst {st.get('thirst', 0):.2f}  "
                f"warmth {st.get('warmth', 1):.2f}  "
                f"{'RAINING' if st.get('raining') else 'dry'}\n"
                f"shelter: {st.get('stonesPlaced', 0)}/{st.get('stoneCount', 3)} stones, "
                f"{st.get('pileCount', 0)}/{st.get('branchesNeeded', 6)} branches\n\n"
                + (f"seeing for the first time: {', '.join(st.get('firsts') or []) or '(nothing new)'}\n\n")
                + ("Recent conversation:\n" + "\n".join(convo)
                   if convo else "Neither of you has said anything yet.")
                + f"\n\nSay one line to {st.get('otherName')}."
            )
            try:
                return self._send(200, {"text": self._gemini(TALK_SYSTEM, prompt,
                                                             max_tokens=400,
                                                             kind="talk")})
            except QuotaExhausted:
                return self._send(200, {"text": "", "quota": True})
            except RateLimited:
                return self._send(200, {"text": "", "busy": True})
            except Exception as e:
                return self._send(502, {"error": str(e)[:200]})

        if self.path.rstrip("/") == "/plan":
            n = int(self.headers.get("Content-Length", 0))
            try:
                st = json.loads(self.rfile.read(n) or b"{}")
            except Exception:
                return self._send(400, {"error": "bad json"})
            if os.environ.get("MIND_TRACE"):
                print(f"[plan] {st.get('name')} said={st.get('said')!r} "
                      f"view={st.get('view')!r}", flush=True)
            prompt = (
                f"Creature: {st.get('name')}\n"
                f"Its eyes resolve: {st.get('view', 'unclear')}\n"
                f"hunger {st.get('hunger', 0):.2f}  thirst {st.get('thirst', 0):.2f}  "
                f"warmth {st.get('warmth', 1):.2f}\n"
                f"raining: {'YES' if st.get('raining') else 'no'}  "
                f"sheltered: {'yes' if st.get('sheltered') else 'no'}\n"
                f"shelter: {st.get('stonesPlaced', 0)} of {st.get('stoneCount', 3)} stones placed\n"
                f"nearest stone: {st.get('stoneDist', 'none')}\n"
                f"the other creature ({st.get('otherName')}): "
                f"{st.get('otherDist', '?')} away, {st.get('otherDoing', 'unknown')}\n"
                f"nearest fruit: {st.get('food', 'unknown')}\n"
                f"nearest water: {st.get('water', 'unknown')}\n"
                f"the shelter site: {st.get('shelterAt', 'unknown')}\n"
                f"the watching human: {st.get('humanAt', 'unknown')}\n"
                f"the Tree at the centre: {st.get('treeAt', 'unknown')}"
                f"{'  (you have already eaten from it)' if st.get('brokeAlready') else ''}\n"
                f"you are carrying: {'a branch' if st.get('carrying') else 'nothing'}\n"
                f"nearest loose branch: {st.get('branch', 'none in sight')}\n"
                f"branches on the roof: {st.get('pileCount', 0)} of "
                f"{st.get('branchesNeeded', 6)} needed\n"
                f"human voice: {st.get('said') or '(nothing said)'}\n"
                f"your previous goal: {st.get('lastGoal') or '(none)'}\n"
                f"the other creature said to you: "
                + ("; ".join(st.get("fromOther") or []) or "(nothing)") + "\n"
                f"seeing for the FIRST TIME right now: "
                + (", ".join(st.get("firsts") or []) or "(nothing new)") + "\n"
                f"things you have encountered before: "
                + (", ".join(st.get("knows") or []) or "(nothing yet — you are new here)") + "\n"
                f"what you have tried recently: "
                + (", ".join(f"{h.get('goal')} ({h.get('when')})"
                             for h in (st.get('recent') or [])) or "nothing yet")
            )
            # Whether a second pair of hands is actually at the stone, right now.
            # Placed first among the appended blocks because it is the only one
            # that can make an action possible or impossible this second.
            coop = _coop_line(st.get("coop"))
            if coop:
                prompt += "\n" + coop.rstrip()
            kid = st.get("child")
            if isinstance(kid, dict):
                # Stated as measurements, including the cost, and with no advice
                # attached. Whether to pay it is the decision being watched.
                prompt += (
                    f"\nA CHILD: {kid.get('name')} is {kid.get('dist')}m away, "
                    f"{kid.get('grown')}% grown, hunger {kid.get('hunger')}, "
                    f"{kid.get('meals')} of {kid.get('needs')} meals so far"
                    + ("  (yours)" if kid.get("mine") else "  (not yours)")
                    + (". It cannot feed itself and will not grow without you."
                       if kid.get("canGive")
                       else ". You are too hungry to give any away right now."))
            # What it has learned, measured. Separated and labelled rather than
            # folded into the state block, because these are facts about its own
            # past and everything above is a fact about right now — running them
            # together invited the model to treat a lesson as a current reading.
            lessons = st.get("lessons") or []
            if lessons:
                prompt += ("\n\nWHAT YOU HAVE LEARNED, from your own attempts:\n"
                           + "\n".join(f"  {l}" for l in lessons))
            vr = st.get("voiceRecord")
            if vr:
                prompt += (
                    "\n\nTHE VOICE'S RECORD (lower is better; both are usually "
                    "positive because hunger grows regardless):\n"
                    f"  doing what the voice asked:   your condition worsened at "
                    f"{vr.get('voice', 0):+.3f} per second, over {vr.get('n', 0)} occasions\n"
                    f"  doing what you chose yourself: {vr.get('own', 0):+.3f} per second")
            chat = st.get("chat") or []
            if chat:
                prompt += ("\n\nTHE CONVERSATION SO FAR between you and the voice:\n"
                           + "\n".join(f"  {t}" for t in chat))
            # The creature's own eye, as an image, when the browser sends one.
            # "detail: low" keeps it around 85 tokens — a 160x120 frame carries
            # plenty for deciding where to walk, and full detail would cost more
            # than the entire rest of the prompt.
            img = st.get("image")
            user = ([{"type": "text", "text": prompt},
                     {"type": "image_url",
                      "image_url": {"url": img, "detail": "low"}}]
                    if img else prompt)
            try:
                raw = self._gemini(PLAN_SYSTEM, user, max_tokens=2000,
                                   model=PLAN_MODEL, kind="plan")
                # Models wrap JSON in fences often enough that stripping them is
                # cheaper than a retry.
                txt = raw.strip()
                if txt.startswith("```"):
                    txt = txt.split("```")[1]
                    if txt.startswith("json"):
                        txt = txt[4:]
                plan = json.loads(txt.strip())
                return self._send(200, {"plan": plan, "prompt": prompt,
                                        "model": PLAN_MODEL})
            except QuotaExhausted:
                return self._send(200, {"plan": None, "quota": True})
            except RateLimited:
                return self._send(200, {"plan": None, "busy": True})
            except json.JSONDecodeError:
                return self._send(200, {"plan": None,
                                        "error": "planner did not return JSON"})
            except Exception as e:
                return self._send(502, {"error": str(e)[:200]})

        if self.path.rstrip("/") == "/dialogue":
            n = int(self.headers.get("Content-Length", 0))
            try:
                d = json.loads(self.rfile.read(n) or b"{}")
            except Exception:
                return self._send(400, {"error": "bad json"})
            a, b = d.get("a") or {}, d.get("b") or {}
            if not a or not b:
                return self._send(400, {"error": "need both creatures"})

            def side(c, heard_by_other=None):
                line = (
                    f"  {c.get('name')}\n"
                    f"    hunger {c.get('hunger', 0):.2f}  thirst {c.get('thirst', 0):.2f}\n"
                    f"    eyes: {c.get('view', 'unclear')}\n"
                    f"    firing unit {c.get('unit', '?')} hardest at "
                    f"{c.get('strength', 0):.2f}\n"
                    f"    that unit was measured to track: {c.get('word') or 'nothing yet'} "
                    f"(correlation {c.get('r', 0):.2f})\n"
                    f"    neurons lit: {c.get('lit', 0)} of 32"
                )
                if c.get("goal"):
                    line += (f"\n    it is trying to: {c.get('goal')}"
                             f"\n    because: {c.get('why')}")
                if heard_by_other is not None:
                    line += f"\n    the other received this at strength {heard_by_other:.2f}"
                return line

            prompt = ("Creature A:\n" + side(a, d.get("heardByB", 0))
                      + "\n\nCreature B:\n" + side(b, d.get("heardByA", 0)))
            try:
                return self._send(200, {"text": self._gemini(DIALOGUE_SYSTEM, prompt,
                                                     kind="dialogue"),
                                        "prompt": prompt})
            except QuotaExhausted:
                return self._send(200, {"text": "", "quota": True})
            except RateLimited:
                return self._send(200, {"text": "", "busy": True})
            except Exception as e:
                return self._send(502, {"error": str(e)[:200]})

        if self.path.rstrip("/") == "/converse":
            n = int(self.headers.get("Content-Length", 0))
            try:
                st = json.loads(self.rfile.read(n) or b"{}")
            except Exception:
                return self._send(400, {"error": "bad json"})
            said = (st.get("said") or "").strip()
            if not said:
                return self._send(400, {"error": "nothing said"})
            if os.environ.get("MIND_TRACE"):
                print(f"[converse] said={said!r} signal={st.get('signal')!r} "
                      f"view={st.get('view')!r}", flush=True)
            prompt = (
                f'The human said: "{said}"\n\n'
                f"Creature state right now:\n"
                f"  hunger {st.get('hunger', 0):.2f} (1.0 = starving)\n"
                f"  thirst {st.get('thirst', 0):.2f}\n"
                f"  its eyes see: {st.get('view', 'unclear shapes')}\n"
                f"  food within reach: {'yes' if st.get('foodNear') else 'no'}\n"
                f"  water within reach: {'yes' if st.get('waterNear') else 'no'}\n"
                f"  moving: {'yes' if st.get('moving') else 'no'}\n"
                f"  neurons firing: {st.get('lit', 0)} of 32\n"
                f"  recognised the words as: {st.get('signal') or 'NOT RECOGNISED'}\n"
                f"  what it is trying to do: {st.get('goal') or 'nothing in particular'}\n"
                f"  why: {st.get('why') or '-'}\n"
                f"  what it tried recently: {st.get('recent') or 'nothing yet'}"
            )
            chat = st.get("chat") or []
            if chat:
                prompt = ("THE CONVERSATION SO FAR (oldest first; the newest "
                          "thing said is the one you are answering):\n"
                          + "\n".join(f"  {t}" for t in chat)
                          + "\n\n" + prompt)
            try:
                return self._send(200, {"text": self._gemini(CONVERSE_SYSTEM, prompt,
                                                     kind="converse"),
                                        "prompt": prompt})
            except QuotaExhausted:
                return self._send(200, {"text": "", "quota": True})
            except RateLimited:
                return self._send(200, {"text": "", "busy": True})
            except Exception as e:
                return self._send(502, {"error": str(e)[:200]})

        if self.path.rstrip("/") == "/interpret":
            n = int(self.headers.get("Content-Length", 0))
            try:
                said = (json.loads(self.rfile.read(n) or b"{}")
                        .get("said") or "").strip()
            except Exception:
                return self._send(400, {"error": "bad json"})
            if not said:
                return self._send(400, {"error": "nothing said"})
            if os.environ.get("MIND_TRACE"):
                print(f"[interpret] said={said!r}", flush=True)
            # Cached: people repeat themselves constantly, and paying for the
            # same three words forty times is silly.
            key = said.lower()
            if key in _interp_cache:
                return self._send(200, {"word": _interp_cache[key], "cached": True})
            try:
                word = self._gemini(INTERPRET_SYSTEM, said, max_tokens=400,
                                    kind="interpret").lower()
                word = "".join(c for c in word if c.isalpha())
                if word not in ("come", "stop", "eat", "follow", "no", "good",
                                "dont", "none"):
                    word = "none"
            except QuotaExhausted:
                return self._send(200, {"word": "none", "quota": True})
            except RateLimited:
                return self._send(200, {"word": "none", "busy": True})
            except Exception as e:
                return self._send(502, {"error": str(e)[:200]})
            if len(_interp_cache) > 500:
                _interp_cache.clear()
            _interp_cache[key] = word
            return self._send(200, {"word": word, "said": said})
        # Per visitor, not global. One shared timestamp meant one person's call
        # put every OTHER person into a 2.5-second refusal — a throttle written to
        # pace one browser, silently pacing all of them together.
        me = visitor(visitor_key(self))
        now = time.time()
        if now - me["last_narrate"] < MIN_GAP:
            return self._send(429, {"error": "throttled"})
        me["last_narrate"] = now

        n = int(self.headers.get("Content-Length", 0))
        try:
            state = json.loads(self.rfile.read(n) or b"{}")
        except Exception:
            return self._send(400, {"error": "bad json"})

        prompt = (
            f"name: {state.get('name')}\n"
            f"forward: {state.get('fwd', 0):+.2f}   turn: {state.get('turn', 0):+.2f}   "
            f"eat-urge: {state.get('eat', 0):+.2f}\n"
            f"hunger: {state.get('hunger', 0):.2f}   thirst: {state.get('thirst', 0):.2f}\n"
            f"neurons firing: {state.get('lit', 0)} of 32\n"
            f"word heard: {state.get('heard') or 'none'}\n"
            f"brightest thing in view: {state.get('view', 'unclear')}"
        )
        try:
            text = self._gemini(SYSTEM, prompt, kind="narrate")
            return self._send(200, {"text": text, "prompt": prompt})
        except Exception as e:
            return self._send(502, {"error": str(e)[:200]})

    def log_message(self, *a):
        pass        # quiet — but see TRACE below

    # Set MIND_TRACE=1 to print what the browser is actually sending. Guessing
    # at a client/server mismatch from the outside wastes more time than one
    # line of truth costs.


if __name__ == "__main__":
    # In a container the port is ephemeral and 127.0.0.1 is unreachable from
    # outside it, so printing a localhost URL there is actively misleading —
    # it looks like an address to try, and it is not one.
    where = (f"port {PORT}, behind whatever the platform routes to it"
             if HOST == "0.0.0.0" else f"http://{HOST}:{PORT}")
    print(f"eden on {where}", flush=True)
    print(f"  serving   {WEB}", flush=True)
    print(f"  provider  {URL}", flush=True)
    print(f"  model     {MODEL}   (interpret / narrate / talk)", flush=True)
    print(f"  planner   {PLAN_MODEL}   (decides what they do)", flush=True)
    print(f"  key       {'set (' + KEY[:6] + '…)' if KEY else 'MISSING'}"
          + (f"  [{key_provider(KEY) or 'unrecognised shape'}]" if KEY else ""),
          flush=True)
    _problem = config_problem()
    if _problem:
        # Two blank lines and the word twice, because this is the one message
        # that decides whether anything here works at all.
        print(f"\n  !! MISCONFIGURED: {_problem}\n", flush=True)
    print(f"  budget    {DAILY_CAP} calls or {DAILY_TOKENS:,} tokens per day"
          f"   ({VISITOR_CAP} per visitor)", flush=True)
    if PRICE_IN or PRICE_OUT:
        print(f"  prices    ${PRICE_IN}/M in, ${PRICE_OUT}/M out"
              + (f", ${PRICE_CACHED}/M cached" if PRICE_CACHED else ""),
              flush=True)
    print("  usage     GET /usage   (real numbers from the provider)", flush=True)
    # Wrapped, because this was the first thing to crash-loop the dyno: a bad
    # query inside the BANNER kept the process from ever reaching serve_forever, so
    # the app was down rather than merely un-instrumented. Nothing about printing a
    # status line should be able to stop the server starting.
    try:
        t = STORE.totals()
        print(f"  database  {t['backend']}  {t['where']}"
              + (f"   [{t['runs']} runs, {t['generations']} generations]"
                 if STORE.ok() else f"   UNAVAILABLE: {STORE.error}"), flush=True)
    except Exception as e:
        t = {}
        print(f"  database  {STORE.kind}   COULD NOT BE READ: "
              f"{type(e).__name__}: {e}", flush=True)
    if t.get("ephemeral"):
        # The single most expensive thing to learn the hard way about this setup.
        print("\n  !! SQLite on a platform dyno is EPHEMERAL — this file is "
              "destroyed on\n     every restart, including daily ones. Attach "
              "Postgres for durable history:\n"
              "       heroku addons:create heroku-postgresql:essential-0\n",
              flush=True)
    print("  dashboard GET /dashboard", flush=True)
    print("  reports   GET /runs · /run?id=… · /export.csv?id=… · /db", flush=True)
    if KEY and not _problem:
        # In a thread: a provider that takes ten seconds to answer must not delay
        # binding the port, because a platform reads a slow bind as a failed boot.
        threading.Thread(target=check_models, daemon=True).start()
    # Keep the free Render instance awake for a few days so someone can try Eden
    # without a 30-60s cold start. Render sleeps a service after 15 minutes with no
    # traffic; a request to our own public URL counts as traffic. It loads the static
    # home page only (no model calls, no tokens) and stops by itself at
    # KEEP_AWAKE_UNTIL. To end it early or extend it, set that env var (ISO time).
    # Daytime only (KEEP_AWAKE_HOURS, Chicago time) so it doesn't burn free-plan
    # hours overnight; outside the window the service sleeps as usual.
    _awake_until = os.environ.get("KEEP_AWAKE_UNTIL", "2026-10-27T18:00:00+00:00")
    _awake_hours = os.environ.get("KEEP_AWAKE_HOURS", "8-22")
    _public = (os.environ.get("RENDER_EXTERNAL_URL") or "").rstrip("/")
    if _public and _awake_until:
        from datetime import datetime, timezone
        from zoneinfo import ZoneInfo

        def _keep_awake():
            try:
                until = datetime.fromisoformat(_awake_until)
                start_h, end_h = (int(x) for x in _awake_hours.split("-"))
            except ValueError:
                print(f"  keep-awake off: bad KEEP_AWAKE_UNTIL/HOURS "
                      f"{_awake_until!r} {_awake_hours!r}", flush=True)
                return
            try:
                chicago = ZoneInfo("America/Chicago")
            except Exception:   # no tz database on the box: close enough for a window
                from datetime import timedelta
                chicago = timezone(timedelta(hours=-5))
            time.sleep(60)   # let the server bind first
            while datetime.now(timezone.utc) < until:
                if start_h <= datetime.now(chicago).hour < end_h:
                    try:
                        urllib.request.urlopen(_public + "/", timeout=30).read()
                    except Exception as e:
                        print(f"  keep-awake ping failed: {e}", flush=True)
                time.sleep(600)   # 10 minutes, under Render's 15-minute idle cutoff
            print("  keep-awake ended", flush=True)

        print(f"  awake     pinging itself {_awake_hours}h Chicago time "
              f"until {_awake_until}", flush=True)
        threading.Thread(target=_keep_awake, daemon=True).start()
    ThreadingHTTPServer.allow_reuse_address = True
    handler = functools.partial(Handler, directory=WEB)
    ThreadingHTTPServer((HOST, PORT), handler).serve_forever()
