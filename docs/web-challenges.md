# Challenges on the website

The camera games in Explore, and "Play: …" on a video made in one.

**Which ones.** `GET /easter-egg/web-challenges` answers the games to show, in order, each with the exact file to run.
`app/weekly-game/live-list.js` asks when somebody opens the list or meets a video made in a challenge, at most every
five minutes, and never holds a screen up for more than a second and a half. With no answer, or an empty one, the
website shows the games it came with (`challenges-list.js`). `web_camera_games_enabled` off: it asks for nothing and
keeps to 67 Challenge and Scuba.

**How a game's script runs.** Always in a locked frame of its own: no camera, sound, network or storage. It is told
positions and numbers, never a picture or a sound (`package-engine.js`).

| The file | Its frame |
| --- | --- |
| One we carry in `assets/weekly-game/packages/` | A page prepared for that script alone (`camera-hosts.js`) |
| One we don't carry, named by our server | `OPEN_HOST`: handed the script once the file's size and SHA-256 match, and it runs in a worker of that frame |
| Anything else | Never runs |

In the worker a game has no page. The one thing it can ask a page for is a canvas to draw its pictures on, once, in
`sprites()`: a game that needs anything else of a page doesn't load there, and `npm run games:play` shows that.

67 Challenge is the first kind of game (`hand-package-v1`): the website plays it with its own code and never runs its script.

**A new or changed game** needs no website release:

1. It is published to the list of challenges, as for the iPhone.
2. `npm run games:play -- <game id>` opens the published file here, on this computer's camera. Play it to the end.
   (`--check` only loads it, out of sight.)
3. Our server's own command then names the file for the website.

`npm run games:sync` still brings every published game into the next release, as the copies to fall back on.

**Leaderboards** (`challenge-board.js` and `score-outbox.js`, the iPhone's screens and words). Leaderboard stands beside
Start, and your place after a round opens it. Only while `challenge_leaderboards_enabled` is on, with `board` from the list
of games: `POST /easter-egg/releases/challenge-<game id>-v<board>/runs` as Start is tapped, `/results` after the round, then
`/leaderboard`. A round here gets the app's checks on our server: it started the round, the time has passed, and the score
is one this game can give. 67 sends where the hands were, as numbers, because our server counts it again; the others send
their score alone. Without a start, or when the server says no (400), the player sees their best on this device and no
error. With no connection the score waits on the device for up to an hour, for the account that played it; Retry, the next
round and opening the leaderboard send it. `counts: false` in the leaderboard's answer means scores from the website are
switched off: the page then offers no place.

**Tests:** `tests/challenges-from-server.spec.js`, `tests/challenge-boards.spec.js`, `scripts/tests/challenge-scores.test.mjs`, `scripts/tests/weekly-game-v2.test.mjs`.
