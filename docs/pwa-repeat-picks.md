# Repeat-pick matches in Chats

The PWA follows iOS `MutualMatchModel`, `MutualMatchCard` and `RepeatPickRequests` at `c6f54c77f`. The contract comes from `app/api/repeat_picks.py`, `app/services/repeat_pick_connect.py` and `app/repositories/postgres/repeat_picks.py` at `bc6cef53b`.

## Eligibility and rollback

The PWA requires `enable_chats`, `enable_web_chats` and `repeat_pick_connect_enabled` to be true. An absent or disabled flag removes the card, prevents its requests and leaves existing chats and answers intact. The existing backend school experiment controls eligibility. A missing school or the holdout arm (50% of schools by default) returns no offer. There is no client lottery or client-side analysis of polls.

For a new offer, each person must have picked the other at least twice over 14 days, with at least three repeat targets each to protect anonymity. The server checks pair safety, existing chats, a 30-day pair cooldown and a daily offer limit. The first answer stands. A second yes triggers another safety check before opening the accepted room and notifying both participants. No new backend changes, flags, experiments, push types or cache keys are required.

## State and consent

| Server result or action | PWA behavior |
| --- | --- |
| No offer, invalid payload, failed read | Omit the card. |
| Open | Show an anonymous invitation with two explicit choices. |
| Connect | Light haptic. POST only the yes answer, with the device time zone in the URL. Disable both buttons while sending. |
| Not now | POST no. Remove the card on success. |
| Temporary answer failure | Offer a retry. A missing, forbidden or expired prompt disappears. |
| Waiting | The other person may have declined or may have yet to respond. Both cases have identical copy. Drop all partner and room fields before rendering open or waiting states. |
| Expired | Open and waiting invitations automatically disappear at the server deadline, normally seven days after offer. |
| Matched | Require a partner and chat ID. Show the first name and avatar. Hide a known blocked, inactive or unaccepted chat. The server can return matches for three days after mutual consent even if the original invitation expired. |
| Say hi | Light haptic. Navigate to the existing chat. No text, wave or invitation is sent. Remember up to 50 opened match IDs locally for each viewer. |
| Account reset | Clear the card, expiry timer and pending request. Ignore late responses. |

The inbox reuses a successful read for five minutes, including a null response. Failed reads wait one minute before the next inbox reload can retry. There is no independent polling. The single expiry timer only updates the UI. The PWA never sends a candidate user ID or an inferred match. The separate one-sided Play banner is outside this inbox flow.

## Copy for review

All text follows the iOS card.

- “Someone you keep picking keeps picking you”
- “They'll only know if you both say yes.”
- “Not now”
- “Connect”
- “Didn't send. Try again”
- “You're in”
- “If they say yes too, we'll open a chat.”
- “You and {first name} picked each other 👀” with “a friend” as fallback
- “Your chat is open”
- “👋 Say hi”

## Verification

Use `/app/?demo=1&signin=1&recap=off&social=1` and open Chats. The synthetic mutual answer opens the existing Noah demo room. Run `PLAYWRIGHT_PORT=5813 npx playwright test tests/repeat-picks.spec.js --workers=1` for 320 and 390 px light and dark renders plus privacy, expiry, retry, storage, session and request checks. No production vote, match or message is needed.

## Play and the private Say hi prompt

iOS `RepeatPickPlayLayer` and `RepeatPickPromptModel` use a separate, voter-only offer. The live answer in `app/api/questions.py` can include `repeat_pick` after a server-approved vote. Only that response and the same three switches above can load the Play module. The PWA never calculates eligibility, reads another voter’s choices or offers this on a queued vote replay. Turning off the existing switch removes the offer and blocks new sends. The school experiment and existing chat safety checks remain authoritative.

An untouched offer stays below the next poll for 12 seconds. Short screens use a compact single row so choices and actions stay visible. Dismissal sends nothing. A tap gives light haptic feedback and starts or reuses a direct chat with source `repeat_pick_play`. Only an accepted membership sends the single 👋 text. A pending invitation opens for review without a wave. A failed attempt keeps the same two request IDs for an explicit retry. No pick data enters the message or browser storage. A session change, a known block or an eligibility change prevents a late room response from sending the wave. An already submitted request cannot be recalled.

### Play copy for review

- “You've picked {first name} {count} times this week”
- “They won't see your picks”
- “👋 Say hi”
- “Didn't send. Try again”
- “You said hi to {first name} 👋”
- “{first name} invited you to chat”
- “Open”
- “Close” for screen readers

### Play verification

Use synthetic votes and intercepted chat writes in `tests/play-repeat-picks.spec.js`. Run with the inbox regression file on one Android Chromium worker. The 320 by 568 and 390 by 844 cases save light and dark PNGs, check the button sizes and verify the poll actions fit above the banner. Real users, production settings, physical devices and backend data remain untouched.

## A match after a direct invitation

A Play wave or another direct invitation can open a room between the original anonymous offer and the second yes. The chat row can already say `active` while a member is still `invited`. The server keeps the pair's room and accepts the outstanding invitation during the mutual match. A previous Chats response can still list the invitation.

On either a match read or an answer response, a conflicting cached invitation triggers one detail read for that room. The PWA updates the row only when the response confirms the same active room with exactly the viewer and their partner accepted and unblocked. An intervening block, logout, changed session, disabled switch or newer row takes precedence. An unresolved or unavailable invitation stays hidden. This path neither accepts an invitation nor sends a wave. Ordinary matches and anonymous prompts add no room reads. A successful answer takes its state from the same server match ID, so an earlier answer on another device still stands.

The contracts live in `app/repositories/postgres/chat_rooms.py` (room creation), `app/repositories/postgres/repeat_picks.py` (first answer and mutual consent), `app/repositories/postgres/people_requests.py` (existing room), `app/api/repeat_picks.py` (responses) and iOS `MutualMatchModel.answer`. Existing rollout and copy apply unchanged.

Run `PLAYWRIGHT_PORT=4682 ./node_modules/.bin/playwright test tests/repeat-match-reconcile.spec.js tests/play-repeat-picks.spec.js tests/repeat-picks.spec.js --project=android --workers=1` for the synthetic room, navigation, no-extra-message and safety cases.
