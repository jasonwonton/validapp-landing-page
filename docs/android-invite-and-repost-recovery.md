# Android invite credit and repost Undo

## Root causes and corrections

On Android a Valid invitation reaches signup with an invitation token. An embedded browser cannot use the required passkey flow. The ordinary Open in Chrome action intentionally omits invitation tokens and the new browser has separate tab storage. An invited person can now explicitly copy the signup link and paste it in Chrome. Only a validated invitation goes into this link on a supported Valid origin. The action is limited to the embedded browser signup error. The sign-in and ordinary signup handoffs stay unchanged. Empty or invalid invitations replace any earlier invitation in the tab.

A repost can succeed on the server while its response is lost. If a queued removal also loses its connection, the previous client compared the user's last tap to an unconfirmed value and silently dropped Retry. Retain uncertainty and offer explicit removal. A new server card already showing the desired state does not need a retry. The UI keeps the last confirmed count. No background replay.

## Checks and rollout

Both missing-action tests failed before their fixes. A separate regression reproduced copying a stale invitation after opening a malformed link. The new tests use synthetic data, a mock clipboard and intercepted API calls. They do not issue a reward or send an invitation. Verification of a real referral still requires an eligible new friend to finish signup and verification.

Reviewed ordinary sign-in, the Chrome intent, invalid links, clipboard denial, explicit retry, account and profile switches, private saves, restored counts and fresh cards. Existing signup and repost gates apply. No new persisted data, changes to external pages, backend edits, prices or flags. Revert the web merge or restore the prior immutable pin for rollback.

## Copy for review

- “To keep your friend’s invite, copy the link and paste it in Chrome.”
- “Copy invite link”
- “Link copied. Paste it in Chrome to join.”
- “Couldn’t copy. Open the original invite in Chrome.”
- Reused “Couldn’t remove repost” and “Retry”.
