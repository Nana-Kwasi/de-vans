-- Push notification targets for every kind of user.
--
-- customers.fcm_token held one token per customer, so a second phone silently replaced
-- the first, and riders and admins had nowhere to register at all. Each row here is one
-- device (or browser) that may be notified:
--
--   FCM      Android app — native Firebase token, sent through Firebase directly
--   EXPO     iOS app — ExponentPushToken[...], sent through Expo's push service (APNs)
--   WEBPUSH  rider portal / admin dashboard — a browser Web Push subscription; token is
--            the endpoint URL, with the browser's key and auth secret beside it
create table push_devices (
    id            uuid primary key default gen_random_uuid(),
    owner_type    varchar(10)  not null,       -- CUSTOMER, RIDER, ADMIN
    owner_id      uuid         not null,
    kind          varchar(10)  not null,       -- FCM, EXPO, WEBPUSH
    token         text         not null,
    p256dh        text,
    auth_secret   text,
    platform      varchar(20),                 -- android, ios, web
    created_at    timestamptz  not null default now(),
    last_seen_at  timestamptz  not null default now(),
    constraint push_devices_owner_chk check (owner_type in ('CUSTOMER', 'RIDER', 'ADMIN')),
    constraint push_devices_kind_chk  check (kind in ('FCM', 'EXPO', 'WEBPUSH'))
);
-- A device belongs to whoever signed in on it last.
create unique index uq_push_devices_token on push_devices(token);
create index idx_push_devices_owner on push_devices(owner_type, owner_id);

-- Carry over tokens the old single-column registration stored. Raw APNs tokens from
-- earlier iOS builds were never deliverable (Firebase rejects them), so only tokens
-- that look like Firebase registration tokens (they contain a colon) are kept.
insert into push_devices (owner_type, owner_id, kind, token, platform)
select 'CUSTOMER', id, 'FCM', fcm_token, 'android'
from customers
where fcm_token is not null and fcm_token like '%:%'
on conflict do nothing;
