-- Cart extras and customer broadcasts.
--
-- 1. Extra salad is sold as a side on any order at a price the admin sets in Settings
--    (0 = not offered). It is not a menu item, so order_items now allows a line with no
--    menu item, named by item_name instead. Menu lines keep menu_item_id as before.
alter table app_settings
  add column extra_salad_price numeric(10,2) not null default 0,
  -- "Ready for pickup in ~N min" shown to self-pickup customers (was hardcoded 15).
  add column pickup_ready_minutes integer not null default 15;

alter table order_items
  alter column menu_item_id drop not null,
  add column item_name varchar(120);

alter table order_items add constraint order_items_named_chk
  check (menu_item_id is not null or item_name is not null);

-- 2. Messages an admin sends to every customer (push today, SMS once a provider is wired).
create table broadcasts (
    id              uuid primary key default gen_random_uuid(),
    title           varchar(120) not null,
    message         text not null,
    channels        varchar(40) not null,      -- comma list: PUSH, SMS
    push_recipients integer not null default 0,
    sms_recipients  integer not null default 0,
    sent_by         varchar(160),
    created_at      timestamptz not null default now()
);
create index idx_broadcasts_created on broadcasts(created_at desc);
