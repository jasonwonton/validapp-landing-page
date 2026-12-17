// The localhost demo's For You server (`?demo=1&foryou=1`), answering the
// routes in for-you-web-contract.md with fixtures from tests/fixtures/for-you.
// Never part of production: index.js imports it only for the DemoAPI.
//
// `?foryou=` picks a state: 1 (posts), empty, off (the page says
// for_you_off), webOff (404 for_you_web_off), fail (the first page fails),
// watch (an under-13 watch-only account), noprofile (no For You profile:
// Follow is hidden), short (one page only).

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
    "this sunset though with @leo_on_keys",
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

function makePosts() {
    const posts = [];
    for (let n = 1; n <= 22; n += 1) {
        const creator = CREATORS[n % CREATORS.length];
        const main = n === 5 || n === 14;
        const carousel = n % 4 === 3;
        const owner = main ? { ...MAIN_OWNER, follow: null, has_avatar: false, is_mine: false } : {
            user_id: creator.id, identity_kind: "alt", username: creator.username, has_avatar: true,
            avatar_url: `${FIXTURES}/photo${(n % 6) + 1}.jpg`, avatar_request_headers: {}, is_mine: false,
            creator_badge: Boolean(creator.creator_badge), school_email_verified: false,
            follow: { follower_identity_id: null, following: n % 5 === 0, requested: false, is_private: Boolean(creator.is_private), can_follow: true, follows_you: n % 7 === 0 },
        };
        posts.push({
            id: uuid(n),
            kind: carousel ? "carousel" : "video",
            caption: CAPTIONS[n % CAPTIONS.length],
            hashtags: (CAPTIONS[n % CAPTIONS.length].match(/#\w+/g) || []).map((tag) => tag.slice(1)),
            caption_mentions: CAPTIONS[n % CAPTIONS.length].includes("@leo_on_keys") ? [{ username: "leo_on_keys", identity_id: "a1000000-0000-4000-8000-000000000002" }] : [],
            created_at: new Date(Date.now() - n * 3_600_000).toISOString(),
            owner,
            media: carousel ? photoMedia(n, n % 3 === 0 ? 1 : 3) : videoMedia((n % 5) + 1),
            counts: { views: 1200 * n + 37, likes: n * 41 + (n === 2 ? 1180 : 0), comments: n % 3 === 0 ? 0 : n * 2, shares: n, tries: 0, saves: 0 },
            liked_by_me: n === 4,
            saved_by_me: false,
            feed_source: n % 6 === 1 ? "friends" : n % 6 === 2 ? "following" : "global",
            liked_by_friends: n === 1 ? [{ user_id: "f1", first_name: "Maya", username: "maya" }, { user_id: "f2", first_name: "Leo", username: "leo" }] : [],
            liked_by_friends_count: n === 1 ? 4 : 0,
            recommendation: { impression_id: `imp-${n}`, token: `demo-token-${n}`, source: "global", stage: "proven" },
            music_credit: n === 6 ? { title: "Golden Hour", artist: "JVKE" } : null,
            sound: n % 3 === 1 ? { id: "e1000000-0000-4000-8000-000000000001", title: "late night keys", source: "user", owner_username: "leo_on_keys" } : null,
        });
    }
    return posts;
}

function comments(post) {
    const count = post.counts.comments;
    return Array.from({ length: Math.min(count, 12) }, (_, index) => ({
        id: `${post.id}-c${index}`, post_id: post.id, created_at: new Date(Date.now() - (index + 1) * 2_700_000).toISOString(),
        body: ["this is so good", "how did you do that 😮", "again!!", "the ending 😂", "obsessed", "need a tutorial"][index % 6],
        like_count: index === 0 ? 23 : index % 3, liked: index === 1,
        author: { user_id: `u${index}`, username: ["ava.r", "noahplays", "zoe", "eli.k", "mia_b", "sam"][index % 6], identity_kind: "alt", has_avatar: false },
        by_post_owner: index === 2, held: false, reply_count: index === 0 ? 2 : 0, reply_to_username: null,
    }));
}

const error = (status, detail, message = "Not found") => Object.assign(new Error(message), { status, detail });

export function createDemoBackend({ getUserId }) {
    const params = new URLSearchParams(location.search);
    const state = params.get("foryou") || "1";
    const posts = makePosts();
    const sent = [];
    const shares = [];
    const requests = [];
    let selection = state === "watch"
        ? { identity_id: null, for_you_mode: "watch_only", for_you_mode_reason: "age" }
        : state === "noprofile" ? { identity_id: null, for_you_mode: "profile" }
            : { identity_id: "d4000000-0000-4000-8000-000000000001", for_you_mode: "profile" };
    let failedOnce = false;
    // The switch turned off on the server while this tab is open: the reads
    // that check it (docs/for-you-web.md §5) answer 404 for_you_web_off.
    let switchedOff = false;
    const blocked = new Set();
    const bells = new Map();
    const unblocked = new Set();
    const savedSounds = new Set();
    let watchCleared = false;
    const feedSettings = { enabled: true, available: true, locked_by_parent: state === "parentlocked" };
    const visible = () => posts.filter((post) => !blocked.has(post.owner.user_id));
    const delay = (ms = 60) => new Promise((resolve) => setTimeout(resolve, ms));

    async function request(path, { method = "GET", body, headers = {} } = {}) {
        const url = new URL(path, location.origin);
        requests.push({ method, path, body: body ?? null, version: headers["X-Client-Version"] || null });
        await delay(Number(params.get("foryoudelay") || 60));
        const p = url.pathname;
        let match;
        if (switchedOff && (p.endsWith("/for-you") || p.endsWith("/for-you-profile-posts/refresh") || (method === "GET" && /\/posting-identities\/|\/posts\/[^/]+$|\/hashtags\/|\/sounds\/|\/discover/.test(p)))) {
            throw error(404, { code: "for_you_web_off", message: "Not found" });
        }
        if (p.endsWith("/for-you")) {
            if (state === "webOff") throw error(404, { code: "for_you_web_off", message: "Not found" });
            if (state === "off" || !feedSettings.enabled || feedSettings.locked_by_parent) return { posts: [], next_cursor: null, for_you_off: true };
            if (state === "empty") return { posts: [], next_cursor: null };
            if (state === "fail" && !failedOnce) { failedOnce = true; throw error(503, "Recommendations are temporarily unavailable. Please retry.", "Recommendations are temporarily unavailable. Please retry."); }
            // The next pages fail (a 503 asking for 30 s), the first one works.
            if (state === "failmore" && url.searchParams.get("cursor")) throw Object.assign(error(503, "Recommendations are temporarily unavailable. Please retry.", "Recommendations are temporarily unavailable. Please retry."), { retryAfterSeconds: 30 });
            const start = Number(url.searchParams.get("cursor") || 0);
            const all = visible();
            const size = state === "short" ? all.length : PAGE_SIZE;
            const page = all.slice(start, start + size).map((post) => structuredClone(post));
            const next = start + size < all.length && state !== "short" ? String(start + size) : null;
            return { posts: page, next_cursor: next };
        }
        if (p.endsWith("/for-you-profile-posts/refresh")) {
            return { posts: visible().filter((post) => body?.post_ids?.includes(post.id)).map((post) => structuredClone(post)) };
        }
        if (p.endsWith("/post-shares")) {
            shares.push(...(body?.shares || []));
            return { accepted: body?.shares?.length || 0, results: [] };
        }
        if (p.endsWith("/post-events")) {
            sent.push(...(body?.events || []));
            return { accepted: body?.events?.length || 0, rejected: 0, ignored: 0, results: [] };
        }
        if ((match = p.match(/\/posts\/([^/]+)\/like$/))) {
            const post = posts.find((item) => item.id === match[1]);
            if (post) post.liked_by_me = method === "PUT";
            return null;
        }
        if (/\/posts\/[^/]+\/reports$/.test(p)) return { post_id: p.split("/").at(-2), reported: true };
        if ((match = p.match(/\/posts\/([^/]+)\/comments$/))) {
            const post = posts.find((item) => item.id === match[1]);
            const off = post?.counts.comments === 0 && Number(post.id.slice(-2)) % 2 === 1;
            return { comments: post ? comments(post) : [], next_cursor: null, can_comment: !off, reason: off ? "comments_off" : null, comments_off: off, viewer_hidden_count: 0 };
        }
        if (p.includes("/post-comments/") && p.endsWith("/replies")) {
            return { replies: [{ id: "r1", body: "same", created_at: new Date(Date.now() - 600_000).toISOString(), like_count: 0, author: { username: "kai" }, reply_to_username: "ava.r" }, { id: "r2", body: "fr", created_at: new Date(Date.now() - 300_000).toISOString(), like_count: 1, author: { username: "ivy" } }], next_cursor: null };
        }
        if (method === "GET" && (match = p.match(/\/users\/[^/]+\/posts\/([^/]+)$/))) {
            if (match[1] === "post-private") throw error(404, { code: "post_private" });
            if (match[1] === "post-fails") throw error(503, "Try again");
            const post = posts.find((item) => item.id === match[1]);
            if (!post || blocked.has(post.owner.user_id)) throw error(404, { code: "post_unavailable" });
            return structuredClone(post);
        }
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
                challenges: [{ id: "f1000000-0000-4000-8000-000000000001", slug: "kickflip", title: "Kickflip week", emoji: "🛹", tag: "skate", color: "#ffb15e", description: "", posts_count: 128, school_posts_count: 9 }],
                trending_tags: [{ tag: "skate", posts_count: 12, trend: "up", scope: "school" }, { tag: "sunset", posts_count: 1, trend: "new", scope: "school" }, { tag: "piano", posts_count: 340, trend: null, scope: "everywhere" }],
                sounds: sounds.slice(1), trending_sounds: sounds.slice(0, 1), fresh_sounds: [],
            };
        }
        if (p.endsWith("/discover/search/tap")) return null;
        if (p.endsWith("/discover/search")) {
            const q = (url.searchParams.get("q") || "").toLowerCase();
            if (q.includes("hurt myself")) return { search_id: "s-1", query: q, mode: "serve", top: { accounts: [], tags: [], sounds: [] }, videos: [], support: { kind: "self_harm" } };
            const accounts = CREATORS.filter((creator) => creator.username.includes(q)).map((creator, index) => ({ id: creator.id, username: creator.username, bio: creator.bio, has_avatar: true, avatar_url: `${FIXTURES}/photo${index + 1}.jpg`, avatar_request_headers: {} }));
            const tags = ["skate", "sunset", "piano"].filter((tag) => tag.includes(q)).map((tag) => ({ tag, posts_count: 3 }));
            const found = sounds.filter((item) => `${item.title} ${item.owner_username}`.toLowerCase().includes(q));
            const videos = visible().filter((post) => String(post.caption).toLowerCase().includes(q)).map((post) => structuredClone(post));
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
            return { tag, posts_count: 3, school_posts_count: 0, challenge: tag === "skate" ? { id: "f1", slug: "kickflip", title: "Kickflip week", emoji: "🛹", tag, color: "#ffb15e", posts_count: 128 } : null };
        }
        if ((match = p.match(/\/sounds\/([^/]+)\/posts$/))) return { posts: visible().slice(0, 4).map((post) => structuredClone(post)), next_cursor: null };
        if ((match = p.match(/\/sounds\/([^/]+)$/))) {
            const found = sounds.find((item) => item.id === match[1]);
            if (!found) throw error(404, { code: "sound_unavailable" });
            return { ...found, status: "live", audio_url: null, audio_request_headers: {}, saved: savedSounds.has(found.id), is_mine: false };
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
        if (p.endsWith("/posting-identity-blocks")) {
            const shown = [...blocked].map((id) => CREATORS.find((creator) => creator.id === id)).filter(Boolean);
            if (params.get("foryoublocks") === "one" && !shown.length && !unblocked.has("demo")) shown.push(CREATORS[2]);
            return { blocks: shown.map((creator) => ({ id: `block-${creator.id}`, shown_username: creator.username, created_at: new Date().toISOString() })), next_cursor: null };
        }
        if (method === "DELETE" && (match = p.match(/\/posting-identity-blocks\/block-(.+)$/))) {
            blocked.delete(match[1]);
            unblocked.add("demo");
            return null;
        }
        if (p.endsWith("/for-you-feed")) {
            if (method === "PUT") feedSettings.enabled = body?.enabled !== false;
            return structuredClone(feedSettings);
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
        if ((match = p.match(/\/posting-identities\/([^/]+)\/public\/(followers|following)$/))) {
            if (params.get("foryoulists") === "hidden") throw error(403, { code: "for_you_follow_lists_hidden" });
            const query = (url.searchParams.get("q") || "").toLowerCase();
            const rows = CREATORS.filter((creator) => creator.id !== match[1]).map((creator, index) => ({
                id: creator.id, username: creator.username, bio: creator.bio || null, has_avatar: true, avatar_url: `${FIXTURES}/photo${index + 1}.jpg`, avatar_request_headers: {},
                is_mutual: index === 1, followed_at: new Date(Date.now() - index * 86_400_000).toISOString(), creator_badge: Boolean(creator.creator_badge),
                is_following: index === 0, is_requested: false, known_as: index === 0 ? "friend" : null, new_posts: index === 0 ? 2 : 0, is_private: Boolean(creator.is_private),
            })).filter((row) => !query || row.username.startsWith(query));
            return match[2] === "followers"
                ? { followers: rows, next_cursor: null, known_preview: rows.filter((row) => row.known_as).map((row) => row.username), known_count: rows.filter((row) => row.known_as).length }
                : { following: rows, next_cursor: null };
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
                id: creator.id, username: creator.username, bio: creator.bio, bio_mentions: [], followers: creator.followers, following: creator.following,
                likes: creator.likes, posts: creator.posts, is_following: following, is_mutual_follow: false, follows_you: false, can_follow: true,
                is_private: Boolean(creator.is_private), can_view_posts: !creator.is_private || following, requested: false,
                post_notifications: following ? (bells.get(creator.id) ?? false) : null,
                bio_mentions: creator.bio_mentions || [], favorite_song: creator.favorite_song || null,
                has_avatar: true, avatar_url: `${FIXTURES}/photo${(CREATORS.indexOf(creator) % 6) + 1}.jpg`, avatar_request_headers: {}, creator_badge: Boolean(creator.creator_badge),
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

    return {
        request,
        sentEvents: () => sent.slice(),
        shares: () => shares.slice(),
        requests: () => requests.slice(),
        switchOff: () => { switchedOff = true; },
        userId: getUserId,
    };
}
