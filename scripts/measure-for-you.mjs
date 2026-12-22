// How smooth For You is on a slow phone: swipes through the demo feed with
// the CPU throttled 4x (Chrome DevTools Protocol) and reports
// - frames while swiping: every rAF interval during each touch swipe
//   (target: none over 33 ms);
// - next video start: from the end of each swipe to the new post's first
//   presented video frame (requestVideoFrameCallback), on a warm local
//   server (target: 300 ms);
// - tap response: Event Timing durations of taps on the video (sound on,
//   pause) and the like button (target: under 100 ms).
//
//   python3 -m http.server 4291 --bind 127.0.0.1   (from the repo root)
//   node scripts/measure-for-you.mjs [swipes=12] [cpu=4]
//
// Uses the installed Google Chrome. Headless Chrome won't lay out under
// ~500 px, so the page is 540x960 at a phone's pixel ratio.

import { chromium } from "@playwright/test";

const swipes = Number(process.argv[2] || 12);
const cpu = Number(process.argv[3] || 4);
const base = process.env.FOR_YOU_BASE || "http://127.0.0.1:4291";

const browser = await chromium.launch({ channel: "chrome", args: ["--autoplay-policy=no-user-gesture-required"] });
const context = await browser.newContext({ viewport: { width: 540, height: 960 }, deviceScaleFactor: 2, hasTouch: true });
const page = await context.newPage();
await page.goto(`${base}/app/?demo=1&signin=1&recap=off&tab=feed&foryou=${process.env.FY_STATE || "1"}&foryoudelay=20`);
await page.waitForTimeout(300);
const dialog = page.locator("#signInDialog[open]");
await ((await dialog.count()) ? dialog : page).getByRole("button", { name: /^sign in$/i }).first().click();
await page.waitForSelector(".fy-page.has-frame", { timeout: 20_000 });
await page.waitForTimeout(1500);

const cdp = await context.newCDPSession(page);
await cdp.send("Emulation.setCPUThrottlingRate", { rate: cpu });

await page.evaluate(() => {
    window.__fyFrames = [];
    window.__fyRecording = false;
    let last = 0;
    const loop = (time) => {
        if (window.__fyRecording && last) window.__fyFrames.push(time - last);
        last = time;
        requestAnimationFrame(loop);
    };
    requestAnimationFrame(loop);
    window.__fyEvents = [];
    new PerformanceObserver((list) => {
        for (const entry of list.getEntries()) window.__fyEvents.push({ name: entry.name, duration: entry.duration, target: entry.target?.dataset?.fyAction || (entry.target?.hasAttribute?.("data-fy-tap") ? "tap" : entry.target?.tagName) });
    }).observe({ type: "event", durationThreshold: 16, buffered: false });
    // What a long frame was busy with (Long Animation Frames), while swiping.
    window.__fyLong = [];
    try {
        new PerformanceObserver((list) => {
            for (const entry of list.getEntries()) {
                if (!window.__fyRecording || entry.duration < 34) continue;
                const script = [...(entry.scripts || [])].sort((a, b) => b.duration - a.duration)[0];
                window.__fyLong.push({
                    ms: Math.round(entry.duration), blockingMs: Math.round(entry.blockingDuration || 0),
                    renderMs: Math.round(entry.renderStart ? entry.startTime + entry.duration - entry.renderStart : 0),
                    script: script ? `${script.invoker || ""} ${String(script.sourceURL || "").split("/").slice(-2).join("/")}:${script.sourceFunctionName || ""} ${Math.round(script.duration)}ms` : null,
                });
            }
        }).observe({ type: "long-animation-frame", buffered: false });
    } catch (_) { /* LoAF unsupported */ }
});

const box = await page.locator("[data-fy-pager]").boundingBox();
const starts = [];
const positions = [];
for (let index = 0; index < swipes; index++) {
    await page.evaluate(() => { window.__fyRecording = true; });
    await cdp.send("Input.synthesizeScrollGesture", {
        x: Math.round(box.x + box.width / 2), y: Math.round(box.y + box.height * 0.75),
        yDistance: -Math.round(box.height * 0.6), speed: 2200, gestureSourceType: "touch",
    });
    // The swipe is released; snap finishes it. Time to the new post's first frame.
    const start = await page.evaluate(() => new Promise((resolve) => {
        const released = performance.now();
        const pager = document.querySelector("[data-fy-pager]");
        let done = false;
        const finish = (value) => { if (!done) { done = true; resolve(value); } };
        const check = () => {
            const current = window.__validForYou.debug().current;
            const page = document.querySelector(`[data-fy-page="${current}"]`);
            const video = page?.querySelector("video");
            if (!page) return setTimeout(check, 16);
            if (!video) return finish({ kind: "photo", ms: null });
            if (!video.paused && video.currentTime > 0 && video.readyState >= 2) {
                // Already presenting frames (it started mid-swipe).
                return video.requestVideoFrameCallback((now) => finish({ kind: "video", ms: Math.max(0, now - released), early: true }));
            }
            video.requestVideoFrameCallback((now) => finish({ kind: "video", ms: now - released }));
        };
        pager.addEventListener("scrollend", () => setTimeout(check, 0), { once: true });
        setTimeout(check, 400);
        setTimeout(() => {
            const current = window.__validForYou.debug().current;
            const video = document.querySelector(`[data-fy-page="${current}"] video`);
            finish({ kind: "timeout", ms: 5000, detail: video ? { paused: video.paused, readyState: video.readyState, time: video.currentTime } : { current, video: null, at: document.querySelector("[data-fy-pager]").scrollTop / document.querySelector("[data-fy-pager]").clientHeight, layerHidden: document.querySelector(".fy-layer").hidden, body: document.body.className, n: window.__validForYou.debug().posts.length } });
        }, 5000);
    }));
    starts.push(start);
    positions.push(await page.locator("[data-fy-pager]").evaluate((pager) => Math.round(pager.scrollTop / pager.clientHeight * 100) / 100));
    await page.waitForTimeout(250);
    await page.evaluate(() => { window.__fyRecording = false; });
    await page.waitForTimeout(500);
}

// Taps: sound on, pause, play, like (only these taps are counted).
await page.evaluate(() => { window.__fyEvents = []; });
const tapTarget = async () => {
    const id = await page.evaluate(() => window.__validForYou.debug().current);
    return page.locator(`[data-fy-page="${id}"]`);
};
await page.locator("[data-fy-pager]").evaluate((pager) => pager.scrollTo({ top: 0, behavior: "instant" }));
await page.waitForTimeout(1200);
for (const target of ["[data-fy-tap]", "[data-fy-tap]", "[data-fy-tap]", "[data-fy-action=like]", "[data-fy-action=like]"]) {
    const element = (await tapTarget()).locator(target);
    const tapBox = await element.boundingBox();
    await page.touchscreen.tap(tapBox.x + tapBox.width / 2, tapBox.y + Math.min(tapBox.height / 2, 300));
    await page.waitForTimeout(600);
}
await page.waitForTimeout(500);

const { frames, events, long } = await page.evaluate(() => ({ frames: window.__fyFrames, events: window.__fyEvents, long: window.__fyLong }));
const sorted = [...frames].sort((a, b) => a - b);
const pct = (p) => sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * p))];
const videoStarts = starts.filter((start) => start.kind === "video").map((start) => Math.round(start.ms));
const sortedStarts = [...videoStarts].sort((a, b) => a - b);
const taps = events.filter((event) => ["pointerdown", "pointerup", "click", "touchstart", "touchend"].includes(event.name));
const result = {
    cpuThrottle: `${cpu}x`,
    swipes,
    // Page index after each swipe: one page per swipe (scroll-snap-stop).
    positions,
    frames: {
        count: frames.length,
        medianMs: Math.round(pct(0.5) * 10) / 10,
        p95Ms: Math.round(pct(0.95) * 10) / 10,
        maxMs: Math.round(sorted.at(-1) * 10) / 10,
        over33ms: frames.filter((frame) => frame > 33.4).length,
        longFrames: long,
    },
    nextVideoStartMs: {
        samples: videoStarts,
        median: sortedStarts[Math.floor(sortedStarts.length / 2)],
        max: sortedStarts.at(-1),
        timeouts: starts.filter((start) => start.kind === "timeout").map((start) => start.detail),
    },
    // Event Timing duration: input delay + handlers + the next paint (8 ms granularity).
    tapResponseMs: {
        count: taps.filter((event) => event.name === "click").length,
        max: taps.length ? Math.round(Math.max(...taps.map((event) => event.duration))) : "all under 16 ms",
        over100: taps.filter((event) => event.duration > 100).length,
    },
};
console.log(JSON.stringify(result, null, 2));
await browser.close();
