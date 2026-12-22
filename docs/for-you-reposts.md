# Reposting from the web player

The two arrows between Comments and Share show the post’s repost count. Yellow means the viewer has already reposted it. A second tap removes it. Opening an item from your Reposts grid and removing it keeps the player open. Returning to the grid reloads membership and private locks from the server.

## Visibility and rollback

The existing For You and `for_you_saves_enabled` switches gate the action. Missing or disabled saves hide it and preserve existing choices. With `for_you_reposts_public` on and a selected, active For You profile, a PUT requests a public repost. The server decides eligibility and can notify the original creator. Removal does not recall a notification. Watch-only viewers and people without a selected profile save privately. Retries keep the original visibility. The server resolves the selected profile at write time.

This is the same action across clients, with no change to recommendation dose or assignment. Older clients and private saves keep their existing API.

## Operations

One existing save PUT or DELETE per tap, serialized per post and viewer. A confirmed change invalidates the viewer’s Reposts grid. An open grid reloads once the viewer returns from its player. No background polling, new persisted keys, migrations or jobs. Daily request volume depends on taps and grid visits. No separate watch event.

## Copy

“Repost”, “Remove repost”, “1 repost”, “2 reposts”, “Couldn’t repost”, “Couldn’t remove repost”, “Retry”. Counts use the existing short visual format and full spoken number.
