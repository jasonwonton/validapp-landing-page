# The race game, and our other tap games, in the web app

Late Bell is made in the games repository folder, not here. The web app plays its finished file in the same
screens as the iPhone app: `EasterEggWebGameView.swift`, `GameEndingBar.swift` and `LiveGameBridge.swift`.

## Where things are

| File | What it does |
| --- | --- |
| `app/race/index.js` | The screen: header, loading, errors, the game's frame, the score, sharing and the buttons under it |
| `app/race/bridge.js` | What the game may ask for: our server's answers, photos, one line to a room, a link to send |
| `app/race/line.js` | The one open connection to a live room, and when it counts as dead |
| `app/race/load.js` | Gets a game's file and checks its size, SHA-256 and format |
| `app/race/link.js` | A race link tapped in a chat, or `/app/?race=<id>` |
| `app/race/invite.js` | The chat picker (the For You share sheet, `race` option) |
| `scripts/weekly-game/build-race-host.mjs` | Makes the locked page and `app/race/files.js` |
| `scripts/weekly-game/copy-race.mjs` | Copies a new game file in; the last two stay |

## Rules

- The game runs in a frame with `sandbox="allow-scripts"`: an opaque origin with no network, storage or cookies. The
  page in it runs nothing when it is opened any other way.
- The sign-in, a room's address and its pass stay in the app. The game gets answers, never the way to them.
- A name or photo shows only where our server sent one. Without one there is a drawn runner and no words about it.
- The picture that leaves Valid is drawn by the game and shows nobody but the player. A game that draws none gets the plain one
  (`app/race/poster.js`). The Valid badge with the player's own @name goes on either, as on the iPhone. The game may
  name a link to that very race (`{ picture, race }`), once any browser can open one: it goes along with no words of ours.
- The chat with whoever a slip is for comes first in the picker, ticked. The game isn't told that there is one. The picker has
  other apps too only when our server says that any browser can open the link (`web`).
- The game names its buttons under a finished round, from a short list this app knows (`readEnding`).
- A game with a live side says so in its run (`live`). Its addresses on our server come from its id: `/<game id>/live` and
  `/<game id>/heads`. A race's link is `/race/<id>?game=<game id>`; one that names no game is Late Bell's, and one with a name
  that can't be a game of ours opens no race.
- The game's own words are drawn as they come (`readEnding`), after a check of their length.
- Our server may send `score_text` beside a score, like a race's time (0:28.4). It stands where the number would, on the
  board, under "Your best" and after a round, if it fits one short line (`scoreText` in `weekly-game/leaderboard.js`).

## A new version of the game

Our file server lets a page read games (`Access-Control-Allow-Origin` on `validappcdn.com/games/*`, since 25 December 2026),
so a new version needs nothing here. The website still keeps two copies, for when that header is taken off again:

```bash
node scripts/weekly-game/copy-race.mjs <late-bell-….six7game.json>
```

`reach()` in `load.js` finds out by itself which of the two it is. Without the header, a version without a copy says that the
game is in the iPhone app. The frame's page holds no game.

The same goes for a new tap game of ours (`web-v1`, with a score): it opens in this screen by itself. What plays is
always the release our server selected, and only a file our own publishing script wrote:
`https://validappcdn.com/games/<game id>-<SHA-256>.six7game.json`. A challenge from another maker has another folder
and a `studio-` id, and never comes this way. Camera games still need `npm run games:sync` and a website release.

## Before a game is picked

A tap game is on the web as soon as our server selects it. So play its exact file first:

```bash
npm run games:try -- <game id>-<SHA-256>.six7game.json
```

It opens the file in the locked frame in Chrome, plays one round to its end with real taps, checks the score against what our
server takes, shares the picture and starts another round. It passes or fails in about a minute; a slow board game can take
three. A `<game id>.release.json` beside the file gives its title, validator and highest score. A game that passes loads and
ends; whether it is fun, fair and fits the screen still needs somebody's eyes (`test-results/tried/`).

If a map's version changed, make the tests' runs again: `node --experimental-strip-types tests/fixtures/race/make.mjs <games folder>`.

## Tests

`tests/race-game.spec.js` plays the real file against a stand-in server with made-up people, live rooms included.
