# Working in this repository

Valid is a social app for schools. This repository holds its public pages
(`index.html` and the other root pages) and its web app at `/app/`, which people
install from the browser. The API is in another repository. The iPhone app is the
model for how each screen should look and behave.

This repository is public. Keep names, account details, private addresses and
security notes out of code, documents and commit messages.

## How it is built

- `app/` holds plain JavaScript modules. There is no framework and no build step
  while you work. `app/app.js` is the shell: startup, sign-in, the four tabs, Play
  and Profile. Everything else is a folder, most of them loaded on first use.
- `app/api.js` talks to the server. `app/demo-api.js` and the `demo.js` files answer
  in its place at `?demo=1`, which works only on localhost.
- `scripts/build-static.mjs` and `scripts/bundle-app.mjs` package `app/` into `dist/`,
  which is what people get. Each release has its own folder in `dist/app/_static/`.

- `race-game/index.html` is one finished file, made in the games repository folder. Never edit
  it here. A new one goes to `race-game/` and `dist/race-game/`.

To look at the app, run `python3 -m http.server 4173` and open
`http://127.0.0.1:4173/app/?demo=1`.

## Where things are

Paths are in `app/`. Browser tests are `tests/<name>.spec.js`; tests without a
browser are `scripts/tests/<name>.test.mjs`.

| Screen | Main files | Tests |
| --- | --- | --- |
| Start, sign-in, tabs | `app.js`, `routes/`, `passkeys.js`, `session-recovery.js` | `core-flows`, `startup-session`, `app-shell` |
| Sign-up | `signup/`, `app.js` | `signup-*`, `onboarding-parity`, `turnstile` |
| Feed, TBHs | `routes/feed.js`, `comments/`, `search/`, `tbh/`, `tbh-*.js` | `feed-*`, `navfeed-ios-flows`, `comments`, `inbox-search` |
| For You | `for-you/` (`controller.js`, `view.js`, `player.js`, `post-*.js`) | `for-you*`, `fy-*` |
| For You messages | `for-you-chat/` | `for-you-chat*`, `fy-chat-*`, `fy-room-*` |
| Play, school questions | `app.js` (`renderPlay`), `play-choices.js`, `play-extras/`, `play-friends/`, `questions/` | `play-*`, `core-flows` |
| Weekly game, Challenges, quiz | `weekly-game/` (new camera game: `npm run games:sync`), `school-quiz.js`, `quiz/` | `weekly-game*`, `challenges`, `love-flap`, `school-quiz*` |
| Chats | `routes/chats.js`, `chat/` (`index.js`, `store.js`, `outbox.js`) | `chat-*`, `chats-*` |
| Calls | `calls/` | `calls`, `call-*` |
| Camera, filters, stickers | `live-camera.js`, `camera/`, `lenses/` | `camera-*`, `live-camera`, `lenses`, `sticker-maker` |
| Mementos, Stories | `memento/`, `stories/` | `memento-*`, `school-mementos`, `stories*` |
| Hangouts | `plans/` | `plan*`, `whos-down-strip` |
| Friends, Add me links | `friends/`, `add-link/` | `friends*`, `add-link*` |
| Ask Me, Activity, Pokes | `asks/`, `activity/`, `pokes/` | `asks*`, `activity*`, `pokes` |
| Profile | `app.js` (`renderProfilePanel`), `profile/` | `profile-*` |
| Settings | `settings/`, `preferences.js` | `settings-*`, `preferences`, `school-email`, `graduation` |
| God Mode | `app.js` (`openGodModePitch`), `settings/god-mode-benefits.js` | `god-mode-*`, `subscription-management` |
| Block, report, privacy | `safety/` | `safety-*` |
| Parents | `parents/`, `signup/parent-approval/` | `parents`, `parent-*`, `signup-under13` |
| Offline, updates, push | `service-worker.js` | `service-worker-update`, `bundle-update`, `push-links` |

## Run one test

```bash
npm ci && npx playwright install chromium                                # once
npx playwright test --project=android tests/core-flows.spec.js -g "name"
node --test scripts/tests/service-worker-shell.test.mjs
npm run test:node && npm run test:performance                            # about a minute
```

Run the specs for what you changed. The whole browser suite is over 3,500 tests
for each browser, and CI splits it across machines. Set `PLAYWRIGHT_PORT` if port
4173 is taken. `.tap()` works only in the `android` project; elsewhere use
`.click()`. A browser that can't play MP4 fails some For You video tests; CI's can.

## Rules that break the build

- **First load has a size limit**, and there is little room left.
  `scripts/check-performance-budgets.mjs` holds the numbers. Load a new screen with
  `import()`; don't add to `app.js` or `styles.css` what only one screen needs.
- **Every module loaded with `import()` is listed**: in `APP_SHELL` in
  `app/service-worker.js` if it must work offline, or in `NETWORK_ONLY_DYNAMIC_IMPORTS`
  in `scripts/tests/service-worker-shell.test.mjs`, with the reason.
- **Images** need `decoding="async"`, and a width and height in `index.html`. App
  artwork is WebP, in `assets/app/`.
- **Text that goes into markup is escaped**, always. Use the `escapeHTML` of the
  module you are in (`esc` in `for-you/`, `escapeChatHTML` in `chat/`), or `textContent`.
  No check catches a miss.
- **No inline styles or scripts.** The page's security policy blocks them. Set
  changing values from code (`runtime-style.js`).
- **Never delete or change a folder in `dist/app/_static/`.** Pages that are already
  open still load from it. CI fails if one is missing.
- **Don't commit `dist/` with a feature.** A release is its own commit. It raises the
  version in `app/index.html` and `app/service-worker.js` together. To try a build,
  set `VALID_BUILD_OUTPUT` to a scratch folder.

## Which documents to trust

- Current: `WEBAPP_TESTING.md` (tests and CI), `STATIC_CACHING.md` (releases and
  caching), and the page in `docs/` for the feature you are changing.
- Dated, so check the code first: `IOS_WEB_PARITY.md`, `UI_EXPERIENCE_AUDIT.md`,
  `WEB_BILLING_PLAN.md`, the `PWA_*.md` notes, and any file with a date in its name.
- History only: `docs/archive/`.

When a document and the code disagree, the code is right. Fix the document.
