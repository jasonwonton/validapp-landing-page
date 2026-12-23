# For You messages and Ask Me on the web

## What changed

- The inbox shows timestamps, unread and request status and server-supplied school verification. A long press or More opens the same safe actions as the room. Previewing a request keeps it unread. The inbox offers a shortcut to Blocked profiles.
- Followers and Following offer Message for eligible rows on the active profile. Follow back and pending requests retain priority. Unfollow remains available under More. Profile controls respect the existing haptics preference.
- Done dismisses the Ask Me keyboard without sending. The draft stays visible during a send. Closing the prompt cancels pending sharing work. Retry an unavailable access check or switch off an active link. Reset and toggle results are scoped to the initiating session.
- Android Story instructions explain where to put the link on Instagram or Snapchat. The platform share sheet still requires the user to add it.

## Review

Checked profile and session changes, delayed replies after Back, request restrictions, suppressed read markers, duplicate writes, touch cancellation, pagination during mutations, report and block confirmation, accessibility labels and 320px layouts in both themes. Existing server and feature gates stay in charge. The browser cannot guarantee native haptics or control a third-party editor.

Local evidence includes 55 focused Node checks, 58 Android Chromium integration checks, 30 Ask Me and Profile checks and 8 Ask Me settings and safety checks. Suites overlap. Demo data only. New release and physical-device verification are pending. Earlier release tests do not cover this change.

Revert the web merge or restore the prior static release pin to roll back. No price, feature configuration, external link, persistent storage, API or backend changes.

## Copy for review

- “Done”, “Send”, “We couldn’t check your Ask Me access.”, “You can still turn off your link.” and “Try again”.
- “Valid will create a Story image and copy your Ask Me link. Add your link with a Link sticker.” Snapchat ends with “Add your link with Attach to Snap.” If enabling, the existing introduction reads “People with your link will be able to ask you anonymous questions.”
- “Message”, “Message @handle”, “Send @handle a message request” and “Couldn't open this chat.”
- “Blocked profiles”, “See and unblock For You profiles” and “Couldn't load blocked profiles.”
- “You: …”, “Say hi to @handle”, “School email verified”, “Request”, “Muted”, “You can’t message right now”, “99+” and “N unread”.
- “More actions”, “Mark as read”, “Mark as unread”, “Accept”, “Decline”, “Mute”, “Unmute”, “Unmuted”, “Report”, “Block”, “Delete chat”, “Delete” and “Couldn't do that. Try again.”
- “Decline @handle’s request?” and “They won’t be told. The request leaves your Requests.”
- “Delete this chat?” and “It leaves your inbox and its messages are deleted for you. @handle keeps their copy and can still message you. To stop that, block them.”
- “Block @handle?” and “This hides all their profiles and ends your follows.”
- “Thanks for telling us” and “Valid will review your report. Want to block @handle too? They won’t be told. You’ll stop seeing each other’s posts and this chat closes.”
