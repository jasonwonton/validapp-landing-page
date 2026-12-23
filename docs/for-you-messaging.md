# For You messages

Compare iOS c6f54c77f and API bc6cef53b. A profile that accepts messages from everyone or a mutual that accepts messages gets Message. Chats opens the selected profile's inbox. The server owns requests, permission to send, notices, and read state. Chat never falls back to the school account. It closes on logout, selection change and gate removal. With enable_web_for_you, for_you_enabled or for_you_chat_enabled off, existing chats stay unchanged. No database changes, local message storage or experiments.

Test with synthetic profiles on a narrow screen in light and dark. Verify the acting handle, inbox and requests, concealed text, draft warnings, retry after a lost response, read through visible sequence, and an account switch with a response pending. Check disabled and watch-only behavior.

## State and safety

- Use the signed-in profile selection and owned handle. Never show the main name in the room. Every room call pins identity_id. Profile deletion, switching and logout invalidate outstanding results. A new open request gets a UUID per profile visit. An unchanged retry reuses its ID.
- Use the backend's inbox or requests folder, opaque next_cursor, newest-first messages and next_before. Render oldest first and preserve scroll when prepending. Read only through the loaded tail when visible at the bottom. Preserve the draft and reply across refreshes.
- Show Accept and Decline for incoming requests, suppress sends at the request limit and in read-only rooms. Reports and blocks work from a concealed message. No media attachments. Pause and appeal use the account endpoint.
- Sender protection mirrors dm_solicitation_rules.json and dm_opener_rules.json from bc6cef53b. Refresh opener rules from the authenticated endpoint. The built-in copy remains available offline. Apply scopes and the early-message count. The API still enforces restrictions. A 409 nudge offers editing or explicit confirmation. A refusal retains the draft. Recipient notices suppress body and quote previews until revealed.
- Share the account's existing chat event stream. Ignore messages for other profiles and rooms. The visible room reloads after a burst of changes, foregrounding, and every minute in case of a lost signal. The stream carries no message bodies. Typing sends at most once per 3.5 seconds while composing in an open chat. Room contents stay out of the app cache.
- Scope differences from the native app include starting conversations from a profile instead of a dedicated compose search, only the selected profile's inbox, no native push opening or per-profile unread badge, and no offline outbox.

## Copy for Jason

- Navigation and identities use “Message”, “For You messages”, “As @{handle}”, “Back”, “Chat options”, “Chats”, “Requests”, “Requests ({count})”, “You · {preview}”, “Messages”, “Message request”, “No messages yet”, “No message requests”, “Say hi”, “Loading…”, “Show more”, “Earlier messages”, “Try again”, “Ask for a review”.
- Conversation controls use “Send”, “Seen”, “Typing…”, “Reply”, “Replying to · {message}”, “Cancel reply”, “×”, “Edit”, “Send anyway”, “Unsend”, “Delete for me”, “Delete chat”, “Delete”, “Report”, “Block”, “Show”, “Cancel”, “Mute”, “Unmute”, “Muted”, “Unmuted”, “Mark as unread”, “Report sent”, “❤️”, “😂”, “👀”, “🔥”, “😮”, “👎”.
- Request states use “Accept this message request?”, “Accept”, “Decline”, “Decline this request?”, “Wait for a reply to send more.” and “You can no longer send messages in this chat.”
- Confirmations use “Block @{handle}?”, “This hides all their profiles and ends your follows.”, “Unsend this message?”, “This removes it for both of you.”, “Delete for me?”, “They’ll still see this message.”, “Delete this chat?”, “They’ll still see the messages.”
- Sender warnings use “This might make someone uncomfortable. Are you sure you want to send it?” and “This might be hurtful.” Recipient notices use “This message may not be safe. You don't have to answer. You can block or report them.”, “This message may be hurtful. You can block or report them.” and “This message may be inappropriate or harmful. You can block or report them.”
- Errors use “Couldn't open this chat.”, “Couldn't load messages.”, “Couldn't request a review.”, “Couldn't send your message.” and “Couldn't do that. Try again.” Existing category, report and server-provided pause, nudge and refusal copy remain shared.

## Device storage for the Chats account picker

| Key in localStorage | Contents and limit | Lifetime and removal |
| --- | --- | --- |
| `valid:pwa:v1:<userId>:chat-account` | One explicitly chosen For You profile UUID and a millisecond timestamp per signed-in account. No handles, messages or credentials. | Seven days from the pick, without extending on reads. Main Chats selection, confirmed deletion, a different server selection and sign-out clear it. Expired or malformed records are ignored and removed on inspection. |

A tap from another tab can restore only the inbox. First confirm the server selection and use the inbox’s normal owned-profile and eligibility checks. Never write a selection to restore it. Back, a cold launch, another tap on the same tab, room and request links, pushes and invites keep their own destinations. New input or navigation cancels the pending open. Storage or confirmation failures leave main Chats usable. Existing web Chats, For You and messaging switches gate this behavior.
