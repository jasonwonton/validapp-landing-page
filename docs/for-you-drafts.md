# For You drafts on the web

An account can save a photo carousel or video, return from its own Posts grid
or the recorder, and edit, post or delete it. A video reply retains the target
IDs. The draft stores no copy of the original comment or author. Local drafts
are private to the signed-in account and disappear at sign-out. The grid reads
the owner's index in newest-first order. Moving a draft to the posting queue
uses one IndexedDB transaction, so an aborted write preserves the draft.

## Rollout and rollback

Use the existing account assignment for enable_web_for_you. Keep the same
feed and posting limits for all accounts in a rollout. Compare completion
among accounts offered posting, with duplicate posts and failures as guards.
There is no separate assignment for local save or recovery. The server owns
publication, media checks and permissions. Disabling web For You hides the
entry points and leaves stored drafts in place until sign-out. Re-enable on
a version that supports the drafts store. Never delete a user's storage as
a rollback step.

IndexedDB valid-for-you-posts v2 adds a drafts store alongside the existing
jobs. The v1 jobs survive the upgrade. A v1 client cannot reopen a v2 database
and will fall back to in-memory posting. Keep the v2 reader on rollback.
Drafts use the browser's quota and may be evicted by the browser. No upload,
server migration, shared cache or extra paid request occurs on save. The
incremental server cost for local drafts is $0 per day.

## Copy for review

- Drafts
- Drafts: {count}
- Save
- Save draft
- Save this video?
- Keep recording
- Discard
- Drafts stay on this phone. Find them on your For You profile and in the camera.
- Only you can see your drafts. They're kept on this phone and removed when you sign out.
- Posts you save as drafts show up here.
- This draft couldn't be opened.
- This draft couldn't be saved. Free up space and try again.
- Close
- Select
- Cancel
- Delete
- Delete ({count})
- Delete draft
- Delete drafts
- Delete this draft?
- Delete {count} drafts?
- It's deleted from this phone. This can't be undone.
- 1 photo
- {count} photos
- {minutes}:{seconds}
- Photo draft, {photo count}, saved {date}
- Video draft, {duration}, saved {date}
- Something went wrong. Please try again.
