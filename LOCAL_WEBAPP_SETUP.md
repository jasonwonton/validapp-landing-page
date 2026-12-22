# Valid web app: local setup

This repository is the browser/PWA half of Valid. For the matching API, keep a
checkout of `six7` beside this repository.

```text
your-workspace/
├── validapp-landing-page/  # the live web branch (see below), never main
└── six7/                   # the commit production runs
```

**`main` is not the live web app.** On 2026-12-16 `main` was web-v89, more than
300 commits behind what users get. The live app is built by the DigitalOcean
static-site component (`validapp-landing-page`, `source_dir: /dist`) from the
branch the live production app spec names; on 2026-12-16 that was
`deploy/web-paid-users-20261213a` (web-v125). Read the live spec
(`doctl apps spec get`), not only `.do/app.production.yaml` in `six7`: the
committed copy can lag (it still named `codex/parental-controls-faq-20261023`). Work for
the next web release lands on the integration branch
`web/parity-20261216`. Check before you branch: the old
`validapp-webapp` / `validapp-webapp-backend-changes` pair is long retired.

The web app uses passkeys for authentication. Signup verifies the phone number
with an SMS code behind a Turnstile check; demo mode never sends one. Nothing in
this guide requires production credentials.

## Get the matching branches

```bash
cd /path/to/validapp-landing-page
git fetch origin
git switch web/parity-20261216   # or the branch the production spec builds

cd ../six7
git fetch origin
git switch --detach <the commit production runs>
```

## Fastest option: safe UI demo

The frontend is static, so there is no build step:

```bash
cd /path/to/validapp-landing-page
python3 -m http.server 4173 --bind 127.0.0.1
```

Open <http://127.0.0.1:4173/app/?demo=1>. Demo mode uses local fixture data,
never calls the API, cannot send an SMS, and is safe to use without a backend.

Useful variants:

- <http://127.0.0.1:4173/app/?demo=1&locked=1> starts with Feed locked.
- <http://127.0.0.1:4173/app/?demo=1&godmode=1> enables the God Mode UI.

Stop the server with `Ctrl+C`.

## Automated browser checks

```bash
cd /path/to/validapp-landing-page
npm ci
npm run test:e2e
```

The config uses Playwright's own Chromium when it is installed
(`npx playwright install chromium`) and the installed Google Chrome otherwise;
Firefox and WebKit run only where Playwright's builds are installed. When
another checkout may already serve port 4173, give this one its own:
`PLAYWRIGHT_PORT=4291 npm run test:e2e`.

To exercise real WebAuthn cryptography against an isolated in-memory instance
of the backend code (no PostgreSQL, Redis, or production traffic), keep the two
repositories as siblings and run:

```bash
npm run test:passkey-integration
```

## Full local app with a dev database

1. Follow `LOCAL_WEBAPP_SETUP.md` in the sibling `six7` checkout to configure
   PostgreSQL, Redis, and the API safely.
2. Start that backend with `make dev` and verify
   <http://127.0.0.1:8000/health>.
3. Install Caddy and temporarily add only these entries to `/etc/hosts`:

   ```text
   127.0.0.1 validapp.lol
   127.0.0.1 six7.lol
   ```

   Do not map `api.six7.lol`.
4. Start the included HTTPS proxy, substituting your absolute paths:

   ```bash
   cd /path/to/validapp-landing-page
   sudo env \
     VALID_WEB_ROOT=/absolute/path/to/validapp-landing-page \
     SIX7_ROOT=/absolute/path/to/six7 \
     caddy run --config Caddyfile.local.example
   ```

5. Trust Caddy's local CA if prompted, use a fresh Chrome profile, and open
   <https://validapp.lol/app/?local-api=1>.

The real Valid credential uses relying-party ID `six7.lol`; that is why a plain
`localhost` page cannot test the complete passkey ceremony. The `local-api=1`
switch is deliberately constrained to the same-origin `/api/v1` proxy and
cannot redirect the app to an arbitrary server.

When finished, stop Caddy and remove only the two host entries you added.

## What talks to what

```text
Chrome at https://validapp.lol/app/?local-api=1
  -> static files from this checkout
  -> /api/v1/* through Caddy
  -> http://127.0.0.1:8000 in the six7 checkout
  -> your development PostgreSQL and Redis only
```

Do not use a production `DATABASE_URL`, Redis URL, APNs key, or messaging
credential locally. `make dev` provides notification safety defaults, but the
database boundary is still your responsibility.

For the full device checklist, see [WEBAPP_TESTING.md](WEBAPP_TESTING.md). For
release order and iOS compatibility gates, see
[PRODUCTION_DEPLOYMENT.md](PRODUCTION_DEPLOYMENT.md).
