// ─────────────────────────────────────────────────────────────
// A2 · ON EVENT — Code node, mode "Run Once for All Items"
// After the "Events" webhook. Turns one starter-pack event into:
//   route: 'insert' (new place) · 'update' (change a place) · 'ignore'
//   row:   the columns to write to the `places` table
//   log:   one line for the `log` table
// Next: Switch on route → HTTP "Insert place" / HTTP "Save row",
// and HTTP "Write log" connected in parallel.
// ─────────────────────────────────────────────────────────────
const H = 3.6e6;
const iso = ms => new Date(ms).toISOString();
// Fields that must never carry over from an earlier run of the same place.
const CLEAN = {
  pending_step: '', approved_step: '', send_after: '', draft_step: '', draft_text: '', draft_channel: '',
  golden_slot: '', golden_tier: '', last_nudge_at: '', last_nudge_step: '', force_draft: '', last_block: '', joined_at: '',
};

const b = $input.first().json.body || $input.first().json;
const now = iso(new Date(b.sim_now || b.at || Date.now()).getTime());
const c = b.consent || {};
let route = 'update', row = { place_id: b.place_id, updated_at: now }, detail = '';

switch (b.event) {
  case 'place_created':
    route = 'insert';
    Object.assign(row, {
      inviter_user_id: b.user_id, inviter_tz: b.timezone || 'UTC',
      partner_tz: b.partner_tz || '', partner_nickname: b.partner_nickname || '',
      consent_email: String(c.email === true), consent_push: String(c.push === true),
      source: b.source || '', seat_status: 'no_invite', nudges_sent: '0', ...CLEAN,
    });
    detail = `room window: ${b.timezone} + ${b.partner_tz || 'city not set'}`;
    break;
  case 'invite_shared':
    Object.assign(row, {
      seat_status: 'waiting', invite_token: b.invite_token || '', invite_shared_at: now,
      invite_expires_at: iso(new Date(now).getTime() + 7 * 24 * H),
      nudges_sent: '0', next_nudge_at: iso(new Date(now).getTime() + 24 * H), // step 1 at +24h
      ...CLEAN, // a re-shared invite starts the ladder fresh: no stale pending draft can block it
    });
    detail = `via ${b.channel || 'link'}; token is single-use, expires in 7 days`;
    break;
  case 'partner_joined':
    Object.assign(row, {
      seat_status: 'seated', next_nudge_at: '', pending_step: '', approved_step: '', send_after: '', joined_at: now,
    });
    detail = 'second seat taken; every pending nudge is cancelled';
    break;
  case 'demo_force_draft':
    row.force_draft = b.text || '';
    detail = 'fault injection: next draft replaced with bad copy';
    break;
  default:
    route = 'ignore';
}

return [{
  json: {
    route, row,
    log: { at: now, place_id: b.place_id || '', step: '', outcome: b.event || 'unknown', detail },
  },
}];
