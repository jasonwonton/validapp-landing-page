import { test, expect } from "@playwright/test";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { sourceModules } from "./fixtures/app-modules.js";

// What a session of For You asks the media host for, in Chrome: every request
// costs money and a wait. One download a clip, none for going back or a loop,
// none for a clip flicked past (app/for-you/player.js and keptClip in
// app/service-worker.js). The real worker, player and clips; a made-up host.
test.use({ serviceWorkers: "allow", trace: "off" });
test.skip(({ browserName }) => browserName !== "chromium", "only Chrome's worker keeps clips");

const listen = async (handler) => {
    const server = createServer(handler);
    await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
    return { server, origin: `http://127.0.0.1:${server.address().port}` };
};

async function open(page, { clips = 30 } = {}) {
    const files = process.env.PLAYWRIGHT_DIST ? `${process.env.PLAYWRIGHT_DIST}/` : "";
    const worker = await readFile(`${files}app/service-worker.js`, "utf8");
    const films = await Promise.all([1, 2, 3, 4, 5].map((n) => readFile(new URL(`./fixtures/for-you/clip${n}-720.mp4`, import.meta.url))));
    const poster = await readFile(new URL("./fixtures/for-you/clip1-poster.jpg", import.meta.url));
    const modules = sourceModules("for-you/player.js", "for-you/contract.js");
    const asked = [], checks = [];
    const edge = await listen(async (req, res) => {
        const [, kind, n] = /^\/(clip|poster)-(\d+)/.exec(req.url);
        res.setHeader("access-control-allow-origin", "*");
        if (req.method === "OPTIONS") {
            checks.push(`${kind} ${n}`);
            return res.writeHead(204, { "access-control-allow-headers": "x-valid-media-key, range", "access-control-max-age": "86400" }).end();
        }
        asked.push(`${kind} ${n}`);
        await new Promise((resolve) => setTimeout(resolve, 40));
        const body = kind === "poster" ? poster : films[n % 5], from = Number(/^bytes=(\d+)-/.exec(req.headers.range || "")?.[1] || 0);
        res.writeHead(req.headers.range ? 206 : 200, {
            "content-type": kind === "poster" ? "image/jpeg" : "video/mp4", "cache-control": "private, no-store", "accept-ranges": "bytes", "content-length": body.length - from,
            "access-control-expose-headers": "accept-ranges, content-length, content-range", ...(req.headers.range ? { "content-range": `bytes ${from}-${body.length - 1}/${body.length}` } : {}),
        }).end(body.subarray(from));
    });
    const site = await listen((req, res) => {
        const path = new URL(req.url, "http://x").pathname;
        const text = path === "/app/service-worker.js" ? worker.replaceAll("https://stories.validappcdn.com", edge.origin) : modules.get(path);
        res.writeHead(200, { "content-type": text ? "text/javascript" : "text/html" }).end(text || `<!doctype html><style>body{margin:0}#r{width:360px;height:600px;overflow-y:scroll;scroll-snap-type:y mandatory}
            .fy-page{display:block;position:relative;height:600px;scroll-snap-align:start;scroll-snap-stop:always;overflow:hidden}.fy-page video{width:100%;height:500px}</style><div id="r"></div>`);
    });
    await page.goto(`${site.origin}/app/`);
    await page.evaluate(() => navigator.serviceWorker.register("/app/service-worker.js").then(() => null));
    await page.waitForFunction(() => Boolean(navigator.serviceWorker.controller));
    await page.evaluate(async ({ origin, clips }) => {
        const [{ createPager }, { createMediaKeys }] = await Promise.all([import("/app/for-you/player.js"), import("/app/for-you/contract.js")]);
        const headers = { "x-valid-media-key": "fixture" };
        window.keys = createMediaKeys();
        keys.handHeaders(`${origin}/clip-0.mp4`, headers);
        await keys.ready();
        window.pager = createPager({ root: document.getElementById("r"), soundOn: () => false });
        pager.setPosts(Array.from({ length: clips }, (_, at) => ({
            id: String(at), kind: "video", caption: "", counts: {}, hashtags: [], owner: { user_id: "o", username: "o" },
            media: [{ content_type: "video/mp4", width: 720, height: 1280, request_headers: headers, thumbnail_url: `${origin}/poster-${at}.jpg?v=f`, url: `${origin}/clip-${at}.mp4?v=f` }],
        })), { end: { kind: "end" } });
        window.moving = () => { const video = pager.activeVideo(); return Boolean(video) && !video.paused && video.currentTime > 0.05 ? pager.activeIndex() : null; };
    }, { origin: edge.origin, clips });
    const counts = (list) => list.reduce((all, name) => ({ ...all, [name]: (all[name] || 0) + 1 }), {});
    return {
        asked, checks, counts: () => counts(asked),
        clips: () => asked.filter((name) => name.startsWith("clip")).length,
        async go(at) { await page.evaluate((index) => pager.scrollToIndex(index, { smooth: false }), at); },
        async moving(at) { await expect.poll(() => page.evaluate(() => window.moving())).toBe(at); },
        close() { for (const { server } of [site, edge]) { server.closeAllConnections(); server.close(); } },
    };
}

test("every clip is downloaded once; going back five and looping ask for nothing", async ({ page }) => {
    const feed = await open(page);
    await feed.moving(0);
    for (let at = 1; at <= 8; at++) { await feed.go(at); await feed.moving(at); await page.waitForTimeout(700); }
    await page.waitForTimeout(1600);
    expect(Object.entries(feed.counts()).filter(([, times]) => times > 1)).toEqual([]);
    expect(feed.clips()).toBeLessThanOrEqual(8 + 3);
    const before = feed.asked.length + feed.checks.length;
    for (let at = 7; at >= 3; at--) { await feed.go(at); await feed.moving(at); await page.waitForTimeout(500); }
    // Three loops of a two-second clip.
    await page.waitForTimeout(6500);
    for (let at = 4; at <= 8; at++) { await feed.go(at); await feed.moving(at); await page.waitForTimeout(300); }
    expect(feed.asked.slice(before - feed.checks.length).filter((name) => name.startsWith("clip"))).toEqual([]);
    expect(feed.asked.length + feed.checks.length).toBe(before);
    feed.close();
});

test("flicking past ten clips downloads only the one landed on and its neighbours", async ({ page }) => {
    const feed = await open(page);
    await feed.moving(0);
    await page.waitForTimeout(1600);
    const had = new Set(feed.asked);
    for (let at = 1; at <= 10; at++) { await feed.go(at); await page.waitForTimeout(120); }
    await feed.moving(10);
    await page.waitForTimeout(1500);
    const fresh = feed.asked.filter((name) => name.startsWith("clip") && !had.has(name));
    // Loaded before it got fast, the one landed on, and the ones beside it.
    expect(new Set(fresh).size).toBe(fresh.length);
    expect(fresh.filter((name) => Number(name.split(" ")[1]) > 3 && Number(name.split(" ")[1]) < 9)).toEqual([]);
    expect(fresh).toContain("clip 10");
    expect(fresh).toContain("clip 11");
    expect(Object.values(feed.counts()).every((times) => times === 1)).toBe(true);
    feed.close();
});

test("a removed post's clip leaves the worker's memory", async ({ page }) => {
    const feed = await open(page);
    await feed.moving(0);
    await expect.poll(() => feed.clips()).toBeGreaterThan(1);
    const url = await page.evaluate(() => pager.videoFor("0").currentSrc);
    // A fresh link each time, or Chrome itself may reuse what the last player had.
    const again = (link) => page.evaluate(async (src) => {
        const video = Object.assign(document.createElement("video"), { muted: true, crossOrigin: "anonymous", src });
        await new Promise((resolve, reject) => { video.onloadeddata = resolve; video.onerror = () => reject(video.error); });
        video.removeAttribute("src"); video.load();
    }, `${url}&t=${link}`);
    await again(1);
    expect(feed.counts()["clip 0"]).toBe(1);
    await page.evaluate((src) => { pager.setPosts([], { end: null }); keys.forgetClips([src]); }, url);
    // The message and the next request reach the worker by different roads.
    await page.waitForTimeout(300);
    await again(2);
    expect(feed.counts()["clip 0"]).toBe(2);
    feed.close();
});
