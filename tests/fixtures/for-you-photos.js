// The app and the media host as two servers on this machine, so a test sees
// every request a photo costs: the check a browser sends first, the photo, and
// what the service worker sends for a page. Nothing leaves the machine.
import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { expect } from "@playwright/test";
import { scrollToFeedPost } from "./for-you-pager.js";

const root = fileURLToPath(new URL("../../", import.meta.url));
const dist = process.env.PLAYWRIGHT_DIST ? path.resolve(root, process.env.PLAYWRIGHT_DIST) : null;
const HOST = "https://stories.validappcdn.com";
const KEY = "demo-key";
const TYPES = { ".js": "text/javascript", ".mjs": "text/javascript", ".css": "text/css", ".html": "text/html", ".json": "application/json",
    ".webmanifest": "application/manifest+json", ".jpg": "image/jpeg", ".webp": "image/webp", ".png": "image/png", ".svg": "image/svg+xml",
    ".woff2": "font/woff2", ".mp4": "video/mp4" };

async function listen(handler) {
    const server = createServer((request, response) => void handler(request, response).catch(() => response.writeHead(500).end()));
    await new Promise((resolve, reject) => server.once("error", reject).listen(0, "127.0.0.1", resolve));
    return { origin: "http://127.0.0.1:" + server.address().port, close: () => { server.closeAllConnections(); server.close(); } };
}

/**
 * `edge.sent`: every request for a photo, as { kind: "check" | "photo", id, status }.
 * `edge.refuse(n)`: the next n photos fail. `edge.away`: they all do. `edge.late` ms: how much time the test has passed.
 */
export async function photoServers({ posts = 0 } = {}) {
    const edge = { sent: [], away: false, late: 0, refusing: 0, refuse(count) { edge.refusing = count; } };
    const media = await listen(async (request, response) => {
        const url = new URL(request.url, "http://x");
        const id = url.searchParams.get("i");
        response.setHeader("access-control-allow-origin", "*");
        response.setHeader("access-control-allow-headers", "x-valid-media-key, range");
        response.setHeader("access-control-allow-methods", "GET, HEAD");
        response.setHeader("cache-control", "private, no-store");
        if (request.method === "OPTIONS") {
            edge.sent.push({ kind: "check", id });
            return response.writeHead(204).end();
        }
        let status = 200;
        if (edge.away || edge.refusing > 0) { status = 503; edge.refusing--; }
        else if (request.headers["x-valid-media-key"] !== KEY || Number(url.searchParams.get("e")) * 1000 <= Date.now() + edge.late) status = 403;
        edge.sent.push({ kind: "photo", id, status, version: url.pathname.split("/").at(-2) });
        if (status !== 200) return response.writeHead(status, { "content-type": "text/plain" }).end("no");
        const number = [...url.pathname].reduce((sum, char) => sum + char.charCodeAt(0), 0) % 6 + 1;
        response.writeHead(200, { "content-type": "image/jpeg" }).end(await readFile(path.join(root, `tests/fixtures/for-you/photo${number}.jpg`)));
    });
    const site = await listen(async (request, response) => {
        let { pathname } = new URL(request.url, "http://x");
        if (pathname.endsWith("/")) pathname += "index.html";
        if (pathname.includes("..")) return response.writeHead(400).end();
        // A test browser plays WebM only, whatever the clip is called.
        if (/\/clip\d-\d+\.mp4$/.test(pathname)) pathname = "/tests/fixtures/for-you/post/clip.webm";
        const base = dist && !pathname.startsWith("/tests/") ? dist : root;
        let body = await readFile(path.join(base, decodeURIComponent(pathname))).catch(() => null);
        if (!body) return response.writeHead(404).end();
        const type = path.extname(pathname);
        response.setHeader("cache-control", "no-cache");
        response.setHeader("content-type", TYPES[type] || "application/octet-stream");
        if (type === ".js" || type === ".html") {
            body = body.toString().replaceAll(HOST, media.origin).replace("img-src 'self'", "img-src 'self' " + media.origin);
            // A longer demo feed than the 22 posts it has.
            if (posts && body.includes("late night practice")) body = body.replace(/<=\s*22;/, `<= ${posts};`);
            return response.writeHead(200).end(body);
        }
        const range = /^bytes=(\d+)-(\d*)$/.exec(request.headers.range || "");
        if (!range) return response.writeHead(200, { "accept-ranges": "bytes" }).end(body);
        const start = Number(range[1]), end = Math.min(body.length - 1, Number(range[2] || body.length - 1));
        response.writeHead(206, { "accept-ranges": "bytes", "content-range": `bytes ${start}-${end}/${body.length}` }).end(body.subarray(start, end + 1));
    });
    return { edge, site: site.origin, media: media.origin, close() { site.close(); media.close(); } };
}

/** For You with a signed photo link on every answer that carries a post, as the server sends them. */
export async function openFeed(page, servers, { creators = 40, feed = "1", worker = true, none = [], holdClips = false } = {}) {
    await page.addInitScript(({ media, key, creators, worker, none, holdClips }) => {
        const now = Date.now;
        const photos = window.photos = { late: 0, versions: {}, none, holdClips };
        const play = HTMLMediaElement.prototype.play;
        HTMLMediaElement.prototype.play = function () { return photos.holdClips ? new Promise(() => {}) : play.call(this); };
        Date.now = () => now() + photos.late;
        const clone = window.structuredClone;
        window.structuredClone = (value, ...rest) => {
            const copy = clone(value, ...rest);
            const owner = copy?.media && copy.owner?.identity_kind === "alt" ? copy.owner : null;
            if (!owner) return copy;
            // As many different creators as the test asks for.
            owner.user_id = "a1000000-0000-4000-8000-" + String(Number(copy.id.slice(-12)) % creators + 100).padStart(12, "0");
            return Object.assign(copy, { owner: photos.sign(owner) });
        };
        photos.sign = owner => {
            const id = owner.user_id || owner.id;
            if (photos.none.includes(id)) return { ...owner, has_avatar: false, avatar_version: null, avatar_url: null, avatar_request_headers: null };
            const version = photos.versions[id] || "one";
            const ends = Math.floor(Date.now() / 1000) + 180;
            return { ...owner, has_avatar: true, avatar_version: version, avatar_request_headers: { "x-valid-media-key": key },
                avatar_url: `${media}/posting-identities/avatars/${id}/${version}/thumb.jpeg?i=${id}&v=demo-viewer&e=${ends}&t=${ends}` };
        };
        // Firefox and Safari run these without a worker: a stand-in, as the page only asks whether there is one.
        if (!worker) Object.defineProperty(navigator, "serviceWorker", { configurable: true, value: Object.assign(new EventTarget(), {
            controller: { postMessage(_, ports) { ports?.[0]?.postMessage(true); } }, ready: new Promise(() => {}), getRegistration: async () => undefined,
        }) });
    }, { media: servers.media, key: KEY, creators, worker, none, holdClips });
    await page.goto(`${servers.site}/app/?demo=1&signin=1&recap=off&tab=feed&foryou=${feed}`);
    if (worker) {
        await page.evaluate(() => navigator.serviceWorker.register("/app/service-worker.js", { updateViaCache: "none" }).then(() => null));
        await page.waitForFunction(() => !!navigator.serviceWorker.controller);
    }
    await page.getByRole("button", { name: /^sign in$/i }).first().click();
    await expect(page.locator(".fy-page").first()).toBeVisible({ timeout: 20_000 });
}

/** Moves both clocks on, once nothing is on its way. */
export async function passTime(page, servers, minutes) {
    for (let seen = -1; seen !== servers.edge.sent.length;) {
        seen = servers.edge.sent.length;
        await page.waitForTimeout(500);
    }
    servers.edge.late += minutes * 60_000;
    await page.evaluate(late => { window.photos.late = late; }, servers.edge.late);
}

export async function swipeTo(page, index) {
    await page.waitForFunction(at => window.__validForYou.debug().posts.length > at, index);
    await scrollToFeedPost(page, index);
    await page.waitForFunction(at => {
        const { current, posts } = window.__validForYou.debug();
        return current === posts[at];
    }, index);
}

/** Swipes there and waits for the creator's photo. */
export async function see(page, index) {
    await swipeTo(page, index);
    await expect.poll(() => pictured(face(page, index)), `post ${index}`).toBe(true);
}

export const creator = (index, creators = 40) => "a1000000-0000-4000-8000-" + String((index + 1) % creators + 100).padStart(12, "0");
/** The calls that asked for fresh links. */
export const linkCalls = page => page.evaluate(() => window.__validForYou.debug().requests.filter(({ path }) => path.endsWith("/refresh")).length);
export const face = (page, index) => page.locator("[data-fy-pager] > [data-fy-page]").nth(index).locator(".fy-rail-avatar .fy-avatar");
export const pictured = locator => locator.evaluate(node => (node.querySelector("img")?.naturalWidth || 0) > 0).catch(() => false);
export const photosOf = (servers, id) => servers.edge.sent.filter(entry => entry.kind === "photo" && (!id || entry.id === id));
