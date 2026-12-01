// ─────────────────────────────────────────────────────────────
// B8 · DECIDE — Code node, mode "Run Once for All Items"
// After B7 Safety gate. Picks what happens to this place on this tick:
//   route 'held'  → approved earlier but held for quiet hours → go to B15
//   route 'save'  → nothing to send now (wait for golden hour, or blocked)
//   route 'brand' → passed every hard rule → "Claim" (saves pending_step) → AI brand check
// `row` goes to "Save row" / "Claim"; `log` goes to "Write log".
// Claiming BEFORE the AI call means the next tick can't draft the same place twice.
// ─────────────────────────────────────────────────────────────
const H = 3.6e6;
const iso = ms => new Date(ms).toISOString();
function nextStepAt(r, sent, lastNudgeAt) {
  const step = sent + 1;
  if (step > 3) return '';
  const byLadder = new Date(r.invite_shared_at).getTime() + 24 * step * H;
  const byGap = lastNudgeAt ? new Date(lastNudgeAt).getTime() + 20 * H : 0;
  return iso(Math.max(byLadder, byGap));
}

const j = $input.first().json;
const now = j.now;
const step = Number(j.draft_step || Number(j.nudges_sent || 0) + 1);
let route, row = { place_id: j.place_id, updated_at: now }, log = null;

if (j.due_kind === 'held') {
  route = 'held';
} else if (!j.send_now) {
  route = 'save';
  Object.assign(row, { next_nudge_at: j.send_at, golden_slot: j.golden_slot, golden_tier: j.golden_tier });
  log = { outcome: 'moved_to_golden_hour', detail: `step ${step} → ${j.golden_reason}` };
} else if (!j.gate_pass) {
  route = 'save';
  const reasons = (j.gate_reasons || []).join(' | ');
  if (/consent/i.test(reasons)) {
    Object.assign(row, { seat_status: 'no_consent', next_nudge_at: '', last_block: reasons });
    log = { outcome: 'blocked_no_consent', detail: `${reasons}. Sequence stopped; nothing will ever be sent.` };
  } else {
    // This step is used up; the next one goes back through the gate.
    Object.assign(row, {
      nudges_sent: String(step), force_draft: '', golden_slot: '', last_block: reasons,
      next_nudge_at: step >= 3 ? '' : nextStepAt(j, step, j.last_nudge_at),
    });
    if (step >= 3) row.seat_status = 'stopped';
    log = { outcome: 'blocked_by_gate', detail: `${j.gate_summary} → ${reasons}` };
  }
} else {
  route = 'brand';
  row.pending_step = String(step); // the claim
}

if (log) log = { at: now, place_id: j.place_id, step: String(step), ...log };
return [{ json: { ...j, route, row, log } }];
