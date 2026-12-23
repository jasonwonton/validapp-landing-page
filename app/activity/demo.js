// Localhost demo fixtures for the bell (loaded only with ?demo=1 on a local
// host, through app/feature-request.js). Answers the same paths as the
// server, with its shapes (six7 app/models/activity_schemas.py,
// people_schemas.py), and keeps read state across calls.
//
// URL params:
//   ?activity=full     (default) a mixed list over three pages: page 1 holds
//                      every family and shape, page 2 is empty with a cursor,
//                      page 3 has older rows; 5 unread; two new friends
//   ?activity=empty    nothing: no Activity, no friends (the empty state)
//   ?activity=off      activity_log_enabled false: only new-friend rows
//   ?activity=fail     the first page fails (500); friends still show
//   ?activity=read     every row already read, no new friends (no count)
//   ?activity=many     140 unread on the server (the count caps at 99)
//   &activityfriends=0 friends_enabled false (no new-friend rows)
//   &missedvotes=5     unread votes in the summary (the weekly re-prompt;
//                      &reprompt=1&push=default|denied|granted shows it)
//   &activityhold=1    the first first-page request waits until the test
//                      calls window.__validActivityDemo.releaseFirstPage()
//
// What the app posted to /activity/read is kept in
// window.__validActivityDemo.reads (tests assert it); every path asked for
// is in window.__validActivityDemo.requests.

import { demoError } from "../feature-request.js";

function params() {
    return new URLSearchParams(globalThis.location?.search || "");
}

function mode() {
    const value = params().get("activity");
    return ["full", "empty", "off", "fail", "read", "many"].includes(value) ? value : "full";
}

/** The /config keys the bell reads, as this demo state sets them. */
export function demoConfig() {
    return {
        activity_log_enabled: mode() !== "off",
        friends_enabled: params().get("activityfriends") !== "0",
    };
}

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

const PEOPLE = {
    maya: { user_id: "classmate-1", first_name: "Maya", profile_picture_url: "../assets/app/anonymous.webp" },
    noah: { user_id: "classmate-2", first_name: "Noah", profile_picture_url: "../assets/app/lock.webp" },
    ava: { user_id: "classmate-3", first_name: "Ava", profile_picture_url: "../assets/app/pencil-clipboard.webp" },
    // No photo: the face shows the letter.
    eli: { user_id: "classmate-4", first_name: "Eli", profile_picture_url: null },
};

function actor(person) {
    return {
        ...person, username: null, identity_kind: "main", has_avatar: null, avatar_version: null,
        avatar_url: null, avatar_request_headers: null, auto_named: null,
    };
}

const FAMILY = {
    vote_reacted: "reactions", voted_for_reacted: "reactions", vote_upvoted: "reactions", voted_for_upvoted: "reactions",
    poll_commented: "comments", poll_comment_reacted: "reactions", tbh_reacted: "reactions", tbh_commented: "comments",
    tbh_comment_reacted: "reactions", story_tagged: "stories", story_capture: "stories", identity_revealed: "reveals",
    question_submitter_identity_revealed: "reveals", targeted_by_boost: "admirers", target_voted: "boosts",
    aura_gifted: "aura", boost_expired: "boosts", question_approved: "other", camera_filter_ready: "other",
    free_week_reveal: "reveals", plan_invite: "other", plan_accepted: "other", poke: "other", poke_back: "other",
    post_liked: "reactions", post_milestone: "other", profile_followed: "other",
};

let nextId = 500;

function item(kind, ago, { actors = [], count = null, events = 1, anonymous = false, detail = null, text, destination, unread = false, extra = {} }) {
    const at = new Date(Date.now() - ago).toISOString();
    return {
        id: nextId++, kind, family: FAMILY[kind] || "other", text, actors: actors.map(actor),
        actor_count: count ?? actors.length, event_count: events, anonymous, detail, destination,
        profile: null, post_kind: null, thumbnail: null, follow_back: null, follow_back_private: null,
        created_at: at, latest_at: at, unread, ...extra,
    };
}

function fixtures() {
    const { maya, noah, ava, eli } = PEOPLE;
    const pageOne = [
        item("vote_reacted", 2 * MINUTE, { actors: [maya], detail: "fire", unread: true, text: "Maya reacted 🔥 to a vote you're in", destination: { route: "poll", question_answer_id: 9001 } }),
        item("poll_commented", 20 * MINUTE, { actors: [noah, maya], count: 4, events: 6, unread: true, text: "Noah and 3 others commented on a poll you're in · 6 comments", destination: { route: "poll", question_answer_id: 9003, comment_id: "11111111-1111-4111-8111-111111111111" } }),
        item("tbh_reacted", 1 * HOUR, { actors: [noah], detail: "love", unread: true, text: "Noah reacted ❤️ to a TBH you're in", destination: { route: "tbh", tbh_response_id: "tbh-response-1" } }),
        item("vote_upvoted", 2 * HOUR, { anonymous: true, count: 3, events: 3, unread: true, text: "3 people hearted your vote ❤️", destination: { route: "poll", question_answer_id: 9002 } }),
        item("story_capture", 3 * HOUR, { actors: [ava], detail: "screenshot", unread: true, text: "Ava screenshotted your Story", destination: { route: "story_viewers", story_id: "story-jules" } }),
        item("targeted_by_boost", 4 * HOUR, { anonymous: true, count: 1, text: "A secret admirer targeted you 💘", destination: { route: "target_back" } }),
        item("aura_gifted", 5 * HOUR, { text: "Valid gifted you 100 aura 🔥", destination: { route: "profile_aura", amount: 100 } }),
        item("post_liked", 6 * HOUR, { actors: [maya], text: "Maya liked your video ❤️", destination: { route: "post", post_id: "6d1f5c1e-0000-4000-8000-000000000001" }, extra: { post_kind: "video" } }),
        item("poke", 7 * HOUR, { actors: [noah], text: "Noah poked you 👉", destination: { route: "pokes" } }),
        item("sparkle_party", 8 * HOUR, { actors: [ava], text: "Something new happened ✨", destination: { route: "mystery" } }),
        item("voted_for_reacted", 1 * DAY + HOUR, { actors: [eli], text: "Eli reacted to a vote you got", destination: { route: "poll", question_answer_id: 9004 } }),
        item("story_capture", 2 * DAY, { actors: [noah], detail: "screen_capture", text: "Noah screen recorded your Story", destination: { route: "story_viewers", story_id: "story-jules" } }),
        item("story_tagged", 2 * DAY + 3 * HOUR, { actors: [maya], text: "Maya tagged you in their Story", destination: { route: "story", story_id: "story-noah" } }),
        item("identity_revealed", 3 * DAY, { anonymous: true, count: 2, events: 2, text: "2 people revealed your name 👀", destination: { route: "poll", question_answer_id: 9004 } }),
        item("boost_expired", 3 * DAY + 2 * HOUR, { detail: "targeted", text: "Your targeted boost ended", destination: { route: "boost_again", boost_type: "targeted" } }),
        item("question_approved", 4 * DAY, { text: "Your question was approved 🎉", destination: { route: "question_approved", question_id: 42 } }),
        item("target_voted", 5 * DAY, { actors: [ava], text: "Ava voted for you — your boost worked", destination: { route: "inbox", filter: "polls" } }),
        item("tbh_commented", 5 * DAY + 4 * HOUR, { actors: [maya, noah], count: 2, events: 2, text: "Maya and Noah commented on a TBH · 2 comments", destination: { route: "tbh", tbh_response_id: "tbh-response-1", comment_id: "22222222-2222-4222-8222-222222222221" } }),
        item("poll_comment_reacted", 6 * DAY, { actors: [noah, ava], count: 3, events: 3, detail: "funny", text: "Noah and 2 others reacted to your comment", destination: { route: "poll", question_answer_id: 9003, comment_id: "11111111-1111-4111-8111-111111111112" } }),
        item("camera_filter_ready", 9 * DAY, { text: "Disco ball is ready ✨", destination: { route: "camera_filter", filter_id: "filter-1", filter_name: "Disco ball" } }),
        item("free_week_reveal", 12 * DAY, { text: "Your free-week reveal is ready 👀", destination: { route: "free_week_reveal" } }),
        item("vote_reacted", 20 * DAY, { actors: [maya, noah], count: 5, events: 5, detail: "love", text: "Maya and 4 others reacted to a vote you're in", destination: { route: "poll", question_answer_id: 9001 } }),
    ];
    const pageThree = [
        item("tbh_reacted", 30 * DAY, { actors: [ava], detail: "eyes", text: "Ava reacted 👀 to a TBH you're in", destination: { route: "tbh", tbh_response_id: "tbh-response-1" } }),
        item("plan_accepted", 31 * DAY, { actors: [noah], text: "Noah said yes to hanging out 🎉", destination: { route: "plan", plan_id: "plan-1", chat_id: "chat-noah" } }),
        item("profile_followed", 32 * DAY, {
            actors: [], text: "afterclass started following @jules.makes", destination: { route: "for_you_profile", identity_id: "7a7e0000-0000-4000-8000-000000000001" },
            extra: { actors: [{ user_id: "7a7e0000-0000-4000-8000-000000000002", first_name: null, profile_picture_url: null, username: "afterclass", identity_kind: "alt", has_avatar: false, avatar_version: null, avatar_url: null, avatar_request_headers: null, auto_named: false }], actor_count: 1, profile: { id: "7a7e0000-0000-4000-8000-000000000001", username: "jules.makes" } },
        }),
        item("post_milestone", 33 * DAY, { text: "Your video hit 1,000 views 👀", destination: { route: "post", post_id: "6d1f5c1e-0000-4000-8000-000000000002" }, extra: { post_kind: "video" } }),
    ];
    return { pages: [pageOne, [], pageThree] };
}

function friends() {
    const now = Date.now();
    const card = (person, extra) => ({
        name: `${person.first_name} ${person.last_name}`, last_name: person.last_name, school_id: 77, school_name: "Westview High School",
        grade: "Junior", major: null, major_area: null, major_label: null, major_emoji: null, school_email_verified: false,
        source: "request", chat_id: null, ask_link_active: false, ...person, ...extra,
    });
    return [
        card({ user_id: "classmate-5", first_name: "Mateo", last_name: "Lee", username: "mateo", profile_picture_url: "../assets/AppIconV2.png" }, { since: new Date(now - 90 * MINUTE).toISOString(), chat_id: "chat-mateo" }),
        card({ user_id: "classmate-3", first_name: "Ava", last_name: "Patel", username: "avap", profile_picture_url: "../assets/app/pencil-clipboard.webp" }, { since: new Date(now - 2 * DAY - 5 * HOUR).toISOString() }),
        // Older than a week: not on the list.
        card({ user_id: "classmate-1", first_name: "Maya", last_name: "Chen", username: "mayac", profile_picture_url: "../assets/app/anonymous.webp" }, { since: new Date(now - 20 * DAY).toISOString(), chat_id: "chat-friends" }),
    ];
}

export function createDemo() {
    const state = mode();
    const record = (globalThis.__validActivityDemo = { reads: [], requests: [] });
    const { pages } = state === "empty" ? { pages: [[]] } : fixtures();
    if (state === "read") pages.flat().forEach((entry) => { entry.unread = false; });
    const friendList = state === "empty" || state === "read" ? [] : friends();
    const all = () => pages.flat();

    function summary() {
        const unread = all().filter((entry) => entry.unread);
        const enabled = state !== "off";
        const byFamily = Object.fromEntries(["reactions", "comments", "admirers", "reveals", "stories", "boosts", "aura", "other"].map((family) => [family, 0]));
        const byKind = {};
        for (const entry of unread) {
            byFamily[entry.family] = (byFamily[entry.family] || 0) + entry.event_count;
            byKind[entry.kind] = (byKind[entry.kind] || 0) + entry.event_count;
        }
        const activityUnread = enabled ? (state === "many" ? 140 : unread.length) : 0;
        return {
            enabled,
            activity_unread: activityUnread,
            activity_unread_events: enabled ? unread.reduce((sum, entry) => sum + entry.event_count, 0) : 0,
            by_family: byFamily,
            by_kind: enabled ? byKind : {},
            inbox: { votes: Number(params().get("missedvotes")) || 0, tbhs: 0, asks: 0, read_through: null },
            friend_requests: 0,
            badge_total: activityUnread,
            latest_unread_at: unread[0]?.latest_at || null,
        };
    }

    return {
        async request(path, options = {}) {
            const url = new URL(path, "http://demo.local");
            const method = (options.method || "GET").toUpperCase();
            record.requests.push(`${method} ${url.pathname}${url.search}`);
            await new Promise((resolve) => setTimeout(resolve, 120));
            if (/\/activity\/summary$/.test(url.pathname)) return summary();
            if (/\/activity\/read$/.test(url.pathname) && method === "POST") {
                const body = JSON.parse(options.body || "{}");
                record.reads.push(body);
                const through = body.through ? new Date(body.through).getTime() : null;
                const ids = new Set(Array.isArray(body.ids) ? body.ids : []);
                for (const entry of all()) {
                    if (ids.has(entry.id) || (through !== null && new Date(entry.latest_at).getTime() <= through)) entry.unread = false;
                }
                return summary();
            }
            if (/\/activity$/.test(url.pathname)) {
                if (state === "off") return { enabled: false, items: [], next_cursor: null };
                const cursor = url.searchParams.get("cursor");
                if (!cursor && params().get("activityhold") === "1" && !record.held) {
                    record.held = true;
                    await new Promise((resolve) => { record.releaseFirstPage = resolve; });
                }
                if (state === "fail" && !cursor) throw demoError(500, "Internal Server Error");
                const index = cursor ? Number(cursor.replace("page-", "")) - 1 : 0;
                if (!Number.isInteger(index) || index < 0 || index >= pages.length) throw demoError(400, "Invalid cursor");
                return {
                    enabled: true,
                    items: structuredClone(pages[index]),
                    next_cursor: index + 1 < pages.length ? `page-${index + 2}` : null,
                };
            }
            if (/\/friends$/.test(url.pathname)) {
                if (params().get("activityfriends") === "0") throw demoError(404, { code: "friends_unavailable", message: "Friends are not available." });
                return { friends: structuredClone(friendList), total: friendList.length, next_cursor: null };
            }
            throw demoError(404, "Not Found");
        },
    };
}
