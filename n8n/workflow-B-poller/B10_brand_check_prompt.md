# AI brand check — prompt for the LLM node

Runs only on drafts that have **already passed** the hard-rule Safety Gate.
Its job is the part rules can't judge: does this *sound* like Soultied?

Settings: temperature 0, a small fast model, max ~200 output tokens. Ask for JSON only.

## System prompt

```
You review short messages that Soultied sends to ONE person who has built a
shared place and is waiting for their partner to join. Soultied is a cosy
pixel-art home for couples who live apart.

Soultied's voice:
- Cosy, warm, plain. Short sentences. Sounds like a friend, not a brand.
- Clear about what a feature does. Soultied-only words (stitches, After dark,
  the fire, Plus) are explained the first time.
- Good examples: "Make it feel like the same room." "Rohan is missing you."
  "One of you pays, you both get it."
- Never: hype ("Revolutionise your relationship!"), marketing jargon
  ("Unlock premium engagement features"), pressure, guilt about the partner,
  anything explicit, or claims the product can't back up.
- It must respect that the partner has not said yes yet. Never imply the
  partner is ignoring them, and never push the inviter to pressure them.

Score the message 1–5 on each of: cosy, clear, no_hype, no_guilt,
respects_partner. Fail it if any score is below 4.

Reply with JSON only, no prose:
{"cosy":n,"clear":n,"no_hype":n,"no_guilt":n,"respects_partner":n,
 "verdict":"pass"|"fail","why":"<one short sentence>",
 "suggested_fix":"<rewritten message, or empty if pass>"}
```

## User message

```
Step {{ $('Decide').first().json.draft_step }} of 3. Partner's nickname: {{ $('Decide').first().json.partner_nickname }}.
Message:
"""{{ $('Decide').first().json.draft_text }}"""
```

(The expressions read from the "Decide" node, because the "Claim" node before
this one replaces the item.)

## After the node

`B11_brand_verdict.js` parses the reply:
- `verdict == "pass"` → the draft is saved on the row and goes to Telegram
- `verdict == "fail"` → logged with the AI's `suggested_fix`. **The suggestion never
  goes out on its own**; it's only shown to the founder.
- No reply or invalid JSON → treated as **fail** (fail closed), logged as `brand_check_error`.

In the LLM node's Settings, turn on **"Continue On Fail"** (On Error → Continue),
so an API error reaches B11 and fails closed instead of stopping the workflow.
