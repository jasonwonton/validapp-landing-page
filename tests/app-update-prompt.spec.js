import { expect, test } from "@playwright/test";
import { cp, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { createStaticOrigin } from "../scripts/serve-production.mjs";
import { freshStaticRoot } from "./fixtures/fresh-static.mjs";

// web-v114 support case: "It told me to update but it won't let me click the
// button." Any open modal <dialog> (every Android bottom sheet, the passkey
// prompt) made the rest of the document inert, so the update card could be
// seen through the dimmed backdrop but not tapped. These tests drive a real
// old -> new service-worker update with the card under a sheet.

const repositoryRoot = fileURLToPath(new URL("../", import.meta.url));
const CURRENT_VERSION = Number((await readFile(path.join(repositoryRoot, "app/index.html"), "utf8")).match(/name="valid-app-version" content="web-v(\d+)"/)?.[1]);
const NEXT_VERSION = CURRENT_VERSION + 1;

async function listen(server) {
    await new Promise((resolve, reject) => {
        server.once("error", reject);
        server.listen(0, "127.0.0.1", resolve);
    });
    const address = server.address();
    if (!address || typeof address === "string") throw new Error("Update fixture did not bind a TCP port");
    return `http://127.0.0.1:${address.port}`;
}

async function updateFixture() {
    const fixtureRoot = await mkdtemp(path.join(tmpdir(), "valid-update-prompt-"));
    // PLAYWRIGHT_DIST: the built copy under test (see WEBAPP_TESTING.md);
    // otherwise a fresh build of this checkout in a directory this test owns.
    const ownsSource = !process.env.PLAYWRIGHT_DIST;
    const sourceRoot = ownsSource ? await freshStaticRoot() : path.resolve(process.env.PLAYWRIGHT_DIST);
    await cp(sourceRoot, fixtureRoot, { recursive: true });
    const indexPath = path.join(fixtureRoot, "app/index.html");
    const workerPath = path.join(fixtureRoot, "app/service-worker.js");
    const manifest = JSON.parse(await readFile(path.join(fixtureRoot, "app/build-manifest.json"), "utf8"));
    const appTemplate = await readFile(path.join(fixtureRoot, manifest.assets["/app/app.js"]), "utf8");
    const indexTemplate = await readFile(indexPath, "utf8");
    const workerTemplate = await readFile(workerPath, "utf8");
    expect(indexTemplate).toContain(`content="web-v${CURRENT_VERSION}"`);
    expect(workerTemplate).toContain(`v${CURRENT_VERSION}-${manifest.release}`);

    const writeVersion = async (version, { ignoreSkipWaiting = false } = {}) => {
        const release = `${version.toString(16).padStart(8, "0")}${"e".repeat(12)}`;
        const releaseRoot = path.join(fixtureRoot, "app/_static", release);
        await cp(path.join(sourceRoot, "app/_static", manifest.release), releaseRoot, { recursive: true });
        let worker = workerTemplate.replaceAll(manifest.release, release).replace(`v${CURRENT_VERSION}-`, `v${version}-`);
        if (ignoreSkipWaiting) worker = worker.replace("self.skipWaiting();", "void 0;");
        await Promise.all([
            writeFile(indexPath, indexTemplate.replaceAll(manifest.release, release).replace(`content="web-v${CURRENT_VERSION}"`, `content="web-v${version}"`)),
            writeFile(path.join(releaseRoot, path.basename(manifest.assets["/app/app.js"])), `window.__VALID_UPDATE_FIXTURE_VERSION = ${version};\n${appTemplate}`),
            writeFile(workerPath, worker),
        ]);
    };

    const server = await createStaticOrigin({ root: fixtureRoot });
    const origin = await listen(server);
    return {
        origin,
        writeVersion,
        async close() {
            if (server.listening) await new Promise((resolve) => server.close(resolve));
            await rm(fixtureRoot, { recursive: true, force: true });
            if (ownsSource) await rm(sourceRoot, { recursive: true, force: true });
        },
    };
}

async function signIn(page, origin) {
    await page.route(`${origin}/api/v1/auth/session`, (route) => route.fulfill({
        contentType: "application/json",
        body: JSON.stringify({ access_token: null, user: { id: "update-user", first_name: "Taylor", username: "update_taylor" } }),
    }));
}

async function waitForController(page) {
    await expect.poll(() => page.evaluate(async () => {
        const registration = await navigator.serviceWorker.getRegistration();
        return Boolean(registration?.active && navigator.serviceWorker.controller);
    }), { timeout: 20_000 }).toBe(true);
}

async function installWaiting(page) {
    await page.evaluate(async () => (await navigator.serviceWorker.getRegistration()).update());
    await expect.poll(() => page.evaluate(async () => (await navigator.serviceWorker.getRegistration())?.waiting?.state || null)).toBe("installed");
}

// What a finger at the centre of the Update button would actually hit.
function hitTestUpdateButton(page) {
    return page.evaluate(() => {
        const button = document.querySelector("#applyAppUpdate");
        const rect = button.getBoundingClientRect();
        const hit = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2);
        return {
            hitsButton: hit === button || button.contains(hit),
            hit: hit?.id || hit?.tagName || null,
            width: Math.round(rect.width),
            height: Math.round(rect.height),
            onScreen: rect.top >= 0 && rect.bottom <= innerHeight && rect.left >= 0 && rect.right <= innerWidth,
        };
    });
}

// Null while a reload is tearing the page down.
const version = (page) => page.evaluate(() => window.__VALID_UPDATE_FIXTURE_VERSION).catch(() => null);

test.describe("app update prompt", () => {
    test.skip(({ browserName }) => browserName !== "chromium", "Service-worker lifecycle automation is intentionally Chromium-only");
    test.setTimeout(90_000);

    test("Update stays tappable over an open sheet and reloads onto the new version", async ({ page }) => {
        const fixture = await updateFixture();
        try {
            await fixture.writeVersion(CURRENT_VERSION);
            await signIn(page, fixture.origin);
            await page.goto(`${fixture.origin}/app/`);
            await waitForController(page);
            await expect.poll(() => version(page)).toBe(CURRENT_VERSION);

            await fixture.writeVersion(NEXT_VERSION);
            await installWaiting(page);
            const updateButton = page.locator("#applyAppUpdate");
            await expect(updateButton).toBeVisible();
            await expect.poll(() => hitTestUpdateButton(page)).toMatchObject({ hitsButton: true, onScreen: true });

            // The passkey prompt opens by itself on launch for accounts without a
            // passkey; any other sheet makes the rest of the page inert the same way.
            await page.evaluate(() => document.querySelector("#passkeyEnrollmentDialog").showModal());
            await expect(page.locator("#passkeyEnrollmentDialog")).toBeVisible();
            const hit = await hitTestUpdateButton(page);
            expect(hit).toMatchObject({ hitsButton: true, onScreen: true });
            expect(hit.width).toBeGreaterThanOrEqual(44);
            expect(hit.height).toBeGreaterThanOrEqual(44);

            await updateButton.click();
            await expect.poll(() => version(page)).toBe(NEXT_VERSION);
            await expect(page.locator('meta[name="valid-app-version"]')).toHaveAttribute("content", `web-v${NEXT_VERSION}`);
            await waitForController(page);
            await expect(updateButton).toBeHidden();
        } finally {
            await fixture.close();
        }
    });

    test("a sheet that closes and leaves the page in one step leaves the card behind", async ({ page }) => {
        const fixture = await updateFixture(), errors = [];
        page.on("pageerror", (error) => errors.push(error.message));
        try {
            await fixture.writeVersion(CURRENT_VERSION);
            await signIn(page, fixture.origin);
            await page.goto(`${fixture.origin}/app/`);
            await waitForController(page);
            await fixture.writeVersion(NEXT_VERSION);
            await installWaiting(page);
            const updateButton = page.locator("#applyAppUpdate");
            await expect(updateButton).toBeVisible();

            for (let round = 0; round < 2; round += 1) {
                await page.evaluate(() => { const sheet = document.createElement("dialog"); sheet.id = "passingSheet"; document.body.append(sheet); sheet.showModal(); });
                await expect(page.locator("#passingSheet #appUpdatePrompt")).toBeVisible();
                await page.evaluate(() => { const sheet = document.querySelector("#passingSheet"); sheet.close(); sheet.remove(); });
                await expect(updateButton).toBeVisible();
                await expect.poll(() => hitTestUpdateButton(page)).toMatchObject({ hitsButton: true, onScreen: true });
            }
            expect(errors).toEqual([]);

            await updateButton.click();
            await expect.poll(() => version(page)).toBe(NEXT_VERSION);
        } finally {
            await fixture.close();
        }
    });

    test("returning to an open app finds a new version and shows the card without reloading", async ({ page }) => {
        const fixture = await updateFixture();
        try {
            await fixture.writeVersion(CURRENT_VERSION);
            await signIn(page, fixture.origin);
            await page.goto(`${fixture.origin}/app/`);
            await waitForController(page);
            await expect.poll(() => version(page)).toBe(CURRENT_VERSION);

            // No navigation and no manual registration.update(): only a resume.
            await fixture.writeVersion(NEXT_VERSION);
            await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
            const updateButton = page.locator("#applyAppUpdate");
            await expect(updateButton).toBeVisible({ timeout: 20_000 });
            // The update waits for a tap: whatever the kid is doing stays put.
            expect(await version(page)).toBe(CURRENT_VERSION);

            await updateButton.click();
            await expect.poll(() => version(page)).toBe(NEXT_VERSION);
            await waitForController(page);
            await expect(updateButton).toBeHidden();
        } finally {
            await fixture.close();
        }
    });

    test("a window that missed the install offers the active update without discarding work", async ({ context, page }, info) => {
        const fixture = await updateFixture();
        const other = await context.newPage();
        try {
            await fixture.writeVersion(CURRENT_VERSION);
            await signIn(page, fixture.origin);
            await page.goto(`${fixture.origin}/app/`);
            await waitForController(page);
            await page.keyboard.press("Shift");

            // Hold just the registration callback. Another window can update
            // the controller before this one starts watching updatefound.
            await other.addInitScript(() => {
                if (sessionStorage.heldFirstRegistration) return;
                sessionStorage.heldFirstRegistration = "1";
                const register = ServiceWorkerContainer.prototype.register;
                ServiceWorkerContainer.prototype.register = function (...args) {
                    return register.apply(this, args).then(registration => new Promise(resolve => {
                        window.resumeRegistration = () => resolve(registration);
                    }));
                };
            });
            await signIn(other, fixture.origin);
            await other.goto(`${fixture.origin}/app/`);
            await other.waitForFunction(() => !!window.resumeRegistration);
            await other.evaluate(() => {
                const draft = document.createElement("textarea");
                draft.id = "localDraft";
                draft.value = "unsent";
                document.body.append(draft);
                const before = navigator.serviceWorker.controller;
                navigator.serviceWorker.addEventListener("controllerchange", () => {
                    window.tookOver = before !== navigator.serviceWorker.controller;
                });
            });
            await fixture.writeVersion(NEXT_VERSION);
            await installWaiting(page);
            await page.locator("#applyAppUpdate").click();
            await expect.poll(() => version(page)).toBe(NEXT_VERSION);
            await other.waitForFunction(() => window.tookOver);
            await other.evaluate(() => {
                window.resumeRegistration();
                document.dispatchEvent(new Event("visibilitychange"));
            });
            const update = other.locator("#applyAppUpdate");
            await expect(update).toBeVisible();
            await expect(update).toBeEnabled();
            expect(await version(other)).toBe(CURRENT_VERSION);
            await expect(other.locator("#localDraft")).toHaveValue("unsent");
            for (const colorScheme of ["light", "dark"]) {
                await other.emulateMedia({ colorScheme });
                const hit = await hitTestUpdateButton(other);
                expect(hit.hitsButton && hit.onScreen).toBe(true);
                await other.locator("#appUpdatePrompt").screenshot({ path: info.outputPath("resume-" + colorScheme + ".png"), animations: "disabled" });
            }
            await update.click();
            await expect.poll(() => version(other)).toBe(NEXT_VERSION);
            await expect(update).toBeHidden();
        } finally {
            await other.close();
            await fixture.close();
        }
    });

    test("a worker that ignores SKIP_WAITING never leaves the button stuck", async ({ page }) => {
        const fixture = await updateFixture();
        try {
            await fixture.writeVersion(CURRENT_VERSION);
            await signIn(page, fixture.origin);
            await page.goto(`${fixture.origin}/app/`);
            await waitForController(page);

            await fixture.writeVersion(NEXT_VERSION, { ignoreSkipWaiting: true });
            await installWaiting(page);
            const updateButton = page.locator("#applyAppUpdate");
            // Mark this document so the fallback reload is observable.
            await page.evaluate(() => { window.__beforeFallbackReload = true; });
            await updateButton.click();
            await expect(updateButton).toHaveText("Updating…");
            await expect(updateButton).toBeDisabled();
            // ~4 s later the page reloads by itself instead of hanging disabled.
            await expect.poll(() => page.evaluate(() => window.__beforeFallbackReload === true).catch(() => true), { timeout: 20_000 }).toBe(false);
            // The reloaded page retries quietly for a few seconds, then hands
            // the card back, enabled.
            await expect(updateButton).toBeVisible({ timeout: 30_000 });
            await expect(updateButton).toBeEnabled();
            await expect(updateButton).toHaveText("Update");
        } finally {
            await fixture.close();
        }
    });

    test("a launch the person has started using is never reloaded until they choose Update", async ({ context, page }) => {
        const fixture = await updateFixture();
        try {
            await fixture.writeVersion(CURRENT_VERSION);
            await signIn(page, fixture.origin);
            await page.goto(`${fixture.origin}/app/`);
            await waitForController(page);
            await fixture.writeVersion(NEXT_VERSION);
            await installWaiting(page);

            // The person starts typing before the app has looked for an update.
            const launch = await context.newPage();
            await launch.addInitScript(() => {
                window.__launchDocument = true;
                // Typing starts before the app has looked for an update: hold the
                // registration answer back a moment so the first keys land first.
                const register = ServiceWorkerContainer.prototype.register;
                ServiceWorkerContainer.prototype.register = function (...args) {
                    return register.apply(this, args).then((registration) => new Promise((resolve) => setTimeout(() => resolve(registration), 500)));
                };
                const typing = setInterval(() => dispatchEvent(new KeyboardEvent("keydown", { key: "a" })), 10);
                setTimeout(() => clearInterval(typing), 3_000);
            });
            await signIn(launch, fixture.origin);
            await launch.goto(`${fixture.origin}/app/`);
            const updateButton = launch.locator("#applyAppUpdate");
            await expect(updateButton).toBeVisible();
            // No fallback, timer or retry reloads under them.
            await launch.waitForTimeout(8_000);
            expect(await launch.evaluate(() => window.__launchDocument === true)).toBe(true);
            expect(await version(launch)).toBe(CURRENT_VERSION);

            await updateButton.click();
            await expect.poll(() => version(launch), { timeout: 40_000 }).toBe(NEXT_VERSION);
            await launch.close();
        } finally {
            await fixture.close();
        }
    });

    test("a cold start with a waiting worker applies it without the prompt", async ({ context, page }) => {
        const fixture = await updateFixture();
        try {
            await fixture.writeVersion(CURRENT_VERSION);
            await signIn(page, fixture.origin);
            await page.goto(`${fixture.origin}/app/`);
            await waitForController(page);

            await fixture.writeVersion(NEXT_VERSION);
            await installWaiting(page);
            // The first window stays open, so the browser keeps the new worker
            // waiting; a fresh launch in a second window must apply it itself.
            const launch = await context.newPage();
            await signIn(launch, fixture.origin);
            await launch.goto(`${fixture.origin}/app/`);
            // Chrome may hold activation while the old window has requests in
            // flight; the launch still converges on the new version.
            await expect.poll(() => version(launch), { timeout: 40_000 }).toBe(NEXT_VERSION);
            await expect(launch.locator("#applyAppUpdate")).toBeHidden();
            await launch.close();
        } finally {
            await fixture.close();
        }
    });
});
