# Sign-out across PWA tabs

## What changed

A lost logout response can leave a working HttpOnly cookie. Before the first asynchronous cleanup, the PWA now records the intent to sign out. While that marker exists, startup skips automatic session restoration. Confirmed revocation, confirmed invalidation or a successful explicit login removes the marker. A failed logout never triggers an automatic retry.

The marker contains only the value `1`. It lives in local storage under `valid:signing-out` until cleared, with a first-party cookie fallback named `valid_signing_out` scoped to `/app/` for up to a year. An open tab learns about sign-out through a storage event or, when storage cannot signal, a BroadcastChannel message with no account data. A returning authenticated tab also checks the marker.

Web Locks coordinate cookie writes. A user can keep a biometric prompt open without blocking another tab's logout. Passkey, phone and signup completions check the original session revision before sending and before accepting a result. Logout queues behind an active completion so the server can revoke its cookie. A rejected lock request falls back once. A rejected action inside the lock never replays.

## Regression checks

Use Android Chromium with synthetic accounts and intercepted HTTP requests.

```sh
PLAYWRIGHT_PORT=4654 npx playwright test --project=android --workers=1 --retries=0 --output=/tmp/valid-auth-guard tests/startup-session.spec.js -g 'sign-out|sign out|Sign out|a rejected Web Lock|cookie fallback|passkey prompt finished|in-flight cookie write|inside an acquired lock|without Web Locks'
PLAYWRIGHT_PORT=4654 npx playwright test --project=android --workers=1 --retries=0 --output=/tmp/valid-auth-guard tests/production-adapter.spec.js -g 'real adapter signs in|signup sends the phone proof|signup whose approval ran out'
npm run test:auth-recovery
node --test scripts/tests/service-worker-shell.test.mjs
```

The focused run passed 17 startup and sign-out checks, 3 intercepted adapter checks, 28 auth recovery checks and 4 worker shell checks.

Before the guard, denying lock acquisition left the tab signed in. Blocking storage left a second tab showing the previous account. Finishing a stale biometric prompt sent an assertion, and an already submitted assertion could complete after revocation. In a browser without locks, a late cookie could silently restore the account on reload. These cases now have dedicated tests alongside interrupted sign-out, account switching, device cleanup and failed credential submission.

## Limits and release

Without Web Locks the browser cannot enforce cross-tab response ordering. If a superseded login returns successfully, the receiving tab marks that cookie for explicit login on reload. If the tab is killed before observing the response, client-side cleanup cannot guarantee server revocation. If both persistent storage and first-party cookies are blocked, the warning stays in the current document after a failed logout. If storage events and BroadcastChannel are both unavailable, an already open tab may only notice a pending sign-out on return. Suspended tabs, distinct browser storage partitions and older deployed clients can miss notifications.

This is a client-only protection for all users. No schema, API, price, rollout switch or experiment changes. The module ships with the app shell. Reverting the PWA release removes the guard and can restore an unconfirmed session, so preserve the startup marker check during any rollback if possible. Tests use synthetic credentials and servers. Physical Android, iOS, live authentication and production deployment require separate validation.

## New copy

- “Signing out…”
- “We couldn’t confirm sign-out. Sign in again to continue.”

## Cross-tab editor reset

An account's native dialogs can stay in the browser's top layer even while the app view is hidden. On a session departure the PWA closes open dialogs before showing authentication. Profile information and bio saves discard responses from a superseded account or editor. A new editor resets its controls independently of any pending save from a previous session.

Three Android Chromium regressions failed before this change. During a held sign-out the old bio and information sheets stayed open, then returned above a different account. A delayed bio response from the previous account could close the new editor. All three now pass in `tests/startup-session.spec.js` with `-g 'old bio save|cross-tab sign-out retires'`. The fixtures use two local tabs with intercepted HTTP requests. No new user-facing text.
