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

## Pending likes across players

Before this change, closing a profile player discarded its pending likes. In a synthetic Android run against `e6ff60f`, the reopened tile kept a rejected heart, a successful like never reached the feed, and tapping Like then Undo then Back sent only PUT. These three tests failed before the fix. A fourth test caught Undo being lost when a reply replaced the button between pointer press and release during development.

The feed, profile lists, Discover, watch history and linked posts now share pending writes for the current viewer and selected profile. Once an in-flight write finishes, the last requested change for that post can run. A rejected write restores the last confirmed state in the grid too. Buttons keep their DOM identity and focus. The original player can show a refusal only while that same post is still open. Changing profiles or signing out discards the queue and prevents replay. A request already sent may still have reached the server. The client cannot undo a request already committed under an old session.

Six delayed-response tests in `tests/fy-actor-sync.spec.js` cover those cases plus a profile change and a session reset. All 31 focused Android Chromium checks passed across the actor, For You, own profile and setup specs. The tests used local demo accounts. They establish these races and their fixes, without attributing every report to the same cause. Existing server eligibility rules, public and private repost behavior, user-facing copy, settings and event types stay unchanged.

## Opening and closing media during a swipe

A second pass reproduced three failures. A photo strip retired before its 90 ms settle callback caused a null element error. Backgrounding between the two frames that open a Discover tile or a watch history tile left that player empty after foregrounding. The callback now checks that the carousel still belongs to the pager, and both lists let the shared player defer playback until visible.

The tests in `tests/fy-resources.spec.js` hold the pending carousel callback or send visibility events between frames. Each resumed list must have exactly one playing video and the feed underneath must stay paused. The production-config test in `tests/for-you-own-profile.spec.js` now opens Profile → Settings before Watch history, matching the current UI. These synthetic cases do not exercise physical OS suspension.

## Undo after a lost reply

Returning from a profile can expose its pending heart in the feed. If the first write times out after committing, the server may differ from the last confirmed state. A second explicit tap now sends its requested state after a network failure, HTTP 408 or a server error, even when that state matches the original card. A definite 403 still avoids a redundant Undo. There is no automatic replay. Actor, viewer and rollout checks still apply to the queued tap.

The focused Node checks in `scripts/tests/for-you.test.mjs` failed for lost replies, 408 and 503 before the change. The browser regression in `tests/fy-actor-sync.spec.js` holds an actual demo PUT reply while the user goes Back and taps Undo in the feed. It checks the demo server's resulting heart and count.

## Repost retries after switching profiles

A failed public repost on profile A left its Retry on screen after switching to B. Tapping it sent no request, briefly showed the optimistic count and rolled back silently. The real queue reproduced this in Node and the first Android Chromium check failed on the stale visible button. The browser run was then interrupted for Mac memory pressure. Use the command below to verify the updated browser code and capture both themes.

A public retry now expires when its actor changes. The active post can show one new toast, “Profile changed. Tap Repost again.” Only a new tap can submit as the new profile. The last retry survives card recycling for the same viewer, holding the post ID and requested action without any media or DOM. A private retry stays private. A retry expires on sign-out or when saves are disabled. Existing unavailable-post and rate-limit messages still take precedence for ordinary refusals.

```sh
PLAYWRIGHT_PORT=4683 npx playwright test --project=android --workers=1 --retries=0 --output=/tmp/fy-repost-final tests/fy-actor-sync.spec.js tests/for-you-reaction-refusals.spec.js tests/for-you-own-profile.spec.js -g 'repost|reposts|fysave=|offline selection'
```

The light and dark cases save `repost-switch-light.png` and `repost-switch-dark.png` under Playwright's test output directories. The focused queue tests are in `scripts/tests/for-you-reposts.test.mjs`.
