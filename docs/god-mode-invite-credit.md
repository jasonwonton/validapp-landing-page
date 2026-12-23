# God Mode referrals on web

The iOS Earn screen requests a god_mode_pitch link. The web client omitted invite_origin and received a normal invite. The server counts only qualifying attributed signups with the God Mode origin, subject to its device and eligibility checks. Sending or copying a link is separate from credit. Make a fresh link for each friend. Previously issued ordinary links retain their original attribution.

The Earn sheet and Profile's active God Mode tracker request the existing origin. The invite_surface field distinguishes god_mode_earn from profile_invite. Profile without an explicit active goal, normal invites and the Creator program keep their previous behavior. A completed share or clipboard write sends the existing idempotent receipt. Cancellation, clipboard denial and a superseded session cannot report success. Progress comes from the server. No change to entitlements, prices, flags, external destinations, signup, or backend code.

## Copy for review

- “Send a fresh link to each friend. They count when they join and get verified.”
- “Share invite link” on Earn and Android Profile.
- “Copy link” on Earn and the older Profile layout, also used on the redesigned Profile.
- Reused “Opening…”, “Invite link copied.” and “Could not create an invite.”

## Verification and rollback

- Compare GodModeEarnView.swift and InviteService.swift with InviteCreateRequest and the qualifying-signup query in repositories/postgres/invites.py.
- Run scripts/tests/god-mode-invite.test.mjs for the wire contract and sent receipt. Run tests/god-mode-invite-credit.spec.js, tests/profile-ios-flows.spec.js and tests/invite-sent-report.spec.js in a browser. These use synthetic accounts. No real signup or award is created.
- For the separate Android heart report, tests/for-you-reaction-refusals.spec.js holds an accepted video response for over two seconds and verifies one profile-scoped PUT, a retained heart and an explicit DELETE. Refusals must undo the heart and explain the reason without automatic retries.
- Review included cancellation, session and screen changes, ordinary link compatibility, server-owned rewards, and refusal handling. Roll back by reverting this web change or restoring the previous immutable web pin. No new server feature switch or storage is needed. Older clients retain their existing behavior.

## Interrupted share receipts

The browser now keeps the completion receipt for a successful copy or system share. Signing in again with the same restored session, coming back online and returning to the foreground can flush the pending receipts. Only the sent endpoint runs. The app never repeats the share or sends anything to a friend. A cancelled share or an SMS handoff without completion never queues a receipt.

Like InviteSendQueue in InviteService.swift, the queue is scoped to the signed-in account. Each local storage key uses `valid:pwa:v1:<owner>:invite-sent:<event UUID>`. Each value contains the invite UUID and creation timestamp only. Keep at most 100 for seven days and prune on use. Clear the owner's entries on logout, deletion, account replacement or confirmed session loss. A blocked storage API leaves only the in-memory retry. No phone number, invite URL, token, contact or message is stored.

The same event UUID makes a replay idempotent. One queue drains sequentially. A retryable failure stops the stored backlog while still giving a new share its first attempt. A 429 pauses the queue for the server's wait interval. A permanent refusal removes the receipt. The browser cannot guarantee delivery while closed. Attribution requires the server receipt before a qualifying signup. Nothing here grants a subscription, changes pricing or credits earlier signups.

The onboarding share controls are loaded and removed with the Friends and Classmates sheet. Leaving a step before its link is ready cancels the handoff. The existing invite progress label now reads “God Mode invite goal reached” on Earn, matching Profile. The count stays on one line at 320 px.

The existing server-side invite and God Mode eligibility rules remain authoritative. Roll back by restoring the previous web branch. Older clients ignore the new storage keys. A later build must still enforce the owner, age and event checks. No server or external link changes.
