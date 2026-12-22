# For You when a page resumes

The account selects its For You profile on the server. A browser tab and an installed PWA can have different cached selections. Before this change the player could still show the previous profile after returning from another tab, even though the server would credit a like or public repost to the newly selected one.

## Contract and fallback

- The author belongs in the like path. The viewer’s acting profile comes from the current signed-in session. See iOS `ForYouFeedModel+PostChanges.swift` and API `posting_identities_posts.py`, `posts_reactions.py`, and `posting_identities_profiles.py`.
- On returning to an active document or restoring it from the back/forward cache, re-read the selection. A change in another same-origin tab sends a content-free invalidation over BroadcastChannel. A browser without that channel still refreshes on foreground. Hidden tabs defer the refresh.
- A like, unlike or public repost racing that check waits for it. A change of actor drops the pending tap, redraws the controls and requires another tap. A failed check prevents the write and can be retried. Account-private saves stay private. No new wording.
- A player may outlive the service worker’s 24-hour key lifetime or its stored state. A failed playback refresh re-sends the newly fetched media headers and waits for the existing acknowledgement before retrying. Routine pages still send each distinct key once per worker. Account reset drops pending reads and clears the keys.
- Existing web For You, saves and public repost switches continue to gate these paths. There is no server schema or migration, new cache or client version requirement. No experiment divides users by whether their identity is checked. The incremental request budget is one shared GET per foreground with a known selection or active tab invalidation, plus existing visible-card reads if the actor changes. No periodic polling or extra request per steady-state tap.

## Verification

`tests/fy-actor-sync.spec.js` exercises browser restoration, cross-tab invalidation, same-actor coalescing, offline retry, watch-only transitions and late media responses on logout. Android browser emulation uses the existing synthetic demo. Playback tests inject a simulated worker and count key transfers. Real-device playback, OS worker eviction and live multi-device races remain unverified.

A profile can still switch on a separate device between validation and the server write while this page stays foregrounded. Preventing that race requires the server to validate the expected actor at write time. No changes to the deployed API are included here.
