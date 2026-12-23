// Parent access on the localhost demo (?demo=1), with made-up people and no
// server, both sides:
//
//   the child's Privacy → Parent access   ?parent=link (default for Jules),
//       linked, waiting, under13 (a permission and no link), off
//   the parent's sign-in                  any number, code 123456. By its
//       last digits: 0101 has no linked child, 0118 a child who is 18 now,
//       0113 one under-13 child, 0100 one teen, 0190 no children left;
//       0150 one teen and a child who turned 18, anything else two children
//   the parent view                       ?parent=asks: the teen asked to
//       unlink; ?parentfail=chats,feed,profile,
//       save,report,children,expired  makes those answers fail
//
// The shapes and refusals are the server's (six7 app/api/parent_approval.py).

import { demoError } from "../feature-request.js";

const params = () => new URLSearchParams(globalThis.location?.search || "");
const failing = (name) => (params().get("parentfail") || "").split(",").includes(name);
const ago = (hours) => new Date(Date.now() - hours * 3_600_000).toISOString();
const clone = (value) => structuredClone(value);
export const DEMO_CODE = "123456";

function codeSession(phone) {
    return {
        phone_number: phone, status: "pending", attempts_remaining: 4, can_resend: false,
        resend_available_at: new Date(Date.now() + (Number(params().get("resend")) || 30) * 1000).toISOString(),
    };
}

function checkCode(state, code) {
    if (state.checks >= 5) throw demoError(429, "Too many verification attempts. Request a new code to continue.");
    if (code !== DEMO_CODE) {
        state.checks += 1;
        throw demoError(400, "Invalid or expired verification code.");
    }
    state.checks = 0;
}

// The child’s side -------------------------------------------------------------

const links = new WeakMap();
const NOTHING = { permission_status: null, monitoring: false, can_link: false, can_unlink: false, phone_last4: null, parent_scope: "contacts", unlink_requested: false, parent_link_kind: null };
const LINKED = { ...NOTHING, monitoring: true, can_unlink: true, phone_last4: "0182", parent_link_kind: "profile" };

function linkState(api) {
    if (!links.has(api)) {
        const kind = params().get("parent");
        links.set(api, {
            checks: 0,
            status: clone({
                linked: LINKED, waiting: { ...LINKED, unlink_requested: true }, off: NOTHING,
                under13: { ...NOTHING, permission_status: "approved", parent_scope: "full" },
            }[kind] || { ...NOTHING, can_link: true }),
        });
    }
    return links.get(api);
}

/** DemoAPI.request's answers for the child's routes. */
export async function demoLinkRequest(api, path, options = {}) {
    const state = linkState(api);
    const body = JSON.parse(options.body || "{}");
    const method = options.method || "GET";
    if (path === "/parent-approvals/my-status") return clone(state.status);
    if (path === "/parent-links/phone/request") {
        if (body.phone_number.endsWith("0123")) throw demoError(400, "Use your parent’s number, not yours.");
        state.checks = 0;
        return codeSession(body.phone_number);
    }
    if (path === "/parent-links/phone/confirm") {
        if (!body.monitoring_acknowledged) throw demoError(422, "Enter the code and tick the box to continue.");
        checkCode(state, body.code);
        state.status = { ...LINKED, phone_last4: body.phone_number.slice(-4) };
        // The server's link holds Add me and Message me at School & contacts.
        const privacy = api.privacyState();
        Object.assign(privacy.friendReach, { school_contacts_only: true, locked_by_parent: true });
        Object.assign(privacy.messageRequests, { from_anyone: false, audience: "school_contacts", locked_by_parent: true });
        return clone(state.status);
    }
    if (path === "/parent-links/unlink-request") {
        if (failing("ask")) throw demoError(503, "");
        state.status.unlink_requested = method === "POST";
        return clone(state.status);
    }
    throw demoError(404, "Not Found");
}

// The parent’s side ------------------------------------------------------------

const id = (n) => `6b1e2a9c-0000-4000-8000-${String(n).padStart(12, "0")}`;
const PHOTOS = "/tests/fixtures/for-you";

const MAYA = {
    user_id: id(1), first_name: "Maya", last_name: "Cruz", username: "mayac", grade: "Sophomore", school_name: "Lincoln High School",
    permission_status: "linked", profile_picture_url: null, scope: "contacts",
    school_contacts_only: true, message_requests_from_anyone: false, messages_friends_only: false, content_audience: "school_contacts",
    comment_audience: "everyone", username_discovery: "known", for_you_profiles_enabled: true, for_you_profiles_private_locked: true,
    for_you_feed_enabled: true, for_you_feed_locked: false, for_you_feed_child_off: false, in_polls: true, activity_status_enabled: true,
    unlink_requested: false, can_unlink: true,
};
const LEO = {
    user_id: id(2), first_name: "Leo", last_name: "Cruz", username: "leoc", grade: "6th Grade", school_name: "Lincoln Middle School",
    permission_status: "approved", profile_picture_url: null, scope: "full",
    school_contacts_only: true, message_requests_from_anyone: false, messages_friends_only: false, content_audience: "school_contacts",
    comment_audience: "everyone", username_discovery: null, for_you_profiles_enabled: null, for_you_profiles_private_locked: null,
    for_you_feed_enabled: true, for_you_feed_locked: false, for_you_feed_child_off: false, in_polls: true, activity_status_enabled: true,
    unlink_requested: false, can_unlink: false,
};

const say = (room, lines) => lines.map(([sender, body], index) => ({ id: id(room * 1000 + index), sender, body, sequence: index + 1 }));
const LONG_ROOM = Array.from({ length: 62 }, (_, index) => [["Priya", "Maya", "Sam"][index % 3], `Lap ${index + 1} done`]);

function people() {
    return {
        [MAYA.user_id]: {
            profile: { bio: "Drums, soccer, too many playlists", friends_count: 62 },
            rooms: [
                { id: id(11), name: "Ava", messages: say(11, [["Ava", "did you finish the math worksheet?"], ["Maya", "almost, number 7 is so hard"], ["Ava", "lol did you see the science fair poster"], ["Maya", "YES it’s so good <3"]]) },
                { id: id(12), name: "Soccer carpool", messages: say(12, LONG_ROOM) },
                { id: id(13), name: "Jordan", messages: [] },
            ],
            forYouRooms: [{ id: id(21), name: "@afterclass", identity_id: id(31), identity_username: "maya.drums", peer_identity_id: id(32), peer_username: "afterclass",
                messages: say(21, [["@afterclass", "that fill at 0:12 is unreal"], ["@maya.drums", "took me like 40 tries"]]) }],
            identities: [{ id: id(31), username: "maya.drums", bio: "one drum fill a day", followers: 1, following: 3, posts: 4, has_avatar: true }],
        },
        [LEO.user_id]: {
            profile: { bio: "", friends_count: 1 }, forYouRooms: [], identities: [],
            rooms: [{ id: id(14), name: "Ben", messages: say(14, [["Ben", "minecraft later?"], ["Leo", "after dinner"]]) }],
        },
    };
}

const card = (card_id, question, recipient, extra = {}) => ({
    item_type: "school_activity", question_answer_id: card_id, question_id: card_id, question_text: question, voted_for_name: recipient,
    voted_for_profile_picture_url: null, voter_gender: "female", voter_grade: "Sophomore", timestamp: ago(1), reaction_count: 0, reaction_summary: {},
    comment_count: 0, current_user_voted: false, is_nomination: false, can_react: false, ...extra,
});

function feedFor(child, scope) {
    const name = `${child.first_name} ${child.last_name}`;
    if (scope === "personal") {
        if (child.user_id === LEO.user_id) return [];
        return [
            card(42, "Most likely to be famous", name, { item_type: "received_vote", voter_gender: "male", timestamp: ago(3), reaction_count: 4, reaction_summary: { fire: 3, funny: 1 } }),
            card(44, "Nicest to everyone", name, { item_type: "received_vote", timestamp: ago(20), reaction_count: 1, reaction_summary: { love: 1 } }),
            card(46, "Best smile", name, { item_type: "received_vote", voter_grade: null, timestamp: ago(30), is_nomination: true }),
        ];
    }
    return [
        card(41, "Best laugh", "Sam Lee", { reaction_count: 2, reaction_summary: { love: 2 } }),
        card(42, "Most likely to be famous", name, { voter_gender: "male", timestamp: ago(3), reaction_count: 4, reaction_summary: { fire: 3, funny: 1 } }),
        card(43, "Best at drawing", "Ava Kim", { timestamp: ago(5), current_user_voted: true }),
        card(45, "Would win a dance battle", "Jordan Park", { voter_gender: "male", voter_grade: null, timestamp: ago(9), is_nomination: true }),
        ...Array.from({ length: 26 }, (_, index) => card(100 - index, `Best study buddy, round ${index + 1}`, "Priya Shah", { timestamp: ago(24 + index) })),
    ];
}

const photo = (name) => ({ url: `${PHOTOS}/${name}.jpg`, thumbnail_url: `${PHOTOS}/${name}.jpg`, content_type: "image/jpeg", width: 720, height: 960, variants: [], request_headers: {} });
const clip = (name) => ({ url: `${PHOTOS}/${name}-720.mp4`, thumbnail_url: `${PHOTOS}/${name}-poster.jpg`, content_type: "video/mp4", width: 720, height: 1280, duration_ms: 4000, variants: [], request_headers: {} });
const post = (n, media, extra = {}) => ({ id: id(500 + n), kind: media[0].content_type.startsWith("video") ? "video" : "carousel", caption: "", audience: "followers", media, counts: { views: 0, likes: 0 }, pinned: false, liked_by_me: false, saved_by_me: false, ...extra });
const POSTS = () => [
    post(1, [clip("clip1")], { caption: "day 12: the fill from practice", counts: { views: 1240, likes: 87 }, pinned: true }),
    post(2, [photo("photo1"), photo("photo2")], { caption: "new sticks", audience: "everyone", counts: { views: 312, likes: 27 } }),
    post(3, [photo("photo3")], { audience: "only_me", counts: { views: 1, likes: 0 } }),
    post(4, [clip("clip2")], { caption: "slow version", counts: { views: 96, likes: 11 } }),
];

/** The parent's requests, answered as the server does. */
export function createParentDemo() {
    const sessions = new Map();
    const data = people();
    const pending = { checks: 0 };
    const reports = [];

    function childrenFor(phone) {
        const maya = { ...clone(MAYA), unlink_requested: params().get("parent") === "asks" };
        if (phone.endsWith("0190")) return [];
        if (phone.endsWith("0113")) return [clone(LEO)];
        if (phone.endsWith("0100") || phone.endsWith("0150")) return [maya];
        return [maya, clone(LEO)];
    }

    function open(token) {
        if (failing("expired")) throw demoError(403, "Parent session expired. Please log in again.");
        // A reload keeps the tab's token; the demo's own memory starts over.
        if (/^parentv1_demo/.test(token || "") && !sessions.has(token)) sessions.set(token, { children: childrenFor(token.slice(-4)), ended: [] });
        const session = sessions.get(token);
        if (!session) throw demoError(403, "Parent session expired. Please log in again.");
        return session;
    }

    function page(messages, before) {
        const rows = messages.filter((message) => before === null || message.sequence < before).slice(-50);
        return { messages: clone(rows).reverse(), next_before: rows.length === 50 && rows[0].sequence > 1 ? rows[0].sequence : null };
    }

    async function request(path, { method = "GET", body = null, token = null } = {}) {
        const url = new URL(path, "https://demo.invalid");
        const parts = url.pathname.split("/").filter(Boolean);
        await new Promise((resolve) => setTimeout(resolve, Number(params().get("parentdelay")) || 0));
        if (url.pathname === "/parent-approvals/policy") return { version: "demo", enabled: params().get("parentsignin") !== "off" };
        if (url.pathname === "/parent-access/request") {
            pending.checks = 0;
            return codeSession(body.phone_number);
        }
        if (url.pathname === "/parent-access/confirm") {
            checkCode(pending, body.code);
            if (body.phone_number.endsWith("0101")) throw demoError(400, "No linked child account for this number");
            if (body.phone_number.endsWith("0118")) throw demoError(403, "Mia is 18 now, so parent view has ended.");
            const access_token = `parentv1_demo-made-up-token-not-a-secret-${body.phone_number.slice(-4)}`;
            sessions.set(access_token, { children: childrenFor(body.phone_number), ended: body.phone_number.endsWith("0150") ? [{ user_id: id(3), first_name: "Mia", reason: "turned_18", message: "Mia is 18 now, so parent view has ended." }] : [] });
            return { access_token };
        }
        if (url.pathname === "/parent-access/logout") {
            sessions.delete(token);
            return { logged_out: true };
        }
        const session = open(token);
        if (url.pathname === "/parent-access/children") {
            if (failing("children")) throw demoError(503, "");
            return { children: clone(session.children), ended_children: clone(session.ended) };
        }
        const [, , childId, route, target, leaf] = parts;
        const child = session.children.find((row) => row.user_id === childId);
        if (!child) throw demoError(403, "This child is not linked to your parent account");
        const own = data[childId];
        if (failing(route)) throw demoError(503, "");
        if (method === "PUT") {
            if (failing("save")) throw demoError(503, "");
            if (route === "friend-reach") return Object.assign(child, body) && { school_contacts_only: body.school_contacts_only };
            if (route === "message-requests") {
                Object.assign(child, { message_requests_from_anyone: body.audience === "everyone", messages_friends_only: body.audience === "friends" });
                return { audience: body.audience, locked: body.audience !== "everyone" };
            }
            if (route === "content-audience" || route === "comment-audience") {
                child[route.replace("-", "_")] = body.audience;
                return { audience: body.audience, locked: body.audience !== "everyone" };
            }
            if (route === "poll-participation") {
                child.in_polls = body.in_polls;
                return { in_polls: body.in_polls };
            }
            if (route === "activity-status") {
                child.activity_status_enabled = body.enabled;
                return { enabled: body.enabled };
            }
            if (route === "for-you-feed") {
                Object.assign(child, { for_you_feed_enabled: body.enabled, for_you_feed_locked: !body.enabled });
                return { enabled: body.enabled, locked: !body.enabled };
            }
            if (route === "username-discovery") {
                child.username_discovery = body.setting;
                return { setting: body.setting, locked: body.setting === "known" };
            }
            if (route === "for-you-profiles") {
                if (typeof body.enabled === "boolean") child.for_you_profiles_enabled = body.enabled;
                if (typeof body.private_locked === "boolean") child.for_you_profiles_private_locked = body.private_locked;
                return { enabled: child.for_you_profiles_enabled, locked: !child.for_you_profiles_enabled, for_you_profiles_private_locked: child.for_you_profiles_private_locked };
            }
        }
        if (route === "unlink" || route === "link") {
            if (route === "unlink" && !child.unlink_requested) throw demoError(400, "They haven't asked to unlink");
            const ends = route === "link" || body.approve;
            if (ends) session.children = session.children.filter((row) => row !== child);
            child.unlink_requested = false;
            return { unlinked: ends };
        }
        if (route === "withdraw") {
            child.permission_status = "withdrawn";
            return { withdrawn: true, deletion_requested: body.request_deletion };
        }
        if (route === "reports") {
            reports.push({ child: childId, ...body });
            return null;
        }
        if (route === "feed") {
            const items = feedFor(child, url.searchParams.get("scope")).sort((left, right) => Date.parse(right.timestamp) - Date.parse(left.timestamp));
            const start = url.searchParams.has("before_id") ? items.findIndex((item) => String(item.question_answer_id) === url.searchParams.get("before_id")) + 1 : 0;
            const shown = items.slice(start, start + 20);
            const last = shown.length === 20 ? shown.at(-1) : null;
            return { items: shown, next_timestamp: last?.timestamp ?? null, next_id: last?.question_answer_id ?? null };
        }
        if (route === "profile") {
            const { user_id, first_name, last_name, username, school_name, grade, profile_picture_url } = child;
            return { user_id, first_name, last_name, username, school_name, grade, profile_picture_url, ...own.profile };
        }
        if (route === "chats" || route === "for-you-chats") {
            const rooms = route === "chats" ? own.rooms : own.forYouRooms;
            if (!target) return { scope: child.scope, chats: rooms.map(({ messages, ...room }) => ({ ...room, preview: messages.at(-1)?.body ?? null })) };
            const room = rooms.find((row) => row.id === target);
            if (!room || leaf !== "messages") throw demoError(403, "Chat not found");
            return page(room.messages, url.searchParams.has("before") ? Number(url.searchParams.get("before")) : null);
        }
        if (route === "for-you-profiles" && !target) return { profiles: clone(own.identities) };
        if (route === "posts" || leaf === "posts") return { posts: childId === MAYA.user_id ? POSTS() : [], next_cursor: null };
        throw demoError(404, "Not Found");
    }

    return {
        request,
        reports,
        async avatar() {
            const response = await fetch(`${PHOTOS}/photo1.jpg`);
            return response.ok ? response.blob() : null;
        },
    };
}
