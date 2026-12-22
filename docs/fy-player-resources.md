# For You playback lifecycle on the web

The reference iOS client registers a player while the rail is present in `ForYouPagePlayers.swift`. `ForYouWarmStart.swift` limits preloading based on power and memory, and `ForYouWarmStartHost.swift` discards prepared work on memory warnings. The browser uses the existing player pool and lifecycle events. There is no new telemetry, permission, rollout setting or user-facing wording.

## Resource limits

- The active pager keeps the current card and up to two cards on each side. Each distant snap target stays in the scroll layout, but its images, caption observer and controls are released. On a return swipe the player rebuilds the card from the existing post and the current profile.
- The pool assigns up to three video sources. When the browser reports 2 GB of device memory or less, it assigns a single source and builds at most three cards. A missing device-memory hint keeps the ordinary pool.
- A hidden player drops its preload work and keeps at most its paused current card. A pagehide releases all decoder sources and stores playback position in memory. Returning restores the active list without playing the feed underneath it. Destroying a route cancels pending playback callbacks and card reads. No writes are retried.
- Light snap targets, post data, visit positions and watch sequences still scale with the visited list. Preserving them keeps backward swipes and event order intact. This limits live media resources and full card subtrees. It does not establish a fixed process memory ceiling.

## Local evidence

In Android Chromium, 18 swipes left 21 full card subtrees while the existing video-count check passed. A hidden tab retained two assigned sources. Simulated low-memory playback assigned three. A backgrounded profile player failed to resume, and a simulated pagehide retained the active source. The regression suite exercises these five failures and closing a linked post before its response arrives.

Run `PLAYWRIGHT_PORT=4683 npx playwright test --project=android --workers=1 --retries=0 tests/fy-resources.spec.js tests/fy-actor-sync.spec.js`. Additional focused tests in `for-you.spec.js` and `for-you-links.spec.js` cover media grants, retry, account transitions, hearts, backdrop playback and watch time. These are synthetic browser checks. Physical device memory pressure, OS eviction, battery usage and process memory were not measured.

The existing For You gates remain authoritative. Revert the web change to restore the earlier playback lifecycle. There are no saved-data migrations or server changes.
