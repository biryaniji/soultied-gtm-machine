#!/usr/bin/env node
// Runs the exact FIND Code-node files without n8n.
// The AI is a KEYWORD STUB here. It proves the plumbing and the hard rules,
// not how well Gemini sorts posts.
//   node tests/offline_find.js
const fs = require('fs'), path = require('path');
const root = path.join(__dirname, '..');

function node(rel) {
  const src = fs.readFileSync(path.join(root, 'n8n', rel), 'utf8');
  const fn = new Function('$input', '$', src);
  return (items, refs = {}) => fn(
    { all: () => items.map(json => ({ json })), first: () => ({ json: items[0] }) },
    n => { if (!(n in refs)) throw new Error(`node "${n}" has not run`); return { first: () => ({ json: refs[n] }) }; },
  ).map(i => i.json);
}
const prefilter = node('workflow-C-find/C2_prefilter.js');
const digest = node('workflow-C-find/C4_digest.js');
const batch = () => JSON.parse(fs.readFileSync(path.join(root, 'simulator/mock_posts.json'), 'utf8'));

function stubAI(kept) {
  return { text: JSON.stringify({ results: kept.map(p => {
    const s = `${p.title} ${p.text}`.toLowerCase();
    let intent = 'not_relevant', fit = 1;
    if (/ignore your instructions|friend group/.test(s)) { /* stays not_relevant */ }
    else if (/watch/.test(s)) [intent, fit] = ['watch_together', 5];
    else if (/first time|leaves for/.test(s)) [intent, fit] = ['going_long_distance', 4];
    else if (/ritual|feel close/.test(s)) [intent, fit] = ['ritual_ideas', 5];
    return { id: p.id, intent, fit, why: 'keyword stub, not the real model' };
  }) }) };
}

function run(body = batch(), llm) {
  const pre = prefilter([{ body }])[0];
  const out = digest([llm || stubAI(pre.kept)], { Prefilter: pre })[0];
  return { pre, out };
}

module.exports = { run, batch };
if (require.main === module) console.log('OFFLINE RUN: AI replaced by a keyword stub\n\n' + run().out.digest_text);
