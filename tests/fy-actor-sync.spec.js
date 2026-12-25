import { expect, test } from "@playwright/test";
import { modulePath } from "./fixtures/app-modules.js";
import { scrollToFeedPost } from "./fixtures/for-you-pager.js";

const activate = locator => test.info().project.use.hasTouch ? locator.tap() : locator.click();
const state = page => page.evaluate(() => window.__validForYou.debug());
const writes = async page => (await state(page)).requests.filter(r => /\/(like|save)(\?|$)/.test(r.path));
const reads = async page => (await state(page)).requests.filter(r => r.method === "GET" && r.path.endsWith("/for-you-profile-selection")).length;

async function open(page, query = "") {
    await page.goto("/app/?demo=1&signin=1&recap=off&tab=feed&foryou=1&fysetup=two" + query);
    await page.evaluate(async path => {
        const { DemoAPI } = await import(path);
        const base = DemoAPI.prototype.getConfig;
        DemoAPI.prototype.getConfig = async function (...args) {
            return { ...await base.apply(this, args), for_you_saves_enabled: true, for_you_reposts_public: true };
        };
    }, modulePath("demo-api.js"));
    await page.getByRole("button", { name: /^sign in$/i }).first().click();
    await expect(page.locator(".fy-layer .fy-page").first()).toBeVisible();
}

async function switchOnServer(page, notify = false) {
    return page.evaluate(async ({ path, notify }) => {
        const { forYouSetupAPI, profilesChanged } = await import(path);
        const setup = await forYouSetupAPI();
        const selection = await setup.select((await setup.profiles())[1].id);
        if (notify) profilesChanged({ selection });
        return selection.identity_id;
    }, { path: modulePath("for-you/profile-gate.js"), notify });
}

test("a restored page cannot send a stale like or public repost as another profile", async ({ page }) => {
    await open(page);
    const other = await switchOnServer(page);
    expect((await state(page)).selection.identity_id).not.toBe(other);
    await page.evaluate(() => {
        window.dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true }));
        for (const action of ["like", "repost"]) document.querySelector(`.fy-layer [data-fy-action=${action}]`).click();
    });
    await expect.poll(async () => (await state(page)).selection.identity_id, { timeout: 2000 }).toBe(other);
    expect(await writes(page)).toEqual([]);
    const first = page.locator(".fy-layer .fy-page").first();
    const before = await reads(page);
    for (const action of ["like", "repost"]) {
        const button = first.locator(`[data-fy-action=${action}]`);
        await expect(button).toHaveAttribute("aria-pressed", "false");
        await button.click();
        await expect(button).toHaveAttribute("aria-pressed", "true");
    }
    await expect.poll(async () => (await writes(page)).length).toBe(2);
    expect(await reads(page)).toBe(before);
});

test("cross-tab switch invalidates a visible player and never echoes another tab's profile", async ({ page, context }) => {
    await open(page);
    const other = await switchOnServer(page);
    const peer = await context.newPage();
    await open(peer);
    const before = await reads(page);
    await switchOnServer(peer, true);
    await expect.poll(async () => (await state(page)).selection.identity_id, { timeout: 2000 }).toBe(other);
    expect(await reads(page)).toBe(before + 1);
    expect(await writes(page)).toEqual([]);
});

test("foreground refresh coalesces immediate taps and allows the same actor without reading per action", async ({ page }) => {
    await open(page);
    const before = await reads(page);
    await page.evaluate(() => {
        document.dispatchEvent(new Event("visibilitychange"));
        for (const action of ["like", "repost"]) document.querySelector(`.fy-layer [data-fy-action=${action}]`).click();
    });
    await expect.poll(async () => (await writes(page)).length).toBe(2);
    expect(await reads(page)).toBe(before + 1);
});

test("a playback retry restores an evicted worker key once and logout invalidates a late refresh", async ({ page }) => {
    await page.addInitScript(() => {
        // A worker can restart while the same page and controller object survive.
        window.keyTransfers = 0;
        Object.defineProperty(navigator.serviceWorker, "controller", { value: {
            postMessage(message, ports) {
                if (message.type !== "VALID_MEDIA_KEY") return;
                window.keyTransfers++;
                ports[0].postMessage(true);
            },
        } });
        const clone = window.structuredClone;
        window.structuredClone = (...args) => {
            const value = clone(...args);
            if (value?.owner && value.kind === "video") {
                for (const media of value.media) {
                    media.url = new URL(media.url, location.href).href;
                    media.request_headers = { "x-valid-media-key": "demo" };
                }
            }
            return value;
        };
    });
    await open(page, "&fyrefresh=failonce");
    const count = () => page.evaluate(() => window.keyTransfers);
    expect(await count()).toBe(1);
    const first = page.locator(".fy-layer .fy-page").first();
    const fail = () => first.locator("video").evaluate(video => {
        video.pause();
        video.dispatchEvent(new Event("error"));
    });
    await fail();
    await expect(first.locator("[data-fy-pill]")).toBeVisible();
    await first.locator("[data-fy-tap]").click();
    await expect.poll(count, { timeout: 2000 }).toBe(2);
    await page.evaluate(() => {
        const video = document.querySelectorAll(".fy-layer video")[1];
        video.dispatchEvent(new Event("error"));
        window.__validForYou.reset();
    });
    await page.waitForTimeout(200);
    expect(await count()).toBe(2);
});

test("an offline selection check cannot write until a fresh read confirms the actor", async ({ page }) => {
    await open(page);
    const before = await reads(page);
    await page.evaluate(() => {
        const clone = window.structuredClone;
        window.structuredClone = (value, ...args) => {
            if (value?.for_you_mode) throw new Error("Offline");
            return clone(value, ...args);
        };
        window.restoreNetwork = () => { window.structuredClone = clone; };
        document.dispatchEvent(new Event("visibilitychange"));
        for (const action of ["like", "repost"]) document.querySelector(`.fy-layer [data-fy-action=${action}]`).click();
    });
    const first = page.locator(".fy-layer .fy-page").first();
    await expect(first.locator("[data-fy-action=retry-repost]")).toBeVisible();
    await expect(first.locator("[data-fy-action=like]")).toHaveAttribute("aria-pressed", "false");
    expect(await writes(page)).toEqual([]);
    expect(await reads(page)).toBe(before + 1);
    await page.evaluate(() => window.restoreNetwork());
    await first.locator("[data-fy-action=retry-repost]").click();
    await expect.poll(async () => (await writes(page)).length).toBe(1);
    expect(await reads(page)).toBe(before + 2);
});

for (const colorScheme of ["light", "dark"]) test(`foreground parent restriction repaints the visible player in ${colorScheme}`, async ({ page }, info) => {
    await page.setViewportSize({ width: 320, height: 600 });
    await page.emulateMedia({ colorScheme });
    await open(page);
    const first = page.locator(".fy-layer .fy-page").first();
    const like = first.locator("[data-fy-action=like]");
    await expect(like).toBeEnabled();
    await page.evaluate(() => {
        const clone = window.structuredClone;
        window.structuredClone = (value, ...args) => value?.for_you_mode
            ? { identity_id: null, for_you_mode: "watch_only", for_you_mode_reason: "parent" }
            : clone(value, ...args);
        document.dispatchEvent(new Event("visibilitychange"));
    });
    await expect(like).toBeDisabled();
    await expect(first.locator(".fy-watch-only")).toBeVisible();
    await expect(first.locator("[data-fy-action=follow]")).toHaveCount(0);
    expect(await writes(page)).toEqual([]);
    await page.screenshot({ path: info.outputPath(`watch-only-${colorScheme}.png`) });
});

for (const mode of ["watch_only", "profile"]) test(`restoring a previously used profile from ${mode} without an actor refreshes its heart before unlike`, async ({ page }) => {
    await open(page);
    const heart = page.locator(".fy-layer .fy-page").first().locator("[data-fy-action=like]");
    await page.evaluate(async ({ path, mode }) => {
        const { forYouScreens } = await import(path);
        const { api } = forYouScreens();
        const like = api.like;
        api.like = post => window.likeFinished = like(post);
        const refresh = api.refreshPosts;
        const selection = api.profileSelection;
        window.clearActor = () => {
            api.profileSelection = async () => ({ identity_id: null, for_you_mode: mode, for_you_mode_reason: mode === "watch_only" ? "parent" : null });
            api.refreshPosts = async ids => {
                const page = await refresh(ids);
                return { posts: page.posts.map(card => ({ ...card, liked_by_me: false })) };
            };
            document.dispatchEvent(new Event("visibilitychange"));
        };
        window.restoreActor = () => {
            api.profileSelection = selection;
            api.refreshPosts = refresh;
            document.dispatchEvent(new Event("visibilitychange"));
        };
    }, { path: modulePath("for-you/profile-gate.js"), mode });
    await heart.click();
    await page.evaluate(async () => { await window.likeFinished; window.clearActor(); });
    await expect(heart).toHaveAttribute("aria-pressed", "false");
    await expect.poll(async () => (await state(page)).selection?.identity_id).toBeNull();
    await page.evaluate(() => window.restoreActor());
    await expect(heart).toHaveAttribute("aria-pressed", "true", { timeout: 2200 });
    await heart.click();
    await expect.poll(async () => (await writes(page)).map(row => row.method)).toEqual(["PUT", "DELETE"]);
});

test("a previous profile's heart read cannot overwrite the new actor", async ({ page }) => {
    await open(page);
    const first = (await state(page)).selection;
    await page.evaluate(async path => {
        const { api } = (await import(path)).forYouScreens();
        const refresh = api.refreshPosts;
        api.refreshPosts = async ids => {
            const cards = await refresh(ids);
            api.refreshPosts = refresh;
            return new Promise(resolve => {
                window.finishOldRead = () => resolve({ posts: cards.posts.map(card => ({ ...card, liked_by_me: true })) });
            });
        };
    }, modulePath("for-you/profile-gate.js"));
    await switchOnServer(page, true);
    await page.waitForFunction(() => Boolean(window.finishOldRead));
    await page.evaluate(async ({ path, first }) => {
        const { forYouSetupAPI, profilesChanged } = await import(path);
        const setup = await forYouSetupAPI();
        profilesChanged({ selection: await setup.select(first.identity_id) });
        window.finishOldRead();
    }, { path: modulePath("for-you/profile-gate.js"), first });
    const heart = page.locator(".fy-layer .fy-page").first().locator("[data-fy-action=like]");
    await expect(heart).toHaveAttribute("aria-pressed", "false");
    await heart.click();
    await expect.poll(async () => (await writes(page)).map(row => row.method)).toEqual(["PUT"]);
});

const gridHeart = page => page.locator(".fy-list-screen .fy-page").first().locator("[data-fy-action=like]");
const feedHeart = page => page.locator(".fy-layer .fy-page").first().locator("[data-fy-action=like]");
// Once it has slid in: a tap that comes sooner makes Playwright scroll the player to find the button.
const reopen = async page => {
    await page.locator(".fy-profile-screen [data-fy-tile]").first().click();
    await page.locator(".fy-list-screen").evaluate(screen => Promise.all(screen.getAnimations().map(slide => slide.finished)));
};
const pressed = (heart, value) => expect(heart).toHaveAttribute("aria-pressed", String(value), { timeout: 1500 });

// The grid and its player share the same card. Hold the *response* so Back
// occurs after the server has seen the tap and before the player knows the result.
async function holdProfileLike(page, { refused = false, lostReply = false } = {}) {
    await open(page, refused ? "&fylike=followers" : "");
    await page.evaluate(async ({ path, lostReply }) => {
        const { api } = (await import(path)).forYouScreens();
        const send = api.like;
        api.like = post => {
            api.like = send;
            const hold = new Promise(resolve => window.respond = resolve);
            return window.reply = send(post).finally(() => hold).then(() => {
                if (lostReply) throw Object.assign(new Error("Offline"), { status: 0 });
            });
        };
    }, { path: modulePath("for-you/profile-gate.js"), lostReply });
    await page.locator(".fy-layer .fy-avatar-button").first().click();
    await reopen(page);
    await pressed(gridHeart(page), false);
    await activate(gridHeart(page));
    await expect.poll(async () => (await writes(page)).map(r => r.method)).toEqual(["PUT"]);
    await pressed(gridHeart(page), true);
}

async function backToGrid(page) {
    await page.locator(".fy-list-screen [data-fy-close]").click();
    await expect(page.locator(".fy-list-screen")).toHaveCount(0);
}

for (const grid of ["retained", "late", "cached"]) test(`a ${grid} creator grid cannot reuse another profile's confirmed heart`, async ({ page }, info) => {
    const delayed = grid === "late";
    await page.emulateMedia({ colorScheme: delayed ? "dark" : "light" });
    await open(page);
    await page.evaluate(async ({ path, delayed }) => {
        const { api } = (await import(path)).forYouScreens();
        const like = api.like;
        api.like = post => window.likeFinished = like(post);
        if (!delayed) return;
        const profilePosts = api.profilePosts;
        api.profilePosts = async (...args) => {
            const grid = await profilePosts(...args);
            await new Promise(resolve => window.releaseGrid = resolve);
            return grid;
        };
    }, { path: modulePath("for-you/profile-gate.js"), delayed });
    await activate(feedHeart(page));
    await page.evaluate(() => window.likeFinished);
    await page.locator(".fy-layer .fy-avatar-button").first().click();
    if (delayed) await page.waitForFunction(() => Boolean(window.releaseGrid));
    else {
        await reopen(page);
        await pressed(gridHeart(page), true);
        await backToGrid(page);
        if (grid === "cached") await page.locator(".fy-profile-screen [data-fy-grid-tab=reposts]").click();
    }
    const other = await switchOnServer(page, true);
    await expect.poll(async () => (await state(page)).selection.identity_id).toBe(other);
    if (delayed) await page.evaluate(() => window.releaseGrid());
    if (grid === "cached") await page.locator(".fy-profile-screen [data-fy-grid-tab=posts]").click();
    const refreshes = async () => (await state(page)).requests.filter(r => r.path.endsWith("/for-you-profile-posts/refresh")).length;
    const before = await refreshes();
    await reopen(page);
    await pressed(gridHeart(page), false);
    await expect.poll(refreshes).toBe(before + 1);
    await activate(gridHeart(page));
    await expect.poll(async () => (await writes(page)).map(r => r.method)).toEqual(["PUT", "PUT"]);
    await page.evaluate(() => window.likeFinished);
    await pressed(gridHeart(page), true);
    if (grid !== "cached") await page.screenshot({ path: info.outputPath(`grid-heart-${grid}.png`) });
    await backToGrid(page);
    await reopen(page);
    await pressed(gridHeart(page), true);
    expect(await refreshes()).toBe(before + 1);
});

test("a delayed profile heart refusal restores the reopened tile without a stale sheet", async ({ page }) => {
    await holdProfileLike(page, { refused: true });
    await backToGrid(page);
    await reopen(page);
    await pressed(gridHeart(page), true);
    await page.evaluate(() => window.respond());
    await pressed(gridHeart(page), false);
    await expect(gridHeart(page)).toHaveText("41");
    await expect(page.locator("dialog.fy-sheet[open]")).toHaveCount(0);
});

test("a delayed profile heart updates the feed after Back", async ({ page }) => {
    await holdProfileLike(page);
    await backToGrid(page);
    await page.locator(".fy-profile-screen [data-fy-close]").click();
    await page.evaluate(() => window.respond());
    await pressed(feedHeart(page), true);
    await expect(feedHeart(page)).toHaveText("42");
});

test("Undo in the feed reaches the server after a committed profile like loses its reply", async ({ page }) => {
    await holdProfileLike(page, { lostReply: true });
    await backToGrid(page);
    await page.locator(".fy-profile-screen [data-fy-close]").click();
    await pressed(feedHeart(page), true);
    await activate(feedHeart(page));
    await pressed(feedHeart(page), false);
    expect((await writes(page)).map(r => r.method)).toEqual(["PUT"]);
    await page.evaluate(() => window.respond());
    await expect.poll(async () => (await writes(page)).map(r => r.method)).toEqual(["PUT", "DELETE"]);
    await expect(feedHeart(page)).toHaveText("41");
    const card = await page.evaluate(async path => {
        const { api } = (await import(path)).forYouScreens();
        return (await api.refreshPosts([window.__validForYou.debug().posts[0]])).posts[0];
    }, modulePath("for-you/profile-gate.js"));
    expect(card.liked_by_me).toBe(false);
    expect(card.counts.likes).toBe(41);
});

test("a delayed profile heart preserves undo across closing and reopening the player", async ({ page }) => {
    await holdProfileLike(page);
    await activate(gridHeart(page));
    await backToGrid(page);
    await reopen(page);
    await pressed(gridHeart(page), false);
    await page.evaluate(() => window.respond());
    await expect.poll(async () => (await writes(page)).map(r => r.method), { timeout: 1500 }).toEqual(["PUT", "DELETE"]);
    await pressed(gridHeart(page), false);
    await expect(gridHeart(page)).toHaveText("41");
});

test("a delayed profile heart response between press and release preserves the undo tap", async ({ page }) => {
    await holdProfileLike(page);
    const bounds = await gridHeart(page).boundingBox();
    await page.mouse.move(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2);
    await page.mouse.down();
    await page.evaluate(async () => { window.respond(); await window.reply; });
    await page.mouse.up();
    await expect.poll(async () => (await writes(page)).map(r => r.method), { timeout: 1500 }).toEqual(["PUT", "DELETE"]);
    await pressed(gridHeart(page), false);
});

test("a delayed profile heart cannot cross a profile change or run a queued undo under a new actor", async ({ page }) => {
    await holdProfileLike(page);
    await activate(gridHeart(page));
    await backToGrid(page);
    await switchOnServer(page, true);
    await page.evaluate(async () => { window.respond(); await window.reply; });
    await reopen(page);
    await pressed(gridHeart(page), false);
    expect((await writes(page)).map(r => r.method)).toEqual(["PUT"]);
    expect((await state(page)).sent.filter(e => e.type === "like")).toEqual([]);
});

test("a delayed profile heart drops queued writes and events on sign-out", async ({ page }) => {
    await holdProfileLike(page);
    await activate(gridHeart(page));
    await page.evaluate(async () => { window.__validForYou.reset(); window.respond(); await window.reply; });
    expect((await writes(page)).map(r => r.method)).toEqual(["PUT"]);
    expect((await state(page)).pending).toEqual([]);
    await expect(page.locator(".fy-list-screen")).toHaveCount(0);
});

const repostButton = page => page.locator(".fy-layer .fy-page").first().locator("[data-fy-action=repost]");
const retryButton = page => page.locator(".fy-layer .fy-page").first().locator("[data-fy-action=retry-repost]");

async function pauseWithoutActor(page, mode) {
    const actor = (await state(page)).selection.identity_id;
    await page.evaluate(async ({ path, mode }) => {
        const { forYouScreens } = await import(path);
        const { api } = forYouScreens();
        const selection = api.profileSelection;
        api.profileSelection = async () => ({ identity_id: null, for_you_mode: mode, for_you_mode_reason: mode === "watch_only" ? "parent" : null });
        window.restoreActor = () => {
            api.profileSelection = async function () {
                api.profileSelection = selection;
                await new Promise(resolve => { window.releaseActor = resolve; });
                return selection.call(this);
            };
            document.dispatchEvent(new Event("visibilitychange"));
        };
        document.dispatchEvent(new Event("visibilitychange"));
    }, { path: modulePath("for-you/profile-gate.js"), mode });
    await expect.poll(async () => (await state(page)).selection?.identity_id).toBeNull();
    return actor;
}

for (const mode of ["watch_only", "profile"]) test(`a repost during restoration from ${mode} without an actor needs a fresh tap`, async ({ page }, info) => {
    const colorScheme = mode === "watch_only" ? "light" : "dark";
    await page.emulateMedia({ colorScheme });
    await open(page);
    const actor = await pauseWithoutActor(page, mode);
    await page.evaluate(() => window.restoreActor());
    await activate(repostButton(page));
    await pressed(repostButton(page), true);
    await page.evaluate(() => window.releaseActor());
    await expect.poll(async () => (await state(page)).selection?.identity_id).toBe(actor);
    expect(await writes(page)).toEqual([]);
    await pressed(repostButton(page), false);
    await expect(retryButton(page)).toBeHidden();
    await expect(page.locator("#toast.visible")).toHaveText("Profile changed. Tap Repost again.");
    await page.screenshot({ path: info.outputPath("repost-restored-" + colorScheme + ".png") });
    await activate(repostButton(page));
    await expect.poll(async () => (await writes(page)).length).toBe(1);
    expect((await writes(page))[0].path).toMatch(/\/save\?public=true$/);
});

test("a failed private repost retry stays private even after a profile returns", async ({ page }) => {
    await open(page, "&fysave=fail");
    const actor = await pauseWithoutActor(page, "watch_only");
    await activate(repostButton(page));
    await expect(retryButton(page)).toBeVisible();
    await page.evaluate(() => { window.restoreActor(); window.releaseActor(); });
    await expect.poll(async () => (await state(page)).selection?.identity_id).toBe(actor);
    await activate(retryButton(page));
    await expect.poll(async () => (await writes(page)).length).toBe(2);
    for (const call of await writes(page)) expect(call.path).toMatch(/\/save$/);
    await pressed(repostButton(page), true);
});

for (const colorScheme of ["light", "dark"]) test("a public repost retry expires on profile switch in "+colorScheme, async ({ page }, info) => {
    await page.emulateMedia({ colorScheme });
    await open(page, "&fysave=fail");
    const button = repostButton(page);
    await activate(button);
    await expect(retryButton(page)).toContainText("Couldn’t repost");
    await pressed(button, false);
    const before = await writes(page);
    expect(before).toHaveLength(1);
    const other = await switchOnServer(page, true);
    await expect(retryButton(page)).toBeHidden({ timeout: 1200 });
    await expect(page.locator("#toast.visible")).toHaveText("Profile changed. Tap Repost again.");
    await page.screenshot({ path: info.outputPath("repost-switch-"+colorScheme+".png") });
    // Even an already dispatched click on the stale control is never a new public tap.
    await retryButton(page).evaluate(button => button.click());
    expect(await writes(page)).toEqual(before);
    await pressed(button, false);
    expect((await state(page)).selection.identity_id).toBe(other);
    await activate(button);
    await expect.poll(async () => (await writes(page)).length).toBe(2);
    await pressed(button, true);
    await expect(button).toHaveText("1");
    expect((await writes(page)).at(-1).path).toMatch(/\/save\?public=true$/);
});

test("a public repost retry interrupted by a server-side profile switch needs a fresh tap", async ({ page }) => {
    await open(page, "&fysave=fail");
    await activate(repostButton(page));
    await expect(retryButton(page)).toBeVisible();
    const other = await switchOnServer(page);
    await retryButton(page).evaluate(button => {
        document.dispatchEvent(new Event("visibilitychange"));
        button.click();
    });
    await expect.poll(async () => (await state(page)).selection.identity_id).toBe(other);
    await expect(page.locator("#toast.visible")).toHaveText("Profile changed. Tap Repost again.", { timeout: 1400 });
    await expect(retryButton(page)).toBeHidden();
    await pressed(repostButton(page), false);
    expect(await writes(page)).toHaveLength(1);
});

test("a failed repost retry survives a return swipe to a recycled card for the same actor", async ({ page }) => {
    await open(page, "&fysave=fail");
    await activate(repostButton(page));
    await expect(retryButton(page)).toBeVisible();
    // The last five pages stay built, and more posts arrive on the way.
    for (const index of [2, 4, 6]) await scrollToFeedPost(page, index);
    await expect(repostButton(page)).toHaveCount(0);
    await scrollToFeedPost(page, 0);
    await expect(retryButton(page)).toBeVisible({ timeout: 1500 });
    await activate(retryButton(page));
    await expect.poll(async () => (await writes(page)).length).toBe(2);
    await pressed(repostButton(page), true);
    await expect(retryButton(page)).toBeHidden();
});

test("a creator like committed before a two-second network loss stays pink until Undo", async ({ page }, info) => {
    await open(page);
    await page.evaluate(async path => {
        const { api } = (await import(path)).forYouScreens();
        const put = api.like;
        api.like = async post => {
            await put(post);
            await new Promise(resolve => setTimeout(resolve, 2100));
            window.lostLike = true;
            throw { status: 408 };
        };
        const read = api.refreshPosts;
        api.refreshPosts = async (...args) => {
            const result = await read(...args);
            window.readLike = result.posts[0]?.liked_by_me;
            return result;
        };
    }, modulePath("for-you/profile-gate.js"));
    const heart = feedHeart(page);
    await activate(heart);
    await pressed(heart, true);
    await page.waitForFunction(() => window.lostLike);
    await expect.poll(() => page.evaluate(() => window.readLike), { timeout: 1500 }).toBe(true);
    await pressed(heart, true);
    await expect(heart).toHaveText("42");
    expect((await writes(page)).map(r => r.method)).toEqual(["PUT"]);
    expect((await state(page)).sent.filter(e => e.type === "like")).toHaveLength(0);
    for (const colorScheme of ["light", "dark"]) {
        await page.emulateMedia({ colorScheme });
        await page.screenshot({
            path: info.outputPath(`creator-receipt-${colorScheme}.png`),
            scale: "css",
            animations: "disabled",
        });
    }
    await activate(heart);
    await expect.poll(async () => (await writes(page)).map(r => r.method)).toEqual(["PUT", "DELETE"]);
    await pressed(heart, false);
    await expect(heart).toHaveText("41");
});

for (const overlap of [false, true]) test("a different server profile supersedes a matching saved heart " +
    (overlap ? "during a foreground read" : "without a tab notification"), async ({ page }) => {
    await open(page);
    await page.evaluate(async path => {
        const { api } = (await import(path)).forYouScreens();
        const put = api.like;
        api.like = async post => {
            await put(post);
            throw { status: 0 };
        };
        const read = api.refreshPosts;
        api.refreshPosts = async (...args) => {
            const result = await read(...args);
            if (!window.savedRead) {
                window.savedRead = true;
                await new Promise(resolve => {
                    window.releaseRead = resolve;
                });
            }
            return result;
        };
    }, modulePath("for-you/profile-gate.js"));
    await activate(feedHeart(page));
    await page.waitForFunction(() => Boolean(window.releaseRead), undefined, { timeout: 2000 });
    if (overlap) {
        await page.evaluate(async path => {
            const { api } = (await import(path)).forYouScreens();
            const selection = api.profileSelection;
            api.profileSelection = async () => {
                api.profileSelection = selection;
                const old = await selection();
                await new Promise(resolve => { window.releaseForeground = resolve; });
                return old;
            };
            document.dispatchEvent(new Event("visibilitychange"));
        }, modulePath("for-you/profile-gate.js"));
        await page.waitForFunction(() => Boolean(window.releaseForeground), undefined, { timeout: 2000 });
    }
    const other = await switchOnServer(page);
    await page.evaluate(() => window.releaseRead());
    await expect.poll(async () => (await state(page)).selection.identity_id, { timeout: 2000 }).toBe(other);
    if (overlap) {
        await page.evaluate(() => window.releaseForeground());
        expect((await state(page)).selection.identity_id).toBe(other);
    }
    await pressed(feedHeart(page), false);
    expect((await writes(page)).map(r => r.method)).toEqual(["PUT"]);
});

for (const action of ["like", "repost"]) test("a held " + action + " cannot land on the profile selected between touch and release", async ({ page, context }, info) => {
    test.skip(info.project.name !== "android", "Touch injection requires mobile Chromium");
    await open(page);
    const first = page.locator(".fy-layer [data-fy-page]").first();
    const button = first.locator(`[data-fy-action=${action}]`);
    await expect(button).toHaveAttribute("aria-pressed", "false");
    // Keep a deliberate hold from becoming 2× playback.
    await first.locator("video").evaluate(video => video.pause());
    const { x, y, width, height } = await button.boundingBox();
    const cdp = await context.newCDPSession(page);
    await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: x + width / 2, y: y + height / 2 }] });
    const other = await switchOnServer(page, true);
    await expect.poll(async () => (await state(page)).selection.identity_id).toBe(other);
    await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    // The new actor refreshes the visible cards before accepting taps.
    await expect.poll(async () => (await state(page)).requests.some(r => r.path.endsWith("/for-you-profile-posts/refresh"))).toBe(true);
    await page.waitForTimeout(200); // Covers the demo's 60 ms read and any deferred write.
    expect(await writes(page)).toEqual([]);
    await expect(button).toHaveAttribute("aria-pressed", "false");
    await activate(button);
    await expect(button).toHaveAttribute("aria-pressed", "true");
    await expect.poll(async () => (await writes(page)).map(r => r.method)).toEqual(["PUT"]);
});

for (const surface of ["tag", "sound", "watch"]) for (const timing of ["retained", "late"]) {
    test(`a ${timing} ${surface} tile cannot use the previous profile's like`, async ({ page }) => {
        await open(page, "&foryouwatch=1&foryoudiscover=on");
        await page.evaluate(async ({path, surface, timing}) => {
            const { api } = (await import(path)).forYouScreens();
            const like = api.like;
            api.like = post => window.liked = like(post);
            if (timing !== "late") return;
            const key = { tag: "tagPosts", sound: "soundPosts", watch: "watchedPosts" }[surface];
            const read = api[key];
            api[key] = async (...args) => {
                const data = await read(...args);
                await new Promise(resolve => window.releaseTiles = resolve);
                return data;
            };
        }, {path: modulePath("for-you/profile-gate.js"), surface, timing});
        await activate(feedHeart(page));
        await page.evaluate(() => window.liked);
        await page.evaluate(surface => {
            if (surface === "tag") void window.__validForYou.openTag("piano");
            if (surface === "sound") void window.__validForYou.openSound("e1000000-0000-4000-8000-000000000001");
            if (surface === "watch") void window.__validForYou.openWatchHistory();
        }, surface);
        const tile = page.locator(`.fy-${surface}-screen .fy-tile`).first();
        if (timing === "late") await page.waitForFunction(() => Boolean(window.releaseTiles));
        else await expect(tile).toBeVisible();
        const next = await switchOnServer(page, true);
        await expect.poll(async () => (await state(page)).selection.identity_id).toBe(next);
        if (timing === "late") await page.evaluate(() => window.releaseTiles());
        await tile.click();
        await pressed(gridHeart(page), false);
        await activate(gridHeart(page));
        await expect.poll(async () => (await writes(page)).map(r => r.method)).toEqual(["PUT", "PUT"]);
        await pressed(gridHeart(page), true);
    });
}

test("a pre-like feed read cannot consume recovery for a lost creator like", async ({ page }) => {
    await open(page);
    await page.evaluate(async path => {
        const { api } = (await import(path)).forYouScreens();
        const refresh = api.refreshPosts, put = api.like;
        api.refreshPosts = async (...args) => {
            const page = await refresh(...args);
            api.refreshPosts = refresh;
            await new Promise(resolve => { window.releaseOldFeed = resolve; });
            return page;
        };
        api.like = async post => {
            await put(post);
            api.refreshPosts = async () => { api.refreshPosts = refresh; throw { status: 503 }; };
            throw { status: 408 };
        };
    }, modulePath("for-you/profile-gate.js"));
    await switchOnServer(page, true);
    await page.waitForFunction(() => !!window.releaseOldFeed);
    await page.locator(".fy-layer .fy-avatar-button").first().click();
    await reopen(page);
    await pressed(gridHeart(page), false);
    await activate(gridHeart(page));
    await expect(page.locator("#toast.visible")).toHaveText("Couldn't update your like. Try again.");
    await page.evaluate(() => window.releaseOldFeed());
    await backToGrid(page);
    await page.locator(".fy-profile-screen [data-fy-close]").click();
    await pressed(feedHeart(page), true);
    expect((await writes(page)).map(r => r.method)).toEqual(["PUT"]);
});
