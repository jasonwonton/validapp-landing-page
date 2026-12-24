# Browser weekly-game assets

All detector assets are self-hosted and fetched only after Enable camera, or
after choosing a challenge. A game downloads only the readers it uses: a game
played with sound alone downloads none. They are not service-worker precache
entries and never receive camera frames over the network. Inference runs in a
bounded, single-in-flight browser worker.

- MediaPipe Tasks Vision **0.10.32**, official npm package `@mediapipe/tasks-vision`.
  npm integrity: `sha512-3tiAZnmKloYnRXYoO3dKltTUGnqeCwzC4lV03uY0vCsE+aveJTyEVQyZHOlQGQNsjK+gRHzkf9q08C99Qm2K0Q==`.
  Source: https://github.com/google-ai-edge/mediapipe (Apache-2.0).
- Pose Landmarker Lite float16 model, version **1**:
  https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task
  SHA-256 `59929e1d1ee95287735ddd833b19cf4ac46d29bc7afddbbf6753c459690d574a`.
  Model documentation: https://developers.google.com/edge/mediapipe/solutions/vision/pose_landmarker
- Face Landmarker float16 model, version **1** (camera lenses, `assets/lenses/`):
  https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task
  SHA-256 `64184e229b263107bc2b804c6625db1341ff2bb731874b0bcc2fe6544e0bc9ff` (3,758,596 bytes).
  Model documentation: https://developers.google.com/edge/mediapipe/solutions/vision/face_landmarker
  The lens worker shares this directory's 0.10.32 runtime and wasm.
- `face_detector.tflite` is that package's own face detector (`unzip -p
  face_landmarker.task face_detector.tflite`), 229,746 bytes, for the sticker
  maker (`scripts/stickers/subject-worker.js`): it counts the people in a photo.
- Hand Landmarker float16 model, version **1**:
  https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task
  SHA-256 `fbc2a30080c3c557093b5ddfc334698132eb341044ccee322ccf8bcf3607cde1` (7,819,105 bytes).
  Model documentation: https://developers.google.com/edge/mediapipe/solutions/vision/hand_landmarker
- The tracker bundles are built by `node scripts/weekly-game/build-tracker.mjs`.
  Their filenames contain a content hash. Retain previous tracker bundles for open
  clients. The generated `app/weekly-game/tracker-asset.js` pins the exact files.
  Both run `scripts/weekly-game/tracker-watch.js`: `tracker-<hash>.js` in a worker,
  and `tracker-page-<hash>.html` on a hidden page of ours for browsers whose workers
  have no WebGL (Safari before 17), where the reader can't upload a picture.
- `packages/` mirrors the exact public selected immutable game package. The CDN
  currently omits browser CORS headers; no application/backend/storage policy
  is loosened to work around that. SHA-256 and byte count are verified at runtime.
  hand-package-v1 script is never evaluated. Only the reviewed script fingerprint
  is accepted, with its equivalent bundled hand-motion implementation tested
  against the shared native/server fixture vectors (v2: see below).

## Camera games

**To bring a newly published game to the web: `npm run games:sync`, then a web
release. No code.** The script reads our own two public lists
(`validappcdn.com/games/challenges/catalog.json` and `/games/lab/catalog.json`),
copies each package here byte for byte, records its hashes in
`scripts/weekly-game/published.json`, builds its sandbox page, and writes the
Challenges list (`app/weekly-game/challenges-list.js`). `npm run games:check`
changes nothing and fails when a published game or list change is missing.

A game's script is reviewed before it is published; being on those lists is the
approval, for the web as for the app. The sync refuses any other address and any
file that differs from the size and SHA-256 in its list. Never add a package by hand.

- **v1** (67 Challenge): the script is never evaluated. Only the reviewed script
  fingerprint is accepted, with its bundled hand-motion implementation tested
  against the shared native/server fixture vectors.
- **v2 and v4** carry their own mechanics and sprite art. `build-camera-host.mjs`
  verifies the package and script hashes, then writes an immutable page in
  `camera/<hash>/index.html` whose CSP admits only that script and a small JSON
  bridge (no network, media, workers or frames). The player loads it in an
  opaque-origin `sandbox="allow-scripts"` frame and exchanges JSON only: the
  package receives numbers, never camera frames, audio or credentials, and every
  response is bounded as on iOS (score never decreases, at most +10 per response,
  ≤96 valid sprites, ≤64 sprite images). Keep old directories for open clients.
- **v3** (player-paced, Hype It Forward) isn't carried yet.

What a game may ask for (`watching()` in `app/weekly-game/tracker.js`):

| Asks for | Read with | Notes |
| --- | --- | --- |
| Wrists (`responsive`, `balanced`) | Pose Landmarker | As before |
| Hand centres (`hands`) | Hand Landmarker | 35% wrist + 65% middle knuckle, as `CameraWristPoseDetector` |
| `game.face` | Face Landmarker | `senses.js`, the numbers of `CameraGameFaceSignal` |
| `game.sound` | The microphone | Loudness and note only, about 30 times a second. Echo and noise clean-up are off |
| `game.listen` (named sounds) | Nothing yet | A game that also watches the face still plays; one that only listens is left out (Zoo Tryouts) |

Until it finds a second hand, the two-hand reader searches the whole picture on
every look, which costs twice as much (93 ms against 44 ms of processor time on a
2.8 GHz phone-class core, 12-24). Games with `game.hands: 1` therefore use a
one-hand reader and look for a second hand every 0.7 seconds.

On a slow phone the hand reader loses moving hands: it looks near where each one
last was. If the middle one of the first five looks that found both hands took over
100 ms, a two-hand game also loads the body reader, which takes over once it has
found both hands itself (`scripts/weekly-game/slow-phone.js`). On a test machine
slowed to a cheap phone's pace, Berry Catch went from 0 to 7 points. One-hand games
keep the hand reader: the body reader can't follow a single raised hand.

Air Circle is hidden (`BROKEN_PACKAGES` in `compat.js`): its published file names
drawings with capital letters, which the iPhone and the web both refuse.

A camera game this player can't run still appears in the Feed, opening a friendly
"play it in the Valid app" state with the school leaderboard. Web rounds are
practice. Challenges have no ranking anywhere; a player's best stays on their device.

### On slower phones

- `app/weekly-game/reader-chip.js`: the reader starts on the processor. If that can't keep
  up with the camera, the graphics chip looks at the same few pictures beside it before the
  round, and takes over if it is clearly quicker and finds the same points. The answer is
  kept in `localStorage`. If the chip lets go mid-round, the processor steps back in.
- `app/weekly-game/effort.js`: a slow phone draws 30 pictures a second and records a
  smaller, lighter video (540 or 360 wide). A smaller picture for the reader itself was
  measured too, and saved nothing.
- `app/weekly-game/hand-lead.js`: a blade or basket on the player's hand is drawn a little
  ahead, from the last two looks. Only the drawing: games are told, and score, measured
  places alone. Below about eight looks a second it does more harm than good, so it stops.
- `app/weekly-game/ahead.js`: fetches the reader once a game is likely, never with data
  saver on or on a slow line.
- `?readout=1` shows one line after a round: looks a second, which chip, and both chips'
  times. Private test addresses show it always.

## Love Flap / Rose Flight

The regular web game uses the exact published package
`529da2385e5c772909c9b808b1f3c4038ce56a08668f343b88abdb88733ee6f8`.
`build-web-host.mjs` verifies its bytes and generates an immutable HTML host in
`web/`, with hashed scripts and an opaque-origin iframe sandbox. The native
package's Phaser engine, physics, rose, Jua font and score poster are unchanged.
No game script executes in the authenticated parent. Only the selected release's
seed/rules and optional small profile image enter the sandbox; the parent owns
API calls and native sharing. Keep old host directories for already-open clients.

For future regular packages, explicitly verify/register the new package and
its host mapping. The initial mapping supports the latest endless-flight release
with the Love Flap poster, not historical 20-pipe builds. No upload or Admin
selection is performed by the frontend build.
