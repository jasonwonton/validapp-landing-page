// Screenshots of every For You screen on the localhost demo, at phone sizes.
// Headless Chrome won't lay a page out narrower than ~500 px, so each phone
// size renders inside an iframe of that CSS size, zoomed 2x.
//
//   python3 -m http.server 4291 --bind 127.0.0.1   (from the repo root)
//   node scripts/capture-for-you.mjs <out-dir> [390x844,320x568,...] [screen,...]
//
// FOR_YOU_SCHEME=dark renders in dark mode (default light); FOR_YOU_TEXT=150
// renders at 150% page zoom (Safari's aA text size, Chrome's page zoom): the
// same phone, laid out 1.5x narrower and drawn 1.5x larger.
//
// Uses the installed Google Chrome (no Playwright browser download).

import { chromium } from "@playwright/test";
import { mkdir } from "node:fs/promises";

const out = process.argv[2] || "for-you-shots";
const sizes = (process.argv[3] || "390x844").split(",").map((size) => size.split("x").map(Number));
const only = process.argv[4] ? new Set(process.argv[4].split(",")) : null;
const base = process.env.FOR_YOU_BASE || "http://127.0.0.1:4291";
const scheme = process.env.FOR_YOU_SCHEME === "dark" ? "dark" : "light";
const textScale = Number(process.env.FOR_YOU_TEXT || 100);
const suffix = `${scheme === "dark" ? "-dark" : "-light"}${textScale !== 100 ? `-text${textScale}` : ""}`;
await mkdir(out, { recursive: true });

const browser = await chromium.launch({ channel: "chrome", args: ["--autoplay-policy=no-user-gesture-required"] });

async function frameFor(width, height, query, { refuseSound = false } = {}) {
    const page = await browser.newPage({ viewport: { width: width * 2 + 40, height: height * 2 + 40 }, colorScheme: scheme });
    // The browser's autoplay rule, for the sound-refused screen: unmuted play() is refused once.
    if (refuseSound) await page.addInitScript(() => {
        const play = HTMLMediaElement.prototype.play;
        let refused = false;
        HTMLMediaElement.prototype.play = function (...args) {
            if (!this.muted && !refused && this.classList.contains("fy-video")) { refused = true; return Promise.reject(new DOMException("refused", "NotAllowedError")); }
            return play.apply(this, args);
        };
    });
    const scale = textScale / 100;
    const [cssWidth, cssHeight] = [Math.round(width / scale), Math.round(height / scale)];
    // Same origin as the app, so the framed app keeps its first-party storage.
    await page.goto(`${base}/robots.txt`);
    await page.setContent(`<style>body{margin:0;background:#222}iframe{border:0;width:${cssWidth}px;height:${cssHeight}px;zoom:${2 * scale};display:block;margin:20px}</style><iframe allow="autoplay" src="${base}/app/?demo=1&signin=1&recap=off&tab=feed&${query}"></iframe>`);
    const frame = page.frames().find((item) => item !== page.mainFrame());
    await frame.waitForLoadState("load");
    await frame.waitForTimeout(400);
    const dialog = frame.locator("#signInDialog[open]");
    await ((await dialog.count()) ? dialog : frame).getByRole("button", { name: /^sign in$/i }).first().dispatchEvent("click");
    return { page, frame };
}

const screens = {
    feed: { query: "foryou=1", run: async (f) => { await f.waitForSelector(".fy-page.has-frame", { timeout: 8000 }); } },
    "sound-refused": { query: "foryou=1", refuseSound: true, run: async (f) => { await f.waitForSelector(".fy-page.has-frame", { timeout: 8000 }); await f.waitForTimeout(300); } },
    paused: { query: "foryou=1", run: async (f) => { await f.waitForSelector(".fy-page.has-frame", { timeout: 8000 }); const tap = f.locator(".fy-page [data-fy-tap]").first(); await tap.dispatchEvent("click"); await f.waitForTimeout(500); await tap.dispatchEvent("click"); await f.waitForTimeout(500); } },
    carousel: { query: "foryou=1", run: async (f) => { await f.waitForSelector(".fy-page.has-frame", { timeout: 8000 }); await f.evaluate(() => { const pager = document.querySelector("[data-fy-pager]"); pager.scrollTo({ top: pager.clientHeight * 2, behavior: "instant" }); }); await f.waitForTimeout(900); } },
    "caption-long": { query: "foryou=1", run: async (f) => { await f.waitForSelector(".fy-page.has-frame", { timeout: 8000 }); await f.evaluate(() => { const pager = document.querySelector("[data-fy-pager]"); pager.scrollTo({ top: pager.clientHeight * 3, behavior: "instant" }); }); await f.waitForTimeout(900); } },
    share: { query: "foryou=1", run: async (f) => { await f.waitForSelector(".fy-page.has-frame", { timeout: 8000 }); await f.locator(".fy-page [data-fy-action=share]").first().dispatchEvent("click"); await f.waitForSelector("[data-fy-chat]"); await f.waitForTimeout(400); } },
    report: { query: "foryou=1", run: async (f) => { await f.waitForSelector(".fy-page.has-frame", { timeout: 8000 }); await f.locator(".fy-page [data-fy-action=share]").first().dispatchEvent("click"); await f.getByRole("button", { name: "Report" }).dispatchEvent("click"); await f.waitForTimeout(400); } },
    "report-details": { query: "foryou=1", run: async (f) => { await f.waitForSelector(".fy-page.has-frame", { timeout: 8000 }); await f.locator(".fy-page [data-fy-action=share]").first().dispatchEvent("click"); await f.getByRole("button", { name: "Report" }).dispatchEvent("click"); await f.getByRole("button", { name: "Something else" }).dispatchEvent("click"); await f.waitForTimeout(400); } },
    "report-thanks": { query: "foryou=1", run: async (f) => { await f.waitForSelector(".fy-page.has-frame", { timeout: 8000 }); await f.locator(".fy-page [data-fy-action=share]").first().dispatchEvent("click"); await f.getByRole("button", { name: "Report" }).dispatchEvent("click"); await f.getByRole("button", { name: "Self-harm" }).dispatchEvent("click"); await f.waitForTimeout(600); } },
    support: { query: "foryou=1", run: async (f) => { await f.waitForSelector(".fy-page.has-frame", { timeout: 8000 }); await f.evaluate(() => window.dispatchEvent(new CustomEvent("valid:support-prompt", { detail: { kind: "self_harm" } }))); await f.waitForTimeout(500); } },
    "share-picked": { query: "foryou=1", run: async (f) => { await f.waitForSelector(".fy-page.has-frame", { timeout: 8000 }); await f.locator(".fy-page [data-fy-action=share]").first().dispatchEvent("click"); await f.waitForSelector("[data-fy-chat]"); await f.locator("[data-fy-chat]").nth(1).dispatchEvent("click"); await f.waitForTimeout(400); } },
    comments: { query: "foryou=1", run: async (f) => { await f.waitForSelector(".fy-page.has-frame", { timeout: 8000 }); await f.locator(".fy-page [data-fy-action=comments]").first().dispatchEvent("click"); await f.waitForTimeout(700); } },
    profile: { query: "foryou=1", run: async (f) => { await f.waitForSelector(".fy-page.has-frame", { timeout: 8000 }); await f.locator(".fy-page .fy-avatar-button").first().dispatchEvent("click"); await f.waitForSelector(".fy-tile"); await f.waitForTimeout(500); } },
    "profile-options": { query: "foryou=1", run: async (f) => { await f.waitForSelector(".fy-page.has-frame", { timeout: 8000 }); await f.locator(".fy-page .fy-avatar-button").first().dispatchEvent("click"); await f.waitForSelector(".fy-tile"); await f.locator("[data-fy-profile-menu]").dispatchEvent("click"); await f.waitForTimeout(400); } },
    "profile-private": { query: "foryou=1", run: async (f) => { await f.waitForSelector(".fy-page.has-frame", { timeout: 8000 }); await f.evaluate(() => { const pager = document.querySelector("[data-fy-pager]"); pager.scrollTo({ top: pager.clientHeight * 2, behavior: "instant" }); }); await f.waitForTimeout(900); await f.locator(".fy-page:nth-child(3) .fy-avatar-button").dispatchEvent("click"); await f.waitForSelector(".fy-private-card"); await f.waitForTimeout(400); } },
    "list-player": { query: "foryou=1", run: async (f) => { await f.waitForSelector(".fy-page.has-frame", { timeout: 8000 }); await f.locator(".fy-page .fy-avatar-button").first().dispatchEvent("click"); await f.waitForSelector(".fy-tile"); await f.locator(".fy-tile").nth(1).dispatchEvent("click"); await f.waitForTimeout(1200); } },
    loading: { query: "foryou=1&foryoudelay=60000", run: async (f) => { await f.waitForSelector(".fy-state-loading"); await f.waitForTimeout(300); } },
    empty: { query: "foryou=empty", run: async (f) => { await f.waitForSelector(".fy-state-card"); } },
    failed: { query: "foryou=fail", run: async (f) => { await f.waitForSelector(".fy-state-card"); } },
    end: { query: "foryou=short", run: async (f) => { await f.waitForSelector(".fy-page.has-frame", { timeout: 8000 }); await f.evaluate(() => { const pager = document.querySelector("[data-fy-pager]"); pager.scrollTo({ top: pager.scrollHeight, behavior: "instant" }); }); await f.waitForTimeout(900); } },
    "watch-only": { query: "foryou=watch", run: async (f) => { await f.waitForSelector(".fy-page.has-frame", { timeout: 8000 }); } },
    "feed-switch": { query: "foryou=1", run: async (f) => { await f.waitForSelector(".fy-page.has-frame", { timeout: 8000 }); await f.locator(".fy-layer [data-fy-mode=feed]").dispatchEvent("click"); await f.waitForTimeout(500); } },
};

for (const [width, height] of sizes) {
    for (const [name, screen] of Object.entries(screens)) {
        if (only && !only.has(name)) continue;
        const { page, frame } = await frameFor(width, height, screen.query, screen);
        try {
            await screen.run(frame);
            await page.locator("iframe").screenshot({ path: `${out}/${name}-${width}x${height}${suffix}.png` });
            console.log(`${name} ${width}x${height}`);
        } catch (error) {
            console.log(`FAILED ${name} ${width}x${height}: ${error.message.split("\n")[0]}`);
            await page.locator("iframe").screenshot({ path: `${out}/FAILED-${name}-${width}x${height}${suffix}.png` }).catch(() => null);
        } finally {
            await page.close();
        }
    }
}
await browser.close();
