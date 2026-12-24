// Reply and Mark as Read on a chat notification (AppDelegate's
// registerChatNotificationCategories): the worker answers with the account the
// push was for, or says it couldn't.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import test from "node:test";
import vm from "node:vm";

const source = await readFile(new URL("../../app/service-worker.js", import.meta.url), "utf8");
const ORIGIN = "https://validapp.lol";
const ME = "00000000-0000-4000-8000-000000000001", SOMEONE_ELSE = "00000000-0000-4000-8000-000000000002";
const CHAT = "10000000-0000-4000-8000-000000000001", MESSAGE = "20000000-0000-4000-8000-000000000001";
const ANDROID = "Mozilla/5.0 (Linux; Android 14) Chrome/140 Mobile";
const COMPUTER = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Chrome/140";
const WORDS = "on my way";
const plain = (value) => JSON.parse(JSON.stringify(value));
const OFFLINE = "offline", HANGS = "hangs";

/** A signed-in browser, unless `answer(request, count)` says otherwise. */
function harness({ maxActions = 2, typed = true, userAgent = ANDROID, answer = () => null } = {}) {
    const listeners = {}, requests = [], opened = [], badges = [], kv = new Map(), waits = [];
    // One notification per tag, in the order shown, as the browser keeps them.
    let showing = [];
    const shown = [];
    const indexedDB = {
        open() {
            const request = {};
            queueMicrotask(() => {
                request.result = { close() {}, transaction() {
                    const transaction = {};
                    transaction.objectStore = () => ({
                        get(key) { queueMicrotask(() => transaction.oncomplete?.()); return { result: kv.get(key) }; },
                        put(value, key) { kv.set(key, value); queueMicrotask(() => transaction.oncomplete?.()); return {}; },
                    });
                    return transaction;
                } };
                request.onsuccess?.();
            });
            return request;
        },
    };
    let timers = [];
    const setTimeout = (fn, ms) => { const timer = { fn, ms }; timers.push(timer); return timer; };
    const clearTimeout = (timer) => { timers = timers.filter((other) => other !== timer); };
    const defaults = (path) => path.endsWith("/auth/session") ? { status: 200, data: { user: { id: ME } } }
        : path.includes("/read?") ? { status: 200, data: { last_read_sequence: 41, unread_count: 2 } } : { status: 201, data: { id: "sent" } };
    const fetch = async (path, init) => {
        const request = { path, method: init.method || "GET", credentials: init.credentials, body: init.body ? JSON.parse(init.body) : null };
        requests.push(request);
        const reply = answer(request, requests.filter((other) => other.path === path).length) || defaults(path);
        if (reply === OFFLINE) throw new TypeError("Failed to fetch");
        if (reply === HANGS) await new Promise((_, reject) => init.signal.addEventListener("abort", () => reject(new Error("aborted"))));
        return { ok: reply.status < 300, status: reply.status, json: async () => reply.data };
    };
    const self = {
        location: { origin: ORIGIN },
        navigator: { userAgent, setAppBadge: async (count) => badges.push(count), clearAppBadge: async () => badges.push(0) },
        Notification: maxActions === null ? {} : { maxActions },
        NotificationEvent: typed ? class { get reply() { return null; } } : class {},
        addEventListener: (name, fn) => { (listeners[name] ||= []).push(fn); },
        skipWaiting() {},
        registration: {
            showNotification: async (title, options) => {
                const notification = { title, ...options, close: () => { showing = showing.filter((other) => other !== notification); } };
                showing = [...showing.filter((other) => !options.tag || other.tag !== options.tag), notification];
                shown.push(notification);
            },
            getNotifications: async ({ tag } = {}) => showing.filter((notification) => !tag || notification.tag === tag),
        },
        clients: { matchAll: async () => [], openWindow: async (url) => opened.push(url) },
    };
    vm.runInNewContext(source, { self, URL, URLSearchParams, indexedDB, fetch, queueMicrotask, setTimeout, clearTimeout, AbortController,
        crypto: { randomUUID }, performance, caches: { open: async () => ({}), delete: async () => true } });
    /** Runs the event to its end, letting each wait pass as soon as nothing else can move. */
    const fire = async (name, event, during) => {
        const pending = [];
        for (const listener of listeners[name] || []) listener({ ...event, waitUntil: (promise) => pending.push(promise) });
        let done = false;
        const all = Promise.all(pending).finally(() => { done = true; });
        while (!done) {
            for (let i = 0; i < 20; i++) await new Promise(setImmediate);
            if (done || !timers.length) continue;
            const next = timers.reduce((first, timer) => timer.ms < first.ms ? timer : first);
            clearTimeout(next);
            waits.push(next.ms);
            await during?.(waits.length);
            next.fn();
        }
        return all;
    };
    return {
        requests, opened, badges, kv, shown, waits,
        get showing() { return showing; },
        push: (payload) => fire("push", { data: { json: () => payload } }),
        message: (data) => fire("message", { data, source: { id: "page" } }),
        tap: (notification, action = "", reply = null, during) => fire("notificationclick", { action, reply, notification }, during),
        sent: () => requests.filter((request) => request.path.endsWith("/messages")),
    };
}

// What six7 app/services/web_push.py sends for a message (d3d7316a8).
const push = (data = {}, extra = {}) => ({
    title: "Weekend Crew", body: "Maya: where are you?", type: "chat_message", tag: `valid-chat-${CHAT}`,
    url: `/app/?signin=1&tab=chats&chat=${CHAT}&message=${MESSAGE}&r=11e594f48195`,
    data: { type: "chat_message", chat_id: CHAT, message_id: MESSAGE, room_sequence: 41, recipient_user_id: ME, message_preview: "where are you?", ...data }, ...extra,
});
async function withMessage(options) {
    const worker = harness(options);
    await worker.push(push());
    return worker;
}
const chatURL = `/api/v1/users/${ME}/chats/${CHAT}`;

test("a chat message offers the iPhone's Reply and Mark as Read, and keeps none of its words in the data", async () => {
    const worker = await withMessage();
    const [notification] = worker.showing;
    assert.deepEqual(plain(notification.actions), [
        { action: "reply", type: "text", title: "Reply", placeholder: "Message" },
        { action: "mark_read", title: "Mark as Read" },
    ]);
    assert.deepEqual(plain(notification.data), {
        url: `${ORIGIN}${push().url}`, type: "chat_message", chatId: CHAT, messageId: MESSAGE, recipientId: ME, sequence: 41,
    });
});

test("a browser that draws no buttons, or takes no typed reply, isn't given them", async () => {
    const today = { title: "Weekend Crew", body: "Maya: where are you?", tag: `valid-chat-${CHAT}`, data: { url: `${ORIGIN}${push().url}`, type: "chat_message" } };
    for (const maxActions of [null, 0]) {
        const [notification] = (await withMessage({ maxActions })).showing;
        assert.equal(notification.actions, undefined);
        assert.deepEqual(plain({ title: notification.title, body: notification.body, tag: notification.tag, data: notification.data }), today);
    }
    const [firefox] = (await withMessage({ typed: false })).showing;
    assert.deepEqual(plain(firefox.actions), [{ action: "mark_read", title: "Mark as Read" }]);
});

test("only a chat the person is in, for a named account, has the buttons", async () => {
    const actions = async (payload) => {
        const worker = harness();
        await worker.push(payload);
        return plain(worker.showing[0].actions || []).map((action) => action.action);
    };
    assert.deepEqual(await actions(push({}, { type: "chat_memento" })), ["reply", "mark_read"]);
    // How far it was read is missing (a push cut to size): Reply alone, as on the iPhone.
    assert.deepEqual(await actions(push({ room_sequence: undefined })), ["reply"]);
    // Whose chat it is is missing: it can't be checked, so neither.
    assert.deepEqual(await actions(push({ recipient_user_id: undefined })), []);
    assert.deepEqual(await actions(push({}, { type: "chat_invitation" })), []);
    assert.deepEqual(await actions({ ...push(), type: "people_request", data: { user_id: SOMEONE_ELSE, chat_id: CHAT, recipient_user_id: ME, room_sequence: 1, friend_request_known: true } }), []);
    assert.deepEqual(await actions({ ...push(), type: "profile_chat_message", data: { for_you_chat_id: "f1", identity_id: "i1", recipient_user_id: ME, room_sequence: 1 } }), []);
});

test("Reply reads the chat, sends once as the account the push was for, and only then closes", async () => {
    let openWhileSending = null;
    const worker = await withMessage({ answer: (request) => {
        if (request.path.endsWith("/messages")) openWhileSending = worker.showing.length;
        return null;
    } });
    await worker.tap(worker.showing[0], "reply", `  ${WORDS} \n`);
    assert.deepEqual(worker.requests.map(({ path, method, credentials }) => [method, path, credentials]), [
        ["GET", "/api/v1/auth/session", "include"],
        ["POST", `${chatURL}/read?include_unread_count=true`, "include"],
        ["POST", `${chatURL}/messages`, "include"],
    ]);
    assert.equal(worker.requests[1].body.through_sequence, 41);
    const { body, client_request_id, timezone, ...rest } = worker.requests[2].body;
    assert.equal(body, WORDS);
    assert.match(client_request_id, /^[0-9a-f-]{36}$/);
    assert.ok(timezone);
    assert.deepEqual(rest, {});
    assert.equal(openWhileSending, 1);
    assert.deepEqual(worker.showing, []);
    assert.deepEqual(worker.opened, []);
    assert.equal(worker.shown.length, 1);
});

test("a reply whose answer is lost goes again under the same id, and a read that fails doesn't stop it", async () => {
    const worker = await withMessage({ answer: ({ path }, count) => {
        if (path.includes("/read?")) return OFFLINE;
        if (path.endsWith("/messages")) return [OFFLINE, { status: 503 }, HANGS][count - 1] || { status: 200, data: { id: "sent" } };
        return null;
    } });
    await worker.tap(worker.showing[0], "reply", WORDS);
    assert.equal(worker.requests.filter((request) => request.path.includes("/read?")).length, 1);
    assert.equal(worker.sent().length, 4);
    assert.equal(new Set(worker.sent().map((request) => JSON.stringify(request.body))).size, 1);
    assert.deepEqual(worker.waits, [2_000, 6_000, 15_000, 15_000]);
    assert.deepEqual(worker.showing, []);
    assert.equal(worker.shown.length, 1);
});

test("a reply that can't go out says so, can be typed again as a new message, and its words are kept nowhere", async () => {
    let online = false;
    const worker = await withMessage({ answer: () => online ? null : OFFLINE });
    await worker.tap(worker.showing[0], "reply", WORDS);
    assert.deepEqual(worker.sent(), []);
    let [notice, ...others] = worker.showing;
    assert.deepEqual(others, []);
    assert.equal(notice.title, "Weekend Crew");
    assert.equal(notice.body, "Couldn't send. Try again.");
    assert.equal(notice.renotify, true);
    assert.deepEqual(plain(notice.actions).map((action) => action.action), ["reply", "mark_read"]);
    assert.doesNotMatch(JSON.stringify([worker.shown, [...worker.kv]]), new RegExp(WORDS));

    // Again, still offline: the notice is replaced, never lost.
    await worker.tap(notice, "reply", WORDS);
    assert.equal(worker.showing.length, 1);
    [notice] = worker.showing;
    assert.equal(notice.body, "Couldn't send. Try again.");
    online = true;
    await worker.tap(notice, "reply", "here now");
    assert.deepEqual(worker.sent().map((request) => request.body.body), ["here now"]);
    assert.deepEqual(worker.showing, []);
});

test("a refused reply (blocked, removed, a chat they left, a paused account) isn't sent again; the tap opens the chat", async () => {
    for (const status of [400, 403, 404, 409, 423]) {
        const worker = await withMessage({ answer: ({ path }) => path.endsWith("/messages") ? { status, data: { detail: { code: "chat_forbidden", message: "You are not a member of this chat" } } } : null });
        await worker.tap(worker.showing[0], "reply", WORDS);
        assert.equal(worker.sent().length, 1);
        const [notice] = worker.showing;
        assert.equal(worker.showing.length, 1);
        assert.equal(notice.title, "Weekend Crew");
        // The server's own words (why an account is paused) stay off the lock screen.
        assert.equal(notice.body, "Couldn't send. Try again.");
        assert.deepEqual(plain(notice.actions), []);
        await worker.tap(notice);
        assert.deepEqual(worker.opened, [`${ORIGIN}${push().url}`]);
    }
    const busy = await withMessage({ answer: ({ path }) => path.endsWith("/messages") ? { status: 429 } : null });
    await busy.tap(busy.showing[0], "reply", WORDS);
    assert.equal(busy.sent().length, 1);
    assert.equal(busy.showing[0].actions.length, 2);
});

const neutral = (worker) => {
    assert.equal(worker.showing.length, 1);
    const [notice] = worker.showing;
    assert.equal(notice.title, "Valid");
    assert.equal(notice.body, "Couldn't send. Try again.");
    assert.deepEqual(plain(notice.actions), []);
    assert.deepEqual(plain(notice.data), { url: `${ORIGIN}/app/?signin=1`, type: "signed_out" });
    assert.doesNotMatch(JSON.stringify(notice), /Weekend|Maya|on my way/);
};

test("with another account signed in, an old notification sends and reads nothing, and names nobody", async () => {
    const other = { answer: ({ path }) => path.endsWith("/auth/session") ? { status: 200, data: { user: { id: SOMEONE_ELSE } } } : null };
    const reply = await withMessage(other);
    await reply.tap(reply.showing[0], "reply", WORDS);
    assert.deepEqual(reply.requests.map((request) => request.path), ["/api/v1/auth/session"]);
    neutral(reply);
    const read = await withMessage(other);
    await read.tap(read.showing[0], "mark_read");
    assert.deepEqual(read.requests.map((request) => request.path), ["/api/v1/auth/session"]);
    assert.deepEqual(read.showing, []);

    // It signs in between the check and the send: the server refuses the path.
    let session = 0;
    const switched = await withMessage({ answer: ({ path }) => path.endsWith("/auth/session")
        ? { status: 200, data: { user: { id: session++ ? SOMEONE_ELSE : ME } } } : { status: 403, data: { detail: "Cannot access resources for another user." } } });
    await switched.tap(switched.showing[0], "reply", WORDS);
    assert.ok(switched.requests.slice(1, 3).every((request) => request.path.startsWith(`/api/v1/users/${ME}/`)));
    neutral(switched);
});

test("signed out: no reply goes out, whether the page or the server says so", async () => {
    const expired = await withMessage({ answer: () => ({ status: 401 }) });
    await expired.tap(expired.showing[0], "reply", WORDS);
    assert.equal(expired.requests.length, 1);
    neutral(expired);

    const page = await withMessage();
    const [old] = page.showing;
    await page.message({ type: "VALID_SIGNED_OUT" });
    await page.tap(old, "reply", WORDS);
    assert.deepEqual(page.requests, []);
    neutral(page);

    // While a reply is waiting for a connection.
    const during = await withMessage({ answer: ({ path }) => path.endsWith("/messages") ? OFFLINE : null });
    await during.tap(during.showing[0], "reply", WORDS, async (wait) => { if (wait === 1) during.kv.set("signedOut", true); });
    assert.equal(during.sent().length, 1);
    neutral(during);
});

test("signing out takes the account's notifications with it, but not the neutral notice", async () => {
    const worker = await withMessage();
    await worker.push({ title: "You got picked!", type: "vote_received", tag: "valid-vote_received", url: "/app/" });
    assert.equal(worker.showing.length, 2);
    await worker.message({ type: "VALID_SIGNED_OUT" });
    assert.deepEqual(worker.showing, []);
    await worker.push(push());
    await worker.message({ type: "VALID_SIGNED_OUT" });
    assert.deepEqual(worker.showing.map((notification) => notification.tag), ["valid-signed-out"]);
});

test("a newer message in the chat keeps its notification when the older one's reply goes out, or doesn't", async () => {
    for (const status of [201, 403]) {
        const newer = "20000000-0000-4000-8000-000000000002";
        let arrive = null;
        const worker = await withMessage({ answer: ({ path }) => {
            if (!path.endsWith("/messages")) return null;
            arrive = worker.push({ ...push({ message_id: newer, room_sequence: 42 }), body: "Maya: hello??" });
            return { status };
        } });
        await worker.tap(worker.showing[0], "reply", WORDS);
        await arrive;
        assert.deepEqual(worker.showing.filter((notification) => notification.tag === `valid-chat-${CHAT}`).map((notification) => notification.data.messageId), [newer]);
        assert.equal(worker.showing.length, status === 201 ? 1 : 2);
    }
});

test("Mark as Read closes at once, reads through what it showed, and takes only the chats' part off the badge", async () => {
    const worker = harness();
    // The page: 6 on the badge, 4 of them chat messages. Then this push and a vote.
    await worker.message({ type: "VALID_BADGE_SYNC", count: 6, chats: 4 });
    await worker.push(push());
    await worker.push({ title: "You got picked!", type: "vote_received", tag: "valid-vote_received", url: "/app/" });
    assert.deepEqual(worker.badges, [7, 8]);
    const [chat] = worker.showing;
    await worker.tap(chat, "mark_read");
    assert.deepEqual(worker.requests.map((request) => request.path), ["/api/v1/auth/session", `${chatURL}/read?include_unread_count=true`]);
    assert.equal(worker.requests[1].body.through_sequence, 41);
    // 3 that aren't chats, and the 2 the server still counts.
    assert.equal(worker.badges.at(-1), 5);
    assert.deepEqual(worker.showing.map((notification) => notification.tag), ["valid-vote_received"]);
    assert.deepEqual(worker.opened, []);
    // The next push counts from there.
    await worker.push(push());
    assert.equal(worker.badges.at(-1), 6);
});

test("the badge waits for the app when nobody said how much of it is chats, and a read that fails changes nothing", async () => {
    const older = harness();
    await older.message({ type: "VALID_BADGE_SYNC", count: 6 });
    await older.push(push());
    await older.tap(older.showing[0], "mark_read");
    assert.deepEqual(older.badges, [7]);

    const failed = harness({ answer: ({ path }) => path.includes("/read?") ? { status: 404 } : null });
    await failed.message({ type: "VALID_BADGE_SYNC", count: 6, chats: 4 });
    await failed.push(push());
    await failed.tap(failed.showing[0], "mark_read");
    assert.deepEqual(failed.badges, [7]);
    assert.deepEqual(failed.showing, []);
});

test("Reply with nothing typed opens the chat, as a tap does", async () => {
    for (const reply of [null, "", "  \n"]) {
        const worker = await withMessage();
        await worker.tap(worker.showing[0], "reply", reply);
        assert.deepEqual(worker.requests, []);
        assert.deepEqual(worker.opened, [`${ORIGIN}${push().url}`]);
        assert.deepEqual(worker.showing, []);
    }
});

// A friend request (friend_request_push.py): add_back only for someone they may know.
const request = (data = {}) => ({
    title: "Maya wants to be friends", body: "2 mutual friends", type: "people_request", tag: `valid-people-request-${SOMEONE_ELSE}`,
    url: `/app/?signin=1&tab=chats&chat=${CHAT}`,
    data: { type: "people_request", chat_id: CHAT, user_id: SOMEONE_ELSE, recipient_user_id: ME, friend_request_known: true, add_back: true, ...data },
});
const accept = `/api/v1/users/${ME}/people/requests/${SOMEONE_ELSE}/accept`;
const accepts = (worker) => worker.requests.filter(({ path }) => path.startsWith(`${accept}?timezone=`));
async function withRequest(options) {
    const worker = harness({ userAgent: COMPUTER, ...options });
    await worker.push(request());
    return worker;
}

test("a friend request offers Add back only when the push says so, for a named account", async () => {
    const actions = async (data, options) => {
        const worker = harness({ userAgent: COMPUTER, ...options });
        await worker.push(request(data));
        return plain(worker.showing[0].actions || []);
    };
    assert.deepEqual(await actions(), [{ action: "add_back", title: "Add back" }]);
    // Nothing is typed, so a browser without typed replies has it too.
    assert.deepEqual(await actions({}, { typed: false }), [{ action: "add_back", title: "Add back" }]);
    for (const no of [undefined, false, null, "true", 1]) assert.deepEqual(await actions({ add_back: no }), []);
    assert.deepEqual(await actions({ user_id: undefined }), []);
    assert.deepEqual(await actions({ recipient_user_id: undefined }), []);
    assert.deepEqual(await actions({}, { maxActions: null }), []);
});

test("Add back closes at once, accepts as the account the push was for, and takes the request off the badge", async () => {
    const worker = harness({ userAgent: COMPUTER, answer: ({ path }) => path.endsWith("/chats-unread-count") ? { status: 200, data: { unread_count: 2 } } : null });
    await worker.message({ type: "VALID_BADGE_SYNC", count: 5, chats: 2 });
    await worker.push(request());
    assert.equal(worker.badges.at(-1), 6);
    const [notification] = worker.showing;
    await worker.tap(notification, "add_back");
    assert.deepEqual(worker.showing, []);
    assert.deepEqual(worker.opened, []);
    assert.deepEqual(worker.requests.map(({ path, method }) => [method, path.split("?")[0]]), [
        ["GET", "/api/v1/auth/session"], ["POST", accept], ["GET", `/api/v1/users/${ME}/chats-unread-count`],
    ]);
    assert.ok(worker.requests.every(({ credentials }) => credentials === "include"));
    assert.equal(worker.badges.at(-1), 5);

    // Tapped again before the phone took it away: the server answers the same friendship.
    await worker.tap(notification, "add_back");
    assert.equal(accepts(worker).length, 2);
    assert.deepEqual(worker.showing, []);
});

test("a phone or tablet has no Add back: its lock screen would accept without asking; a tap opens the request", async () => {
    // A tablet that asks for computer pages calls itself Linux.
    for (const userAgent of [ANDROID, "Mozilla/5.0 (X11; Linux x86_64) Chrome/140", ""]) {
        const worker = await withRequest({ userAgent });
        const [notification] = worker.showing;
        assert.deepEqual(plain(notification.actions || []), []);
        await worker.tap(notification);
        assert.deepEqual(worker.requests, []);
        assert.deepEqual(worker.opened, [`${ORIGIN}${request().url}`]);
        assert.deepEqual(worker.showing, []);
    }
});

test("an Add back that can't go out says so in the iPhone's words, and can be tapped again", async () => {
    let online = false;
    const worker = await withRequest({ answer: () => online ? null : OFFLINE });
    await worker.tap(worker.showing[0], "add_back");
    assert.equal(worker.showing.length, 1);
    const [notice] = worker.showing;
    assert.equal(notice.title, "Maya wants to be friends");
    assert.equal(notice.body, "Couldn't add them back. Tap to try again.");
    assert.deepEqual(plain(notice.actions), [{ action: "add_back", title: "Add back" }]);
    online = true;
    await worker.tap(notice, "add_back");
    assert.equal(accepts(worker).length, 1);
    assert.deepEqual(worker.showing, []);
});

test("a request that is gone isn't accepted again; the tap opens it", async () => {
    for (const status of [403, 404, 409]) {
        const worker = await withRequest({ answer: ({ path }) => path.startsWith(accept) ? { status, data: { detail: { code: "people_not_found" } } } : null });
        await worker.tap(worker.showing[0], "add_back");
        assert.equal(accepts(worker).length, 1);
        const [notice] = worker.showing;
        assert.equal(notice.body, "Couldn't add them back. Tap to try again.");
        assert.deepEqual(plain(notice.actions), []);
        await worker.tap(notice);
        assert.deepEqual(worker.opened, [`${ORIGIN}${request().url}`]);
    }
});

test("Add back does nothing for another account, or signed out, and names nobody", async () => {
    for (const session of [{ status: 200, data: { user: { id: "00000000-0000-4000-8000-000000000003" } } }, { status: 401 }]) {
        const worker = await withRequest({ answer: ({ path }) => path.endsWith("/auth/session") ? session : null });
        await worker.tap(worker.showing[0], "add_back");
        assert.deepEqual(worker.requests.map(({ path }) => path), ["/api/v1/auth/session"]);
        const [notice, ...others] = worker.showing;
        assert.deepEqual(others, []);
        assert.equal(notice.title, "Valid");
        assert.deepEqual(plain(notice.actions), []);
        assert.deepEqual(plain(notice.data), { url: `${ORIGIN}/app/?signin=1`, type: "signed_out" });
        assert.doesNotMatch(JSON.stringify(notice), /Maya/);
    }
});
