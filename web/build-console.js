#!/usr/bin/env node
// Bakes the real n8n Code-node files into web/console.html so it runs with no server.
//   node web/build-console.js
const fs = require('fs'), path = require('path');
const root = path.join(__dirname, '..');
const rd = p => fs.readFileSync(path.join(root, p), 'utf8');
const SRC = {
  A2: 'n8n/workflow-A-events/A2_on_event.js', B3: 'n8n/workflow-B-poller/B3_due_filter.js', B5: 'n8n/workflow-B-poller/B5_golden_hour.js',
  B6: 'n8n/workflow-B-poller/B6_draft.js', B7: 'n8n/workflow-B-poller/B7_safety_gate.js', B8: 'n8n/workflow-B-poller/B8_decide.js',
  B11: 'n8n/workflow-B-poller/B11_brand_verdict.js', B15: 'n8n/workflow-B-poller/B15_after_approval.js',
  C2: 'n8n/workflow-C-find/C2_prefilter.js', C4: 'n8n/workflow-C-find/C4_digest.js',
};
const sources = Object.fromEntries(Object.entries(SRC).map(([k, v]) => [k, rd(v)]));
const safe = o => JSON.stringify(o).replace(/</g, '\\u003c');
const html = rd('web/console.template.html')
  .replace('/*__SOURCES__*/', () => safe(sources))
  .replace('/*__POSTS__*/', () => safe(JSON.parse(rd('simulator/mock_posts.json'))));
fs.writeFileSync(path.join(__dirname, 'console.html'), html);
console.log('wrote web/console.html');
