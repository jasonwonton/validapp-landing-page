# For You new message

Mirror ForYouInboxView, ForYouChatNewMessageScreen and ForYouChatPeopleSearch. A tap on the inbox search row focuses a For You handle search. Search uses the current user's existing public profile search after 250 ms idle, at most 20 results. Opening a result requires an explicit tap. The server decides eligibility, blocks, limits and pause status. No school account search, fallback sender, local storage or automatic messages. Back returns to the search. A profile or account change closes the session. Retry an interrupted open with its original request ID.

This restores an existing messaging path under enable_web_for_you, for_you_enabled and for_you_chat_enabled. Disabling chat hides both entrances without changing conversations. No ranking, experiment assignment or new send treatment. No migrations, new cache keys or third-party services. Request cost depends on search use. One existing search per settled query and one existing chat open per tap, followed by regular room paging on success. Risks to check include stale results, server refusals, retry identity and premature read receipts.

## Interaction checks

The inbox, New message and room each use the app's existing detail history. The browser Back button and the on-screen arrow both return one level. Query text stays in this profile's in-memory inbox only. Return from a room searches again so blocked profiles are filtered by the server. Changing the query cancels pending search and opening requests. When selecting a result, reuse the opened room as the initial preview and validate both identities before reading messages. Never send on open. Keep request controls, read-only rooms and concealed messages in the shared chat screen.

## Copy for review

- “New message”, “Search For You profiles”, “Message @{handle}”, “School email verified”
- “Only For You profiles show up here, not main accounts. As @{handle} you can message profiles you follow each other with, or ones that take messages from everyone.”
- “No For You profiles start with @{prefix}.”, “Couldn’t search right now. Check your connection.”
- “You can’t message @{handle} right now.”, “Chat is taking a short break. Try again soon.”
- “You’ve sent a lot of message requests today. Try again tomorrow.”, “You’re sending a lot. Wait a minute, then try again.”
- Reuse “Loading…”, “Try again”, “Couldn't open this chat.” and the server’s pause and new-person limit messages.

## Push delivery remains separate

The iOS PushTapRoute reads profile_chat_message only with valid for_you_chat_id and identity_id. A request opens Requests without previewing the message. ActivityActionPerformer and ForYouInboxPushOpener push the room on the shown inbox, waiting up to eight seconds on cold launch. A different owned profile opens modally without switching the account. The server's app/services/for_you/chat_delivery.py calls APNs delivery only. A browser route alone cannot deliver these pushes. app/services/web_push.py currently has no matching URL. A future backend change requires separate rollout approval, mute and preview protections, and the existing web push fanout without logging private message text as Activity. A PWA receiver should require the recipient hint via push-recipient.js, validate ownership and both IDs, and remove targets from the URL in handleForYouLinkRoute. Never use the main chat route. The current PWA opens only the selected identity.
