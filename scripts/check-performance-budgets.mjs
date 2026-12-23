import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, rm, stat } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import zlib, { brotliCompressSync, gzipSync } from "node:zlib";

import { bundleApp } from "./bundle-app.mjs";

const root = fileURLToPath(new URL("../", import.meta.url));
const read = (file) => readFile(path.join(root, file), "utf8");
const bytes = async (file) => (await stat(path.join(root, file))).size;

const [appJS, indexHTML, serviceWorker, styles, feedRoute, storiesRoute, commentsRoute] = await Promise.all([
    read("app/app.js"),
    read("app/index.html"),
    read("app/service-worker.js"),
    read("app/styles.css"),
    read("app/routes/feed.js"),
    read("app/stories/index.js"),
    read("app/comments/index.js"),
]);

const fontBytes = await bytes("assets/Jua-Latin.woff2");
assert.ok(fontBytes <= 25_000, `Latin WOFF2 exceeds 25 KB (${fontBytes} bytes)`);
assert.ok(!serviceWorker.includes("Jua-Regular.ttf"), "The service-worker shell must not pre-cache the full TTF");
assert.ok(!serviceWorker.includes("assets/app/aura.webp"), "Route artwork must not be in the minimal app shell");
assert.match(serviceWorker, /url\.pathname\.startsWith\("\/api\/"\)\) return;/, "Authenticated API GETs must remain network-only");
// The only runtime cache is the bounded media cache (chat/Story/avatar photos),
// written after the page confirms the image decoded; nothing else is stored.
assert.equal([...serviceWorker.matchAll(/cache\.put\(/g)].length, 2, "Only the media cache may runtime-cache responses");
assert.match(serviceWorker, /const MEDIA_CACHE_MAX_ENTRIES = \d+;/, "The runtime media cache must stay bounded");
assert.match(serviceWorker, /pathname\.includes\("\/chat-ephemeral\/"\)\) return null/, "View-once media must never be cached");
const appVersion = indexHTML.match(/name="valid-app-version" content="web-v(\d+)"/)?.[1];
const workerVersion = serviceWorker.match(/CACHE_NAME = `\$\{CACHE_PREFIX\}v(\d+)`/)?.[1];
assert.equal(appVersion, workerVersion, "App telemetry and service-worker cache versions must advance together");
assert.match(indexHTML, /name="theme-color" content="#07181a" media="\(prefers-color-scheme: dark\)"/, "Installed dark mode needs a matching browser chrome color");

const appArtwork = [
    "anonymous", "aura", "crown", "letter_aligned", "lock", "magnifying_glass",
    "message", "pencil-clipboard", "rocket", "scroll", "snapchat-logo", "setting-gear", "notification-bell", "sticker-icon",
];
const artworkBytes = (await Promise.all(appArtwork.map((name) => bytes(`assets/app/${name}.webp`))))
    .reduce((total, size) => total + size, 0);
assert.ok(artworkBytes <= 400_000, `Optimized app artwork exceeds 400 KB (${artworkBytes} bytes)`);

for (const match of indexHTML.matchAll(/<img\b[^>]*\bsrc=[^>]+>/g)) {
    const tag = match[0];
    assert.match(tag, /\bdecoding="async"/, `Static image is missing async decoding: ${tag}`);
    assert.match(tag, /\bwidth="\d+"/, `Static image is missing intrinsic width: ${tag}`);
    assert.match(tag, /\bheight="\d+"/, `Static image is missing intrinsic height: ${tag}`);
}
for (const match of `${appJS}\n${feedRoute}\n${storiesRoute}`.matchAll(/<img\b[^>]*>/g)) {
    assert.match(match[0], /\bdecoding="async"/, `Generated image is missing async decoding: ${match[0]}`);
}
assert.doesNotMatch(`${indexHTML}\n${appJS}\n${feedRoute}\n${storiesRoute}\n${serviceWorker}`, /assets\/app\/[^"')]+\.png/, "App artwork must use optimized formats");
assert.match(appJS, /function initializeParkedUI\(\)/, "Inactive dialogs must remain on-demand");
assert.match(feedRoute, /reconcileKeyedElements\(list, entries\)/, "Feed rows must retain keyed DOM identity");
assert.match(feedRoute, /export function createFeedView\(context\)/, "Feed rendering must remain in its route chunk");
assert.doesNotMatch(appJS, /function pendingTbhRows\(/, "Feed row construction must not return to the main module");
assert.doesNotMatch(appJS, /list\.innerHTML = rows\s*\n?\s*\.sort/, "The feed must not rebuild every row with innerHTML");
assert.match(styles, /#feedList > \[data-list-key\] \{ content-visibility: auto;/, "Offscreen feed rows must skip rendering work");
assert.match(appJS, /activateRoute\(panel, context\)/, "Panel activation must use route modules");
assert.match(appJS, /feedItemsStore\.replace\(items, \{ flush: "sync" \}\)/, "Feed refreshes must go through the keyed realtime store");
assert.match(appJS, /refreshFeedIfStale\(FEED_FOREGROUND_REFRESH_MS\)/, "The Feed must refresh itself in place when it returns to the foreground");
assert.match(commentsRoute, /const MAX_ROOTS = 100;/, "Comment root DOM state must remain bounded");
assert.match(commentsRoute, /const MAX_REPLIES_PER_ROOT = 100;/, "Comment reply DOM state must remain bounded");
assert.match(await read("app/reaction-ledger.js"), /const PAGE = 50;/, "Reactor lists must load a page at a time");

// ---- The built release (scripts/bundle-app.mjs) ---------------------------
// Measured on a fresh bundle of this checkout (or VALID_DIST=<built dist>).
// "Compressed" is what validapp.lol sends: Cloudflare serves brotli to
// browsers that accept it (Chrome on Android does) at about quality 4
// (checked against production transfer sizes 2026-12-16) and gzip otherwise.
const brotli = (body) => brotliCompressSync(body, { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 4 } }).length;
const gzip = (body) => gzipSync(body, { level: 6 }).length;
let distRoot = process.env.VALID_DIST ? path.resolve(process.env.VALID_DIST) : null;
let scratch = null;
if (!distRoot) {
    scratch = await mkdtemp(path.join(os.tmpdir(), "valid-budget-"));
    await mkdir(path.join(scratch, "app"), { recursive: true });
    await bundleApp({ repositoryRoot: root, outputRoot: scratch });
    distRoot = scratch;
}
try {
    const manifest = JSON.parse(await readFile(path.join(distRoot, "app/build-manifest.json"), "utf8"));
    assert.equal(manifest.bundled, true, "The release must be bundled");
    assert.ok(!manifest.testBuild, "This is a test build (VALID_BUILD_EXPOSE_TEST_MODULES), never a release");
    const builtFile = (url) => url === "./"
        ? path.join(distRoot, "app/index.html")
        : path.join(distRoot, url.startsWith("/") ? url.slice(1) : path.posix.join("app", url));
    const measure = async (urls) => {
        const total = { files: 0, raw: 0, brotli: 0, gzip: 0 };
        for (const url of urls) {
            // A fresh scratch bundle holds only app/; the manifest, icons and font come from the checkout.
            const file = builtFile(url);
            const body = await readFile(file).catch((error) => {
                if (!scratch || error.code !== "ENOENT") throw error;
                return readFile(path.join(root, path.relative(scratch, file)));
            });
            const text = /\.(?:html|css|js|json|webmanifest|svg)$/.test(url) || url === "./";
            total.files += 1;
            total.raw += body.length;
            total.brotli += text ? brotli(body) : body.length;
            total.gzip += text ? gzip(body) : body.length;
        }
        return total;
    };
    const builtIndex = await readFile(path.join(distRoot, "app/index.html"), "utf8");
    const builtWorker = await readFile(path.join(distRoot, "app/service-worker.js"), "utf8");
    // A dynamic import may re-export a shared startup chunk. Check the
    // implementation, not just the import target in the manifest.
    for (const url of manifest.startup) {
        const source = await readFile(builtFile(url), "utf8");
        assert.ok(!source.includes("Poll photo shared"), "Defer poll image handoff until the share artwork is requested");
        assert.ok(!source.includes("valid:notification-soft-prompt:declined-at"),
            "Defer the notification prompt until an eligible surface needs it");
    }
    const classicScripts = [...builtIndex.matchAll(/<script src="([^"]+)"/g)].map(([, src]) => src);
    const firstLoadJS = await measure([...classicScripts, ...manifest.startup]);
    const firstLoadCSS = await measure([manifest.stylesheet]);
    const precacheList = [...builtWorker.match(/const APP_SHELL = \[([\s\S]*?)\];/)[1].matchAll(/"([^"]+)"/g)].map(([, entry]) => entry);
    assert.deepEqual(precacheList, manifest.precache, "The built worker precaches the generated list");
    assert.ok(!precacheList.some((entry) => entry.endsWith(".map")), "Source maps are never precached");
    assert.ok(!precacheList.some((entry) => /livekit/.test(entry)), "LiveKit is never precached");
    const precache = await measure(precacheList);
    const startup = new Set(manifest.startup);
    const lazyChunks = [];
    for (const url of Object.keys(manifest.chunks)) {
        if (startup.has(url)) continue;
        lazyChunks.push({ url, ...(await measure([url])) });
    }
    lazyChunks.sort((a, b) => b.brotli - a.brotli);
    const livekit = await measure([manifest.assets["/app/calls/livekit.bundle.js"]]);
    assert.ok(!manifest.startup.some((url) => url === manifest.assets["/app/calls/livekit.bundle.js"]), "LiveKit stays out of the first load");

    // Budgets (compressed = brotli q4, what the edge sends). Measured on the
    // first bundled build, 2026-12-16 (web-v125 sources): first-load JS
    // 140 KB brotli / 463 KB raw in 17 files (entry, 14 shared chunks the
    // entry imports, preferences, local-config), CSS 65 KB / 353 KB raw,
    // precache 537 KB in 55 files (icons and font included), largest lazy chunk
    // 62 KB (the chat room), LiveKit 145 KB. About 10% headroom; raise a budget
    // only with the measurement that justifies it.
    // 2026-12-23, after the parity batch: first-load JS 158 KB / 510 KB in 19
    // files, CSS 76 KB / 407 KB, precache 619 KB, the chat room 82 KB. The
    // owner put parity ahead of size for this batch; about 5% headroom.
    const BUDGETS = {
        firstLoadJS: { brotli: 165_000, raw: 535_000, files: 20 },
        firstLoadCSS: { brotli: 80_000, raw: 430_000 },
        precache: { brotli: 650_000 },
        lazyChunk: { brotli: 86_000 },
        livekit: { brotli: 160_000 },
    };
    const within = (label, value, budget) => assert.ok(value <= budget, `${label} is ${value}, over its budget of ${budget}`);
    within("First-load JS (brotli bytes)", firstLoadJS.brotli, BUDGETS.firstLoadJS.brotli);
    within("First-load JS (raw bytes)", firstLoadJS.raw, BUDGETS.firstLoadJS.raw);
    within("First-load JS (files)", firstLoadJS.files, BUDGETS.firstLoadJS.files);
    within("First-load CSS (brotli bytes)", firstLoadCSS.brotli, BUDGETS.firstLoadCSS.brotli);
    within("First-load CSS (raw bytes)", firstLoadCSS.raw, BUDGETS.firstLoadCSS.raw);
    within("Service-worker precache (brotli bytes)", precache.brotli, BUDGETS.precache.brotli);
    for (const chunk of lazyChunks) within(`Lazy chunk ${chunk.url} (brotli bytes)`, chunk.brotli, BUDGETS.lazyChunk.brotli);
    within("LiveKit (brotli bytes)", livekit.brotli, BUDGETS.livekit.brotli);

    console.log(JSON.stringify({
        fontBytes,
        artworkBytes,
        release: manifest.release,
        compression: "brotli q4 (Cloudflare to Chrome); gzip level 6 shown for clients without brotli",
        firstLoadJS,
        firstLoadCSS,
        precache,
        lazyChunks: { count: lazyChunks.length, largest: lazyChunks.slice(0, 5).map(({ url, raw, brotli }) => ({ url: path.posix.basename(url), raw, brotli })) },
        livekit,
        budgets: BUDGETS,
    }, null, 2));
} finally {
    if (scratch) await rm(scratch, { recursive: true, force: true });
}
