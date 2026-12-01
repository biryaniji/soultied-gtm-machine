// ─────────────────────────────────────────────────────────────
// DUE FILTER — n8n Code node ("Run Once for All Items")
// Sits right after "Get places" (all rows of the Supabase places table).
//
// Picks rows that need work now:
//   · waiting places whose next_nudge_at has passed (and nothing pending)
//   · approved-but-held drafts whose send_after has passed
// Compares real Dates, never raw strings from the database.
//
// `now` comes from the tick webhook (sim clock) in the demo, or the real
// clock in production. Rename TICK_NODE to match your webhook node.
// ─────────────────────────────────────────────────────────────
const TICK_NODE = 'Tick';
let now;
try { now = new Date($(TICK_NODE).first().json.body.sim_now); } catch (e) { now = new Date(); }
if (isNaN(now)) now = new Date();

const due = [];
for (const item of $input.all()) {
  const r = item.json;
  const t = s => (s ? new Date(s) : null);
  const held = r.approved_step && t(r.send_after) && t(r.send_after) <= now;
  const nudge = r.seat_status === 'waiting' && !r.pending_step && !r.approved_step
    && t(r.next_nudge_at) && t(r.next_nudge_at) <= now;
  if (held || nudge) due.push({ json: { ...r, now: now.toISOString(), due_kind: held ? 'held' : 'nudge' } });
}
return due;
