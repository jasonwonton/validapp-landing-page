import { expect, test } from "@playwright/test";
import { modulePath } from "./fixtures/app-modules.js";
import { scrollToFeedPost } from "./fixtures/for-you-pager.js";

// Local PCM so Chromium really decodes, seeks and ends the track.
async function open(page, mode = "play") {
    await page.goto("/app/?demo=1&signin=1&recap=off&tab=feed&foryou=1&fysetup=two");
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
        window.calls = [];
        HTMLMediaElement.prototype.play = function () {
            if (this.tagName === "AUDIO") {
                window.track = this;
                if (++window.attempts === 1 && mode === "autoplay") return Promise.reject(new DOMException("Tap", "NotAllowedError"));
            }
            return play.call(this);
        };
        api.sound = async (id, options) => {
            window.calls.push({ id, audioOnly: options?.audioOnly });
            if (mode === "hold") await new Promise(resolve => { window.release = resolve; });
            if (mode === "denied" && window.calls.length === 1) throw Object.assign(new Error(), { status: 403 });
            if (mode === "lost" && window.calls.length === 1) throw Object.assign(new Error(), { status: 503 });
            return { id, status: "live", audio_url: url, duration_ms: 4000 };
        };
    }, [modulePath("for-you/profile-gate.js"), mode]);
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
