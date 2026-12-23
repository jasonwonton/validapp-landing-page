import { expect, test } from "@playwright/test";
import { execFile } from "node:child_process";
import { cp, mkdir, mkdtemp, readFile, readdir, rename, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

import { createStaticOrigin } from "../scripts/serve-production.mjs";

// Rolling back a bad web release = redeploying the previous static build. Here
// the bundle (this checkout, built the way a release is: over the committed
// dist/, old releases kept) is installed with two pages open; then the
// previous build (the dist/ committed at PLAYWRIGHT_ROLLBACK_TO, default HEAD:
// the unbundled web-v125 when this was written) is deployed over it, keeping
// the bundle's own _static/<release>/ directory, as STATIC_CACHING.md requires
// for every release directory. The previous worker must take over cleanly.
// Everything this test writes or removes is under directories it creates.

const repositoryRoot = fileURLToPath(new URL("../", import.meta.url));
const run = promisify(execFile);
const ROLLBACK_TO = process.env.PLAYWRIGHT_ROLLBACK_TO || "HEAD";

async function listen(server) {
    await new Promise((resolve, reject) => {
        server.once("error", reject);
        server.listen(0, "127.0.0.1", resolve);
    });
    return `http://127.0.0.1:${server.address().port}`;
}

const cacheNames = (page) => page.evaluate(() => caches.keys().then((names) => names.filter((name) => name.startsWith("valid-web-")).sort())).catch(() => null);
const cachedURLs = (page, name) => page.evaluate(async (name) => (await (await caches.open(name)).keys()).map((request) => new URL(request.url).pathname).sort(), name);
// Null while a reload is tearing the page down.
const entryScript = (page) => page.evaluate(() => document.querySelector('script[type="module"][src]')?.getAttribute("src")).catch(() => null);
const workerCache = async (root) => (await readFile(path.join(root, "app/service-worker.js"), "utf8")).match(/const CACHE_NAME = `\$\{CACHE_PREFIX\}([^`]+)`/)[1];

async function waitForController(page) {
    await expect.poll(() => page.evaluate(async () => {
        const registration = await navigator.serviceWorker.getRegistration();
        return Boolean(registration?.active && navigator.serviceWorker.controller);
    }), { timeout: 20_000 }).toBe(true);
}

async function waitingWorker(page) {
    await page.evaluate(async () => (await navigator.serviceWorker.getRegistration()).update());
    await expect.poll(() => page.evaluate(async () => (await navigator.serviceWorker.getRegistration())?.waiting?.state || null)).toBe("installed");
}

// Every failed same-origin response a page sees, except the API stand-ins.
function recordFailures(page, failures) {
    page.on("response", (response) => {
        const url = new URL(response.url());
        if (response.status() >= 400 && !url.pathname.startsWith("/api/")) failures.push(`${response.status()} ${url.pathname}`);
    });
    page.on("requestfailed", (request) => {
        const url = new URL(request.url());
        // A reload that a newer one replaced is aborted by design (app.js: the fallback reload, then controllerchange's).
        if (request.isNavigationRequest() && request.failure()?.errorText === "net::ERR_ABORTED") return;
        if (!url.pathname.startsWith("/api/")) failures.push(`failed ${url.pathname} ${request.failure()?.errorText}`);
    });
}

async function fixture() {
    const scratch = await mkdtemp(path.join(tmpdir(), "valid-bundle-rollback-"));
    const site = path.join(scratch, "site");
    const previous = path.join(scratch, "previous");
    await mkdir(previous);
    await run("sh", ["-c", `git archive --format=tar "${ROLLBACK_TO}" dist | tar -x -C "${previous}"`], { cwd: repositoryRoot });
    const previousDist = path.join(previous, "dist");
    const previousManifest = JSON.parse(await readFile(path.join(previousDist, "app/build-manifest.json"), "utf8"));

    // Release: the bundle deployed over the committed build, as `npm run build` does.
    await cp(previousDist, site, { recursive: true });
    const env = { ...process.env, VALID_BUILD_OUTPUT: site, VALID_BUILD_SKIP_GENERATORS: "1" };
    delete env.VALID_BUILD_EXPOSE_TEST_MODULES;
    await run(process.execPath, [path.join(repositoryRoot, "scripts/build-static.mjs")], { cwd: repositoryRoot, env, maxBuffer: 16 * 1024 * 1024 });
    const bundle = JSON.parse(await readFile(path.join(site, "app/build-manifest.json"), "utf8"));
    const bundleCache = `valid-web-${await workerCache(site)}`;

    // Rollback: the site becomes the previous build, plus the bundle's release
    // directory and images. Staged first and swapped in by renames, as a deploy is atomic:
    // an open page must never see a half-copied site.
    const rollBack = async () => {
        const staged = path.join(scratch, "staged");
        // The previous files go over the release's (STATIC_CACHING.md), so images only the release has stay too.
        await cp(path.join(site, "assets"), path.join(staged, "assets"), { recursive: true });
        await cp(previousDist, staged, { recursive: true });
        await cp(path.join(site, "app/_static", bundle.release), path.join(staged, "app/_static", bundle.release), { recursive: true });
        const retired = path.join(scratch, "retired");
        await mkdir(retired);
        for (const entry of await readdir(site)) await rename(path.join(site, entry), path.join(retired, entry));
        for (const entry of await readdir(staged)) await rename(path.join(staged, entry), path.join(site, entry));
    };
    const previousCache = `valid-web-${await workerCache(previousDist)}`;
    const previousPrecache = (await readFile(path.join(previousDist, "app/service-worker.js"), "utf8"))
        .match(/const APP_SHELL = \[([\s\S]*?)\];/)[1];
    return { scratch, site, bundle, bundleCache, previousManifest, previousCache, previousPrecache, rollBack };
}

async function signedIn(context, origin) {
    // The previous build's page loads Turnstile: answered here, so no test reaches Cloudflare.
    await context.route("https://challenges.cloudflare.com/**", (route) => route.fulfill({ contentType: "text/javascript", body: "" }));
    await context.route(`${origin}/api/v1/auth/session`, (route) => route.fulfill({
        contentType: "application/json",
        body: JSON.stringify({ access_token: null, user: { id: "rollback-user", first_name: "Taylor", username: "rollback_taylor" } }),
    }));
}

test.describe("rolling back from the bundle to the previous build", () => {
    test.skip(({ browserName }) => browserName !== "chromium", "Service-worker lifecycle automation is intentionally Chromium-only");
    test.setTimeout(150_000);

    test("Update reloads onto the previous build; a page still on the bundle works until it reloads", async ({ context }) => {
        const f = await fixture();
        test.skip(f.bundle.release === f.previousManifest.release, `The dist/ at ${ROLLBACK_TO} is this bundle: set PLAYWRIGHT_ROLLBACK_TO to the commit before the release`);
        const server = await createStaticOrigin({ root: f.site });
        const origin = await listen(server);
        const previousURLs = [...f.previousPrecache.matchAll(/"([^"]+)"/g)].map(([, entry]) => new URL(entry, `${origin}/app/`).pathname).sort();
        try {
            await signedIn(context, origin);
            const first = await context.newPage();
            const second = await context.newPage();
            await first.goto(`${origin}/app/`);
            await waitForController(first);
            await second.goto(`${origin}/app/`);
            await expect.poll(() => second.evaluate(() => Boolean(navigator.serviceWorker.controller))).toBe(true);
            // Someone is using both pages: an update asks (the Update card) instead
            // of applying itself the way it does in the first seconds of a launch.
            for (const page of [first, second]) await page.keyboard.press("Shift");
            expect(await entryScript(first)).toBe(f.bundle.entry);
            await expect.poll(() => cacheNames(first)).toEqual([f.bundleCache]);

            await f.rollBack();
            await waitingWorker(first);
            await expect(first.locator("#applyAppUpdate")).toBeVisible();
            await expect.poll(() => cacheNames(first)).toEqual([f.bundleCache, f.previousCache].sort());
            expect(await cachedURLs(first, f.previousCache)).toEqual(previousURLs);

            const failures = [];
            recordFailures(first, failures);
            await first.locator("#applyAppUpdate").click();
            await expect.poll(() => entryScript(first)).toBe(f.previousManifest.assets["/app/app.js"]);
            await waitForController(first);
            await expect(first.locator("#appView")).toBeVisible();
            await expect(first.locator("#applyAppUpdate")).toBeHidden();
            await expect.poll(() => cacheNames(first)).toEqual([f.previousCache]);
            expect(await cachedURLs(first, f.previousCache)).toEqual(previousURLs);
            expect(await first.evaluate(() => getComputedStyle(document.body).fontFamily)).toContain("Jua");
            expect(failures).toEqual([]);

            // Still on the bundle: its lazy chunks (not loaded yet, no longer cached)
            // load from the kept release directory and work.
            expect(await entryScript(second)).toBe(f.bundle.entry);
            const secondFailures = [];
            recordFailures(second, secondFailures);
            for (const source of ["comments/index.js", "stories/viewer.js", "safety/index.js", "share-cards.js"]) {
                const url = f.bundle.exports[`/app/${source}`];
                expect(url, source).toContain(f.bundle.prefix);
                expect(await second.evaluate(async (url) => Object.keys(await import(url)).length, url), source).toBeGreaterThan(0);
            }
            const featureSheet = f.bundle.assets["/app/friends/styles.css"];
            expect(await second.evaluate(async (url) => (await fetch(url)).status, featureSheet)).toBe(200);
            // The API stand-ins answer the Feed with a 404: the Feed's "Error" alert (FeedViewModel) goes first.
            await second.locator(".ui-sheet-alert").getByRole("button", { name: "OK" }).click({ timeout: 5_000 }).catch(() => null);
            await second.locator('.nav-item[data-panel="profile"]').click();
            await expect(second.locator("#profilePanel")).toBeVisible();
            expect(secondFailures).toEqual([]);
            await second.reload();
            await expect.poll(() => entryScript(second)).toBe(f.previousManifest.assets["/app/app.js"]);
            await expect(second.locator("#appView")).toBeVisible();

            // Offline, the previous build starts from its cache.
            await context.setOffline(true);
            await first.reload();
            await expect(first).toHaveTitle("Valid");
            await expect.poll(() => entryScript(first)).toBe(f.previousManifest.assets["/app/app.js"]);
            await expect(first.locator("#appView")).toBeVisible();
            await expect.poll(() => cacheNames(first)).toEqual([f.previousCache]);
        } finally {
            await context.setOffline(false).catch(() => null);
            if (server.listening) await new Promise((resolve) => server.close(resolve));
            await rm(f.scratch, { recursive: true, force: true });
        }
    });

    test("a cold launch with the previous build waiting applies it at once", async ({ context }) => {
        const f = await fixture();
        test.skip(f.bundle.release === f.previousManifest.release, `The dist/ at ${ROLLBACK_TO} is this bundle: set PLAYWRIGHT_ROLLBACK_TO to the commit before the release`);
        const server = await createStaticOrigin({ root: f.site });
        const origin = await listen(server);
        try {
            await signedIn(context, origin);
            const installed = await context.newPage();
            await installed.goto(`${origin}/app/`);
            await waitForController(installed);
            await expect(installed.locator("#appView")).toBeVisible();
            await installed.keyboard.press("Shift");
            await f.rollBack();
            await waitingWorker(installed);

            // Closing the final controlled page activates the waiting worker
            // without a launch. Keep it waiting until the new window applies it.
            const page = await context.newPage();
            const failures = [];
            recordFailures(page, failures);
            expect(await installed.evaluate(async () => (await navigator.serviceWorker.getRegistration())?.waiting?.state)).toBe("installed");
            // The page reloads itself while it loads: wait only for the response.
            await page.goto(`${origin}/app/`, { waitUntil: "commit" });
            await expect.poll(() => entryScript(page), { timeout: 30_000 }).toBe(f.previousManifest.assets["/app/app.js"]);
            await installed.close();
            await waitForController(page);
            await expect(page.locator("#appView")).toBeVisible();
            await expect.poll(() => cacheNames(page)).toEqual([f.previousCache]);
            expect(failures).toEqual([]);
        } finally {
            if (server.listening) await new Promise((resolve) => server.close(resolve));
            await rm(f.scratch, { recursive: true, force: true });
        }
    });
});
