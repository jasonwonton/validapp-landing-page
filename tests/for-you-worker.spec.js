import { test, expect } from "@playwright/test";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";

// Trace capture independently fetches video URLs outside the worker.
// Count only the requests made by the player.
test.use({ serviceWorkers: "allow", trace: "off" });

async function listen(handler) {
    const server = createServer(handler);
    await new Promise((resolve, reject) => server.once("error", reject).listen(0, "127.0.0.1", resolve));
    return { server, origin: "http://127.0.0.1:" + server.address().port };
}

test("an installed worker gets the new policy before playing a viewer-bound video", async ({ page }) => {
    const root = new URL("../", import.meta.url);
    const files = process.env.PLAYWRIGHT_DIST ? process.env.PLAYWRIGHT_DIST + "/" : "";
    const script = await readFile(files + "app/service-worker.js", "utf8");
    const contract = await readFile(files + "app/for-you/contract.js", "utf8");
    const clip = await readFile(new URL("tests/fixtures/for-you/clip1-720.mp4", root));
    const requests = [];
    const edge = await listen((req, res) => {
        res.setHeader("access-control-allow-origin", "*");
        res.setHeader("access-control-allow-headers", "x-valid-media-key, range");
        res.setHeader("access-control-allow-methods", "GET, HEAD");
        res.setHeader("access-control-expose-headers", "accept-ranges, content-length, content-range");
        res.setHeader("cache-control", "private, no-store");
        if (req.method === "OPTIONS") return res.writeHead(204).end();
        const authorized = req.headers["x-valid-media-key"] === "fixture";
        requests.push(authorized);
        if (!authorized) return res.writeHead(403).end();
        const range = req.headers.range?.match(/^bytes=(\d+)-(\d*)$/);
        const start = Number(range?.[1] || 0);
        const end = Math.min(Number(range?.[2] || clip.length - 1), clip.length - 1);
        if (range) res.setHeader("content-range", `bytes ${start}-${end}/${clip.length}`);
        res.writeHead(range ? 206 : 200, {
            "content-type": "video/mp4", "accept-ranges": "bytes", "content-length": end - start + 1,
        }).end(clip.subarray(start, end + 1));
    });
    // Isolate the worker's policy from the page's. No real keys or media leave the machine.
    let upgraded = false;
    const site = await listen((req, res) => {
        res.setHeader("cache-control", "no-cache");
        if (req.url === "/app/for-you/contract.js") return res.writeHead(200, { "content-type": "text/javascript" }).end(contract);
        if (req.url === "/app/service-worker.js") {
            res.setHeader("content-security-policy", "connect-src 'self'" + (upgraded ? " " + edge.origin : ""));
            const worker = script.replaceAll("https://stories.validappcdn.com", edge.origin);
            res.writeHead(200, { "content-type": "text/javascript" }).end(upgraded ? worker : worker + "\n// previous release");
            return;
        }
        res.writeHead(200, { "content-type": "text/html" }).end("<!doctype html><body></body>");
    });
    try {
        await page.goto(site.origin + "/app/");
        await page.evaluate(async () => { await navigator.serviceWorker.register("/app/service-worker.js", { updateViaCache: "none" }); });
        await page.waitForFunction(() => !!navigator.serviceWorker.controller);
        const play = (part) => page.evaluate(async ({ origin, part }) => {
            const { createMediaKeys, setVideoSource } = await import("/app/for-you/contract.js");
            const url = origin + "/media.mp4?v=fixture&part=" + part;
            const keys = createMediaKeys();
            const media = { url, request_headers: { "x-valid-media-key": "fixture" } };
            keys.hand({ media: [media] });
            await keys.ready();
            const video = document.createElement("video");
            video.muted = video.playsInline = true;
            document.body.replaceChildren(video);
            setVideoSource(video, url, media);
            const played = await video.play().then(() => true, () => false);
            if (played) {
                setVideoSource(video, "/unkeyed.mp4", {});
                if (video.hasAttribute("crossorigin")) throw new Error("Reused player kept its prior CORS mode");
            }
            return played;
        }, { origin: edge.origin, part });
        expect(await play(1)).toBe(false);
        expect(requests).toEqual([]);
        upgraded = true;
        await page.evaluate(async () => {
            const registration = await navigator.serviceWorker.getRegistration();
            const changed = new Promise(resolve => navigator.serviceWorker.addEventListener("controllerchange", resolve, { once: true }));
            await registration.update();
            (registration.installing || registration.waiting).postMessage({ type: "SKIP_WAITING" });
            await changed;
        });
        expect(await play(2)).toBe(true);
        expect(requests.length).toBeGreaterThan(0);
        expect(requests.every(Boolean)).toBe(true);
    } finally {
        await page.close();
        site.server.close();
        edge.server.close();
    }
});
