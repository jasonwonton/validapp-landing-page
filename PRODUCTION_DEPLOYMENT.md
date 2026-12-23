# Releasing the Valid web app

How to build, check and undo a release. Server settings, hosting details and
older setup notes are kept outside this public repository.

## Before you start

- A release goes out only with the owner's yes for that release.
- Start from the commit that is live now. A commit that is live but not yet in
  your branch would be undone by your release.
- Deploy a server change the web app needs before the web app.

## Build

```bash
npm ci --include=dev
npm run build
node scripts/check-release-files.mjs
```

Raise the version in `app/index.html` (`valid-app-version`) and in
`app/service-worker.js` (`CACHE_NAME`) first. The build adds one new folder to
`dist/app/_static/`. **Never delete or change an older folder there**: pages
that are already open still load their files from it.

## Check

```bash
node --test scripts/tests/*.test.mjs
npm run test:static-origin
PLAYWRIGHT_DIST=dist npx playwright test
PLAYWRIGHT_BUNDLE_FROM=<previous release's dist> npx playwright test tests/bundle-update.spec.js
PLAYWRIGHT_ROLLBACK_TO=<previous release's commit> npx playwright test tests/bundle-rollback.spec.js
```

`PLAYWRIGHT_DIST=dist` tests the packaged app, which is what people get. The
last two check that an open or installed app moves to the new release, and back.
[WEBAPP_TESTING.md](WEBAPP_TESTING.md) has the phone checklist.

After it is live, run `npm run test:production`. It checks the app's files and
security headers, passkeys shared with the iPhone app, and which sites may call
the API. The real response headers must match `_headers`: a change to that file
also needs the matching change at the host.

## Undo

Put the previous release's files back **over** the current `dist/`, so the newer
`_static` folder stays, then deploy that commit:

```bash
git checkout <previous release's commit> -- dist
```

Never redeploy an old build as it was: open pages would lose their files. A web
undo never needs a database change, and never touches notifications or texts.

## God Mode

The web app can't give itself God Mode. The server turns it on only after Apple
or Stripe confirms the payment.
