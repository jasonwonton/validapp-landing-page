# Hangouts and repeat match privacy

## Browsing a Hangout

The viewer follows the album cursor with Next, keyboard arrows or a horizontal photo swipe. Video controls keep native gestures. A filtered page may load one more page automatically on the same tap. If there are still no visible items, Load more asks before another request. A repeated cursor stops. Returning to the album restores the selected tile. Closing a video releases its source. Back cancels pending reads. A different audience discards the previous media and member controls.

## Repeat matches

Feed, Play and Chats share an in-flight block list for the signed-in session. A repeat match must wait for the list even if its room is outside the first page. A missing or failed list withholds the match. A viewer block immediately hides the card. A refresh for a hidden sender supersedes older reads. Direct block and unblock decisions made during a pending read take precedence over the earlier snapshot.

## School and startup

Switching to School before Ask Me finished loading could leave the classmate row missing until the next redraw. A delayed-module case failed first, then passed on desktop and mobile Chromium. The Friends and Classmates onboarding sheet now loads only after an explicit signup or sign-in. Its controls use the existing parked panel lookup. Its text is unchanged.

The combined local candidate measured 154,728 bytes of first-load JavaScript compressed with Brotli against a 155,000-byte limit. The branch alone measured 154,055 bytes. Passed 64 mobile Chromium block, repeat match and School checks, 14 Hangout checks, 2 WebKit viewer checks and 6 post-auth checks. Some checks used the integrated candidate with #185 and #186 and all used synthetic accounts.

## Checks and rollback

Compared the iOS HangoutAlbumViewer and RepeatPickConnect flows and existing API contracts. Reviewed stale cursor results, lost membership, rate of page requests, media release, blocked partners, failed reads, delayed responses and account switches. Verified the light and dark album controls at 320 pixels after fixing a style collision with Who’s Down. Existing gates remain authoritative. Revert the web change or restore the preceding static pin to roll back. No changes to switches, prices, external destinations, backend or stored formats.

## Copy for review

- “Album position” with “current / loaded”
- Reused “Previous”, “Next”, “Loading…” and “Load more”
