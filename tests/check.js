#!/usr/bin/env node
// Assertions on the SEAT engine, using the exact n8n Code-node files.
// Run: node tests/check.js
const { execSync } = require('child_process');
const fs = require('fs'), path = require('path');
const root = path.join(__dirname, '..');
let fails = 0;
const ok = (cond, msg) => { console.log(`${cond ? 'PASS' : 'FAIL'}  ${msg}`); if (!cond) fails++; };

// ── 1) Full scenario run ──
// On Windows, "python3" is often a Microsoft Store placeholder, and "py script.py" follows
// the script's shebang back to it. So ask each candidate for the real interpreter path.
const PY = [process.env.PYTHON, 'python3', 'python', 'py'].filter(Boolean).reduce((found, c) => {
  if (found) return found;
  try { return execSync(`"${c}" -c "import sys; print(sys.executable)"`, { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim(); }
  catch (e) { return ''; } }, '');
if (!PY) { console.error('No working Python found. Set PYTHON to its path.'); process.exit(1); }
const out = execSync(`"${PY}" simulator/simulate.py --dry-run | node tests/offline_run.js --table`, { cwd: root })
  .toString().replace(/\x1b\[[0-9;]*m/g, '');
const lines = out.split('\n');
const has = (place, re) => lines.some(l => l.includes(place) && re.test(l));
const sent = place => lines.filter(l => l.includes(place) && /\bSENT\b/.test(l)).length;

ok(sent('plc_aanya') === 1 && has('plc_aanya', /partner_joined/), 'happy: one nudge, partner joins, nothing after');
ok(sent('plc_meera') === 0 && has('plc_meera', /Cancelled: Jonah joined while this was waiting/), 'race: approval after the partner joined is cancelled');
ok(sent('plc_ishaan') === 0 && has('plc_ishaan', /blocked_no_consent/), 'no consent: nothing ever sent, sequence stops');
ok(has('plc_kai', /blocked_by_gate/) && sent('plc_kai') === 2, 'bad copy: blocked at the gate, ladder continues with clean steps');
ok(sent('plc_tom') === 3 && has('plc_tom', /stopping for good/i), 'ladder: max 3 nudges, then stop');
ok(sent('plc_sam') === 3 && has('plc_sam', /moved_to_golden_hour/), 'quiet hours: 2am nudge moved to a waking hour');

// ── helpers to run single nodes ──
const node = rel => { const src = fs.readFileSync(path.join(root, 'n8n', rel), 'utf8');
  return (items, refs = {}) => new Function('$input', '$', src)(
    { all: () => items.map(json => ({ json })), first: () => ({ json: items[0] }) },
    n => { if (!(n in refs)) throw new Error(n); return { first: () => ({ json: refs[n] }) }; }).map(i => i.json); };
const B15 = node('workflow-B-poller/B15_after_approval.js');
const row = { place_id: 'p', inviter_tz: 'Asia/Kolkata', seat_status: 'waiting', nudges_sent: '0', pending_step: '1',
  draft_channel: 'email', draft_text: 'hi', invite_shared_at: '2026-11-28T00:00:00Z', invite_expires_at: '2026-12-05T00:00:00Z' };

// ── 2) After approval ──
const late = B15([row], { Tick: { body: { sim_now: '2026-11-29T18:00:00Z' } }, 'Ask founder': { data: { approved: true } } })[0];
ok(late.log.outcome === 'held' && late.row.send_after === '2026-11-30T02:30:00.000Z', 'approved at 23:30 IST → held until 08:00 IST, not sent');
const dup = B15([{ ...row, nudges_sent: '1' }], { Tick: { body: { sim_now: '2026-11-29T10:00:00Z' } } })[0];
ok(/already sent/.test(dup.log.detail), 'double tap on Approve does not send twice');
const dec = B15([row], { Tick: { body: { sim_now: '2026-11-29T10:00:00Z' } }, 'Ask founder': { data: { approved: false } } })[0];
ok(dec.log.outcome === 'declined' && dec.row.nudges_sent === '1', 'Decline skips the step instead of sending');
const okSend = B15([row], { Tick: { body: { sim_now: '2026-11-29T10:00:00Z' } }, 'Ask founder': { data: { approved: true } } })[0];
ok(okSend.log.outcome === 'SENT' && okSend.row.next_nudge_at === '2026-11-30T06:00:00.000Z', 'approved in the daytime → sent; step 2 waits for the 20h gap');

// ── 3) Gate: never message the partner ──
const B7 = node('workflow-B-poller/B7_safety_gate.js');
const g = B7([{ now: '2026-11-29T10:00:00Z', inviter_tz: 'Asia/Kolkata', inviter_user_id: 'usr_a', draft_recipient_user_id: 'usr_partner',
  draft_channel: 'email', seat_status: 'waiting', nudges_sent: '0', draft_text: 'Hello' }])[0];
ok(!g.gate_pass && g.gate_reasons.some(r => /never the partner/.test(r)), 'gate blocks any message to the partner');

// ── 4) Brand check fails closed ──
const B11 = node('workflow-B-poller/B11_brand_verdict.js');
const ctx = { place_id: 'p', now: '2026-11-29T10:00:00Z', draft_step: 1, draft_text: 'x', invite_shared_at: '2026-11-28T00:00:00Z' };
const bad = B11([{ text: 'Sorry, I cannot help with that.' }], { Decide: ctx })[0];
ok(bad.route === 'save' && bad.log.outcome === 'brand_check_error', 'unreadable AI reply → draft fails closed, nothing queued');

// ── 5) Event webhook builds clean rows ──
const A2 = node('workflow-A-events/A2_on_event.js');
const ins = A2([{ body: { event: 'place_created', place_id: 'p', user_id: 'u', timezone: 'Asia/Kolkata', consent: { email: true }, sim_now: '2026-11-29T10:00:00Z' } }])[0];
ok(ins.route === 'insert' && ins.row.consent_email === 'true' && ins.row.consent_push === 'false', 'place_created → insert row with consent flags');

console.log(fails ? `\n${fails} FAILED` : '\nAll checks passed.');
process.exit(fails ? 1 : 0);
