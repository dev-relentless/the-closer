-- The Closer: sales-intelligence + closing layer. All tables cl_*; row protection on, server key only.

create table if not exists cl_accounts (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  timezone text not null default 'America/Denver',
  crm_type text not null default 'webhook' check (crm_type in ('webhook','ghl','jobber','housecall','none')),
  crm_webhook_url text,
  quiet_start int not null default 8,   -- earliest local hour to text
  quiet_end int not null default 21,    -- texting stops at this local hour
  auto_send boolean not null default false,
  is_demo boolean not null default false,
  created_at timestamptz not null default now()
);

create table if not exists cl_reps (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references cl_accounts(id) on delete cascade,
  name text not null,
  email text,
  phone text,
  role text not null default 'rep' check (role in ('owner','manager','rep')),
  created_at timestamptz not null default now()
);

create table if not exists cl_deals (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references cl_accounts(id) on delete cascade,
  rep_id uuid references cl_reps(id) on delete set null,
  external_id text,
  source text,
  customer_name text not null,
  phone text,
  email text,
  address text,
  project text,
  amount numeric(12,2),
  stage text not null default 'imported' check (stage in ('imported','working','engaged','hot','won','lost','opted_out')),
  last_contact_at timestamptz,
  lost_reason text,
  notes text,
  score int check (score between 0 and 100),
  score_reason text,
  next_move text,
  consent_status text not null default 'unknown' check (consent_status in ('unknown','inquiry','written','revoked')),
  consent_source text,
  handed_off_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists cl_deals_account_stage on cl_deals(account_id, stage);
create index if not exists cl_deals_phone on cl_deals(phone);

create table if not exists cl_messages (
  id uuid primary key default gen_random_uuid(),
  deal_id uuid not null references cl_deals(id) on delete cascade,
  direction text not null check (direction in ('in','out','internal')),
  author text not null check (author in ('client','rep','ai','system')),
  agent text,
  channel text not null default 'sms' check (channel in ('sms','email','note','call')),
  body text not null,
  status text not null default 'sent' check (status in ('pending_approval','sent','failed','blocked','received','note')),
  blocked_reason text,
  provider_id text,
  created_at timestamptz not null default now(),
  sent_at timestamptz
);
create index if not exists cl_messages_deal on cl_messages(deal_id, created_at);
create index if not exists cl_messages_pending on cl_messages(status) where status = 'pending_approval';

create table if not exists cl_events (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references cl_accounts(id) on delete cascade,
  deal_id uuid references cl_deals(id) on delete cascade,
  actor text not null,
  kind text not null,
  summary text not null,
  detail jsonb,
  created_at timestamptz not null default now()
);
create index if not exists cl_events_account_time on cl_events(account_id, created_at desc);

create table if not exists cl_handoffs (
  id uuid primary key default gen_random_uuid(),
  deal_id uuid not null references cl_deals(id) on delete cascade,
  target text not null,
  status text not null check (status in ('sent','failed','skipped')),
  response text,
  created_at timestamptz not null default now()
);
create index if not exists cl_events_deal on cl_events(deal_id);
create index if not exists cl_handoffs_deal on cl_handoffs(deal_id);
create index if not exists cl_deals_rep on cl_deals(rep_id);
create index if not exists cl_reps_account on cl_reps(account_id);
