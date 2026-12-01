// ─────────────────────────────────────────────────────────────
// SAFETY GATE (hard rules) — n8n Code node ("Run Once for All Items")
//
// Deterministic rules that run BEFORE the AI brand check and BEFORE a
// person sees anything. No AI here on purpose: these must never be
// "probably fine".
//
// Output adds: gate_pass (bool), gate_reasons (blocked rules),
//              gate_checks (every rule with pass/fail, for the demo log)
// Route with an IF node on gate_pass.
// ─────────────────────────────────────────────────────────────

const RULES = {
  maxNudges: 3,
  minGapHours: 20,
  quietStart: 23, // recipient local time
  quietEnd: 8,
  maxLength: 320,
  allowedDomains: ['soultied.app'],
};

// [pattern, label] — brand voice rules from the case's starter pack
const BANNED = [
  [/revolution(is|iz)e|revolutionary/i, 'No hype words ("revolutionise")'],
  [/\bunlock/i, 'No "unlock"'],
  [/\bpremium\b/i, 'Say "Plus", not "premium"'],
  [/\bengagement\b/i, 'No jargon ("engagement")'],
  [/game[- ]?changer|next[- ]level|supercharge/i, 'No hype phrases'],
  [/!{2,}/, 'No "!!"'],
  [/\b(act now|last chance|hurry|limited time|don'?t miss)\b/i, 'No pressure tactics'],
  [/\b(don'?t (leave|let)\b|abandon|ignor(e|ing)|left (them|him|her) waiting|lonely)/i, 'No guilt-tripping the partner'],
  [/\b(sex|sexy|nude|naked|horny|nsfw)\b/i, 'Nothing explicit'],
];

function localHour(date, tz) {
  const h = new Intl.DateTimeFormat('en-GB', { timeZone: tz, hour: 'numeric', hourCycle: 'h23' })
    .formatToParts(date).find(p => p.type === 'hour').value;
  return Number(h);
}

function check(j) {
  const now = new Date(j.now || Date.now());
  const text = String(j.draft_text || '');
  const checks = [];
  const add = (rule, ok, detail = '') => checks.push({ rule, ok, detail });

  // ── People & consent ──
  add('Recipient is the inviter, never the partner',
    j.draft_recipient_user_id && j.draft_recipient_user_id === j.inviter_user_id,
    `to=${j.draft_recipient_user_id}`);
  add('Inviter consented to this channel', !!j.draft_channel,
    j.draft_channel ? `channel=${j.draft_channel}` : 'no consented channel (email=false, push=false)');

  // ── State ──
  add('Place is still waiting for its second seat', j.seat_status === 'waiting', `seat_status=${j.seat_status}`);
  add(`At most ${RULES.maxNudges} nudges per place`, Number(j.nudges_sent || 0) < RULES.maxNudges,
    `already sent=${j.nudges_sent || 0}`);
  if (j.last_nudge_at) {
    const gapH = (now - new Date(j.last_nudge_at)) / 3.6e6;
    add(`At least ${RULES.minGapHours}h since the last nudge`, gapH >= RULES.minGapHours, `${gapH.toFixed(1)}h`);
  }
  if (j.invite_expires_at) {
    add('Invite link has not expired', now < new Date(j.invite_expires_at), `expires ${j.invite_expires_at}`);
  }

  // ── Timing ──
  const h = localHour(now, j.inviter_tz || 'UTC');
  add('Not in quiet hours (23:00–08:00 recipient time)', !(h >= RULES.quietStart || h < RULES.quietEnd),
    `recipient local hour=${h}`);

  // ── Copy ──
  add('Message is not empty', text.trim().length > 0);
  add(`Under ${RULES.maxLength} characters`, text.length <= RULES.maxLength, `${text.length} chars`);
  for (const [re, label] of BANNED) {
    const m = text.match(re);
    add(`Brand: ${label}`, !m, m ? `found "${m[0]}"` : '');
  }
  const mentionsStitches = /stitch/i.test(text);
  add('Brand: "stitches" explained if used',
    !mentionsStitches || /(little currency|decorat)/i.test(text));
  const mentionsAfterDark = /after dark/i.test(text);
  add('Brand: "After dark" explained if used', !mentionsAfterDark || /flirt/i.test(text));
  const domains = [...text.matchAll(/https?:\/\/([^\/\s?]+)/gi)].map(m => m[1].toLowerCase());
  const bad = domains.filter(d => !RULES.allowedDomains.some(a => d === a || d.endsWith('.' + a)));
  add('Links only to soultied.app', bad.length === 0, bad.join(', '));

  const failed = checks.filter(c => !c.ok);
  return {
    gate_pass: failed.length === 0,
    gate_reasons: failed.map(c => c.detail ? `${c.rule} — ${c.detail}` : c.rule),
    gate_checks: checks,
    gate_summary: failed.length === 0
      ? `PASS · ${checks.length}/${checks.length} rules`
      : `BLOCKED · ${failed.length} rule(s): ${failed.map(c => c.rule).join('; ')}`,
  };
}

return $input.all().map(item => ({ json: { ...item.json, ...check(item.json) } }));
