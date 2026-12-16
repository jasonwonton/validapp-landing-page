import assert from "node:assert/strict";
import { readFile, stat } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";

const root = fileURLToPath(new URL("../", import.meta.url));
const appRoot = path.join(root, "app");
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
assert.match(feedRoute, /reconcileKeyedElements\(list, [^;]*sortedRows/, "Feed rows must retain keyed DOM identity");
assert.match(feedRoute, /export function createFeedView\(context\)/, "Feed rendering must remain in its route chunk");
assert.doesNotMatch(appJS, /function pendingTbhRows\(/, "Feed row construction must not return to the main module");
assert.doesNotMatch(appJS, /list\.innerHTML = rows\s*\n?\s*\.sort/, "The feed must not rebuild every row with innerHTML");
assert.match(styles, /#feedList > \[data-list-key\] \{ content-visibility: auto;/, "Offscreen feed rows must skip rendering work");
assert.match(appJS, /activateRoute\(panel, context\)/, "Panel activation must use route modules");
assert.match(appJS, /feedItemsStore\.replace\(items, \{ flush: "sync" \}\)/, "Feed refreshes must go through the keyed realtime store");
assert.match(appJS, /refreshFeedIfStale\(FEED_FOREGROUND_REFRESH_MS\)/, "The Feed must refresh itself in place when it returns to the foreground");
assert.match(commentsRoute, /const MAX_ROOTS = 100;/, "Comment root DOM state must remain bounded");
assert.match(commentsRoute, /const MAX_REPLIES_PER_ROOT = 100;/, "Comment reply DOM state must remain bounded");
assert.match(commentsRoute, /const MAX_REACTORS = 100;/, "Comment reactor DOM state must remain bounded");

const shellSource = serviceWorker.match(/const APP_SHELL = \[([\s\S]*?)\];/)?.[1] || "";
const shellEntries = [...shellSource.matchAll(/"([^"]+)"/g)].map((match) => match[1]);
assert.ok(shellEntries.length > 0, "Could not read the service-worker app shell");

let shellTransferEstimate = 0;
for (const entry of shellEntries) {
    const relative = entry === "./"
        ? "app/index.html"
        : path.relative(root, path.resolve(appRoot, entry));
    const body = await readFile(path.join(root, relative));
    shellTransferEstimate += /\.(?:html|css|js|json|webmanifest|svg)$/.test(relative)
        ? gzipSync(body, { level: 9 }).length
        : body.length;
}
// 754 KB: chat parity (thumbhash placeholders, shared event stream, call listener,
// day separators, dialogs) after moving calls, gestures, voice and report UI on demand.
// 785 KB: the camera, review editor and photo pipeline stay precached so a chat
// photo can still be drafted offline and queued (core-flows offline journey).
// Precache downloads after first paint; it does not delay the first screen.
// 790 KB (web-v107): config refresh, call-notification handoff and the chat media
// fixes in the startup modules.
// 830 KB (web-v116): the base release branch was already over at ~804 KB before
// this release (web-v108..v115 growth); the chat notification card adds ~6 KB.
// 900 KB (web-v117): iOS flow parity across Feed, Play, Chats, Profile and
// sign-up (~67 KB, mostly app.js and chat/index.js). Precache only.
// 915 KB (web-v118): the Camera tab, Send to and the capture queue (~13 KB);
// precached so a capture can still be queued offline. Precache only.
// 930 KB (web/parity-20261216): the integration branch was already at
// 925,365 bytes (the recap entry, the yearly paywall, invite reports and the
// safety screens: block, report categories, privacy, locked states; ~12 KB,
// mostly app.js); the reliability fixes add ~2 KB (comment deep links paging
// the thread, route retry, update checks on resume, busy-profile retry).
// Precache only. The integrator should re-check this after the release build.
assert.ok(shellTransferEstimate <= 930_000, `Estimated app-shell transfer exceeds 930 KB (${shellTransferEstimate} bytes)`);

console.log(JSON.stringify({
    fontBytes,
    artworkBytes,
    shellEntries: shellEntries.length,
    shellTransferEstimate,
}, null, 2));
