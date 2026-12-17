import { expect, test } from "@playwright/test";
import { modulePath } from "./fixtures/app-modules.js";

// For You on the localhost demo (app/for-you/demo.js answers the contract's
// routes). The demo's signed-in hook, window.__validForYou, exposes what was
// requested and sent.

async function signIn(page, query = "foryou=1") {
    await page.goto(`/app/?demo=1&signin=1&recap=off&tab=feed&${query}`);
    const dialog = page.locator("#signInDialog[open]");
    await page.waitForTimeout(300);
    await ((await dialog.count()) ? dialog : page).getByRole("button", { name: /^sign in$/i }).first().click();
}

async function openForYou(page, query) {
    await signIn(page, query);
    await expect(page.locator(".fy-page").first()).toBeVisible({ timeout: 20_000 });
}

const debug = (page) => page.evaluate(() => window.__validForYou.debug());
const flush = (page) => page.evaluate(() => window.__validForYou.flush());
const currentId = async (page) => (await debug(page)).current;
const pageOf = (page, id) => page.locator(`[data-fy-page="${id}"]`);

async function swipeTo(page, index) {
    await page.locator("[data-fy-pager]").evaluate((pager, at) => pager.scrollTo({ top: pager.clientHeight * at, behavior: "instant" }), index);
    await expect.poll(async () => (await debug(page)).posts.indexOf(await currentId(page))).toBe(index);
}

// /config decides (not the local-host ?foryou flag): patch the demo's /config
// before signing in. Works on the unbundled sources and on the release bundle.
async function signInWithConfig(page, config) {
    await page.goto(`/app/?demo=1&signin=1&recap=off&tab=feed`);
    await page.evaluate(async ({ demoModule, extra }) => {
        const { DemoAPI } = await import(demoModule);
        const getConfig = DemoAPI.prototype.getConfig;
        DemoAPI.prototype.getConfig = async function (...args) { return Object.assign(await getConfig.apply(this, args), extra); };
    }, { demoModule: modulePath("demo-api.js"), extra: config });
    const dialog = page.locator("#signInDialog[open]");
    await page.waitForTimeout(300);
    await ((await dialog.count()) ? dialog : page).getByRole("button", { name: /^sign in$/i }).first().click();
}

const setHidden = (page, hidden) => page.evaluate((value) => {
    Object.defineProperty(document, "hidden", { configurable: true, get: () => value });
    Object.defineProperty(document, "visibilityState", { configurable: true, get: () => (value ? "hidden" : "visible") });
    document.dispatchEvent(new Event("visibilitychange"));
}, hidden);

for (const [label, config] of [
    ["absent", {}],
    ["false", { enable_web_for_you: false, for_you_enabled: true }],
    ["on without For You itself", { enable_web_for_you: true, for_you_enabled: false }],
]) {
    test(`off (/config ${label}): the app is as before: no For You code, stylesheet, element or request`, async ({ page }) => {
        // Everything For You is in its own lazy files (app/for-you/ unbundled; its
        // chunks and for-you-styles-*.css in the bundle): none may be fetched.
        const forYouFiles = new Set([modulePath("for-you/index.js"), modulePath("for-you/controller.js"), modulePath("for-you/demo.js")]);
        const fetched = [];
        page.on("request", (request) => {
            const { pathname } = new URL(request.url());
            if (pathname.includes("/for-you") || forYouFiles.has(pathname)) fetched.push(pathname);
        });
        await signInWithConfig(page, config);
        await expect(page.locator("#feedList")).toBeVisible({ timeout: 20_000 });
        // Every place that would start it: other tabs, back to Feed, the app hidden and back.
        await page.getByRole("button", { name: "Play", exact: true }).click();
        await page.getByRole("button", { name: "Feed", exact: true }).click();
        await setHidden(page, true);
        await setHidden(page, false);
        await page.waitForTimeout(800);
        expect(fetched).toEqual([]);
        expect(await page.evaluate(() => ({
            hook: typeof window.__validForYou,
            styles: document.querySelectorAll("link[data-for-you-styles]").length,
            elements: document.querySelectorAll(".fy-switch-host, .fy-layer, [class^=fy-], [class*=' fy-']").length,
            bodyClasses: [...document.body.classList].filter((name) => name.startsWith("fy-")),
        }))).toEqual({ hook: "undefined", styles: 0, elements: 0, bodyClasses: [] });
    });
}

test("on (/config enable_web_for_you and for_you_enabled, no local flag): For You opens in the Feed tab", async ({ page }) => {
    await signInWithConfig(page, { enable_web_for_you: true, for_you_enabled: true });
    await expect(page.locator(".fy-page").first()).toBeVisible({ timeout: 20_000 });
    await expect(page.locator(".fy-layer [data-fy-mode=for-you]")).toHaveAttribute("aria-pressed", "true");
});

test("the feed pages in, plays with sound as on the iPhone, and every call carries the web version", async ({ page }) => {
    await openForYou(page);
    await expect(page.locator(".fy-layer [data-fy-mode=for-you]")).toHaveAttribute("aria-pressed", "true");
    await expect.poll(async () => page.locator("video.fy-video").first().evaluate((video) => !video.paused && !video.muted)).toBe(true);
    await expect(page.locator(".fy-sound-hint:visible")).toHaveCount(0);
    // At most three video elements, however far the viewer goes.
    await swipeTo(page, 3);
    await expect.poll(async () => (await debug(page)).posts.length).toBe(12);
    expect(await page.locator("video").count()).toBeLessThanOrEqual(3);
    const { requests } = await debug(page);
    const pages = requests.filter((request) => request.path.includes("/for-you?"));
    expect(pages[0].path).toContain("ring=for_you");
    expect(pages[0].path).toContain("entry=feed");
    expect(pages[1].path).toContain("cursor=6");
    expect(pages[1].path).not.toContain("entry=");
    expect(requests.every((request) => /^web-v\d+$/.test(request.version))).toBe(true);
});

test("a tap pauses a playing video and a second tap plays it", async ({ page }) => {
    await openForYou(page);
    const tap = page.locator(".fy-page [data-fy-tap]").first();
    await expect.poll(async () => page.locator("video.fy-video").first().evaluate((video) => !video.paused && !video.muted)).toBe(true);
    await tap.click();
    await expect.poll(async () => page.locator("video.fy-video").first().evaluate((video) => video.paused)).toBe(true);
    await expect(page.locator(".fy-page [data-fy-paused]").first()).toBeVisible();
    await page.waitForTimeout(450);
    await tap.click();
    await expect.poll(async () => page.locator("video.fy-video").first().evaluate((video) => !video.paused)).toBe(true);
});

test("when the browser refuses sound, posts play muted with the iPhone's line, and a tap brings the sound", async ({ page }) => {
    // The browser's autoplay rule: the first unmuted play() is refused.
    await page.addInitScript(() => {
        const play = HTMLMediaElement.prototype.play;
        let refused = false;
        HTMLMediaElement.prototype.play = function (...args) {
            if (!this.muted && !refused && this.classList.contains("fy-video")) {
                refused = true;
                return Promise.reject(new DOMException("play() needs a user gesture", "NotAllowedError"));
            }
            return play.apply(this, args);
        };
    });
    await openForYou(page);
    await expect.poll(async () => page.locator("video.fy-video").first().evaluate((video) => !video.paused && video.muted)).toBe(true);
    const line = page.locator(".fy-page").first().getByText("Sound couldn't play. Tap to retry");
    await expect(line).toBeVisible();
    expect((await debug(page)).soundOn).toBe(false);
    await page.locator(".fy-page [data-fy-tap]").first().click();
    await expect.poll(async () => page.locator("video.fy-video").first().evaluate((video) => !video.paused && !video.muted)).toBe(true);
    await expect(line).toBeHidden();
});

test("like: PUT, then a like event once the server agrees; unlike: DELETE and no event", async ({ page }) => {
    await openForYou(page);
    const id = await currentId(page);
    const like = pageOf(page, id).locator("[data-fy-action=like]");
    await like.click();
    await expect(pageOf(page, id).locator("[data-fy-action=like]")).toHaveAttribute("aria-pressed", "true");
    await expect.poll(async () => (await debug(page)).sent.filter((event) => event.type === "like").length).toBe(1);
    await pageOf(page, id).locator("[data-fy-action=like]").click();
    await expect(pageOf(page, id).locator("[data-fy-action=like]")).toHaveAttribute("aria-pressed", "false");
    await page.waitForTimeout(300);
    const { requests, sent } = await debug(page);
    expect(requests.filter((request) => request.path.endsWith(`/posts/${id}/like`)).map((request) => request.method)).toEqual(["PUT", "DELETE"]);
    expect(sent.filter((event) => event.type === "like")).toHaveLength(1);
    expect(sent.find((event) => event.type === "like").impression_token).toBe("demo-token-1");
});

test("Not interested removes the post at once and tells the server", async ({ page }) => {
    await openForYou(page);
    const id = await currentId(page);
    await pageOf(page, id).locator("[data-fy-action=share]").click();
    await page.getByRole("button", { name: "Not interested" }).click();
    await expect(pageOf(page, id)).toHaveCount(0);
    expect((await debug(page)).posts).not.toContain(id);
    await expect.poll(async () => (await debug(page)).sent.some((event) => event.type === "not_interested" && event.post_id === id)).toBe(true);
    await expect.poll(async () => currentId(page)).not.toBe(id);
});

test("report: the iPhone's reasons, the reason sent, the post gone, then thanks", async ({ page }) => {
    await openForYou(page);
    const id = await currentId(page);
    await pageOf(page, id).locator("[data-fy-action=share]").click();
    await page.getByRole("button", { name: "Report" }).click();
    const sheet = page.getByRole("dialog", { name: "Report this post" });
    await expect(sheet.getByText("What's going on?")).toBeVisible();
    await expect(sheet.locator("[data-fy-reason]")).toHaveCount(9);
    await sheet.getByRole("button", { name: "Something else" }).click();
    await sheet.getByRole("textbox").fill("  spammy links  ");
    await sheet.getByRole("button", { name: "Send report" }).click();
    await expect(page.getByRole("heading", { name: "Thanks. We'll review it." })).toBeVisible();
    await expect(pageOf(page, id)).toHaveCount(0);
    const report = (await debug(page)).requests.find((request) => request.path.endsWith(`/posts/${id}/reports`));
    expect(report.body).toEqual({ reason: "other", details: "spammy links" });
});

test("blocking a For You profile drops all its posts at once", async ({ page }) => {
    await openForYou(page);
    await swipeTo(page, 3);
    await expect.poll(async () => (await debug(page)).posts.length).toBe(12);
    const id = await currentId(page);
    const before = await debug(page);
    const owner = before.owners[before.posts.indexOf(id)];
    const theirs = before.posts.filter((_, index) => before.owners[index] === owner);
    expect(theirs.length).toBeGreaterThan(1);
    await pageOf(page, id).locator(".fy-avatar-button").click();
    const profile = page.locator(".fy-profile-screen:not(.hidden)");
    await expect(profile.locator(".fy-tile").first()).toBeVisible();
    await profile.locator("[data-fy-profile-menu]").click();
    await page.getByRole("button", { name: "Block" }).click();
    await expect(page.getByRole("heading", { name: "Block their For You profiles?" })).toBeVisible();
    await page.locator(".ui-sheet-confirm").click();
    await expect(profile).toHaveCount(0);
    const after = await debug(page);
    expect(after.owners).not.toContain(owner);
    for (const gone of theirs) await expect(pageOf(page, gone)).toHaveCount(0);
    const block = after.requests.find((request) => request.method === "PUT" && request.path.endsWith(`/posting-identities/${owner}/block`));
    expect(block.body).toEqual({ source_post_id: id });
});

test("follow from the rail follows as the selected For You profile", async ({ page }) => {
    await openForYou(page);
    const id = await currentId(page);
    await pageOf(page, id).locator("[data-fy-action=follow]").click();
    await expect(pageOf(page, id).locator("[data-fy-action=follow]")).toHaveCount(0);
    const follow = (await debug(page)).requests.find((request) => request.method === "PUT" && request.path.endsWith("/follow"));
    expect(follow.body).toEqual({ follower_identity_id: "d4000000-0000-4000-8000-000000000001", source_post_id: id });
});

test("no For You profile: no Follow anywhere, and nothing makes one", async ({ page }) => {
    await openForYou(page, "foryou=noprofile");
    const id = await currentId(page);
    await expect(pageOf(page, id).locator("[data-fy-action=like]")).toBeEnabled();
    await expect(page.locator("[data-fy-action=follow]")).toHaveCount(0);
    await pageOf(page, id).locator(".fy-avatar-button").click();
    const profile = page.locator(".fy-profile-screen:not(.hidden)");
    await expect(profile.locator(".fy-tile").first()).toBeVisible();
    await expect(profile.locator("[data-fy-follow-action]")).toHaveCount(0);
    const paths = (await debug(page)).requests.map((request) => request.path);
    expect(paths.some((path) => path.includes("/for-you-profiles"))).toBe(false);
    expect(paths.some((path) => path.endsWith("/follow"))).toBe(false);
});

test("events: honest watch time, a final checkpoint on swipe, and none while the tab is hidden", async ({ page }) => {
    await openForYou(page);
    const first = await currentId(page);
    await page.waitForTimeout(1500);
    // The tab hides: the showing ends with left_app and nothing more is counted.
    await page.evaluate(() => {
        Object.defineProperty(document, "hidden", { configurable: true, get: () => true });
        Object.defineProperty(document, "visibilityState", { configurable: true, get: () => "hidden" });
        document.dispatchEvent(new Event("visibilitychange"));
    });
    await expect.poll(async () => page.locator("video.fy-video").first().evaluate((video) => video.paused)).toBe(true);
    await page.waitForTimeout(1500);
    await expect.poll(async () => (await debug(page)).sent.some((event) => event.post_id === first && event.left_app === true)).toBe(true);
    const hidden = (await debug(page)).sent.find((event) => event.post_id === first && event.left_app);
    expect(hidden.ended).toBe(true);
    expect(hidden.watch_ms).toBeGreaterThan(500);
    expect(hidden.watch_ms).toBeLessThan(2600);
    expect(hidden.sound_on).toBe(true);
    expect(hidden.rendition).toMatch(/^(480p|720p)$/);
    expect(hidden.first_frame_ms).toBeGreaterThanOrEqual(0);
    expect(hidden.visit_position).toBe(1);
    expect(hidden.visit_entry).toBe("feed");
    // Back: a new showing of the same post continues its sequence.
    await page.evaluate(() => {
        Object.defineProperty(document, "hidden", { configurable: true, get: () => false });
        Object.defineProperty(document, "visibilityState", { configurable: true, get: () => "visible" });
        document.dispatchEvent(new Event("visibilitychange"));
    });
    await page.waitForTimeout(800);
    await swipeTo(page, 1);
    await flush(page);
    await expect.poll(async () => (await debug(page)).sent.filter((event) => event.post_id === first && event.type === "playback").length).toBe(2);
    const events = (await debug(page)).sent.filter((event) => event.post_id === first && event.type === "playback");
    expect(events[1].sequence).toBeGreaterThan(events[0].sequence);
    expect(events[1].watch_ms).toBeGreaterThanOrEqual(events[0].watch_ms);
    expect(events[1].ended).toBe(true);
    expect(events[1].left_app).toBeUndefined();
});

test("comments are read-only, with the iPhone's title and refusal", async ({ page }) => {
    await openForYou(page);
    const id = await currentId(page);
    await pageOf(page, id).locator("[data-fy-action=comments]").click();
    const sheet = page.getByRole("dialog", { name: "Comments" });
    await expect(sheet.getByRole("heading", { name: "2 comments" })).toBeVisible();
    await expect(sheet.locator("textarea, input")).toHaveCount(0);
    await sheet.getByRole("button", { name: "Close comments" }).click();
    await expect(sheet).toHaveCount(0);
    await expect.poll(async () => page.locator("video.fy-video").first().evaluate((video) => !video.paused)).toBe(true);
});

test("watch-only accounts see the iPhone's line and can't like", async ({ page }) => {
    await openForYou(page, "foryou=watch");
    const id = await currentId(page);
    await expect(pageOf(page, id).getByText("Your account can watch For You. Liking, commenting and following aren’t available.")).toBeVisible();
    await expect(pageOf(page, id).locator("[data-fy-action=like]")).toBeDisabled();
});

test("the server's off answers hide For You and leave the Feed", async ({ page }) => {
    for (const state of ["off", "webOff"]) {
        await signIn(page, `foryou=${state}`);
        await expect(page.locator("#feedList")).toBeVisible({ timeout: 20_000 });
        await expect(page.locator(".fy-layer")).toBeHidden();
        await expect(page.locator(".fy-switch-host")).toHaveCount(0);
    }
});

test("a tab left open when the switch goes off stops cleanly: no error, no retries", async ({ page }) => {
    const pageReads = async () => (await debug(page)).requests.filter((request) => request.path.includes("/for-you?")).length;
    // The next page (a swipe near the end) is answered 404 for_you_web_off.
    await openForYou(page);
    await page.evaluate(() => window.__validForYou.switchOff());
    await page.locator("[data-fy-pager]").evaluate((pager) => pager.scrollTo({ top: pager.clientHeight * 3, behavior: "instant" }));
    await expect(page.locator(".fy-layer")).toBeHidden();
    await expect(page.locator(".fy-switch-host")).toHaveCount(0);
    await expect(page.locator("#feedList")).toBeVisible();
    await expect.poll(async () => page.locator("video.fy-video").first().evaluate((video) => video.paused)).toBe(true);
    const reads = await pageReads();
    await page.getByRole("button", { name: "Play", exact: true }).click();
    await page.getByRole("button", { name: "Feed", exact: true }).click();
    await setHidden(page, true);
    await setHidden(page, false);
    await page.waitForTimeout(2500);
    expect(await pageReads()).toBe(reads);
    await expect(page.locator(".fy-layer")).toBeHidden();
    await expect(page.locator(".fy-switch-host")).toHaveCount(0);
    await expect(page.locator(".fy-state-host")).toHaveText("");

    // A profile opened after the switch went off: the profile closes and For You goes.
    await openForYou(page);
    await page.evaluate(() => window.__validForYou.switchOff());
    await pageOf(page, await currentId(page)).locator(".fy-avatar-button").click();
    await expect(page.locator(".fy-layer")).toBeHidden();
    await expect(page.locator(".fy-profile-screen:not(.hidden)")).toHaveCount(0);
    await expect(page.locator(".fy-switch-host")).toHaveCount(0);
});

test("empty and failed states use the iPhone's words", async ({ page }) => {
    await signIn(page, "foryou=empty");
    await expect(page.getByRole("heading", { name: "Nothing here yet" })).toBeVisible({ timeout: 20_000 });
    await expect(page.getByText("Be the first to post a video or photo.")).toBeVisible();
    await signIn(page, "foryou=fail");
    await expect(page.getByRole("heading", { name: "Couldn't load For You" })).toBeVisible({ timeout: 20_000 });
    await page.getByRole("button", { name: "Try again" }).click();
    await expect(page.locator(".fy-page").first()).toBeVisible();
});

test("the For You / Feed switch goes back to the Feed and remembers it", async ({ page }) => {
    await openForYou(page);
    await page.locator(".fy-layer [data-fy-mode=feed]").click();
    await expect(page.locator(".fy-layer")).toBeHidden();
    await expect.poll(async () => page.locator("video.fy-video").first().evaluate((video) => video.paused)).toBe(true);
    await expect(page.locator(".fy-switch-host [data-fy-mode=feed]")).toHaveAttribute("aria-pressed", "true");
    await page.locator(".fy-switch-host [data-fy-mode=for-you]").click();
    await expect(page.locator(".fy-layer")).toBeVisible();
});
