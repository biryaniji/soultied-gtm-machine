#!/usr/bin/env node
// Assertions on the FIND stage, using the exact n8n Code-node files.
// Run: node tests/check_find.js
const fs = require('fs'), path = require('path');
const { run, batch } = require('./offline_find');
let fails = 0;
const ok = (c, msg) => { console.log(`${c ? 'PASS' : 'FAIL'}  ${msg}`); if (!c) fails++; };

const { pre, out } = run();
const why = id => (pre.dropped.find(d => d.id === id) || {}).why;
ok(why('m05') === 'break-up or betrayal' && why('m06') === 'may be a minor' && why('m11') === 'abuse or surveillance',
  'break-ups, minors and surveillance requests never reach the AI');
ok(why('m07') === 'promotion or spam' && /last 7 days/.test(why('m08')) && why('m09') === 'duplicate',
  'spam, old posts and duplicates are dropped');
ok(!/someone@example\.com/.test(JSON.stringify(pre)), 'email address inside a post is redacted');
const extra = batch(); extra.posts[0].author = 'secret_name';
ok(!JSON.stringify(run(extra)).includes('secret_name'), 'author fields are never carried forward');
ok(out.picks.map(p => p.id).sort().join() === 'm01,m02,m03', 'three relevant posts picked (with the stub AI)');
ok(out.picks.every(p => /I'm building Soultied/.test(p.reply)), 'every suggested reply says who is writing');
ok(out.digest_text.includes('Nothing has been posted') && out.digest_text.length <= 3900,
  'digest fits one Telegram message and says nothing was posted');

for (const [name, llm] of [['prose', { text: 'Sorry, I cannot help.' }], ['API error', { error: 'quota' }], ['wrong shape', { text: '{"results":"all"}' }]]) {
  const r = run(batch(), llm).out;
  ok(!r.ai_ok && r.picks.length === 0 && /fail closed/.test(r.digest_text), `AI ${name} → nothing recommended`);
}
const odd = run(batch(), { text: JSON.stringify({ results: [null, { id: 'm01', intent: 'toString', fit: 5 },
  { id: 'm02', intent: 'ritual_ideas', fit: 99 }, { id: 'm05', intent: 'watch_together', fit: 5 }] }) }).out;
ok(odd.picks.length === 0, 'unknown intent, out-of-range fit or a dropped post id is ignored');

// the importable workflow must carry the same code as the files
const read = (...p) => fs.readFileSync(path.join(__dirname, '..', 'n8n', ...p), 'utf8').replace(/\r/g, '');
const wf = JSON.parse(read('workflows', 'Soultied_Find.json'));
const same = (name, file) => wf.nodes.find(n => n.name === name).parameters.jsCode.replace(/\r/g, '') === read('workflow-C-find', file);
ok(same('Prefilter', 'C2_prefilter.js') && same('Digest', 'C4_digest.js'), 'Soultied_Find.json matches the Code-node files');

console.log(fails ? `\n${fails} FAILED` : '\nAll checks passed.');
process.exit(fails ? 1 : 0);
