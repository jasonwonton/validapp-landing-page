import { test, expect } from "@playwright/test";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { modulePath } from "./fixtures/app-modules.js";

// The For You player on a link that can't carry three clips at once
// (app/for-you/player.js, loadNeighbours and ranDry). A small server holds
// each clip's bytes until the test lets them through, so the order of the
// downloads is the player's own choice and never a race.
test.use({ serviceWorkers: "block", trace: "off" });

const clip = await readFile(new URL("./fixtures/for-you/clip1-720.mp4", import.meta.url));

/** Clips by name ("3-720p"): `allow` says how many bytes of each may go out for now. */
async function slowServer() {
    const requests = [], open = new Set(), cut = new Map();
    const pump = (one) => {
        const end = Math.min(one.end, (cut.get(one.name) ?? cut.get("*") ?? clip.length) - 1);
        if (end >= one.at) { one.res.write(clip.subarray(one.at, end + 1)); one.at = end + 1; }
        if (one.at > one.end) { one.res.end(); open.delete(one); }
    };
    const server = createServer((req, res) => {
        const name = new URL(req.url, "http://x").pathname.slice(1).replace(".mp4", "");
        const range = /^bytes=(\d+)-(\d*)$/.exec(req.headers.range || "");
        const at = Number(range?.[1] || 0), end = Math.min(clip.length - 1, Number(range?.[2] || clip.length - 1));
        if (!requests.includes(name)) requests.push(name);
        res.writeHead(range ? 206 : 200, {
            "content-type": "video/mp4", "accept-ranges": "bytes", "access-control-allow-origin": "*", "cache-control": "no-store",
            "content-length": end - at + 1, ...(range ? { "content-range": `bytes ${at}-${end}/${clip.length}` } : {}),
        });
        res.flushHeaders();
        const one = { name, res, at, end };
        open.add(one);
        res.on("close", () => open.delete(one));
        pump(one);
    });
    await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
    return {
        origin: `http://127.0.0.1:${server.address().port}`, requests,
        downloading: () => [...new Set([...open].map((one) => one.name))].sort(),
        allow(name, bytes = clip.length) { cut.set(name, bytes); for (const one of [...open]) pump(one); },
        close() { server.closeAllConnections(); server.close(); },
    };
}

/** A pager on a bare page. `kinds`: one letter a post, v(ideo) or p(hoto). */
async function mount(page, server, kinds, { memory } = {}) {
    if (memory) await page.addInitScript((value) => Object.defineProperty(navigator, "deviceMemory", { value }), memory);
    // A file the test server really serves: Chrome keeps a stubbed page away from local servers.
    await page.goto("/robots.txt");
    await page.setContent(`<!doctype html><style>#r{width:360px;height:600px;overflow-y:scroll;scroll-snap-type:y mandatory}
        .fy-page{display:block;height:600px;scroll-snap-align:start;overflow:hidden}.fy-page video{width:100%;height:500px}</style><div id="r"></div>`);
    await page.evaluate(async ({ player, origin, kinds }) => {
        const { createPager } = await import(player);
        window.shown = true;
        const post = (kind, at) => ({
            id: String(at), kind: kind === "v" ? "video" : "photo", caption: "", counts: {}, hashtags: [], owner: { user_id: "o", username: "o" },
            media: [kind === "p" ? { content_type: "image/gif", url: "data:image/gif;base64,R0lGODlhAQABAAAAACwAAAAAAQABAAA=" } : {
                content_type: "video/mp4", width: 720, height: 1280,
                url: `${origin}/${at}-master.mp4`, variants: ["720p", "480p"].map((quality) => ({ quality, url: `${origin}/${at}-${quality}.mp4` })),
            }],
        });
        window.pager = createPager({ root: document.getElementById("r"), isShown: () => window.shown });
        window.pager.setPosts([...kinds].map(post), { end: { kind: "end" } });
        window.clips = () => Object.fromEntries([...document.querySelectorAll("video[src]")].map((video) =>
            [video.dataset.postId, `${video.dataset.rendition}${video.paused ? "" : " playing"}`]));
    }, { player: modulePath("for-you/player.js"), origin: server.origin, kinds });
}

const clips = (page) => page.evaluate(() => window.clips());
const linkIsSlow = (page) => page.evaluate(async (contract) => (await import(contract)).linkIsSlow(), modulePath("for-you/contract.js"));
// Longer than a settle (140 ms) and a couple of progress events (350 ms apart).
const settled = (page) => page.waitForTimeout(900);
const swipe = async (page, at) => {
    await page.evaluate((index) => window.pager.scrollToIndex(index, { smooth: false }), at);
    await expect.poll(() => page.evaluate(() => window.pager.activeIndex())).toBe(at);
};

let server;
test.beforeEach(async () => { server = await slowServer(); });
test.afterEach(async ({ page }) => { await page.close(); server.close(); });

test.describe("downloads take turns", () => {
    test("the first clip loads alone, then the next, and the one after only for someone swiping on quickly", async ({ page }) => {
        server.allow("*", 0);
        await mount(page, server, "vvvv");
        await settled(page);
        expect(server.requests).toEqual(["0-720p"]);
        server.allow("0-720p");
        await expect.poll(() => server.requests).toEqual(["0-720p", "1-720p"]);
        await settled(page);
        expect(server.requests).toEqual(["0-720p", "1-720p"]);
        server.allow("1-720p");
        await settled(page);
        expect(server.requests).toEqual(["0-720p", "1-720p"]);
        server.allow("2-720p");
        await page.evaluate(() => { window.pager.scrollToIndex(0, { smooth: false }); });
        await swipe(page, 1);
        await expect.poll(() => server.requests).toEqual(["0-720p", "1-720p", "2-720p"]);
        await swipe(page, 2);
        await expect.poll(() => server.requests).toEqual(["0-720p", "1-720p", "2-720p", "3-720p"]);
    });

    test("a photo on screen, or next in line, holds nothing up", async ({ page }) => {
        server.allow("*", 0);
        await mount(page, server, "pvpv");
        await expect.poll(() => server.requests).toEqual(["1-720p"]);
        server.allow("1-720p");
        await swipe(page, 1);
        // The next post is a photo, so the clip after it is next in line.
        await expect.poll(() => server.requests).toEqual(["1-720p", "3-720p"]);
    });

    test("a swipe gives the new clip the link: a half-loaded neighbour stops, a loaded one stays", async ({ page }) => {
        server.allow("1-720p", 40_000);
        server.allow("2-720p", 0);
        await mount(page, server, "vvvv");
        await expect.poll(() => server.requests).toContain("1-720p");
        await swipe(page, 1);
        await settled(page);
        expect(server.downloading()).toEqual(["1-720p"]);
        expect(await clips(page)).toEqual({ 0: "720p", 1: "720p playing" });
        // Going back is still free: the clip that had finished was kept.
        await swipe(page, 0);
        await expect.poll(async () => (await clips(page))[0]).toBe("720p playing");
        expect(server.requests.filter((name) => name.startsWith("0-"))).toEqual(["0-720p"]);
    });

    test("quick swipes leave only the clip on screen downloading", async ({ page }) => {
        server.allow("*", 0);
        await mount(page, server, "vvvvvv");
        for (const at of [1, 2, 3]) await swipe(page, at);
        await settled(page);
        expect(server.downloading()).toEqual(["3-720p"]);
        expect(await clips(page)).toEqual({ 3: "720p playing" });
    });

    test("the end of the list keeps the last clip and asks for nothing else", async ({ page }) => {
        await mount(page, server, "vv");
        await expect.poll(() => server.requests).toEqual(["0-720p", "1-720p"]);
        await swipe(page, 2);
        await settled(page);
        expect(await clips(page)).toEqual({ 0: "720p", 1: "720p" });
        await swipe(page, 1);
        await expect.poll(() => clips(page)).toEqual({ 0: "720p", 1: "720p playing" });
    });

    test("a phone with little memory has the clips either side, and no more", async ({ page }) => {
        await mount(page, server, "vvvvvv", { memory: 2 });
        await expect.poll(() => server.requests).toEqual(["0-720p", "1-720p"]);
        await swipe(page, 1);
        await settled(page);
        expect(await clips(page)).toEqual({ 0: "720p", 1: "720p playing", 2: "720p" });
        await swipe(page, 2);
        await settled(page);
        expect(await clips(page)).toEqual({ 1: "720p", 2: "720p playing", 3: "720p" });
    });

    test("a clip that fails to load does not hold up the next one", async ({ page }) => {
        await page.route("**/0-720p.mp4", (route) => route.fulfill({ status: 403, body: "" }));
        await mount(page, server, "vv");
        await expect.poll(() => server.requests).toEqual(["1-720p"]);
    });
});

test.describe("hiding and closing", () => {
    const hidden = { pause: () => { window.shown = false; window.pager.pause(); }, suspend: () => { window.pager.suspend(); window.shown = false; } };
    for (const [how, leave] of Object.entries(hidden)) test(`${how}: no neighbour starts while away, and the turns go on after`, async ({ page }) => {
        server.allow("*", 0);
        await mount(page, server, "vvv");
        await settled(page);
        await page.evaluate(leave);
        // The bytes that let the next one start arrive while the app is hidden.
        server.allow("0-720p");
        await settled(page);
        expect(server.requests).toEqual(["0-720p"]);
        await page.evaluate(() => { window.shown = true; window.pager.resume(); });
        await expect.poll(() => server.requests).toEqual(["0-720p", "1-720p"]);
        expect((await clips(page))[0]).toBe("720p playing");
    });

    test("a pause while the player is still on show starts nothing either", async ({ page }) => {
        server.allow("*", 0);
        await mount(page, server, "vvv");
        await settled(page);
        await page.evaluate(() => window.pager.pause());
        server.allow("0-720p");
        await settled(page);
        expect(server.requests).toEqual(["0-720p"]);
    });

    for (const how of ["suspend", "destroy"]) test(`${how} leaves no timer that starts a clip or marks the link slow`, async ({ page }) => {
        server.allow("*", 0);
        await mount(page, server, "vvv");
        await settled(page);
        await page.evaluate((name) => window.pager[name](), how);
        server.allow("*");
        // Past the longest wait for a first byte (4 s from the start).
        await page.waitForTimeout(3600);
        expect(server.requests).toEqual(["0-720p"]);
        expect(await linkIsSlow(page)).toBe(false);
    });
});

test.describe("480p on a slow link", () => {
    test("a clip that won't start turns later clips to 480p and is never reloaded itself", async ({ page }) => {
        server.allow("*", 0);
        await mount(page, server, "vvvv");
        const before = await page.evaluate(() => { window.first = document.querySelector("video[src]"); return window.first.src; });
        await expect.poll(() => linkIsSlow(page), { timeout: 10_000 }).toBe(true);
        server.allow("0-720p");
        await expect.poll(() => server.requests).toEqual(["0-720p", "1-480p"]);
        expect(await page.evaluate(() => window.first.src)).toBe(before);
        await expect.poll(() => clips(page)).toEqual({ 0: "720p playing", 1: "480p" });
        server.allow("1-480p");
        await swipe(page, 1);
        await expect.poll(() => clips(page)).toMatchObject({ 1: "480p playing", 2: "480p" });
        // Going back to the clip that was too slow does not fetch it again either.
        await swipe(page, 0);
        await expect.poll(async () => (await clips(page))[0]).toBe("720p playing");
        expect(server.requests.filter((name) => name.startsWith("0-"))).toEqual(["0-720p"]);
    });

    test("a slow first answer on a good link is not a slow link", async ({ page }) => {
        server.allow("*", 0);
        await mount(page, server, "vvv");
        await page.waitForTimeout(2200);
        server.allow("*");
        await expect.poll(() => server.requests).toEqual(["0-720p", "1-720p"]);
        await page.waitForTimeout(1300);
        expect(await linkIsSlow(page)).toBe(false);
    });

    test("a clip on screen that runs dry keeps its file and takes the link back from its neighbours", async ({ page }) => {
        for (const neighbour of ["1-720p", "2-720p"]) server.allow(neighbour, 40_000);
        await mount(page, server, "vvv");
        await expect.poll(() => server.downloading()).toContain("1-720p");
        // Stand in for the moment the buffer ends: the event, nothing ahead, still fetching.
        const dry = (changes = {}) => page.evaluate((changes) => {
            const video = window.pager.activeVideo(), state = { currentTime: 0.5, networkState: 2, readyState: 2, seeking: false, ahead: 0.05, ...changes };
            for (const name of ["currentTime", "networkState", "readyState", "seeking"]) Object.defineProperty(video, name, { configurable: true, value: state[name] });
            Object.defineProperty(video, "buffered", { configurable: true, value: { length: 1, start: () => 0, end: () => state.currentTime + state.ahead } });
            const src = video.src;
            video.dispatchEvent(new Event("waiting"));
            return video.src === src && window.pager.activeVideo() === video;
        }, changes);
        // A loop's own seek, a cold start and a hiccup with plenty loaded say nothing about the link.
        for (const harmless of [{ seeking: true }, { currentTime: 0 }, { ahead: 5 }, { networkState: 1 }]) await dry(harmless);
        expect(await linkIsSlow(page)).toBe(false);
        expect(server.downloading()).toContain("1-720p");
        expect(await dry()).toBe(true);
        expect(await linkIsSlow(page)).toBe(true);
        await expect.poll(() => server.downloading()).toEqual([]);
        expect(Object.keys(await clips(page))).toEqual(["0"]);
    });

    test("a clip that loops on a good link stays at 720p, and so do the next ones", async ({ page }) => {
        await mount(page, server, "vvv");
        await page.evaluate(() => { window.loops = 0; window.pager.activeVideo().addEventListener("seeked", () => window.loops++); });
        await expect.poll(() => page.evaluate(() => window.loops), { timeout: 20_000 }).toBeGreaterThan(0);
        await swipe(page, 1);
        await settled(page);
        expect(await linkIsSlow(page)).toBe(false);
        expect(Object.values(await clips(page)).every((value) => value.startsWith("720p"))).toBe(true);
    });
});
