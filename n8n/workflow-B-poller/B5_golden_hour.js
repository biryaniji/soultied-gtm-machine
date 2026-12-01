// ─────────────────────────────────────────────────────────────
// GOLDEN HOUR — n8n Code node ("Run Once for All Items", JavaScript)
//
// Input:  one item per place whose nudge is due. Needs:
//   now (ISO, from the tick / $now), inviter_tz, partner_tz (may be empty)
// Output: same item + send_at, golden_tier, golden_reason, send_now
//
// Nudges only ever go to the INVITER (the partner hasn't consented to
// anything yet). We pick a moment when the inviter is awake AND the
// partner is likely free to open the link, so the re-send lands well.
//
// Tiers (first match wins, searched in 15-min steps up to 48h ahead):
//   1  inviter awake (08–22) + partner's evening (18–22)
//   2  both awake + partner's late afternoon onward (16–23)
//   3  both awake
// The inviter window ends at 22:00, an hour before quiet hours, so the
// founder has time to approve before 23:00.
//
// Once a slot is picked, store it on the row (golden_slot, golden_tier).
// When the poller comes back at or just after that slot, we honour it
// instead of searching again (the poller runs every 15 min, so it will
// rarely land on the exact minute).
//   F  partner city unknown → inviter's own evening (19–21:30)
//   X  nothing found → inviter awake, next possible slot
// ─────────────────────────────────────────────────────────────

const STEP_MIN = 15;
const HORIZON_H = 48;
const HONOUR_SLOT_MIN = 90; // how late the poller may arrive and still use the slot

function localHM(date, tz) {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: tz, hour: 'numeric', minute: 'numeric', hourCycle: 'h23',
  }).formatToParts(date);
  const h = Number(parts.find(p => p.type === 'hour').value);
  const m = Number(parts.find(p => p.type === 'minute').value);
  return h + m / 60;
}
const within = (x, a, b) => x >= a && x < b;
const fmt = (date, tz) => new Intl.DateTimeFormat('en-GB', {
  timeZone: tz || 'UTC', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
}).format(date);

function findSlot(now, inviterTz, partnerTz) {
  const tiers = partnerTz
    ? [
        ['1', (i, p) => within(i, 8, 22) && within(p, 18, 22)],
        ['2', (i, p) => within(i, 8, 22) && within(p, 16, 23)],
        ['3', (i, p) => within(i, 8, 22) && within(p, 8, 23)],
      ]
    : [['F', (i) => within(i, 19, 21.5)]];

  // Tier 1 is only worth it if it arrives within ~12h; otherwise take a
  // good-enough slot sooner instead of waiting a whole day.
  const maxWaitMin = { '1': 12 * 60, '2': 24 * 60, '3': HORIZON_H * 60, F: 24 * 60 };

  for (const [tier, ok] of tiers) {
    for (let m = 0; m <= maxWaitMin[tier]; m += STEP_MIN) {
      const t = new Date(now.getTime() + m * 60000);
      const i = localHM(t, inviterTz);
      const p = partnerTz ? localHM(t, partnerTz) : null;
      if (ok(i, p)) return { t, tier };
    }
  }
  for (let m = 0; m <= HORIZON_H * 60; m += STEP_MIN) {
    const t = new Date(now.getTime() + m * 60000);
    if (within(localHM(t, inviterTz), 8, 22)) return { t, tier: 'X' };
  }
  return { t: now, tier: 'X' };
}

const out = [];
for (const item of $input.all()) {
  const j = item.json;
  const now = new Date(j.now || Date.now());
  const inviterTz = j.inviter_tz || 'UTC';
  const partnerTz = j.partner_tz || '';
  let t, tier;
  const saved = j.golden_slot ? new Date(j.golden_slot) : null;
  const late = saved ? (now - saved) / 60000 : null;
  if (saved && late >= 0 && late <= HONOUR_SLOT_MIN && within(localHM(now, inviterTz), 8, 23)) {
    t = now; tier = j.golden_tier || '3';          // we're at the slot picked earlier
  } else {
    ({ t, tier } = findSlot(now, inviterTz, partnerTz));
  }
  const who = j.partner_nickname || 'your person';

  const reason = {
    '1': () => `Both awake; it's evening for ${who} (${fmt(t, partnerTz)} their time)`,
    '2': () => `Both awake; ${who}'s day is winding down (${fmt(t, partnerTz)} their time)`,
    '3': () => `Both awake (${fmt(t, inviterTz)} / ${fmt(t, partnerTz)})`,
    F: () => `${who}'s city unknown; using the inviter's evening (${fmt(t, inviterTz)})`,
    X: () => `Fallback: next time the inviter is awake (${fmt(t, inviterTz)})`,
  }[tier]();

  out.push({
    json: {
      ...j,
      send_at: t.toISOString(),
      send_now: t.getTime() - now.getTime() < STEP_MIN * 60000,
      // write these two back to the row when send_now is false
      golden_slot: t.toISOString(),
      golden_tier: tier,
      golden_reason: reason,
    },
  });
}
return out;
