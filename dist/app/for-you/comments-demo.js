// The localhost demo's comment routes (demo.js hands them here), answering
// as the server does (six7 app/api/posts.py, posts_comment_support.py).
// Never part of production. Specs steer it through
// `window.__validForYouComments` (scenario, failNext, requests).

const AUTHORS = [
    { user_id: "a1000000-0000-4000-8000-000000000001", username: "maya.makes", identity_kind: "alt", creator_badge: true, school_email_verified: true },
    { user_id: "a1000000-0000-4000-8000-000000000002", username: "leo_on_keys", identity_kind: "alt" },
    { user_id: "a1000000-0000-4000-8000-000000000003", username: "sunny.days", identity_kind: "alt", school_email_verified: true },
    { user_id: "e5000000-0000-4000-8000-000000000004", username: "ava.r", identity_kind: "alt" },
    { user_id: "b2000000-0000-4000-8000-000000000009", username: null, identity_kind: "main" },
    { user_id: "e5000000-0000-4000-8000-000000000006", username: "noahplays", identity_kind: "alt" },
];
const BODIES = [
    "this is so good", "how did you do that \u{1F62E}", "again!!", "the ending \u{1F602}", "obsessed", "need a tutorial",
    "ok but the second part though, I watched it like four times and I still can't figure out how you did the switch at the end",
    "\u{1F525}\u{1F525}\u{1F525}", "fr", "teach me", "@maya.makes you have to see this #skate",
];
const PAGE = 20;
const FIXTURES = "/tests/fixtures/for-you";
const GIFS = Array.from({ length: 30 }, (_, index) => ({
    id: `gif${index + 1}`, kind: "gif", title: ["wow", "lol", "yes", "clap", "dance"][index % 5], username: index % 2 ? "giphystudio" : null,
    mp4_url: `${FIXTURES}/clip${(index % 5) + 1}-480.mp4`, width: 480, height: 854,
    small_mp4_url: `${FIXTURES}/clip${(index % 5) + 1}-480.mp4`, small_width: 240, small_height: 427,
    still_url: `${FIXTURES}/clip${(index % 5) + 1}-poster.jpg`, still_width: 240, still_height: 427,
}));
const photoImage = (n = 1) => ({ url: `${FIXTURES}/photo${n}.jpg`, width: 720, height: 960, kind: "photo", thumb_url: `${FIXTURES}/photo${n}.jpg` });
const MY_IDENTITY = { id: "d4000000-0000-4000-8000-000000000001", username: "jules.fy", has_avatar: false, creator_badge: false };

let next = 1;
const id = () => `f6000000-0000-4000-8000-${String(next++).padStart(12, "0")}`;

export function createCommentsDemo({ posts, selection, error }) {
    const threads = new Map();
    const scenarios = new Map();
    const failures = [];
    const requests = [];
    const answered = new Map();
    const reviewed = new Set();
    const images = new Map();
    const imageUploads = [];
    const imageSetting = { paused: false, next: null };
    const gifSetting = { reason: null };
    let minute = [];

    const repliesFor = postId => posts.filter(p => p.kind === "video" && p.id !== postId).slice(0, scenarioOf(postId).videoCount || 0);
    function scenarioOf(postId) {
        return scenarios.get(postId) || {};
    }

    /** The server resolves each @handle that names a For You profile (profile_mentions.py). */
    function resolve(text) {
        const out = [];
        for (const match of String(text).matchAll(/@([A-Za-z0-9._]{1,30})/g)) {
            const found = AUTHORS.find((item) => item.identity_kind === "alt" && item.username === match[1].replace(/\.+$/, "").toLowerCase());
            if (found && !out.some((item) => item.identity_id === found.user_id)) out.push({ username: found.username, identity_id: found.user_id });
        }
        return out;
    }

    function author(index) {
        return { ...AUTHORS[index % AUTHORS.length], is_mine: false, has_avatar: false };
    }

    function seed(post) {
        const scenario = scenarioOf(post.id);
        const count = scenario.count ?? post.counts.comments;
        const state = { comments: [], replies: new Map(), filtered: [] };
        for (let index = 0; index < count; index += 1) {
            const replies = scenario.replies?.[index] ?? (index === 0 ? 3 : index === 2 ? 1 : 0);
            const comment = {
                id: id(), post_id: post.id, body: BODIES[index % BODIES.length],
                created_at: new Date(Date.now() - (index + 1) * 2_700_000).toISOString(),
                like_count: index === 0 ? 1204 : index % 3, liked: index === 1, author: author(index),
                by_post_owner: index === 3, held: false, can_delete: Boolean(scenario.isOwner), root_comment_id: null,
                parent_comment_id: null, reply_count: replies, reply_to_username: null, mentions: [],
            };
            comment.mentions = resolve(comment.body);
            if (scenario.media && index === 1) comment.image = photoImage(2);
            if (scenario.media && index === 2) comment.gif = GIFS[0];
            if (scenario.media && index === 3) { comment.body = ""; comment.image_hidden = true; }
            if (scenario.media && index === 4) comment.gif_unavailable = true;
            if (scenario.insecureMedia && index === 0) comment.image = { url: "http://media.example.net/x.jpg", width: 10, height: 10, kind: "photo" };
            if (scenario.insecureMedia && index === 1) comment.gif = { ...GIFS[0], small_mp4_url: "javascript:alert(1)", mp4_url: "data:video/mp4;base64,AA", still_url: "http://media.example.net/s.jpg" };
            if (scenario.videoCount && index === 0) comment.video_reply_post_ids = repliesFor(post.id).map(p => p.id);
            if (scenario.canVideoReply && index === 0) comment.can_video_reply = true;
            state.comments.push(comment);
            const thread = [];
            for (let r = 0; r < replies; r += 1) {
                const parent = r > 1 ? thread[r - 1] : comment;
                thread.push({
                    id: id(), post_id: post.id, body: ["same", "fr", "no way", "haha yes", "ok this is it"][r % 5],
                    created_at: new Date(Date.now() - (60 - r) * 60_000).toISOString(), like_count: r % 2, liked: false,
                    author: author(index + r + 1), by_post_owner: false, held: false, can_delete: Boolean(scenario.isOwner),
                    root_comment_id: comment.id, parent_comment_id: parent.id, reply_count: 0,
                    reply_to_username: r > 1 ? parent.author.username : null, mentions: [],
                });
            }
            state.replies.set(comment.id, thread);
        }
        for (let index = 0; index < (scenario.flagged || 0); index += 1) {
            state.filtered.push({
                id: id(), post_id: post.id, body: ["you can't even skate", "nobody asked"][index % 2],
                created_at: new Date(Date.now() - (index + 2) * 600_000).toISOString(), like_count: 0, liked: false,
                author: author(index + 2), by_post_owner: false, held: true, can_delete: true, root_comment_id: null,
                parent_comment_id: null, reply_count: 0, reply_to_username: null, mentions: [],
            });
        }
        threads.set(post.id, state);
        return state;
    }

    const stateOf = (postId) => threads.get(postId) || seed(posts.find((post) => post.id === postId) || { id: postId, counts: { comments: 0 } });

    function findComment(commentId) {
        for (const [postId, state] of threads) {
            const top = state.comments.find((comment) => comment.id === commentId);
            if (top) return { postId, state, comment: top, list: state.comments };
            for (const [root, thread] of state.replies) {
                const reply = thread.find((comment) => comment.id === commentId);
                if (reply) return { postId, state, comment: reply, list: thread, root };
            }
            const flagged = state.filtered.find((comment) => comment.id === commentId);
            if (flagged) return { postId, state, comment: flagged, list: state.filtered, flagged: true };
        }
        return null;
    }

    function policy(postId) {
        const scenario = scenarioOf(postId);
        const off = Boolean(scenario.commentsOff);
        const owner = Boolean(scenario.isOwner);
        const reason = scenario.reason ?? (off && !owner ? "comments_off" : null);
        return {
            can_comment: scenario.canComment ?? (!reason), reason, comments_off: off, is_post_owner: owner,
            can_review_filtered: owner && Boolean(scenario.flagged),
        };
    }

    const blank = (comment) => structuredClone(comment);

    function page(list, start) {
        const slice = list.slice(start, start + PAGE).map(blank);
        return { items: slice, next: start + PAGE < list.length ? `c${start + PAGE}` : null };
    }

    async function handle(method, path, url, body) {
        let match;
        const take = () => {
            const at = failures.findIndex((failure) => (!failure.method || failure.method === method) && path.match(failure.path));
            if (at < 0) return null;
            return failures.splice(at, 1)[0].error;
        };
        const known = /\/post-comments\/|\/posts\/[^/]+\/(comments|filtered-comments|video-replies|video-reply-target)|\/posting-identities$|\/from-comment\/|\/for-you-profiles\/search$|\/for-you-gifs\/|\/post-comment-images|^\/stickers$/.test(path)
            || (method === "GET" && /\/users\/[^/]+\/posts\/[^/]+$/.test(path));
        if (!known) return undefined;
        const shown = typeof FormData !== "undefined" && body instanceof FormData
            ? Object.fromEntries([...body.entries()].map(([key, value]) => [key, typeof value === "string" ? value : `file:${value.type}:${value.size}`]))
            : body ?? null;
        requests.push({ method, path: `${path}${url.search}`, body: shown });
        const failure = take();
        if (failure) throw error(failure.status, failure.detail, failure.message || "Request failed");

        if (method === "GET" && (match = path.match(/\/posts\/([^/]+)\/(video-replies|video-reply-target)$/))) {
            const source = posts.find(p => p.id === match[1]);
            if (!source) throw error(404);
            const reply_to = { post_id: source.id, identity_id: source.owner.user_id, username: source.owner.username };
            if (match[2] === "video-reply-target") {
                const comment_id = url.searchParams.get("comment_id");
                return comment_id ? { reply_to_comment: { post_id: source.id, comment_id } } : { reply_to };
            }
            const start = Number(url.searchParams.get("cursor") || 0);
            const rows = repliesFor(source.id);
            return { posts: rows.slice(start, start + 2).map(p => ({ ...structuredClone(p), reply_to, requires_online_access: true, reply_source_allows_export: true, reply_access_expires_at: Date.now() / 1000 + 60 })),
                next_cursor: start + 2 < rows.length ? String(start + 2) : null, can_reply_with_video: Boolean(source.can_reply_with_video) };
        }
        if (method === "GET" && (match = path.match(/\/users\/[^/]+\/posts\/([^/]+)$/))) {
            if (navigator.onLine === false) throw error(0, null, "Offline");
            const post = posts.find((item) => item.id === decodeURIComponent(match[1]));
            if (!post || post.deleted) throw error(404, { code: "post_unavailable", message: "This post isn't available." });
            return structuredClone(post);
        }
        if ((match = path.match(/\/for-you-gifs\/(trending|search|terms)$/))) {
            if (gifSetting.reason && match[1] !== "terms") return { gifs: [], next_offset: null, reason: gifSetting.reason, attribution: "Powered by GIPHY" };
            if (match[1] === "terms") return { terms: ["happy", "wow", "lol", "dance"].map((term) => ({ term, count: 10 })), prefix: url.searchParams.get("prefix") || "" };
            const q = (url.searchParams.get("q") || "").toLowerCase();
            const offset = Number(url.searchParams.get("offset") || 0), limit = Number(url.searchParams.get("limit") || 24);
            const all = match[1] === "search" ? GIFS.filter((gif) => gif.title.startsWith(q)) : GIFS;
            const slice = all.slice(offset, offset + limit);
            return { gifs: structuredClone(slice), next_offset: offset + limit < all.length ? offset + limit : null, attribution: "Powered by GIPHY" };
        }
        if ((match = path.match(/\/post-comment-images\/([^/]+)\/check$/))) {
            const found = images.get(match[1]);
            if (!found) throw error(404, { code: "comment_image_unavailable", message: "That image isn't available." });
            found.state = "passed";
            return structuredClone(found);
        }
        if (/\/post-comment-images$/.test(path) && method === "POST") {
            if (imageSetting.paused) throw error(409, { code: "comment_images_paused", message: "Photo comments are paused for your account" });
            const sticker = body?.get?.("sticker_id");
            const state = imageSetting.next || "passed";
            imageSetting.next = null;
            const image = sticker ? { url: `${FIXTURES}/photo3.jpg`, width: 512, height: 512, kind: "sticker" } : photoImage(1);
            const result = { id: id(), state, message: state === "blocked" ? "This image can't be posted." : null, image: state === "passed" ? image : null };
            images.set(result.id, { ...result, image });
            imageUploads.push(sticker ? { sticker } : { photo: body?.get?.("image")?.type || null });
            return structuredClone(result);
        }
        if (path === "/stickers" && method === "GET") {
            return [{ id: "f7000000-0000-4000-8000-000000000001", image_url: `${FIXTURES}/photo3.jpg`, pixel_width: 512, pixel_height: 512, created_at: new Date().toISOString() }];
        }
        if (method === "GET" && /\/for-you-profiles\/search$/.test(path)) {
            const q = (url.searchParams.get("q") || "").toLowerCase();
            const limit = Number(url.searchParams.get("limit") || 20);
            const profiles = AUTHORS.filter((item) => item.identity_kind === "alt" && item.username.startsWith(q)).slice(0, limit)
                .map((item) => ({ id: item.user_id, username: item.username, bio: item.username === "maya.makes" ? "Sketchbook, skate and too much matcha." : null, has_avatar: false }));
            return { profiles };
        }
        if (method === "GET" && /\/posting-identities$/.test(path)) {
            return selection()?.identity_id ? [{ ...MY_IDENTITY }] : [];
        }
        if ((match = path.match(/\/posts\/([^/]+)\/comments$/))) {
            const postId = match[1];
            const state = stateOf(postId);
            if (method === "GET") {
                const cursor = url.searchParams.get("cursor");
                const start = cursor ? Number(cursor.slice(1)) : Number(url.searchParams.get("offset") || 0);
                const { items, next: nextCursor } = page(state.comments, start);
                return { comments: items, next_offset: null, next_cursor: nextCursor, ...policy(postId), viewer_hidden_count: 0 };
            }
            if (method === "POST") {
                const known = answered.get(body.client_request_id);
                if (known) return blank(known);
                minute = minute.filter((at) => Date.now() - at < 60_000);
                if (minute.length >= 12) throw error(429, { code: "posts_rate_limited", message: "Too many tries. Wait a moment and try again." });
                const rules = policy(postId);
                if (!rules.can_comment && !rules.is_post_owner) throw error(403, { code: rules.reason || "comments_off", message: "Comments are off for this post." });
                if (!body.posting_identity_id) throw error(403, { code: "for_you_profile_required", message: "Choose a For You profile before commenting." });
                const text = String(body.body || "").trim();
                const scenario = scenarioOf(postId);
                if (/\bloser\b/i.test(text) && body.nudge && body.nudge_response !== "posted_anyway") {
                    throw error(409, { code: "comment_nudge", message: "Comments like this can hurt the person who posted. Want to change it before it goes up?" });
                }
                minute.push(Date.now());
                const parent = body.parent_comment_id ? findComment(body.parent_comment_id)?.comment : null;
                const root = parent ? parent.root_comment_id || parent.id : null;
                const held = /\bheld\b/i.test(text) || (/\bloser\b/i.test(text));
                const comment = {
                    id: id(), post_id: postId, body: text, created_at: new Date().toISOString(), like_count: 0, liked: false,
                    author: { user_id: MY_IDENTITY.id, username: MY_IDENTITY.username, identity_kind: "alt", is_mine: true, has_avatar: false },
                    by_post_owner: rules.is_post_owner, held, can_delete: true, root_comment_id: root, parent_comment_id: parent?.id || null,
                    reply_count: 0, reply_to_username: parent && parent.root_comment_id ? parent.author.username : null, mentions: resolve(text),
                    review: held ? "available" : undefined,
                };
                if (/#support\b/.test(text)) comment.support = { kind: "self_harm" };
                if (body.image_id) {
                    const uploaded = images.get(body.image_id);
                    if (!uploaded || uploaded.state !== "passed") throw error(409, { code: "comment_image_unavailable", message: "That image isn't available." });
                    comment.image = uploaded.image;
                }
                if (body.gif_id) {
                    if (scenario.gifGone) throw error(409, { code: "gif_unavailable", message: "That GIF isn't available." });
                    comment.gif = GIFS.find((gif) => gif.id === body.gif_id) || null;
                }
                if (root) {
                    const thread = state.replies.get(root) || [];
                    state.replies.set(root, [...thread, comment]);
                    const top = state.comments.find((item) => item.id === root);
                    if (top && !held) top.reply_count += 1;
                } else {
                    state.comments.unshift(comment);
                }
                answered.set(body.client_request_id, comment);
                return blank(comment);
            }
        }
        if ((match = path.match(/\/posts\/([^/]+)\/filtered-comments$/))) {
            const state = stateOf(match[1]);
            const cursor = url.searchParams.get("cursor");
            const start = cursor ? Number(cursor.slice(1)) : 0;
            const { items, next: nextCursor } = page(state.filtered, start);
            return { comments: items, next_cursor: nextCursor };
        }
        if ((match = path.match(/\/posts\/([^/]+)\/comments\/([^/]+)\/show$/))) {
            const found = findComment(match[2]);
            if (!found?.flagged) throw error(404, { code: "comment_unavailable", message: "That comment isn't available." });
            found.state.filtered = found.state.filtered.filter((item) => item.id !== found.comment.id);
            const shown = { ...found.comment, held: false };
            found.state.comments.unshift(shown);
            return blank(shown);
        }
        if ((match = path.match(/\/posts\/([^/]+)\/comments\/([^/]+)\/review$/))) {
            if (reviewed.has(match[2])) throw error(409, { code: "appeal_already_requested", message: "Already asked." });
            reviewed.add(match[2]);
            return null;
        }
        if ((match = path.match(/\/post-comments\/([^/]+)\/replies$/))) {
            const found = findComment(match[1]);
            const thread = found ? found.state.replies.get(found.comment.id) || [] : [];
            const cursor = url.searchParams.get("cursor");
            const start = cursor ? Number(cursor.slice(1)) : Number(url.searchParams.get("offset") || 0);
            const size = 2;
            const slice = thread.slice(start, start + size).map(blank);
            return { replies: slice, next_offset: null, next_cursor: start + size < thread.length ? `c${start + size}` : null };
        }
        if ((match = path.match(/\/post-comments\/([^/]+)\/context$/))) {
            const found = findComment(match[1]);
            if (!found || found.flagged) throw error(404, { code: "comment_unavailable", message: "That comment isn't available." });
            const root = found.root ? found.state.comments.find((item) => item.id === found.root) : found.comment;
            return { post_id: found.postId, root: blank(root), target: blank(found.comment), replies_cursor: null };
        }
        if ((match = path.match(/\/post-comments\/([^/]+)\/like$/))) {
            const found = findComment(match[1]);
            if (!found) throw error(404, { code: "comment_unavailable", message: "That comment isn't available." });
            const liked = method === "PUT";
            if (found.comment.liked !== liked) found.comment.like_count = Math.max(0, found.comment.like_count + (liked ? 1 : -1));
            found.comment.liked = liked;
            return { like_count: found.comment.like_count };
        }
        if ((match = path.match(/\/post-comments\/([^/]+)\/reports$/))) {
            return null;
        }
        if ((match = path.match(/\/post-comments\/([^/]+)$/)) && method === "DELETE") {
            const found = findComment(match[1]);
            if (!found) throw error(404, { code: "comment_unavailable", message: "That comment isn't available." });
            if (found.root) {
                found.state.replies.set(found.root, found.list.filter((item) => item.id !== found.comment.id));
                const top = found.state.comments.find((item) => item.id === found.root);
                if (top) top.reply_count = Math.max(0, top.reply_count - 1);
            } else if (found.flagged) {
                found.state.filtered = found.state.filtered.filter((item) => item.id !== found.comment.id);
            } else {
                found.state.comments = found.state.comments.filter((item) => item.id !== found.comment.id);
            }
            return null;
        }
        if ((match = path.match(/\/posting-identities\/([^/]+)\/from-comment\/([^/]+)\/block$/))) {
            return { blocked: match[1] };
        }
        return undefined;
    }

    const controls = {
        /** Per post: { count, replies: { index: n }, canComment, reason, commentsOff, isOwner, flagged }. */
        scenario(postId, options) {
            scenarios.set(postId, options);
            threads.delete(postId);
            const source = posts.find(p => p.id === postId);
            if (source && options.videoCount != null) source.can_reply_with_video = options.canReplyToPost !== false;
        },
        /** The server stops giving this post out (what a video reply answers was deleted, blocked or made private). */
        withdraw(postId) { posts.find(p => p.id === postId).deleted = true; },
        /** The next call matching `path` (a RegExp source) and `method` fails with `error`. */
        failNext(path, failure, method = null) { failures.push({ path: new RegExp(path), method, error: failure }); },
        requests: () => requests.slice(),
        /** The next photo's check: "passed", "blocked" or "failed"; or image comments paused. */
        images: (options) => Object.assign(imageSetting, options),
        gifs: (options) => Object.assign(gifSetting, options),
        imageUploads: () => imageUploads.slice(),
        thread: (postId) => structuredClone(stateOf(postId).comments),
        replies: (postId, rootId) => structuredClone(stateOf(postId).replies.get(rootId) || []),
    };
    globalThis.__validForYouComments = controls;
    return { handle, controls };
}
