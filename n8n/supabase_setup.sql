-- Soultied SEAT engine: state tables.
-- Paste into Supabase → SQL Editor → Run.
-- Every column is text on purpose (demo): the n8n code clears fields with ''
-- and compares times as real Dates, so there are no type errors.

create table if not exists places (
  place_id           text primary key,
  inviter_user_id    text default '',
  inviter_tz         text default '',
  partner_tz         text default '',   -- from "Set the Room Window"; may be empty
  partner_nickname   text default '',
  consent_email      text default 'false',
  consent_push       text default 'false',
  source             text default '',
  seat_status        text default 'no_invite', -- no_invite · waiting · seated · stopped · no_consent
  invite_token       text default '',
  invite_shared_at   text default '',
  invite_expires_at  text default '',
  nudges_sent        text default '0',
  next_nudge_at      text default '',
  last_nudge_at      text default '',
  last_nudge_step    text default '',
  golden_slot        text default '',
  golden_tier        text default '',
  pending_step       text default '',   -- a draft is waiting in Telegram
  approved_step      text default '',   -- approved but held for quiet hours
  send_after         text default '',
  draft_step         text default '',
  draft_text         text default '',
  draft_channel      text default '',
  force_draft        text default '',   -- demo fault injection only
  last_block         text default '',
  joined_at          text default '',
  updated_at         text default ''
);

create table if not exists log (
  id         bigint generated always as identity primary key,
  at         text,
  place_id   text,
  step       text,
  outcome    text,   -- place_created · invite_shared · moved_to_golden_hour · blocked_by_gate · queued_for_approval · SENT · cancelled · held …
  detail     text,
  created_at timestamptz default now()
);

-- Reset between demo takes:
-- truncate places; truncate log;
