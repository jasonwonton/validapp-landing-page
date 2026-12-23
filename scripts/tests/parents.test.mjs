import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import test, { beforeEach } from "node:test";
import vm from "node:vm";

// Parent access (app/parents/): the rules of the child's row and the
// parent's settings, the changes a parent makes, and how the parent's
// session is kept and sent. The pages are in tests/parents.spec.js.

function area() {
    const values = new Map();
    return { getItem: (key) => values.get(key) ?? null, setItem: (key, value) => values.set(key, String(value)), removeItem: (key) => values.delete(key), clear: () => values.clear(), values };
}
globalThis.localStorage = area();
globalThis.sessionStorage = area();
globalThis.window = { location: { origin: "https://validapp.lol" } };
globalThis.document = { querySelector: () => ({ content: "web-v131" }) };

const model = await import("../../app/parents/model.js");
const { createParentSession, PARENT_SESSION_KEY } = await import("../../app/parents/session.js");
const { createParentClient, isStale } = await import("../../app/parents/client.js");
const { createFamily } = await import("../../app/parents/family.js");
const copy = await import("../../app/parents/copy.js");
const { feedVoterLine } = await import("../../app/feed-sender.js");

const TOKEN = `parentv1_${"a1B2-_".repeat(7)}x`;
const TEEN = {
    user_id: "teen", first_name: "Maya", last_name: "Cruz", scope: "contacts", permission_status: "linked", school_contacts_only: true,
    message_requests_from_anyone: false, messages_friends_only: false, content_audience: "friends", comment_audience: "everyone",
    in_polls: true, activity_status_enabled: false, username_discovery: "known", for_you_profiles_enabled: true,
    for_you_profiles_private_locked: false, for_you_feed_enabled: true, for_you_feed_child_off: false, unlink_requested: false, can_unlink: true,
};
const KID = { ...TEEN, user_id: "kid", first_name: "Leo", scope: "full", permission_status: "approved", can_unlink: false, username_discovery: null, for_you_profiles_enabled: null, for_you_profiles_private_locked: null };
const refusal = (status, detail = null) => Object.assign(new Error("x"), { name: "APIError", status, detail });

beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
});

// The child's row -------------------------------------------------------------------

test("Privacy shows Parent access only to accounts the server offers it to", () => {
    const off = { permission_status: null, monitoring: false, can_link: false, can_unlink: false, phone_last4: null, parent_scope: "contacts", unlink_requested: false, parent_link_kind: null };
    assert.equal(model.showsParentAccess(null), false);
    assert.equal(model.showsParentAccess(off), false, "an adult, or everyone while the server's switch is off");
    const canLink = { ...off, can_link: true };
    assert.equal(model.opensLinking(canLink), true);
    assert.equal(model.rowSubtitle(canLink), "Let a parent see your account");
    const linked = { ...off, monitoring: true, can_unlink: true, phone_last4: "0182", parent_link_kind: "profile" };
    assert.equal(model.opensLinking(linked), false);
    assert.equal(model.rowSubtitle(linked), "Linked to ••0182");
    assert.equal(model.rowSubtitle({ ...linked, phone_last4: null }), "Linked to a parent");
    assert.equal(model.rowSubtitle({ ...linked, unlink_requested: true }), "Linked to ••0182 · Unlink requested");
    const permission = { ...off, permission_status: "approved", parent_scope: "full" };
    assert.equal(model.showsParentAccess(permission), true);
    assert.equal(model.rowSubtitle(permission), "Your parent’s permission for your account");
    assert.equal(model.unlinkKeepsPermission({ ...linked, permission_status: "approved" }), true);
    assert.equal(model.unlinkKeepsPermission({ ...linked, permission_status: "approved", parent_link_kind: "approval" }), false);
});

// The parent's settings ----------------------------------------------------------------

test("a 13–17 account's parent has every setting the server sends; an under-13 one only For You", () => {
    const teen = model.privacyLayout(TEEN, { profilesOn: true });
    assert.deepEqual(teen.choices, ["friendReach", "messageRequests", "contentAudience", "commentAudience"]);
    assert.deepEqual(teen.switches, ["pollParticipation", "activityStatus", "forYouFeed"]);
    assert.deepEqual([teen.username, teen.profiles, teen.keepPrivate, teen.about, teen.note], [true, true, true, true, null]);
    const kid = model.privacyLayout(KID, { profilesOn: true });
    assert.deepEqual([kid.choices, kid.switches, kid.username, kid.profiles, kid.about], [[], ["forYouFeed"], false, false, false]);
    // An older server: only the settings whose values it sends, and no scope means none.
    const older = model.privacyLayout({ user_id: "t", first_name: "T", scope: "contacts", school_contacts_only: true });
    assert.deepEqual([older.shown, older.choices, older.switches], [true, ["friendReach"], []]);
    assert.equal(model.privacyLayout({ user_id: "t", first_name: "T" }).shown, false);
});

test("For You off takes its profiles with it, and says so", () => {
    const off = model.privacyLayout({ ...TEEN, for_you_feed_enabled: false, for_you_profiles_enabled: false });
    assert.deepEqual([off.profiles, off.keepPrivate, off.note], [false, false, "forYouOff"]);
    const profiles = model.privacyLayout({ ...TEEN, for_you_profiles_enabled: false });
    assert.deepEqual([profiles.profiles, profiles.keepPrivate, profiles.note], [true, false, "profilesOff"]);
    assert.equal(model.privacyLayout({ ...TEEN, for_you_feed_child_off: true }).note, "childOff");
});

test("the safer choice locks; Everyone, or a switch on, doesn't", () => {
    assert.equal(model.isLocked(TEEN, "friendReach"), true);
    assert.equal(model.isLocked({ ...TEEN, school_contacts_only: false }, "friendReach"), false);
    assert.equal(model.isLocked(TEEN, "commentAudience"), false);
    assert.equal(model.isLocked(TEEN, "activityStatus"), true);
    assert.equal(model.isLocked(TEEN, "pollParticipation"), false);
    assert.equal(model.isLocked(TEEN, "usernameDiscovery"), true);
    assert.equal(model.isLocked({ ...TEEN, username_discovery: "anyone" }, "usernameDiscovery"), false);
});

test("each setting sends the server's own path and body", () => {
    const sent = (setting, value, child = TEEN) => model.SETTINGS[setting].save(value, child);
    assert.deepEqual(sent("friendReach", "everyone"), ["friend-reach", { school_contacts_only: false }]);
    assert.deepEqual(sent("messageRequests", "friends"), ["message-requests", { audience: "friends" }]);
    const older = { ...TEEN, messages_friends_only: undefined };
    assert.deepEqual(model.SETTINGS.messageRequests.choices(older), ["school_contacts", "everyone"]);
    assert.deepEqual(sent("messageRequests", "everyone", older), ["message-requests", { from_anyone: true }]);
    assert.deepEqual(sent("contentAudience", "friends"), ["content-audience", { audience: "friends" }]);
    assert.deepEqual(sent("commentAudience", "everyone"), ["comment-audience", { audience: "everyone" }]);
    assert.deepEqual(sent("pollParticipation", false), ["poll-participation", { in_polls: false }]);
    assert.deepEqual(sent("activityStatus", true), ["activity-status", { enabled: true }]);
    assert.deepEqual(sent("forYouFeed", false), ["for-you-feed", { enabled: false }]);
    assert.deepEqual(sent("usernameDiscovery", "anyone"), ["username-discovery", { setting: "anyone" }]);
    assert.deepEqual(sent("forYouProfiles", false), ["for-you-profiles", { enabled: false }]);
    assert.deepEqual(sent("forYouPrivate", true), ["for-you-profiles", { private_locked: true }]);
});

// Changes --------------------------------------------------------------------------------

function familyWith(answers, children = [TEEN, KID]) {
    let list = structuredClone(children);
    const calls = [];
    const client = new Proxy({}, { get: (_, name) => async (...args) => {
        calls.push([name, ...args]);
        if (name === "children" && !answers.children) return { children: structuredClone(list), ended_children: answers.ended || [] };
        const answer = answers[name];
        if (answer instanceof Error) throw answer;
        return typeof answer === "function" ? answer(...args) : answer;
    } });
    const seen = [];
    const family = createFamily({ client, changed: () => seen.push(structuredClone(family.children)) });
    return { family, calls, seen, setList: (next) => { list = next; } };
}

test("a change shows at once, then what the server kept", async () => {
    const { family, calls, seen } = familyWith({ saveSetting: async () => ({ audience: "school_contacts", locked: true }) });
    await family.load();
    seen.length = 0;
    await family.save("teen", "contentAudience", "everyone");
    assert.equal(seen[0][0].content_audience, "everyone");
    assert.equal(family.child("teen").content_audience, "school_contacts");
    assert.deepEqual(calls.at(-1), ["saveSetting", "teen", "content-audience", { audience: "everyone" }]);
    assert.equal(family.saving, null);
});

test("a failed change goes back and says why, in the server's words when it has some", async () => {
    const { family } = familyWith({ saveSetting: refusal(503, "") });
    await family.load();
    await family.save("teen", "pollParticipation", false);
    assert.equal(family.child("teen").in_polls, true);
    assert.equal(family.privacyError, "Valid is temporarily unavailable. Please try again shortly.");
    const refused = familyWith({ saveSetting: refusal(400, "Turn For You back on first") });
    await refused.family.load();
    await refused.family.save("teen", "forYouProfiles", false);
    assert.equal(refused.family.child("teen").for_you_profiles_enabled, true);
    assert.equal(refused.family.privacyError, "Turn For You back on first");
});

test("nothing is sent for a setting this parent doesn't have, or a value it already has", async () => {
    const { family, calls } = familyWith({ saveSetting: {} });
    await family.load();
    calls.length = 0;
    await family.save("kid", "friendReach", "everyone");
    await family.save("kid", "pollParticipation", false);
    await family.save("teen", "friendReach", "school_contacts");
    await family.save("teen", "friendReach", "friends");
    await family.save("nobody", "forYouFeed", false);
    assert.deepEqual(calls, []);
});

test("approving an unlink takes the child off the list; a failure puts them back in place", async () => {
    const asking = { ...TEEN, unlink_requested: true };
    const ok = familyWith({ answerUnlink: { unlinked: true } }, [asking, KID]);
    await ok.family.load();
    ok.setList([KID]);
    await ok.family.answerUnlink("teen", true);
    assert.deepEqual(ok.family.children.map((child) => child.user_id), ["kid"]);
    const failed = familyWith({ answerUnlink: refusal(500, "") }, [asking, KID]);
    await failed.family.load();
    await failed.family.answerUnlink("teen", true);
    assert.deepEqual(failed.family.children.map((child) => child.user_id), ["teen", "kid"]);
    assert.equal(failed.family.child("teen").unlink_requested, true);
    assert.match(failed.family.unlinkError, /temporarily unavailable/);
    // The child took the request back: the list is read again and there is no error to show.
    const gone = familyWith({ answerUnlink: refusal(400, "They haven't asked to unlink") }, [asking]);
    await gone.family.load();
    gone.setList([TEEN]);
    await gone.family.answerUnlink("teen", false);
    assert.equal(gone.family.unlinkError, "");
    assert.equal(gone.family.child("teen").unlink_requested, false);
});

test("a parent unlinks only a 13–17 account on their own", async () => {
    const { family, calls, setList } = familyWith({ unlink: { unlinked: true } });
    await family.load();
    await family.unlink("kid");
    assert.equal(calls.some(([name]) => name === "unlink"), false);
    setList([KID]);
    await family.unlink("teen");
    assert.deepEqual(family.children.map((child) => child.user_id), ["kid"]);
});

test("pausing an account says paused even when the list can't be read again", async () => {
    let reads = 0;
    const { family } = familyWith({ withdraw: { withdrawn: true }, children: async () => { reads += 1; if (reads > 1) throw refusal(0); return { children: [KID] }; } });
    await family.load();
    assert.equal(await family.withdraw("kid", true), null);
    assert.equal(model.isPaused(family.child("kid")), true);
});

// The session --------------------------------------------------------------------------------

test("the parent's token is kept in sessionStorage only, and only a parent's token", () => {
    const session = createParentSession();
    assert.equal(session.start("a-users-bearer-token"), false);
    assert.equal(session.token, null);
    assert.equal(session.start(TOKEN), true);
    assert.equal(sessionStorage.getItem(PARENT_SESSION_KEY), TOKEN);
    assert.equal([...localStorage.values.values()].join().includes("parentv1_"), false);
    const { revision } = session;
    assert.equal(createParentSession().restore(), TOKEN, "a reload of the same tab");
    session.clear();
    assert.equal(session.token, null);
    assert.notEqual(session.revision, revision);
    assert.equal(sessionStorage.values.size, 0);
    assert.equal(createParentSession().restore(), null);
});

const json = (status, body) => new Response(body === null ? "" : JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
function clientWith(answer) {
    const requests = [];
    globalThis.fetch = async (url, init) => { requests.push({ url: String(url), ...init, headers: new Headers(init.headers) }); return answer(String(url), init); };
    const session = createParentSession();
    let over = 0;
    const client = createParentClient({ api: { baseURL: "https://validapp.lol/api/v1" }, session, onSessionOver: () => { over += 1; } });
    return { client, session, requests, over: () => over };
}

test("every parent request carries the parent capability alone: no cookie, no Authorization, never in the URL, never stored", async () => {
    const { client, session, requests } = clientWith(async () => json(200, {}));
    session.start(TOKEN);
    await client.children();
    await client.feed("c1", { scope: "school", beforeTs: "2026-12-01T00:00:00+00:00", beforeId: 7 });
    await client.chats("c1");
    await client.messages("c1", "r1", 40);
    await client.forYouChats("c1");
    await client.forYouMessages("c1", "r1");
    await client.profile("c1");
    await client.posts("c1", "cursor/+=");
    await client.forYouProfiles("c1");
    await client.forYouPosts("c1", "i1");
    await client.avatar("c1", "i1");
    await client.report("c1", { kind: "chat_message", itemId: "m1", reason: "spam", note: "" });
    await client.saveSetting("c1", "friend-reach", { school_contacts_only: true });
    await client.answerUnlink("c1", true);
    await client.unlink("c1");
    await client.withdraw("c1", false);
    await client.revoke(TOKEN);
    assert.equal(requests.length, 17);
    for (const request of requests) {
        assert.equal(request.headers.get("x-parent-access-token"), TOKEN, request.url);
        assert.equal(request.headers.get("authorization"), null);
        assert.equal(request.credentials, "omit");
        assert.equal(request.cache, "no-store");
        assert.equal(request.url.includes("parentv1_"), false);
        assert.equal(request.headers.get("x-client-version"), "web-v131");
    }
    assert.equal(requests[1].url, "https://validapp.lol/api/v1/parent-access/children/c1/feed?scope=school&before_ts=2026-12-01T00%3A00%3A00%2B00%3A00&before_id=7");
    assert.equal(requests[7].url.endsWith("/posts?cursor=cursor%2F%2B%3D"), true);
    assert.deepEqual(JSON.parse(requests[11].body), { kind: "chat_message", item_id: "m1", reason: "spam" });
});

test("before a session: the number and code go in the body, with no parent token", async () => {
    const { client, requests } = clientWith(async (url) => json(200, url.endsWith("/confirm") ? { access_token: TOKEN } : {}));
    await client.requestCode("4155550142");
    await client.confirmCode("4155550142", "123456");
    assert.deepEqual(requests.map((request) => [request.method, new URL(request.url).pathname, JSON.parse(request.body)]), [
        ["POST", "/api/v1/parent-access/request", { phone_number: "4155550142" }],
        ["POST", "/api/v1/parent-access/confirm", { phone_number: "4155550142", code: "123456" }],
    ]);
    for (const request of requests) assert.equal(request.headers.get("x-parent-access-token"), null);
    await assert.rejects(client.children(), isStale, "no session, no request");
    assert.equal(requests.length, 2);
});

test("the code request carries the bot check's token when there is one", async () => {
    const { client, requests } = clientWith(async () => json(200, {}));
    await client.requestCode("4155550142", "one-use-token");
    await client.requestCode("4155550142", null);
    assert.deepEqual(requests.map((request) => JSON.parse(request.body)), [{ phone_number: "4155550142", turnstile_token: "one-use-token" }, { phone_number: "4155550142" }]);
});

test("401, or the server's 'session expired' 403, ends the session; other refusals don't", async () => {
    for (const [status, detail, ends] of [[401, "Parent login required", 1], [403, "Parent session expired. Please log in again.", 1], [403, "This child is not linked to your parent account", 0], [503, "", 0]]) {
        const { client, session, over } = clientWith(async () => json(status, { detail }));
        session.start(TOKEN);
        await assert.rejects(client.chats("c1"), (error) => isStale(error) === Boolean(ends) && (Boolean(ends) || error.status === status));
        assert.equal(over(), ends, `${status} ${detail}`);
    }
});

test("an answer that lands after the session ended is dropped, a success or a failure", async () => {
    for (const status of [200, 500]) {
        let release;
        const { client, session, over } = clientWith(() => new Promise((resolve) => { release = () => resolve(json(status, { chats: [{ id: "r1", name: "Ava", preview: "hi" }] })); }));
        session.start(TOKEN);
        const reading = client.unlink("c1");
        await new Promise((resolve) => setTimeout(resolve));
        session.clear();
        session.start(TOKEN.replace("x", "y"));
        release();
        await assert.rejects(reading, isStale);
        assert.equal(over(), 0);
    }
});

test("a For You file is read with its media key only, never the parent's token", async () => {
    const { client, session, requests } = clientWith(async () => new Response("bytes"));
    session.start(TOKEN);
    await client.keyedMedia("https://stories.validappcdn.com/p.jpg?v=1", { "x-valid-media-key": "k", Authorization: "Bearer no" });
    assert.deepEqual([...requests[0].headers], [["x-valid-media-key", "k"]]);
    assert.equal(requests[0].credentials, "omit");
});

// The service worker ---------------------------------------------------------------------------

test("the service worker never answers or stores a parent route", async () => {
    const listeners = {};
    const self = { location: { origin: "https://validapp.lol" }, addEventListener: (name, fn) => { (listeners[name] ||= []).push(fn); }, clients: {}, registration: {} };
    const touched = [];
    vm.runInNewContext(await readFile(new URL("../../app/service-worker.js", import.meta.url), "utf8"), {
        self, URL, URLSearchParams, queueMicrotask, indexedDB: {}, fetch: async () => { touched.push("fetch"); }, caches: { open: async () => { touched.push("cache"); return {}; } },
    });
    for (const path of ["parent-approvals/policy", "parent-access/children", "parent-access/children/c1/chats", "parent-access/children/c1/chats/r1/messages", "parent-access/children/c1/for-you-profiles/i1/avatar", "parent-links/unlink-request"]) {
        for (const destination of ["", "image"]) {
            const request = { url: `https://validapp.lol/api/v1/${path}`, method: "GET", destination, mode: destination ? "no-cors" : "cors", cache: "default", headers: { has: () => false } };
            for (const listener of listeners.fetch) listener({ request, respondWith: () => assert.fail(`the worker answered ${path}`), waitUntil: () => assert.fail(path) });
        }
    }
    assert.deepEqual(touched, []);
});

// Feed, chats, profile ----------------------------------------------------------------------------

test("a parent's card never names a voter, and names the child for their own vote", () => {
    const line = (card) => model.feedDetail(card, TEEN, feedVoterLine);
    assert.equal(line({ voter_name: "Sam Lee", voter_first_letter_hint: "S", voter_gender: "female", voter_grade: "Sophomore" }), "from a 👧💗 Sophomore");
    assert.equal(line({ voter_gender: "male", voter_grade: null }), "from a 👦💙 (grade hidden until more classmates join)");
    assert.equal(line({ current_user_voted: true }), "from Maya Cruz");
    assert.equal(line({}), "");
});

test("feed pages join without repeats, and a kind this build can't draw is left out", () => {
    const card = (id, item_type = "school_activity") => ({ question_answer_id: id, item_type });
    assert.deepEqual(model.feedCards({ items: [card(2), card(3), card(3), card(4, "story_highlight")] }, [card(2)]).map((item) => item.question_answer_id), [3]);
    assert.deepEqual(model.topReactions({ love: 1, fire: 3, funny: 1, eyes: 0, surprised: 1 }), ["fire", "funny", "love"]);
});

test("messages read oldest first whatever order a page came in, each once", () => {
    const row = (sequence) => ({ id: `m${sequence}`, sequence });
    const first = model.mergeMessages([], { messages: [row(4), row(3)] });
    assert.deepEqual(model.mergeMessages(first, { messages: [row(3), row(1), row(2)] }).map((message) => message.sequence), [1, 2, 3, 4]);
});

test("who posts are for, counts and tiles", () => {
    assert.equal(model.audienceLine(KID), "Can watch For You. Shares with friends through Stories and Mementos.");
    assert.equal(model.audienceLine(TEEN), "Maya’s Stories can be seen by their friends only.");
    assert.equal(model.audienceLine({ ...TEEN, content_audience: "everyone" }, { mainPosts: true }), "Maya’s posts can be seen by anyone on Valid.");
    assert.equal(model.countsLine({ posts: 12, followers: 1, following: 3 }), "12 posts · 1 follower · 3 following");
    assert.deepEqual([model.compactCount(312), model.compactCount(1240)], ["312", "1.2K"]);
    assert.equal(model.profileDetails("Lincoln High", " "), "Lincoln High");
    const video = { kind: "video", media: [{ url: "v.mp4", thumbnail_url: "p.jpg", content_type: "video/mp4" }] };
    assert.equal(model.gridImage(video).url, "p.jpg");
    assert.equal(model.gridImage({ kind: "video", media: [{ url: "v.mp4", content_type: "video/mp4" }] }), null, "never a video as a picture");
});

test("errors read as the iPhone shows them", () => {
    assert.equal(model.errorText(refusal(429, "Too many verification attempts. Request a new code to continue."), "x"), "Too many verification attempts. Request a new code to continue.");
    assert.equal(model.errorText(refusal(502, "<html>bad gateway</html>"), "x"), "Valid is temporarily unavailable. Please try again shortly.");
    assert.equal(model.errorText(refusal(0), "x"), "Couldn't reach Valid. Check your connection, then try again.");
    assert.equal(model.errorText(new TypeError("undefined is not a function"), "Couldn’t load chats."), "Couldn’t load chats.");
});

// The source ----------------------------------------------------------------------------------------

test("nothing of a child is logged, stored for good or parsed as markup, and under-13 sign-up is not reached", async () => {
    const root = new URL("../../app/parents/", import.meta.url);
    for (const name of (await readdir(root)).filter((file) => file.endsWith(".js"))) {
        const source = (await readFile(new URL(name, root), "utf8")).replace(/^\s*(\/\/|\*|\/\*\*).*$/gm, "");
        assert.doesNotMatch(source, /console\.|reportAuthFailure|sendBeacon|document\.cookie|insertAdjacentHTML|outerHTML/, name);
        assert.doesNotMatch(source, /Authorization/, name);
        assert.doesNotMatch(source, /signup\/parent-approval|parent-approvals\/(request|photo|phone)/, name);
        if (name !== "session.js") assert.doesNotMatch(source, /localStorage|sessionStorage/, name);
        // dom.js icon(): this app's own drawings, from a fixed table.
        assert.equal((source.match(/innerHTML/g) || []).length, name === "dom.js" ? 1 : 0, name);
    }
});

test("the words copied from the iPhone keep its punctuation", () => {
    assert.equal(copy.LINK_COPY.phoneSubtitle("contacts"), "Your parent signs in with their own number to read your chats, see your feed and set your privacy.");
    assert.equal(copy.CHATS_COPY.readOnly, "Text messages only. Reading here doesn’t mark anything as read.");
    assert.equal(copy.PERMISSION_COPY.confirmMessage("Leo", true), "Leo won’t be able to use Valid until you approve again. We’ll also delete Leo’s account and data. This can’t be undone.");
});
