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
    expect(report.path).toContain(`/posting-identities/a1000000-0000-4000-8000-000000000002/posts/${id}/reports`);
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

test("no For You profile: Follow is offered, and nothing makes a profile until setup (for-you-setup.spec.js)", async ({ page }) => {
    await openForYou(page, "foryou=noprofile");
    const id = await currentId(page);
    await expect(pageOf(page, id).locator("[data-fy-action=like]")).toBeEnabled();
    await expect(page.locator("[data-fy-action=follow]").first()).toBeVisible();
    await pageOf(page, id).locator(".fy-avatar-button").click();
    const profile = page.locator(".fy-profile-screen:not(.hidden)");
    await expect(profile.locator(".fy-tile").first()).toBeVisible();
    await expect(profile.locator("[data-fy-follow-action=follow]")).toBeVisible();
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

test("comments open with the iPhone's title; ✕ closes them and the post plays on (flows: for-you-comments.spec.js)", async ({ page }) => {
    await openForYou(page);
    const id = await currentId(page);
    await pageOf(page, id).locator("[data-fy-action=comments]").click();
    const sheet = page.getByRole("dialog", { name: "2 comments" });
    await expect(sheet.getByRole("heading", { name: "2 comments" })).toBeVisible();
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

test("a failing next page is asked for once, then not again until Try again (no request loop)", async ({ page }) => {
    await openForYou(page, "foryou=failmore");
    const nextPages = async () => (await debug(page)).requests.filter((request) => /\/for-you\?.*cursor=/.test(request.path)).length;
    await swipeTo(page, 3);
    await expect.poll(nextPages).toBe(1);
    // The end of the list is reached again and again: no new request (Retry-After is 30 s).
    await page.waitForTimeout(2000);
    for (const at of [2, 3, 2, 3]) {
        await page.locator("[data-fy-pager]").evaluate((pager, index) => pager.scrollTo({ top: pager.clientHeight * index, behavior: "instant" }), at);
        await page.waitForTimeout(300);
    }
    expect(await nextPages()).toBe(1);
    // Try again on the end page asks once more.
    await page.locator("[data-fy-pager]").evaluate((pager) => pager.scrollTo({ top: pager.scrollHeight, behavior: "instant" }));
    await page.locator("[data-fy-action=more-posts]").click();
    await expect.poll(nextPages).toBe(2);
    await page.waitForTimeout(1000);
    expect(await nextPages()).toBe(2);
});

/** Signs the demo out in place (the session-expiry path) and in again as another account. */
async function switchAccount(page, between = async () => {}) {
    await page.evaluate(async (demoModule) => {
        const { DemoAPI } = await import(demoModule);
        const login = DemoAPI.prototype.demoLogin;
        DemoAPI.prototype.demoLogin = async function (...args) {
            const answer = await login.apply(this, args);
            return { ...answer, user: { ...answer.user, id: "demo-user-b" } };
        };
        window.__workerMessages = [];
        const controller = navigator.serviceWorker?.controller;
        if (controller) {
            const post = controller.postMessage.bind(controller);
            controller.postMessage = (message, ...rest) => { window.__workerMessages.push(message?.type); return post(message, ...rest); };
        }
        window.dispatchEvent(new Event("valid:session-expired"));
    }, modulePath("demo-api.js"));
    await between();
    const dialog = page.locator("#signInDialog[open]");
    await page.waitForTimeout(300);
    await ((await dialog.count()) ? dialog : page).getByRole("button", { name: /^sign in$/i }).first().click();
}

test("after a sign-out, a page read for the account that left never reaches the next account", async ({ page }) => {
    await openForYou(page, "foryou=1&foryoudelay=1200");
    await expect.poll(async () => (await debug(page)).posts.length).toBe(6);
    // The next page is on its way when the session expires.
    await page.locator("[data-fy-pager]").evaluate((pager) => pager.scrollTo({ top: pager.clientHeight * 3, behavior: "instant" }));
    await expect.poll(async () => (await debug(page)).requests.filter((request) => request.path.includes("cursor=6")).length).toBe(1);
    await switchAccount(page, async () => {
        // Signed out, A's page answer lands: none of it is kept.
        await page.waitForTimeout(2000);
        expect((await debug(page)).posts).toEqual([]);
    });
    await expect(page.locator(".fy-page").first()).toBeVisible({ timeout: 20_000 });
    await page.waitForTimeout(2500);
    const { posts, requests } = await debug(page);
    // B has only the first page B asked for (A's second page was dropped).
    expect(posts.length).toBe(6);
    expect(requests.filter((request) => request.path.startsWith("/users/demo-user-b/for-you?")).length).toBeGreaterThanOrEqual(1);
    // The worker was told to forget the key, and was handed none for A after that.
    const messages = await page.evaluate(() => window.__workerMessages);
    if (messages.length) {
        expect(messages).toContain("VALID_CLEAR_MEDIA_KEYS");
        expect(messages.slice(messages.indexOf("VALID_CLEAR_MEDIA_KEYS")).filter((type) => type === "VALID_MEDIA_KEY")).toEqual([]);
    }
});

test("queued events leave with their account: nothing stored, nothing sent under the next one", async ({ page }) => {
    await openForYou(page);
    await page.waitForTimeout(1200);
    await swipeTo(page, 1);
    await expect.poll(async () => (await debug(page)).pending.length).toBeGreaterThan(0);
    const queuedTokens = (await debug(page)).pending.map((event) => event.impression_token);
    await page.waitForTimeout(400);
    expect(await page.evaluate(() => Object.keys(localStorage).filter((key) => key.startsWith("valid:forYou.outbox.")).length)).toBeGreaterThan(0);
    await switchAccount(page);
    await expect(page.locator(".fy-page").first()).toBeVisible({ timeout: 20_000 });
    expect(await page.evaluate(() => Object.keys(localStorage).filter((key) => key === "valid:forYou.outbox.demo-user"))).toEqual([]);
    await swipeTo(page, 1);
    await flush(page);
    const { requests, sent } = await debug(page);
    const afterSwitch = requests.slice(requests.findIndex((request) => request.path.startsWith("/users/demo-user-b/")));
    expect(afterSwitch.filter((request) => request.path.startsWith("/users/demo-user/")).length).toBe(0);
    // A's queued showings were never sent (the demo token is per post; B's own are new showings).
    const bSent = afterSwitch.filter((request) => request.path.endsWith("/post-events")).flatMap((request) => request.body?.events || []);
    expect(bSent.every((event) => !queuedTokens.includes(event.impression_token) || event.sequence === 1)).toBe(true);
    expect(sent.length).toBe(bSent.length);
});

test("blocks are shared with the app both ways", async ({ page }) => {
    await openForYou(page);
    const mainOwner = "b2000000-0000-4000-8000-000000000001";
    await expect.poll(async () => (await debug(page)).owners.includes(mainOwner)).toBe(true);
    // A person blocked elsewhere in the app (api.js announces it): their posts leave For You at once.
    await page.evaluate((personId) => window.dispatchEvent(new CustomEvent("valid:block-change", { detail: { viewerId: "demo-user", personId, blocked: true } })), mainOwner);
    await expect.poll(async () => (await debug(page)).owners.includes(mainOwner)).toBe(false);
    // Another account's block (a late answer after a sign-out) changes nothing.
    const before = (await debug(page)).posts.length;
    await page.evaluate(() => window.dispatchEvent(new CustomEvent("valid:block-change", { detail: { viewerId: "someone-else", personId: "a1000000-0000-4000-8000-000000000001", blocked: true } })));
    expect((await debug(page)).posts.length).toBe(before);
});

test("a block made in For You tells the rest of the app", async ({ page }) => {
    await openForYou(page, "foryou=1");
    const mainOwner = "b2000000-0000-4000-8000-000000000001";
    await page.evaluate(() => { window.__blocks = []; window.addEventListener("valid:block-change", (event) => window.__blocks.push(event.detail)); });
    const index = (await debug(page)).owners.indexOf(mainOwner);
    await swipeTo(page, index);
    const id = await currentId(page);
    await pageOf(page, id).locator("[data-fy-action=share]").click();
    await page.getByRole("button", { name: "Report" }).click();
    await page.getByRole("button", { name: "Bullying or harassment" }).click();
    await page.getByRole("button", { name: /^Block / }).click();
    await page.getByRole("button", { name: "Block", exact: true }).click();
    await expect.poll(async () => page.evaluate(() => window.__blocks)).toEqual([{ viewerId: "demo-user", personId: mainOwner, blocked: true }]);
    await expect.poll(async () => (await debug(page)).owners.includes(mainOwner)).toBe(false);
});

test("at a sign-in, For You waits for the new account's own /config (never the last account's)", async ({ page }) => {
    await signInWithConfig(page, { enable_web_for_you: true, for_you_enabled: true });
    await expect(page.locator(".fy-page").first()).toBeVisible({ timeout: 20_000 });
    // The next account is not in the rollout: its /config says off.
    await page.evaluate(async (demoModule) => {
        const { DemoAPI } = await import(demoModule);
        const getConfig = DemoAPI.prototype.getConfig;
        DemoAPI.prototype.getConfig = async function (...args) { return Object.assign(await getConfig.apply(this, args), { enable_web_for_you: false }); };
    }, modulePath("demo-api.js"));
    await switchAccount(page);
    await expect(page.locator("#feedList")).toBeVisible({ timeout: 20_000 });
    await page.waitForTimeout(1500);
    const { requests } = await debug(page);
    expect(requests.filter((request) => request.path.startsWith("/users/demo-user-b/")).map((request) => request.path)).toEqual([]);
    await expect(page.locator(".fy-switch-host")).toHaveCount(0);
});

test("Log out with events queued: nothing of the account stays in storage, nothing is sent without it", async ({ page }) => {
    await openForYou(page);
    await page.waitForTimeout(1200);
    await swipeTo(page, 1);
    await expect.poll(async () => (await debug(page)).pending.length).toBeGreaterThan(0);
    await expect.poll(() => page.evaluate(() => Object.keys(localStorage).filter((key) => key.startsWith("valid:forYou.outbox.")).length)).toBeGreaterThan(0);
    // What For You sends from the moment Log out is tapped, read as the page leaves.
    await page.evaluate(() => {
        const sentBefore = window.__validForYou.debug().requests.filter((request) => request.path.endsWith("/post-events")).length;
        addEventListener("pagehide", () => {
            const sentAfter = window.__validForYou.debug().requests.filter((request) => request.path.endsWith("/post-events")).length;
            sessionStorage.setItem("fy-test-events-at-logout", String(sentAfter - sentBefore));
        });
    });
    await page.getByRole("button", { name: "Profile", exact: true }).click();
    await page.locator("[data-profile-settings]").click();
    await page.locator("#profileSignOutButton").click();
    const sheet = page.getByRole("button", { name: "Sign Out Anyway" });
    if (await sheet.isVisible().catch(() => false)) await sheet.click();
    await page.waitForURL(/signin=1/);
    await page.waitForTimeout(500);
    expect(await page.evaluate(() => Object.keys(localStorage).filter((key) => key.startsWith("valid:forYou.outbox.")))).toEqual([]);
    expect(await page.evaluate(() => sessionStorage.getItem("fy-test-events-at-logout"))).toBe("0");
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

test("the header row: a slot each side of the switch; with all three buttons in at 320 wide the switch stays centred", async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 568 });
    await openForYou(page);
    const header = page.locator(".fy-layer .fy-header");
    await expect(header.locator("[data-fy-header-start]")).toHaveCount(1);
    await expect(header.locator("[data-fy-header-end]")).toHaveCount(1);
    // The Feed page's copy has no mount points: buttons go only to the For You layer.
    expect(await page.locator(".fy-switch-host [data-fy-header-start], .fy-switch-host [data-fy-header-end]").count()).toBe(0);
    // The real profile button (profile-switcher.js) mounts once the selection loads: measure after it.
    await expect(header.locator(".fy-header-profile:not([hidden])")).toBeVisible();
    const before = await header.locator(".fy-mode-switch").boundingBox();
    await page.evaluate(() => {
        const button = (label) => Object.assign(document.createElement("button"), { type: "button", textContent: "", ariaLabel: label });
        // Posting mounts the real + here (for-you/post.js); a stand-in only where it isn't.
        const start = document.querySelector(".fy-layer [data-fy-header-start]");
        if (!start.querySelector(".fy-post-plus")) start.append(button("Post to For You"));
        else start.querySelector(".fy-post-plus").hidden = false;
        // Your profile's button (profile-switcher.js) is the real one where it is mounted; Discover's
        // Search is For You's own (the slot's last child) once Discover is on; stand-ins otherwise.
        const end = document.querySelector(".fy-layer [data-fy-header-end]");
        if (!end.querySelector(".fy-header-profile:not([hidden])")) end.prepend(button("Your For You profile"));
        if (!end.querySelector("[data-fy-discover]")) end.append(button("Search"));
    });
    const after = await header.locator(".fy-mode-switch").boundingBox();
    expect(Math.abs(after.x + after.width / 2 - 160)).toBeLessThan(1.5);
    expect(after).toEqual(before);
    for (const label of ["Post to For You", "Your For You profile", "Search"]) {
        const box = await header.getByRole("button", { name: label }).boundingBox();
        expect(box.width).toBeGreaterThanOrEqual(44);
        expect(box.height).toBeGreaterThanOrEqual(44);
        expect(box.x).toBeGreaterThanOrEqual(0);
        expect(box.x + box.width).toBeLessThanOrEqual(320);
        const overlaps = box.x < after.x + after.width && box.x + box.width > after.x;
        expect(overlaps).toBe(false);
    }
    // The Feed page: the switch sits where it did on For You.
    await page.locator(".fy-layer [data-fy-mode=feed]").click();
    const feed = await page.locator(".fy-switch-host .fy-mode-switch").boundingBox();
    expect(Math.abs(feed.x - after.x)).toBeLessThan(1.5);
});

test("double-tap to like gives one medium pulse, never a generic pair or a watch-only like pulse", async ({ page }) => {
    await page.addInitScript(() => {
        Object.defineProperty(navigator, "userAgent", { configurable: true, value: "Android test browser" });
        window.pulses = [];
        Object.defineProperty(navigator, "vibrate", { configurable: true, value: (pattern) => { window.pulses.push(pattern); return true; } });
    });
    for (const mode of ["1", "watch"]) {
        await openForYou(page, "foryou=" + mode);
        const post = pageOf(page, await currentId(page));
        await page.waitForTimeout(100);
        await page.evaluate(() => { window.pulses = []; });
        await post.locator("[data-fy-tap]").dblclick();
        expect(await page.evaluate(() => window.pulses)).toEqual(mode === "1" ? [[22]] : []);
    }
});

test("like another creator while private and after going public, then a main-account post", async ({ page }) => {
    await openForYou(page, "foryou=1&fysetup=private");
    await swipeTo(page, 1);
    const { current: id, owners } = await debug(page);
    const path = `/posting-identities/${owners[1]}/posts/${id}/like`;
    const writes = async () => (await debug(page)).requests.filter(r => r.path.endsWith("/like"));
    const heart = pageOf(page, id).locator("[data-fy-action=like]");
    await heart.click();
    await expect.poll(async () => (await writes()).length).toBe(1);
    expect((await writes())[0].path).toContain(path);
    await expect.poll(async () => (await debug(page)).sent.some(e => e.type === "like")).toBe(true);
    await heart.click();
    await expect.poll(async () => (await writes()).length).toBe(2);
    await page.locator(".fy-layer [data-fy-header-profile]").click();
    const profile = page.locator(".fy-profile-screen:not(.hidden)");
    await profile.getByRole("button", { name: "Edit profile" }).click();
    const editor = page.locator("dialog[data-for-you-edit][open]");
    await editor.getByRole("switch", { name: "Private profile" }).uncheck();
    await expect.poll(async () => (await debug(page)).identities[0].is_private).toBe(false);
    await editor.getByRole("button", { name: "Save" }).click();
    await expect(editor).toHaveCount(0);
    await profile.locator("[data-fy-close]").click();
    await heart.click();
    await expect.poll(async () => (await debug(page)).sent.filter(e => e.type === "like").length).toBe(2);
    await expect(heart).toHaveAttribute("aria-pressed", "true");
    expect((await writes()).map(r => [r.method, r.path.endsWith(path)])).toEqual([["PUT", true], ["DELETE", true], ["PUT", true]]);
    await swipeTo(page, 4);
    const main = await currentId(page);
    await pageOf(page, main).locator("[data-fy-action=like]").click();
    await expect.poll(async () => (await writes()).length).toBe(4);
    expect((await writes())[3].path).toMatch(new RegExp(`^/users/[^/]+/posts/${main}/like$`));
});

test("a refused heart restores its count, explains the restriction and sends no like event", async ({ page }) => {
    await openForYou(page, "foryou=1&fylike=followers");
    const heart = pageOf(page, await currentId(page)).locator("[data-fy-action=like]");
    const before = await heart.textContent();
    await heart.click();
    const sheet = page.getByRole("dialog", { name: "Followers only" });
    await expect(sheet).toContainText("follow the creator from this profile", { timeout: 2000 });
    await expect(sheet.getByRole("button", { name: "View creator" })).toBeVisible();
    await expect(sheet.getByRole("button", { name: "Switch profile" })).toBeVisible();
    await sheet.getByRole("button", { name: "Cancel" }).click();
    await expect(heart).toHaveAttribute("aria-pressed", "false");
    await expect(heart).toHaveText(before);
    expect((await debug(page)).sent.some(e => e.type === "like")).toBe(false);
});

test("video failure refreshes a main post directly, coalesces errors and offers an explicit retry on a failed profile refresh", async ({ page }) => {
    await openForYou(page, "foryou=1&fyrefresh=failonce");
    const first = await currentId(page);
    const fail = async id => pageOf(page, id).locator("video").evaluate(video => {
        video.pause();
        video.dispatchEvent(new Event("error"));
        video.dispatchEvent(new Event("error"));
    });
    await fail(first);
    const refreshes = async () => (await debug(page)).requests.filter(r => r.path.endsWith("/for-you-profile-posts/refresh"));
    const pill = pageOf(page, first).locator("[data-fy-pill]");
    await expect(pill).toBeVisible({timeout: 3000});
    expect(await refreshes()).toHaveLength(1);
    await pageOf(page, first).locator("[data-fy-tap]").click();
    await expect.poll(async () => (await refreshes()).length, { timeout: 3000 }).toBe(2);
    await expect(pill).toBeHidden();
    await swipeTo(page, 4);
    const main = await currentId(page);
    await fail(main);
    await expect.poll(async () => (await debug(page)).requests.filter(r => r.path.endsWith(`/posts/${main}`) && r.method === "GET").length, {timeout: 3000}).toBe(1);
    expect(await refreshes()).toHaveLength(2);
    await expect(pageOf(page, main)).toBeVisible();
});
