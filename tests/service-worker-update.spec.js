import { expect, test } from "@playwright/test";
import { createServer } from "node:http";
import { cp, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { createStaticOrigin } from "../scripts/serve-production.mjs";
import { freshStaticRoot } from "./fixtures/fresh-static.mjs";

const repositoryRoot = fileURLToPath(new URL("../", import.meta.url));
const CURRENT_VERSION = Number((await readFile(path.join(repositoryRoot, 'app/index.html'), 'utf8')).match(/name="valid-app-version" content="web-v(\d+)"/)?.[1]);

async function listen(server) {
    await new Promise((resolve, reject) => {
        server.once("error", reject);
        server.listen(0, "127.0.0.1", resolve);
    });
    const address = server.address();
    if (!address || typeof address === "string") throw new Error("Update fixture did not bind a TCP port");
    return `http://127.0.0.1:${address.port}`;
}

async function close(server) {
    if (!server.listening) return;
    await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
}

test("a waiting worker upgrades and rolls back without losing a pending send", async ({ browserName, context, page }) => {
    test.skip(browserName !== "chromium", "Service-worker lifecycle automation is intentionally Chromium-only");
    // Three installs and a build: 30 s is too short on a busy machine.
    test.setTimeout(120_000);

    const fixtureRoot = await mkdtemp(path.join(tmpdir(), "valid-update-soak-"));
    // PLAYWRIGHT_DIST: the built copy under test (see WEBAPP_TESTING.md);
    // otherwise a fresh build of this checkout in a directory this test owns.
    const ownsSource = !process.env.PLAYWRIGHT_DIST;
    const sourceRoot = ownsSource ? await freshStaticRoot() : path.resolve(process.env.PLAYWRIGHT_DIST);
    await cp(sourceRoot, fixtureRoot, { recursive: true });
    const indexPath = path.join(fixtureRoot, "app/index.html");
    const manifest = JSON.parse(await readFile(path.join(fixtureRoot, "app/build-manifest.json"), "utf8"));
    const appPath = path.join(fixtureRoot, manifest.assets["/app/app.js"]);
    const releaseFor = version => version.toString(16).padStart(20, "0");
    const cacheFor = version => version === 67 ? "valid-web-v67" : `valid-web-v${version}-${releaseFor(version)}`;
    const workerPath = path.join(fixtureRoot, "app/service-worker.js");
    const indexTemplate = await readFile(indexPath, "utf8");
    const appTemplate = await readFile(appPath, "utf8");
    // v67 predates release directories: it runs the unbundled tree under /app/.
    const legacyAppTemplate = await readFile(path.join(fixtureRoot, "app/app.js"), "utf8");
    const workerTemplate = await readFile(workerPath, "utf8");
    expect(indexTemplate).toContain(`content="web-v${CURRENT_VERSION}"`);
    expect(workerTemplate).toContain(`v${CURRENT_VERSION}-${manifest.release}`);

    const writeVersion = async (version) => {
        const release = releaseFor(version);
        if (version === 67) {
            const originalIndex = await readFile(path.join(repositoryRoot, "app/index.html"), "utf8");
            const originalWorker = await readFile(path.join(repositoryRoot, "app/service-worker.js"), "utf8");
            await Promise.all([
                writeFile(indexPath, originalIndex.replace(`content="web-v${CURRENT_VERSION}"`, 'content="web-v67"')),
                writeFile(path.join(fixtureRoot, "app/app.js"), `window.__VALID_UPDATE_FIXTURE_VERSION = 67;\n${legacyAppTemplate}`),
                writeFile(workerPath, originalWorker.replace(`v${CURRENT_VERSION}\``, 'v67`')),
            ]);
            return;
        }
        const releaseRoot = path.join(fixtureRoot, "app/_static", release);
        await cp(path.join(sourceRoot, "app/_static", manifest.release), releaseRoot, { recursive: true });
        await Promise.all([
            writeFile(indexPath, indexTemplate.replaceAll(manifest.release, release).replace(`content="web-v${CURRENT_VERSION}"`, `content="web-v${version}"`)),
            writeFile(path.join(releaseRoot, path.basename(manifest.assets["/app/app.js"])), `window.__VALID_UPDATE_FIXTURE_VERSION = ${version};\n${appTemplate}`),
            writeFile(workerPath, workerTemplate.replaceAll(manifest.release, release).replace(`v${CURRENT_VERSION}-`, `v${version}-`)),
        ]);
    };

    await writeVersion(67);
    const server = await createStaticOrigin({ root: fixtureRoot });
    const origin = await listen(server);
    const appVersion = page.locator('meta[name="valid-app-version"]');
    const updateButton = page.getByRole("button", { name: "Update", exact: true });

    const cacheNames = () => page.evaluate(() => caches.keys().then((names) => names.sort()));
    // A bundled release keeps the outbox in its own chunk beside the entry; the
    // v67 fixture runs the unbundled tree.
    const bundledOutbox = manifest.exports?.["/app/chat/outbox.js"] ? `./${path.basename(manifest.exports["/app/chat/outbox.js"])}` : "./chat/outbox.js";
    const pendingSend = () => page.evaluate(async (bundledOutbox) => {
        const entry = document.querySelector('script[type="module"][src]').src;
        const outbox = await import(new URL(entry.includes("/_static/") ? bundledOutbox : "./chat/outbox.js", entry).href);
        return outbox.listChatTextOutbox("update-user");
    }, bundledOutbox);
    const waitForController = () => expect.poll(() => page.evaluate(async () => {
        const registration = await navigator.serviceWorker.getRegistration();
        return Boolean(registration?.active && navigator.serviceWorker.controller);
    }), { timeout: 20_000 }).toBe(true);

    const installWaitingVersion = async (fromVersion, toVersion) => {
        await writeVersion(toVersion);
        await page.evaluate(async () => {
            const registration = await navigator.serviceWorker.getRegistration();
            if (!registration) throw new Error("No service-worker registration is available");
            await registration.update();
        });
        await expect.poll(() => page.evaluate(async () => {
            const registration = await navigator.serviceWorker.getRegistration();
            return registration?.waiting?.state || null;
        })).toBe("installed");
        await expect(updateButton).toBeVisible();
        await expect(appVersion).toHaveAttribute("content", `web-v${fromVersion}`);
        await expect.poll(cacheNames).toEqual([cacheFor(fromVersion), cacheFor(toVersion)].sort());

        await updateButton.click();
        await expect(appVersion).toHaveAttribute("content", `web-v${toVersion}`);
        await expect.poll(() => page.evaluate(() => window.__VALID_UPDATE_FIXTURE_VERSION)).toBe(toVersion);
        await waitForController();
        await expect(page.locator("#appView")).toBeVisible();
        await expect(updateButton).toBeHidden();
        await expect.poll(cacheNames).toEqual([cacheFor(toVersion)]);
        await expect.poll(pendingSend).toEqual([expect.objectContaining({
            user_id: "update-user",
            chat_id: "update-chat",
            client_request_id: "update-send",
            body: "keep this pending",
        })]);
    };

    try {
        await page.route(`${origin}/api/v1/auth/session`, (route) => route.fulfill({
            contentType: "application/json",
            body: JSON.stringify({
                access_token: null,
                user: { id: "update-user", first_name: "Taylor", username: "update_taylor" },
            }),
        }));
        await page.goto(`${origin}/app/?signin=1`);
        await waitForController();
        await expect(appVersion).toHaveAttribute("content", "web-v67");
        await expect.poll(() => page.evaluate(() => window.__VALID_UPDATE_FIXTURE_VERSION)).toBe(67);
        await expect.poll(cacheNames).toEqual([cacheFor(67)]);

        await page.evaluate(async (bundledOutbox) => {
            const entry = document.querySelector('script[type="module"][src]').src;
            const outbox = await import(new URL(entry.includes("/_static/") ? bundledOutbox : "./chat/outbox.js", entry).href);
            await outbox.putChatTextOutbox({
                userId: "update-user",
                chatId: "update-chat",
                clientRequestId: "update-send",
                body: "keep this pending",
            });
        }, bundledOutbox);

        await installWaitingVersion(67, CURRENT_VERSION);

        await context.setOffline(true);
        await page.reload();
        await expect(page).toHaveTitle("Valid");
        await expect(appVersion).toHaveAttribute("content", `web-v${CURRENT_VERSION}`);
        await expect.poll(() => page.evaluate(() => window.__VALID_UPDATE_FIXTURE_VERSION)).toBe(CURRENT_VERSION);
        await expect.poll(pendingSend).toHaveLength(1);
        await context.setOffline(false);

        await installWaitingVersion(CURRENT_VERSION, 67);
        await installWaitingVersion(67, CURRENT_VERSION);
    } finally {
        await context.setOffline(false).catch(() => null);
        await page.close().catch(() => null);
        await close(server);
        await rm(fixtureRoot, { recursive: true, force: true });
        if (ownsSource) await rm(sourceRoot, { recursive: true, force: true });
    }
});

test("offline startup still loads same-origin shell modules when the CDN varies by Origin", async ({ browserName, context, page }) => {
    test.skip(browserName !== "chromium", "The service worker runs in Chromium projects");
    const ownsSource = !process.env.PLAYWRIGHT_DIST;
    const root = ownsSource ? await freshStaticRoot() : path.resolve(process.env.PLAYWRIGHT_DIST);
    const server = await createStaticOrigin({ root });
    server.prependListener("request", (request, response) => {
        if (request.url.startsWith("/app/_static/")) {
            response.setHeader("Vary", "Origin, Access-Control-Request-Headers, Access-Control-Request-Method");
        }
    });
    const origin = await listen(server);
    try {
        await page.goto(origin + "/app/?signin=1");
        const startup = page.getByRole("heading", { name: "Reconnecting to your account" });
        await expect(startup).toBeVisible();
        await page.waitForFunction(() => navigator.serviceWorker.controller?.state === "activated");
        const entry = await page.locator('script[type="module"][src]').first().evaluate(el => el.src);
        expect(await page.evaluate(async url => (await caches.match(url))?.headers.get("Vary"), entry)).toContain("Origin");
        await context.setOffline(true);
        await page.reload();
        await expect(startup).toBeVisible();
        const miss = await page.evaluate(async url => {
            try { await fetch(url + "?unlisted"); return false; } catch { return true; }
        }, entry);
        expect(miss).toBe(true);
    } finally {
        await context.setOffline(false);
        await close(server);
        if (ownsSource) await rm(root, { recursive: true, force: true });
    }
});

test("install bypasses a warm HTTP cache entry for the previous app shell", async ({ browserName, page, context }) => {
    test.skip(browserName !== "chromium", "Exercise Chromium's HTTP cache without Playwright routing.");
    const worker = await readFile(path.join(repositoryRoot, "app/service-worker.js"));
    let shell = "previous";
    const server = createServer((req, res) => {
        if (req.url === "/app/service-worker.js") {
            res.writeHead(200, { "Content-Type": "text/javascript" });
            return res.end(worker);
        }
        if (req.url === "/app/") {
            res.writeHead(200, { "Content-Type": "text/html", "Cache-Control": "max-age=3600" });
            return res.end(shell);
        }
        res.end("asset");
    });
    const origin = await listen(server);
    try {
        await page.goto(origin + "/app/");
        shell = "current";
        // A routed request disables the HTTP cache and conceals mixed builds.
        const cached = await page.evaluate(async () => {
            await navigator.serviceWorker.register("/app/service-worker.js");
            await navigator.serviceWorker.ready;
            return (await caches.match("/app/")).text();
        });
        expect(cached).toBe("current");
        await context.setOffline(true);
        await page.reload();
        await expect(page.locator("body")).toHaveText("current");
    } finally {
        await context.setOffline(false);
        await close(server);
    }
});
