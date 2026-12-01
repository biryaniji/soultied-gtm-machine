// ─────────────────────────────────────────────────────────────
// NUDGE DRAFT — n8n Code node ("Run Once for All Items", JavaScript)
//
// Builds the message for the INVITER from approved templates.
// Templates are the default; an optional LLM step may rewrite them,
// and everything still goes through the Safety Gate afterwards.
//
// Step ladder (counted from invite_shared):
//   1 @24h  re-send the link at the golden hour
//   2 @48h  leave something on the wall so the room isn't empty
//   3 @72h  the easiest way in: a movie night, no account needed
//   after 3 → stop. No step 4, ever.
//
// Demo fault injection: if the item carries `force_draft`, that text is
// used instead, so the video can show the gate rejecting bad copy.
// ─────────────────────────────────────────────────────────────

const BASE = 'https://soultied.app';

function pickChannel(consent) {
  if (consent && consent.email === true) return 'email';
  if (consent && consent.push === true) return 'push';
  return null; // no consent → the gate will block it
}

function template(step, tier, who, token) {
  const link = `${BASE}/i/${token}`;
  if (step === 1) {
    if (tier === '1') return `It's evening for ${who} right now. A good moment to send them the link to your place again: ${link}`;
    if (tier === '2') return `${who}'s day is winding down. A good moment to send them the link to your place again: ${link}`;
    return `Your place is ready for two. If ${who} hasn't seen the link yet, now's a nice time to send it again: ${link}`;
  }
  if (step === 2) {
    return `Your room is a little quiet. Leave a note on the wall, so there's something waiting when ${who} sits down.`;
  }
  if (step === 3) {
    return `No rush. If it's easier, start a movie night instead. ${who} can join from this link without an account, and take their seat after: ${BASE}/watch?invite=${token}`;
  }
  return null;
}

const out = [];
for (const item of $input.all()) {
  const j = item.json;
  const step = Number(j.nudges_sent || 0) + 1;
  const who = j.partner_nickname || 'your person';
  const consent = typeof j.consent === 'string' ? JSON.parse(j.consent) : (j.consent || {
    email: String(j.consent_email) === 'true',
    push: String(j.consent_push) === 'true',
  });

  const text = j.force_draft || template(step, j.golden_tier, who, j.invite_token);

  out.push({
    json: {
      ...j,
      consent,
      draft_step: step,
      draft_text: text,
      draft_channel: pickChannel(consent),
      draft_recipient_user_id: j.inviter_user_id,
      draft_source: j.force_draft ? 'fault_injection' : 'template',
    },
  });
}
return out;
