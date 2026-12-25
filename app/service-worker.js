const CACHE_PREFIX = "valid-web-";
const CACHE_NAME = `${CACHE_PREFIX}v165`;
// Every module the startup graph imports statically must be listed here, or the
// installed app cannot start offline; scripts/tests/service-worker-shell.test.mjs
// walks the import graph and enforces it. Dynamic imports that need the network
// anyway (the weekly game, LiveKit, the localhost-only demo) stay network-only.
const APP_SHELL = [
    "./",
    "./styles.css",
    "./feed-play-polish.css",
    "./crash-reports.js",
    "./preferences.js",
    "./settings/appearance.js",
    "./settings/screen.css",
    "./settings/screen.js",
    "./settings/sign-out-sheet.js",
    "./settings/sign-out-unsent.js",
    "./app.js",
    "./push-recipient.js",
    "./reaction-state.js",
    "./reaction-ledger.js",
    "./chat/reactions.js",
    "./chat/reaction-marks.js",
    "./chat/sticker-reactions.js",
    "./chat/message-lift.js",
    "./chat/reactors.js",
    "./invite-receipts.js",
    "./api.js",
    "./server-clock.js",
    "./installation-id.js",
    "./session-recovery.js",
    "./passkeys.js",
    "./auth-reliability.js",
    "./auth-guard.js",
    "./auth-route-recovery.js",
    "./auth-diagnostics.js",
    "./performance.js",
    "./keyed-list.js",
    "./realtime-list.js",
    "./runtime-style.js",
    "./ui-icons.js",
    "./ui-icons-more.js",
    "./media-url.js",
    "./ui-dialogs.js",
    "./toast.js",
    "./user-message.js",
    "./signup/schools.js",
    "./tbh-pages.js",
    "./tbh/index.js",
    "./tbh-share.js",
    "./blocked-users.js",
    "./safety/report-request.js",
    "./safety/privacy-model.js",
    "./safety/person-safety.js",
    // Play's Polls are off screen draws offline: its module, markup and stylesheet.
    "./safety/polls-off.js",
    "./safety/privacy-shared.js",
    "./safety/stylesheet.js",
    "./safety/styles.css",
    "./ios-install.js",
    "./onboarding.css",
    "./banner.js",
    "./feed-sender.js",
    "./routes/route-loader.js",
    "./routes/plan-link.js",
    "./routes/feed.js",
    "./routes/play.js",
    "./routes/chats.js",
    "./routes/profile.js",
    "./chat/styles.css",
    "./chat/presence.js",
    "./chat/index.js",
    "./chat/plan-card.js",
    "./chat/plan-prompt.js",
    "./plans/when.js",
    "./chat/plan-recap-card.js",
    "./chat/plan-recap.css",
    "./search/paging.js",
    "./chat/people.js",
    "./chat/invitation.js",
    "./chat/actions.js",
    "./chat/history.js",
    "./chat/view-once.js",
    "./chat/message-status.js",
    "./chat/quote-jump.js",
    "./chat/appearance.js",
    "./chat/sticker-maker.js",
    "./chat/photo-stickers.js",
    "./chat/voice-interaction.js",
    "./chat/message-window.js",
    "./chat/timeline-scroll.js",
    "./chat/models.js",
    "./chat/say-hi.js",
    "./chat/inbox-status.js",
    "./chat/call-history.js",
    "./chat/notification-nudge.js",
    "./chat/store.js",
    "./chat/media.js",
    "./chat/memento-side.js",
    "./chat/photo-paste.js",
    "./chat/photo-groups.js",
    "./chat/photo-group-send.js",
    "./live-camera.js",
    "./lenses/made-filters.js",
    "./camera/stream-request.js",
    "./camera/zoom-stops.js",
    "./camera/microphone.js",
    "./camera/review-editor.js",
    "./camera/review-clip.js",
    "./camera/caption-mentions.js",
    "./classmate-directory.js",
    "./profile/correction.js",
    "./asks/classmates-model.js",
    "./stories/share-people.js",
    "./camera/photo-pipeline.js",
    "./camera/review-filters.js",
    "./camera/send-to.js",
    "./camera/capture-queue.js",
    "./camera/memento-day.js",
    "./media-save.js",
    "./camera-effects.js",
    "./thumbhash.js",
    "./play-choices.js",
    "./play-votes/index.js",
    "./play-votes/rules.js",
    "./play-votes/sender.js",
    "./play-votes/store.js",
    "./question-attribution.js",
    "./questions/index.js",
    "./notification-soft-prompt.js",
    "./chat/outbox.js",
    "./chat/unsent.js",
    "./chat/thumbhash.js",
    "./chat/realtime.js",
    "./calls/service.js",
    "./stories/index.js",
    "./stories/styles.css",
    "./calls/styles.css",
    "./comments/index.js",
    "./comments/styles.css",
    "./manifest.webmanifest",
    "../assets/pwa/favicon-64.png",
    "../assets/pwa/icon-192.png",
    "../assets/valid_logo.webp",
    "../assets/Jua-Latin.woff2",
];

self.addEventListener("install", (event) => {
    // The shell URL stays constant across releases. A warm HTTP cache can
    // otherwise pair yesterday's HTML with today's versioned scripts.
    const files = APP_SHELL.map(path => path === "./" ? new Request(path, { cache: "reload" }) : path);
    event.waitUntil(caches.open(CACHE_NAME).then((cache) => cache.addAll(files)));
});

self.addEventListener("message", (event) => {
    if (event.data?.type === "SKIP_WAITING") self.skipWaiting();
});

self.addEventListener("activate", (event) => {
    event.waitUntil(
        caches.keys()
            .then((keys) => Promise.all(keys
                .filter((key) => key.startsWith(CACHE_PREFIX) && key !== CACHE_NAME)
                .map((key) => caches.delete(key))))
            .then(() => self.clients.claim())
    );
    event.waitUntil(dropOldStoryPictures());
});

// Background Sync (Android Chrome): when connectivity returns, ask open pages
// to drain the chat/Story/Memento media outbox. The upload itself stays in the
// page, which holds the session and the IndexedDB records.
self.addEventListener("sync", (event) => {
    if (event.tag !== "valid-media-outbox") return;
    event.waitUntil(self.clients.matchAll({ type: "window" }).then((clients) => {
        for (const client of clients) client.postMessage({ type: "valid-media-outbox-sync" });
    }));
});

self.addEventListener("fetch", (event) => {
    const url = new URL(event.request.url);
    if (forYouKeyedMedia(event, url)) return;
    const mediaKey = mediaCacheKey(event.request);
    if (mediaKey) {
        event.respondWith(cachedMedia(event, mediaKey));
        return;
    }
    if (event.request.method !== "GET" || url.origin !== self.location.origin) return;

    // Authenticated JSON is deliberately network-only. The app owns the small,
    // user-scoped snapshots that are safe to restore offline.
    if (url.pathname.startsWith("/api/")) return;

    // The standalone guest link needs its own document, never the cached signed-in shell.
    if (url.pathname.startsWith("/app/quiz/")) return;
    if (event.request.mode === "navigate") {
        // Embedded game documents must receive their own HTML, never the PWA
        // shell. This also keeps non-app navigations out of offline routing.
        if (event.request.destination !== "document" || !url.pathname.startsWith("/app/")) return;
        // The waiting tab before Stripe is its own small page, not the shell.
        if (url.pathname === "/app/opening-payment.html") return;
        event.respondWith(caches.open(CACHE_NAME).then((cache) => cache.match("./")).then((cached) => cached || fetch(event.request)));
        return;
    }

    // Only files explicitly listed in APP_SHELL can ever be read from Cache
    // Storage. Unlisted same-origin media and other runtime responses stay on
    // the network even when an origin accidentally omits a private directive.
    // The CDN varies by Origin. Module requests include it but cache.addAll
    // does not. Only versioned shell scripts have identical bytes either way.
    const shellScript = event.request.destination === "script" && url.pathname.startsWith("/app/_static/");
    event.respondWith(caches.open(CACHE_NAME)
        .then(cache => cache.match(event.request, { ignoreVary: shellScript }))
        .then(cached => cached || fetch(event.request)));
});

// Runtime media cache: chat photos, Mementos, Story photos, thumbnails, video
// posters and avatars, so reopening a chat or Story doesn't download them again
// and they still show offline. Entries are keyed by host + path only, because
// the signed query (X-Amz-Signature, expiry) changes on every API response
// while the object doesn't. Never cached: API JSON (/api/ is not a media host),
// view-once media (chat-ephemeral/), videos and voice (destination isn't
// "image"), range requests, and anything requested or served as no-store.
// Bounded to MEDIA_CACHE_MAX_ENTRIES (≈100 MB at a typical ≈600 KB chat
// photo) and trimmed least-recently-used first. Its name has no CACHE_PREFIX,
// so an app update keeps it; signing out deletes it (VALID_CLEAR_MEDIA_CACHE).
const MEDIA_CACHE = "valid-media-v1";
const MEDIA_CACHE_MAX_ENTRIES = 160;
// A Story is gone after 24 hours, so its pictures are kept in caches of their
// own, one per 12 hours: this one and the one before it are read, older ones
// are deleted, and no picture stays longer than the Story could.
const STORY_CACHE_PREFIX = "valid-stories-";
const STORY_CACHE_MS = 12 * 60 * 60 * 1000;
const STORY_CACHE_MAX_ENTRIES = 60;
let clearedOldStories = false; // once per start of this worker, by whichever picture comes first
const isStoryPicture = (key) => new URL(key).pathname.includes("/stories/");
function storyCacheNames(now = Date.now()) {
    const slot = Math.floor(now / STORY_CACHE_MS);
    return [`${STORY_CACHE_PREFIX}${slot}`, `${STORY_CACHE_PREFIX}${slot - 1}`];
}
async function deleteStoryPictures(keep = []) {
    const names = (await caches.keys()).filter((name) => name.startsWith(STORY_CACHE_PREFIX) && !keep.includes(name));
    await Promise.all(names.map((name) => caches.delete(name)));
}
// Only hosts this worker's CSP connect-src allows it to fetch.
const MEDIA_HOSTS = new Set(["9472d27fa2e1a3762bd91728bb7d9437.r2.cloudflarestorage.com", "validappcdn.com"]);
const MEDIA_OBJECT = /\/(chat-attachments|chat-daily|stories|profile-pictures)\/[^?#]+\.(jpe?g|png|webp)$/i;
// Cross-origin <img> responses are opaque: their status can't be read, so an
// expired-signature error would look like a photo. A response waits here until
// the page reports that the image decoded (VALID_MEDIA_LOADED), then is stored.
const pendingMedia = new Map();
const MAX_PENDING_MEDIA = 24;
const touchedMedia = new Set();

function mediaURLKey(value) {
    let url;
    try { url = new URL(value); } catch (_) { return null; }
    if (url.protocol !== "https:" || !MEDIA_HOSTS.has(url.hostname) || url.pathname.includes("/chat-ephemeral/")) return null;
    return MEDIA_OBJECT.test(url.pathname) ? `${url.origin}${url.pathname}` : null;
}

function mediaCacheKey(request) {
    // A cached opaque response can only answer a no-cors request (an <img>);
    // canvas and share-card loads (cors) always go to the network.
    if (request.method !== "GET" || request.destination !== "image" || request.mode !== "no-cors"
        || request.cache === "no-store" || request.headers.has("range")) return null;
    return mediaURLKey(request.url);
}

function storable(response) {
    if (response.type === "opaque") return true;
    return response.ok && !/no-store/i.test(response.headers.get("cache-control") || "");
}

// Pictures saved before Stories had caches of their own have no known age.
async function dropOldStoryPictures() {
    try {
        await deleteStoryPictures(storyCacheNames());
        if (!await caches.has(MEDIA_CACHE)) return;
        const cache = await caches.open(MEDIA_CACHE);
        for (const request of await cache.keys()) if (isStoryPicture(request.url)) await cache.delete(request);
    } catch (_) { /* storage blocked: nothing was kept */ }
}

async function cachedStoryPicture(key) {
    const names = storyCacheNames();
    try {
        await deleteStoryPictures(names);
        for (const name of names) {
            const cached = await (await caches.open(name)).match(key);
            if (cached) return cached;
        }
    } catch (_) { /* storage blocked: the network has it */ }
    return null;
}

async function cachedMedia(event, key) {
    const story = isStoryPicture(key);
    if (!story && !clearedOldStories) {
        clearedOldStories = true;
        event.waitUntil(deleteStoryPictures(storyCacheNames()).catch(() => null));
    }
    const cache = await caches.open(story ? storyCacheNames()[0] : MEDIA_CACHE).catch(() => null);
    const cached = story ? await cachedStoryPicture(key) : await cache?.match(key).catch(() => null);
    if (cached && story) return cached;
    if (cached) {
        // Approximate LRU: move a hit to the young end once per worker lifetime.
        if (!touchedMedia.has(key)) {
            touchedMedia.add(key);
            const copy = cached.clone();
            event.waitUntil(cache.delete(key).then(() => cache.put(key, copy)).catch(() => null));
        }
        return cached;
    }
    const response = await fetch(event.request);
    if (cache && storable(response)) {
        pendingMedia.delete(key);
        pendingMedia.set(key, response.clone());
        while (pendingMedia.size > MAX_PENDING_MEDIA) pendingMedia.delete(pendingMedia.keys().next().value);
    }
    return response;
}

async function storeLoadedMedia(value) {
    const key = mediaURLKey(value);
    const response = key && pendingMedia.get(key);
    if (!response) return;
    pendingMedia.delete(key);
    try {
        const story = isStoryPicture(key);
        const cache = await caches.open(story ? storyCacheNames()[0] : MEDIA_CACHE);
        await cache.put(key, response);
        const keys = await cache.keys();
        const most = story ? STORY_CACHE_MAX_ENTRIES : MEDIA_CACHE_MAX_ENTRIES;
        for (const stale of keys.slice(0, Math.max(0, keys.length - most))) await cache.delete(stale);
    } catch (_) {
        // Out of quota: showing media never depends on caching it.
    }
}

self.addEventListener("message", (event) => {
    forgetOldClips();
    if (event.data?.type === "VALID_MEDIA_LOADED") event.waitUntil(storeLoadedMedia(event.data.url));
    else if (event.data?.type === "VALID_MEDIA_KEY" && fromThisApp(event.source)) {
        event.waitUntil(storeMediaKey(event.data).then(() => event.ports?.[0]?.postMessage(true)));
    }
    else if (event.data?.type === "VALID_CLEAR_MEDIA_KEYS") event.waitUntil(clearMediaKeys());
    // Also keeps the worker, and the clips in it, while For You is on screen (contract.js).
    else if (event.data?.type === "VALID_FORGET_CLIPS" && fromThisApp(event.source)) {
        if (event.data.unused) forgetUnusedClips();
        else forgetClips(Array.isArray(event.data.urls) ? event.data.urls : []);
        event.ports?.[0]?.postMessage(true);
    }
    else if (event.data?.type === "VALID_CLEAR_MEDIA_CACHE") {
        event.waitUntil(clearMediaKeys());
        pendingMedia.clear();
        touchedMedia.clear();
        event.waitUntil(caches.delete(MEDIA_CACHE).catch(() => null));
        event.waitUntil(deleteStoryPictures().catch(() => null));
    }
});

// For You profile media (six7 for-you-web-contract §3): viewer-bound links
// (a `v=` query) need the viewer's x-valid-media-key header, which <video>
// and <img> can't send. The page hands the key over per origin
// (VALID_MEDIA_KEY); this worker re-fetches those GETs with it (and the
// Range header) and passes the answer through; clips are kept in memory (keptClip). Keys live in memory
// and IndexedDB (the worker restarts at any time); signing out clears them.
// Keys are used only for these origins, live 24 hours (an exposure token's
// life), and are dropped by a sign-out or a clear, including one that arrives
// while a key is being stored (mediaKeysGeneration).
const KEYED_MEDIA_ORIGINS = new Set(["https://stories.validappcdn.com"]);
const MEDIA_KEY_LIFETIME_MS = 24 * 60 * 60 * 1000;
const mediaKeys = new Map();
let mediaKeysRead = null;
let mediaKeysGeneration = 0;

function freshMediaKey(entry, now = Date.now()) {
    const at = Number(entry?.at);
    return Boolean(entry?.headers && typeof entry.headers === "object") && at > now - MEDIA_KEY_LIFETIME_MS && at <= now + 60_000;
}

// Only a window of this app hands a key over (not another worker or page).
function fromThisApp(source) {
    if (!source || source.type !== "window" || typeof source.url !== "string") return false;
    const scope = self.registration?.scope || new URL("/app/", self.location.origin).href;
    return source.url.startsWith(scope);
}

function readMediaKeys() {
    const generation = mediaKeysGeneration;
    mediaKeysRead ||= badgeStore("readonly", (store) => store.get("mediaKeys"))
        .then((saved) => {
            if (generation !== mediaKeysGeneration) return;
            for (const [origin, entry] of Object.entries(saved || {})) {
                if (KEYED_MEDIA_ORIGINS.has(origin) && freshMediaKey(entry) && !mediaKeys.has(origin)) mediaKeys.set(origin, entry);
            }
        })
        .catch(() => null);
    return mediaKeysRead;
}

async function storeMediaKey({ origin, headers } = {}) {
    if (!KEYED_MEDIA_ORIGINS.has(origin) || !headers || typeof headers !== "object") return;
    const clean = Object.fromEntries(Object.entries(headers).filter(([name, value]) => /^x-valid-media-key$/i.test(name) && typeof value === "string" && value.length <= 512));
    if (!Object.keys(clean).length) return;
    const generation = mediaKeysGeneration;
    await readMediaKeys();
    if (generation !== mediaKeysGeneration) return;
    if (JSON.stringify(mediaKeys.get(origin)?.headers) !== JSON.stringify(clean)) forgetClips();
    mediaKeys.set(origin, { headers: clean, at: Date.now() });
    await badgeStore("readwrite", (store) => store.put(Object.fromEntries(mediaKeys), "mediaKeys")).catch(() => null);
    // A clear that came in during the write wins.
    if (generation !== mediaKeysGeneration) await badgeStore("readwrite", (store) => store.delete("mediaKeys")).catch(() => null);
}

async function clearMediaKeys() {
    mediaKeysGeneration += 1;
    mediaKeys.clear();
    forgetClips();
    mediaKeysRead = Promise.resolve();
    await badgeStore("readwrite", (store) => store.delete("mediaKeys")).catch(() => null);
}

function fetchKeyedMedia(url, keyHeaders, range, signal) {
    const headers = new Headers(keyHeaders);
    if (range) headers.set("range", range);
    // No `cache: "no-store"`: it disables Chrome's preflight cache (contract
    // draft 2). The edge answers viewer-bound media private, no-store anyway.
    return fetch(url, { mode: "cors", credentials: "omit", headers, signal });
}

// Clips kept in memory (Chrome). A phone has few video players, so a clip is
// asked for again on the way back, and Chrome also stops a waiting clip's
// download and asks again later. Here a clip has one download: it feeds the
// player as it arrives, waits when the player does, goes on where it stopped,
// and what came is kept for the way back. Oldest go first. Nothing is written
// to the phone: it ends with this worker, a sign-out, another account's key,
// the post leaving the page, ten minutes unused, or a minute after For You
// left the screen (VALID_FORGET_CLIPS).
// Safari and Firefox ask for media in their own way and pass straight through.
const KEEPS_CLIPS = Boolean(self.navigator?.userAgentData);
const CLIP_MEMORY_BYTES = (self.navigator?.deviceMemory > 4 ? 60 : 30) * 1024 * 1024;
const CLIP_KEPT_MS = 10 * 60 * 1000;
// Chrome drops a request and asks again at another place when it seeks.
const CLIP_HOLD_MS = 60;
// Further ahead than this than what came is its own request, not a wait.
const CLIP_SKIP_BYTES = 1024 * 1024;
const clips = new Map();

/** Asks for a clip from where it stopped. Null, or the answer when it is not one to keep. */
async function openClip(clip) {
    const stop = new AbortController();
    const answer = await fetchKeyedMedia(clip.url, clip.key, `bytes=${clip.have}-`, stop.signal);
    const [, start, size] = /^bytes (\d+)-\d+\/(\d+)$/.exec(answer.headers.get("content-range") || "") || [];
    if (answer.status !== 206 || !answer.body || Number(start) !== clip.have || Number(size) > CLIP_MEMORY_BYTES / 2 || (clip.size && clip.size !== Number(size))) return answer;
    clip.size = Number(size);
    clip.type = answer.headers.get("content-type") || "video/mp4";
    clip.reader = answer.body.getReader();
    clip.stop = () => { clip.reader = null; stop.abort(); };
    return null;
}

/** The next piece from the network, once for everyone waiting. A dropped connection is picked up once, then waits longer each time, until the page brings a new link. */
function moreOfClip(clip) {
    return clip.reading ||= (async () => {
        for (let again = false; ; again = true) {
            const { url } = clip;
            try {
                if (!clip.reader && await openClip(clip)) throw new Error("refused");
                const { done, value } = await clip.reader.read();
                if (done) throw new Error("ended early");
                clip.parts.push(value);
                clip.have += value.length;
                clip.failures = clip.retryAt = 0;
                if (clip.have >= clip.size) clip.reader = null;
                return trimClips();
            } catch (error) {
                clip.reader = null;
                // A new link that came meanwhile gets its own try.
                if (clip.players && (!again || clip.url !== url)) continue;
                clip.failures += 1;
                clip.retryAt = Date.now() + Math.min(30_000, 500 * 2 ** clip.failures);
                throw error;
            }
        }
    })().finally(() => { clip.reading = null; });
}

function trimClips() {
    let bytes = 0;
    for (const clip of clips.values()) bytes += clip.have;
    for (const clip of clips.values()) {
        if (bytes <= CLIP_MEMORY_BYTES) return;
        if (clip.players) continue;
        bytes -= clip.have;
        forgetClip(clip);
    }
}

function forgetClip(clip) {
    if (clips.get(clip.id) === clip) clips.delete(clip.id);
    if (clip.reader) clip.stop();
}

function forgetClips(urls = null) {
    const ids = urls && new Set(urls.map((url) => { try { return new URL(url).pathname; } catch (_) { return null; } }));
    for (const clip of [...clips.values()]) if (!ids || ids.has(clip.id)) forgetClip(clip);
}

const forgetOldClips = () => { for (const clip of [...clips.values()]) if (!clip.players && Date.now() - clip.at > CLIP_KEPT_MS) forgetClip(clip); };
const forgetUnusedClips = () => { for (const clip of [...clips.values()]) if (!clip.players) forgetClip(clip); };

/** The answer to a player's request from the one download, or null to let it through as it is. */
async function keptClip(url, key, header) {
    const id = new URL(url).pathname;
    const range = /^bytes=(\d+)-(\d*)$/.exec(header || "");
    if (!range) return null;
    const from = Number(range[1]);
    forgetOldClips();
    let clip = clips.get(id);
    if (!clip) {
        if (from) return null;
        clip = { id, url, key, parts: [], have: 0, size: 0, players: 0, failures: 0, retryAt: 0, at: Date.now() };
        clips.set(id, clip);
        clip.opening = openClip(clip);
    } else if (from > clip.have + CLIP_SKIP_BYTES) return null;
    // A new link: the page asked for it after a failure, so nothing that befell the old one counts. The same link is only the player trying again by itself.
    if (clip.url !== url) Object.assign(clip, { url, key, failures: 0, retryAt: 0 });
    if (clip.retryAt > Date.now()) return Response.error();
    let refused;
    try { refused = await clip.opening; } catch (error) { forgetClip(clip); throw error; }
    if (refused) { forgetClip(clip); return refused.bodyUsed ? null : refused; }
    // Newest last.
    if (clips.get(id) === clip) { clips.delete(id); clips.set(id, clip); }
    clip.at = Date.now();
    const end = Math.min(range[2] ? Number(range[2]) : Infinity, clip.size - 1);
    if (from > end) return new Response(null, { status: 416, headers: { "content-range": `bytes */${clip.size}` } });
    return new Response(clipStream(clip, from, end), { status: 206, headers: {
        "content-type": clip.type, "accept-ranges": "bytes", "cache-control": "no-store",
        "content-length": String(end - from + 1), "content-range": `bytes ${from}-${end}/${clip.size}`,
    } });
}

function clipStream(clip, from, end) {
    let at = from, part = 0, start = 0, here = true;
    clip.players += 1;
    const leave = () => {
        if (!here) return;
        here = false;
        clip.players -= 1;
        setTimeout(() => { if (!clip.players && clip.reader) clip.stop(); }, CLIP_HOLD_MS);
    };
    return new ReadableStream({
        async pull(controller) {
            try {
                while (at >= clip.have) await moreOfClip(clip);
                if (!here) return;
                while (at >= start + clip.parts[part].length) start += clip.parts[part++].length;
                const piece = clip.parts[part].subarray(at - start, end + 1 - start);
                at += piece.length;
                controller.enqueue(piece);
                if (at <= end) return;
                controller.close();
            } catch (error) {
                if (here) controller.error(error);
            }
            leave();
        },
        cancel: leave,
    }, { highWaterMark: 0 });
}

function forYouKeyedMedia(event, url) {
    if (event.request.method !== "GET" || !url.searchParams.has("v") || !KEYED_MEDIA_ORIGINS.has(url.origin)) return false;
    event.respondWith(readMediaKeys().then(() => {
        const stored = mediaKeys.get(url.origin);
        if (!freshMediaKey(stored)) {
            mediaKeys.delete(url.origin);
            return fetch(event.request);
        }
        const range = event.request.headers.get("range");
        const plain = () => fetchKeyedMedia(event.request.url, stored.headers, range);
        if (!KEEPS_CLIPS || event.request.destination !== "video") return plain();
        return keptClip(event.request.url, stored.headers, range).catch(() => null).then((kept) => kept || plain());
    }));
    return true;
}

function safeNotificationURL(value) {
    try {
        const url = new URL(value || "/app/", self.location.origin);
        if (url.origin === self.location.origin && url.pathname.startsWith("/app/")) return url.href;
    } catch (_) {
        // Use the app home when a provider payload is malformed.
    }
    return new URL("/app/", self.location.origin).href;
}

// The page reports which chat it shows (VALID_ACTIVE_CHAT). Worker memory can be
// dropped between pushes, so a focused client's URL (?chat=) is the fallback.
const activeChats = new Map();

self.addEventListener("message", (event) => {
    const clientId = event.source?.id;
    if (event.data?.type === "VALID_ACTIVE_CHAT" && clientId) {
        activeChats.set(clientId, event.data.visible && event.data.chatId ? String(event.data.chatId) : null);
    } else if (event.data?.type === "VALID_CLOSE_CALL_NOTIFICATION" && event.data.callId) {
        // The page answered, declined or ended this call: its system ringer
        // (shown beside an unfocused window) has nothing left to do.
        const callId = String(event.data.callId);
        stoppedRings.add(callId);
        event.waitUntil(closeCallNotifications(callId).catch(() => null));
    } else if (event.data?.type === "VALID_BADGE_SYNC") {
        event.waitUntil(writeBadgeCount(Math.max(0, Number(event.data.count) || 0)));
        event.waitUntil(writeChatBadge(Number.isInteger(event.data.chats) ? event.data.chats : null));
    } else if (event.data?.type === "VALID_SIGNED_OUT" || event.data?.type === "VALID_SIGNED_IN") {
        event.waitUntil(writeSignedOut(event.data.type === "VALID_SIGNED_OUT"));
        if (event.data.type === "VALID_SIGNED_OUT") event.waitUntil(clearMediaKeys());
        if (event.data.type === "VALID_SIGNED_OUT") event.waitUntil(clearNotifications().catch(() => null));
    } else if (event.data?.type === "VALID_TAKE_CALL_ANSWER" && fromThisApp(event.source)) {
        event.waitUntil(takeCallAnswer(event.data.callId).then((answer) => event.ports?.[0]?.postMessage(answer)));
    } else if (event.data?.type === "VALID_PUSH_OWNER") {
        event.waitUntil(badgeStore("readwrite", (store) => store.put(event.data.userId ? String(event.data.userId) : null, "pushOwner")).catch(() => null));
    }
});

function badgeStore(mode, operation) {
    return new Promise((resolve, reject) => {
        const open = indexedDB.open("valid-worker", 1);
        open.onupgradeneeded = () => open.result.createObjectStore("state");
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
            try {
                const transaction = open.result.transaction("state", mode);
                const request = operation(transaction.objectStore("state"));
                transaction.oncomplete = () => { open.result.close(); resolve(request.result); };
                transaction.onerror = () => { open.result.close(); reject(transaction.error); };
            } catch (error) {
                open.result.close?.();
                reject(error);
            }
        };
    });
}

const readBadgeCount = () => badgeStore("readonly", (store) => store.get("badge")).then((value) => Number(value) || 0).catch(() => 0);
const writeBadgeCount = (count) => badgeStore("readwrite", (store) => store.put(count, "badge")).catch(() => null);
// No account is signed in on this device (the page says so at a departure and
// clears it at sign-in): a push still on its way for the account that left is
// shown without its sender or text, and does not count on the badge.
const readSignedOut = () => badgeStore("readonly", (store) => store.get("signedOut")).then((value) => value === true).catch(() => false);
const writeSignedOut = (value) => badgeStore("readwrite", (store) => store.put(value, "signedOut")).catch(() => null);
// SignOutHygiene on the iPhone: what the account that left was shown doesn't
// stay on the lock screen, where the next one could still tap it.
async function clearNotifications() {
    for (const shown of await self.registration.getNotifications()) {
        if (shown.data?.type !== "signed_out") shown.close();
    }
}

// Answer on a call notification with no app open: the page that opens for it
// asks here, once and within a minute.
const CALL_ANSWER_MS = 60_000;
const rememberCallAnswer = (callId) => badgeStore("readwrite", (store) => store.put({ callId: String(callId), at: Date.now() }, "callAnswer")).catch(() => null);
async function takeCallAnswer(callId) {
    const saved = await badgeStore("readonly", (store) => store.get("callAnswer")).catch(() => null);
    if (!saved || saved.callId !== String(callId)) return false;
    const taken = await badgeStore("readwrite", (store) => store.put(null, "callAnswer")).then(() => true, () => false);
    const age = Date.now() - saved.at;
    return taken && age >= 0 && age < CALL_ANSWER_MS;
}

async function updateAppBadge(payload) {
    if (!self.navigator || !("setAppBadge" in self.navigator)) return;
    // Prefer the server's unread count; otherwise count pushes since the page
    // last reported its own badge (VALID_BADGE_SYNC).
    const explicit = Number(payload.badge ?? payload.data?.badge ?? payload.data?.badge_count);
    const count = Number.isFinite(explicit) && explicit >= 0 ? explicit : await readBadgeCount() + 1;
    // The server's chat count holds friend requests too.
    if (/^(chat_|people_request$)/.test(notificationType(payload))) {
        const chats = await readChatBadge();
        if (chats !== null) await writeChatBadge(chats + 1);
    }
    await showAppBadge(count);
}

async function showAppBadge(count) {
    await writeBadgeCount(count);
    await Promise.resolve(count > 0 ? self.navigator.setAppBadge(count) : self.navigator.clearAppBadge?.()).catch(() => null);
}

// How much of the badge is chats, as the page last said plus the chat pushes
// since; null until a page says. Reading a chat from its notification then
// takes only its messages off, as opening the chat does.
const readChatBadge = () => badgeStore("readonly", (store) => store.get("chatBadge")).then((value) => Number.isInteger(value) ? value : null).catch(() => null);
const writeChatBadge = (count) => badgeStore("readwrite", (store) => store.put(count, "chatBadge")).catch(() => null);
async function chatsUnreadNow(unread) {
    if (!self.navigator || !("setAppBadge" in self.navigator)) return;
    const [total, chats] = [await readBadgeCount(), await readChatBadge()];
    if (chats === null) return;
    await writeChatBadge(unread);
    await showAppBadge(Math.max(0, total - chats) + unread);
}

function notificationType(payload) {
    return String(payload.type || payload.data?.type || "");
}

async function clientViewingChat(chatId) {
    if (!chatId) return null;
    const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    return windows.find((client) => {
        if (!client.focused || client.visibilityState !== "visible") return false;
        if (activeChats.has(client.id)) return activeChats.get(client.id) === chatId;
        try { return new URL(client.url).searchParams.get("chat") === chatId; } catch (_) { return false; }
    }) || null;
}

// Safari revokes a subscription whose pushes show nothing, so on WebKit a
// suppressed chat push is still shown silently and closed at once.
const appleWebKit = () => /AppleWebKit/.test(self.navigator?.userAgent || "") && !/Chrome|Chromium|Edg\//.test(self.navigator.userAgent);

async function showSuppressedOnWebKit(title, data) {
    if (!appleWebKit()) return;
    const shown = `valid-suppressed-${Date.now()}`;
    await self.registration.showNotification(title, { body: "", tag: shown, silent: true, data });
    (await self.registration.getNotifications({ tag: shown })).forEach((notification) => notification.close());
}

// A visible Valid window rings in the page itself (calls/index.js), so the
// worker hands the call to it instead of showing a second, system ringer.
async function visibleAppWindow() {
    return (await appWindows()).find((client) => client.visibilityState === "visible") || null;
}

const callTag = (callId) => `valid-call-${callId}`;

// Re-alert a ringing call: show the same notification again (renotify: sound,
// vibration, heads-up) every few seconds while the ring lasts, on Android and
// desktop (never WebKit). OFF until checked on a real Android phone; tests in
// scripts/tests/service-worker-call-realert.test.mjs run it on. Stops on call_ended, a tap, a close, a
// visible Valid window, or the ring window: the server's seconds left when the
// push carries them (ring_seconds_left), else 45 s, from arrival, at most 120 s.
const CALL_REALERT = false;
const CALL_REALERT_INTERVAL_MS = 5_000;
const CALL_RING_DEFAULT_MS = 45_000;
const CALL_RING_MAX_MS = 120_000;
// Call ids whose ring stopped (worker memory; a restarted worker also checks
// that the ringing notification is still the one showing).
const stoppedRings = new Set();
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function ringWindowMs(payload) {
    const left = Number(payload.data?.ring_seconds_left ?? payload.ring_seconds_left);
    return Number.isFinite(left) && left >= 0 ? Math.min(left * 1000, CALL_RING_MAX_MS) : CALL_RING_DEFAULT_MS;
}

async function realertRing(title, options, callId, windowMs) {
    const started = performance.now();
    while (true) {
        await pause(CALL_REALERT_INTERVAL_MS);
        if (stoppedRings.has(callId) || performance.now() - started >= windowMs) return;
        const showing = await self.registration.getNotifications({ tag: options.tag });
        if (!showing.some((notification) => notification.data?.type === "incoming_call" && notification.data?.callId === callId)) return;
        if ((await visibleAppWindow())?.focused) return;
        await self.registration.showNotification(title, options);
    }
}

async function closeCallNotifications(callId) {
    if (!callId) return;
    (await self.registration.getNotifications({ tag: callTag(callId) })).forEach((notification) => notification.close());
}

// call_ended: the ring stopped for this person (answered or declined on any
// device, or missed). With Valid on screen the ringing notification is just
// closed; otherwise the server's quiet notice replaces it under the same tag
// (every push must show something, or Safari/Firefox withdraw the
// subscription and Chrome shows a generic one). Replacing by tag instead of
// closing first matters: Chrome keys persistent notifications by tag, so a
// close() still in flight could dismiss the replacement.
async function presentCallEnded(payload, url) {
    const callId = String(payload.data?.call_id || "");
    stoppedRings.add(callId);
    const chatId = String(payload.data?.chat_id || url.searchParams.get("chat") || "");
    for (const client of await appWindows()) client.postMessage({ type: "VALID_CALL_ENDED", callId, chatId, reason: payload.data?.reason || "" });
    const title = payload.title || "Valid";
    const data = { url: url.href, type: "call_ended", callId, chatId };
    if (await visibleAppWindow()) {
        await closeCallNotifications(callId);
        return showSuppressedOnWebKit(title, data);
    }
    await self.registration.showNotification(title, {
        body: payload.body || "",
        icon: "/assets/pwa/icon-192.png",
        badge: "/assets/pwa/badge-96.png",
        tag: callId ? callTag(callId) : undefined,
        renotify: false,
        silent: true,
        timestamp: Number(payload.timestamp) || Date.now(),
        data,
    });
}

// What a chat notification does without opening Valid, named as on the iPhone
// (AppDelegate.registerChatNotificationCategories). Only where the browser
// draws buttons, and Reply only where it takes a typed answer: elsewhere the
// notification stays as it was. The push must say whose chat it is and how far
// it was read; one cut to size (web_push.py) doesn't. An invitation's chat
// takes neither until it is accepted. A friend request has Add back when the
// push says it may (friend_request_push.py: someone they may know).
// The iPhone's Add back needs the phone unlocked. Android runs a button on the
// lock screen without asking, and won't let one open a page either, so a phone
// gets none: a tap opens the request, unlocking first (tried on Android 15).
const ON_A_COMPUTER = /Macintosh|Windows NT|CrOS/;
function notificationActions({ type, chatId, recipientId, sequence, requesterId }) {
    const most = Number(self.Notification?.maxActions) || 0;
    if (most && requesterId && recipientId && ON_A_COMPUTER.test(self.navigator?.userAgent || "")) return [{ action: "add_back", title: "Add back" }];
    if (!most || !type.startsWith("chat_") || type === "chat_invitation" || !chatId || !recipientId) return [];
    const actions = [];
    if ("reply" in (self.NotificationEvent?.prototype || {})) actions.push({ action: "reply", type: "text", title: "Reply", placeholder: "Message" });
    if (sequence) actions.push({ action: "mark_read", title: "Mark as Read" });
    return actions.slice(0, most);
}

const actionID = (value) => /^[\w-]{1,64}$/.test(String(value ?? "")) ? String(value).toLowerCase() : null;

/** What the actions need to know about a push; never its words. */
function actionData(payload, type) {
    if (type === "people_request" && payload.data?.add_back === true) {
        return { requesterId: actionID(payload.data.user_id), recipientId: actionID(payload.data.recipient_user_id) };
    }
    if (!type.startsWith("chat_")) return {};
    const { chat_id, message_id, recipient_user_id, room_sequence } = payload.data || {};
    return {
        chatId: actionID(chat_id), messageId: actionID(message_id), recipientId: actionID(recipient_user_id),
        sequence: Number.isSafeInteger(room_sequence) && room_sequence > 0 ? room_sequence : null,
    };
}

const OPENS = new Map(Object.entries({
    people_request: ["friend_requests", "chats"], inbox: ["inbox", "feed"], camera: ["camera", "feed"], submit_question: ["submit_question", "profile"],
    camera_filter_ready: ["activity", "feed"],
}));

async function presentPush(payload) {
    const type = notificationType(payload);
    // call_ended still closes a ring it replaces; everything else is neutral.
    if (type !== "call_ended" && await readSignedOut()) {
        return self.registration.showNotification("Valid", {
            body: "You have a new update.",
            icon: "/assets/pwa/icon-192.png",
            badge: "/assets/pwa/badge-96.png",
            tag: "valid-signed-out",
            renotify: false,
            timestamp: Number(payload.timestamp) || Date.now(),
            data: { url: new URL("/app/?signin=1", self.location.origin).href, type: "signed_out" },
        });
    }
    const url = new URL(safeNotificationURL(payload.url));
    // Story screenshot notices open that Story's viewers list.
    if (type === "story_capture" && url.searchParams.has("story")) url.searchParams.set("viewers", "1");
    // Pokes open the Pokes list (six7 docs/pokes.md); the server's link is the Feed's.
    if (type === "poke" || type === "poke_back") {
        url.searchParams.delete("tab");
        url.searchParams.set("notification", "pokes");
    }
    // Screens the iPhone opens that the server's link doesn't name yet (routes/push-links.js).
    const [open, tab] = OPENS.get(type === "camera_filter_ready" || (type === "people_request" && !url.searchParams.has("chat")) ? type : payload.data?.destination) || [];
    if (open && !url.searchParams.has("open")) {
        url.searchParams.delete("notification");
        url.searchParams.set("tab", tab);
        url.searchParams.set("open", open);
        if (type === "camera_filter_ready" && payload.data?.filter_id) url.searchParams.set("made", payload.data.filter_id);
    }
    const data = { url: url.href, type };
    const title = payload.title || "Valid";
    const tag = typeof payload.tag === "string" && payload.tag.trim() ? payload.tag.trim() : undefined;

    // For You messages and friend requests alert as chat messages do, on the iPhone too.
    const forYouChatId = type === "profile_chat_message" ? String(payload.data?.for_you_chat_id || "") : undefined;
    if (type.startsWith("chat_") || type.startsWith("people_request") || forYouChatId) {
        const chatId = String(payload.data?.chat_id || url.searchParams.get("chat") || "");
        const viewer = await clientViewingChat(chatId);
        if (viewer) {
            viewer.postMessage({ type: "VALID_PUSH_IN_ACTIVE_CHAT", chatId, payload: { title, body: payload.body, type, url: data.url } });
            return showSuppressedOnWebKit(title, data);
        }
        // Valid is open on another screen: an in-app banner, as on iOS,
        // instead of a second system notification.
        const foreground = (await appWindows()).find((client) => client.focused && client.visibilityState === "visible");
        if (foreground) {
            foreground.postMessage({ type: "VALID_PUSH_FOREGROUND", payload: { title, body: payload.body || "", type, url: data.url, forYouChatId } });
            return Promise.all([showSuppressedOnWebKit(title, data), updateAppBadge(payload)]);
        }
    }
    if (type === "call_ended") return presentCallEnded(payload, url);

    const options = {
        body: payload.body || "You have a new update.",
        icon: "/assets/pwa/icon-192.png",
        // Android draws the badge from its alpha channel: a white glyph on transparency.
        badge: "/assets/pwa/badge-96.png",
        tag,
        renotify: Boolean(tag),
        timestamp: Number(payload.timestamp) || Date.now(),
        data,
    };
    const about = { ...data, ...actionData(payload, type) };
    const actions = notificationActions(about);
    if (actions.length) Object.assign(options, { actions, data: about });
    if (type === "incoming_call") {
        const callId = String(payload.data?.call_id || url.searchParams.get("call") || "");
        const chatId = String(payload.data?.chat_id || url.searchParams.get("chat") || "");
        const callURL = new URL("/app/", self.location.origin);
        callURL.search = new URLSearchParams({ signin: "1", tab: "chats", chat: chatId, call: callId }).toString();
        const page = await visibleAppWindow();
        // A visible Valid window rings in the page itself.
        if (page) page.postMessage({ type: "VALID_INCOMING_CALL", callId, chatId });
        // Only a focused one replaces the system ringer: a window visible but
        // behind other apps, or one the browser keeps silent (autoplay, no tap
        // yet), would otherwise ring unseen or unheard.
        if (page?.focused) return showSuppressedOnWebKit(title, data);
        Object.assign(options, {
            tag: tag || callTag(callId),
            renotify: true,
            requireInteraction: true,
            vibrate: [400, 200, 400, 200, 400, 200, 400],
            actions: [{ action: "answer", title: "Answer" }, { action: "decline", title: "Decline" }],
            data: { ...data, url: callURL.href, callId, chatId },
        });
    }
    await Promise.all([self.registration.showNotification(title, options), updateAppBadge(payload)]);
    if (type === "incoming_call" && CALL_REALERT && !appleWebKit()) {
        await realertRing(title, options, options.data.callId, ringWindowMs(payload));
    }
}

// The browser replaced this subscription (or dropped it: then a new one is
// made with the same key). The new one is registered for the account that
// held the old one, with the session cookie; if that fails, the page
// registers it at its next start (it reads the browser's current one).
async function renewPushSubscription(event) {
    try {
        let subscription = event.newSubscription || null;
        const key = event.oldSubscription?.options?.applicationServerKey;
        if (!subscription && key) subscription = await self.registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
        if (!subscription) return;
        const owner = await badgeStore("readonly", (store) => store.get("pushOwner")).catch(() => null);
        if (!owner) return;
        await fetch(new URL(`/api/v1/users/${encodeURIComponent(owner)}/web-push-subscriptions`, self.location.origin).href, {
            method: "POST",
            credentials: "include",
            headers: { "Content-Type": "application/json", Accept: "application/json" },
            body: JSON.stringify(subscription.toJSON()),
        });
    } catch (_) {
        // Registered by the page at its next start.
    }
}

self.addEventListener("pushsubscriptionchange", (event) => {
    event.waitUntil(renewPushSubscription(event));
});

self.addEventListener("push", (event) => {
    let payload = {};
    try {
        payload = event.data?.json() || {};
    } catch (_) {
        payload = { body: event.data?.text() || "You have a new update." };
    }
    event.waitUntil(presentPush(payload));
});

async function appWindows() {
    const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    return windows.filter((client) => {
        const url = new URL(client.url);
        return url.origin === self.location.origin && url.pathname.startsWith("/app/");
    }).sort((left, right) => Number(right.focused) - Number(left.focused)
        || Number(right.visibilityState === "visible") - Number(left.visibilityState === "visible"));
}

async function declineCall(data) {
    await closeCallNotifications(data.callId);
    const [client] = await appWindows();
    // An open page declines with its signed-in API client.
    if (client) return client.postMessage({ type: "VALID_CALL_DECLINE", callId: data.callId, chatId: data.chatId });
    // Otherwise use the first-party session cookie: same-origin, never a stored token.
    if (!/^[\w-]{1,64}$/.test(data.callId || "")) return;
    const session = await fetch("/api/v1/auth/session", { credentials: "include", cache: "no-store" })
        .then((response) => response.ok ? response.json() : null).catch(() => null);
    const userId = session?.user?.id;
    if (!/^[\w-]{1,64}$/.test(String(userId || ""))) return;
    await fetch(`/api/v1/users/${encodeURIComponent(userId)}/calls/${encodeURIComponent(data.callId)}/decline`, {
        method: "POST", credentials: "include", headers: { Accept: "application/json" },
    }).catch(() => null);
}

// A notification's own request to the server, with the first-party session
// cookie as declineCall's. While the connection or the server fails it goes
// again with the same body, so a message keeps its one client_request_id and
// is never sent twice. A request gives up within a minute and a half, a whole
// reply within about three: the browser ends a worker that takes five.
const ACTION_TIMEOUT_MS = 15_000;
const ACTION_WAITS_MS = [2_000, 6_000, 15_000];
const mayPass = (status) => !status || status === 408 || status === 425 || status >= 500;

async function actionRequest(path, body = null, waits = ACTION_WAITS_MS) {
    for (let attempt = 0; ; attempt++) {
        const answer = { status: 0, data: null };
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), ACTION_TIMEOUT_MS);
        try {
            const response = await fetch(path, {
                credentials: "include", cache: "no-store", signal: controller.signal,
                ...(body ? { method: "POST", headers: { Accept: "application/json", "Content-Type": "application/json" }, body: JSON.stringify(body) }
                    : { headers: { Accept: "application/json" } }),
            });
            answer.status = response.status;
            answer.data = await response.json().catch(() => null);
        } catch (_) {
            // No connection, or no answer in time.
        } finally {
            clearTimeout(timer);
        }
        if (!mayPass(answer.status) || attempt >= waits.length) return answer;
        await pause(waits[attempt]);
        // Signing out drops what hasn't gone out yet, here too.
        if (await readSignedOut()) return { status: 401, data: null };
    }
}

/** Who this browser is signed in as now: "" for nobody, null when that can't be told. */
async function signedInAccount() {
    if (await readSignedOut()) return "";
    const { status, data } = await actionRequest("/api/v1/auth/session");
    if (status === 401) return "";
    return actionID(data?.user?.id);
}

// Paths name the account the push was for, so the server refuses them too if
// another one signs in after the check.
const chatPath = ({ recipientId, chatId }) => `/api/v1/users/${encodeURIComponent(recipientId)}/chats/${encodeURIComponent(chatId)}`;
const timeZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";

/** Reads through the message the notification showed; anything newer stays unread. */
async function readChat(data, waits) {
    const { data: read } = await actionRequest(`${chatPath(data)}/read?include_unread_count=true`, { through_sequence: data.sequence, timezone: timeZone() }, waits);
    if (Number.isInteger(read?.unread_count)) await chatsUnreadNow(read.unread_count);
}

async function markReadFromNotification(data) {
    if (data.sequence && await signedInAccount() === data.recipientId) await readChat(data);
}

/** Closes the notification that was answered, not a newer message that took its place. */
async function closeAnswered({ tag, data }) {
    for (const shown of await self.registration.getNotifications({ tag })) {
        if (shown.data?.chatId === data.chatId && shown.data?.messageId === data.messageId) shown.close();
    }
}

// ChatDraftModel.sendFailed. The iPhone's own Reply says nothing when it fails.
const REPLY_FAILED = "Couldn't send. Try again.";

// Reply (PushNotificationManager.replyToChatNotification). The words go to the
// server and nowhere else: they are never stored or logged, so a reply that
// can't go out has to be typed again, and the notice says so.
async function replyFromNotification(notification, text) {
    const { data, title } = notification;
    const message = { body: text, client_request_id: crypto.randomUUID(), timezone: timeZone() };
    let account = await signedInAccount();
    let status = 0;
    if (account === data.recipientId) {
        // Replying reads what the notification showed. A failed read doesn't stop the reply.
        if (data.sequence) await readChat(data, []);
        ({ status } = await actionRequest(`${chatPath(data)}/messages`, message));
    }
    if (status >= 200 && status < 300) return closeAnswered(notification);
    // Its own tag: a newer message in this chat keeps its notification.
    const tag = `valid-reply-failed-${data.chatId}`;
    await showActionFailed({ title, data }, { body: REPLY_FAILED, tag, status, account });
    // Answering this notice itself and failing again only replaced it.
    if (notification.tag !== tag) await closeAnswered(notification);
}

/** An action that didn't go through, said in a notice a tap opens the same screen from. */
async function showActionFailed({ title, data }, { body, tag, status, account }) {
    // Signed out, or another account in, while it was on its way?
    if (status === 401 || status === 403 || await readSignedOut()) account = await signedInAccount();
    // Then whoever has the phone now isn't told who it was about.
    const forAnother = account !== null && account !== data.recipientId;
    await self.registration.showNotification(forAnother ? "Valid" : title, {
        body,
        icon: "/assets/pwa/icon-192.png",
        badge: "/assets/pwa/badge-96.png",
        tag,
        renotify: true,
        timestamp: Date.now(),
        // The server's no (blocked, removed, a paused account) stays a no: the
        // tap opens the chat or the requests, which say why.
        actions: !forAnother && (mayPass(status) || status === 429) ? notificationActions(data) : [],
        data: forAnother ? { url: new URL("/app/?signin=1", self.location.origin).href, type: "signed_out" } : data,
    });
}

// FriendRequestPushCopy.failure.
const ADD_BACK_FAILED = "Couldn't add them back. Tap to try again.";

// Add back (PushNotificationManager.addBackFriend): the accept the app's own
// button sends. The server answers a second one with the same friendship.
async function addBackFromNotification({ title, tag, data }) {
    const account = await signedInAccount();
    const user = `/api/v1/users/${encodeURIComponent(data.recipientId)}`;
    let status = 0;
    if (account === data.recipientId) {
        const zone = new URLSearchParams({ timezone: timeZone() });
        ({ status } = await actionRequest(`${user}/people/requests/${encodeURIComponent(data.requesterId)}/accept?${zone}`, {}));
    }
    if (status >= 200 && status < 300) {
        const { data: chats } = await actionRequest(`${user}/chats-unread-count`, null, []);
        if (Number.isInteger(chats?.unread_count)) await chatsUnreadNow(chats.unread_count);
        return;
    }
    // The request's own tag: its accept or a newer request replaces the notice.
    await showActionFailed({ title, data }, { body: ADD_BACK_FAILED, tag, status, account });
}

async function openNotificationTarget(url, call = null) {
    const [client] = await appWindows();
    if (client) {
        // A call rings (or answers) in the running app at once, before the
        // Chats route finishes loading the room; the route then only shows it.
        if (call) {
            client.postMessage({ type: "VALID_INCOMING_CALL", ...call });
        }
        // Route inside the running app instead of reloading it.
        client.postMessage({ type: "VALID_NOTIFICATION_CLICK", url });
        return client.focus();
    }
    if (call?.answer) await rememberCallAnswer(call.callId);
    return self.clients.openWindow(url);
}

self.addEventListener("notificationclose", (event) => {
    if (event.notification?.data?.callId) stoppedRings.add(String(event.notification.data.callId));
});

self.addEventListener("notificationclick", (event) => {
    const data = event.notification.data || {};
    const reply = event.action === "reply" ? String(event.reply || "").trim() : "";
    if (reply) {
        // Closed once the reply is out: if the phone stops this worker first,
        // the notification is still there and nobody thinks it was sent.
        event.waitUntil(replyFromNotification(event.notification, reply));
        return;
    }
    event.notification.close();
    if (event.action === "mark_read") {
        event.waitUntil(markReadFromNotification(data));
        return;
    }
    if (event.action === "add_back") {
        event.waitUntil(addBackFromNotification(event.notification));
        return;
    }
    if (data.callId) stoppedRings.add(String(data.callId));
    if (event.action === "decline") {
        event.waitUntil(declineCall(data));
        return;
    }
    const target = new URL(safeNotificationURL(data.url));
    target.searchParams.delete("answer");
    // Answer joins straight away; a tap on the ringing notification itself
    // opens the in-app ringer so the person can still choose.
    const answer = event.action === "answer";
    const call = data.callId && (answer || data.type === "incoming_call")
        ? { callId: data.callId, chatId: data.chatId, answer } : null;
    event.waitUntil(openNotificationTarget(target.href, call));
});
