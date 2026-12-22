# Opening an invitation in Plans

The incoming flow follows iOS `PlanLinkDeepLinkTarget`, `PlanLinkOpenModel`, `PlanInviteView` and `PlanInviteCopy`. It uses the existing server routes in `app/api/plan_invite_links.py` and `app/api/plan_contact_invites.py` at `1723752cd`. Before this change a token passed to Plans fell through to the list without resolving the invitation.

## Behavior and privacy

- Require a signed-in viewer, web Chats, Chats and Plans. Disabling any gate dismisses the surface on sync. Existing invitations and responses stay on the server. The link uses the same assignment as Plans. A second experiment would break links for already eligible users.
- A shared link sends the validated token in the body of one authenticated `POST /users/{id}/plan-links/resolve`. This can create a private invitation. It never accepts one. Only the returned plan is fetched. The signed-in viewer must be able to respond or manage it. An affirmative response opens the chat returned by the server. Passing closes the linked invitation after confirmation.
- Contact links claim waiting invitations by the signed-in account’s verified number via `POST /users/{id}/plan-contact-invites/claim`, then show Plans. No contact token or phone number goes in that request. Opening a forwarded link grants no access.
- No details or reason for a refusal, stale plan, revoked link, rate limit or invalid response. A timeout, connection failure or server outage offers a manual retry. A failed plan read reuses the resolved ID. Closing or switching viewers cancels the request and discards late results.
- No new persistence, database changes, dependencies, analytics, jobs or third-party services. The request count is one resolve plus one read per valid share and one claim plus the existing Plans load per contact link. No incremental AI or R2 operations.
- Browser routing to the app and third-party deep-link handoff are separate from resolving an invitation inside the PWA. Public landing pages stay unchanged. SMS recipients may still reach an App Store page. No change to outbound contact messaging.

## Copy for approval

- “This plan isn't available”
- “Couldn't open this link. Check your connection and try again.”
- “Done”, “Loading…”, “Try again”
- “Maya wants to hang out” with the organizer’s name, username or “Someone”
- “With Maya”, “With Maya and Ava”, “With Maya, Ava and Kai”, or “With Maya, Ava and 2 others” using eligible group names and counts
- “Tap I'm in and you'll add your pics to one Hangout together.”

## Evidence

`tests/plan-link.spec.js` uses synthetic responses through the Plans entry point. It covers the request order, deliberate responses, disabled states, privacy on refusal, retry behavior, account changes, group wording and narrow light and dark screenshots. `tests/plans.spec.js` and `scripts/tests/plans.test.mjs` exercise the surrounding views. The browser tests use emulation. They do not verify a physical device, an authenticated production request, or opening the public landing page from another app.
