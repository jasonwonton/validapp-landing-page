# PWA social and account boundaries

## What changed

- For You rechecks the acting profile on resume or a change in another tab. It rejects stale gestures, reloads hearts when leaving watch-only, and refreshes the media grant on a playback failure. See [profile and media recovery](fy-actor-sync.md).
- The For You inbox adds [recipient search](fy-new-message.md) and local [unread counts](fy-unread.md). These pages use the signed-in profile and the existing chat event stream. Web push delivery of these messages is still absent on the server.
- Tapping a Valid Hangout URL inside a chat opens [the invitation](plan-links.md) in place. This includes old short links. The app also consumes an incoming hangout fragment on cold and warm launches. Navigation strips it before opening, holds it only in page memory for sign-in and clears it on departure. Leaving the room or switching tabs during lazy loading cancels the opening. These changes do not alter public landing pages or links sent by text.
- [Billing callbacks](billing-session-transition.md) respect the account and login revision that started each operation. There is no change to prices or eligibility.
- The notification prompt was both imported statically and preloaded dynamically. Use the existing preload on eligible surfaces and before completing Play. Browser permission is still requested from the Allow button. Play still advances when the sheet cannot load.

## Release and verification

Use existing For You, repost, chat and Plans gates. No settings or gates change. The fallback is the preceding static PWA release. No migration, scheduled work, new persistent cache, billing change or additional vendor cost. Identity checks and unread lookups add bounded API reads as described in their notes. The device-specific account safeguards must apply consistently. No ranking or experimental allocation changes.

Review focused on private actions, stale server replies, browser Back, losing eligibility while open, idempotent retries, denied responses, offline behavior, per-account state, startup bytes and cleanup. The linked notes include the copy. The router reuses “Couldn’t load. Try again.” Test with synthetic accounts only. A web release can be verified on device only after the static files and worker are both current.
