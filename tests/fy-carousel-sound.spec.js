import { expect, test } from "@playwright/test";
import { modulePath } from "./fixtures/app-modules.js";
import { scrollToFeedPost } from "./fixtures/for-you-pager.js";

// Local PCM so Chromium really decodes, seeks and ends the track.
async function open(page, mode = "play") {
    await page.goto("/app/?demo=1&signin=1&recap=off&tab=feed&foryou=1&fysetup=two" + (mode === "owners" ? "&foryoudiscover=on" : ""));
    await page.evaluate(async path => {
        const { DemoAPI } = await import(path);
        const config = DemoAPI.prototype.getConfig;
        DemoAPI.prototype.getConfig = function (...args) { window.fixture = this; return config.apply(this, args); };
    }, modulePath("demo-api.js"));
    await page.getByRole("button", { name: /^sign in$/i }).first().click();
    const posts = page.locator(".fy-layer [data-fy-page]");
    await expect(posts.nth(2)).toBeAttached();
    await page.evaluate(async ([path, mode]) => {
        const { api } = (await import(path)).forYouScreens();
        const buf = new ArrayBuffer(44 + 32000);
        const bytes = new Uint8Array(buf), view = new DataView(buf);
        const text = (at, s) => bytes.set(new TextEncoder().encode(s), at);
        text(0, "RIFF"); text(8, "WAVEfmt "); text(36, "data");
        for (const [at, n] of [[4, buf.byteLength - 8], [16, 16], [24, 8000], [28, 8000], [40, 32000]]) view.setUint32(at, n, true);
        for (const [at, n] of [[20, 1], [22, 1], [32, 1], [34, 8]]) view.setUint16(at, n, true);
        bytes.fill(128, 44);
        const url = URL.createObjectURL(new Blob([buf], { type: "audio/wav" }));
        const play = HTMLMediaElement.prototype.play;
        window.attempts = 0;
        window.tracks = new Set();
        window.calls = [];
        HTMLMediaElement.prototype.play = function () {
            if (this.tagName === "AUDIO") {
                window.track = this;
                window.tracks.add(this);
                if (++window.attempts === 1 && mode === "autoplay") return Promise.reject(new DOMException("Tap", "NotAllowedError"));
            }
            return play.call(this);
        };
        if (mode === "owners") {
            api.soundPosts = async () => ({ posts: [(await api.page({ cursor: "6" })).posts[0]] });
        }
        api.sound = async (id, options) => {
            window.calls.push({ id, audioOnly: options?.audioOnly });
            if (mode === "hold" || window.holdNext) {
                window.holdNext = false;
                await new Promise(resolve => { window.release = resolve; });
            }
            if (mode === "denied" && window.calls.length === 1) throw Object.assign(new Error(), { status: 403 });
            if (mode === "lost" && window.calls.length === 1) throw Object.assign(new Error(), { status: 503 });
            return { id, title: "Valid theme", posts_count: 1, status: "live", audio_url: url, duration_ms: 4000 };
        };
    }, [modulePath("for-you/profile-gate.js"), mode]);
    if (mode === "owners") return posts.first();
    await scrollToFeedPost(page, 4);
    const post = posts.nth(6);
    await expect(post).toBeAttached();
    await scrollToFeedPost(page, 6);
    await expect(post).toBeInViewport({ ratio: .98 });
    await expect.poll(() => page.evaluate(() => window.__validForYou.debug().current)).toBe(await post.getAttribute("data-fy-page"));
    await expect.poll(() => page.evaluate(() => window.calls.length), { timeout: 1800 }).toBeGreaterThan(0);
    expect(await page.evaluate(() => window.calls.every(c => c.audioOnly))).toBe(true);
    return post;
}

const playing = page => expect.poll(() => page.evaluate(() => window.track && !track.paused && track.readyState >= 2)).toBe(true);
const tap = post => post.locator("[data-fy-carousel]").tap({ position: { x: 110, y: 212 } });

test("a photo post loops from the chosen cut and single tap pauses and resumes it", async ({ page }, info) => {
    await page.emulateMedia({ colorScheme: "light" });
    const post = await open(page);
    await playing(page);
    await expect(post).toHaveClass(/is-playing/);
    await page.evaluate(() => { track.currentTime = 3.93; });
    await expect.poll(() => page.evaluate(() => track.currentTime)).toBeLessThan(2);
    expect(await page.evaluate(() => track.currentTime)).toBeGreaterThanOrEqual(1);
    await tap(post);
    await expect(post.getByLabel("Sound paused")).toBeVisible();
    expect(await page.evaluate(() => track.paused)).toBe(true);
    await page.screenshot({ path: info.outputPath("sound-paused.png"), scale: "css" });
    await page.waitForTimeout(400);
    await tap(post);
    await playing(page);
    const next = post.locator(".fy-carousel");
    await next.evaluate(el => el.scrollLeft = el.clientWidth);
    await expect(next).toHaveAttribute("data-index", "1");
    expect(await page.evaluate(() => calls.length)).toBe(1);
    await scrollToFeedPost(page, 5);
    await expect.poll(() => page.evaluate(() => track.hasAttribute("src"))).toBe(false);
});

for (const mode of ["autoplay", "denied", "lost"]) test("carousel sound recovery after " + mode, async ({ page }, info) => {
    await page.emulateMedia({ colorScheme: "dark" });
    const post = await open(page, mode);
    const hint = post.locator(".fy-sound-hint");
    if (mode !== "lost") {
        await expect(hint).toBeVisible();
        await expect(post).not.toHaveClass(/is-playing/);
        expect(await page.evaluate(() => calls.length)).toBe(1);
        await page.screenshot({ path: info.outputPath("sound-" + mode + ".png"), scale: "css" });
        await tap(post);
    }
    await playing(page);
    await expect(hint).toBeHidden();
    expect(await page.evaluate(() => calls.length)).toBe(mode === "autoplay" ? 1 : 2);
});

test("leaving before sound detail returns never starts the old track", async ({ page }) => {
    const post = await open(page, "hold");
    await scrollToFeedPost(page, 5);
    await expect(post).not.toBeInViewport();
    await page.evaluate(() => window.release());
    await page.waitForTimeout(300);
    expect(await page.evaluate(() => attempts)).toBe(0);
});

test("a tap during lookup pauses the pending sound, even after it arrives", async ({ page }) => {
    const post = await open(page, "hold");
    await tap(post);
    await expect(post.getByLabel("Sound paused")).toBeVisible();
    await page.evaluate(() => window.release());
    await page.waitForTimeout(450);
    expect(await page.evaluate(() => attempts)).toBe(0);
    await tap(post);
    await playing(page);
});

test("double tap likes the photo without pausing it, and backgrounding releases the decoder", async ({ page }) => {
    const post = await open(page);
    await playing(page);
    const heart = post.locator("[data-fy-action=like]");
    await tap(post);
    await tap(post);
    await expect(heart).toHaveAttribute("aria-pressed", "true");
    await playing(page);
    await page.evaluate(() => {
        Object.defineProperty(document, "hidden", { value: true, configurable: true });
        document.dispatchEvent(new Event("visibilitychange"));
    });
    await expect.poll(() => page.evaluate(() => track.paused && !track.hasAttribute("src"))).toBe(true);
});

test("a changed session cannot use an older sound response even for the same user", async ({ page }) => {
    await open(page, "hold");
    await page.evaluate(async path => {
        const { api } = (await import(path)).forYouScreens();
        const account = api.account();
        window.sameSession = api.shareSession(account);
        window.fixture.sessionRevision = (window.fixture.sessionRevision || 0) + 1;
        window.release();
    }, modulePath("for-you/profile-gate.js"));
    expect(await page.evaluate(() => sameSession())).toBe(false);
    await page.waitForTimeout(400);
    expect(await page.evaluate(() => attempts)).toBe(0);
});

const soundPage = page => page.locator(".fy-sound-screen:not(.hidden)").last();
const openDisc = post => post.locator("[data-fy-action=sound]").tap();
const back = screen => screen.locator("[data-fy-close]").tap();
const activeSounds = page => page.evaluate(() => [...tracks].filter(audio => !audio.paused).length);
async function openSoundPage(page) {
    const first = await open(page, "owners");
    await openDisc(first);
    const screen = soundPage(page);
    await expect(screen.locator("[data-fy-list-tile]")).toBeVisible();
    return screen;
}
async function fromSoundPage(page, screen) {
    await screen.locator("[data-fy-list-tile]").tap();
    const post = page.locator(".fy-list-screen [data-fy-page]");
    await expect(post).toHaveClass(/is-playing/);
    return post;
}

test("sound ownership moves from a preview to the tapped tile", async ({ page }, info) => {
    await page.emulateMedia({ colorScheme: "light" });
    const screen = await openSoundPage(page);
    await screen.locator("[data-fy-sound-play]").tap();
    await playing(page);
    await page.evaluate(() => { window.preview = track; });
    await fromSoundPage(page, screen);
    expect(await activeSounds(page)).toBe(1);
    expect(await page.evaluate(() => preview.paused && !preview.hasAttribute("src"))).toBe(true);
    await back(page.locator(".fy-list-screen"));
    await expect(screen.getByRole("button", { name: "Play Valid theme" })).toBeVisible();
    expect(await activeSounds(page)).toBe(0);
    await page.screenshot({ path: info.outputPath("owner-light.png"), scale: "css" });
});

test("sound ownership returns to the nested carousel and respects a viewer pause", async ({ page }, info) => {
    await page.emulateMedia({ colorScheme: "dark" });
    const post = await fromSoundPage(page, await openSoundPage(page));
    await openDisc(post);
    await soundPage(page).locator("[data-fy-sound-play]").tap();
    await expect(soundPage(page).getByRole("button", { name: "Pause Valid theme" })).toBeVisible();
    expect(await activeSounds(page)).toBe(1);
    await back(soundPage(page));
    await expect(post).toHaveClass(/is-playing/);
    await tap(post);
    await expect(post.getByLabel("Sound paused")).toBeVisible();
    await openDisc(post);
    await back(soundPage(page));
    await expect(post.getByLabel("Sound paused")).toBeVisible();
    expect(await activeSounds(page)).toBe(0);
    await page.screenshot({ path: info.outputPath("owner-dark.png"), scale: "css" });
});

for (const destination of ["tile", "back", "background", "new session"]) {
    test("sound ownership drops a delayed preview after " + destination, async ({ page }) => {
        const screen = await openSoundPage(page);
        await page.evaluate(() => { window.holdNext = true; });
        await screen.locator("[data-fy-sound-play]").tap();
        await page.waitForFunction(() => window.release);
        if (destination === "tile") await fromSoundPage(page, screen);
        if (destination === "back") await back(screen);
        if (destination === "new session") await page.evaluate(() => { fixture.sessionRevision = (fixture.sessionRevision || 0) + 1; });
        if (destination === "background") await page.evaluate(() => {
            Object.defineProperty(document, "hidden", { value: true, configurable: true });
            document.dispatchEvent(new Event("visibilitychange"));
        });
        await page.evaluate(() => window.release());
        await page.waitForTimeout(200);
        expect(await page.evaluate(() => tracks.size)).toBe(destination === "tile" ? 1 : 0);
    });
}

test("sound ownership returns on Back without waiting for a late page header", async ({ page }) => {
    const post = await fromSoundPage(page, await openSoundPage(page));
    await page.evaluate(() => { window.holdNext = true; });
    await openDisc(post);
    await page.waitForFunction(() => window.release);
    expect(await activeSounds(page)).toBe(0);
    await back(soundPage(page));
    await expect(post).toHaveClass(/is-playing/);
    await page.evaluate(() => window.release());
    await expect(page.locator(".fy-sound-screen")).toHaveCount(1);
    expect(await activeSounds(page)).toBe(1);
});

test("sound ownership respects a paused video through a preview and Back", async ({ page }) => {
    const first = await open(page, "owners");
    await expect(first).toHaveClass(/is-playing/);
    await first.locator("[data-fy-tap]").tap({ position: { x: 110, y: 212 } });
    await expect(first.locator("[data-fy-paused]")).toBeVisible();
    await openDisc(first);
    await soundPage(page).locator("[data-fy-sound-play]").tap();
    await playing(page);
    await back(soundPage(page));
    await expect(first.locator("[data-fy-paused]")).toBeVisible({ timeout: 800 });
    expect(await first.locator("video").evaluate(video => video.paused)).toBe(true);
    expect(await activeSounds(page)).toBe(0);
});

test("sound ownership survives replacing a pending preview of the same track", async ({ page }) => {
    const screen = await openSoundPage(page);
    const play = screen.locator("[data-fy-sound-play]");
    await page.evaluate(() => { window.holdNext = true; });
    await play.tap();
    await page.waitForFunction(() => window.release);
    await play.tap();
    await expect(play).toHaveAccessibleName("Play Valid theme");
    await play.tap();
    await playing(page);
    await page.evaluate(() => window.release());
    await expect(play).toHaveAccessibleName("Pause Valid theme");
    expect(await page.evaluate(() => attempts)).toBe(1);
    await page.evaluate(() => {
        Object.defineProperty(document, "hidden", { value: true, configurable: true });
        document.dispatchEvent(new Event("visibilitychange"));
    });
    await expect(play).toHaveAccessibleName("Play Valid theme");
    expect(await page.evaluate(() => track.paused && !track.hasAttribute("src"))).toBe(true);
});

test("closing the friends list never replays a playing or manually paused soundtrack", async ({ page }) => {
    await open(page, "owners");
    await page.evaluate(async path => {
        const { api } = (await import(path)).forYouScreens();
        api.soundPosts = async () => {
            const [main, , photo] = (await api.page({ cursor: "4" })).posts;
            return { posts: [{ ...main, kind: photo.kind, media: photo.media, sound: photo.sound }] };
        };
    }, modulePath("for-you/profile-gate.js"));
    await openDisc(page.locator(".fy-layer [data-fy-page]").first());
    const post = await fromSoundPage(page, soundPage(page));
    // Keep the natural loop outside the two dismissals.
    await page.evaluate(() => { track.playbackRate = .25; });
    await post.locator("[data-fy-caption-text]").tap();
    for (const paused of [false, true]) {
        if (paused) await tap(post);
        const before = await page.evaluate(() => attempts);
        await post.locator(".fy-liked-by").tap();
        const friends = page.getByRole("dialog", { name: "Liked by your friends" });
        await expect(friends).toBeVisible();
        await page.keyboard.press("Escape");
        await expect(friends).toHaveCount(0);
        expect(await page.evaluate(() => track.paused)).toBe(paused);
        expect(await page.evaluate(() => attempts)).toBe(before);
    }
});

async function sourcePage(page, kind = "from") {
    await page.setViewportSize({ width: 320, height: 690 });
    await page.emulateMedia({ colorScheme: kind === "from" ? "light" : "dark" });
    const first = await open(page, "owners");
    await page.evaluate(async ([path, kind]) => {
        const { api } = (await import(path)).forYouScreens();
        const { posts: [from, , , origin] } = await api.page({});
        from.sound.start_ms = 1200;
        const sound = api.sound;
        api.sound = async (...args) => ({
            ...await sound(...args), origin_post_id: kind === "protected" ? null : kind === "opener" ? from.id : origin.id,
            title: "Late night keys", owner_username: "maya.makes", owner_identity_id: "credited-owner", posts_count: kind === "missing" ? 0 : 2,
        });
        if (kind === "protected") {
            from.requires_online_access = true;
            origin.reply_to_comment = { id: "answer" };
        }
        if (kind === "origin") from.reply_to = { id: "original" };
        if (kind === "expired") {
            const expired = location.origin + from.media[0].url + "?e=1";
            from.media[0].variants = [];
            from.media[0].url = expired;
            origin.reply_access_expires_at = 1;
        }
        if (kind === "missing") {
            api.refreshPosts = async () => ({ posts: [] });
            api.post = async () => { throw Object.assign(new Error(), { status: 404 }); };
        }
        if (kind === "blocking") from.owner = { ...from.owner, identity_kind: "main", user_id: "main-test-owner" };
        if (kind === "expires") {
            from.media[0].variants = [];
            from.media[0].url = location.origin + from.media[0].url + "?e=" + Math.ceil(Date.now() / 1000 + 1);
        }
        if (kind === "revoked") {
            api.sound = async (id, options) => {
                if (options?.audioOnly) throw Object.assign(new Error(), { status: 404 });
                return { ...await sound(id, options), title: "Late night keys" };
            };
        }
        if (["save", "pending", "full"].includes(kind)) {
            api.saveSound = async () => { throw Object.assign(new Error(), { status: kind === "full" ? 409 : 404 }); };
        }
        api.soundPosts = async (id, { cursor }) => {
            if (kind === "pending") await new Promise(resolve => { window.finishList = resolve; });
            if (cursor) throw Object.assign(new Error(), { status: 404 });
            return { posts: kind === "missing" ? [] : [origin, from], next_cursor: kind === "more" ? "next" : null };
        };
    }, [modulePath("for-you/profile-gate.js"), kind]);
    await openDisc(first);
    const screen = soundPage(page);
    await expect(screen.getByRole("heading", { name: "Late night keys" })).toBeVisible();
    return screen;
}

test("sound source leads with the tapped post, starts at its cut, pauses in sync and releases on Back", async ({ page }, info) => {
    const screen = await sourcePage(page);
    const video = screen.locator("video");
    await expect(screen).toContainText("0:04", { timeout: 1200 });
    await expect(video).toHaveAttribute("src", /clip2-/);
    await expect(video).toHaveJSProperty("muted", true);
    await expect.poll(() => video.evaluate(v => !v.paused && v.currentTime > 0)).toBe(true);
    expect(await activeSounds(page)).toBe(0);
    await page.screenshot({ path: info.outputPath("source-light.png"), scale: "css" });
    const play = screen.locator("[data-fy-sound-play]");
    await play.tap();
    await playing(page);
    await expect.poll(() => video.evaluate(v => Math.abs(track.currentTime - v.currentTime - 1.2))).toBeLessThan(.28);
    await play.tap();
    await expect(video).toHaveJSProperty("paused", true);
    expect(await activeSounds(page)).toBe(0);
    await play.tap();
    await playing(page);
    await video.evaluate(v => { window.heroClip = v; v.currentTime = v.duration - .12; });
    await expect.poll(() => video.evaluate(v => v.currentTime)).toBeLessThan(1);
    await expect.poll(() => video.evaluate(v => Math.abs(track.currentTime - v.currentTime - 1.2))).toBeLessThan(.28);
    await back(screen);
    await expect.poll(() => page.evaluate(() => heroClip.paused && !heroClip.hasAttribute("src") && track.paused)).toBe(true);
});

test("sound source shows the eligible original and keeps it silent during Save", async ({ page }, info) => {
    const screen = await sourcePage(page, "origin");
    await expect(screen.getByText("Original", { exact: true })).toBeVisible({ timeout: 1200 });
    const video = screen.locator("video");
    await expect(video).toHaveAttribute("src", /clip5-/);
    await expect(video).toHaveJSProperty("muted", true);
    await video.evaluate(v => { window.heroClip = v; });
    await screen.getByRole("button", { name: "Save sound" }).tap();
    await expect(screen.getByRole("button", { name: "Saved" })).toBeVisible();
    expect(await video.evaluate(v => v === window.heroClip)).toBe(true);
    expect(await activeSounds(page)).toBe(0);
    await page.screenshot({ path: info.outputPath("source-dark.png"), scale: "css" });
});

for (const kind of ["protected", "expired", "missing"]) {
    test("sound source uses artwork for the " + kind + " post", async ({ page }, info) => {
        const screen = await sourcePage(page, kind);
        await expect(screen.locator(".fy-sound-artwork")).toBeVisible({ timeout: 1200 });
        await expect(screen.locator("video")).toHaveCount(0);
        await screen.locator("[data-fy-sound-play]").tap();
        await playing(page);
        expect(await page.evaluate(() => track.loop)).toBe(true);
        if (kind === "protected") await page.screenshot({ path: info.outputPath("source-artwork.png"), scale: "css" });
    });
}

for (const reason of ["blocking", "expires", "sign-out", "revoked"]) {
    test("sound source releases the old picture and track on " + reason, async ({ page }) => {
        const screen = await sourcePage(page, reason);
        await screen.locator("video").evaluate(v => { window.heroClip = v; });
        await screen.locator("[data-fy-sound-play]").tap();
        if (reason !== "revoked") await playing(page);
        if (reason === "blocking") await page.evaluate(() => window.__validForYou.accountBlocked("main-test-owner"));
        if (reason === "sign-out") await page.evaluate(() => dispatchEvent(new Event("valid:session-expired")));
        await expect.poll(() => page.evaluate(() => heroClip.paused && !heroClip.hasAttribute("src")), { timeout: 3000 }).toBe(true);
        expect(await activeSounds(page)).toBe(0);
    });
}

test("sound source retires a deleted original from preview and grid while keeping the authorized track", async ({ page }) => {
    const screen = await sourcePage(page, "origin");
    await screen.locator("video").evaluate(v => { window.heroClip = v; });
    await page.evaluate(async path => {
        const { api } = (await import(path)).forYouScreens();
        const read = api.sound;
        api.sound = async (...args) => ({ ...await read(...args), origin_post_id: null });
    }, modulePath("for-you/profile-gate.js"));
    await screen.locator("[data-fy-sound-play]").tap();
    await playing(page);
    await expect(screen.locator("video")).toHaveCount(0, { timeout: 1200 });
    await expect(screen.locator(".fy-sound-artwork")).toBeVisible();
    await expect(screen.locator("[data-fy-list-tile]")).toHaveCount(1);
    expect(await page.evaluate(() => heroClip.paused && !heroClip.hasAttribute("src") && track.loop)).toBe(true);
});

for (const mode of ["save", "more", "pending", "full"]) {
    test("sound source respects access on " + mode, async ({ page }) => {
        const screen = await sourcePage(page, mode);
        const play = screen.locator("[data-fy-sound-play]");
        if (mode !== "pending") {
            await screen.locator("video").evaluate(v => { window.heroClip = v; });
            await play.tap();
            await playing(page);
        }
        await screen.locator(mode === "more" ? "[data-fy-grid-more]" : "[data-fy-save-sound]").tap();
        if (mode === "pending") await page.evaluate(() => window.finishList());
        if (mode === "full") {
            await expect(screen.locator("[data-fy-save-sound]")).toBeEnabled();
            await expect(screen.locator("video")).toBeVisible();
            await playing(page);
            return;
        }
        await expect(play).toHaveCount(0, { timeout: 1200 });
        await expect(screen.locator("[data-fy-list-tile], video")).toHaveCount(0);
        if (mode !== "pending") expect(await page.evaluate(() => heroClip.paused && !heroClip.hasAttribute("src"))).toBe(true);
        expect(await activeSounds(page)).toBe(0);
        await back(screen);
    });
}

test("sound source stops a reused clip after blocking the credited owner", async ({ page }) => {
    const screen = await sourcePage(page);
    await screen.locator("video").evaluate(v => { window.heroClip = v; });
    await screen.locator("[data-fy-sound-play]").tap();
    await playing(page);
    await page.evaluate(async path => {
        (await import(path)).forYouScreens().blockOwner("credited-owner");
    }, modulePath("for-you/profile-gate.js"));
    await expect(screen.locator("video, [data-fy-sound-owner]")).toHaveCount(0, { timeout: 1200 });
    expect(await page.evaluate(() => heroClip.paused && !heroClip.hasAttribute("src") && track.paused)).toBe(true);
});

test("sound source returns to the next playable post if the opener was deleted", async ({ page }) => {
    const screen = await sourcePage(page, "opener");
    const posts = page.locator(".fy-layer [data-fy-page]");
    const next = await posts.nth(1).getAttribute("data-fy-page");
    await page.evaluate(async path => {
        const { api } = (await import(path)).forYouScreens();
        const read = api.sound;
        api.sound = async (...args) => ({ ...await read(...args), origin_post_id: null });
    }, modulePath("for-you/profile-gate.js"));
    await screen.locator("[data-fy-sound-play]").tap();
    await playing(page);
    await back(screen);
    await expect.poll(() => page.evaluate(() => window.__validForYou.debug().current), {timeout: 1800}).toBe(next);
    await expect(posts.first().locator("video")).toHaveJSProperty("paused", false, {timeout: 1800});
});
