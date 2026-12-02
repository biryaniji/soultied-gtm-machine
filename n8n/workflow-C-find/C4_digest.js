// ─────────────────────────────────────────────────────────────
// C4 · DIGEST: Code node, mode "Run Once for All Items"
// After the LLM node. Parses the labels, FAILS CLOSED, and builds one
// Telegram message for the founder. Nothing is ever posted or sent to a
// stranger: the founder reads the thread, checks the community's rules,
// and replies by hand (or not at all).
// The post details come from the "Prefilter" node.
// ─────────────────────────────────────────────────────────────
const MIN_FIT = 4;
const MAX_PICKS = 5;
const MAX_TELEGRAM = 3900;

// Fixed, reviewed starting points. Each one says who is writing.
const REPLIES = {
  watch_together: "What helps: press play together and keep a call open so you hear each other react. I'm building Soultied, so I'm biased: it has watch parties through a laptop browser extension. YouTube is free; Netflix and Prime Video nights are 3 a month on the free plan.",
  going_long_distance: "The first weeks apart can feel strange. One small thing you both do each day can be easier to keep than long calls you have to schedule. I'm building Soultied, a shared pixel room for two with a short daily letter, so I'm biased. The habit works with any tool.",
  ritual_ideas: "Try one small daily thing: answer the same question, then compare. I'm building Soultied, so I'm biased: it's a shared pixel room for two with daily letters and games, some free and some in Plus, the paid plan. A shared note works too.",
};
const LABEL = { watch_together: 'watch together', going_long_distance: 'going long-distance', ritual_ideas: 'ritual ideas' };

const batch = $('Prefilter').first().json;
const input = $input.first().json;
const raw = String(input.text ?? input.output ?? '');
let results = null;
try { results = JSON.parse(raw.slice(raw.indexOf('{'), raw.lastIndexOf('}') + 1)).results; } catch (e) { results = null; }
const aiOk = Array.isArray(results);

const byId = new Map((aiOk ? results : []).map(r => [String(r && r.id), r]));
const labelled = batch.kept.map(p => {
  const r = byId.get(p.id);
  const valid = !!r && Object.prototype.hasOwnProperty.call(REPLIES, r.intent)
    && Number.isInteger(r.fit) && r.fit >= 1 && r.fit <= 5;
  return { ...p, intent: valid ? r.intent : 'not_relevant', fit: valid ? r.fit : 0,
    why: valid ? String(r.why || '').slice(0, 100) : '' };
});
const picks = labelled.filter(p => p.fit >= MIN_FIT).sort((a, b) => b.fit - a.fit).slice(0, MAX_PICKS);

const reasons = batch.dropped.reduce((m, d) => ((m[d.why] = (m[d.why] || 0) + 1), m), {});
const head = [
  `Soultied FIND digest · ${batch.now.slice(0, 10)}`,
  `${batch.kept.length + batch.dropped.length} posts in · ${batch.dropped.length} dropped by hard rules · ${picks.length} worth a look`,
  Object.keys(reasons).length ? `Dropped: ${Object.entries(reasons).map(([k, n]) => `${k} (${n})`).join(', ')}` : '',
].filter(Boolean).join('\n');

let body;
if (!batch.kept.length) body = 'Nothing passed the hard rules today.';
else if (!aiOk) body = 'AI sorting failed, so nothing is recommended (fail closed). Check the Sort intent node.';
else if (!picks.length) body = 'Nothing worth replying to today.';
else body = '';

const foot = 'Nothing has been posted. Read the thread, check that community\'s rules on self-promotion, edit the reply, and post it yourself or skip it.';

// Add whole picks while they fit, so Telegram never cuts a reply in half.
let text = [head, body].filter(Boolean).join('\n\n'), shown = 0;
for (let i = 0; i < picks.length; i++) {
  const p = picks[i];
  const block = `\n\n${i + 1}. [${LABEL[p.intent]} · fit ${p.fit}/5] ${p.title}\n${p.url || '(no link)'}\nWhy: ${p.why}\nStarting point: ${REPLIES[p.intent]}`;
  if (text.length + block.length + foot.length + 2 > MAX_TELEGRAM) break;
  text += block; shown++;
}
if (shown < picks.length) text += `\n\n(${picks.length - shown} more in the n8n execution)`;
text += `\n\n${foot}`;

// The Telegram node sends this with parse mode HTML, so escape it.
const telegram_html = text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

return [{
  json: {
    ai_ok: aiOk, picks: picks.map(p => ({ ...p, reply: REPLIES[p.intent] })), labelled,
    dropped: batch.dropped, digest_text: text, telegram_html,
  },
}];
