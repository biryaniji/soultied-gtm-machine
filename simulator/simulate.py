#!/usr/bin/env python3
"""
Soultied mock event runner. Python standard library only.

Plays the starter-pack events (page 11 of the case) for a few made-up
places, plus a simulated clock, so the whole 72-hour SEAT ladder runs in
about 30 seconds on camera.

  # see the timeline without sending anything
  python3 simulate.py --dry-run

  # fire it at your n8n webhooks (24 sim-hours ≈ 7 real seconds)
  python3 simulate.py --base http://localhost:5678/webhook --pace 0.15

  # one scenario only, pausing at the race so you can tap Telegram live
  python3 simulate.py --base ... --scenario race --interactive

Two webhooks in n8n:
  POST {base}/soultied-events   one starter-pack event
  POST {base}/soultied-tick     {"event":"tick","sim_now": ISO}  → the poller

Every payload carries sim_now. The n8n code nodes read `now` from it,
so the demo is deterministic: same input, same run, every time.
All people here are made up. Aanya & Rohan are Soultied's demo couple.
"""
import argparse, json, secrets, sys, time, urllib.request
from datetime import datetime, timedelta, timezone

START = datetime.fromisoformat("2026-11-27T21:14:05+05:30")
HORIZON_H = 100
TICK_MIN = 30      # the real poller runs every 15 min; 30 sim-min keeps the video short


def tok():
    # Opaque, unguessable invite token. Never names, never the place_id.
    return secrets.token_urlsafe(12)


def place(pid, inviter_uid, country, inviter_tz, partner_tz, nickname,
          consent, source="reddit", manual=False):
    return {
        "event": "place_created", "place_id": pid, "user_id": inviter_uid,
        "country": country, "timezone": inviter_tz, "source": source,
        "consent": consent,
        # From "Set the Room Window": the inviter picks both cities so the
        # room shows both skies. Optional: may be empty.
        "partner_tz": partner_tz, "partner_nickname": nickname,
        "demo_manual_approval": manual,
    }


def invite(pid, uid, token, channel="whatsapp"):
    return {"event": "invite_shared", "place_id": pid, "user_id": uid,
            "channel": channel, "invite_token": token}


def joined(pid, partner_uid):
    return {"event": "partner_joined", "place_id": pid, "user_id": partner_uid}


def scenarios():
    yes = {"email": True, "push": False}
    no = {"email": False, "push": False}
    t = {k: tok() for k in "abcdef"}
    return {
        # A · Happy path: nudge at the golden hour, partner joins, rest cancelled
        "happy": [
            (0.00, place("plc_aanya", "usr_aanya", "IN", "Asia/Kolkata", "Europe/London", "Rohan", yes, "reddit")),
            (0.10, invite("plc_aanya", "usr_aanya", t["a"])),
            (30.0, joined("plc_aanya", "usr_rohan")),
        ],
        # B · Race: Telegram draft is pending when the partner joins → approval aborts
        "race": [
            (0.00, place("plc_meera", "usr_meera", "IN", "Asia/Kolkata", "America/Toronto", "Jonah", yes, "search", manual=True)),
            (0.20, invite("plc_meera", "usr_meera", t["b"])),
            # times chosen to land while step 1 waits in Telegram (see README)
            (36.0, joined("plc_meera", "usr_jonah")),
            (36.5, {"event": "founder_decision", "place_id": "plc_meera", "step": 1, "decision": "approve"}),
        ],
        # C · No consent: inviter said no to email and push → gate blocks, nothing sent
        "noconsent": [
            (0.00, place("plc_ishaan", "usr_ishaan", "IN", "Asia/Kolkata", "Europe/Berlin", "Lena", no, "instagram")),
            (0.30, invite("plc_ishaan", "usr_ishaan", t["c"])),
        ],
        # D · Quiet hours: invite sent at ~2am New York → the 24h nudge falls at 2am
        #     too, so the golden hour moves it to a waking hour
        "quiet": [
            (15.20, place("plc_sam", "usr_sam", "US", "America/New_York", "Asia/Kolkata", "Priya", yes, "direct")),
            (15.30, invite("plc_sam", "usr_sam", t["d"])),
        ],
        # E · Fault injection: hype-and-guilt copy → hard rules block it
        "badcopy": [
            (0.00, place("plc_kai", "usr_kai", "AU", "Australia/Sydney", "Asia/Dubai", "Noor", yes, "producthunt")),
            (0.40, invite("plc_kai", "usr_kai", t["e"])),
            (23.9, {"event": "demo_force_draft", "place_id": "plc_kai",
                    "text": "Unlock premium engagement features now!! Don't leave Noor waiting."}),
        ],
        # F · Full ladder: city unknown, nobody joins → 3 nudges, then it stops
        "ladder": [
            (0.00, place("plc_tom", "usr_tom", "PT", "Europe/Lisbon", "", "Ana", yes, "search")),
            (0.15, invite("plc_tom", "usr_tom", t["f"])),
        ],
    }


def build_timeline(selected, horizon_h=HORIZON_H, suffix=""):
    events = []
    for name, evs in scenarios().items():
        if selected and name not in selected:
            continue
        for off, ev in evs:
            if off > horizon_h:
                continue
            at = START + timedelta(hours=off)
            ev = dict(ev)
            if suffix and "place_id" in ev:
                ev["place_id"] = ev["place_id"] + suffix   # fresh place every run: no leftovers
            events.append((at, dict(ev, scenario=name,
                                    at=at.isoformat(), sim_now=at.isoformat())))
    for k in range(1, int(horizon_h * 60 // TICK_MIN) + 1):
        at = START + timedelta(minutes=k * TICK_MIN)
        events.append((at, {"event": "tick", "sim_now": at.isoformat()}))
    events.sort(key=lambda x: (x[0], x[1]["event"] == "tick"))
    return [e for _, e in events]


def post(url, payload):
    req = urllib.request.Request(url, data=json.dumps(payload).encode(),
                                 headers={"Content-Type": "application/json"})
    try:
        with urllib.request.urlopen(req, timeout=15) as r:
            return r.status
    except Exception as e:  # keep the demo running; show the error
        return f"ERR {e}"


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--base", help="n8n webhook base, e.g. http://localhost:5678/webhook")
    ap.add_argument("--dry-run", action="store_true", help="print JSONL, send nothing")
    ap.add_argument("--pace", type=float, default=0.15, help="real seconds per 30-min tick (0.15 → ~30s for 100 sim-hours)")
    ap.add_argument("--scenario", action="append", help="happy, race, noconsent, quiet, badcopy, ladder")
    ap.add_argument("--hours", type=float, default=HORIZON_H,
                    help="stop the sim clock after this many hours (happy: 32, race: 38, badcopy: 26)")
    ap.add_argument("--clean-ids", action="store_true",
                    help="use plain place ids (plc_tom). Only after `truncate places; truncate log;`")
    ap.add_argument("--interactive", action="store_true",
                    help="pause at the race so a person can tap Telegram live")
    a = ap.parse_args()

    suffix = "" if a.clean_ids else "-" + secrets.token_hex(2)
    timeline = build_timeline(set(a.scenario or []), a.hours, suffix)
    if suffix:
        print(f"Run id {suffix}: places are named e.g. plc_tom{suffix} (use --clean-ids for plain names after a truncate)", file=sys.stderr)
    if a.dry_run or not a.base:
        for ev in timeline:
            print(json.dumps(ev))
        return

    for ev in timeline:
        kind = ev["event"]
        if kind == "founder_decision":
            # In live mode a person decides, in Telegram. We only prompt.
            if a.interactive:
                input(f"\n  ▶ Now tap APPROVE in Telegram for {ev['place_id']} step {ev['step']}, then press Enter… ")
            continue
        if kind == "partner_joined" and a.interactive:
            hint = ("leave the Telegram draft alone (the race)" if ev.get("scenario") == "race"
                    else "tap Approve in Telegram first if a draft is waiting")
            input(f"\n  ▶ {ev['place_id']}: partner is about to join. {hint}, then press Enter… ")
        url = f"{a.base}/soultied-tick" if kind == "tick" else f"{a.base}/soultied-events"
        status = post(url, ev)
        label = ev["sim_now"][:16].replace("T", " ")
        if kind != "tick":
            print(f"[{label}] {kind:<18} {ev.get('place_id',''):<12} → {status}")
        else:
            sys.stdout.write(f"\r[{label}] tick → {status}   ")
            sys.stdout.flush()
        time.sleep(a.pace if kind == "tick" else 2.0)  # give n8n time to finish writing each event
    print("\nDone.")


if __name__ == "__main__":
    main()
