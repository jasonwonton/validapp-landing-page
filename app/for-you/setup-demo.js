// The localhost demo's answers for For You profile setup, the follow lists
// and Edit profile (demo.js hands it these routes first). Never part of
// production: only the demo backend imports it.
//
// `?fysetup=` picks a case: taken (the handle is taken), lost (the first
// create's answer is lost, then Retry finds it), photofail (every photo
// upload fails), many (two profiles, none chosen: the chooser), nolists
// (their lists are private), age (under 13: 403 for_you_profile_age),
// private (your profile is private: it has follow requests), nocounts (a
// profile's counts can't be read), nodelete (deleting is refused).

const FIXTURES = "/tests/fixtures/for-you";
export const NOT_MINE = Symbol("not a setup route");

const error = (status, detail, message = detail?.message || "Request failed") => Object.assign(new Error(message), { status, detail });

function people(prefix, count, { offset = 0 } = {}) {
    const names = ["ava.r", "noahplays", "zoe", "eli.k", "mia_b", "sam", "kai", "ivy", "leo.x", "nina", "omar", "pia"];
    return Array.from({ length: count }, (_, index) => {
        const n = index + offset;
        return {
            id: `${prefix}-${String(n).padStart(4, "0")}`,
            username: `${names[n % names.length]}${n >= names.length ? n : ""}`,
            bio: n % 3 === 0 ? "Skate, snacks, sunsets." : null,
            has_avatar: n % 2 === 0,
            avatar_url: n % 2 === 0 ? `${FIXTURES}/photo${(n % 6) + 1}.jpg` : null,
            avatar_request_headers: {},
            is_mutual: n % 4 === 1,
            is_following: n % 5 === 2,
            is_requested: n === 7,
            is_private: n % 6 === 4,
            new_posts: n === 1 ? 3 : n === 2 ? 12 : 0,
            known_as: n === 0 ? "friend" : n === 1 ? "follows_you" : null,
            is_self: false,
            creator_badge: n === 3,
        };
    });
}

function ownPosts(kind, count, identityId) {
    return Array.from({ length: count }, (_, index) => ({
        id: `${kind}-${String(identityId).slice(-4)}-${index}`, kind: "carousel", caption: "", hashtags: [], caption_mentions: [],
        created_at: new Date(Date.now() - index * 3_600_000).toISOString(),
        owner: { user_id: identityId, identity_kind: "alt", username: "jules.fy", has_avatar: false, is_mine: kind === "p", follow: null },
        media: [{ url: `${FIXTURES}/photo${(index % 6) + 1}.jpg`, thumbnail_url: `${FIXTURES}/photo${(index % 6) + 1}.jpg`, content_type: "image/jpeg", width: 720, height: 960, variants: [], request_headers: {} }],
        counts: { views: 100 + index, likes: index, comments: 0, shares: 0, tries: 0, saves: Number(kind === "r" || kind === "s") }, liked_by_me: kind === "l", saved_by_me: kind === "r" || kind === "s",
        feed_source: "global", liked_by_friends: [], liked_by_friends_count: 0, recommendation: null, music_credit: null, sound: null,
    }));
}

/** What post-demo.js was given for a profile, once posting has started there. */
let postDemoPosts = null;
export const usePostDemo = (posts) => { postDemoPosts = posts; };

export function createSetupDemo({ params, getSelection, setSelection, owns }) {
    const mode = params.get("fysetup") || "";
    const identities = mode === "many"
        ? [
            { id: "d4000000-0000-4000-8000-000000000011", username: "jules.draws", bio: "Sketches", slot: 0, has_avatar: true, is_private: false, private_locked: false, show_follow_lists: true, follow_lists_available: true },
            { id: "d4000000-0000-4000-8000-000000000012", username: "jules.plays", bio: "", slot: 1, has_avatar: false, is_private: false, private_locked: false, show_follow_lists: true, follow_lists_available: true },
        ]
        : getSelection().identity_id ? [{ id: getSelection().identity_id, username: "jules.fy", bio: "Hi", slot: 0, has_avatar: true, is_private: false, private_locked: false, show_follow_lists: true, follow_lists_available: true, profile_views_7d: 12, profile_view_history_available: false }] : [];
    // ?fysetup=two (or five): your profile and others, one of them For You's.
    if ((mode === "two" || mode === "five") && identities.length) {
        const more = mode === "two" ? 1 : 4;
        for (let n = 1; n <= more; n += 1) identities.push({ id: `d4000000-0000-4000-8000-0000000000${20 + n}`, username: ["jules.plays", "jules.cooks", "jules.runs", "jules.reads"][n - 1], bio: "", slot: n, has_avatar: false, is_private: false, private_locked: false, show_follow_lists: true, follow_lists_available: true });
    }
    if (mode === "auto" && identities[0]) Object.assign(identities[0], { username: "user4829103746", auto_named: true });
    const tools = mode === "tools" && identities[0];
    let tracking = true, cleared = false;
    if (tools) Object.assign(tools, { profile_view_history_available: true, favorite_song_available: true });
    const songs = [
        { track_id: "1234567890123456789012", title: "Moonlight", artist: "Mira", provider: "spotify" },
        { track_id: "2234567890123456789012", title: "Watercolors", artist: "Daybreak", provider: "spotify" },
    ];
    const requests = new Map();
    const blocks = [{ id: "b1", shown_username: "not.nice" }, { id: "b2", shown_username: "spam.acct" }];
    const uploads = [];
    const messages = new Map();
    const words = new Map();
    const privacyMode = params.get("fyprivacy");
    for (const profile of identities) profile.comments_from = "everyone";
    let lostOnce = mode === "lost";
    const consent = new Map();
    const requestsList = people("q", 3, { offset: 6 }).map((row) => ({ ...row, requested_at: new Date().toISOString() }));
    if (mode === "private") for (const item of identities) item.is_private = true;
    for (const item of identities) item.allowed_post_audiences = item.is_private ? ["followers", "only_me"] : ["everyone", "followers", "only_me"];
    const followers = people("f", 45);
    const following = people("g", 8, { offset: 4 });

    function page(list, url) {
        const query = (url.searchParams.get("q") || "").toLowerCase();
        const sort = url.searchParams.get("sort") || "default";
        let rows = list.filter((row) => !query || row.username.startsWith(query));
        if (sort === "oldest") rows = [...rows].reverse();
        if (sort === "default") rows = [...rows].sort((a, b) => Number(Boolean(b.known_as)) - Number(Boolean(a.known_as)));
        const start = Number(url.searchParams.get("cursor") || 0);
        const size = Number(url.searchParams.get("limit") || 30);
        return { rows: rows.slice(start, start + size).map((row) => ({ ...row })), next: start + size < rows.length ? String(start + size) : null };
    }

    async function request(p, url, { method, body }) {
        let match;
        if (tools && p.includes("/for-you-favorite-song/")) {
            return { songs: body?.q ? songs.filter(song => song.title.toLowerCase().includes(body.q.toLowerCase())) : songs.slice(1) };
        }
        if (tools && p.includes(`/posting-identities/${tools.id}/profile-view-history`)) {
            if (p.endsWith("/seen")) return { ok: true };
            if (method === "PUT") {
                tracking = body.enabled;
                if (!tracking) cleared = true;
                return { enabled: tracking };
            }
            if (!tracking || cleared) return { enabled: tracking, viewers: [] };
            const more = url.searchParams.has("cursor");
            const seen = "2026-12-22T16:00:00Z";
            const viewers = Array.from({ length: more ? 2 : 30 }, (_, i) => {
                const n = i + (more ? 29 : 0);
                return { id: "viewer-" + n, username: ["maya.makes", "leo_on_keys", "sunny.days"][n] || "friend." + n,
                    viewed_at: new Date(Date.parse(seen) - n * 3600000).toISOString() };
            });
            return { enabled: true, viewers, next_cursor: more ? null : "next", seen_through: more ? null : seen, has_new_views: !more };
        }
        if (p.endsWith("/for-you-profile-selection") && method === "PUT" && params.get("fyswitch") === "fail") {
            throw error(503, "Try again.");
        }
        if (p.endsWith("/for-you-profile-selection") && method === "PUT") {
            if (!identities.some((item) => item.id === body?.identity_id)) throw error(404, { code: "posting_identity_not_found", message: "Not found" });
            setSelection({ identity_id: body.identity_id, for_you_mode: "profile", for_you_mode_reason: null });
            if (params.get("fyswitch") === "lost") throw error(503, "Lost response");
            return { ...getSelection() };
        }
        if (p.endsWith("/for-you-profiles/auto")) throw new Error("the web never auto-creates a For You profile");
        if (p.endsWith("/posting-identities") && method === "GET") return identities.map((item) => ({ ...item }));
        if (p.endsWith("/posting-identities") && method === "POST") {
            if (mode === "age") throw error(403, { code: "for_you_profile_age", message: "For You profiles are for 13 and up." });
            const previous = requests.get(body.client_request_id);
            if (previous) return { ...previous };
            if (mode === "taken" && body.username !== "jules.new") throw error(409, { code: "username_taken", message: "That username is already taken." });
            if (identities.length >= 5) throw error(409, { code: "limit_reached", message: "You can have up to five alts." });
            const identity = {
                id: `d4000000-0000-4000-8000-${String(100 + identities.length).padStart(12, "0")}`,
                username: body.username, bio: body.bio, slot: identities.length, has_avatar: false,
                is_private: false, private_locked: false, show_follow_lists: true, follow_lists_available: true, comments_from: "everyone",
            };
            identities.push(identity);
            requests.set(body.client_request_id, identity);
            if (lostOnce) {
                lostOnce = false;
                throw error(0, null, "The network connection was lost.");
            }
            return { ...identity };
        }
        if ((match = p.match(/\/posting-identities\/([^/]+)\/avatar$/)) && owns(match[1], identities)) {
            const identity = identities.find((item) => item.id === match[1]);
            if (method === "POST") {
                const file = body?.get?.("file");
                uploads.push({ identityId: match[1], onlyIfAbsent: url.searchParams.get("only_if_absent") === "true", type: file?.type || null, size: file?.size || 0 });
                if (mode === "photofail") throw error(503, "Couldn't save this photo. Try again.");
                identity.has_avatar = true;
                identity.photo = file ? URL.createObjectURL(file) : null;
                return null;
            }
            if (!identity?.has_avatar) throw error(404, "Not found");
            return { url: identity.photo || `${FIXTURES}/photo2.jpg` };
        }
        if ((match = p.match(/\/posting-identities\/([^/]+)\/delete-impact$/)) && owns(match[1], identities)) {
            if (mode === "nocounts") throw error(503, "Try again.");
            return { posts: 12 + (postDemoPosts?.(match[1], { counting: true }).length || 0), followers: 40, following: 8, likes: 1204 };
        }
        if ((match = p.match(/\/posting-identities\/([^/]+)$/)) && method === "DELETE") {
            const index = identities.findIndex((item) => item.id === match[1]);
            if (index < 0) throw error(404, { code: "posting_identity_not_found", message: "Not found" });
            if (mode === "nodelete") throw error(403, { code: "for_you_profile_parent_off", message: "Off" });
            identities.splice(index, 1);
            if (getSelection().identity_id === match[1]) setSelection({ identity_id: null, for_you_mode: "profile", for_you_mode_reason: null });
            return null;
        }
        if (p.endsWith("/posting-identity-blocks") && method === "GET") {
            return { blocks: blocks.map((block) => ({ ...block })), next_cursor: null };
        }
        if ((match = p.match(/\/posting-identity-blocks\/([^/]+)$/)) && method === "DELETE") {
            const index = blocks.findIndex((block) => block.id === match[1]);
            if (index >= 0) blocks.splice(index, 1);
            return null;
        }
        if ((match = p.match(/\/posting-identities\/([^/]+)\/follow-requests$/)) && owns(match[1], identities)) {
            // ?fyreqmore=1: there is a second page, and reading it fails.
            if (params.get("fyreqmore") === "1") {
                if (url.searchParams.get("cursor")) throw error(503, "Try again.");
                return { requests: requestsList.map((row) => ({ ...row })), next_cursor: "p2" };
            }
            return { requests: requestsList.map((row) => ({ ...row })), next_cursor: null };
        }
        if ((match = p.match(/\/posting-identities\/([^/]+)\/follow-requests\/([^/]+)(\/approve)?$/)) && owns(match[1], identities)) {
            const index = requestsList.findIndex((row) => row.id === match[2]);
            if (index < 0) throw error(404, "Not found");
            const [row] = requestsList.splice(index, 1);
            if (match[3]) followers.unshift({ ...row, is_mutual: false });
            return null;
        }
        // Your own grids: Posts (and Reposts), Liked, and saved posts.
        if ((match = p.match(/\/posting-identities\/([^/]+)\/posts$/)) && owns(match[1], identities) && method === "GET") {
            const tab = url.searchParams.get("tab") || "posts";
            if (tab === "reposts") return { posts: ownPosts("r", 4, match[1]), next_cursor: null, private_repost_ids: [`r-${match[1].slice(-4)}-1`] };
            const made = (postDemoPosts?.(match[1]) || []).map((post) => ({ ...ownPosts("p", 1, match[1])[0], ...post }));
            return { posts: [...made, ...(mode === "noposts" ? [] : ownPosts("p", 5, match[1]))], next_cursor: null };
        }
        if (p.endsWith("/liked-posts")) return { posts: ownPosts("l", 3, url.searchParams.get("identity_id") || "x"), next_cursor: null };
        if (p.endsWith("/saved-posts")) return { posts: ownPosts("s", 2, "x"), next_cursor: null };
        // Your own profile, opened from your post (?fysetup=mine).
        if ((match = p.match(/\/posting-identities\/([^/]+)\/(?:from-post\/[^/]+|public)(\/posts)?$/)) && owns(match[1], identities)) {
            const identity = identities.find((item) => item.id === match[1]);
            if (match[2]) return { posts: [], next_cursor: null };
            return {
                id: identity.id, username: identity.username, bio: identity.bio, favorite_song: identity.favorite_song, bio_mentions: [], followers: 45, following: 8, likes: 120, posts: 1,
                is_following: false, is_mutual_follow: false, follows_you: false, can_follow: false, is_private: identity.is_private, can_view_posts: true,
                requested: false, has_avatar: true, avatar_url: `${FIXTURES}/photo2.jpg`, avatar_request_headers: {}, creator_badge: false,
            };
        }
        if ((match = p.match(/\/posting-identities\/([^/]+)\/(messages|blocked-words)$/))) {
            const [, id, setting] = match;
            if (!identities.some(profile => profile.id === id)) throw error(404);
            if (setting === "messages") {
                if (method === "PUT") {
                    messages.set(id, body.messages_from);
                    if (privacyMode === "lost") throw error(503);
                }
                return { messages_from: messages.get(id) || "mutuals" };
            }
            if (privacyMode === "old") throw error(404);
            if (method === "PUT") {
                if (privacyMode === "lost") throw error(503);
                words.set(id, body.words);
            }
            return { words: words.get(id) || [], limit: 50, max_chars: 40 };
        }
        if ((match = p.match(/\/posting-identities\/([^/]+)\/friend-suggestion-consent$/))) {
            if (privacyMode === "ask-unknown") return {};
            if (method === "PUT") {
                if (privacyMode === "ask-fail") throw error(503);
                consent.set(match[1], Boolean(body?.enabled));
                if (privacyMode === "ask-lost") throw error(503);
            }
            if (privacyMode?.startsWith("ask")) return { enabled: consent.get(match[1]) ?? false };
            return { enabled: consent.get(match[1]) ?? match[1] === identities[0]?.id };
        }
        if ((match = p.match(/\/posting-identities\/([^/]+)$/)) && method === "PUT") {
            const identity = identities.find((item) => item.id === match[1]);
            if (!identity) throw error(404, "Not found");
            if (body.username !== undefined) {
                if (mode === "taken" && body.username !== identity.username) throw error(409, { code: "username_taken", message: "That username is already taken." });
                if (body.username !== identity.username) identity.auto_named = false;
                Object.assign(identity, { username: body.username, bio: body.bio });
            }
            if (tools && body.favorite_song_track_id !== undefined) {
                identity.favorite_song = songs.find(row => row.track_id === body.favorite_song_track_id) || null;
            }
            if (body.comments_from !== undefined) identity.comments_from = body.comments_from;
            if (body.is_private !== undefined) identity.is_private = body.is_private;
            if (body.show_follow_lists !== undefined) identity.show_follow_lists = body.show_follow_lists;
            if (privacyMode === "lostedit" && !body.username) throw error(503, "Lost response");
            return { ...identity };
        }
        if ((match = p.match(/\/posting-identities\/([^/]+)\/public\/(followers|following)$/))) {
            if (mode === "nolists") throw error(403, { code: "for_you_follow_lists_hidden", message: "Hidden" });
            const { rows, next } = page(match[2] === "followers" ? followers : following, url);
            const result = { [match[2]]: rows, next_cursor: next };
            if (match[2] === "followers" && !url.searchParams.get("cursor")) Object.assign(result, { known_preview: ["ava.r", "noahplays"], known_count: 5 });
            return result;
        }
        if ((match = p.match(/\/posting-identities\/([^/]+)\/(followers|following)$/)) && owns(match[1], identities)) {
            const { rows, next } = page(match[2] === "followers" ? followers : following, url);
            return { [match[2]]: rows.map((row) => ({ ...row, known_as: null })), next_cursor: next };
        }
        if ((match = p.match(/\/posting-identities\/([^/]+)\/followers\/([^/]+)$/)) && method === "DELETE") {
            const index = followers.findIndex((row) => row.id === match[2]);
            if (index >= 0) followers.splice(index, 1);
            return null;
        }
        if ((match = p.match(/\/posting-identities\/([^/]+)\/public\/follow$/)) && [...followers, ...following].some((row) => row.id === match[1])) {
            if (!getSelection().identity_id && !owns(body?.follower_identity_id, identities)) throw error(403, { code: "for_you_profile_required" });
            const row = [...followers, ...following].find((item) => item.id === match[1]);
            const requested = row.is_private;
            for (const list of [followers, following]) for (const item of list) if (item.id === row.id) Object.assign(item, { is_following: !requested, is_requested: requested, is_mutual: !requested || item.is_mutual });
            return { following: !requested, requested };
        }
        if ((match = p.match(/\/posting-identities\/([^/]+)\/unfollow$/)) && [...followers, ...following].some((row) => row.id === match[1])) {
            for (const list of [followers, following]) for (const item of list) if (item.id === match[1]) Object.assign(item, { is_following: false, is_requested: false });
            return { following: false, requested: false };
        }
        return NOT_MINE;
    }

    return { request, uploads: () => uploads.slice(), identities: () => identities.map((item) => ({ ...item })) };
}
