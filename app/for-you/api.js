// For You's calls (for-you-web-contract.md §2, §4, §5), each with
// `X-Client-Version: web-vNN`. They go through the app's ValidAPI.request
// (cookie session, timeouts, friendly errors); on the localhost demo they go
// to for-you/demo.js instead. Nothing here touches api.js.

import { isAltOwner } from "./model.js";
import { clientHeaders, isGone } from "./contract.js";

const enc = encodeURIComponent;

// Reconcile an ambiguous reaction using the exact post in this session.
// Profile posts are only readable through the profile refresh endpoint.
export async function readReactionCard(api, post, signal) {
    const card = isAltOwner(post)
        ? (await api.refreshPosts([post.id], { signal })).posts.find(item => item.id === post.id)
        : await api.post(post.id, { signal });
    if (card?.id === post.id) return card;
}

/**
 * Fresh copies of these posts by id. One that is missing is gone. The batch
 * endpoint deliberately leaves out main-account posts, so those are read singly
 * (one that is gone says so itself, and doesn't spoil the others' answer).
 */
export async function readCards(api, posts, signal) {
    const ids = posts.filter(isAltOwner).map(post => post.id);
    const main = posts.filter(post => !isAltOwner(post));
    const [page, ...singles] = await Promise.all([
        ids.length ? api.refreshPosts(ids, { signal }) : { posts: [] },
        ...main.map(post => api.post(post.id, { signal }).catch(error => { if (!isGone(error)) throw error; })),
    ]);
    return new Map([...page.posts, ...singles.filter(Boolean)].map(post => [post.id, post]));
}

export function createForYouAPI({ getAPI, getUserId, getConfig = () => null, demo = null }) {
    async function call(path, { method = "GET", body, keepalive = false, signal, cache } = {}) {
        const options = { method, headers: clientHeaders() };
        if (signal) options.signal = signal;
        if (cache) options.cache = cache;
        // A FormData body (a comment's photo) goes as it is: the browser writes its multipart boundary.
        if (body !== undefined) options.body = body instanceof FormData ? body : JSON.stringify(body);
        if (keepalive && !demo) return beacon(path, options);
        // An answer that lands after the account changed is never used (it
        // could carry the old account's posts and media key).
        const owner = getUserId();
        const answer = await (demo ? demo.request(path, { ...options, body }) : getAPI().request(path, options));
        if (getUserId() !== owner) throw Object.assign(new Error("The account changed"), { status: 0, staleAccount: true });
        return answer;
    }

    // The final checkpoint as the tab hides or closes: fetch keepalive keeps
    // the version header; a beacon is the fallback (§4 allows it).
    function beacon(path, options) {
        const url = `${getAPI().baseURL}${path}`;
        try {
            return fetch(url, {
                ...options, keepalive: true, credentials: "include",
                headers: { ...options.headers, "Content-Type": "application/json", Accept: "application/json" },
            }).catch(() => (navigator.sendBeacon?.(url, new Blob([options.body], { type: "application/json" })) ? null : Promise.reject(new Error("beacon failed"))));
        } catch (_) {
            return Promise.resolve(navigator.sendBeacon?.(url, new Blob([options.body], { type: "application/json" })));
        }
    }

    const u = () => enc(getUserId());

    // As on iOS, likes and reports on a profile post address its author.
    // The server resolves the actor from the signed-in viewer's selection.
    function actionPath(post) {
        const profile = isAltOwner(post) ? `/posting-identities/${enc(post.owner.user_id)}` : "";
        return `/users/${u()}${profile}/posts/${enc(post.id)}`;
    }

    const acting = (joiner, actor) => (actor ? `${joiner}acting_identity_id=${enc(actor)}` : "");

    return {
        /** A call on this API's terms (comments-api.js). */
        request: call,
        userId: getUserId,
        /** setup-api.js's calls: the same headers, session and demo; a FormData body goes as is. */
        async raw(path, { method = "GET", body } = {}) {
            const options = { method, headers: clientHeaders() };
            if (body !== undefined) options.body = body instanceof FormData ? body : JSON.stringify(body);
            const owner = getUserId();
            const answer = await (demo ? demo.request(path, { ...options, body }) : getAPI().request(path, options));
            if (getUserId() !== owner) throw Object.assign(new Error("The account changed"), { status: 0, staleAccount: true });
            return answer;
        },
        page({ cursor = null, entry = null, signal } = {}) {
            const query = new URLSearchParams({ ring: "for_you" });
            if (cursor) query.set("cursor", cursor);
            if (entry) query.set("entry", entry);
            return call(`/users/${u()}/for-you?${query}`, { signal });
        },
        refreshPosts(postIds, { signal } = {}) {
            return call(`/users/${u()}/for-you-profile-posts/refresh`, { method: "POST", body: { post_ids: postIds }, signal });
        },
        postEvents(body, { keepalive = false } = {}) {
            return call(`/users/${u()}/post-events`, { method: "POST", body, keepalive });
        },
        // A like and a public repost name the profile this page shows. When
        // another device has since picked a different one, the server writes
        // nothing and answers 409 `for_you_profile_changed`.
        like(post, actor) { return call(`${actionPath(post)}/like${acting("?", actor)}`, { method: "PUT" }); },
        unlike(post, actor) { return call(`${actionPath(post)}/like${acting("?", actor)}`, { method: "DELETE" }); },
        /** `profile`: whose public repost it is; none keeps the save private. */
        setRepost(postId, saved, profile) {
            const query = saved && profile ? `?public=true${acting("&", profile)}` : "";
            return call(`/users/${u()}/posts/${enc(postId)}/save${query}`, { method: saved ? "PUT" : "DELETE" });
        },
        report(post, reason, details = "") {
            const body = { reason };
            const trimmed = String(details || "").trim().slice(0, 500);
            if (trimmed) body.details = trimmed;
            return call(`${actionPath(post)}/reports`, { method: "POST", body });
        },
        comments(post, { cursor = null } = {}) {
            const query = new URLSearchParams(cursor ? { cursor } : { offset: "0" });
            return call(`/users/${u()}/posts/${enc(post.id)}/comments?${query}`);
        },
        replies(commentId, { cursor = null } = {}) {
            const query = new URLSearchParams(cursor ? { cursor } : { offset: "0" });
            return call(`/users/${u()}/post-comments/${enc(commentId)}/replies?${query}`);
        },
        profileSelection() { return call(`/users/${u()}/for-you-profile-selection`); },
        /** `source` is the post it was opened from, or the comment (or neither: public). */
        profile(identityId, { sourcePostId = null, sourceCommentId = null, prefetch = false } = {}) {
            const base = sourceCommentId ? `from-comment/${enc(sourceCommentId)}` : sourcePostId ? `from-post/${enc(sourcePostId)}` : "public";
            return call(`/users/${u()}/posting-identities/${enc(identityId)}/${base}?prefetch=${prefetch}`);
        },
        /** `tab` is "posts" or "reposts" (public reposts on). */
        profilePosts(identityId, { sourcePostId = null, sourceCommentId = null, cursor = null, tab = "posts" } = {}) {
            const base = sourceCommentId ? `from-comment/${enc(sourceCommentId)}` : sourcePostId ? `from-post/${enc(sourcePostId)}` : "public";
            const query = new URLSearchParams({ tab });
            if (cursor) query.set("cursor", cursor);
            return call(`/users/${u()}/posting-identities/${enc(identityId)}/${base}/posts?${query}`);
        },
        /** The bell (PUT …/post-notifications) for the selected profile's follow. */
        setPostBell(identityId, { followerIdentityId, on }) {
            return call(`/users/${u()}/posting-identities/${enc(identityId)}/post-notifications`, { method: "PUT", body: { follower_identity_id: followerIdentityId, on } });
        },
        follow(identityId, { sourcePostId = null, followerIdentityId = null } = {}) {
            const body = { follower_identity_id: followerIdentityId };
            if (sourcePostId) body.source_post_id = sourcePostId;
            const path = sourcePostId ? "follow" : "public/follow";
            return call(`/users/${u()}/posting-identities/${enc(identityId)}/${path}`, { method: "PUT", body });
        },
        unfollow(identityId, { followerIdentityId = null } = {}) {
            return call(`/users/${u()}/posting-identities/${enc(identityId)}/unfollow`, { method: "POST", body: { follower_identity_id: followerIdentityId } });
        },
        blockProfile(identityId, { sourcePostId = null, sourceCommentId = null } = {}) {
            if (sourceCommentId) return call(`/users/${u()}/posting-identities/${enc(identityId)}/from-comment/${enc(sourceCommentId)}/block`, { method: "PUT" });
            return sourcePostId
                ? call(`/users/${u()}/posting-identities/${enc(identityId)}/block`, { method: "PUT", body: { source_post_id: sourcePostId } })
                : call(`/users/${u()}/posting-identities/${enc(identityId)}/public/block`, { method: "PUT" });
        },
        /** Discover (discover.js): the page, search v2 and its taps, tags and sounds. */
        discover() { return call(`/users/${u()}/discover`); },
        search(q, { scope = "all", source = "typed", cursor = null } = {}) {
            const params = new URLSearchParams({ q, scope, source });
            if (cursor) params.set("cursor", cursor);
            return call(`/users/${u()}/discover/search?${params}`);
        },
        searchTap(tap) { return call(`/users/${u()}/discover/search/tap`, { method: "POST", body: tap }); },
        tag(tag) { return call(`/users/${u()}/hashtags/${enc(tag)}`); },
        tagPosts(tag, { sort = "top", scope = "everywhere", cursor = null } = {}) {
            const params = new URLSearchParams({ sort, scope });
            if (cursor) params.set("cursor", cursor);
            return call(`/users/${u()}/hashtags/${enc(tag)}/posts?${params}`);
        },
        sound(soundId, { audioOnly = false, signal } = {}) {
            return call(`/users/${u()}/sounds/${enc(soundId)}${audioOnly ? "?fields=audio" : ""}`, { signal });
        },
        soundPosts(soundId, { cursor = null, signal } = {}) {
            return call(`/users/${u()}/sounds/${enc(soundId)}/posts${cursor ? `?cursor=${enc(cursor)}` : ""}`, { signal });
        },
        saveSound(soundId, saved) { return call(`/users/${u()}/saved-sounds/${enc(soundId)}`, { method: saved ? "PUT" : "DELETE" }); },
        /** Names one of the viewer's own sounds; answers with the name the server kept. */
        renameSound(soundId, title) { return call(`/users/${u()}/sounds/${enc(soundId)}`, { method: "PATCH", body: { title } }); },
        /** Watch history (watch-history.js): the server's copy, newest first, and Clear. */
        watchedPosts(cursor = null) { return call(`/users/${u()}/watched-posts${cursor ? `?cursor=${enc(cursor)}` : ""}`); },
        clearWatchedPosts() { return call(`/users/${u()}/watched-posts`, { method: "DELETE" }); },
        /** One post on its own (a link, a notification): GET /users/{u}/posts/{p}. */
        post(postId, { signal, cache } = {}) { return call(`/users/${u()}/posts/${enc(postId)}`, { signal, cache }); },
        /** Creator feedback on the viewer's own post (post-insight.js): `{ insight }`, or null in it. */
        postInsight(postId) { return call(`/users/${u()}/posts/${enc(postId)}/insight`); },
        /** Settings (settings.js): the For You feed switch and Refresh your For You. */
        feedSettings({ playEndCard = false } = {}) { return call(`/users/${u()}/for-you-feed${playEndCard ? "?play_end_card=true" : ""}`); },
        setFeedSettings(enabled) { return call(`/users/${u()}/for-you-feed`, { method: "PUT", body: { enabled } }); },
        refresh(requestId) { return call(`/users/${u()}/for-you-refresh`, { method: "POST", body: { request_id: requestId } }); },
        /** The share sheet (share.js): the account's chats, a send, and the finished shares. */
        async chats(offset = 0) {
            const owner = getUserId();
            const answer = await getAPI().getChats(owner, 50, offset);
            if (getUserId() !== owner) throw Object.assign(new Error("The account changed"), { status: 0, staleAccount: true });
            return Array.isArray(answer?.items) ? answer.items : Array.isArray(answer) ? answer : [];
        },
        /**
         * A chat's photo as the Chats list draws it (chat/index.js, safeMediaURL):
         * a group's own photo, else the other person's, through the app's asset path.
         */
        chatPhoto(chat) {
            const group = chat?.name != null || Number(chat?.accepted_count || 0) + Number(chat?.pending_count || 0) >= 3;
            const raw = group ? chat?.chat_photo_url : chat?.pair_profile_picture_url || chat?.member_previews?.[0]?.profile_picture_url;
            if (!raw) return "";
            try {
                const url = new URL(getAPI().assetURL(raw), location.href);
                return ["http:", "https:", "blob:"].includes(url.protocol) ? url.href : "";
            } catch (_) { return ""; }
        },
        /** Who is signed in now: a long task (a send round) notes it when it starts. */
        account() { return getUserId(); },
        /** A queued share must not resume if the same user signs in again. */
        shareSession(owner) {
            const account = getAPI(), revision = account?.sessionRevision;
            return () => owner && getUserId() === owner && getAPI() === account && account?.sessionRevision === revision;
        },
        /** One chat send for `owner` (the account the round started for); refused once it has signed out. */
        async sendToChat(chatId, body, requestId, owner = getUserId()) {
            if (!owner || getUserId() !== owner) throw Object.assign(new Error("The account changed"), { status: 0, staleAccount: true });
            return getAPI().sendChatMessage(owner, chatId, { body, client_request_id: requestId, reply_to_message_id: null });
        },
        reportShares(shares) { return call(`/users/${u()}/post-shares`, { method: "POST", body: { shares } }); },
        /** One step of Save video: `ready` with a short link, `processing` or `failed` (save-video.js polls it). */
        savedVideo(postId, { signal } = {}) { return call(`/users/${u()}/posts/${enc(postId)}/saved-video`, { method: "POST", signal }); },
        /** /config's Save video row, and whether the server takes its share report. */
        saveVideo() {
            const config = getConfig() || {};
            return { enabled: config.for_you_web_save_video_enabled === true, reported: config.for_you_save_video_share_enabled === true };
        },
        /** What a School Hangout's Story card needs (plans/story.js), or null while /config has it off. */
        storyCard() {
            return getConfig()?.memento_share_card_enabled === true ? { viewer: getUserId(), api: getAPI() } : null;
        },
        /** The web has chats for this account (the share sheet's chats row). */
        chatsEnabled() {
            const config = getConfig() || {};
            return config.enable_chats === true && config.enable_web_chats === true;
        },
        /** /config's link style: short (`for_you_short_post_links_enabled`) and descriptive (`web_links_descriptive`). */
        linkStyle() {
            const config = getConfig() || {};
            return { compact: config.for_you_short_post_links_enabled === true, descriptive: config.web_links_descriptive === true };
        },
        /** A main account's post: the app's person block (`/users/{u}/blocks/{id}`). */
        blockAccount(userId) {
            // The app's own block (ValidAPI or the demo's), which tells the rest of the app.
            return getAPI().blockUser(getUserId(), userId);
        },
    };
}
