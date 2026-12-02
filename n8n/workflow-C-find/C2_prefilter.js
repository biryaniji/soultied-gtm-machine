// ─────────────────────────────────────────────────────────────
// C2 · PREFILTER: Code node, mode "Run Once for All Items"
// After the "Find batch" webhook. Hard rules that run BEFORE any AI.
//   · keeps only id, source, url, title, text: author names and any other
//     personal fields are never copied forward
//   · redacts emails, phone numbers and @handles inside the text
//   · drops old, duplicate, sensitive and promotional posts
// Output: one item { now, kept, dropped, ai_input }
// ─────────────────────────────────────────────────────────────
const MAX_AGE_DAYS = 7;
const MAX_POSTS = 20;     // one AI call per batch; keeps cost and rate limits low
const MAX_CHARS = 600;

// [pattern, reason]. These people should never be marketed to.
const EXCLUDE = [
  [/\b(i'?m|i am|im)\s+(1[0-7])\b(?!\s*(months?|weeks?|days?|hours?))|\b(1[0-7])\s?(m|f|yo)\b|\bhigh ?school\b/i, 'may be a minor'],
  [/\b(suicid\w*|self[- ]?harm|kill myself|want to die|panic attacks?)\b/i, 'someone in crisis'],
  [/\b(broke up|break ?up|breaking up|dumped|cheat(ed|ing)|divorce)\b/i, 'break-up or betrayal'],
  [/\b(abus(e|ed|ive)|stalk\w*|threaten\w*|track\w*\b[^.?!]{0,40}\b(phone|location)|spy(ing)? on)\b/i, 'abuse or surveillance'],
  [/\b(nsfw|nudes?|sext\w*|horny)\b/i, 'explicit'],
  [/\b(promo code|discount code|use my code|check out my|dm me|affiliate|giveaway)\b/i, 'promotion or spam'],
];

const redact = s => String(s || '')
  .replace(/[\w.+-]+@[\w-]+\.[\w.-]+/g, '[email]')
  .replace(/\+?\d[\d\s().-]{8,}\d/g, '[number]')
  .replace(/(^|[^\w])@\w{2,}/g, '$1[handle]')
  .replace(/\bu\/[\w-]+/gi, '[handle]');

const b = $input.first().json.body || $input.first().json;
const now = new Date(b.sim_now || Date.now());
const posts = Array.isArray(b.posts) ? b.posts : [];

const kept = [], dropped = [], seen = new Set();
for (const p of posts) {
  const id = String(p.id || '');
  const raw = `${p.title || ''} ${p.text || ''}`;
  const key = raw.toLowerCase().replace(/[^a-z0-9]+/g, '');
  const ageDays = (now - new Date(p.posted_at)) / 864e5;
  const hit = EXCLUDE.find(([re]) => re.test(raw));
  let why = '';
  if (!id || !key) why = 'missing id or text';
  else if (seen.has(id) || seen.has(key)) why = 'duplicate';
  else if (!(ageDays >= 0 && ageDays <= MAX_AGE_DAYS)) why = `not from the last ${MAX_AGE_DAYS} days`;
  else if (hit) why = hit[1];
  else if (kept.length >= MAX_POSTS) why = 'over the batch limit';
  if (id) seen.add(id);
  if (key) seen.add(key);
  if (why) { dropped.push({ id, why }); continue; }
  kept.push({
    id,
    source: String(p.source || ''),
    url: /^https:\/\//.test(p.url || '') ? p.url : '',
    title: redact(p.title).slice(0, 160),
    text: redact(p.text).slice(0, MAX_CHARS),
  });
}

return [{
  json: {
    now: now.toISOString(), kept, dropped,
    ai_input: JSON.stringify(kept.map(({ id, title, text }) => ({ id, title, text }))),
  },
}];
