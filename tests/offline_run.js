#!/usr/bin/env node
// ─────────────────────────────────────────────────────────────
// Offline run: Workflows A and B without n8n.
// Runs the EXACT Code-node files from n8n/ in the same order and with the
// same node names as the n8n workflows (see SETUP.md). Supabase is an
// in-memory table; the AI brand check and the founder's taps are mocked.
//
//   python3 simulator/simulate.py --dry-run | node tests/offline_run.js [--table]
// ─────────────────────────────────────────────────────────────
const fs = require('fs');
const path = require('path');
const N = path.join(__dirname, '..', 'n8n');

function node(rel) {
  const src = fs.readFileSync(path.join(N, rel), 'utf8');
  const fn = new Function('$input', '$', src); // n8n wraps Code nodes the same way
  return (items, refs = {}) => fn(
    { all: () => items.map(json => ({ json })), first: () => ({ json: items[0] }) },
    name => { if (!(name in refs)) throw new Error(`node "${name}" has not run`); return { first: () => ({ json: refs[name] }), item: { json: refs[name] } }; },
  ).map(i => i.json);
}
const A2 = node('workflow-A-events/A2_on_event.js');
const B3 = node('workflow-B-poller/B3_due_filter.js');
const B5 = node('workflow-B-poller/B5_golden_hour.js');
const B6 = node('workflow-B-poller/B6_draft.js');
const B7 = node('workflow-B-poller/B7_safety_gate.js');
const B8 = node('workflow-B-poller/B8_decide.js');
const B11 = node('workflow-B-poller/B11_brand_verdict.js');
const B15 = node('workflow-B-poller/B15_after_approval.js');

// ── mock Supabase ──
const places = new Map();
const COLS = ['place_id','inviter_user_id','inviter_tz','partner_tz','partner_nickname','consent_email','consent_push','source','seat_status','invite_token','invite_shared_at','invite_expires_at','nudges_sent','next_nudge_at','last_nudge_at','last_nudge_step','golden_slot','golden_tier','pending_step','approved_step','send_after','draft_step','draft_text','draft_channel','force_draft','last_block','joined_at','updated_at'];
const defaults = () => Object.fromEntries(COLS.map(c => [c, c === 'seat_status' ? 'no_invite' : c === 'nudges_sent' ? '0' : c.startsWith('consent') ? 'false' : '']));
function insert(row) { places.set(row.place_id, { ...defaults(), ...row }); }
function save(row) {
  const cur = places.get(row.place_id); if (!cur) return;
  for (const k of Object.keys(row)) if (!COLS.includes(k)) throw new Error(`unknown column ${k}`); // like PostgREST
  Object.assign(cur, row);
}
const C = { g: '\x1b[32m', r: '\x1b[31m', y: '\x1b[33m', c: '\x1b[36m', d: '\x1b[2m', x: '\x1b[0m' };
const colour = o => /SENT|partner_joined/.test(o) ? C.g : /blocked|cancelled|declined|error/.test(o) ? C.r : /queued|held|fault|force/.test(o) ? C.y : /golden/.test(o) ? C.d : C.c;
function writeLog(l) {
  if (!l) return;
  const ts = new Date(l.at).toLocaleString('en-GB', { timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
  console.log(`${C.d}${ts} IST${C.x}  ${(l.place_id || '').padEnd(11)} ${colour(l.outcome)}${l.outcome}${C.x}  ${l.detail}`);
}

// ── mocks for the human and the LLM ──
const awaiting = new Map(); // place_id → { manual, queued_at }
const mockLLM = () => ({ text: JSON.stringify({ cosy: 5, clear: 5, no_hype: 5, no_guilt: 5, respects_partner: 5, verdict: 'pass', why: 'warm and clear', suggested_fix: '' }) });

function approve(pid, now, approved = true) {
  awaiting.delete(pid);
  const out = B15([{ ...places.get(pid) }], { Tick: { body: { sim_now: now } }, 'Ask founder': { data: { approved } } })[0];
  save(out.row); writeLog(out.log);
}

// ── Workflow A ──
function events(e) {
  const out = A2([{ body: e }])[0];
  if (out.route === 'insert') insert(out.row);
  else if (out.route === 'update') save(out.row);
  writeLog(out.log);
  if (e.event === 'place_created' && e.demo_manual_approval) places.get(e.place_id)._manual = true;
}

// ── Workflow B ──
function tick(now) {
  for (const [pid, a] of [...awaiting]) if (!a.manual && a.queued_at < now) approve(pid, now);

  const refs = { Tick: { body: { sim_now: now } } };
  const rows = [...places.values()].map(({ _manual, ...r }) => r);  // "Get places"
  const due = B3(rows, refs);
  if (!due.length) return;
  const item = due[0];                                               // "One at a time" (Limit 1)
  const d = B8(B7(B6(B5([item]))), refs)[0];
  refs.Decide = d;
  if (d.route === 'save') { save(d.row); writeLog(d.log); return; }
  if (d.route === 'held') { approve(d.place_id, now); return; }      // B15 directly, approved earlier
  save(d.row);                                                       // "Claim"
  const v = B11([mockLLM(d)], refs)[0];                              // "Brand check" → "Brand verdict"
  save(v.row); writeLog(v.log);
  if (v.route === 'pending') awaiting.set(d.place_id, { manual: !!places.get(d.place_id)._manual, queued_at: now });
}

// ── run ──
const input = fs.readFileSync(0, 'utf8').trim().split('\n').filter(Boolean).map(l => JSON.parse(l));
for (const e of input) {
  const now = new Date(e.sim_now).toISOString();
  if (e.event === 'tick') tick(now);
  else if (e.event === 'founder_decision') { if (awaiting.has(e.place_id)) { writeLog({ at: now, place_id: e.place_id, outcome: 'founder_tapped', detail: `Approve on step ${e.step} in Telegram` }); approve(e.place_id, now, e.decision !== 'decline'); } }
  else events({ ...e, sim_now: now });
}

if (process.argv.includes('--table')) {
  console.log('\nplaces table at the end:');
  console.table([...places.values()].map(r => ({ place: r.place_id, seat_status: r.seat_status, nudges_sent: r.nudges_sent, partner_tz: r.partner_tz || '—', last_block: (r.last_block || '').slice(0, 40) })));
}
