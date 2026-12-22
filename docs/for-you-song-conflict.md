# Saving a For You profile after a song changes

A second device can change the favorite song while Edit profile is open. The server refuses the whole edit with HTTP 409 and `favorite_song_conflict` if the expected track no longer matches. Previously every Save sent the same stale expectation.

The editor now checks the signed-in account and reads the owner's profiles once after that specific refusal. It updates the published song only from the exact profile being edited, even when another profile appears first. Handle and bio drafts stay intact. Untouched fields can take fresher defaults. If the read fails, the profile is absent, or song editing is unavailable, Save stays disabled. Try again only reads the profiles.

The user can keep the published song or save their own choice. There is no automatic retry of a write. Keeping the published song leaves song fields out of the next edit. Choosing a song after a remote removal sends an explicit null expected track. An account reset closes the editor and discards late results.

This follows `PostingIdentityEditor.swift` and `ForYouFavoriteSongDraft.conflicted` in `ForYouFavoriteSongAPI.swift`. The server contract is in `app/api/posting_identities_models.py` and `app/services/posting_identity_responses.py`. No server, persistence, or flag changes. The existing per-profile favorite song availability controls this UI.

## Copy for review

- “Your song changed to ‘Watercolors’ on another device. Check your choice and save again.” The actual song title replaces the example.
- “Your song changed on another device. Check your choice and save again.”
- “Your song was removed on another device. Check your choice and save again.”
- “Keep current song”
- “Leave song off”
- “Couldn’t check your current song. Your edits are still here.”
- “Try again” uses existing copy.

## Checks

Run `PLAYWRIGHT_PORT=4684 npx playwright test tests/for-you-profile-tools.spec.js tests/for-you-import-entry.spec.js --project=android --workers=1`. The tests use synthetic data and include 320 px light and 390 px dark renders. They simulate a second device and a session reset. They do not exercise production accounts or song providers.
