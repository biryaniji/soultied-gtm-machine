// ─────────────────────────────────────────────────────────────
// B15 · AFTER APPROVAL — Code node, mode "Run Once for All Items"
// Input: the place's row, FRESHLY re-read from Supabase (B14 "Get fresh row"),
// or the held row coming straight from the Decide node's 'held' route.
//
// Before anything goes out it checks, on the fresh row:
//   · the founder tapped Decline → skip this step
//   · the partner joined while the draft waited → cancel
//   · the place stopped / the step was already sent / the invite expired → cancel
//   · it's quiet hours for the inviter → hold until 08:00 their time
// Output: route ('save'), row, log, founder_reply (for the Telegram reply node)
// ─────────────────────────────────────────────────────────────
const TICK_NODE = 'Tick';
const ASK_NODE = 'Ask founder';
const H = 3.6e6;
const iso = ms => new Date(ms).toISOString();
function nextStepAt(r, sent, lastNudgeAt) {
  const step = sent + 1;
  if (step > 3) return '';
  const byLadder = new Date(r.invite_shared_at).getTime() + 24 * step * H;
  const byGap = lastNudgeAt ? new Date(lastNudgeAt).getTime() + 20 * H : 0;
  return iso(Math.max(byLadder, byGap));
}

const r = $input.first().json; // fresh row
let now;
try { now = new Date($(TICK_NODE).first().json.body.sim_now); } catch (e) { now = new Date(); }
if (isNaN(now)) now = new Date();
const nowIso = now.toISOString();

// Did the founder approve? (The held path never reached Telegram this run: it was approved earlier.)
let approved = true;
try {
  const a = $(ASK_NODE).first().json;
  // Telegram "Send and Wait" → a.data.approved · Wait-node link → a.query.approved
  const q = a && a.query && a.query.approved;
  approved = !((a && a.data && a.data.approved === false) || String(q) === 'false');
} catch (e) { /* held path */ }

const step = Number(r.pending_step || r.approved_step || r.draft_step);
const sent = Number(r.nudges_sent || 0);
const who = r.partner_nickname || 'the partner';
const tz = r.inviter_tz || 'UTC';
const hourAt = t => Number(new Intl.DateTimeFormat('en-GB', { timeZone: tz, hour: 'numeric', hourCycle: 'h23' })
  .formatToParts(t).find(p => p.type === 'hour').value);

let outcome, detail, row = { place_id: r.place_id, updated_at: nowIso };
const clearPending = { pending_step: '', approved_step: '', send_after: '' };

if (!approved) {
  outcome = 'declined';
  detail = `Founder declined step ${step}. Skipping it.`;
  Object.assign(row, clearPending, { nudges_sent: String(step), golden_slot: '',
    next_nudge_at: step >= 3 ? '' : nextStepAt(r, step, r.last_nudge_at) });
  if (step >= 3) row.seat_status = 'stopped';
} else if (r.seat_status === 'seated') {
  outcome = 'cancelled'; detail = `Cancelled: ${who} joined while this was waiting for approval.`;
  Object.assign(row, clearPending);
} else if (r.seat_status !== 'waiting') {
  outcome = 'cancelled'; detail = `Cancelled: this place is now "${r.seat_status}".`;
  Object.assign(row, clearPending);
} else if (sent >= step) {
  outcome = 'cancelled'; detail = `Cancelled: step ${step} was already sent.`;
  Object.assign(row, clearPending);
} else if (r.invite_expires_at && now >= new Date(r.invite_expires_at)) {
  outcome = 'cancelled'; detail = 'Cancelled: the invite link has expired.';
  Object.assign(row, clearPending, { seat_status: 'stopped', next_nudge_at: '' });
} else if (hourAt(now) >= 23 || hourAt(now) < 8) {
  let t = new Date(now);
  while (hourAt(t) !== 8) t = new Date(t.getTime() + 15 * 60000);
  outcome = 'held'; detail = `Approved. Holding until 08:00 their time (quiet hours).`;
  Object.assign(row, { pending_step: '', approved_step: String(step), send_after: t.toISOString() });
} else {
  // ✉ This is where a real send node (email / push) goes. The demo logs it as SENT.
  outcome = 'SENT'; detail = `Step ${step} to the inviter by ${r.draft_channel}: "${r.draft_text}"`;
  Object.assign(row, clearPending, {
    nudges_sent: String(step), last_nudge_at: nowIso, last_nudge_step: String(step), golden_slot: '', force_draft: '',
    next_nudge_at: step >= 3 ? '' : nextStepAt(r, step, nowIso),
  });
  if (step >= 3) { row.seat_status = 'stopped'; detail += ' · ladder finished, stopping for good'; }
}

return [{
  json: {
    route: 'save', row,
    log: { at: nowIso, place_id: r.place_id, step: String(step), outcome, detail },
    founder_reply: `${outcome === 'SENT' ? '✉' : outcome === 'held' ? '⏸' : '✖'} ${r.place_id}: ${detail}`,
  },
}];
