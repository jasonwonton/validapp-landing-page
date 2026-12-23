import { expect, test } from "@playwright/test";
import { execFile } from "node:child_process";
import { cp, mkdtemp, readFile, rename, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

import { bundleApp } from "../scripts/bundle-app.mjs";
import { createStaticOrigin } from "../scripts/serve-production.mjs";

// An installed app updating onto a bundled release: the dist/ committed at HEAD
// (the unbundled web-v125 build when this was written, or PLAYWRIGHT_BUNDLE_FROM)
// is the old version; this checkout's bundle, deployed on top of it the way a
// release is (old _static directories stay), is the new one. The update must
// end with only the new release cached, and a page still running the old
// release keeps loading its own lazy files until it reloads.

const repositoryRoot = fileURLToPath(new URL("../", import.meta.url));
const NEW_RELEASE = "f".repeat(20);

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

async function waitForController(page) {
    await expect.poll(() => page.evaluate(async () => {
        const registration = await navigator.serviceWorker.getRegistration();
        return Boolean(registration?.active && navigator.serviceWorker.controller);
    }), { timeout: 20_000 }).toBe(true);
}

test("an installed app moves from the deployed release to the bundle with nothing mixed", async ({ browserName, context }) => {
    test.skip(browserName !== "chromium", "Service-worker lifecycle automation is intentionally Chromium-only");
    test.setTimeout(120_000);

    // Everything this test writes or removes is under these two directories it creates.
    const fixtureRoot = await mkdtemp(path.join(tmpdir(), "valid-bundle-update-"));
    const archiveRoot = await mkdtemp(path.join(tmpdir(), "valid-bundle-from-"));
    // The old version: PLAYWRIGHT_BUNDLE_FROM, else the dist/ committed at HEAD
    // (read from git, so a fresh `npm run build` in the working tree does not
    // turn this into bundle -> bundle). The working-tree dist/ is never touched.
    if (process.env.PLAYWRIGHT_BUNDLE_FROM) {
        await cp(path.resolve(process.env.PLAYWRIGHT_BUNDLE_FROM), fixtureRoot, { recursive: true });
    } else {
        await promisify(execFile)("sh", ["-c", `git archive --format=tar HEAD dist | tar -x -C "${archiveRoot}"`], { cwd: repositoryRoot });
        await cp(path.join(archiveRoot, "dist"), fixtureRoot, { recursive: true });
    }
    const oldManifest = JSON.parse(await readFile(path.join(fixtureRoot, "app/build-manifest.json"), "utf8"));
    const oldPrefix = oldManifest.prefix;
    // A lazy module of the old release: its own chunk if it was bundled, else the module file.
    const oldLazy = (source) => (oldManifest.exports || oldManifest.assets)[`/app/${source}`];
    const oldCache = (await readFile(path.join(fixtureRoot, "app/service-worker.js"), "utf8")).match(/const CACHE_NAME = `\$\{CACHE_PREFIX\}([^`]+)`/)[1];

    const server = await createStaticOrigin({ root: fixtureRoot });
    const origin = await listen(server);
    const first = await context.newPage();
    const second = await context.newPage();
    try {
        await context.route(`${origin}/api/v1/auth/session`, (route) => route.fulfill({
            contentType: "application/json",
            body: JSON.stringify({ access_token: null, user: { id: "update-user", first_name: "Taylor", username: "update_taylor" } }),
        }));
        await first.goto(`${origin}/app/`);
        await waitForController(first);
        await second.goto(`${origin}/app/`);
        await expect.poll(() => second.evaluate(() => Boolean(navigator.serviceWorker.controller))).toBe(true);
        expect(await entryScript(first)).toContain(oldPrefix);
        await expect.poll(() => cacheNames(first)).toEqual([`valid-web-${oldCache}`]);

        // Deploy the bundle on top, as a release does (the old release stays).
        await cp(path.join(repositoryRoot, "assets"), path.join(fixtureRoot, "assets"), { recursive: true });
        const built = await bundleApp({ repositoryRoot, outputRoot: fixtureRoot });
        // Once the release's dist/ is committed, HEAD's dist/ is this bundle and
        // renaming its release below would pull it from under the old page.
        test.skip(built.release === oldManifest.release, "The dist/ committed at HEAD is this bundle: set PLAYWRIGHT_BUNDLE_FROM to the previous release's dist/");
        await rename(path.join(fixtureRoot, "app/_static", built.release), path.join(fixtureRoot, "app/_static", NEW_RELEASE));
        for (const file of ["app/index.html", "app/service-worker.js", "app/build-manifest.json"]) {
            const target = path.join(fixtureRoot, file);
            await writeFile(target, (await readFile(target, "utf8")).replaceAll(built.release, NEW_RELEASE));
        }
        const manifest = JSON.parse(await readFile(path.join(fixtureRoot, "app/build-manifest.json"), "utf8"));
        // The bundle's cache: this checkout's version (a release bumps it past
        // the old one's) and the new release.
        const sourceVersion = (await readFile(path.join(repositoryRoot, "app/service-worker.js"), "utf8")).match(/const CACHE_NAME = `\$\{CACHE_PREFIX\}(v\d+)`/)[1];
        const newCache = `valid-web-${sourceVersion}-${NEW_RELEASE}`;
        const precached = manifest.precache.map((entry) => new URL(entry, `${origin}/app/`).pathname).sort();

        // The new worker installs beside the old one and waits.
        await first.evaluate(async () => (await navigator.serviceWorker.getRegistration()).update());
        await expect.poll(() => first.evaluate(async () => (await navigator.serviceWorker.getRegistration())?.waiting?.state || null)).toBe("installed");
        await expect.poll(() => cacheNames(first)).toEqual([`valid-web-${oldCache}`, newCache].sort());
        expect(await cachedURLs(first, newCache)).toEqual(precached);

        // Update: the tapped page reloads onto the bundle and only it is cached.
        const requested = [];
        first.on("request", (request) => requested.push(new URL(request.url()).pathname));
        await first.locator("#applyAppUpdate").click();
        await expect.poll(() => entryScript(first)).toBe(manifest.entry);
        await waitForController(first);
        await expect(first.locator("#applyAppUpdate")).toBeHidden();
        await expect.poll(() => cacheNames(first)).toEqual([newCache]);
        expect(await cachedURLs(first, newCache)).toEqual(precached);
        expect(precached.filter((url) => url.startsWith(oldPrefix))).toEqual([]);
        await expect(first.locator('head > link[rel="stylesheet"]').first()).toHaveAttribute("href", manifest.stylesheet);
        expect(await first.evaluate(() => getComputedStyle(document.body).fontFamily)).toContain("Jua");
        expect(requested.filter((url) => url.startsWith(oldPrefix))).toEqual([]);

        // The other page still runs the old release: its lazy files load (from
        // the old release directory, now off the network) and work.
        expect(await entryScript(second)).toContain(oldPrefix);
        const lazySources = ["comments/index.js", "stories/viewer.js", "share-cards.js", "safety/index.js"].filter(oldLazy);
        expect(lazySources.length).toBeGreaterThanOrEqual(2);
        for (const source of lazySources) {
            const url = oldLazy(source);
            expect(url, source).toContain(oldPrefix);
            const exported = await second.evaluate(async (url) => Object.keys(await import(url)).length, url);
            expect(exported, source).toBeGreaterThan(0);
        }
        await expect.poll(() => cacheNames(second)).toEqual([newCache]);

        // Reloaded, it is the bundle too; offline, the bundle starts from cache.
        await second.reload();
        await expect.poll(() => entryScript(second)).toBe(manifest.entry);
        await context.setOffline(true);
        await first.reload();
        await expect(first).toHaveTitle("Valid");
        await expect.poll(() => entryScript(first)).toBe(manifest.entry);
        await expect(first.locator("#appView")).toBeVisible();
        expect(await cachedURLs(first, newCache)).toEqual(precached);
    } finally {
        await context.setOffline(false).catch(() => null);
        if (server.listening) await new Promise((resolve) => server.close(resolve));
        await rm(fixtureRoot, { recursive: true, force: true });
        await rm(archiveRoot, { recursive: true, force: true });
    }
});
