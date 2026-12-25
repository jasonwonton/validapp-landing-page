import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { expect, test } from "@playwright/test";
import { modulePath } from "./fixtures/app-modules.js";

// Photos sent together over the web's own API client, against answers with every
// field the server writes (fixtures/chat-photo-group-api.json comes from its
// schemas). Made-up people, ids and pictures.
const here = path.dirname(fileURLToPath(import.meta.url));
const SHAPES = JSON.parse(readFileSync(path.join(here, "fixtures/chat-photo-group-api.json"), "utf8"));
const ME = SHAPES.members[0].user_id, NOAH = SHAPES.members[1].user_id, CHAT = SHAPES.chat.id;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const photo = (n) => path.join(here, `fixtures/for-you/photo${n}.jpg`);

test.use({ serviceWorkers: "block" });

const id = (n) => `${String(n).padStart(8, "0")}-0000-4000-8000-000000000000`;
const at = (seconds) => new Date(Date.now() - 600_000 + seconds * 1000).toISOString();
/** A message as the server sends it: its whole shape, with these fields changed. */
const message = (sequence, change = {}) => ({
    ...SHAPES[change.kind === "tombstone" ? "tombstone" : change.kind && change.kind !== "text" ? "photo" : "text"],
    id: id(1000 + sequence), client_request_id: id(2000 + sequence), room_sequence: sequence, created_at: at(sequence), updated_at: at(sequence), ...change,
});
const received = (start, count, change = () => ({})) => Array.from({ length: count }, (_, index) => message(start + index, {
    kind: "photo", photo_group_id: id(9), photo_index: index, photo_count: count, photo_image_url: `/tests/fixtures/for-you/photo${index + 1}.jpg`,
    photo_thumbnail_url: `/tests/fixtures/for-you/photo${index + 1}.jpg`, ...change(index),
}));

/** The chat routes, as the server answers them. `server.refuse(path, body)` may answer first. */
async function room(page, server = {}) {
    Object.assign(server, {
        messages: server.messages || [message(1), message(2, { body: "send the pictures" })],
        requests: [], uploads: new Map(), puts: [], refuse: server.refuse || (() => null),
    });
    const json = (route, status, body, headers = {}) => route.fulfill({ status, contentType: "application/json", headers, body: JSON.stringify(body) });
    server.create = (bodies) => {
        const known = bodies.map((item) => server.messages.find((row) => row.client_request_id === item.client_request_id));
        if (known.every(Boolean)) return { status: 200, rows: known };
        const next = Math.max(...server.messages.map((row) => row.room_sequence)) + 1;
        const rows = bodies.map((item, index) => message(next + index, { sender_user_id: ME, sender_first_name: "Ana", viewer_is_sender: true, id: id(3000 + next + index), ...item }));
        server.messages.push(...rows);
        return { status: 201, rows };
    };
    const pictureOf = (asset) => {
        if (server.clips?.[asset]) return { kind: "video", body: null, photo_group_id: undefined, photo_index: undefined, photo_count: undefined, preview_hash: null, photo_image_url: null,
            photo_thumbnail_url: null, video_url: null, video_state: "processing", video_thumbnail_url: `/storage/${asset}/thumbnail`, video_duration_ms: server.clips[asset] };
        const upload = [...server.uploads.values()].find((item) => item.id === asset);
        return { kind: "photo", body: null, photo_group_id: undefined, photo_index: undefined, photo_count: undefined, preview_hash: upload.body.preview_hash || null,
            photo_image_url: `/storage/${asset}/photo`, photo_thumbnail_url: upload.body.thumbnail_size_bytes ? `/storage/${asset}/thumbnail` : null };
    };
    const chat = () => {
        const last = server.messages.at(-1), mine = last.sender_user_id === ME;
        const latest = { body: last.body, kind: last.kind, photo_count: last.photo_count ?? null, sender_first_name: last.sender_first_name, is_mine: mine, at: last.created_at };
        return { ...SHAPES.chat, last_room_sequence: last.room_sequence, last_read_sequence: last.room_sequence, updated_at: last.created_at,
            ...Object.fromEntries(Object.entries(latest).flatMap(([key, value]) => [[`last_message_${key}`, value], [`last_regular_message_${key}`, value]])) };
    };
    await page.route("**/storage/**", async (route) => {
        const [, , asset, part] = new URL(route.request().url()).pathname.split("/");
        if (route.request().method() !== "PUT") return route.fulfill({ path: photo(1), contentType: "image/jpeg" });
        server.puts.push(`${asset}/${part}`);
        await server.hold;
        const refusal = server.refusePut?.(asset, part);
        return route.fulfill({ status: refusal || 200, body: "" });
    });
    await page.route("**/api/v1/**", async (route) => {
        const request = route.request(), url = new URL(request.url()), method = request.method();
        const name = url.pathname.replace("/api/v1", "").replace(`/users/${ME}`, "").replace(`/chats/${CHAT}`, "/room");
        const body = request.postData() && request.headers()["content-type"]?.includes("json") ? request.postDataJSON() : null;
        server.requests.push({ name: `${method} ${name}`, body, query: Object.fromEntries(url.searchParams), version: request.headers()["x-client-version"] });
        const refusal = server.refuse(`${method} ${name}`, body);
        if (refusal) return json(route, ...refusal);
        if (name === "/auth/session") return json(route, 200, { user: { id: ME } });
        if (name === "/config") return json(route, 200, { enable_chats: true, enable_web_chats: true, chat_photo_groups_enabled: true, ...server.config });
        if (name === "/profile") return json(route, 200, { user_id: ME, first_name: "Ana", last_name: "", username: "ana", aura_points: 0 });
        // What the app reads behind the chat as it starts.
        const start = { "": { id: ME, first_name: "Ana" }, "/feed": [], "/classmates": [], "/questions/unanswered": { questions: [] }, "/stories": { authors: [], server_time: at(0) },
            "/classmates/status": { is_unlocked: true, lock_reasons: [], votes_cast: 0, required_votes: 0 }, "/auth/passkey/status": { registered: true, credentialCount: 1 } }[name];
        if (start && method === "GET") return json(route, 200, start);
        if (name === "/chats") return json(route, 200, { items: [chat()] });
        if (name === "/room") return json(route, 200, { chat: chat(), members: SHAPES.members, daily_row: null, active_call: null, included: null });
        if (name === "/room/history") return json(route, 200, { mode: "save", next_after_sequence: null,
            items: server.messages.map((row) => ({ room_sequence: row.room_sequence, history_expires_at: null, cleared: false, saved_in_chat: false, saved_by: null })) });
        if (name === "/room/read") return json(route, 200, { last_read_sequence: body.through_sequence });
        if (name === "/room/messages" && method === "GET") {
            const limit = Number(url.searchParams.get("limit") || 50), after = url.searchParams.get("after_sequence");
            // Whole numbers only (422 otherwise), and a page never ends inside a block.
            if (after !== null && !/^\d+$/.test(after)) return json(route, 422, { detail: [{ type: "int_parsing", loc: ["query", "after_sequence"], msg: "Input should be a valid integer" }] });
            const found = after === null ? server.messages.slice(-limit) : server.messages.filter((row) => row.room_sequence > Number(after));
            let end = Math.min(limit, found.length);
            while (after !== null && end < found.length && found[end].photo_group_id && found[end].photo_group_id === found[end - 1].photo_group_id) end += 1;
            const items = found.slice(0, end);
            return json(route, 200, { items, next_before_sequence: null, latest_sequence: Math.max(Number(after || 0), ...items.map((row) => row.room_sequence)) });
        }
        if (name === "/chat-media-uploads") {
            if (!server.uploads.has(body.client_request_id)) server.uploads.set(body.client_request_id, { id: id(5000 + server.uploads.size), body, ready: false });
            const upload = server.uploads.get(body.client_request_id), address = (part) => (upload.ready ? "" : `${url.origin}/storage/${upload.id}/${part}`);
            return json(route, 201, { ...SHAPES.upload, media_asset_id: upload.id, upload_url: address("photo"), already_finalized: upload.ready,
                ...(body.thumbnail_size_bytes ? { thumbnail_upload_url: address("thumbnail") } : { thumbnail_upload_url: null, thumbnail_required_headers: null }) });
        }
        const finalized = /^\/chat-media-uploads\/([^/]+)\/finalize$/.exec(name)?.[1];
        if (finalized) {
            [...server.uploads.values()].find((item) => item.id === finalized).ready = true;
            return json(route, 200, { ...SHAPES.finalized, media_asset_id: finalized });
        }
        if (name === "/room/photo-messages") {
            const { status, rows } = server.create(body.photos.map((item, index) => ({ ...pictureOf(item.media_asset_id), client_request_id: item.client_request_id,
                photo_group_id: body.photo_group_id, photo_index: index, photo_count: body.photos.length, reply_to_message_id: index ? null : body.reply_to_message_id })));
            await server.beforeAnswer?.(rows);
            return json(route, status, { items: rows });
        }
        // ChatMediaMessagesCreateRequest: a long video is one item with several parts, and only those carry clip_* fields.
        if (name === "/room/media-messages") {
            const { status, rows } = server.create(body.items.flatMap(({ parts }, index) => parts.map((part, clip) => ({ ...pictureOf(part.media_asset_id), client_request_id: part.client_request_id,
                photo_group_id: body.photo_group_id, photo_index: index, photo_count: body.items.length, reply_to_message_id: index || clip ? null : body.reply_to_message_id,
                ...(parts.length > 1 && { clip_group_id: parts[0].client_request_id, clip_index: clip, clip_count: parts.length }) }))));
            await server.beforeAnswer?.(rows);
            return json(route, status, { items: rows });
        }
        // docs/web-media-contract.md: 25 s come back as two clips.
        const ingest = /^\/media-ingests(?:\/([^/]+))?(\/finalize)?$/.exec(name);
        if (ingest) {
            server.ingests ||= new Map();
            if (method === "POST" && !ingest[1]) server.ingests.set(id(7000 + server.ingests.size), body);
            const known = ingest[1] || [...server.ingests.keys()].at(-1), asked = server.ingests.get(known), count = Math.ceil(asked.duration_ms / 15_000);
            const segments = Array.from({ length: count }, (_, index) => ({ media_asset_id: id(Number(known.slice(0, 8)) * 10 + index), content_type: "video/mp4", duration_ms: asked.duration_ms / count, size_bytes: 1000 }));
            if (ingest[1] && !ingest[2]) for (const segment of segments) (server.clips ||= {})[segment.media_asset_id] = segment.duration_ms;
            return json(route, method === "POST" && !ingest[1] ? 201 : 200, {
                ingest_id: known, client_request_id: asked.client_request_id, failure_code: null, failure_message: null, poll_after_ms: 100,
                ...(!ingest[1] ? { state: "upload_pending", upload_url: `${url.origin}/storage/${known}/video`, upload_method: "PUT", required_headers: { "Content-Type": "video/webm" }, already_uploaded: false, segments: [] }
                    : ingest[2] ? { state: "processing", segments: [] } : { state: "ready", segments }),
            });
        }
        if (name === "/room/messages") {
            const { status, rows } = server.create([{ ...(body.media_asset_id ? pictureOf(body.media_asset_id) : { kind: "text", body: body.body }), client_request_id: body.client_request_id }]);
            // Everyone in the chat hears of each message, its sender too.
            if (body.media_asset_id) await created(page, rows[0]);
            return json(route, status, rows[0]);
        }
        return json(route, 404, { detail: "Not found" });
    });
    await page.addInitScript(() => {
        window.EventSource = class {
            constructor(url) { this.url = url; this.readyState = 1; this.named = {}; if (String(url).includes("/chat-events")) window.stream = this; }
            addEventListener(name, listener) { this.named[name] = listener; }
            close() { this.readyState = 2; }
        };
    });
    await page.goto(`/app/?tab=chats&chat=${CHAT}`);
    await expect(page.locator(".chat-timeline").getByText("send the pictures")).toBeVisible();
    await expect.poll(() => page.evaluate(() => Boolean(window.stream))).toBe(true);
    await expect(page.locator(".chat-room-status")).toHaveText("");
    return server;
}

/** publish_chat_event's frame. */
const event = (page, type, extra = {}) => page.evaluate((data) => window.stream.named.chat({ data: JSON.stringify(data), lastEventId: data.id }), {
    id: `${CHAT}:${extra.room_sequence ?? Math.random()}`, type, chat_id: CHAT, room_sequence: null, message_id: null, message_kind: null, view_once: null,
    actor_user_id: NOAH, read_through_sequence: null, sent_at: new Date().toISOString(), ...extra,
});
/** One event for a whole block, at its last photo. */
const created = (page, last, extra = {}) => event(page, "message_created", {
    room_sequence: last.room_sequence, message_id: last.id, message_kind: last.kind, view_once: false, actor_user_id: last.sender_user_id,
    photo_group_id: last.photo_group_id, photo_index: last.photo_index, photo_count: last.photo_count, ...extra,
});

const strip = (page) => page.locator(".chat-group-strip li");
const send = (page) => page.getByRole("button", { name: "Send message", exact: true });
const retry = (page) => page.getByRole("button", { name: "Not sent. Tap to retry" });
const asked = (server, name) => server.requests.filter((request) => request.name === name);
const saved = (page) => page.evaluate(async ({ source, user }) => (await (await import(source)).listChatMediaOutbox(user))
    .map(({ attempts, next_attempt_at }) => ({ attempts, wait: next_attempt_at - Date.now() })), { source: modulePath("chat/outbox.js"), user: ME });

async function pick(page, numbers) {
    await page.locator("[data-open-chat-media]").click();
    await page.locator(".chat-media-file-input").setInputFiles(numbers.map(photo));
    await expect(strip(page)).toHaveCount(numbers.length);
    await expect(send(page)).toBeEnabled();
}

test("several photos go as the server takes them, and its answer and its live event make one block", async ({ page }) => {
    const server = await room(page);
    // The sender's own event can come before the answer to the send.
    server.beforeAnswer = async (rows) => { await created(page, rows.at(-1)); await expect.poll(() => asked(server, "GET /room/messages").filter((request) => request.query.after_sequence === "2").length).toBeGreaterThan(0); };
    const asks = page.locator(`[data-message-id="${id(1002)}"]`);
    await asks.getByRole("button", { name: "Message actions" }).click();
    await asks.getByRole("button", { name: "Reply" }).click();
    await pick(page, [1, 2, 3]);
    await page.locator(".chat-composer textarea").fill("from today");
    await send(page).click();
    await expect(page.locator(".chat-group-block.tiles-3")).toHaveCount(1);
    await expect.poll(() => asked(server, "POST /room/messages").length).toBe(1);

    const uploads = asked(server, "POST /chat-media-uploads").map((request) => request.body);
    expect(uploads).toHaveLength(3);
    for (const body of uploads) {
        // ChatMediaUploadCreateRequest: its names, types and limits.
        expect(Object.keys(body).sort()).toEqual(["client_request_id", "content_type", "preview_hash", "size_bytes", "thumbnail_size_bytes", "view_once"]);
        expect(body).toMatchObject({ content_type: "image/jpeg", view_once: false, client_request_id: expect.stringMatching(UUID) });
        expect(body.size_bytes).toBeGreaterThan(0);
        expect(body.size_bytes).toBeLessThanOrEqual(8 * 1024 * 1024);
        expect(body.thumbnail_size_bytes).toBeLessThanOrEqual(1024 * 1024);
        expect(body.preview_hash).toMatch(/^[A-Za-z0-9+/]+={0,2}$/);
        expect(body.preview_hash.length).toBeLessThanOrEqual(64);
    }
    // ChatPhotoMessagesCreateRequest.
    const [post, ...more] = asked(server, "POST /room/photo-messages");
    expect(more).toHaveLength(0);
    expect(post.version).toMatch(/^web-v\d+$/);
    expect(Object.keys(post.body).sort()).toEqual(["photo_group_id", "photos", "reply_to_message_id", "timezone"]);
    expect(post.body).toMatchObject({ photo_group_id: expect.stringMatching(UUID), reply_to_message_id: id(1002), timezone: expect.stringMatching(/^.{1,64}$/) });
    expect(post.body.photos.map((item) => Object.keys(item).sort())).toEqual(Array(3).fill(["client_request_id", "media_asset_id"]));
    expect(new Set(post.body.photos.flatMap(Object.values)).size).toBe(6);
    expect(asked(server, "POST /room/messages")[0].body).toMatchObject({ body: "from today", client_request_id: expect.stringMatching(UUID) });

    // One row for the block, one for the words, nothing left waiting.
    await expect(page.locator(".chat-message.mine")).toHaveCount(2);
    await expect(page.locator(".chat-message.mine").last().locator(".chat-bubble p")).toHaveText("from today");
    await expect(page.locator(".chat-message.mine.sent")).toHaveCount(2);
    await expect(page.locator(".chat-message.mine").first().locator(".chat-reply-preview")).toHaveCount(1);
    await expect.poll(() => saved(page)).toEqual([]);
    expect(asked(server, "GET /room/messages").every((request) => /^\d*$/.test(request.query.after_sequence || ""))).toBe(true);
});

test("a block that arrives live is one message, and so are a reaction to it and its removal", async ({ page }) => {
    const server = await room(page);
    const photos = received(3, 5);
    server.messages.push(...photos);
    await created(page, photos.at(-1));
    const row = page.locator(`[data-list-key="photos:${id(9)}"]`);
    await expect(row.locator(".chat-group-tile")).toHaveCount(4);
    await expect(row.locator(".chat-group-more")).toHaveText("+1");
    await expect(page.locator(".chat-message.theirs")).toHaveCount(3);
    await expect.poll(() => asked(server, "POST /room/read").at(-1)?.body.through_sequence).toBe(7);

    // An older app reacts to photo 3; the page read for it runs on to the block's end.
    const reacted = server.messages.find((item) => item.id === photos[2].id);
    Object.assign(reacted, { reaction_count: 1, reaction_summary: { love: 1 } });
    await event(page, "message_reaction_changed", { room_sequence: reacted.room_sequence, message_id: reacted.id });
    await expect(row.locator(".chat-reaction-count")).toHaveText("1");
    await expect(row.locator(".chat-group-tile")).toHaveCount(4);

    // Unsend: one event for each photo, and rows that keep their place in the block.
    server.messages = server.messages.map((item) => (item.photo_group_id === id(9)
        ? message(item.room_sequence, { kind: "tombstone", status: "deleted_by_author", photo_group_id: item.photo_group_id, photo_index: item.photo_index, photo_count: 5 }) : item));
    for (const item of photos) await event(page, "message_deleted", { message_id: item.id });
    await expect(page.locator(".chat-group-block")).toHaveCount(0);
    await expect(page.getByText("Message removed")).toHaveCount(1);
});

test("photos and videos in one message are one block, whatever this account may send itself", async ({ page }) => {
    const server = await room(page);
    // What chat_media_groups_enabled sends: a video among them has the block's photo_* fields too.
    const mixed = received(3, 4, (index) => (index === 1 ? {
        kind: "video", photo_image_url: null, photo_thumbnail_url: null, video_url: "/tests/fixtures/for-you/clip1-480.mp4", video_thumbnail_url: "/tests/fixtures/for-you/clip1-poster.jpg",
        video_state: "ready", video_duration_ms: 4000,
    } : {}));
    server.messages.push(...mixed);
    await created(page, mixed.at(-1));
    const block = page.locator(`[data-list-key="photos:${id(9)}"]`);
    await expect(block.locator(".chat-group-tile")).toHaveCount(4);
    await expect(block.getByRole("button", { name: "Video 2 of 4" }).locator(".chat-group-length")).toHaveText("0:04");
    await expect(page.locator(".chat-message-media.video")).toHaveCount(0);
    await expect(page.getByText("Update Valid to see this message")).toHaveCount(0);
    server.messages = server.messages.map((item) => (item.photo_group_id === id(9)
        ? message(item.room_sequence, { kind: "tombstone", status: "deleted_by_author", photo_group_id: id(9), photo_index: item.photo_index, photo_count: 4 }) : item));
    await event(page, "message_deleted", { message_id: mixed[1].id });
    await expect(page.getByText("Message removed")).toHaveCount(1);
});

test("with the switch off the photos go one by one, and one left over can still be sent", async ({ page }) => {
    let full = true;
    const server = await room(page, { refuse: (name, body) => {
        if (name === "POST /room/photo-messages") return [404, { detail: "Not found" }];
        if (name === "POST /room/messages" && body.media_asset_id && full && server.messages.length > 3) return [403, { detail: { code: "chat_restricted", message: "You can't send messages right now" } }];
        return null;
    } });
    await pick(page, [1, 2, 3]);
    await send(page).click();
    await expect.poll(() => asked(server, "POST /room/messages").length).toBe(3);
    await expect(page.locator(".chat-message.mine .chat-message-media.photo")).toHaveCount(3);
    await expect(retry(page)).toHaveCount(1);
    full = false;
    await retry(page).click();
    await expect.poll(() => server.messages.length).toBe(5);
    await expect(page.locator(".chat-message.mine.sent .chat-message-media.photo")).toHaveCount(3);
    await expect(retry(page)).toHaveCount(0);
    const [post] = asked(server, "POST /room/photo-messages");
    const singles = asked(server, "POST /room/messages").map((request) => request.body);
    // The block's own ids, so nothing is sent twice.
    expect([...new Set(singles.map((body) => body.client_request_id))]).toEqual(post.body.photos.map((item) => item.client_request_id));
    await expect.poll(() => saved(page)).toEqual([]);
});

test("one photo that can't upload holds the block; the retry sends only that one", async ({ page }) => {
    const server = await room(page);
    server.refusePut = (asset, part) => (asset === id(5001) && part === "photo" ? 400 : 0);
    await pick(page, [1, 2, 3]);
    await send(page).click();
    await expect(retry(page)).toHaveCount(1);
    await expect(page.locator(".chat-group-block.tiles-3")).toHaveCount(1);
    expect(asked(server, "POST /room/photo-messages")).toHaveLength(0);
    const before = server.puts.length;
    server.refusePut = null;
    await retry(page).click();
    await expect.poll(() => asked(server, "POST /room/photo-messages").length).toBe(1);
    await expect(retry(page)).toHaveCount(0);
    // What had already gone up is not sent again.
    expect(server.puts.slice(0, before).filter((put) => server.puts.slice(before).includes(put))).toEqual([`${id(5001)}/photo`]);
    expect(asked(server, "POST /room/photo-messages")[0].body.photos.map((item) => item.media_asset_id)).toEqual([...server.uploads.values()].map((upload) => upload.id));
    await expect(page.locator(".chat-message.mine")).toHaveCount(1);
});

test("an upload the server is still finishing is waited for, not sent again", async ({ page }) => {
    // The first answer is lost on the way; the server goes on, and says so twice (chat_media_processing).
    const answers = [[504, { detail: "Gateway Timeout" }], ...Array(2).fill([409, { detail: { code: "chat_media_processing", message: "This upload is already processing" } }])];
    const server = await room(page, { refuse: (name) => (name === `POST /chat-media-uploads/${id(5000)}/finalize` ? answers.shift() : null) });
    await pick(page, [1, 2]);
    await send(page).click();
    await expect(retry(page)).toHaveCount(1);
    await retry(page).click();
    await expect.poll(() => asked(server, "POST /room/photo-messages").length, { timeout: 15_000 }).toBe(1);
    await expect(retry(page)).toHaveCount(0);
    expect(answers).toEqual([]);
    expect(server.puts.filter((put) => put === `${id(5000)}/photo`)).toHaveLength(1);
});

test("too many messages waits as long as the server asks; a refusal waits for the person", async ({ page }) => {
    let answer = [429, { detail: "Messages are being sent too quickly. Try again in a moment." }, { "Retry-After": "60" }];
    const server = await room(page, { refuse: (name) => (name === "POST /room/photo-messages" ? answer : null) });
    await pick(page, [1, 2]);
    await send(page).click();
    await expect(retry(page)).toHaveCount(1);
    await expect.poll(async () => (await saved(page))[0]?.attempts).toBe(1);
    expect((await saved(page))[0].wait).toBeGreaterThan(50_000);

    // Not in this chat any more: the same answer every time, so it isn't asked again by itself, or one by one.
    answer = [403, { detail: { code: "chat_forbidden", message: "You are not a member of this chat" } }];
    await retry(page).click();
    await expect.poll(async () => (await saved(page))[0]?.attempts).toBe(4);
    await expect(retry(page)).toHaveCount(1);
    expect(asked(server, "POST /room/photo-messages")).toHaveLength(2);
    expect(asked(server, "POST /room/messages")).toHaveLength(0);
    answer = null;
    await retry(page).click();
    await expect.poll(() => asked(server, "POST /room/photo-messages").length).toBe(3);
    await expect(page.locator(".chat-message.mine.sent .chat-group-block")).toHaveCount(1);
    await expect(retry(page)).toHaveCount(0);
    const posts = asked(server, "POST /room/photo-messages").map((request) => request.body);
    expect(posts[2]).toEqual(posts[0]);
    // Uploaded once for all three tries.
    expect(server.puts).toHaveLength(4);
});

const clip = path.join(here, "fixtures/for-you/post/clip.webm");
/** Each video picked says it is this long. */
const lasting = (page, seconds) => page.evaluate((value) => Object.defineProperty(HTMLVideoElement.prototype, "duration", { configurable: true, get: () => value }), seconds);
async function pickMix(page, files) {
    await page.locator("[data-open-chat-media]").click();
    await page.locator(".chat-media-file-input").setInputFiles(files);
    await expect(strip(page)).toHaveCount(files.length);
    await expect(send(page)).toBeEnabled();
}

test("photos and videos go in one request, and its answer and its live event make one block", async ({ page }) => {
    const server = await room(page, { config: { chat_media_groups_enabled: true, enable_web_media_ingest: true } });
    server.beforeAnswer = async (rows) => { await created(page, rows.at(-1), { block_message_count: rows.length }); await expect.poll(() => asked(server, "GET /room/messages").filter((request) => request.query.after_sequence === "2").length).toBeGreaterThan(0); };
    await lasting(page, 25);
    await pickMix(page, [photo(1), clip, photo(2)]);
    await page.locator(".chat-composer textarea").fill("from today");
    await send(page).click();
    await expect.poll(() => asked(server, "POST /room/messages").length).toBe(1);

    const [post, ...more] = asked(server, "POST /room/media-messages");
    expect(more).toHaveLength(0);
    expect(asked(server, "POST /room/photo-messages")).toHaveLength(0);
    expect(Object.keys(post.body).sort()).toEqual(["items", "photo_group_id", "reply_to_message_id", "timezone"]);
    expect(post.body).toMatchObject({ photo_group_id: expect.stringMatching(UUID), reply_to_message_id: null, timezone: expect.stringMatching(/^.{1,64}$/) });
    expect(post.body.items.map((item) => [Object.keys(item), item.parts.length])).toEqual([[["parts"], 1], [["parts"], 2], [["parts"], 1]]);
    const parts = post.body.items.flatMap((item) => item.parts);
    for (const part of parts) expect(part).toEqual({ media_asset_id: expect.stringMatching(UUID), client_request_id: expect.stringMatching(UUID) });
    expect(new Set(parts.flatMap(Object.values)).size).toBe(8);
    expect(asked(server, "POST /media-ingests").map((request) => request.body)).toEqual([{ purpose: "chat", content_type: "video/webm", size_bytes: 14509, view_once: false, client_request_id: expect.stringMatching(UUID), duration_ms: 25_000 }]);

    // One row of three, its long video whole and still being made ready for browsers.
    await expect(page.locator(".chat-message.mine.sent")).toHaveCount(2);
    await expect(page.locator(".chat-message.mine")).toHaveCount(2);
    const row = page.locator(".chat-message.mine").first();
    await expect(row.locator(".chat-group-tile")).toHaveCount(3);
    await expect(row.getByRole("button", { name: "Video 2 of 3" })).toHaveAttribute("aria-description", "Processing…");
    await expect(row.locator(".chat-group-length")).toHaveText("0:25");
    await expect.poll(() => saved(page)).toEqual([]);
});

test("a lost answer is asked for again with the same request, and nothing is there twice", async ({ page }) => {
    const answers = [[504, { detail: "Gateway Timeout" }]];
    const server = await room(page, { config: { chat_media_groups_enabled: true, enable_web_media_ingest: true }, refuse: (name) => (name === "POST /room/media-messages" ? answers.shift() : null) });
    await pickMix(page, [photo(1), clip]);
    await send(page).click();
    await expect(retry(page)).toHaveCount(1);
    await retry(page).click();
    await expect.poll(() => asked(server, "POST /room/media-messages").length).toBe(2);
    const [first, second] = asked(server, "POST /room/media-messages");
    expect(second.body).toEqual(first.body);
    await expect(retry(page)).toHaveCount(0);
    await expect(page.locator(".chat-message.mine.sent .chat-group-tile")).toHaveCount(2);
    expect(asked(server, "POST /media-ingests")).toHaveLength(1);
});

test("where the server takes only photos together, each video is its own message, once", async ({ page }) => {
    const server = await room(page, { config: { enable_web_media_ingest: true } });
    await lasting(page, 25);
    await pickMix(page, [clip, photo(1), photo(2), clip]);
    await send(page).click();
    // Everyone in the chat hears of each, and those events can come before the answers.
    await expect.poll(() => server.messages.length, { timeout: 15_000 }).toBe(8);
    expect(asked(server, "POST /room/media-messages")).toHaveLength(0);
    expect(server.messages.slice(2).map((row) => row.kind)).toEqual(["video", "video", "photo", "photo", "video", "video"]);
    await expect(page.locator(".chat-message.mine.sent")).toHaveCount(5);
    await expect(page.locator(".chat-message.mine")).toHaveCount(5);
    const drawn = await page.locator(".chat-message.mine").evaluateAll((rows) => rows.map((row) => row.querySelector(".chat-group-block") ? "photos" : row.querySelector(".chat-message-media.video") ? "video" : "?"));
    expect(drawn).toEqual(["video", "video", "photos", "video", "video"]);
    await expect.poll(() => saved(page)).toEqual([]);
});
