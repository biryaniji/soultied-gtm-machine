# Soultied GTM machine · SEAT engine

Case Union 4.0 · AI & Analytics Wing. Built on n8n, Supabase, Telegram and Gemini.

**What it does:** gets the second person into a Soultied place. When someone builds a place
and their partner hasn't joined, the engine picks a moment when *both* are awake, drafts a warm
nudge **to the inviter only**, runs it through 20+ hard rules and an AI brand check, asks the
founder in Telegram, then **re-checks the partner hasn't joined** before sending. Max 3 nudges, then it stops.

## Quick start for teammates (~20 min)

1. **Run n8n:** `npm install -g n8n` then `n8n start` → http://localhost:5678
2. **Supabase:** new project → SQL Editor → run `n8n/supabase_setup.sql`
   (for the demo: `alter table places disable row level security; alter table log disable row level security;`)
3. **Import the workflows:** in n8n, **+ → Workflow → ⋯ → Import from File**:
   `n8n/workflows/Soultied_Events.json`, then a second workflow with `n8n/workflows/Soultied_Poller.json`
4. **Fill in your own details** (they were removed from these files):
   - every HTTP node: replace `YOUR-PROJECT` in the URL with your Supabase project ref, and pick your **Supabase API** credential (Host + **secret** key)
   - `Notify founder` and `Tell founder`: your **Telegram** credential (BotFather token) and your chat ID
   - `Google Gemini Chat Model` under Brand check: your Gemini API key (free at aistudio.google.com)
5. **Publish** both workflows.
6. **Run a scenario:**
   ```bash
   python simulator/simulate.py --base http://127.0.0.1:5678/webhook --scenario ladder --hours 30 --pace 0.4
   ```
   After ~20s, a Telegram draft arrives with Approve/Decline links (open them on the n8n machine).
   Supabase `log` shows `queued_for_approval` → `SENT`.

Scenarios: `happy`, `race` (partner joins while the draft waits → cancelled), `noconsent`, `quiet`, `badcopy`, `ladder`.
Test the logic without n8n: `node tests/check.js`

---

# FIND listener (stage 1)

A day's batch of public posts → hard rules (drops possible minors, crisis, break-ups, abuse or
tracking, explicit, spam, duplicates, old posts; redacts contact details; never copies author names)
→ one Gemini call that only **labels** intent → one Telegram digest with fixed starting replies that
say who is writing. **Nothing is ever posted automatically.** If the AI fails, nothing is recommended.

The demo uses made-up posts (`simulator/mock_posts.json`). A live collector and a daily schedule are not built.

**Setup (with n8n and the Telegram and Gemini credentials from above; no Supabase needed):**
1. Import `n8n/workflows/Soultied_Find.json` as a new workflow.
2. `Google Gemini Chat Model`: pick your Gemini credential. `Send digest`: pick your Telegram credential and set your chat ID.
3. Publish it.
4. Send the batch (on Windows use `python`):
   ```bash
   python simulator/find.py --base http://127.0.0.1:5678/webhook
   ```
5. The digest arrives in Telegram. If it says AI sorting failed, open the `Sort intent` node's output.

Without n8n: `node tests/check_find.js` (12 checks) and `node tests/offline_find.js`
(prints a sample digest; the AI is replaced by a keyword stub there).

Code: `n8n/workflow-C-find/` (C2 prefilter · C3 AI prompt · C4 digest).

---

# Soultied SEAT engine: the Same Moment Engine, stage 2

Gets the second person into the room. Every nudge goes to the **inviter only**,
at a time that suits both time zones. It passes hard rules, an AI brand check,
and the founder's tap in Telegram, then re-checks that the partner still
hasn't joined before anything goes out.

```
soultied-machine/
├── SETUP.md                  ← start here: step-by-step n8n + Supabase + Telegram setup
├── n8n/supabase_setup.sql    the state tables (places, log)
├── n8n/workflow-A-events/    Code for workflow A (events → database)
├── n8n/workflow-B-poller/    Code for workflow B, numbered by node: B3 due filter · B5 golden hour · B6 draft ·
│                             B7 safety gate · B8 decide · B10 brand-check prompt · B11 brand verdict · B15 after approval
├── simulator/simulate.py     mock starter-pack events + a simulated clock (Python standard library only)
├── tests/offline_run.js      runs the exact n8n Code files without n8n (backup demo)
├── tests/check.js            13 assertions: race, consent, caps, quiet hours, double tap, decline, fail-closed AI, partner never messaged
└── web/invite.html           the page the partner sees from the invite link
```

## 0 · Check it works (no setup needed)

```bash
node tests/check.js                                              # expect: All checks passed.
python3 simulator/simulate.py --dry-run | node tests/offline_run.js --table
```

The second command prints the full story for 6 made-up places:

| Scenario | What it proves |
|---|---|
| `happy` Aanya → Rohan (Delhi/London) | nudge at the golden hour, partner joins, nothing after |
| `race` Meera → Jonah (Delhi/Toronto) | draft waiting in Telegram, partner joins, the approval is **cancelled** |
| `noconsent` Ishaan → Lena | email and push both off → gate blocks, the sequence stops, nothing is ever sent |
| `quiet` Sam → Priya (New York/Delhi) | a nudge due at 2am New York is moved to 08:14 New York (Priya's evening) |
| `badcopy` Kai → Noor | injected hype-and-guilt copy → blocked on 5 brand rules, logged |
| `ladder` Tom → Ana (city not set) | falls back to the inviter's evening; 3 nudges max, then stops for good |

## 1–3 · Setup, wiring and running it live

See **SETUP.md**.

## 4 · The invite page

Open `web/invite.html` locally (double-click it, or run `python3 -m http.server` in `web/` and open http://localhost:8000/invite.html?demo=1).
- `?demo=1` shows a small badge when `partner_joined` fires.
- Set `CONFIG.webhook` at the top of the file to your Events webhook URL. Then **Take your seat** sends a real `partner_joined`, the `places` row flips to `seated` on camera, and the pending nudge is cancelled.
- `?invite=used-demo` and `?invite=expired-demo` show the other two states.
- `?og=1` renders the 1200×630 link-preview card. Screenshot it as `og-card.png` (in a browser where Pixelify Sans has loaded).
- The two characters are placeholders. Swap in the starter-pack sprites for the final video.
- In the demo the page and n8n both run on your laptop. A page served from a public https site may be blocked by the browser from calling localhost.

## 4b · The founder console (live frontend)

`web/console.html` runs the real n8n Code files in the browser. No n8n, Supabase or server needed. Double-click it.
Pick a scenario → **Play**. Watch the `places` table and event log update, tap **Approve / Decline** on the Telegram-style drafts yourself,
or inject **Partner joins** / **Force bad copy** at any moment. The **FIND listener** tab runs the mock-post batch through the hard rules and shows the digest.
After editing any file in `n8n/`, rebuild with `node web/build-console.js` (it bakes the code into the page).

## 5 · A 30-second demo segment for the video

Split screen: the Supabase `places` and `log` tables on the left, n8n executions and Telegram on the right.

1. Open the invite page → "Aanya made a place for you two" (first 20 seconds of the video).
2. `simulate.py --scenario race --interactive` → the step-1 draft lands in Telegram.
3. Press Enter → the partner joins → the row flips `waiting → seated`.
4. Tap **Approve** → *"Cancelled: Jonah joined while this was waiting for approval."*
5. `--scenario badcopy` → the gate blocks "Unlock premium engagement features now!!" on 5 rules.

## Ground rules this enforces (the 15% "responsible by design" criterion)
- Never contacts the partner before they say yes. The gate checks the recipient on every message.
- Only sends on a channel the inviter consented to. No consent → nothing, ever.
- Max 3 nudges, at least 20h apart, never between 23:00 and 08:00 the inviter's time.
- A person approves every message. Hard rules run before AI, and AI failures fail closed.
- Invite tokens are random, single-use and expire after 7 days. Never names, never the place_id.
- All people in the mock data are made up. Aanya & Rohan are Soultied's demo couple.
