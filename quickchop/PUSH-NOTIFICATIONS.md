# Push notifications

Everyone gets pushes: customers in the mobile app, riders and admins in the browser.
All sending lives in `backend/.../service/NotificationService.java`.

| Who | Device | Delivered through | Needs |
|---|---|---|---|
| Customer | Android app | Firebase Cloud Messaging, directly | `google-services.json` in the app; `FCM_CREDENTIALS_JSON` on the backend |
| Customer | iPhone app | Expo push service → Apple (APNs) | App signed by a **paid** Apple team, with an APNs key in EAS |
| Rider | Rider portal (`/rider`) | Web Push (VAPID) | `VAPID_PUBLIC_KEY` / `VAPID_PRIVATE_KEY`; on iPhone, portal added to Home Screen |
| Admin | Dashboard | Web Push (VAPID) | same |

Devices are stored in `push_devices` (migration V23), so one account can have
several phones or browsers. Dead tokens are deleted when a push service rejects them.
Pushes are sent after the transaction commits, on the `push-` thread pool.

## What triggers a push

**Customer** (tap opens the order's tracking screen unless noted)
- Payment received / order confirmed
- Preparing · ready for pickup · finding a rider · rider assigned (name, plate, phone)
- Out for delivery, **with the delivery code**
- Rider has arrived
- Delivered · cancelled
- Support request status changed (opens Help & Support)
- Admin broadcast from Messages (opens Notifications)

**Rider** (click opens the portal page named)
- New delivery request, to every online rider (Requests); again when a job returns to the pool
- A job assigned to you by the restaurant (the job)
- A job taken off you: reassigned, unassigned, recalled, or the order cancelled
- The restaurant marked your delivery delivered

**Admin** (click opens the dashboard page named)
- New paid order (the order)
- New support request (Support)
- Rider accepted · rider released a job · delivered (Deliveries)
- Delivery code locked after 5 wrong attempts (Deliveries)

## Foreground behaviour

- App: `setNotificationHandler` shows the banner, plays the sound and keeps it in the list
  while the app is open, and refreshes order data at once.
- Browser: the service worker (`web/public/sw.js`) always shows the notification, and tells
  open tabs to refetch.

## Setup reference

- Firebase project: `de-vans` (Android app `com.quickchop.app`). Service account
  `firebase-adminsdk-fbsvc@de-vans.iam.gserviceaccount.com`.
- Secrets in Secret Manager (project of the Cloud Run service): `quickchop-fcm-key`,
  `quickchop-vapid-private-key`, mounted via `GCP_SECRETS` in `deploy/cloudrun.env`.
- New VAPID pair (only if rotating; every browser must then re-subscribe, which the
  portal does automatically on next load):
  `java -cp backend/target/classes:<slf4j-api.jar> com.quickchop.service.push.VapidKeys`

## iPhone app: what is still needed

The code is ready (Expo push token, foreground display, tap routing). Apple only allows
push for apps signed by a paid Apple Developer Program team ($99/yr). The free team used
for local installs cannot sign the `aps-environment` entitlement, so those builds strip it
and get no token. With a paid account, run an EAS iOS build interactively once
(`eas build -p ios`) and let it create the push key, or upload one with
`eas credentials -p ios`.
