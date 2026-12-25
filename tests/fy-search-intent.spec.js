import { test, expect } from "@playwright/test";
import { modulePath } from "./fixtures/app-modules.js";

const hit = node => test.info().project.use.hasTouch ? node.tap() : node.click();
const results = page => page.locator(".fy-discover-screen:not(.hidden)");
const profile = page => page.locator(".fy-profile-screen:not(.hidden)");
const player = page => page.locator(".fy-list-screen:not(.hidden)");
const back = screen => hit(screen.locator("[data-fy-close]"));
const target = page => player(page).locator('[data-fy-page$="000008"]');
const writes = page => page.evaluate(() => window.receipts);
const checkReads = page => page.evaluate(() => window.__validForYou.debug().requests.filter(r =>
    r.path.includes("/discover/search?") || r.path.endsWith("/for-you-profile-posts/refresh")
    || r.method === "GET" && /\/posts\/[^/]+$/.test(r.path)).length);

async function open(page) {
    // A browser that can't play these clips fails them, and the app reads each
    // post again for a new link. Those aren't the reads counted here.
    await page.addInitScript(() => addEventListener("error", event => {
        if (event.target instanceof HTMLVideoElement) event.stopImmediatePropagation();
    }, true));
    await page.goto("/app/?demo=1&signin=1&recap=off&tab=feed&foryou=1&fysetup=two&foryoudiscover=on");
    await page.evaluate(async path => {
        const { DemoAPI } = await import(path);
        const config = DemoAPI.prototype.getConfig;
        DemoAPI.prototype.getConfig = async function (...args) {
            return { ...await config.apply(this, args), for_you_saves_enabled: true, for_you_reposts_public: true };
        };
    }, modulePath("demo-api.js"));
    await hit(page.getByRole("button", { name: /^sign in$/i }).first());
    await hit(page.locator(".fy-layer [data-fy-discover]"));
    await page.evaluate(async path => {
        const { api } = (await import(path)).forYouScreens();
        window.receipts = [];
        for (const action of ["like", "unlike", "setRepost"]) {
            const send = api[action];
            api[action] = async (...args) => {
                await send(...args);
                receipts.push(action === "setRepost" ? args[1] ? "repost" : "undo" : action);
            };
        }
    }, modulePath("for-you/profile-gate.js"));
    await search(page);
}

async function search(page) {
    await results(page).getByRole("searchbox").fill("maya");
    await expect(results(page).locator("[data-fy-list-tile]").nth(1)).toBeVisible();
}
async function openCreatorPost(page) {
    await hit(results(page).locator("[data-fy-open-account]").first());
    await hit(profile(page).locator("[data-fy-tile]").nth(1));
    await expect(target(page)).toBeInViewport({ ratio: .9 });
}
async function react(page, undo = false) {
    await hit(target(page).locator("[data-fy-action=like]"));
    await hit(target(page).locator("[data-fy-action=repost]"));
    await expect.poll(() => writes(page)).toEqual(undo ? ["like", "repost", "unlike", "undo"] : ["like", "repost"]);
}
async function returnToSearch(page) {
    await back(player(page));
    await back(profile(page));
}
async function openSearchPost(page) {
    await hit(results(page).locator("[data-fy-list-tile]").nth(1));
    await expect(target(page)).toBeInViewport({ ratio: .9 });
}

for (const theme of ["light", "dark"]) test("search remembers the creator's confirmed like and repost in " + theme, async ({ page }, info) => {
    await page.setViewportSize({ width: 320, height: 670 });
    await page.emulateMedia({ colorScheme: theme });
    await open(page);
    await openCreatorPost(page);
    const before = await checkReads(page);
    await react(page);
    const buttons = target(page).locator("[data-fy-action=like], [data-fy-action=repost]");
    // The new count rolls in over the old one: both are there for a moment.
    await expect(buttons).toHaveText([/^329$/, /^1$/]);
    const counts = await buttons.allTextContents();
    await returnToSearch(page);
    await openSearchPost(page);
    for (const button of ["like", "repost"]) {
        await expect.soft(target(page).locator(`[data-fy-action=${button}]`)).toHaveAttribute("aria-pressed", "true", { timeout: 800 });
    }
    await expect(buttons).toHaveText(counts);
    expect(await checkReads(page)).toBe(before);
    await expect(player(page)).toHaveCSS("opacity", "1");
    await page.screenshot({ animations: "disabled", scale: "css", path: info.outputPath("search-intent-" + theme + ".png") });
    await react(page, true);
});

test("confirmed Undo on a profile clears that post in an already liked search", async ({ page }) => {
    await open(page);
    await openCreatorPost(page);
    await react(page);
    await returnToSearch(page);
    await results(page).getByRole("searchbox").fill("");
    await search(page);
    await openCreatorPost(page);
    await react(page, true);
    await returnToSearch(page);
    await openSearchPost(page);
    for (const button of ["like", "repost"]) {
        await expect.soft(target(page).locator(`[data-fy-action=${button}]`)).toHaveAttribute("aria-pressed", "false", { timeout: 800 });
    }
    expect(await target(page).locator("[data-fy-action=like], [data-fy-action=repost]").allTextContents()).toEqual(["328", "0"]);
});

test("profile change clears the search and respects profile hearts and account reposts", async ({ page }) => {
    await open(page);
    await openCreatorPost(page);
    await react(page);
    await returnToSearch(page);
    await page.evaluate(async path => {
        const { forYouSetupAPI, profilesChanged } = await import(path);
        const setup = await forYouSetupAPI();
        profilesChanged({ selection: await setup.select((await setup.profiles())[1].id) });
    }, modulePath("for-you/profile-gate.js"));
    await expect(results(page).getByRole("searchbox")).toHaveValue("");
    await expect(results(page).locator("[data-fy-list-tile]")).toHaveCount(0);
    await search(page);
    await openSearchPost(page);
    await expect(target(page).locator("[data-fy-action=like]")).toHaveAttribute("aria-pressed", "false");
    await expect(target(page).locator("[data-fy-action=repost]")).toHaveAttribute("aria-pressed", "true");
    expect(await writes(page)).toEqual(["like", "repost"]);
});

test("a replacement session cannot open posts from a prior search", async ({ page }) => {
    await open(page);
    await openCreatorPost(page);
    await react(page);
    await returnToSearch(page);
    await page.evaluate(async path => {
        const { getAPI } = (await import(path)).forYouScreens();
        getAPI().sessionRevision = (getAPI().sessionRevision || 0) + 1;
    }, modulePath("for-you/profile-gate.js"));
    await hit(results(page).locator("[data-fy-list-tile]").nth(1));
    await expect(results(page)).toHaveCount(0, { timeout: 1100 });
    await expect(player(page)).toHaveCount(0);
    expect(await writes(page)).toEqual(["like", "repost"]);
});

test("a refused queued Undo keeps the original repost in search", async ({ page }) => {
    await open(page);
    await openCreatorPost(page);
    await page.evaluate(async path => {
        const { api } = (await import(path)).forYouScreens();
        const send = api.setRepost;
        api.setRepost = async (...args) => {
            if (!args[1]) throw Object.assign(new Error(), { status: 400 });
            await new Promise(resolve => { window.release = resolve; });
            await send(...args);
        };
    }, modulePath("for-you/profile-gate.js"));
    const repost = target(page).locator("[data-fy-action=repost]");
    await hit(repost);
    await page.waitForFunction(() => window.release);
    await hit(repost);
    await page.evaluate(() => window.release());
    await expect(target(page).locator("[data-fy-action=retry-repost]")).toBeVisible();
    await returnToSearch(page);
    await openSearchPost(page);
    await expect(repost).toHaveAttribute("aria-pressed", "true");
    await expect(target(page).locator("[data-fy-action=retry-repost]")).toBeVisible();
    expect(await writes(page)).toEqual(["repost"]);
});

test("a late search continuation honors reactions confirmed on the creator page", async ({ page }) => {
    await open(page);
    await results(page).getByRole("searchbox").fill("");
    await page.evaluate(async path => {
        const { api } = (await import(path)).forYouScreens();
        const read = api.search;
        api.search = async (q, options) => {
            const answer = await read(q, options);
            if (!options?.cursor) return { ...answer, videos: answer.videos.slice(0, 1), videos_next_cursor: "next" };
            await new Promise(resolve => { window.deliverPage = resolve; });
            return { ...answer, videos: answer.videos.slice(1), videos_next_cursor: null };
        };
    }, modulePath("for-you/profile-gate.js"));
    await results(page).getByRole("searchbox").fill("maya");
    await hit(results(page).locator("[data-search-more]"));
    await page.waitForFunction(() => window.deliverPage);
    await openCreatorPost(page);
    await react(page);
    const reads = await checkReads(page);
    await page.evaluate(() => window.deliverPage());
    await returnToSearch(page);
    await openSearchPost(page);
    for (const action of ["like", "repost"]) {
        await expect.soft(target(page).locator(`[data-fy-action=${action}]`)).toHaveAttribute("aria-pressed", "true", { timeout: 800 });
    }
    expect(await checkReads(page)).toBe(reads);
});

for (const surface of ["tag", "sound"]) test("a retained " + surface + " tile cannot open in a new session", async ({ page }) => {
    await open(page);
    await back(results(page));
    await page.evaluate(surface => {
        if (surface === "tag") void window.__validForYou.openTag("piano");
        else void window.__validForYou.openSound("e1000000-0000-4000-8000-000000000001");
    }, surface);
    const screen = page.locator(`.fy-${surface}-screen:not(.hidden)`);
    const tile = screen.locator("[data-fy-list-tile]").first();
    await expect(tile).toBeVisible();
    await page.evaluate(async path => {
        const { getAPI } = (await import(path)).forYouScreens();
        getAPI().sessionRevision = (getAPI().sessionRevision || 0) + 1;
    }, modulePath("for-you/profile-gate.js"));
    await hit(tile);
    await expect(screen).toHaveCount(0, { timeout: 1100 });
    await expect(player(page)).toHaveCount(0);
    expect(await writes(page)).toEqual([]);
});
