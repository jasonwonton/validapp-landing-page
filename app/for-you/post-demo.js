// The localhost demo's answers for posting to For You (post-api.js sends
// every call here on the demo, the byte upload included). Never part of
// production: only post-api.js imports it, and only on the demo.
//
// `?foryou=` as demo.js (watch: watch only; noprofile: no profile yet).
// `?fypost=` picks a case: limit (the daily limit), flaky (the first create
// answers 503), refuse (403 for_you_profile_audience), private (the profile
// is private), many (two profiles), nofollowers (nobody follows it), putfail
// (every upload fails at the network), slowput (each upload takes 4 s),
// badphoto (finalize fails), lock (a parent keeps Everyone off), narrow (the
// server posts to Followers), ingest (the server converts browser videos:
// /media-ingests profile_post), ingestoff (that route answers 422, as before
// #2409 is deployed), ingestfail (the conversion fails media_unreadable),
// soundfail (a sound's bytes can't be read), soundgone (409 sound_unavailable
// on create), soundsearchfail (searching sounds answers 503), nosounds (no
// sound anywhere), late (your own grid has a new post only from its third read),
// lost (the post is made, but its answer never arrives).
// `window.__validForYouPostHealed = true` ends putfail, limit and lost.

import { usePostDemo } from "./setup-demo.js";

const FIXTURES = "/tests/fixtures/for-you";
const MAIN = "d4000000-0000-4000-8000-000000000001";
const SECOND = "d4000000-0000-4000-8000-000000000002";

// The same made-up sounds as demo.js's Discover, plus the library's; each plays a tone made here.
const SOUNDS = [
    { id: "e1000000-0000-4000-8000-000000000001", title: "late night keys", owner_username: "leo_on_keys", posts_count: 42, week_uses: 12, trend: "up", duration_ms: 14_000, tags: ["piano"], notes: [262, 330, 392, 523] },
    { id: "e1000000-0000-4000-8000-000000000002", title: "", owner_username: "maya.makes", posts_count: 7, duration_ms: 9000, tags: [], notes: [440, 494] },
    { id: "e1000000-0000-4000-8000-000000000003", title: "Valid theme", owner_username: null, posts_count: 1204, duration_ms: 20_000, tags: ["valid"], notes: [392, 523, 659], pinned: true },
    { id: "e2000000-0000-4000-8000-000000000001", title: "Hallway Hype", owner_username: null, posts_count: 88, duration_ms: 12_000, tags: ["school", "hype"], notes: [330, 415, 494], library: true },
    { id: "e2000000-0000-4000-8000-000000000002", title: "Late bus", owner_username: "ana.p", posts_count: 3, duration_ms: 8000, tags: ["chill"], notes: [294, 349], library: true },
];
/** A quiet tone, `seconds` long, as a WAV file. */
function toneFile({ notes, duration_ms: ms }) {
    const rate = 8000;
    const count = Math.floor((ms / 1000) * rate);
    const view = new DataView(new ArrayBuffer(44 + count * 2));
    const text = (at, value) => [...value].forEach((character, index) => view.setUint8(at + index, character.charCodeAt(0)));
    text(0, "RIFF"); view.setUint32(4, 36 + count * 2, true); text(8, "WAVEfmt "); view.setUint32(16, 16, true); view.setUint16(20, 1, true); view.setUint16(22, 1, true);
    view.setUint32(24, rate, true); view.setUint32(28, rate * 2, true); view.setUint16(32, 2, true); view.setUint16(34, 16, true); text(36, "data"); view.setUint32(40, count * 2, true);
    for (let at = 0; at < count; at += 1) {
        const beat = at / (rate / 2);
        const fade = 1 - (beat % 1) * 0.8;
        view.setInt16(44 + at * 2, Math.sin((at / rate) * 2 * Math.PI * notes[Math.floor(beat) % notes.length]) * fade * 6000, true);
    }
    return new Blob([view.buffer], { type: "audio/wav" });
}

const error = (status, detail, message = detail?.message || "Request failed") => Object.assign(new Error(message), { status, detail });
const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

let shared = null;

export function postDemoState() {
    return shared ? {
        requests: shared.requests.map((request) => ({ ...request })),
        uploads: shared.uploads.map((upload) => ({ ...upload })),
        ingests: [...shared.ingests.values()].map(({ ingest_id, state, contentType }) => ({ ingest_id, state, contentType })),
        posts: shared.posts.map((post) => ({ ...post })),
        selection: { ...shared.selection },
    } : null;
}

export function createPostDemo({ getUserId }) {
    if (shared) return shared.api;
    const params = new URLSearchParams(location.search);
    const mode = params.get("foryou") || "1";
    const cases = new Set((params.get("fypost") || "").split(",").filter(Boolean));
    const requests = [];
    const uploads = [];
    const posts = [];
    const sessions = new Map();
    const ingests = new Map();
    const tones = new Map();
    const pictures = new Map();
    const reads = new Map();
    // Your own grid's list (setup-demo.js), newest first.
    usePostDemo((identityId, { counting = false } = {}) => posts.filter((post) => {
        if (post.identity !== identityId) return false;
        if (!counting) reads.set(post.id, (reads.get(post.id) || 0) + 1);
        return !cases.has("late") || reads.get(post.id) > 2;
    }).reverse().map((post) => ({
        id: post.id, kind: post.kind, caption: post.caption, audience: post.audience,
        counts: { views: 0, likes: 0, comments: 0, shares: 0, tries: 0, saves: 0 },
        media: pictures.get(post.id).map((url) => ({ url, thumbnail_url: url, content_type: "image/jpeg", width: 1080, height: 1920, variants: [], request_headers: {} })),
    })));
    const ingestStatus = (ingest) => ({
        ingest_id: ingest.ingest_id, purpose: "profile_post", media_kind: "video", view_once: false, state: ingest.state,
        segments: ingest.segment ? [ingest.segment] : [], failure_code: ingest.failure_code ?? null, failure_message: ingest.failure_message ?? null,
        poll_after_ms: 2000, identity_id: ingest.identity_id,
    });
    let creates = 0;
    const selection = mode === "watch"
        ? { identity_id: null, for_you_mode: "watch_only", for_you_mode_reason: "age" }
        : mode === "noprofile" ? { identity_id: null, for_you_mode: "profile" } : { identity_id: MAIN, for_you_mode: "profile" };
    const identities = mode === "noprofile" || mode === "watch" ? [] : [
        { id: MAIN, username: "skatebird", bio: "Skate, snacks, sunsets.", slot: 1, allowed_post_audiences: cases.has("lock") ? ["followers", "only_me"] : ["everyone", "followers", "only_me"],
            default_post_audience: "followers", is_private: cases.has("private"), private_locked: false, comments_from: "everyone", default_post_comments_from: "everyone", has_avatar: true },
        ...(cases.has("many") ? [{ id: SECOND, username: "nightshots", bio: null, slot: 2, allowed_post_audiences: ["everyone", "followers", "only_me"], default_post_audience: "everyone", is_private: false, comments_from: "followers", default_post_comments_from: "followers", has_avatar: false }] : []),
    ];

    async function request(path, { method = "GET", body } = {}) {
        const url = new URL(path, location.origin);
        requests.push({ method, path: url.pathname + url.search, body: body ?? null });
        await delay(Number(params.get("foryoudelay") || 40));
        const p = url.pathname;
        let match;
        if (p.endsWith("/for-you-profile-selection")) return structuredClone(selection);
        if (p.endsWith("/content-audience")) return { audience: "school_contacts", everyone_allowed: true, locked_by_parent: cases.has("lock") };
        if (p.endsWith("/posting-identities") && method === "GET") return structuredClone(identities);
        const listed = cases.has("nosounds") ? [] : SOUNDS.map(({ notes, library, ...sound }) => ({ ...sound, library, reusable: true }));
        if (p.endsWith("/sound-catalog")) return { sounds: listed.filter((sound) => sound.library), next_cursor: null };
        if (p.endsWith("/saved-sounds")) return { sounds: listed.slice(1, 2) };
        if (p.endsWith("/sounds")) {
            if (cases.has("soundsearchfail") && url.searchParams.get("q")) throw error(503);
            const q = (url.searchParams.get("q") || "").toLowerCase().replace(/^[@#]/, "");
            return { sounds: listed.filter((sound) => `${sound.title} ${sound.owner_username || ""} ${sound.tags.join(" ")}`.toLowerCase().includes(q)) };
        }
        if (p.endsWith("/sound-picker/impressions")) return null;
        if ((match = p.match(/\/sounds\/([^/]+)$/))) {
            const sound = SOUNDS.find((item) => item.id === match[1]);
            if (!sound) throw error(404, "Not found");
            if (!tones.has(sound.id)) { const file = toneFile(sound); tones.set(sound.id, { file, url: URL.createObjectURL(file) }); }
            return { ...listed.find((item) => item.id === sound.id), status: "live", audio_url: tones.get(sound.id).url, audio_request_headers: {}, saved: false, is_mine: false };
        }
        if (p.endsWith("/discover")) return { sounds: listed.filter((sound) => !sound.library).slice(1), trending_sounds: listed.slice(0, 1), fresh_sounds: [], challenges: [], trending_tags: [{ tag: "skate", posts_count: 1200, scope: "school" }, { tag: "sunset", posts_count: 87, scope: "everywhere" }, { tag: "fyp", posts_count: 9000, scope: "everywhere" }] };
        if (p.endsWith("/hashtags")) {
            const q = (url.searchParams.get("q") || "").toLowerCase();
            return { tags: ["skatepark", "skateboarding", "skate", "sunset", "snacks", "fyp"].filter((tag) => tag.startsWith(q)).map((tag, index) => ({ tag, posts_count: 1000 - index * 300 })) };
        }
        if (p.endsWith("/for-you-profiles/search")) {
            const q = (url.searchParams.get("q") || "").toLowerCase();
            return { profiles: [{ id: "p1", username: "mia_b", bio: "Film photos", has_avatar: false }, { id: "p2", username: "milo", bio: null, has_avatar: false }].filter((profile) => profile.username.startsWith(q)) };
        }
        if (p.endsWith("/media-ingests") && method === "POST") {
            if (cases.has("ingestoff") || !cases.has("ingest")) throw error(422, [{ msg: "purpose" }]);
            if (body.purpose !== "profile_post") throw error(400, { code: "media_ingest_invalid" });
            if (!identities.some((item) => item.id === body.identity_id)) throw error(404, { code: "identity_unavailable" });
            const caps = { max_size_bytes: 128 * 1024 * 1024, max_duration_ms: 60_000 };
            if (body.size_bytes > caps.max_size_bytes) throw error(400, { code: "media_ingest_too_large", message: "This video is too long or too large." });
            if (body.duration_ms && body.duration_ms > caps.max_duration_ms) throw error(400, { code: "media_ingest_too_long", message: "This video is too long or too large." });
            const existing = [...ingests.values()].find((ingest) => ingest.requestId === body.client_request_id);
            const ingest = existing || { ingest_id: crypto.randomUUID(), requestId: body.client_request_id, state: "upload_pending", contentType: body.content_type, size: body.size_bytes, polls: 0, identity_id: body.identity_id };
            ingests.set(ingest.ingest_id, ingest);
            return { ...ingestStatus(ingest), upload_url: `https://storage.demo.invalid/ingest-${ingest.ingest_id}`, upload_method: "PUT",
                required_headers: { "Content-Type": body.content_type }, expires_at: new Date(Date.now() + 3600_000).toISOString(), already_uploaded: ingest.state !== "upload_pending", ...caps };
        }
        if ((match = p.match(/\/media-ingests\/([^/]+)\/finalize$/))) {
            const ingest = ingests.get(match[1]);
            if (!ingest) throw error(404, { code: "media_ingest_not_found" });
            if (!ingest.uploaded) throw error(409, { code: "media_ingest_upload_missing" });
            if (ingest.state === "upload_pending") ingest.state = "processing";
            return ingestStatus(ingest);
        }
        if ((match = p.match(/\/media-ingests\/([^/]+)$/))) {
            const ingest = ingests.get(match[1]);
            if (!ingest) throw error(404, { code: "media_ingest_not_found" });
            ingest.polls += 1;
            if (ingest.state === "processing" && ingest.polls >= 2) {
                if (cases.has("ingestfail")) Object.assign(ingest, { state: "failed", failure_code: "media_unreadable", failure_message: "That video couldn't be read." });
                else {
                    const id = crypto.randomUUID();
                    sessions.set(id, { id, requestId: `ingest-${ingest.ingest_id}`, state: "ready", contentType: "video/mp4", size: 1, polls: 0 });
                    Object.assign(ingest, { state: "ready", segment: { media_asset_id: id, content_type: "video/mp4", duration_ms: 3000, size_bytes: 1000 } });
                }
            }
            return ingestStatus(ingest);
        }
        if ((match = p.match(/\/posting-identities\/([^/]+)\/delete-impact$/))) return { posts: 3, followers: cases.has("nofollowers") ? 0 : 42, following: 10 };
        if ((match = p.match(/\/posting-identities\/([^/]+)$/)) && method === "PUT") {
            const identity = identities.find((item) => item.id === match[1]);
            if (!identity) throw error(404, { code: "identity_unavailable" });
            Object.assign(identity, body);
            return structuredClone(identity);
        }
        if ((match = p.match(/\/posting-identities\/([^/]+)\/media-uploads$/)) && method === "POST") {
            if (!identities.some((item) => item.id === match[1])) throw error(403, { code: "for_you_profile_required" });
            const existing = [...sessions.values()].find((session) => session.requestId === body.client_request_id);
            if (existing) return existing.state === "pending" ? existing.answer : { id: existing.id, state: existing.state, failure_code: null };
            const id = crypto.randomUUID();
            const answer = {
                id, state: "pending", failure_code: null,
                upload_url: `https://storage.demo.invalid/${id}`, required_headers: { "Content-Type": body.content_type, "Cache-Control": "private, max-age=300" },
                expires_at: new Date(Date.now() + 1800_000).toISOString(),
            };
            if (body.content_type === "video/mp4") {
                if (!body.thumbnail_size_bytes || !body.duration_ms) throw error(422, [{ msg: "thumbnail and duration required" }]);
                if (body.size_bytes > 40 * 1024 * 1024 || body.duration_ms > 60_000) throw error(400, "This video is too long or too large.");
                answer.thumbnail_upload_url = `https://storage.demo.invalid/thumb-${id}`;
                answer.thumbnail_required_headers = { "Content-Type": "image/jpeg", "Cache-Control": "private, max-age=300" };
            }
            sessions.set(id, { id, requestId: body.client_request_id, state: "pending", answer, contentType: body.content_type, size: body.size_bytes, durationMs: body.duration_ms ?? null, thumbSize: body.thumbnail_size_bytes ?? null, polls: 0 });
            return answer;
        }
        if ((match = p.match(/\/media-uploads\/([^/]+)\/finalize$/))) {
            const session = sessions.get(match[1]);
            if (!session) throw error(404, { code: "media_unavailable" });
            if (session.state === "pending") session.state = cases.has("badphoto") ? "failed" : "queued";
            return { id: session.id, state: session.state };
        }
        if ((match = p.match(/\/media-uploads\/([^/]+)$/))) {
            const session = sessions.get(match[1]);
            if (!session) throw error(404, { code: "media_unavailable" });
            session.polls += 1;
            if (session.state === "queued" && session.polls >= 1) session.state = "ready";
            return { id: session.id, state: session.state, failure_code: session.state === "failed" ? "media_invalid" : null };
        }
        if ((match = p.match(/\/posting-identities\/([^/]+)\/posts$/)) && method === "POST") {
            creates += 1;
            if (cases.has("flaky") && creates === 1) throw error(503, "Valid is temporarily unavailable. Please try again in a moment.");
            if (cases.has("limit") && !window.__validForYouPostHealed) {
                const resets = new Date(Date.now() + 3 * 3600_000);
                throw Object.assign(error(429, { code: "posts_rate_limited", message: "You've reached today's post limit.", resets_at: resets.toISOString() }), { retryAfterSeconds: 3 * 3600 });
            }
            if (cases.has("refuse")) throw error(422, { code: "for_you_profile_audience", message: "This profile can't post to that audience." });
            const identity = identities.find((item) => item.id === match[1]);
            if (!identity) throw error(404, { code: "identity_unavailable" });
            for (const id of body.media_asset_ids) if (sessions.get(id)?.state !== "ready") throw error(409, { code: "media_not_ready" });
            if (cases.has("soundgone") && body.sound_id) throw error(409, { code: "sound_unavailable", message: "That sound isn't available." });
            const known = posts.find((post) => post.id === body.post_id);
            const audience = cases.has("narrow") ? "followers" : body.audience;
            if (body.kind === "video" && body.media_asset_ids.some((id) => sessions.get(id)?.contentType !== "video/mp4")) throw error(422, { code: "media_invalid" });
            if (!known) posts.push({ id: body.post_id, identity: identity.id, kind: body.kind, media: body.media_asset_ids.length, caption: body.caption, audience, comments_from: body.comments_from ?? null,
                texts: body.text_overlays?.length || 0, sound_id: body.sound_id ?? null });
            if (!known) pictures.set(body.post_id, body.media_asset_ids.map((id) => sessions.get(id)?.picture || null));
            if (cases.has("lost") && !window.__validForYouPostHealed) throw error(0, null, "Check your connection.");
            return { id: body.post_id, kind: body.kind, caption: body.caption, audience, owner: { user_id: identity.id, identity_kind: "alt", username: identity.username, is_mine: true }, media: [] };
        }
        throw error(404, { message: "Not found" });
    }

    async function put(blob, session, { onProgress, signal } = {}) {
        requests.push({ method: "PUT", path: session.upload_url, body: null });
        await delay(cases.has("slowput") ? 4000 : 30);
        if (signal?.aborted) throw Object.assign(error(0, null, "The media upload was cancelled."), { cancelled: true });
        if (cases.has("putfail") && !window.__validForYouPostHealed) throw error(0, null, "The media could not be uploaded. Check your connection.");
        const head = new Uint8Array(await blob.slice(0, 65536).arrayBuffer());
        // An EXIF block ("Exif\0\0" in an APP1 segment) anywhere in the head.
        const exif = head.some((byte, at) => byte === 0x45 && head[at + 1] === 0x78 && head[at + 2] === 0x69 && head[at + 3] === 0x66 && head[at + 4] === 0 && head[at + 5] === 0);
        const last = session.upload_url.split("/").pop();
        if (last.startsWith("ingest-")) {
            const ingest = ingests.get(last.slice(7));
            uploads.push({ ingest: last.slice(7), type: blob.type, size: blob.size, contentType: session.required_headers?.["Content-Type"] });
            if (ingest) ingest.uploaded = true;
            onProgress?.(1);
            return;
        }
        const thumb = last.startsWith("thumb-");
        const id = thumb ? last.slice(6) : last;
        const kept = sessions.get(id);
        uploads.push({ session: id, thumbnail: thumb, type: blob.type, size: blob.size, jpeg: head[0] === 0xff && head[1] === 0xd8, exif, contentType: session.required_headers?.["Content-Type"] });
        if (kept && blob.size !== (thumb ? kept.thumbSize : kept.size)) throw error(400, { code: "size_mismatch" });
        if (kept && blob.type.startsWith("image/")) kept.picture = URL.createObjectURL(blob);
        onProgress?.(1);
    }

    /** A sound's bytes (post-api.js soundFile); `soundfail`: refused, as a host without CORS does. */
    async function soundFile(url) {
        await delay(30);
        if (cases.has("soundfail")) throw new TypeError("Failed to fetch");
        return [...tones.values()].find((tone) => tone.url === url).file;
    }

    async function avatar(id) {
        return id === MAIN ? `${FIXTURES}/photo1.jpg` : null;
    }

    shared = { requests, uploads, posts, selection, ingests, api: { request, put, avatar, soundFile }, owner: getUserId() };
    return shared.api;
}
