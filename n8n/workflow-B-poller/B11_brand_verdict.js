// ─────────────────────────────────────────────────────────────
// B11 · BRAND VERDICT — Code node, mode "Run Once for All Items"
// After the LLM node (B10). Reads the model's JSON reply; the place's
// details come from the "Decide" node. If the reply is missing or isn't
// valid JSON, the draft FAILS (fail closed).
//   route 'pending' → save the draft on the row, then ask the founder in Telegram
//   route 'save'    → brand check failed: log it, this step is used up
// Rename DECIDE_NODE if your node is called something else.
// ─────────────────────────────────────────────────────────────
const DECIDE_NODE = 'Decide';
const H = 3.6e6;
const iso = ms => new Date(ms).toISOString();
function nextStepAt(r, sent, lastNudgeAt) {
  const step = sent + 1;
  if (step > 3) return '';
  const byLadder = new Date(r.invite_shared_at).getTime() + 24 * step * H;
  const byGap = lastNudgeAt ? new Date(lastNudgeAt).getTime() + 20 * H : 0;
  return iso(Math.max(byLadder, byGap));
}

const ctx = $(DECIDE_NODE).first().json;
const raw = String($input.first().json.text ?? $input.first().json.output ?? '');
let v = null;
try { v = JSON.parse(raw.slice(raw.indexOf('{'), raw.lastIndexOf('}') + 1)); } catch (e) { v = null; }

const pass = !!v && v.verdict === 'pass';
const step = ctx.draft_step;
const scores = v ? `cosy ${v.cosy} · clear ${v.clear} · no hype ${v.no_hype} · no guilt ${v.no_guilt} · respects partner ${v.respects_partner}` : 'no valid reply';
let route, row = { place_id: ctx.place_id, updated_at: ctx.now }, log;

if (pass) {
  route = 'pending';
  Object.assign(row, {
    pending_step: String(step), draft_step: String(step), draft_text: ctx.draft_text,
    draft_channel: ctx.draft_channel, force_draft: '',
  });
  log = { outcome: 'queued_for_approval', detail: `${ctx.gate_summary} · brand ${scores}` };
} else {
  route = 'save';
  Object.assign(row, {
    pending_step: '', // release the claim
    nudges_sent: String(step), force_draft: '', golden_slot: '',
    last_block: v ? `brand check: ${v.why}` : 'brand check error (failed closed)',
    next_nudge_at: step >= 3 ? '' : nextStepAt(ctx, step, ctx.last_nudge_at),
  });
  if (step >= 3) row.seat_status = 'stopped';
  log = { outcome: v ? 'blocked_by_brand_check' : 'brand_check_error',
          detail: v ? `${v.why} · suggestion for the founder: ${v.suggested_fix || '—'}` : raw.slice(0, 200) };
}

return [{
  json: {
    ...ctx, route, row,
    log: { at: ctx.now, place_id: ctx.place_id, step: String(step), ...log },
    // Ready-made Telegram text for the "Ask founder" node:
    telegram_text:
      `Step ${step} of 3 · ${ctx.place_id}\nTo: the inviter (${ctx.draft_channel})\n\n` +
      `"${ctx.draft_text}"\n\nWhen: ${ctx.golden_reason}\nRules: ${ctx.gate_summary}\nBrand: ${scores}`,
  },
}];
