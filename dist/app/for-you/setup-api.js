// The account's own For You profiles and the follow lists, as the iPhone
// calls them (six7 ios Services/Networking/PostingIdentitiesAPI.swift,
// ForYouFavoriteSongAPI.swift edit, ForYouPrivacyAPI.swift,
// PostingIdentityFollowsAPI.swift, ForYouPublicFollowListModel.swift).
// Through For You's api.raw: the web version header, the session, the demo.
// Never `for-you-profiles/auto`: the web makes a profile only from setup.

import { clientVersion } from "./contract.js";

const enc = encodeURIComponent;

function query(params) {
    const search = new URLSearchParams();
    for (const [key, value] of Object.entries(params)) if (value !== null && value !== undefined && value !== "") search.set(key, String(value));
    const text = search.toString();
    return text ? `?${text}` : "";
}

export function createSetupAPI({ forYouAPI, getAPI, getUserId }) {
    const u = () => enc(getUserId());
    const raw = (path, options) => forYouAPI.raw(path, options);
    const isDemo = () => typeof getAPI()?.demoLogin === "function";

    const profiles = () => raw(`/users/${u()}/posting-identities`);
    // A timeout may follow a committed privacy change. Reconcile only the
    // field that was sent, without replaying a write or overwriting a draft.
    async function updateSetting(id, field, value) {
        const owner = getUserId();
        try {
            const result = await raw(`/users/${u()}/posting-identities/${enc(id)}`, { method: "PUT", body: { [field]: value } });
            if (result?.id === id && result[field] === value) return result;
        } catch (error) {
            if (error?.staleAccount || (error?.status >= 400 && error.status < 500 && error.status !== 408)) throw error;
        }
        if (!owner || getUserId() !== owner) throw new Error();
        const list = await profiles().catch(() => null);
        const fresh = (Array.isArray(list) ? list : list?.identities || []).find(row => row.id === id);
        if (fresh?.[field] !== value) throw Object.assign(new Error(), { unconfirmed: fresh?.[field] === undefined });
        return fresh;
    }

    return {
        selection() { return raw(`/users/${u()}/for-you-profile-selection`); },
        select(identityId) { return raw(`/users/${u()}/for-you-profile-selection`, { method: "PUT", body: { identity_id: identityId } }); },
        profiles,
        create({ username, bio, requestId }) {
            return raw(`/users/${u()}/posting-identities`, { method: "POST", body: { username, bio: bio ?? null, client_request_id: requestId } });
        },
        edit(identityId, { username, bio, song, expectedSong }) {
            const body = { username, bio: bio ?? null };
            if (song !== undefined) {
                body.favorite_song_track_id = song?.track_id ?? null;
                body.favorite_song_expected_track_id = expectedSong?.track_id ?? null;
                if (song) body.favorite_song_provider = song.provider || "spotify";
            }
            return raw(`/users/${u()}/posting-identities/${enc(identityId)}`, { method: "PUT", body });
        },
        songs(q) {
            const path = `/users/${u()}/for-you-favorite-song`;
            return q ? raw(`${path}/search`, { method: "POST", body: { q, limit: 10 } }) : raw(`${path}/popular`);
        },
        views(id, cursor) {
            return raw(`/users/${u()}/posting-identities/${enc(id)}/profile-view-history${query({ cursor })}`);
        },
        setViews(id, enabled) {
            return raw(`/users/${u()}/posting-identities/${enc(id)}/profile-view-history`, { method: "PUT", body: { enabled } });
        },
        seenViews(id, through) {
            return raw(`/users/${u()}/posting-identities/${enc(id)}/profile-view-history/seen`, { method: "PUT", body: { through } });
        },
        setPrivate(identityId, isPrivate) {
            return updateSetting(identityId, "is_private", isPrivate);
        },
        setShowFollowLists(identityId, show) {
            return updateSetting(identityId, "show_follow_lists", show);
        },
        setCommentsFrom(identityId, commentsFrom) {
            return updateSetting(identityId, "comments_from", commentsFrom);
        },
        messagesFrom(identityId) {
            return raw(`/users/${u()}/posting-identities/${enc(identityId)}/messages`);
        },
        setMessagesFrom(identityId, messagesFrom) {
            return raw(`/users/${u()}/posting-identities/${enc(identityId)}/messages`, { method: "PUT", body: { messages_from: messagesFrom } });
        },
        blockedWords(identityId) {
            return raw(`/users/${u()}/posting-identities/${enc(identityId)}/blocked-words`);
        },
        setBlockedWords(identityId, words) {
            return raw(`/users/${u()}/posting-identities/${enc(identityId)}/blocked-words`, { method: "PUT", body: { words } });
        },
        friendSuggestions(identityId, cursor) {
            return raw(`/users/${u()}/for-you-friend-suggestions${query({ identity_id: identityId, cursor })}`);
        },
        friendSuggestionConsent(identityId) {
            return raw(`/users/${u()}/posting-identities/${enc(identityId)}/friend-suggestion-consent`);
        },
        setFriendSuggestionConsent(identityId, enabled) {
            return raw(`/users/${u()}/posting-identities/${enc(identityId)}/friend-suggestion-consent`, { method: "PUT", body: { enabled } });
        },
        /** multipart `file` (a canvas JPEG: no metadata), as uploadPostingIdentityAvatar. */
        uploadAvatar(identityId, jpeg, { onlyIfAbsent = false } = {}) {
            const form = new FormData();
            form.append("file", jpeg, "avatar.jpg");
            return raw(`/users/${u()}/posting-identities/${enc(identityId)}/avatar${onlyIfAbsent ? "?only_if_absent=true" : ""}`, { method: "POST", body: form });
        },
        /** Public list photos must go through the viewer-authorized public route. */
        async avatar(identityId, { publicProfile = false, signal } = {}) {
            const path = `/users/${u()}/posting-identities/${enc(identityId)}/${publicProfile ? "public/" : ""}avatar?variant=thumb`;
            if (isDemo()) {
                const answer = await raw(path);
                return answer?.url || null;
            }
            const api = getAPI();
            const headers = { Accept: "image/*" };
            const version = clientVersion();
            if (version) headers["X-Client-Version"] = version;
            if (api.token) headers.Authorization = `Bearer ${api.token}`;
            const response = await fetch(`${api.baseURL}${path}`, { credentials: "include", headers, cache: "no-store", signal });
            if (response.status === 404) return null;
            if (!response.ok) throw Object.assign(new Error("avatar"), { status: response.status });
            return URL.createObjectURL(await response.blob());
        },
        /** Someone else's Followers or Following (`.../public/followers|following`). */
        publicFollowPage(identityId, list, { cursor = null, sort = "default", search = null } = {}) {
            return raw(`/users/${u()}/posting-identities/${enc(identityId)}/public/${list}${query({ limit: 30, cursor, sort, q: search })}`);
        },
        /** One of your profiles' Followers or Following. */
        ownFollowPage(identityId, list, { cursor = null, sort = null, search = null } = {}) {
            return raw(`/users/${u()}/posting-identities/${enc(identityId)}/${list}${query({ limit: 30, cursor, sort, q: search })}`);
        },
        /** As from search: `public/follow` with your selected profile. */
        follow(identityId, followerIdentityId) {
            return raw(`/users/${u()}/posting-identities/${enc(identityId)}/public/follow`, { method: "PUT", body: { follower_identity_id: followerIdentityId } });
        },
        unfollow(identityId, followerIdentityId) {
            return raw(`/users/${u()}/posting-identities/${enc(identityId)}/unfollow`, { method: "POST", body: { follower_identity_id: followerIdentityId } });
        },
        removeFollower(identityId, followerId) {
            return raw(`/users/${u()}/posting-identities/${enc(identityId)}/followers/${enc(followerId)}`, { method: "DELETE" })
                .catch((error) => { if (error?.status === 404) return null; throw error; });
        },
        /** A private profile's follow requests (`{requests, next_cursor}`). */
        followRequests(identityId, { cursor = null } = {}) {
            return raw(`/users/${u()}/posting-identities/${enc(identityId)}/follow-requests${query({ cursor })}`);
        },
        approveRequest(identityId, requesterId) {
            return raw(`/users/${u()}/posting-identities/${enc(identityId)}/follow-requests/${enc(requesterId)}/approve`, { method: "POST" });
        },
        removeRequest(identityId, requesterId) {
            return raw(`/users/${u()}/posting-identities/${enc(identityId)}/follow-requests/${enc(requesterId)}`, { method: "DELETE" });
        },
        /** Your profile's own grid: Posts, or (`tab: "reposts"`) its Reposts. */
        ownPosts(identityId, { cursor = null, tab = null } = {}) {
            return raw(`/users/${u()}/posting-identities/${enc(identityId)}/posts${query({ tab, cursor })}`);
        },
        /** What this profile liked (`/liked-posts?identity_id=`). */
        likedPosts(identityId, { cursor = null } = {}) {
            return raw(`/users/${u()}/liked-posts${query({ identity_id: identityId, cursor })}`);
        },
        /** The account's saved posts: Reposts on a server before public reposts. */
        savedPosts({ cursor = null } = {}) {
            return raw(`/users/${u()}/saved-posts${query({ cursor })}`);
        },
        /** What deleting it removes, and the Manage cards' counts (`{posts, followers, following, likes}`). */
        stats(identityId) {
            return raw(`/users/${u()}/posting-identities/${enc(identityId)}/delete-impact`);
        },
        deleteProfile(identityId) {
            return raw(`/users/${u()}/posting-identities/${enc(identityId)}`, { method: "DELETE" });
        },
        /** Blocked For You profiles (`{blocks: [{id, shown_username}], next_cursor}`). */
        blocks({ cursor = null } = {}) {
            return raw(`/users/${u()}/posting-identity-blocks${query({ cursor })}`);
        },
        unblock(blockId) {
            return raw(`/users/${u()}/posting-identity-blocks/${enc(blockId)}`, { method: "DELETE" });
        },
        block(identityId) {
            return raw(`/users/${u()}/posting-identities/${enc(identityId)}/public/block`, { method: "PUT" });
        },
    };
}
