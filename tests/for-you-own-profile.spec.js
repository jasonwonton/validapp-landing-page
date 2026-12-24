import { expect, test } from "@playwright/test";
import { modulePath } from "./fixtures/app-modules.js";

// Your own For You profile page (OwnForYouProfileScreen) on the localhost demo.

async function signIn(page, query, config = null) {
    await page.goto(`/app/?demo=1&signin=1&recap=off&tab=feed&${query}`);
    if (config) {
        await page.evaluate(async ({ demoModule, extra }) => {
            const { DemoAPI } = await import(demoModule);
            const getConfig = DemoAPI.prototype.getConfig;
            DemoAPI.prototype.getConfig = async function (...args) { return Object.assign(await getConfig.apply(this, args), extra); };
        }, { demoModule: modulePath("demo-api.js"), extra: config });
    }
    const dialog = page.locator("#signInDialog[open]");
    await page.waitForTimeout(300);
    await ((await dialog.count()) ? dialog : page).getByRole("button", { name: /^sign in$/i }).first().click();
    await expect(page.locator(".fy-page").first()).toBeVisible({ timeout: 20_000 });
}

const debug = (page) => page.evaluate(() => window.__validForYou.debug());
const mine = (page) => page.locator(".fy-profile-screen:not(.hidden)");
const SAVES = { enable_web_for_you: true, for_you_enabled: true, for_you_saves_enabled: true, for_you_reposts_public: true };

async function openMine(page) {
    await page.locator(".fy-layer [data-fy-header-profile]").click();
    await expect(mine(page).getByRole("button", { name: "Edit profile" })).toBeVisible();
}

test("your profile: your counts, Posts · Reposts · Liked, and the views eye", async ({ page }) => {
    await signIn(page, "foryou=1", SAVES);
    await openMine(page);
    const screen = mine(page);
    await expect(screen.locator(".fy-profile-stats")).toContainText("12");
    await expect(screen.locator(".fy-profile-stats")).toContainText("40");
    await expect(screen.getByRole("tab", { name: "Posts", exact: true })).toHaveAttribute("aria-selected", "true");
    await expect(screen.locator(".fy-tile")).toHaveCount(5);
    const own = (await debug(page)).requests.find((request) => /posting-identities\/[^/]+\/posts(\?|$)/.test(request.path));
    expect(own.path).not.toContain("tab=");
    await screen.getByRole("tab", { name: "Reposts" }).click();
    await expect(screen.locator(".fy-tile")).toHaveCount(4);
    await expect(screen.getByText("Only you can see reposts with a lock")).toBeVisible();
    await expect(screen.locator(".fy-tile .fy-tile-lock")).toHaveCount(1);
    await expect(screen.locator(".fy-tile").nth(1)).toHaveAttribute("aria-label", /, only you can see this repost$/);
    expect((await debug(page)).requests.some((request) => request.path.includes("/posts?tab=reposts"))).toBe(true);
    await screen.getByRole("tab", { name: "Liked" }).click();
    await expect(screen.locator(".fy-tile")).toHaveCount(3);
    await expect(screen.getByText("Only you can see what you liked")).toBeVisible();
    expect((await debug(page)).requests.some((request) => request.path.includes("/liked-posts?identity_id="))).toBe(true);
    await screen.getByRole("tab", { name: "Posts", exact: true }).click();
    await expect(screen.locator(".fy-tile")).toHaveCount(5);
    const eye = screen.getByRole("button", { name: "12 profile views in the last 7 days" });
    await eye.click();
    await expect(screen.getByText("12 profile views in the last 7 days.")).toBeVisible();
    // A tile plays the tab's posts.
    await screen.locator(".fy-tile").first().click();
    await expect(page.locator(".fy-list-screen:not(.hidden) .fy-page").first()).toBeVisible();
});

test("without saves: only Posts, no eye; an empty Posts says so", async ({ page }) => {
    await signIn(page, "foryou=1&fysetup=noposts");
    await expect(repost(page)).toBeHidden();
    await openMine(page);
    await expect(mine(page).locator("[data-fy-grid-tab]")).toHaveCount(0);
    await expect(mine(page).getByText("No posts yet.")).toBeVisible();
    await expect(mine(page).locator("[data-fy-views]")).toBeHidden();
});

test("Reposts on a server before public reposts read your saved posts", async ({ page }) => {
    await signIn(page, "foryou=1", { ...SAVES, for_you_reposts_public: false });
    await openMine(page);
    await mine(page).getByRole("tab", { name: "Reposts" }).click();
    await expect(mine(page).locator(".fy-tile")).toHaveCount(2);
    expect((await debug(page)).requests.some((request) => request.path.endsWith("/saved-posts"))).toBe(true);
});

test("a quick change of grid loads the selected tab and leaves the other tab retryable", async ({ page }) => {
    await signIn(page, "foryou=1", SAVES);
    await openMine(page);
    const screen = mine(page);
    await expect(screen.locator(".fy-tile")).toHaveCount(5);
    // Switch before the first tab's request has resolved.
    await screen.evaluate((node) => {
        node.querySelector('[data-fy-grid-tab="reposts"]').click();
        node.querySelector('[data-fy-grid-tab="liked"]').click();
    });
    await expect(screen.locator(".fy-tile")).toHaveCount(3);
    await screen.getByRole("tab", { name: "Reposts" }).click();
    await expect(screen.locator(".fy-tile")).toHaveCount(4);
    await expect(screen.locator(".fy-tile-lock")).toHaveCount(1);
});

test("a report or block removes posts from cached tabs and late pages", async ({ page }) => {
    await signIn(page, "foryou=1", SAVES);
    await page.evaluate(async ([profile, gate]) => {
        const { createProfileScreens } = await import(profile);
        const { forYouSetupAPI } = await import(gate);
        const setup = await forYouSetupAPI();
        const [me] = await setup.profiles();
        const post = (id, user_id) => ({ id, owner: { user_id, username: "demo" }, media: [], counts: {} });
        const posts = [post("reported", "a"), post("ok", "a"), post("blocked", "b")];
        setup.ownPosts = async () => ({ posts });
        setup.likedPosts = () => new Promise((resolve) => { window.finishLikes = () => resolve({ posts }); });
        const screens = createProfileScreens({
            api: { profile: async () => me, userId: () => "demo", account: () => "demo", shareSession: () => () => true },
            selection: () => null, playable: async () => () => true, mediaKeys: { handHeaders() {} },
            openScreen: (screen) => screen.classList.remove("hidden"), hooks: {},
        });
        window.profileTest = screens;
        void screens.open({ owner: { user_id: me.id, username: me.username, is_mine: true } });
    }, [modulePath("for-you/profile.js"), modulePath("for-you/profile-gate.js")]);
    const screen = mine(page);
    await expect(screen.locator(".fy-tile")).toHaveCount(3);
    await screen.getByRole("tab", { name: "Liked" }).click();
    await page.waitForFunction(() => Boolean(window.finishLikes));
    await page.evaluate(() => {
        window.profileTest.postRemoved("reported");
        window.profileTest.ownerBlocked("b");
        window.finishLikes();
    });
    await expect(screen.locator(".fy-tile")).toHaveCount(1);
    await screen.getByRole("tab", { name: "Posts", exact: true }).click();
    await expect(screen.locator(".fy-tile")).toHaveCount(1);
});

const repost = (page) => page.locator(".fy-layer [data-fy-action=repost]").first();
const writes = async (page) => (await debug(page)).requests.filter(({ path }) => /\/save(\?|$)/.test(path));

test("repost a post and undo from your Reposts grid without closing the player", async ({ page }) => {
    await signIn(page, "foryou=1", SAVES);
    const button = repost(page);
    await expect(button).toHaveAccessibleName("Repost");
    await expect(button).toHaveText("0");
    await button.click();
    await expect(button).toHaveAccessibleName("Remove repost");
    await expect(button).toHaveAttribute("aria-pressed", "true");
    await expect(button).toHaveText("1");
    await openMine(page);
    await mine(page).getByRole("tab", { name: "Reposts" }).click();
    await expect(mine(page).locator(".fy-tile")).toHaveCount(5);
    await mine(page).locator(".fy-tile").first().click();
    const list = page.locator(".fy-list-screen:not(.hidden)");
    const remove = list.locator("[data-fy-action=repost]").first();
    await expect(remove).toHaveAccessibleName("Remove repost");
    await remove.click();
    await expect(remove).toHaveText("0");
    await expect(button).toHaveAttribute("aria-pressed", "false");
    await list.locator("[data-fy-close]").click();
    await expect(mine(page).locator(".fy-tile")).toHaveCount(4);
    const calls = await writes(page);
    expect(calls.map(({ method }) => method)).toEqual(["PUT", "DELETE"]);
    expect(calls[0].path).toMatch(/\/posts\/[^/]+\/save\?public=true$/);
    expect(calls[1].path).toBe(calls[0].path.split("?")[0]);
});

test("repost failure restores the count and retry keeps private saves private", async ({ page }) => {
    await signIn(page, "foryou=1&fysave=fail", { ...SAVES, for_you_reposts_public: false });
    await repost(page).click();
    const retry = page.locator(".fy-layer [data-fy-action=retry-repost]").first();
    await expect(retry).toContainText("Couldn’t repost");
    await expect(repost(page)).toHaveText("0");
    await retry.click();
    await expect(retry).toBeHidden();
    await expect(repost(page)).toHaveText("1");
    await expect.poll(async () => (await writes(page)).length).toBe(2);
    for (const call of await writes(page)) expect(call.path).toMatch(/\/save$/);
});

test("watch-only reposts are private and never ask for a profile", async ({ page }) => {
    await signIn(page, "foryou=watch", SAVES);
    await repost(page).click();
    await expect.poll(async () => (await writes(page)).length).toBe(1);
    expect((await writes(page))[0].path).toMatch(/\/save$/);
    await expect(repost(page)).toHaveAccessibleName("Remove repost");
});

test("a failed removal keeps the locked repost in the grid until retry succeeds", async ({ page }) => {
    await signIn(page, "foryou=1&fysave=fail", SAVES);
    await openMine(page);
    const profile = mine(page);
    await profile.getByRole("tab", { name: "Reposts" }).click();
    await profile.locator(".fy-tile").nth(1).click();
    const list = page.locator(".fy-list-screen:not(.hidden)");
    const post = list.locator(".fy-page").nth(1);
    const button = post.locator("[data-fy-action=repost]");
    await expect(button).toHaveAccessibleName("Remove repost");
    await button.click();
    const retry = post.locator("[data-fy-action=retry-repost]");
    await expect(retry).toContainText("Couldn’t remove repost");
    await expect(button).toHaveText("1");
    await retry.click();
    await expect(button).toHaveText("0");
    await list.locator("[data-fy-close]").click();
    await expect(profile.locator(".fy-tile")).toHaveCount(3);
    await expect(profile.locator(".fy-tile-lock")).toHaveCount(0);
    expect((await writes(page)).map(({ method }) => method)).toEqual(["DELETE", "DELETE"]);
});

const IMPORT = { ...SAVES, for_you_tiktok_import_enabled: true };

test("TikTok import previews the selection first and only publishes on confirmation", async ({ page }) => {
    await signIn(page, "foryou=1", IMPORT);
    await openMine(page);
    await mine(page).getByRole("button", { name: "Import from TikTok" }).click({ timeout: 4000 });
    const sheet = page.getByRole("dialog", { name: "Import from TikTok" });
    await sheet.getByRole("textbox").fill("@test.demo");
    await sheet.getByRole("button", { name: "Find my TikToks" }).click();
    await expect(sheet.getByText("First clip")).toBeVisible();
    await sheet.getByLabel("First clip").uncheck();
    await sheet.getByLabel("Match my name, photo and bio").uncheck();
    await sheet.getByLabel("Who sees these videos").selectOption("followers");
    const starts = async () => (await debug(page)).requests.filter((r) => r.path.endsWith("/start"));
    expect(await starts()).toHaveLength(0);
    await sheet.getByRole("button", { name: "Import 1 video" }).click();
    await expect(sheet.getByText("1 posted")).toBeVisible();
    expect((await starts()).map((r) => r.body)).toEqual([{ source_video_ids: ["2"], use_profile: false, audience: "followers" }]);
    await sheet.getByRole("button", { name: "Remove imported posts" }).click();
    await sheet.getByRole("button", { name: "Remove 1 post" }).click();
    await expect(sheet.getByText("Removed 1 post")).toBeVisible();
});

test("TikTok import on a private profile never offers Everyone or starts on dismiss", async ({ page }) => {
    await signIn(page, "foryou=1&fysetup=private", IMPORT);
    await openMine(page);
    await mine(page).getByRole("button", { name: "Import from TikTok" }).click({ timeout: 4000 });
    const sheet = page.getByRole("dialog", { name: "Import from TikTok" });
    await sheet.getByRole("textbox").fill("@test.demo");
    await sheet.getByRole("button", { name: "Find my TikToks" }).click();
    await expect(sheet.getByText("First clip")).toBeVisible();
    await expect(sheet.locator("option[value=everyone]")).toHaveCount(0);
    await sheet.getByRole("button", { name: "Close" }).click();
    expect((await debug(page)).requests.some((r) => r.path.endsWith("/start"))).toBe(false);
});

test("production config unlocks Search and watch history without local preview switches", async ({ page }) => {
    await signIn(page, "foryou=1", { ...SAVES, for_you_watch_history_enabled: true });
    await page.locator("[data-fy-discover]").click({ timeout: 4000 });
    const screen = page.locator(".fy-discover-screen:not(.hidden)");
    await expect(screen).toBeVisible();
    await screen.locator("[data-fy-close]").first().click({ timeout: 3000 });
    await page.getByRole("button", { name: "Profile", exact: true }).click();
    await page.locator("[data-profile-settings]").click();
    await page.locator("[data-fy-watch-history]").click({ timeout: 4000 });
    await expect(page.locator(".fy-watch-screen:not(.hidden)")).toBeVisible();
});

test("a changed For You profile cancels TikTok posting before start", async ({ page }) => {
    await page.goto("/app/?demo=1&signin=1");
    await page.evaluate(async (path) => {
        const { importTikTok } = await import(path);
        let checks = 0;
        window.importWrites = [];
        const api = {
            userId: () => "u1",
            profileSelection: async () => ({ identity_id: ++checks === 1 ? "p1" : "p2", for_you_mode: "profile" }),
            request: async (url, opts = {}) => {
                if (url.endsWith("/current")) return null;
                if (opts.method === "POST") window.importWrites.push(url);
                return { import_id: "i1", state: "ready", kind: "videos", can_import: true, preselected_ids: ["v1"],
                    items: [{ state: "listed", caption: "Check destination", source_video_id: "v1" }] };
            },
        };
        void importTikTok({ api, current: () => true, identity: { id: "p1", username: "original", allowed_post_audiences: ["followers"] } });
    }, modulePath("for-you/tiktok-import.js"));
    const dialog = page.getByRole("dialog", { name: "Import from TikTok" });
    await dialog.getByRole("textbox").fill("@test.demo");
    await dialog.getByRole("button", { name: "Find my TikToks" }).click();
    await dialog.getByRole("button", { name: "Import 1 video" }).click();
    await expect(dialog).toHaveCount(0);
    expect(await page.evaluate(() => window.importWrites)).toEqual(["/users/u1/tiktok-imports"]);
});

test("dismissing TikTok without posting preserves the selected Reposts grid", async ({ page }) => {
    await signIn(page, "foryou=1", IMPORT);
    await openMine(page);
    const profile = mine(page);
    const tab = profile.getByRole("tab", { name: "Reposts" });
    await tab.click();
    await expect(profile.locator(".fy-tile")).toHaveCount(4);
    await profile.locator("[data-fy-import]").click();
    const sheet = page.getByRole("dialog", { name: "Import from TikTok" });
    await expect(sheet.getByRole("textbox")).toBeVisible();
    await sheet.getByRole("button", { name: "Cancel" }).click();
    await expect(sheet).toHaveCount(0);
    await expect(tab).toHaveAttribute("aria-selected", "true", { timeout: 2000 });
    await expect(profile.locator(".fy-tile")).toHaveCount(4, { timeout: 2000 });
});

test("TikTok audience and close targets fit a narrow phone", async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 568 });
    await signIn(page, "foryou=1", IMPORT);
    await openMine(page);
    await mine(page).locator("[data-fy-import]").click();
    const sheet = page.getByRole("dialog", { name: "Import from TikTok" });
    await sheet.getByRole("textbox").fill("@test.demo");
    await sheet.getByRole("button", { name: "Find my TikToks" }).click();
    await expect(sheet.getByText("First clip")).toBeVisible();
    for (const control of [sheet.getByRole("combobox"), sheet.getByRole("button", { name: "Close" })]) {
        const rect = await control.boundingBox();
        expect(rect.height).toBeGreaterThanOrEqual(44);
        expect(rect.width).toBeGreaterThanOrEqual(44);
        expect(rect.x + rect.width).toBeLessThanOrEqual(320);
    }
    await sheet.getByRole("button", { name: "Try a different TikTok" }).scrollIntoViewIfNeeded();
    await expect(sheet.getByRole("button", { name: "Close" })).toBeInViewport();
    await expect(sheet).toHaveJSProperty("scrollLeft", 0);
});

test("rapid taps on Import open one sheet and dismiss back to the same profile", async ({ page }) => {
    await signIn(page, "foryou=1", IMPORT);
    await openMine(page);
    await mine(page).locator("[data-fy-import]").evaluate(button => { button.click(); button.click(); });
    await expect(page.locator("dialog.fy-import input[type=text]").first()).toBeVisible();
    await expect(page.locator("dialog.fy-import[open]")).toHaveCount(1, { timeout: 1000 });
    await page.keyboard.press("Escape");
    await expect(page.locator("dialog.fy-import")).toHaveCount(0);
    await expect(mine(page)).toBeVisible();
});

test("TikTok can resume the same profile’s preview in this tab without publishing", async ({ page }) => {
    await signIn(page, "foryou=1", IMPORT);
    await openMine(page);
    const entry = mine(page).locator("[data-fy-import]");
    const sheet = page.getByRole("dialog", { name: "Import from TikTok" });
    await entry.click();
    await expect(sheet.getByRole("button", { name: "Find my TikToks" })).toBeDisabled({ timeout: 1200 });
    await sheet.getByRole("textbox").fill("@test.demo");
    await sheet.getByRole("textbox").press("Enter");
    await sheet.getByLabel("First clip").uncheck();
    await sheet.getByLabel("Match my name, photo and bio").uncheck();
    await sheet.getByLabel("Who sees these videos").selectOption("followers");
    await sheet.getByRole("button", { name: "Close" }).click();
    await entry.click();
    await expect(sheet.getByRole("button", { name: "Import 1 video" })).toBeVisible();
    await expect(sheet.getByLabel("First clip")).not.toBeChecked();
    await expect(sheet.getByLabel("Match my name, photo and bio")).not.toBeChecked();
    await expect(sheet.getByLabel("Who sees these videos")).toHaveValue("followers");
    expect((await debug(page)).requests.some(r => r.path.endsWith("/start"))).toBe(false);
});

test("a tap stays on the profile button when the avatar finishes loading mid-press", async ({ page }) => {
    await signIn(page, "foryou=1", SAVES);
    const avatar = page.locator(".fy-layer .fy-header-profile-photo");
    await avatar.waitFor();
    const box = await avatar.boundingBox();
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await avatar.evaluate(el => el.replaceChildren());
    await page.mouse.up();
    await expect(mine(page).getByRole("button", { name: "Edit profile" })).toBeVisible({ timeout: 2000 });
});

// The real /current response is account-wide, with no destination identity.
async function importFixture(page, scenario) {
    const resumed = ["restart", "lost-stop", "resume", "retired"].includes(scenario);
    await signIn(page, "foryou=1", IMPORT);
    await page.evaluate(async ({ path, scenario, resumed }) => {
        const { importTikTok } = await import(path);
        const job = { import_id: "i1", handle: "test.demo", state: "importing", counts: {}, poll_after_ms: 1500,
            items: [{ state: "queued", source_video_id: "v1", caption: "First clip" }] };
        let selected = "p1", current = resumed, polls = 0;
        window.importHidden = hidden => {
            Object.defineProperty(document, "hidden", { configurable: true, value: hidden });
            document.dispatchEvent(new Event("visibilitychange"));
        };
        window.importRequests = [];
        window.switchElsewhere = () => { selected = "p2"; };
        window.openImport = (id) => {
            selected = id;
            void importTikTok({ api, current: () => scenario !== "retired" || selected === id, identity: { id, username: id, allowed_post_audiences: ["followers"] } });
        };
        const api = {
            userId: () => "u1",
            profileSelection: async () => ({ identity_id: selected, for_you_mode: "profile" }),
            request: async (url, { method = "GET" } = {}) => {
                window.importRequests.push([method, url.split("/tiktok-imports").pop()]);
                if (url.endsWith("/current")) return current ? { ...job } : null;
                if (scenario === "lost-stop") {
                    if (method === "DELETE") {
                        job.state = "cancelled";
                        throw { status: 0 };
                    }
                    return { ...job };
                }
                if (url.endsWith("/undo")) return { ...job, counts: { removed: 1 }, can_undo: false };
                if (method === "POST") {
                    current = true;
                    if (scenario === "busy") throw { status: 409, detail: { code: "tiktok_import_busy", import_id: job.import_id } };
                    return { ...job };
                }
                if (scenario === "busy" && ++polls === 1) throw { status: 503 };
                return { ...job, state: "done", counts: { posted: 1 }, can_undo: true };
            },
        };
        window.finishImport = () => Object.assign(job, { state: "done", counts: { posted: 1 }, can_undo: true });
        if (scenario === "restart") window.finishImport();
        window.openImport("p1");
    }, { path: modulePath("for-you/tiktok-import.js"), scenario, resumed });
    const dialog = page.getByRole("dialog", { name: "Import from TikTok" });
    if (!resumed) {
        await dialog.getByRole("textbox").fill("@test.demo");
        await dialog.getByRole("button", { name: "Find my TikToks" }).click();
    }
    return dialog;
}

test("TikTok keeps another profile’s ongoing and completed imports read-only", async ({ page }) => {
    const sheet = await importFixture(page, "switch");
    await expect(sheet.getByRole("button", { name: "Stop importing" })).toBeVisible();
    await sheet.getByRole("button", { name: "Close" }).click();
    await expect(sheet).toHaveCount(0);
    await page.evaluate(() => window.openImport("p2"));
    await expect(sheet.locator("progress")).toBeVisible();
    await expect(sheet.getByRole("button", { name: "Stop importing" })).toHaveCount(0, { timeout: 600 });
    await page.evaluate(() => window.finishImport());
    await expect(sheet.getByText("1 posted", { exact: true })).toBeVisible();
    await expect(sheet.getByRole("button", { name: "Remove imported posts" })).toHaveCount(0);
    await sheet.getByRole("button", { name: "Close" }).click();
    await expect(sheet).toHaveCount(0);
    await page.evaluate(() => window.openImport("p1"));
    await expect(sheet.getByRole("button", { name: "Remove imported posts" })).toBeVisible();
    expect(await page.evaluate(() => window.importRequests.filter(([method]) => method !== "GET"))).toEqual([["POST", ""]]);
});

test("TikTok reopens a busy import, retries a failed status read and never repeats the write", async ({ page }) => {
    const sheet = await importFixture(page, "busy");
    await expect(sheet.locator("progress")).toBeVisible();
    await expect(sheet.getByText("1 posted", { exact: true })).toBeVisible({ timeout: 8000 });
    expect(await page.evaluate(() => window.importRequests)).toEqual([
        ["GET", "/current"], ["POST", ""], ["GET", "/current"], ["GET", "/i1"], ["GET", "/i1"],
    ]);
});

test("TikTok warns about the destination before undoing an account-wide import after restart", async ({ page }) => {
    const sheet = await importFixture(page, "restart");
    await sheet.getByRole("button", { name: "Remove imported posts" }).click();
    await expect(sheet).toContainText("@test.demo");
    await expect(sheet).toContainText("another For You profile");
    for (const [width, colorScheme] of [[320, "dark"], [390, "light"]]) {
        await page.setViewportSize({ width, height: width === 320 ? 568 : 844 });
        await page.emulateMedia({ colorScheme });
        await expect(sheet.getByRole("button", { name: "Remove 1 post" })).toBeInViewport();
        await page.screenshot({ path: test.info().outputPath(`fy-import-warning-${width}-${colorScheme}.png`), scale: "css", animations: "disabled" });
    }
    expect(await page.evaluate(() => window.importRequests)).toEqual([["GET", "/current"]]);
    await sheet.getByRole("button", { name: "Remove 1 post" }).click();
    await expect(sheet.getByText("Removed 1 post")).toBeVisible();
    expect(await page.evaluate(() => window.importRequests.at(-1))).toEqual(["POST", "/i1/undo"]);
});

test("TikTok rechecks the active profile before stopping an import", async ({ page }) => {
    const sheet = await importFixture(page, "switch");
    await sheet.getByRole("button", { name: "Stop importing" }).click();
    await page.evaluate(() => window.switchElsewhere());
    await sheet.getByRole("button", { name: "Stop", exact: true }).click();
    await expect(sheet).toHaveCount(0);
    expect(await page.evaluate(() => window.importRequests.some(([method]) => method === "DELETE"))).toBe(false);
});

test("TikTok reads status after a lost Stop reply without repeating the cancellation", async ({ page }, info) => {
    await page.clock.install();
    const sheet = await importFixture(page, "lost-stop");
    await sheet.getByRole("button", { name: "Stop importing" }).click();
    await sheet.getByRole("button", { name: "Stop", exact: true }).click();
    await expect(sheet.getByRole("status")).toContainText("Couldn’t load your import.");
    await page.evaluate(() => importHidden(true));
    await page.clock.fastForward(5000);
    expect(await page.evaluate(() => importRequests)).toEqual([["GET", "/current"], ["DELETE", "/i1"]]);
    await page.evaluate(() => importHidden(false));
    await page.clock.fastForward(100);
    await expect(sheet).toContainText("Import stopped.", { timeout: 1300 });
    for (const [colorScheme, width] of [["dark", 320], ["light", 390]]) {
        await page.emulateMedia({ colorScheme });
        await page.setViewportSize({ width, height: width === 320 ? 568 : 844 });
        await page.screenshot({ path: info.outputPath("stop-" + colorScheme + ".png"), scale: "css", animations: "disabled" });
    }
    await page.clock.fastForward(5000);
    expect(await page.evaluate(() => importRequests)).toEqual([["GET", "/current"], ["DELETE", "/i1"], ["GET", "/i1"]]);
});

for (const scenario of ["resume", "retired"]) test("TikTok status on return · " + scenario, async ({ page }) => {
    await page.clock.install();
    const sheet = await importFixture(page, scenario);
    await expect(sheet.locator("progress")).toBeVisible();
    await page.evaluate(() => importHidden(true));
    await page.clock.fastForward(5000);
    expect(await page.evaluate(() => importRequests)).toEqual([["GET", "/current"]]);
    await page.evaluate(retired => {
        if (retired) switchElsewhere();
        importHidden(false);
        importHidden(false);
    }, scenario === "retired");
    await page.clock.fastForward(100);
    if (scenario === "retired") {
        await expect(sheet).toHaveCount(0);
        expect(await page.evaluate(() => importRequests)).toEqual([["GET", "/current"]]);
    } else {
        await expect(sheet.getByText("1 posted", { exact: true })).toBeVisible();
        expect(await page.evaluate(() => importRequests)).toEqual([["GET", "/current"], ["GET", "/i1"]]);
    }
});

test("TikTok returning during Stop confirmation leaves the decision to the user", async ({ page }) => {
    await page.clock.install();
    const sheet = await importFixture(page, "resume");
    await sheet.getByRole("button", { name: "Stop importing" }).click();
    await page.evaluate(() => importHidden(true));
    await page.clock.fastForward(5000);
    await page.evaluate(() => importHidden(false));
    await page.clock.fastForward(5000);
    await expect(sheet).toContainText("Stop importing?");
    expect(await page.evaluate(() => importRequests)).toEqual([["GET", "/current"]]);
    await sheet.getByRole("button", { name: "Cancel", exact: true }).click();
    await page.evaluate(() => { importHidden(true); importHidden(false); });
    await page.clock.fastForward(200);
    expect(await page.evaluate(() => importRequests)).toEqual([["GET", "/current"]]);
    await page.clock.fastForward(1500);
    await expect(sheet.getByText("1 posted", { exact: true })).toBeVisible();
    expect(await page.evaluate(() => importRequests)).toEqual([["GET", "/current"], ["GET", "/i1"]]);
});
