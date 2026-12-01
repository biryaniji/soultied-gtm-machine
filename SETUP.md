# Put the SEAT engine into n8n: step by step

About 2–3 hours the first time. You'll build **two workflows**:

- **A · Events**: receives Soultied events (place created, invite shared, partner joined) and updates the database.
- **B · Poller**: every tick, finds a place whose nudge is due, picks the golden hour, drafts, checks the rules and the brand, asks you in Telegram, then sends or cancels.

Every Code node's JavaScript is a file in `n8n/`, numbered in the order you add the nodes. **Name the nodes exactly as written here.** Some code refers to other nodes by name (`Tick`, `Decide`, `Ask founder`, `Brand verdict`).

Before you start, run `node tests/check.js` and make sure it prints `All checks passed.`

---

## Part 1 · Install and accounts (≈20 min)

**1. Run n8n**
```bash
npx n8n            # needs Node 20+.  Or:  docker run -it --rm -p 5678:5678 -v n8n_data:/home/node/.n8n docker.n8n.io/n8nio/n8n
```
Open http://localhost:5678 and create the owner account.

**2. Supabase (the state table)**
1. supabase.com → New project. Wait for it to start.
2. **SQL Editor** → paste all of `n8n/supabase_setup.sql` → **Run**. You now have tables `places` and `log`.
3. **Project Settings → API**: copy the **Project URL** (`https://xxxx.supabase.co`) and the **service_role / secret key**. Keep the key private; never put it in the invite page.

**3. Telegram bot**
1. In Telegram, message **@BotFather** → `/newbot` → pick a name → copy the **token**.
2. Send your new bot any message ("hi").
3. In a browser, open `https://api.telegram.org/bot<TOKEN>/getUpdates` and copy `"chat":{"id": …}`. That's your **chat ID**.
4. For the demo, use **Telegram Desktop or Web on the same laptop** as n8n. The Approve/Decline buttons open a `localhost` link, which only works on that laptop.

**4. Credentials in n8n** (left sidebar → Credentials → Add)
- **Supabase API**: Host = your Project URL, Service Role Secret = your key.
- **Telegram API**: Access Token = the bot token.
- **Anthropic** (or OpenAI): your API key. A small, fast model is plenty.

---

## Part 2 · Workflow A · Events (≈20 min)

New workflow → name it **Soultied · Events**.

| # | Node type | Name | Settings |
|---|---|---|---|
| A1 | Webhook | `Events` | HTTP Method **POST** · Path **soultied-events** · Respond **Immediately** · Options → Allowed Origins (CORS) **\*** |
| A2 | Code | `On event` | Paste `workflow-A-events/A2_on_event.js` |
| A3 | Switch | `Route` | Mode **Rules**. Rule 1: `{{ $json.route }}` *is equal to* `insert`. Rule 2: `{{ $json.route }}` *is equal to* `update` |
| A4 | HTTP Request | `Insert place` | from Route output 1, see "Supabase HTTP nodes" below |
| A5 | HTTP Request | `Save row` | from Route output 2 |
| A6 | HTTP Request | `Write log` | connect **from `On event` directly** (a second line out of A2, parallel to the Switch) |

### Supabase HTTP nodes (used in both workflows)
All of them: **Authentication → Predefined Credential Type → Supabase API**. Turn on **Send Headers** and add `Prefer` = `return=representation`. Turn on **Send Body** → Body Content Type **JSON** → Specify Body **Using JSON**.

| Name | Method | URL | JSON body |
|---|---|---|---|
| `Insert place` | POST | `https://xxxx.supabase.co/rest/v1/places` | `{{ JSON.stringify($json.row) }}` |
| `Save row` | PATCH | `https://xxxx.supabase.co/rest/v1/places?place_id=eq.{{ $json.row.place_id }}` | `{{ JSON.stringify($json.row) }}` |
| `Write log` | POST | `https://xxxx.supabase.co/rest/v1/log` | `{{ JSON.stringify($json.log) }}` |

If "Supabase API" isn't offered in the HTTP node, use **Generic → Header Auth** with name `apikey` = your key, and add a header `Authorization` = `Bearer <your key>`.

**Activate** the workflow: the toggle at the top right (called *Publish* in newer n8n). The production URL `http://localhost:5678/webhook/soultied-events` only works once it's active.

**Test A:**
```bash
python3 simulator/simulate.py --base http://localhost:5678/webhook --scenario happy --hours 1
```
Supabase → Table Editor → `places` should show `plc_aanya` with `seat_status = waiting`, and `log` should have 2 rows.

---

## Part 3 · Workflow B · Poller (≈60–90 min)

New workflow → **Soultied · Poller**. Tip: copy `Save row` and `Write log` from workflow A (select, Ctrl+C, Ctrl+V); you need several copies.

```
Tick → Get places → Due filter → One at a time → Golden hour → Draft → Safety gate → Decide → Route
  Route "save"  → Save row  +  Write log
  Route "brand" → Claim → Brand check → Brand verdict → Pass?
                     Pass? true  → Save pending → Ask founder → Get fresh row → After approval → Save row + Write log + Tell founder
                     Pass? false → Save row + Write log
                  (Brand verdict also → Write log, in parallel)
  Route "held"  → Get fresh row  (same node as above)
```

| # | Node type | Name | Settings |
|---|---|---|---|
| B1 | Webhook | `Tick` | POST · Path **soultied-tick** · Respond **Immediately** |
| B2 | HTTP Request | `Get places` | GET `https://xxxx.supabase.co/rest/v1/places?select=*` · Supabase API credential · no body |
| B3 | Code | `Due filter` | paste `B3_due_filter.js` |
| B4 | Limit | `One at a time` | Max Items **1** |
| B5 | Code | `Golden hour` | paste `B5_golden_hour.js` |
| B6 | Code | `Draft` | paste `B6_draft.js` |
| B7 | Code | `Safety gate` | paste `B7_safety_gate.js` |
| B8 | Code | `Decide` | paste `B8_decide.js` (the name must be exactly **Decide**) |
| B9 | Switch | `Route` | Rules on `{{ $json.route }}`: = `save` · = `brand` · = `held` (3 outputs) |
| — | HTTP (copy of Save row) | `Save row` + `Write log` | from Route output **save**, both connected in parallel |
| B10a | HTTP (copy of Save row) | `Claim` | from Route output **brand** |
| B10 | Basic LLM Chain | `Brand check` | Prompt **Define below**: the *User message* from `B10_brand_check_prompt.md`. Add a **System** message with its system prompt. Attach a Chat Model sub-node (Anthropic, small model, temperature 0). Settings → On Error → **Continue** |
| B11 | Code | `Brand verdict` | paste `B11_brand_verdict.js` (must be named **Brand verdict**) |
| — | HTTP (copy) | `Write log` | from Brand verdict, in parallel to Pass? |
| B12 | If | `Pass?` | `{{ $json.route }}` is equal to `pending` |
| B13 | HTTP (copy of Save row) | `Save pending` | from Pass? **true** |
| B13b | Telegram | `Ask founder` | Operation **Send and Wait for Response** · Chat ID = yours · Message `{{ $('Brand verdict').first().json.telegram_text }}` · Response Type **Approval** · allow Approve **and** Decline |
| B14 | HTTP Request | `Get fresh row` | GET `https://xxxx.supabase.co/rest/v1/places?place_id=eq.{{ $('Decide').first().json.place_id }}` · Supabase API. Also connect Route output **held** into this node |
| B15 | Code | `After approval` | paste `B15_after_approval.js` |
| — | HTTP (copies) | `Save row` + `Write log` | from After approval, in parallel |
| B16 | Telegram | `Tell founder` | Send Message · Chat ID = yours · Text `{{ $json.founder_reply }}`, also from After approval |
| — | HTTP (copies) | `Save row` + `Write log` | from Pass? **false** |

**Activate** workflow B.

**Why some pieces exist:**
- **Claim** marks the place as pending *before* the AI call, so a fast second tick can't draft it twice.
- **Get fresh row** re-reads the database *after* your tap. That's what cancels a nudge if the partner joined while it waited.
- **One at a time** handles one place per tick. That keeps every `$('Node')` reference simple; the next tick picks up the next place.

---

## Part 4 · Run the demo scenarios

Reset between takes: Supabase SQL Editor → `truncate places; truncate log;`

```bash
# Happy path: approve the Telegram message when it arrives, then press Enter for Rohan to join
python3 simulator/simulate.py --base http://localhost:5678/webhook --scenario happy --hours 32 --pace 0.4 --interactive

# The race: DON'T approve; press Enter (Jonah joins), THEN tap Approve → "Cancelled: Jonah joined…"
python3 simulator/simulate.py --base http://localhost:5678/webhook --scenario race --hours 38 --pace 0.4 --interactive

# Bad copy: the gate blocks it; check the log table
python3 simulator/simulate.py --base http://localhost:5678/webhook --scenario badcopy --hours 26 --pace 0.4
```
Keep `--pace` at **0.4 or slower** when n8n is running live. Faster than that, ticks pile up while the AI call is still running.

**Invite page live:** open `web/invite.html?demo=1` and set `CONFIG.webhook` at the top of the file to `http://localhost:5678/webhook/soultied-events`. Clicking *Take your seat* sends a real `partner_joined` for `plc_aanya`.

---

## If something breaks

| Symptom | Fix |
|---|---|
| Webhook returns 404 | The workflow isn't active, or the path is mistyped. Test URLs (`/webhook-test/`) only work while "Listen for test event" is on |
| `node "Tick" has not run` / "Referenced node is unexecuted" | A node name doesn't match. Rename it exactly: `Tick`, `Decide`, `Brand verdict`, `Ask founder` |
| HTTP 400 from Supabase "Could not find the 'x' column" | The table is missing a column. Re-run `supabase_setup.sql`, or add the column |
| HTTP 401 from Supabase | Wrong key. Use the service_role / secret key, not the anon key |
| Nothing happens on ticks | Check `places.next_nudge_at`; step 1 is due 24 sim-hours after the invite. Run with `--hours 32` or more |
| Telegram buttons open a page that won't load | Open them on the laptop running n8n (Telegram Desktop or Web) |
| Brand check always fails | Open the Brand verdict input. The model must reply with JSON only; set temperature 0 |
| Two Telegram messages for the same place | `--pace` is too fast. Use 0.4 or slower |

When it works, the executions list in n8n shows each tick, the `log` table reads like the story of every couple, and `places` shows the rows changing. Keep both open side by side for the video.
