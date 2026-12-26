// The localhost demo's For You server (`?demo=1&foryou=1`), answering the
// routes in for-you-web-contract.md with fixtures from tests/fixtures/for-you.
// Never part of production: index.js imports it only for the DemoAPI.
//
// `?foryou=` picks a state: 1 (posts), empty, off (the page says
// for_you_off), webOff (404 for_you_web_off), fail (the first page fails),
// watch (an under-13 watch-only account), noprofile (no For You profile:
// Follow opens setup first), short (one page only). Setup, the follow lists
// and Edit profile answer from setup-demo.js (`?fysetup=`).

import { NOT_MINE, createSetupDemo } from "./setup-demo.js";

import { createChatDemo } from "../for-you-chat/demo.js";
import { createOwnerDemo } from "./owner-actions-demo.js";
import { createBoostsDemo } from "./boosts-demo.js";
import { createCommentsDemo } from "./comments-demo.js";

const FIXTURES = "/tests/fixtures/for-you";
const PAGE_SIZE = 6;

const CREATORS = [
    { id: "a1000000-0000-4000-8000-000000000001", username: "maya.makes", bio: "Sketchbook, skate and too much matcha.", followers: 1204, following: 88, likes: 15300, posts: 7, creator_badge: true },
    { id: "a1000000-0000-4000-8000-000000000002", username: "leo_on_keys", bio: "Piano covers with @maya.makes. Requests welcome.", followers: 312, following: 140, likes: 2210, posts: 5,
        bio_mentions: [{ username: "maya.makes", identity_id: "a1000000-0000-4000-8000-000000000001" }],
        favorite_song: { status: "ok", provider: "spotify", track_id: "4uLU6hMCjMI75M1A2tKUQC", title: "Clair de Lune", artist: "Claude Debussy", artwork_url: "/tests/fixtures/for-you/photo3.jpg" } },
    { id: "a1000000-0000-4000-8000-000000000003", username: "sunny.days", bio: "", followers: null, following: null, likes: null, posts: null },
    { id: "a1000000-0000-4000-8000-000000000004", username: "private.priya", bio: "Close friends only.", followers: 64, following: 70, likes: 410, posts: 4, is_private: true },
];
const MAIN_OWNER = { user_id: "b2000000-0000-4000-8000-000000000001", identity_kind: "main", username: "jordan", first_name: "Jordan", last_name: "Lee" };

const CAPTIONS = [
    "first try at the kickflip 🛹 #skate",
    "late night practice, don't judge",
    "this sunset though with @maya.makes",
    "POV: the bus is late again and you have a test first period. Honestly the whole week has been like this and I am running on two hours of sleep and a granola bar.",
    "",
    "new song cover dropping soon",
];

function uuid(n) {
    return `c3000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
}

function videoMedia(clip) {
    return [{
        url: `${FIXTURES}/clip${clip}-720.mp4`, thumbnail_url: `${FIXTURES}/clip${clip}-poster.jpg`, content_type: "video/mp4",
        duration_ms: 6000, width: 720, height: 1280, request_headers: {},
        variants: [
            { quality: "720p", url: `${FIXTURES}/clip${clip}-720.mp4`, width: 720, height: 1280, size_bytes: 150_000 },
            { quality: "480p", url: `${FIXTURES}/clip${clip}-480.mp4`, width: 480, height: 854, size_bytes: 80_000 },
        ],
    }];
}

function photoMedia(start, count) {
    return Array.from({ length: count }, (_, index) => {
        const photo = ((start + index) % 6) + 1;
        return { url: `${FIXTURES}/photo${photo}.jpg`, thumbnail_url: `${FIXTURES}/photo${photo}.jpg`, content_type: "image/jpeg", width: 720, height: 960, variants: [], request_headers: {} };
    });
}

// ?fyschool=1: the second creator holds the school email badge.
const schoolMark = (id) => id === CREATORS[1].id && /[?&]fyschool=1/.test(location.search);

// ?fyphotos=8: every carousel has eight photos, each with its own address.
const LONG_CAROUSEL = Number(new URLSearchParams(globalThis.location?.search).get("fyphotos")) || 0;

// ?fycaption=none: nobody wrote a caption, so a post's music or likes stand in.
const NO_CAPTIONS = /[?&]fycaption=none/.test(globalThis.location?.search || "");

// ?fymadewith=Golden Hour: posts 5 (friends liked it) and 6 (music) were made with that filter
// (Golden hour of filters/demo.js, so with ?filters=1 the camera puts it on).
const MADE_WITH = new URLSearchParams(globalThis.location?.search).get("fymadewith");
// ?fychallenge=hand-ninja: post 6 was made in that challenge.
const CHALLENGE = new URLSearchParams(globalThis.location?.search).get("fychallenge");
// This week's hashtag challenges. ?fytaggame=<game_id>: #skate's is that live game.
const CHALLENGES = {
    skate: { id: "f1000000-0000-4000-8000-000000000001", slug: "kickflip", title: "Kickflip week", emoji: "🛹", tag: "skate", color: "#ffb15e", posts_count: 128, school_posts_count: 9,
        description: "Land it, miss it, post it anyway.", game_id: new URLSearchParams(globalThis.location?.search).get("fytaggame") },
    piano: { id: "f1000000-0000-4000-8000-000000000002", slug: "one-song", title: "One song", emoji: "🎹", tag: "piano", color: "#3d2f8f", description: "", posts_count: 340 },
};

function makePosts() {
    const posts = [];
    for (let n = 1; n <= 22; n += 1) {
        const creator = CREATORS[n % CREATORS.length];
        const main = n === 5 || n === 14;
        const carousel = n % 4 === 3;
        const owner = main ? { ...MAIN_OWNER, follow: null, has_avatar: false, is_mine: false } : {
            user_id: creator.id, identity_kind: "alt", username: creator.username, has_avatar: true,
            avatar_url: `${FIXTURES}/photo${(n % 6) + 1}.jpg`, avatar_request_headers: {}, is_mine: false,
            creator_badge: Boolean(creator.creator_badge), school_email_verified: schoolMark(creator.id),
            follow: { follower_identity_id: null, following: n % 5 === 0, requested: false, is_private: Boolean(creator.is_private), can_follow: true, follows_you: n % 7 === 0 },
        };
        posts.push({
            id: uuid(n),
            kind: carousel ? "carousel" : "video",
            audience: "everyone",
            caption: NO_CAPTIONS ? "" : CAPTIONS[n % CAPTIONS.length],
            hashtags: (CAPTIONS[n % CAPTIONS.length].match(/#\w+/g) || []).map((tag) => tag.slice(1)),
            caption_mentions: CAPTIONS[n % CAPTIONS.length].includes("@maya.makes") ? [{ username: "maya.makes", identity_id: "a1000000-0000-4000-8000-000000000001" }] : [],
            created_at: new Date(Date.now() - n * 3_600_000).toISOString(),
            owner,
            media: carousel && LONG_CAROUSEL ? photoMedia(n, LONG_CAROUSEL).map((photo, at) => ({ ...photo, url: `${photo.url}?photo=${n}-${at}` }))
                : carousel ? photoMedia(n, n % 3 === 0 ? 1 : 3) : videoMedia((n % 5) + 1),
            counts: { views: 1200 * n + 37, likes: n * 41 + (n === 2 ? 1180 : 0), comments: n % 3 === 0 ? 0 : n * 2, shares: n, tries: 0, saves: 0 },
            liked_by_me: n === 4,
            saved_by_me: false,
            feed_source: n % 6 === 1 ? "friends" : n % 6 === 2 ? "following" : "global",
            liked_by_friends: n === 5 ? [
                { user_id: "classmate-1", first_name: "Maya", username: "maya_c", profile_picture_url: `${FIXTURES}/photo1.jpg` },
                { user_id: "classmate-2", first_name: "Noah", username: "noahw", profile_picture_url: `${FIXTURES}/photo2.jpg` },
                { user_id: "classmate-3", first_name: "Ava", username: "avap", profile_picture_url: `${FIXTURES}/photo3.jpg` },
            ] : [],
            liked_by_friends_count: n === 5 ? 4 : 0,
            recommendation: { impression_id: `imp-${n}`, token: `demo-token-${n}`, source: "global", stage: "proven" },
            music_credit: n === 6 ? { title: "Golden Hour", artist: "JVKE" } : null,
            ...(MADE_WITH && (n === 5 || n === 6) ? { made_with: { filter_id: "f1000000-0000-4000-8000-000000000004", name: MADE_WITH } } : {}),
            ...(CHALLENGE && n === 6 ? { camera_challenge: { game: CHALLENGE } } : {}),
            sound: n % 3 === 1 ? { id: "e1000000-0000-4000-8000-000000000003", title: "Valid theme", source: "user", owner_username: null, start_ms: carousel ? 1000 : 0 } : null,
        });
    }
    return posts;
}

const error = (status, detail, message = "Not found") => Object.assign(new Error(message), { status, detail });

export function createDemoBackend({ getUserId }) {
    const params = new URLSearchParams(location.search);
    const state = params.get("foryou") || "1";
    const posts = makePosts();
    const sent = [];
    const shares = [];
    const requests = [];
    let tiktok = null;
    let selection = state === "watch"
        ? { identity_id: null, for_you_mode: "watch_only", for_you_mode_reason: "age" }
        : state === "noprofile" ? { identity_id: null, for_you_mode: "profile" }
            : { identity_id: "d4000000-0000-4000-8000-000000000001", for_you_mode: "profile" };
    const initialActor = selection.identity_id;
    let failRefresh = params.get("fyrefresh") === "failonce";
    const hearts = new Map([[selection.identity_id, new Set(posts.filter(p => p.liked_by_me).map(p => p.id))]]);
    const setupDemo = createSetupDemo({
        params, getSelection: () => selection, setSelection: (next) => {
            selection = next;
            if (!hearts.has(next.identity_id)) hearts.set(next.identity_id, new Set());
            for (const post of posts) post.liked_by_me = hearts.get(next.identity_id).has(post.id);
        },
        owns: (id, identities) => identities.some((item) => item.id === id),
    });
    if (["mine", "private"].includes(params.get("fysetup")) && selection.identity_id) {
        posts[0].owner = { user_id: selection.identity_id, identity_kind: "alt", username: "jules.fy", has_avatar: true, avatar_url: `${FIXTURES}/photo2.jpg`, avatar_request_headers: {}, is_mine: true, creator_badge: false, follow: null };
    }
    if (params.get("fysetup") === "mainowner") {
        posts[0].owner = { ...MAIN_OWNER, user_id: getUserId(), is_mine: false, follow: null };
    }
    let failedOnce = false;
    // The switch turned off on the server while this tab is open: the reads
    // that check it (docs/for-you-web.md §5) answer 404 for_you_web_off.
    let switchedOff = false;
    const blocked = new Set();
    const bells = new Map();
    const savedSounds = new Set();
    // The signed-in person's own sound, not named yet.
    const mySound = { id: "e1000000-0000-4000-8000-000000000004", title: "original sound", owner_username: "demo.creates", posts_count: 3, duration_ms: 11000, is_mine: true };
    const removedSaves = new Set();
    let failSave = params.get("fysave") === "fail";
    // ?fysuggest=1 | empty | none: People to follow (the server names people once a session); ?fysuggestfollow=fail | gone.
    const suggested = [
        { username: CREATORS[1].username, private_profile: false, ticket: "demo-ticket-1", profile_id: CREATORS[1].id },
        { username: "a.much.longer.handle.for.wraps", private_profile: true, ticket: "demo-ticket-2", profile_id: CREATORS[3].id },
    ];
    let failFollow = params.get("fysuggestfollow") === "fail";
    // ?fysavevideo=1 | slow | failed | gone | private: the badged copy, made on the first ask.
    const savedCopies = new Map();
    let searchFailed = false;
    let watchCleared = false;
    const feedSettings = { enabled: true, available: true, locked_by_parent: state === "parentlocked" };
    const visible = () => posts.filter((post) => !post.deleted && !blocked.has(post.owner.user_id));
    const delay = (ms = 60) => new Promise((resolve) => setTimeout(resolve, ms));
    const chatDemo = createChatDemo(CREATORS, params, error);
    const commentsDemo = createCommentsDemo({ posts, selection: () => selection, error });
    // ?fyreply=chip | card | comment | fixed: the first post is a video reply (reply-source.js).
    const answers = params.get("fyreply");
    if (["chip", "card"].includes(answers)) {
        const original = posts[answers === "chip" ? 2 : 3];
        posts[0].reply_to = { post_id: original.id, username: original.owner.username, identity_id: original.owner.user_id, kind: original.kind,
            ...(answers === "card" && { native_sticker: true, sticker_placement: { x: .2, y: .3, scale: 1.1 } }) };
    } else if (["comment", "fixed"].includes(answers)) {
        commentsDemo.controls.scenario(posts[1].id, { count: 8 });
        const { id, post_id, body, author } = commentsDemo.controls.thread(posts[1].id)[6];
        posts[0].reply_to_comment = {
            comment_id: id, post_id, root_comment_id: null, body, author: { user_id: author.user_id, username: author.username },
            native_sticker: answers === "comment", sticker_placement: answers === "comment" ? { x: 12 / 402, y: 160 / 874, scale: 1 } : null,
        };
    }
    // The minute the server gives a video reply (alt_presenter.py), from each read.
    // ?fyreplyttl=3: that many seconds. ?fyreplysave=0: what it answers says no to a saved copy.
    const replySeconds = Number(params.get("fyreplyttl")) || 60;
    if (answers) Object.defineProperties(posts[0], {
        requires_online_access: { value: true, enumerable: true },
        reply_source_allows_export: { value: params.get("fyreplysave") !== "0", enumerable: true },
        reply_access_expires_at: { get: () => Date.now() / 1000 + replySeconds, enumerable: true },
    });
    const ownerDemo = createOwnerDemo({ posts, params, commentsDemo, error });
    const boostsDemo = createBoostsDemo({ params, error });

    async function request(path, { method = "GET", body, headers = {} } = {}) {
        const url = new URL(path, location.origin);
        // The profile a like or public repost names is logged beside its path.
        const acting = url.searchParams.get("acting_identity_id");
        requests.push({ method, path: acting ? path.replace(/[?&]acting_identity_id=[^&]*/, "") : path, body: body ?? null, version: headers["X-Client-Version"] || null, ...(acting ? { acting } : {}) });
        await delay(Number(params.get("foryoudelay") || 60));
        const p = url.pathname;
        // ?fyacting=1: the server that checks it, once it is live.
        if (acting && params.has("fyacting") && acting !== selection.identity_id) throw error(409, { code: "for_you_profile_changed", message: "This profile isn't available." });
        if (p.endsWith("/activity/for-you")) return { enabled: true, profiles: [], groups: [] };
        if (p.endsWith("/for-you-profiles/search") || p.includes("/for-you-chats") || p.includes("/for-you-messaging-pause")) {
            // As the server: any of this account's own profiles may act, not only the selected one.
            const asked = body?.identity_id ?? url.searchParams.get("identity_id");
            const other = Boolean(selection.identity_id) && asked?.startsWith("d4000000-") && asked !== selection.identity_id;
            const answer = chatDemo(url, method, body, other ? asked : selection.identity_id);
            // Nothing new waits for the profiles not on screen, or each would light the account dot.
            if (other && answer?.requests) answer.requests.unread = 0;
            return answer;
        }
        if (p === "/for-you/chats/opener-rules") return null;
        let match;
        if ((match = p.match(/\/posts\/([^/]+)\/insight$/))) {
            const mine = posts.some((post) => post.id === match[1] && post.owner.is_mine);
            return { insight: mine ? { kind: "stayed_to_end", headline: "40% more people stayed to the end than on similar posts", detail: "A strong opening helped", highlights: ["Shared 12 times"] } : null };
        }
        if (switchedOff && (p.endsWith("/for-you") || p.endsWith("/for-you-profile-posts/refresh") || (method === "GET" && /\/posting-identities\/|\/posts\/[^/]+$|\/hashtags\/|\/sounds\/|\/discover/.test(p)))) {
            throw error(404, { code: "for_you_web_off", message: "Not found" });
        }
        if (p.includes("/tiktok-imports")) {
            if (p.endsWith("/tiktok-imports") && method === "POST") {
                tiktok = { import_id: "demo", handle: "test.demo", state: "resolving", profile: { handle: "test.demo", use_profile: true },
                    preselected_ids: ["1", "2"], can_import: true, counts: {},
                    items: ["First clip", "Second clip"].map((caption, index) => ({ caption, state: "listed", source_video_id: String(index + 1) })) };
            } else if (p.endsWith("/start")) Object.assign(tiktok, { state: "done", can_undo: true, counts: { posted: body.source_video_ids.length } });
            else if (p.endsWith("/undo")) Object.assign(tiktok, { state: "done", can_undo: false, removed: tiktok.counts.posted, counts: { posted: 0 } });
            else if (method === "DELETE") tiktok = null;
            else if (tiktok) tiktok.state = tiktok.state === "resolving" ? "ready" : tiktok.state;
            return structuredClone(tiktok);
        }
        if (p.endsWith("/for-you-friend-suggestions")) {
            const suggestions = [CREATORS[0], CREATORS[3]].map(({id, username, is_private, creator_badge}, i) =>
                ({id, username, is_private, creator_badge, friend_first_name: i ? "Priya" : "Maya"}));
            return { suggestions, next_cursor: null };
        }
        const boost = boostsDemo(p, method, body);
        if (boost !== undefined) return boost;
        const alerts = ownerDemo.alerts(p, method, body);
        if (alerts) return alerts;
        if (ownerDemo.write(p, method, body)) return null;
        const answered = await setupDemo.request(p, url, { method, body });
        if (answered !== NOT_MINE) {
            if (answered?.posts && p.endsWith("/posts") && !url.searchParams.get("tab")) ownerDemo.grid(answered);
            if (url.searchParams.get("tab") === "reposts" || p.endsWith("/saved-posts")) {
                const saved = posts.filter((post) => post.saved_by_me).map((post) => structuredClone(post));
                answered.posts = [...saved, ...answered.posts.filter((post) => !removedSaves.has(post.id))];
            }
            return answered;
        }
        if ((match = p.match(/\/posts\/([^/]+)\/save$/))) {
            if (method === "PUT" && params.get("fysave") === "removed") throw error(404, { code: "post_unavailable", message: "That post isn't available." });
            if (method === "PUT" && params.get("fysave") === "limited") throw error(429, { code: "posts_rate_limited" });
            if (failSave) { failSave = false; throw error(503, "Unavailable"); }
            const post = posts.find((item) => item.id === match[1]);
            const saved = method === "PUT";
            if (saved) removedSaves.delete(match[1]); else removedSaves.add(match[1]);
            if (post && post.saved_by_me !== saved) {
                post.saved_by_me = saved;
                post.counts.saves += saved ? 1 : -1;
            }
            return null;
        }
        if (p.endsWith("/for-you")) {
            if (state === "webOff") throw error(404, { code: "for_you_web_off", message: "Not found" });
            if (state === "off" || !feedSettings.enabled || feedSettings.locked_by_parent) return { posts: [], next_cursor: null, for_you_off: true };
            if (state === "empty") return { posts: [], next_cursor: null };
            if (state === "fail" && !failedOnce) { failedOnce = true; throw error(503, "Recommendations are temporarily unavailable. Please retry.", "Recommendations are temporarily unavailable. Please retry."); }
            // The next pages fail (a 503 asking for 30 s), the first one works.
            if (state === "failmore" && url.searchParams.get("cursor")) throw Object.assign(error(503, "Recommendations are temporarily unavailable. Please retry.", "Recommendations are temporarily unavailable. Please retry."), { retryAfterSeconds: 30 });
            const start = Number(url.searchParams.get("cursor") || 0);
            // As the server: a client that doesn't promise to keep their minute gets no video replies.
            const all = visible().filter((post) => !post.requires_online_access || headers["X-Valid-Online-Replies"] === "1");
            const size = state === "short" ? all.length : PAGE_SIZE;
            const page = all.slice(start, start + size).map((post) => structuredClone(post));
            if (params.get("fycards") === "popular") for (const post of page) post.feed_source = "global";
            if (params.get("fycards") === "mixed" && start === 0 && page[3]) page[3].feed_source = "replay";
            if (params.get("fycards") === "replay" && start === 0 && page[0]) page[0].feed_source = "replay";
            // The live owner.follow describes the viewer at page-read time.
            for (const post of page) if (post.owner.follow) post.owner.follow.follower_identity_id = selection.identity_id;
            const next = start + size < all.length && state !== "short" ? String(start + size) : null;
            return { posts: page, next_cursor: next };
        }
        if (p.endsWith("/for-you-profile-posts/refresh")) {
            if (failRefresh) { failRefresh = false; throw error(503, "Unavailable"); }
            if (navigator.onLine === false) throw error(0, null, "Offline");
            return { posts: visible().filter((post) => post.owner.identity_kind === "alt" && body?.post_ids?.includes(post.id)).map((post) => structuredClone(post)) };
        }
        if (p.endsWith("/post-shares")) {
            shares.push(...(body?.shares || []));
            return { accepted: body?.shares?.length || 0, results: [] };
        }
        if ((match = p.match(/\/posts\/([^/]+)\/saved-video$/)) && params.has("fysavevideo")) {
            const mode = params.get("fysavevideo");
            const post = posts.find((item) => item.id === match[1]);
            if (mode === "gone" || !post) throw error(404, { code: "video_unavailable", message: "This video is no longer available." });
            if (mode === "private") throw error(403, { code: "video_private", message: "Only public videos can be downloaded by others." });
            const asks = (savedCopies.get(post.id) || 0) + 1;
            savedCopies.set(post.id, asks);
            if (mode === "slow" || asks === 1) return { state: "processing", retry_after_ms: 500 };
            if (mode === "failed") return { state: "failed" };
            return { state: "ready", url: post.media[0].variants[0].url, request_headers: { "x-valid-media-key": "demo" }, filename: `valid-${post.owner.username}.mp4` };
        }
        if ((match = p.match(/\/for-you-follow-suggest\/(card|follow|dismiss)$/)) && params.has("fysuggest")) {
            const mode = params.get("fysuggest");
            if (match[1] === "dismiss") return null;
            if (match[1] === "card") return { ready: mode !== "none", profiles: body.show && mode === "1" ? structuredClone(suggested) : [] };
            if (failFollow) { failFollow = false; throw error(503, "Unavailable"); }
            const person = suggested.find((item) => item.ticket === body.ticket);
            if (params.get("fysuggestfollow") === "gone" || !person) throw error(404, "Unavailable");
            return { following: !person.private_profile, requested: person.private_profile };
        }
        if (p.endsWith("/post-events")) {
            sent.push(...(body?.events || []));
            return { accepted: body?.events?.length || 0, rejected: 0, ignored: 0, results: [] };
        }
        if ((match = p.match(/\/posts\/([^/]+)\/like$/))) {
            const post = posts.find((item) => item.id === match[1]);
            if (post) {
                const author = post.owner.identity_kind === "alt" ? post.owner.user_id : null;
                if ((p.match(/\/posting-identities\/([^/]+)\//)?.[1] ?? null) !== author) throw error(404, "Post not found");
                const refusal = params.get("fylike");
                if (method === "PUT" && (refusal === "followers" || (refusal === "selected" && selection.identity_id === initialActor && !post.owner.follow?.following))) {
                    throw error(403, { code: "for_you_profile_not_follower", message: "Switch to a profile that follows @demo_sentinel to do this." });
                }
                if (method === "PUT" && refusal === "removed") throw error(404, "This post isn't available.");
                if (method === "PUT" && refusal === "parent") throw error(403, { code: "for_you_profile_parent_off" });
                if (method === "PUT" && refusal === "fail") throw error(503, "Try again");
                const liked = method === "PUT";
                post.counts.likes += Number(liked) - Number(post.liked_by_me);
                post.liked_by_me = liked;
                hearts.get(selection.identity_id)?.[liked ? "add" : "delete"](post.id);
            }
            return null;
        }
        if (/\/posts\/[^/]+\/reports$/.test(p)) return { post_id: p.split("/").at(-2), reported: true };
        // One post read on its own (post-route.js): a private and a failing read; comments-demo.js answers the rest.
        if (method === "GET" && (match = p.match(/\/users\/[^/]+\/posts\/(post-private|post-fails)$/))) {
            if (match[1] === "post-private") throw error(404, { code: "post_private" });
            throw error(503, "Try again");
        }
        // Comments: comments-demo.js answers them as the server does.
        const commentAnswer = await commentsDemo.handle(method, p, url, body);
        if (commentAnswer !== undefined) return commentAnswer;
        // Discover, tags and sounds, in the feed's web shape (playable media only).
        const sounds = [
            { id: "e1000000-0000-4000-8000-000000000001", title: "late night keys", owner_username: "leo_on_keys", owner_identity_id: CREATORS[1].id, posts_count: 42, week_uses: 12, trend: "up", duration_ms: 14000 },
            { id: "e1000000-0000-4000-8000-000000000002", title: "", owner_username: "maya.makes", owner_identity_id: CREATORS[0].id, posts_count: 7, week_uses: 1, trend: "new", duration_ms: 9000 },
            { id: "e1000000-0000-4000-8000-000000000003", title: "Valid theme", owner_username: null, posts_count: 1204 },
        ];
        if (p.endsWith("/discover")) {
            if (params.get("foryoudiscover") === "fail") throw error(503, "Try again");
            if (params.get("foryoudiscover") === "empty") return { challenges: [], trending_tags: [], sounds: [], trending_sounds: [], fresh_sounds: [] };
            return {
                challenges: [CHALLENGES.skate, CHALLENGES.piano],
                trending_tags: [{ tag: "skate", posts_count: 12, trend: "up", scope: "school" }, { tag: "sunset", posts_count: 1, trend: "new", scope: "school" }, { tag: "piano", posts_count: 340, trend: null, scope: "everywhere" }],
                sounds: sounds.slice(1), trending_sounds: sounds.slice(0, 1), fresh_sounds: [],
            };
        }
        if (p.endsWith("/discover/search/tap")) return null;
        if (p.endsWith("/discover/search")) {
            const q = (url.searchParams.get("q") || "").toLowerCase();
            if (q.includes("hurt myself")) return { search_id: "s-1", query: q, mode: "serve", top: { accounts: [], tags: [], sounds: [] }, videos: [], support: { kind: "self_harm" } };
            const accounts = CREATORS.filter((creator) => creator.username.includes(q)).map((creator, index) => ({ id: creator.id, username: creator.username, bio: creator.bio, has_avatar: true, avatar_url: `${FIXTURES}/photo${index + 1}.jpg`, avatar_request_headers: {}, school_email_verified: schoolMark(creator.id) }));
            const tags = ["skate", "sunset", "piano"].filter((tag) => tag.includes(q)).map((tag) => ({ tag, posts_count: 3 }));
            const found = sounds.filter((item) => `${item.title} ${item.owner_username}`.toLowerCase().includes(q));
            const videos = visible().filter((post) => String(post.caption).toLowerCase().includes(q)).map((post) => structuredClone(post));
            const scenario = params.get("fysearch");
            if (scenario && q === "late") {
                const cursor = url.searchParams.get("cursor");
                const top = { accounts, tags, sounds: found };
                if (!cursor) return { search_id: "s-1", query: q, top, videos: videos.slice(0, 3),
                    videos_next_cursor: scenario === "expired" && searchFailed ? "new" : "next" };
                if (!searchFailed && (scenario === "retry" || scenario === "expired")) {
                    searchFailed = true;
                    if (scenario === "expired") throw error(400, { code: "invalid_cursor" });
                    throw error(503, "Try again");
                }
                if (scenario === "slow") await delay(750);
                if (scenario === "support" || scenario === "slow") return { support: { kind: "self_harm" } };
                return { search_id: "s-2", query: q, top, videos: [videos[2], ...videos.slice(3, 6), videos[4], { ...videos[6], media: [] }],
                    videos_next_cursor: cursor };
            }
            return { search_id: "s-1", query: q, mode: "serve", top: { accounts, tags, sounds: found }, videos, videos_next_cursor: null };
        }
        if ((match = p.match(/\/hashtags\/([^/]+)\/posts$/))) {
            const tag = decodeURIComponent(match[1]);
            const tagged = visible().filter((post) => (post.hashtags || []).includes(tag) || tag === "piano");
            const ordered = url.searchParams.get("sort") === "recent" ? tagged.slice().reverse() : tagged;
            return { posts: url.searchParams.get("scope") === "school" ? [] : ordered.map((post) => structuredClone(post)), next_cursor: null };
        }
        if ((match = p.match(/\/hashtags\/([^/]+)$/))) {
            const tag = decodeURIComponent(match[1]);
            return { tag, posts_count: 3, school_posts_count: 0, challenge: CHALLENGES[tag] || null };
        }
        if ((match = p.match(/\/sounds\/([^/]+)\/posts$/))) return { posts: visible().slice(0, 4).map((post) => structuredClone(post)), next_cursor: null };
        if ((match = p.match(/\/sounds\/([^/]+)$/))) {
            const found = [...sounds, mySound].find((item) => item.id === match[1]);
            if (!found) throw error(404, { code: "sound_unavailable" });
            if (method === "PATCH") {
                if (!found.is_mine) throw error(404, "Not found");
                const refuse = (code, message) => { throw error(422, { code, message }, message); };
                const title = String(body?.title || "").trim();
                if (!title) refuse("sound_title_empty", "Give your sound a name.");
                if (/refused/i.test(title)) refuse("sound_title_not_allowed", "Try a different name.");
                found.title = title;
                return { id: found.id, title };
            }
            return { is_mine: false, ...found, status: "live", audio_url: null, audio_request_headers: {}, saved: savedSounds.has(found.id) };
        }
        if ((match = p.match(/\/saved-sounds\/([^/]+)$/))) {
            if (method === "PUT") savedSounds.add(match[1]); else savedSounds.delete(match[1]);
            return null;
        }
        if (p.endsWith("/watched-posts")) {
            if (method === "DELETE") { watchCleared = true; return null; }
            const watched = watchCleared ? [] : visible().slice(0, 5);
            const day = 86_400_000;
            const offsets = [0, 60_000, day, day + 60_000, 9 * day];
            return { posts: watched.map((post) => structuredClone(post)), next_cursor: null, retention_days: 180,
                watched_at: Object.fromEntries(watched.map((post, index) => [post.id, new Date(Date.now() - offsets[index]).toISOString()])) };
        }
        if (p.endsWith("/for-you-feed")) {
            // A stale tab: a parent locked it since the page loaded (posts_feed.py FOR_YOU_FEED_LOCKED).
            if (method === "PUT" && params.get("foryoufeed") === "lockonsave") throw error(403, { code: "for_you_feed_locked_by_parent", message: "Turned off by your parent." });
            if (method === "PUT" && params.get("foryoufeed") === "failmarkup") throw error(500, { code: "server_error" }, "<img src=x data-injected>");
            if (method === "PUT") feedSettings.enabled = body?.enabled !== false;
            return structuredClone(url.searchParams.has("play_end_card") ? { ...feedSettings, play_end_card: params.get("foryoufeed") !== "noendcard" } : feedSettings);
        }
        if (p.endsWith("/for-you-refresh")) {
            if (params.get("foryourefresh") === "limited") throw error(429, { code: "for_you_refresh_limited", message: "You've refreshed For You a few times today. Try again tomorrow." });
            return { request_id: body?.request_id, scope: "everything", replayed: false, keys_cleared: 3, watch_history_cleared: true };
        }
        if (p.endsWith("/for-you-profile-selection")) return structuredClone(selection);
        if ((match = p.match(/\/posting-identities\/([^/]+)\/post-notifications$/))) {
            bells.set(match[1], body?.on === true);
            return { on: body?.on === true };
        }
        if ((match = p.match(/\/posting-identities\/([^/]+)\/(?:from-post\/[^/]+|from-comment\/[^/]+|public)(\/posts)?$/))) {
            const creator = CREATORS.find((item) => item.id === match[1]);
            if (!creator || blocked.has(creator.id)) throw error(404, { code: "identity_unavailable", message: "This profile isn't available." });
            const following = posts.find((post) => post.owner.user_id === creator.id)?.owner.follow?.following || false;
            if (match[2]) {
                if (creator.is_private && !following) throw error(403, { code: "for_you_profile_private" });
                if (url.searchParams.get("tab") === "reposts") {
                    const reposts = visible().filter((post) => post.owner.user_id !== creator.id).slice(0, 4).map((post) => structuredClone(post));
                    return { posts: reposts, next_cursor: null };
                }
                // Grid posts carry their own showing's token (contract §5).
                const own = visible().filter((post) => post.owner.user_id === creator.id).map((post, index) => ({
                    ...structuredClone(post), pinned: index === 0,
                    recommendation: { ...post.recommendation, token: `${post.recommendation.token}-grid` },
                }));
                return { posts: own, next_cursor: null };
            }
            return {
                id: creator.id, username: creator.username, bio: creator.bio, followers: creator.followers, following: creator.following,
                likes: creator.likes, posts: creator.posts, is_following: following, is_mutual_follow: false, follows_you: false, can_follow: true, messages_everyone: true,
                is_private: Boolean(creator.is_private), can_view_posts: !creator.is_private || following, requested: false,
                post_notifications: following ? (bells.get(creator.id) ?? false) : null,
                bio_mentions: creator.bio_mentions || [], favorite_song: creator.favorite_song || null,
                has_avatar: true, avatar_url: `${FIXTURES}/photo${(CREATORS.indexOf(creator) % 6) + 1}.jpg`, avatar_request_headers: {}, creator_badge: Boolean(creator.creator_badge),
                school_email_verified: schoolMark(creator.id),
            };
        }
        if ((match = p.match(/\/posting-identities\/([^/]+)\/(?:public\/)?follow$/))) {
            if (!selection.identity_id) throw error(403, { code: "for_you_profile_required" });
            const creator = CREATORS.find((item) => item.id === match[1]);
            const requested = Boolean(creator?.is_private);
            for (const post of posts) if (post.owner.user_id === match[1] && post.owner.follow) Object.assign(post.owner.follow, { following: !requested, requested });
            return { following: !requested, requested };
        }
        if ((match = p.match(/\/posting-identities\/([^/]+)\/unfollow$/))) {
            for (const post of posts) if (post.owner.user_id === match[1] && post.owner.follow) Object.assign(post.owner.follow, { following: false, requested: false });
            return { following: false, requested: false };
        }
        if ((match = p.match(/\/posting-identities\/([^/]+)\/(?:public\/)?block$/))) {
            blocked.add(match[1]);
            return { id: `block-${match[1]}`, shown_username: "", created_at: new Date().toISOString() };
        }
        if ((match = p.match(/\/blocks\/([^/]+)$/))) {
            blocked.add(decodeURIComponent(match[1]));
            return {};
        }
        throw error(404, "Not found");
    }

    // Specs open a push's comments with the demo's own calls (index.js openCommentsFor).
    commentsDemo.controls.request = request;
    return {
        request,
        sentEvents: () => sent.slice(),
        shares: () => shares.slice(),
        requests: () => requests.slice(),
        switchOff: () => { switchedOff = true; },
        setup: setupDemo,
        userId: getUserId,
    };
}
