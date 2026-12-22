# Who's down in Chats

The PWA follows iOS `WhosDownStripModel`, `WhosDownStripViews`, `WhosDownFriendPager` and `WhosDownFriendView`. It uses the authenticated `GET /users/{viewer}/whos-down` response and the existing Plans write routes.

## Reachability and recovery

Chats requires `enable_chats` and `enable_web_chats`. The discovery UI also needs `plans_enabled` and `plans_whos_down_enabled`. Disabling Who's down removes the entry points and leaves ordinary Plans and Chats available. The same fallback applies when the server reports a missing collection. The viewer's `open_plans_left` controls the creation shortcut. All eligibility and access decisions stay on the server. This is the same experience for everyone in the existing rollout, with no new flags, storage keys or API changes.

* The visible Chats list and Plans share one in-flight request per viewer. Returning to Chats or foregrounding reuses a response for 30 seconds. Manual refresh bypasses this window. Expiry uses the server clock and a local timer, without network polling. Replies are discarded on invalidation. Sign-out, account changes and disabled flags clear discovery. A block also closes discovery and filters the next response for the blocked person.
* Recent shows up to five circles beside conversations. With more than five groups, the first four appear beside a count that opens the complete list. Own plans come first. A friend has one circle, labeled with their additional plan count. Albums for members retain the server's ordering and their own 24-hour picture window. Only the list and visible thumbnails load. Opening a friend uses the same response and never reads another person's private plan details.
* A row in the full list opens that exact page. Arrow buttons, keyboard arrows and horizontal swipes move only within the same organizer. The left edge remains available for Back. When both images exist, tapping swaps them. A friend card omits note and place.
* From Chats, accepting or suggesting another time opens the chat returned by the server. From Plans, the existing membership detail opens. Back removes an accepted card from the retained list. A quick join cannot be repeated by the error screen's retry. Not now confirms before privately hiding a single card. The next sibling opens if available. An already missing card also leaves the pager. Mute applies across the organizer's pages. Report and Block use the existing safety flow.

## Copy for review

| Location | Text |
| --- | --- |
| Chats and overflow | “Who's down?”, “You”, “Your plans”, “Friend”, “Soon”, “Hangout”, “+{count}”, “📸 {count}”, “{count} more plan”, “{count} more plans”, “Who's down? {count} more people” |
| Card and accessibility | “{name} · {page} of {count}”, “Previous plan”, “Next plan”, “More options”, “Swap photos”, “{name}'s photo”, “In · {names}” |
| Reused prompts | “I'm in”, “Another time”, “Not now”, “Friends who join later can see the chat from when they join.”, “{name} won't be told.”, “Mute plans from {name}”, “Unmute plans from {name}” |

Names, times, activities, album titles and headlines come from the server or existing display helpers. Report, Block, confirmation and error labels reuse the existing dialogs.

## Verification

Use `PLAYWRIGHT_PORT=4682 ./node_modules/.bin/playwright test tests/whos-down-strip.spec.js tests/plans.spec.js --project=android --workers=1`. The strip spec uses synthetic accounts, intercepts the discovery response and writes 360 px Chats and friend PNGs in light and dark. The Plans spec exercises 320 and 390 px layouts. These tests cover browser emulation, without live joins, reports, messages or uploads.
