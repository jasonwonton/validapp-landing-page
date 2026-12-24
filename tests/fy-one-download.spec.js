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
    const modules = sourceModules("for-you/controller.js");
    const asked = [], checks = [], gone = new Set();
    const edge = await listen(async (req, res) => {
        const [, kind, n] = /^\/(clip|poster)-(\d+)/.exec(req.url);
        res.setHeader("access-control-allow-origin", "*");
        if (req.method === "OPTIONS") {
            checks.push(`${kind} ${n}`);
            return res.writeHead(204, { "access-control-allow-headers": "x-valid-media-key, range", "access-control-max-age": "86400" }).end();
        }
        asked.push(`${kind} ${n}`);
        if (gone.has(`${kind} ${n}`)) return res.writeHead(403).end();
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
        origin: edge.origin, asked, checks, gone, counts: () => counts(asked),
        clips: () => asked.filter((name) => name.startsWith("clip")).length,
        async go(at) { await page.evaluate((index) => pager.scrollToIndex(index, { smooth: false }), at); },
        async moving(at) { await expect.poll(() => page.evaluate(() => window.moving())).toBe(at); },
        offline() { edge.server.closeAllConnections(); edge.server.close(); },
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
    const before = [feed.asked.length, feed.checks.length];
    for (let at = 7; at >= 3; at--) { await feed.go(at); await feed.moving(at); await page.waitForTimeout(500); }
    // Three loops of a two-second clip.
    await page.waitForTimeout(6500);
    for (let at = 4; at <= 8; at++) { await feed.go(at); await feed.moving(at); await page.waitForTimeout(300); }
    // Nothing for the posts seen, or for the next one: only someone quick gets the ones after that ahead of time.
    const seen = (name) => Number(name.split(" ")[1]) <= 9;
    expect(feed.asked.slice(before[0]).filter(seen)).toEqual([]);
    expect(feed.checks.slice(before[1]).filter(seen)).toEqual([]);
    expect(Object.values(feed.counts()).every((times) => times === 1)).toBe(true);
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

// Going back plays from memory, so a post that is gone has to be caught there.
// The app's own post player, with a made-up API that says what is still up.
test.describe("a clip in memory whose post is gone", () => {
    async function openPosts(page) {
        const feed = await open(page);
        await page.evaluate(async (origin) => {
            pager.destroy();
            const { createPostPlayer } = await import("/app/for-you/controller.js");
            // A minute passes when the test says so.
            const { now } = performance;
            window.later = 0;
            performance.now = () => now.call(performance) + window.later;
            window.answers = { gone: new Set(), down: false, asked: [] };
            const posts = Array.from({ length: 12 }, (_, at) => ({
                id: String(at), kind: "video", caption: "", counts: {}, hashtags: [], owner: { user_id: `maker-${at}`, username: "o", identity_kind: "alt" },
                media: [{ content_type: "video/mp4", width: 720, height: 1280, request_headers: { "x-valid-media-key": "fixture" }, thumbnail_url: `${origin}/poster-${at}.jpg?v=f`, url: `${origin}/clip-${at}.mp4?v=f` }],
            }));
            const nothing = () => {};
            const hooks = {
                hearts: { stale: new WeakSet(), apply: nothing, toggle: nothing }, friendBlocked: () => false,
                reposts: { preview: () => null, subscribe: () => nothing, enabled: () => false, retryFor: () => null, apply: nothing },
                actorCheck: async () => true, turnOff: nothing, removePost: (id) => player.remove((post) => post.id === id),
            };
            const api = {
                userId: () => "viewer",
                refreshPosts: async (ids) => {
                    answers.asked.push(...ids);
                    if (answers.down) throw Object.assign(new Error("offline"), { status: 0 });
                    return { posts: posts.filter(({ id }) => ids.includes(id) && !answers.gone.has(id)).map((post) => structuredClone(post)) };
                },
            };
            window.player = createPostPlayer({ root: document.getElementById("r"), api, mediaKeys: keys, outbox: () => null, selection: () => null, hooks, sound: { on: false, set: nothing } });
            window.pager = player.pager;
            player.setPosts(posts, { end: { kind: "end" } });
            player.show();
        }, feed.origin);
        await feed.moving(0);
        for (let at = 1; at <= 6; at++) { await feed.go(at); await feed.moving(at); await page.waitForTimeout(500); }
        return feed;
    }
    const shown = (page) => page.evaluate(() => player.posts.map(({ id }) => id));
    /** A new player that asks for this clip: "played", from memory or the host, or "refused". A fresh link each time (Chrome keeps what a player had). */
    let asks = 0;
    const askFor = (page, feed, at) => page.evaluate((src) => new Promise((resolve) => {
        const video = document.createElement("video");
        Object.assign(video, { muted: true, crossOrigin: "anonymous", onloadeddata: () => resolve("played"), onerror: () => resolve("refused"), src });
        video.load();
    }), `${feed.origin}/clip-${at}.mp4?v=f&again=${asks += 1}`);
    const hasPicture = (page, id) => page.evaluate((post) => (pager.videoFor(post)?.readyState || 0) >= 2, id);

    test("within a minute nobody is asked; after it the post leaves, and its clip can't come back from memory", async ({ page }) => {
        const feed = await openPosts(page);
        await feed.go(3);
        await feed.moving(3);
        await page.waitForTimeout(600);
        expect(await page.evaluate(() => answers.asked)).toEqual([]);
        await feed.go(6);
        await feed.moving(6);
        expect(await askFor(page, feed, 2)).toBe("played");
        // Taken down, or its creator blocked: our API leaves it out, and the host refuses it.
        feed.gone.add("clip 2");
        await page.evaluate(() => { answers.gone.add("2"); window.later = 61_000; });
        await feed.go(3);
        // The one before it is asked about too, so it is gone before anyone gets there.
        await expect.poll(() => shown(page)).not.toContain("2");
        const asked = await page.evaluate(() => answers.asked);
        expect(asked).toEqual(expect.arrayContaining(["3", "2"]));
        expect(new Set(asked).size).toBe(asked.length);
        expect(await askFor(page, feed, 2)).toBe("refused");
        feed.close();
    });

    test("landing right on it, it stops as the answer comes", async ({ page }) => {
        const feed = await openPosts(page);
        feed.gone.add("clip 2");
        await page.evaluate(() => { answers.gone.add("2"); window.later = 61_000; });
        await feed.go(2);
        await expect.poll(() => shown(page)).not.toContain("2");
        expect(await page.locator("[data-fy-page='2']").count()).toBe(0);
        expect(await askFor(page, feed, 2)).toBe("refused");
        feed.close();
    });

    test("blocking a creator, or deleting a post, empties it from memory at once", async ({ page }) => {
        const feed = await openPosts(page);
        feed.gone.add("clip 4");
        await page.evaluate(() => player.remove((post) => post.owner.user_id === "maker-4"));
        await page.waitForTimeout(300);
        expect(await shown(page)).not.toContain("4");
        expect(await askFor(page, feed, 4)).toBe("refused");
        feed.close();
    });

    test("no answer from us: the host decides, refusing one clip and allowing the next", async ({ page }) => {
        const feed = await openPosts(page);
        const askedFor = (at) => feed.asked.filter((name) => name === `clip ${at}`).length;
        feed.gone.add("clip 2");
        await page.evaluate(() => { answers.down = true; window.later = 61_000; });
        await feed.go(2);
        await expect.poll(() => askedFor(2)).toBeGreaterThan(1);
        await page.waitForTimeout(800);
        expect(await hasPicture(page, "2")).toBe(false);
        // A few tries, never a loop.
        const tries = askedFor(2);
        await page.waitForTimeout(2500);
        expect(askedFor(2)).toBe(tries);
        expect(tries).toBeLessThanOrEqual(4);
        await feed.go(3);
        await feed.moving(3);
        await expect.poll(() => askedFor(3)).toBe(2);
        await feed.moving(3);
        feed.close();
    });

    test("offline, after that minute, it doesn't play from memory", async ({ page }) => {
        const feed = await openPosts(page);
        await page.evaluate(() => { answers.down = true; window.later = 61_000; });
        feed.offline();
        await feed.go(2);
        await page.waitForTimeout(2500);
        expect(await hasPicture(page, "2")).toBe(false);
        feed.close();
    });
});
