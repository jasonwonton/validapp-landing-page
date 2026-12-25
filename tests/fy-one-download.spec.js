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

const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const listen = async (handler) => {
    const server = createServer(handler);
    await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
    return { server, origin: `http://127.0.0.1:${server.address().port}` };
};

async function open(page, { clips = 30, rate = 0 } = {}) {
    const files = process.env.PLAYWRIGHT_DIST ? `${process.env.PLAYWRIGHT_DIST}/` : "";
    const worker = await readFile(`${files}app/service-worker.js`, "utf8");
    const films = await Promise.all([1, 2, 3, 4, 5].map((n) => readFile(new URL(`./fixtures/for-you/clip${n}-720.mp4`, import.meta.url))));
    const poster = await readFile(new URL("./fixtures/for-you/clip1-poster.jpg", import.meta.url));
    const modules = sourceModules("for-you/controller.js");
    const asked = [], checks = [], gone = new Set(), expired = new Set();
    // `rate`: bytes every 50 ms, 0 for all at once. `failing`: "drop" or a status.
    const host = { rate, failing: null, ranges: [] };
    const edge = await listen(async (req, res) => {
        const [, kind, n] = /^\/(clip|poster)-(\d+)/.exec(req.url);
        res.setHeader("access-control-allow-origin", "*");
        if (req.method === "OPTIONS") {
            checks.push(`${kind} ${n}`);
            return res.writeHead(204, { "access-control-allow-headers": "x-valid-media-key, range", "access-control-max-age": "86400" }).end();
        }
        asked.push(`${kind} ${n}`);
        const body = kind === "poster" ? poster : films[n % 5], from = Number(/^bytes=(\d+)-/.exec(req.headers.range || "")?.[1] || 0);
        if (kind === "clip") host.ranges.push([Number(n), from]);
        if (host.failing === "drop") return req.socket.destroy();
        if (host.failing) return res.writeHead(host.failing).end();
        if (gone.has(`${kind} ${n}`) || expired.has(new URL(req.url, "http://x").searchParams.get("t"))) return res.writeHead(403).end();
        await pause(40);
        res.writeHead(req.headers.range ? 206 : 200, {
            "content-type": kind === "poster" ? "image/jpeg" : "video/mp4", "cache-control": "private, no-store", "accept-ranges": "bytes", "content-length": body.length - from,
            "access-control-expose-headers": "accept-ranges, content-length, content-range", ...(req.headers.range ? { "content-range": `bytes ${from}-${body.length - 1}/${body.length}` } : {}),
        });
        if (!host.rate || kind === "poster") return res.end(body.subarray(from));
        for (let at = from; at < body.length; at += host.rate) {
            if (host.failing || res.destroyed) return req.socket.destroy();
            res.write(body.subarray(at, at + host.rate));
            await pause(50);
        }
        res.end();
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
        origin: edge.origin, asked, checks, gone, expired, host, counts: () => counts(asked),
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
    async function openPosts(page, { to = 6, rate = 0, owners = "alt" } = {}) {
        const feed = await open(page, { rate });
        await page.evaluate(async ({ origin, owners }) => {
            pager.destroy();
            const { createPostPlayer } = await import("/app/for-you/controller.js");
            // A minute passes when the test says so, and the one after For You left the screen is a second.
            const { now } = performance, { setTimeout: wait } = window;
            window.later = 0;
            performance.now = () => now.call(performance) + window.later;
            window.setTimeout = (run, ms, ...rest) => wait(run, ms === 60_000 ? 1000 : ms, ...rest);
            window.answers = { gone: new Set(), down: false, slow: 150, asked: [], together: [] };
            // As from our API: every answer has a new link.
            let link = 0;
            const make = (at) => ({
                id: String(at), kind: "video", caption: "", counts: {}, hashtags: [], sound: { id: "s" }, owner: { user_id: `maker-${at}`, username: "o", identity_kind: owners },
                media: [{ content_type: "video/mp4", width: 720, height: 1280, request_headers: { "x-valid-media-key": "fixture" }, thumbnail_url: `${origin}/poster-${at}.jpg?v=f`, url: `${origin}/clip-${at}.mp4?v=f&t=${link}` }],
            });
            const posts = Array.from({ length: 12 }, (_, at) => make(at));
            const nothing = () => {};
            const hooks = {
                hearts: { stale: new WeakSet(), apply: nothing, toggle: nothing }, friendBlocked: () => false,
                reposts: { preview: () => null, subscribe: () => nothing, enabled: () => false, retryFor: () => null, apply: nothing },
                // A profile or a sound's page over the feed, until the test closes it.
                discoverOn: true, openFriend: () => new Promise((resolve) => { window.closeOver = resolve; }), openSound: () => new Promise((resolve) => { window.closeOver = resolve; }),
                actorCheck: async () => true, turnOff: nothing, removePost: (id) => player.remove((post) => post.id === id),
            };
            const api = {
                userId: () => "viewer", account: () => "viewer", shareSession: () => () => true,
                refreshPosts: async (ids) => {
                    answers.asked.push(...ids);
                    answers.together.push(ids);
                    await new Promise((resolve) => wait(resolve, answers.slow));
                    if (answers.down) throw Object.assign(new Error("offline"), { status: 0 });
                    link += 1;
                    return { posts: ids.filter((id) => !answers.gone.has(id)).map((id) => make(Number(id))) };
                },
                // A main account's post is read by itself.
                post: async (id) => {
                    const { posts: [post] } = await api.refreshPosts([id]);
                    if (!post) throw Object.assign(new Error("gone"), { status: 404, detail: { code: "post_unavailable" } });
                    return post;
                },
            };
            window.player = createPostPlayer({ root: document.getElementById("r"), api, mediaKeys: keys, outbox: () => null, selection: () => null, hooks, sound: { on: false, set: nothing } });
            window.pager = player.pager;
            player.setPosts(posts, { end: { kind: "end" } });
            player.show();
            // For how many frames did this post's clip play on screen, and how long after it came up did it move?
            window.frames = {};
            window.waited = {};
            (function look() {
                const post = pager.activePost(), video = post && pager.videoFor(post.id);
                if (post && post.id !== window.on) Object.assign(window, { on: post.id, cameUp: Date.now(), from: video?.currentTime || 0 });
                if (video && !video.paused && video.currentTime > 0) {
                    frames[post.id] = (frames[post.id] || 0) + 1;
                    if (video.currentTime !== from && !(post.id in waited)) waited[post.id] = Date.now() - cameUp;
                }
                requestAnimationFrame(look);
            })();
        }, { origin: feed.origin, owners });
        await feed.moving(0);
        for (let at = 1; at <= to; at++) { await feed.go(at); await feed.moving(at); await page.waitForTimeout(500); }
        return feed;
    }
    /**
     * A finger's swipe to the next post (1) or the one before (-1). It says itself how fast it is: a third of a
     * screen turns the page only if it is quick, and a busy computer would make it slow.
     */
    async function swipe(page, way) {
        const cdp = await page.context().newCDPSession(page), began = Date.now();
        const touch = (type, step) => cdp.send("Input.dispatchTouchEvent", { type, timestamp: (began + step * 16) / 1000, touchPoints: type === "touchEnd" ? [] : [{ x: 180, y: 300 - way * step * 24 }] });
        await touch("touchStart", 0);
        for (let step = 1; step <= 10; step++) { await touch("touchMove", step); await page.waitForTimeout(12); }
        await touch("touchEnd", 11);
        await cdp.detach();
    }
    const at = (page) => page.evaluate(() => pager.activePost()?.id);
    const frames = (page, id) => page.evaluate((post) => frames[post] || 0, id);
    const shown = (page) => page.evaluate(() => player.posts.map(({ id }) => id));
    /** A new player that asks for this clip: "played", from memory or the host, or "refused". A fresh link each time (Chrome keeps what a player had). */
    let asks = 0;
    const askFor = (page, feed, at) => page.evaluate((src) => new Promise((resolve) => {
        const video = document.createElement("video");
        Object.assign(video, { muted: true, crossOrigin: "anonymous", onloadeddata: () => resolve("played"), onerror: () => resolve("refused"), src });
        video.load();
    }), `${feed.origin}/clip-${at}.mp4?v=f&again=${asks += 1}`);
    /** How long the clip took to move once it was the one on screen. */
    async function waited(page, id) {
        await expect.poll(() => page.evaluate((post) => post in waited, id), { timeout: 8000 }).toBe(true);
        return page.evaluate((post) => waited[post], id);
    }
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

    test("landing right on it, from any distance, it never moves", async ({ page }) => {
        const feed = await openPosts(page);
        feed.gone.add("clip 2");
        await page.evaluate(() => { answers.gone.add("2"); window.later = 61_000; window.frames = {}; });
        await feed.go(2);
        await expect.poll(() => shown(page)).not.toContain("2");
        expect(await frames(page, "2")).toBe(0);
        expect(await page.locator("[data-fy-page='2']").count()).toBe(0);
        expect(await askFor(page, feed, 2)).toBe("refused");
        feed.close();
    });

    test("met again on the way forward, it never moves", async ({ page }) => {
        const feed = await openPosts(page);
        for (const index of [5, 4, 3, 2, 1]) { await feed.go(index); await feed.moving(index); await page.waitForTimeout(400); }
        feed.gone.add("clip 5");
        await page.evaluate(() => { answers.gone.add("5"); window.later = 61_000; window.frames = {}; });
        for (const index of [2, 3, 4]) { await swipe(page, 1); await feed.moving(index); await page.waitForTimeout(600); }
        await swipe(page, 1);
        await expect.poll(() => at(page)).toBe("6");
        expect(await frames(page, "5")).toBe(0);
        // Asked about before anyone got there: no post waited.
        expect(await shown(page)).not.toContain("5");
        feed.close();
    });

    // The ones either side wait in players of their own.
    for (const [how, slow] of [["in 1 s", 1000], ["in 3 s", 3000], ["with an error", 150], ["not at all, offline", 150]]) test(`after more than a minute on one clip, the ones beside it play at once and are not downloaded again: our API answers ${how}`, async ({ page }) => {
        const feed = await openPosts(page, { to: 5 });
        await expect.poll(async () => await hasPicture(page, "4") && await hasPicture(page, "6")).toBe(true);
        await page.evaluate((ms) => { Object.assign(answers, { slow: ms, down: ms === 150 }); window.later = 61_000; window.waited = {}; }, slow);
        if (how.endsWith("offline")) feed.offline();
        // Watching on asks nobody.
        await page.waitForTimeout(1000);
        expect(await page.evaluate(() => answers.asked)).toEqual([]);
        const took = {};
        for (const [way, id] of [[1, "6"], [-1, "5"], [-1, "4"]]) {
            await page.evaluate((post) => { delete waited[post]; }, id);
            await swipe(page, way);
            took[id] = await waited(page, id);
            await page.waitForTimeout(id === "6" ? 2500 : 900);
            // It plays on, whatever came of the question.
            const [then, later] = await page.evaluate(async () => { const video = pager.activeVideo(), then = video.currentTime; await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(resolve)))); return [then, video.currentTime]; });
            expect(later).not.toBe(then);
        }
        console.log("moved after", JSON.stringify(took), "ms");
        expect(Math.max(...Object.values(took))).toBeLessThan(350);
        for (const id of [4, 5, 6]) {
            expect(await page.locator(`[data-fy-page='${id}'] [data-fy-pill]:not([hidden])`).count()).toBe(0);
            expect(feed.counts()[`clip ${id}`]).toBe(1);
        }
        // Asked about all the same, and once: not again and again while we don't answer.
        const asked = await page.evaluate(() => answers.asked);
        expect(asked).toEqual(expect.arrayContaining(["4", "6"]));
        for (const id of ["4", "5", "6"]) expect(asked.filter((one) => one === id).length).toBeLessThanOrEqual(1);
        feed.close();
    });

    for (const [way, name, owners] of [[1, "on", "alt"], [-1, "back", "alt"], [1, "on", "main"]]) test(`after more than a minute on one clip, the one swiped ${name} to leaves with the answer if it is gone, and stays if it is not (${owners} account)`, async ({ page }) => {
        const feed = await openPosts(page, { to: 5, owners });
        const next = String(5 + way), other = String(5 - way);
        await expect.poll(async () => await hasPicture(page, next) && await hasPicture(page, other)).toBe(true);
        feed.gone.add(`clip ${next}`);
        await page.evaluate((id) => { answers.gone.add(id); answers.slow = 1000; window.later = 61_000; window.frames = {}; }, next);
        await swipe(page, way);
        await expect.poll(() => shown(page)).not.toContain(next);
        await expect.poll(() => at(page)).not.toBe(next);
        // Asked as the finger started, for that way only, and each post once. Its clip can't come back from memory.
        const asked = await page.evaluate(() => answers.asked);
        expect(asked.slice(0, 2)).toEqual([next, String(5 + 2 * way)]);
        expect(new Set(asked).size).toBe(asked.length);
        expect(await askFor(page, feed, next)).toBe("refused");
        // The one that took its place plays, and so does the other side, from memory. (Not in the middle of this swipe.)
        const now = await at(page), before = feed.asked.length;
        await expect.poll(() => frames(page, now)).toBeGreaterThan(0);
        await page.waitForTimeout(700);
        await page.evaluate((id) => pager.scrollToIndex(player.posts.findIndex((post) => post.id === id), { smooth: false }), other);
        await expect.poll(() => frames(page, other)).toBeGreaterThan(0);
        expect(feed.asked.slice(before).filter((name) => name === `clip ${other}`)).toEqual([]);
        feed.close();
    });

    test("an answer in time takes a removed clip away before anyone gets there", async ({ page }) => {
        const feed = await openPosts(page, { to: 5 });
        feed.gone.add("clip 6");
        await page.evaluate(() => { answers.gone.add("6"); answers.slow = 50; window.later = 61_000; window.frames = {}; });
        await swipe(page, 1);
        await expect.poll(() => at(page)).toBe("7");
        expect(await frames(page, "6")).toBe(0);
        feed.close();
    });

    test("back from another app after more than a minute, both ways are asked about in one request, so neither waits", async ({ page }) => {
        const feed = await openPosts(page, { to: 5 });
        await page.evaluate(() => { player.hide(); answers.slow = 400; window.later = 61_000; window.waited = {}; player.show(); });
        await expect.poll(() => page.evaluate(() => answers.together)).toEqual([["6", "7", "4"]]);
        await page.waitForTimeout(500);
        await page.evaluate(() => { answers.slow = 3000; });
        await swipe(page, -1);
        expect(await waited(page, "4")).toBeLessThan(350);
        await page.waitForTimeout(700);
        await swipe(page, 1);
        await feed.moving(5);
        await page.waitForTimeout(700);
        await swipe(page, 1);
        expect(await waited(page, "6")).toBeLessThan(350);
        feed.close();
    });

    test("after a jump back, looking again at the same post still asks about the ones further back", async ({ page }) => {
        const feed = await openPosts(page);
        await feed.go(3);
        await feed.moving(3);
        await page.waitForTimeout(700);
        await page.evaluate(() => { window.later = 61_000; document.getElementById("r").dispatchEvent(new Event("scrollend")); });
        await expect.poll(() => page.evaluate(() => answers.asked.length)).toBeGreaterThan(0);
        await page.waitForTimeout(400);
        expect(await page.evaluate(() => answers.asked)).toEqual(["2", "1"]);
        feed.close();
    });

    // A clip from memory keeps still until our answer. It isn't paused, so it plays when that page closes.
    for (const over of ["profile", "sound"]) for (const [when, open] of [["after", 1600], ["before", 150]]) test(`a ${over} page opened over a clip that waits, closed ${when} the answer: it plays`, async ({ page }) => {
        const feed = await openPosts(page, { owners: over === "profile" ? "main" : "alt" });
        await page.evaluate(() => { answers.slow = 1000; window.later = 61_000; window.frames = {}; });
        await feed.go(2);
        await expect.poll(() => at(page)).toBe("2");
        await page.waitForTimeout(150);
        await page.evaluate((action) => pager.page("2").querySelector(`[data-fy-action=${action}]`).click(), over);
        await expect.poll(() => page.evaluate(() => player.covered())).toBe(true);
        await page.waitForTimeout(open);
        expect(await frames(page, "2")).toBe(0);
        await page.evaluate(() => closeOver());
        await expect.poll(() => frames(page, "2")).toBeGreaterThan(10);
        // One the viewer paused stays so.
        await page.evaluate(() => { pager.togglePlay(); pager.page("2").querySelector(`[data-fy-action=${player.current().owner.identity_kind === "main" ? "profile" : "sound"}]`).click(); });
        await expect.poll(() => page.evaluate(() => player.covered())).toBe(true);
        await page.evaluate(() => closeOver());
        await page.waitForTimeout(500);
        expect(await page.evaluate(() => pager.activeVideo().paused)).toBe(true);
        feed.close();
    });

    for (const over of ["profile", "sound"]) test(`a clip that leaves under an open ${over} page: the next one plays when that closes`, async ({ page }) => {
        const feed = await openPosts(page, { to: 3, owners: over === "profile" ? "main" : "alt" });
        await page.evaluate((action) => pager.page("3").querySelector(`[data-fy-action=${action}]`).click(), over);
        await expect.poll(() => page.evaluate(() => player.covered())).toBe(true);
        await page.evaluate(() => { window.frames = {}; player.remove((post) => post.id === "3"); });
        await page.waitForTimeout(400);
        expect(await frames(page, "4")).toBe(0);
        await page.evaluate(() => closeOver());
        await expect.poll(() => frames(page, "4")).toBeGreaterThan(10);
        feed.close();
    });

    test("a slow answer holds a clip for a second and a half at most; a pause and a tap don't get past it", async ({ page }) => {
        const feed = await openPosts(page);
        await page.evaluate(() => { answers.slow = 4000; window.later = 61_000; window.frames = {}; });
        const started = Date.now();
        await feed.go(3);
        await expect.poll(() => at(page)).toBe("3");
        await page.evaluate(() => pager.togglePlay());
        await page.waitForTimeout(500);
        expect(await frames(page, "3")).toBe(0);
        // Then the host has its say, as for a clip not in memory.
        await expect.poll(() => frames(page, "3"), { timeout: 6000 }).toBeGreaterThan(0);
        expect(Date.now() - started).toBeLessThan(3500);
        expect(feed.asked.filter((name) => name === "clip 3").length).toBe(2);
        feed.close();
    });

    for (const [then, down] of [["brings a new link: it plays", false], ["never comes: it says so", true]]) test(`the host refuses the old link while our slow answer is on its way, which ${then}`, async ({ page }) => {
        const feed = await openPosts(page);
        feed.expired.add("0");
        await page.evaluate((no) => { Object.assign(answers, { slow: 2500, down: no }); window.later = 61_000; window.frames = {}; }, down);
        await feed.go(3);
        const pill = page.locator("[data-fy-page='3'] [data-fy-pill]:not([hidden])");
        if (down) await expect(pill).toBeVisible({ timeout: 9000 });
        else {
            await expect.poll(() => frames(page, "3"), { timeout: 9000 }).toBeGreaterThan(10);
            expect(await pill.count()).toBe(0);
        }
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

    test("a minute after For You left the screen its clips are let go, unless it came back", async ({ page }) => {
        const feed = await openPosts(page);
        const count = (id) => feed.counts()[`clip ${id}`];
        await page.evaluate(() => player.hide());
        await page.waitForTimeout(400);
        await page.evaluate(() => player.show());
        await page.waitForTimeout(1200);
        expect(await askFor(page, feed, 2)).toBe("played");
        expect(count(2)).toBe(1);
        // A profile's list opens over the feed: still For You.
        await page.evaluate(() => { keys.onScreen("list", true); player.hide(); });
        await page.waitForTimeout(1300);
        expect(await askFor(page, feed, 2)).toBe("played");
        expect(count(2)).toBe(1);
        await page.evaluate(() => keys.onScreen("list", false));
        await page.waitForTimeout(1300);
        expect(await askFor(page, feed, 2)).toBe("played");
        expect(count(2)).toBe(2);
        feed.close();
    });

    // A moment without the host, in the middle of a clip. The browser gives the player up; the post comes back with a new link.
    for (const failing of ["drop", 503, "the link ran out"]) test(`a clip half here plays on after a break: ${failing}`, async ({ page }) => {
        const feed = await openPosts(page, { to: 0, rate: 2500 });
        await page.waitForTimeout(500);
        if (failing === "the link ran out") {
            feed.expired.add("0");
            feed.host.failing = "drop";
            await pause(60);
        } else {
            feed.host.failing = failing;
            await pause(100);
        }
        feed.host.failing = null;
        feed.host.rate = 0;
        const from = feed.host.ranges.length;
        await expect.poll(() => page.evaluate(() => pager.videoFor("0")?.currentTime || 0), { timeout: 8000 }).toBeGreaterThan(3);
        expect(await page.locator("[data-fy-page='0'] [data-fy-pill]:not([hidden])").count()).toBe(0);
        // Only what was missing.
        const rest = feed.host.ranges.slice(from).filter(([clip]) => clip === 0);
        expect(rest.length).toBeLessThanOrEqual(3);
        expect(rest.every(([, start]) => start > 0)).toBe(true);
        feed.close();
    });
});
