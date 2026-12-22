# Plans and Hangouts on the web

The PWA follows iOS `PlansCopy`, `PlanComposerModel`, `PlanInviteModel`, `HangoutPageModel` and `HangoutLibraryAdd` at `c6f54c77f`. Server contracts are in `app/api/plans.py`, `app/api/plan_invite_links.py`, `app/models/plan_schemas.py`, `app/config/plans_rules.py` and `docs/plans-api-contract.md` at `bc6cef53b`.

## Rollout

Chats needs `enable_chats`, `enable_web_chats` and `plans_enabled`. Turning Plans off removes the entry points, closes active views and aborts requests. The PWA keeps sending its actual web build. The backend needs web-aware minimum versions for Who’s down, mute and Hangout access. A 404 on either optional collection keeps direct plans available. `plans_whos_down_enabled` additionally gates the friends strip and posting open plans. Adding to a Hangout requires `plans_memento_enabled` and the server’s member, capacity and media permissions. The separate daily Memento School-post flow is unchanged.

No new polling, cache keys, schema or independent user assignment. The linked experience follows existing server eligibility on both sides of an invitation. Views load on demand, read one friends page of 50 per tap, check groups in fit batches of up to 500, and use cursor pagination for Hangouts. The server rechecks pair safety, capacity, timing and account permissions when a write arrives.

## Who’s down and School

Only an open plan with `plans_school_post_enabled` explicitly on offers School sharing. Direct invitations and disabled or missing School settings skip the lookup. A changed switch invalidates an open draft using the existing Plans session guard. The School switch starts off. Posting a plan to friends stays available while checking.

Each open draft reads `GET /users/{id}/memento-school-posts/eligibility?account_only=true` once alongside the friends picker. Replies apply only to that draft in the active session. A known restriction, missing endpoint or access denial keeps the switch disabled. The server’s nonempty explanation takes priority. As in iOS `WhosDownReviewModel.checkSchool`, a temporary connection error leaves the choice to the organizer. The PWA still requires an explicit opt-in.

The receipt after opting in reflects the organizer’s returned `whos_down.post_hangout_to_school`, including false or missing values. It describes the saved sharing choice. The server controls when a card appears, which photos pass checks and which people appear. Where stays private. A missing decision never triggers a second send.

## State transitions

| State | Available action and result |
| --- | --- |
| Chats list, room, or card | Open plans, Hangouts, a picker scoped to the current chat, or the current server detail. |
| Direct invitation | Choose eligible recipients, activity, time, optional note and place. A retry of the same draft uses the original creation ID. A waiting group counts once against pending asks. |
| Open plan | All eligible friends can see it and join. A direct ping is optional. School posting starts unchecked. The strip never renders a note or location. |
| Pending invitation | Accept or propose another time, which accepts with a suggestion. Confirming Not now privately passes the invitation, or hides an open plan. Older and expired invitations have no response controls. |
| Organizer | Invite others, prepare a link or reset it, set a time and place, use suggestions, or confirm cancellation. An active cancellation leaves the chat in place. |
| Accepted member | Invite others, make suggestions, access the chat and Hangout, or leave the plan while keeping the chat. |
| Album member | Page through pics and videos, preview one new attachment and confirm sending it to the room and Hangout. Multi-segment recordings use one clip group. Uploads reuse request IDs while preview remains open. |
| School choice | Confirm before changing visibility for this Hangout. Only the organizer of an existing card can permanently remove it. Each change reads the server state again. |
| School audience | Only show the server-supplied gallery. No room link, private settings, add, or card removal. Changing audience during pagination drops earlier media. |
| Screen close or account change | Abort pending reads and release temporary object URLs. No plan, location, signed URL, invite link or draft is persisted by this module. |

## Remaining differences

The browser handles camera capture and sharing. The photo picker takes one attachment per confirmation. There is no native two-camera cover for a “Now” post, native batch trim, address book invitation, or incoming invite-link resolver here. The app can prepare, copy, share or reset an existing plan’s invite link. Videos with multiple returned segments have separate playback controls. Visibility starts opt-in for a new open plan, and saved per-Hangout choices come from the server. Existing browser haptics apply on supported devices.

## Copy for approval

The interface reuses iOS words and the shared browser safety and error dialogs. Braces denote values from the server or the selected people.

- Navigation — “Plans”, “Hangouts”, “Plan”, “Hangout”, “Back”, “Close”, “Loading…”, “Try again”, “Load more”, “Couldn't load. Try again.”, “Who's down?”, “You”, “Invited you”, “Answer”, “Your plans”, “Your plan”, “No Hangouts yet”, “{count} pic”, “{count} pics”.
- People — “Make a plan”, “Make a plan with a friend”, “Pick a friend, or a few, and see who's in. Then add your pics to one Hangout together.”, “Everyone's pics from the plan go into one Hangout.”, “Who”, “Also ping”, “Friends see this on Recent. Only the friends you pick get a ping.”, “Invite friends”, “They get the same invite. If they can't make it, nobody's told.”, “Add friends on Valid to make plans with them.”, “Search friends”, “Invited you · Answer”, “Can't join this one”, “Gets it when they update Valid”, “Don't see someone? They may need to update Valid.”, “Do you know {name}?”, “Yes”, “Invite”, “Next”, “Discard this plan?”, “Discard”, “You've invited a lot of people today. Try again tomorrow.”, “You have a few plans waiting. Wait for an answer or let one expire.”
- Draft — “What”, “Just hang out”, “Get food”, “Get boba”, “Movie”, “Mall”, “Play games”, “Study”, “Football game”, “Basketball game”, “Baseball game”, “Sports game”, “Other”, “What do you want to do?”, “Say what you want to do.”, “When”, “After school”, “This weekend”, “Next week”, “Pick a time”, “Decide later”, “Later today”, “Now”, “Date and time”, “Pick a time in the next two months.”, “Where”, “Add a place”, “Add a place.”, “Only people in the plan see this.”, “Note”, “Add a note”, “Friends who can see this can join.”, “Post the Hangout to School”, “Your name and approved pics can appear on the Hangout card. Where stays private.”, “Post”, “Send invite”, “Sending…”, “Sent! We'll ping you when someone's in.”
- Answer and manage — “This plan isn't available anymore.”, “In · {names}”, “Invited · {names}”, “Friends who join later can see the chat from when they join.”, “I'm in”, “Another time”, “Send this time”, “{name} sees you're in for another time.”, “Not now”, “Not now?”, “{name} won't be told.”, “Open chat”, “Set time”, “Suggest time”, “Set place”, “Suggest place”, “Use suggestion”, “Save”, “Cancel plan”, “Cancel this plan?”, “It just ends. Nobody's told why.”, “Everyone in the chat sees it was cancelled. The chat stays.”, “I can't make it”, “Can't make it?”, “You stay in the chat.”, “Mute plans from {name}”, “Unmute plans from {name}”, “Report or block”.
- Link — “Invite with a link”, “Friends of anyone in the plan can join from it.”, “Share link”, “Copy link”, “Invite link”, “Link copied”, “Reset link”, “Reset link?”, “The old link will stop working.”
- Album — “Take a pic”, “Camera roll”, “Add to the Hangout”, “Discard this pic?”, “Preview”, “Choose a photo or video.”, “Choose a shorter video.”, “This goes to the chat and Hangout. Your school can see it once it's checked.”, “This goes to the chat and Hangout. Your pics are off School.”, “No pics here yet.”, “No pics here anymore.”, “Previous”, “Checking for School”, “In review”, “Not on School”, “On School”.
- School — “Show my pics on School”, “Show my pics on School?”, “Your school sees them on the Hangout card once they're checked. Where stays private.”, “Show”, “Take my pics off School?”, “Your pics stay in the Hangout.”, “Take off”, “Take the School card down”, “Take this Hangout off School?”, “This can't be undone. The Hangout stays in the chat.”, “Take down”.

- School check — “Checking School access…”, “Add your school to post to School.”, “Your posts are set to a smaller audience, so this can't go to School.”, “Posting to School isn't available on your account.”, “Posting to School isn't available right now.”, “We'll check when you post. Your name and approved pics may appear on School. Where stays private.” Current server explanations also include “Your posts are set to Friends, so this can't go to School. You can change who sees your posts in Settings.” and “You can't post to School right now.”
- School receipt — “Sent! School sharing is on for you.”, “Sent! School sharing is off for you.”, “Sent! We couldn't confirm your School sharing setting.”

## Checks

Use the local synthetic demo at `/app/?demo=1&signin=1&recap=off&social=1` and open Chats. Run `node --test scripts/tests/plans.test.mjs` for model and media checks, then `PLAYWRIGHT_PORT=5812 npx playwright test tests/plans.spec.js --workers=1` for 320 and 390 px light/dark renders and browser workflows. The School tests supply synthetic eligibility, enabled and disabled config, and organizer responses. The standalone demo omits the School flag and keeps this control hidden. No live invitation, report, message, upload or School post is needed.
