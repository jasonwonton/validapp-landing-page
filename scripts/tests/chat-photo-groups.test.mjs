import { test } from "node:test";
import assert from "node:assert/strict";
import { clipsOf, displayRow, groupMarkup, groupOf, groupStatusMarkup, isGroupVideo, mediaGroupsEnabled, photoGroupsEnabled, reactionTarget, roomRows, rowFor, rowKey, rowSequence } from "../../app/chat/photo-groups.js";
import { createPhotoGroups, packPhotos, unpackPhotos } from "../../app/chat/photo-group-send.js";
import { chatInboxStatus, chatPreview } from "../../app/chat/models.js";
import { createChatStore, MAX_MESSAGES_PER_CHAT } from "../../app/chat/store.js";
import { deliverPhotoGroup } from "../../app/media-delivery.js";

const text = (sequence) => ({ id: `t${sequence}`, room_sequence: sequence, kind: "text", body: "hey", status: "active", delivery_state: "sent" });
const block = (start, count, extra = () => ({})) => Array.from({ length: count }, (_, index) => ({
    id: `p${start + index}`, room_sequence: start + index, kind: "photo", status: "active", delivery_state: "sent",
    photo_group_id: `g${start}`, photo_index: index, photo_count: count, photo_image_url: `/p${start + index}.jpg`, ...extra(index),
}));
const api = { assetURL: (value) => new URL(value, "https://demo.test").href };

test("a block is one row, found by any of its photos, and ordinary messages are untouched", () => {
    const plain = [text(1), text(2)];
    assert.equal(roomRows(plain), plain);
    const messages = [text(1), ...block(2, 4), text(6)];
    const rows = roomRows(messages);
    assert.deepEqual(rows.map((row) => row.id), ["t1", "p2", "t6"]);
    assert.equal(rowSequence(rows[1]), 5);
    assert.equal(rowFor(messages, "p4").id, "p2");
    assert.equal(rowFor(messages, rowKey(rows[1])).id, "p2");
    assert.equal(rowFor(messages, "missing"), null);
    assert.deepEqual(groupOf(messages, "p4").map((photo) => photo.id), ["p2", "p3", "p4", "p5"]);
    assert.deepEqual(groupOf(messages, "t6").map((message) => message.id), ["t6"]);
    // The same key while sending and once sent, so the row stays where it is.
    const pending = block(2, 4, (index) => ({ id: `pending:${index}`, delivery_state: "sending" }));
    assert.equal(rowKey(roomRows(pending)[0]), rowKey(rows[1]));
    assert.equal(roomRows(pending)[0].delivery_state, "sending");
});

test("one photo left is an ordinary photo; a removed one removes the block with one line", () => {
    const [first] = block(2, 3);
    assert.deepEqual(roomRows([first]), [first]);
    const removed = block(2, 3, (index) => (index === 1 ? { kind: "tombstone", status: "deleted_by_author" } : {}));
    const rows = roomRows([text(1), ...removed]);
    assert.equal(rows.length, 2);
    assert.deepEqual([rows[1].kind, rows[1].status, rows[1].group_photos], ["tombstone", "deleted_by_author", null]);
    assert.equal(rowFor(removed, "p4").id, "p2");
});

test("a block's reactions are its photos' together, and a new one goes where the viewer's is", () => {
    const messages = block(2, 3, (index) => (index === 2 ? { reaction_count: 2, reaction_summary: { love: 2 }, current_user_reaction: "love" }
        : index === 0 ? { reaction_count: 1, reaction_summary: { love: 1 } } : {}));
    const row = displayRow(roomRows(messages)[0], (message) => message);
    assert.deepEqual([row.reaction_count, row.reaction_summary, row.current_user_reaction], [3, { love: 3 }, "love"]);
    assert.equal(reactionTarget(messages).id, "p4");
    assert.equal(reactionTarget(block(2, 3)).id, "p2");
});

test("tiles: two, three and four photos, then +N on the fourth", () => {
    const markup = (count) => groupMarkup(roomRows(block(1, count))[0], api);
    for (const [count, tiles] of [[2, 2], [3, 3], [4, 4], [7, 4]]) assert.equal(markup(count).match(/chat-group-tile/g).length, tiles);
    assert.match(markup(7), /aria-label="Photo 4 of 7"[^]*\+3</);
    assert.doesNotMatch(markup(4), /chat-group-more/);
});

// null is a photo, a number a video of that many clips (ChatMediaBlockTests.swift).
const mixed = (things, start = 1, extra = () => ({})) => {
    const rows = things.flatMap((clips, photo_index) => Array.from({ length: clips || 1 }, (_, clip_index) => ({
        kind: clips ? "video" : "photo", photo_index, ...(clips ? { video_url: "/v.mp4", video_thumbnail_url: "/c.jpg", video_state: "ready", video_duration_ms: 10_000 } : { photo_image_url: "/p.jpg" }),
        ...(clips > 1 && { clip_group_id: `long${photo_index}`, clip_index, clip_count: clips }),
    })));
    return rows.map((row, index) => ({
        id: `m${start + index}`, room_sequence: start + index, status: "active", delivery_state: "sent", photo_group_id: "mix", photo_count: things.length, ...row, ...extra(index),
    }));
};

test("photos and videos are one row, and a long video is one of its things", () => {
    const messages = [text(1), ...mixed([3, null, 1], 2), text(9)];
    const rows = roomRows(messages);
    assert.deepEqual(rows.map((row) => row.id), ["t1", "m2", "t9"]);
    assert.deepEqual(rows[1].group_items.map((item) => [item.id, item.kind, item.video_duration_ms]), [["m2", "video", 30_000], ["m5", "photo", undefined], ["m6", "video", 10_000]]);
    // Reads, reactions and saves go by every message of it, each clip too.
    assert.deepEqual(rows[1].group_photos.map((part) => part.id), ["m2", "m3", "m4", "m5", "m6"]);
    assert.equal(rowSequence(rows[1]), 6);
    assert.deepEqual(groupOf(messages, "m5").length, 5);
    assert.equal(rowFor(messages, "m4").id, "m2");
    // What a tap plays, and which videos the viewer pages to.
    assert.deepEqual(clipsOf(messages, "m2").map((clip) => clip.id), ["m2", "m3", "m4"]);
    assert.deepEqual([clipsOf(messages, "m6"), clipsOf(messages, "m5"), clipsOf(messages, "t9"), clipsOf(messages, "gone")].map((list) => list.length), [1, 1, 1, 0]);
    assert.deepEqual(messages.filter(isGroupVideo).map((message) => message.id), ["m2", "m6"]);
    // Clips are in play order whatever order they arrive in.
    assert.deepEqual(roomRows([...mixed([null, 3])].reverse())[0].group_items.map((item) => item.id), ["m1", "m2"]);
});

test("what is left alone is an ordinary photo or video, and an unsent block is one line", () => {
    const block = mixed([null, 2, 1]);
    for (const left of [[block[0]], [block[3]], block.slice(1, 3)]) assert.equal(roomRows(left), left);
    const removed = mixed([null, 3, 1], 1, (index) => (index === 2 ? { kind: "tombstone", status: "deleted_by_author" } : {}));
    assert.deepEqual(roomRows(removed).map((row) => [row.kind, row.group_items]), [["tombstone", null]]);
    // Two videos sent alone have no block to share.
    const alone = mixed([1, 1], 1, () => ({ photo_group_id: null }));
    assert.equal(roomRows(alone), alone);
    assert.equal(isGroupVideo(alone[0]), false);
});

test("a video's tile has play, its whole length and its own words", () => {
    const markup = groupMarkup(roomRows(mixed([null, 2, 1, null]))[0], api);
    assert.match(markup, /aria-label="Video 2 of 4" aria-description="Opens this video full screen"[^]*c\.jpg[^]*chat-group-play[^]*>0:20</);
    assert.match(markup, /aria-label="Photo 4 of 4" aria-description="Opens this photo full screen"/);
    assert.equal(markup.match(/chat-group-play/g).length, 2);
    // "+N" takes the marks' place on the last tile.
    const five = groupMarkup(roomRows(mixed([null, null, null, 1, 1]))[0], api);
    assert.match(five, /aria-label="Video 4 of 5"[^]*\+1</);
    assert.doesNotMatch(five, /chat-group-play|chat-group-length/);
    // Not ready until every clip of it is.
    const later = groupMarkup(roomRows(mixed([null, 2], 1, (index) => (index === 2 ? { video_url: null, video_state: "processing" } : {})))[0], api);
    assert.match(later, /aria-description="Processing…"[^]*chat-video-spinner/);
    assert.match(groupMarkup(roomRows(mixed([null, 1], 1, (index) => (index ? { video_url: null, video_state: "unavailable" } : {})))[0], api), /Open in the app to watch</);
    // An old block of photos has none of it.
    assert.doesNotMatch(groupMarkup(roomRows(block(1, 4))[0], api), /chat-group-(play|length|note)|Video/);
});

test("the words under a block still going, and the chat list's, say what was sent", () => {
    const words = (things) => /aria-label="([^"]+)"/.exec(groupStatusMarkup(roomRows(mixed(things, 1, () => ({ delivery_state: "sending" })))[0]))[1];
    assert.deepEqual([[null, null], [1, 2], [null, 1]].map(words), ["Sending photo…", "Sending videos…", "Sending photos and videos…"]);
    const line = (kind, count, videos) => chatPreview({ membership_status: "accepted", last_message_sender_first_name: "Noah", last_message_kind: kind, last_message_photo_count: count, last_message_video_count: videos });
    assert.deepEqual([line("photo", 4, null), line("photo", 4, 2), line("video", 4, 2), line("video", 3, 3), line("video", null, null), line("photo", null, null), line("video", 1, 1)],
        ["Noah sent 4 photos", "Noah sent 4 photos and videos", "Noah sent 4 photos and videos", "Noah sent 3 videos", "Noah sent a video", "Noah sent a photo", "Noah sent a video"]);
});

test("the switch is the server's: anything but true is off", () => {
    assert.deepEqual([undefined, {}, { chat_photo_groups_enabled: false }, { chat_photo_groups_enabled: "true" }, { chat_photo_groups_enabled: true }].map(photoGroupsEnabled), [false, false, false, false, true]);
    assert.deepEqual([{}, { chat_photo_groups_enabled: true }, { chat_media_groups_enabled: true }].map(mediaGroupsEnabled), [false, false, true]);
});

test("the chat list counts the photos and an older answer still says a photo", () => {
    const chat = { membership_status: "accepted", accepted_count: 3, name: "Lunch", last_message_kind: "photo", last_message_sender_first_name: "Noah" };
    assert.equal(chatPreview({ ...chat, last_message_photo_count: 4 }), "Noah sent 4 photos");
    assert.equal(chatPreview(chat), "Noah sent a photo");
    assert.equal(chatPreview({ ...chat, last_message_kind: "video", last_message_photo_count: null }), "Noah sent a video");
    assert.ok(chatInboxStatus({ ...chat, last_message_photo_count: 4 }));
});

test("the 500 message buffer never keeps part of a block", () => {
    const store = createChatStore();
    const filler = Array.from({ length: MAX_MESSAGES_PER_CHAT - 2 }, (_, index) => text(index + 5));
    store.replaceMessages("c", [...block(1, 4), ...filler]);
    assert.equal(store.messages("c")[0].id, "t5");
    store.replaceMessages("c", filler);
    store.mergeMessages("c", block(MAX_MESSAGES_PER_CHAT + 3, 4), { prepend: true });
    assert.equal(store.messages("c").at(-1).kind, "text");
});

test("a saved block gives back each photo's own bytes", async () => {
    const photos = ["one", "three"].map((name, index) => ({ file: new Blob([name]), thumbnail: index ? null : new Blob(["t"]), url: "blob:x", send_request_id: name }));
    const record = packPhotos(photos);
    assert.ok(!("url" in record.photos[0]) && !("file" in record.photos[0]));
    const back = unpackPhotos(record);
    assert.deepEqual(await Promise.all(back.map((photo) => photo.file.text())), ["one", "three"]);
    assert.equal(await back[0].thumbnail.text(), "t");
    assert.equal(back[1].thumbnail, null);
});

function server(overrides = {}) {
    const calls = { uploads: [], posts: [], singles: [], open: 0, most: 0 };
    return {
        calls,
        async createChatMediaUpload(_user, options) { calls.uploads.push(options.clientRequestId); return { media_asset_id: `asset-${options.clientRequestId}` }; },
        async putDirectUpload(_file, _session, { onProgress } = {}) {
            calls.most = Math.max(calls.most, ++calls.open);
            onProgress?.(0.5);
            await new Promise((resolve) => setTimeout(resolve, 2));
            calls.open -= 1;
        },
        async finalizeChatMediaUpload() {},
        async sendChatPhotos(_user, _chat, body) { calls.posts.push(body); return { items: body.photos.map((photo) => ({ id: photo.client_request_id })) }; },
        async sendChatMessage(_user, _chat, body) { calls.singles.push(body); return { id: body.client_request_id }; },
        ...overrides,
    };
}
const record = () => ({
    chat_id: "c", photo_group_id: "g", reply_to_message_id: "r",
    photos: ["a", "b", "c"].map((id) => ({ file: new Blob([id]), thumbnail: null, upload_request_id: `u-${id}`, send_request_id: `s-${id}` })),
});

test("photos upload two at a time, then go in one request in order", async () => {
    const fake = server(), progress = [];
    const sent = await deliverPhotoGroup(fake, "me", record(), { onProgress: (value) => progress.push(value) });
    assert.deepEqual(sent.map((message) => message.id), ["s-a", "s-b", "s-c"]);
    assert.equal(fake.calls.most, 2);
    assert.deepEqual(fake.calls.posts, [{ photo_group_id: "g", reply_to_message_id: "r", photos: ["a", "b", "c"].map((id) => ({ media_asset_id: `asset-u-${id}`, client_request_id: `s-${id}` })) }]);
    assert.deepEqual(progress, [...progress].sort((left, right) => left - right));
    assert.equal(fake.calls.singles.length, 0);
});

test("a retry uploads only what is missing and repeats every id", async () => {
    let failures = 1;
    const fake = server();
    const put = fake.putDirectUpload;
    fake.putDirectUpload = async function (...args) {
        if (fake.calls.uploads.length > 2 && failures-- > 0) throw Object.assign(new Error("offline"), { status: 0 });
        return put.apply(this, args);
    };
    const saved = record();
    await assert.rejects(deliverPhotoGroup(fake, "me", saved), { status: 0 });
    assert.equal(fake.calls.posts.length, 0);
    await deliverPhotoGroup(fake, "me", saved);
    assert.deepEqual(fake.calls.uploads, ["u-a", "u-b", "u-c", "u-c"]);
    assert.deepEqual(fake.calls.posts[0].photos.map((photo) => photo.client_request_id), ["s-a", "s-b", "s-c"]);
});

test("an upload the server still works on is asked about again, never sent over", async (t) => {
    const processing = () => { throw Object.assign(new Error("already processing"), { status: 409, detail: { code: "chat_media_processing" } }); };
    const waits = [], real = setTimeout;
    t.mock.method(globalThis, "setTimeout", (run, ms, ...rest) => real(run, ms >= 1000 ? (waits.push(ms), 0) : ms, ...rest));
    // The first answer was lost: the bytes are there, and the next finalize finds the first one running.
    const saved = () => { const value = record(); value.photos.length = 2; Object.assign(value.photos[0], { media_asset_id: "asset-u-a", file_uploaded: true }); return value; };
    let puts = 0, asked = 0;
    const counting = (finalizeChatMediaUpload) => { const fake = server({ finalizeChatMediaUpload }); const put = fake.putDirectUpload; fake.putDirectUpload = (...args) => { puts += 1; return put(...args); }; return fake; };
    const slow = counting(async (_user, asset) => { if (asset === "asset-u-a" && asked++ < 2) processing(); });
    await deliverPhotoGroup(slow, "me", saved());
    assert.equal(slow.calls.posts.length, 1);
    assert.deepEqual([puts, waits], [1, [1000, 2000]]);
    // Never done: tried again later, by itself (425), still without a second copy.
    puts = 0; waits.length = 0;
    const stuck = counting(async (_user, asset) => { if (asset === "asset-u-a") processing(); });
    await assert.rejects(deliverPhotoGroup(stuck, "me", saved()), { status: 425 });
    assert.deepEqual([puts, waits, stuck.calls.posts], [1, [1000, 2000, 4000, 8000, 15000], []]);
});

test("only a bare 404 or an id conflict sends them one by one, with the same ids", async () => {
    for (const refusal of [{ status: 404, detail: "Not found" }, { status: 409, detail: { code: "chat_idempotency_conflict" } }]) {
        const fake = server({ async sendChatPhotos() { throw Object.assign(new Error("no"), refusal); } });
        await deliverPhotoGroup(fake, "me", record());
        assert.deepEqual(fake.calls.singles.map((body) => [body.client_request_id, body.reply_to_message_id]), [["s-a", "r"], ["s-b", null], ["s-c", null]]);
    }
    for (const refusal of [{ status: 404, detail: { code: "chat_message_not_found" } }, { status: 409, detail: { code: "chat_not_active" } }, { status: 500 }]) {
        const fake = server({ async sendChatPhotos() { throw Object.assign(new Error("no"), refusal); } });
        await assert.rejects(deliverPhotoGroup(fake, "me", record()), { status: refusal.status });
        assert.equal(fake.calls.singles.length, 0);
    }
});

test("a saved block never goes out for whoever signed in after its owner", async (t) => {
    const element = () => new Proxy(function () {}, { get: (target, key) => target[key] ?? (key === Symbol.toPrimitive ? () => "" : element()), apply: () => element(), set: (target, key, value) => { target[key] = value; return true; } });
    globalThis.document = { createElement: element };
    t.after(() => { delete globalThis.document; });
    const fake = server();
    const groups = createPhotoGroups({
        api: { ...fake, sessionRevision: 1 }, store: element(), userId: () => "b", getUser: () => ({ id: "b" }), getConfig: () => ({}),
        composer: element(), room: element(), showToast() {},
    });
    const photos = record().photos;
    await groups.resume({ ...record(), id: "a:block", kind: "chat_photo_group", user_id: "a", ...packPhotos(photos) });
    assert.deepEqual([fake.calls.uploads, fake.calls.posts, fake.calls.singles], [[], [], []]);
});

// A photo, a video under 15 s, a video the server cuts into two clips, two photos.
const mix = (together) => ({
    chat_id: "c", photo_group_id: "g", reply_to_message_id: "r", together,
    photos: [["a", "photo", "1"], ["b", "video", "2"], ["c", "video", "3"], ["d", "photo", "4"], ["e", "photo", "4"]].map(([id, kind, run]) => ({
        kind, run_id: `run-${run}`, file: new Blob([id], { type: kind === "video" ? "video/mp4" : "image/jpeg" }), thumbnail: null, upload_request_id: `u-${id}`, send_request_id: `s-${id}`,
        ...(kind === "video" && { content_type: "video/mp4", duration_ms: id === "c" ? 25_000 : 8_000, ingest: id === "c" }),
    })),
});
function mediaServer(overrides = {}) {
    const fake = server({
        async createMediaIngest(_user, body) { fake.calls.uploads.push(body.client_request_id); return { ingest_id: `i-${body.client_request_id}`, state: "upload_pending", upload_url: "/up" }; },
        async finalizeMediaIngest() { return { state: "ready", segments: [{ media_asset_id: "clip-1" }, { media_asset_id: "clip-2" }] }; },
        async request(path, options) {
            fake.calls.blocks.push([path, options.method, JSON.parse(options.body)]);
            return { items: fake.calls.blocks.at(-1)[2].items.flatMap((item) => item.parts).map((part) => ({ id: part.client_request_id })) };
        },
        ...overrides,
    });
    fake.calls.blocks = [];
    return fake;
}

test("photos and videos go in one request, a long video as its clips", async () => {
    const fake = mediaServer(), saved = mix(true);
    const sent = await deliverPhotoGroup(fake, "me", saved);
    assert.equal(fake.calls.blocks.length, 1);
    const [[path, method, body]] = fake.calls.blocks;
    assert.deepEqual([path, method], ["/users/me/chats/c/media-messages", "POST"]);
    assert.deepEqual(Object.keys(body).sort(), ["items", "photo_group_id", "reply_to_message_id", "timezone"]);
    assert.deepEqual([body.photo_group_id, body.reply_to_message_id], ["g", "r"]);
    const [, second] = saved.photos[2].segment_request_ids;
    assert.deepEqual(body.items, [
        { parts: [{ media_asset_id: "asset-u-a", client_request_id: "s-a" }] },
        { parts: [{ media_asset_id: "asset-u-b", client_request_id: "s-b" }] },
        { parts: [{ media_asset_id: "clip-1", client_request_id: "s-c" }, { media_asset_id: "clip-2", client_request_id: second }] },
        { parts: [{ media_asset_id: "asset-u-d", client_request_id: "s-d" }] },
        { parts: [{ media_asset_id: "asset-u-e", client_request_id: "s-e" }] },
    ]);
    assert.equal(sent.length, 6);
    assert.equal(fake.calls.most, 2);
    assert.deepEqual([fake.calls.posts, fake.calls.singles], [[], []]);
});

test("a server that doesn't take them together gets each video, and the photos between, in order", async () => {
    const refusals = [{ status: 404, detail: "Not found" }, { status: 409, detail: { code: "chat_idempotency_conflict" } }, null];
    for (const refusal of refusals) {
        const order = [], heard = [];
        const fake = mediaServer({
            async request() { order.push("block"); throw Object.assign(new Error("no"), refusal); },
            async sendChatPhotos(_user, _chat, body) { order.push(body); return { items: body.photos.map((photo) => ({ id: photo.client_request_id })) }; },
            async sendChatMessage(_user, _chat, body) { order.push(body); return { id: body.client_request_id }; },
        });
        const saved = mix(Boolean(refusal));
        await deliverPhotoGroup(fake, "me", saved, { onSent: (messages) => heard.push(messages.length) });
        if (refusal) assert.equal(order.shift(), "block");
        const [, second] = saved.photos[2].segment_request_ids;
        assert.deepEqual(order, [
            { media_asset_id: "asset-u-a", client_request_id: "s-a", view_once: false, reply_to_message_id: "r" },
            { media_asset_id: "asset-u-b", client_request_id: "s-b", view_once: false, reply_to_message_id: null },
            { media_asset_id: "clip-1", client_request_id: "s-c", view_once: false, reply_to_message_id: null },
            { media_asset_id: "clip-2", client_request_id: second, view_once: false, reply_to_message_id: null },
            { photo_group_id: "run-4", reply_to_message_id: null, photos: ["d", "e"].map((id) => ({ media_asset_id: `asset-u-${id}`, client_request_id: `s-${id}` })) },
        ]);
        assert.deepEqual(heard, [1, 1, 2, 2]);
    }
    // Any other refusal is not a reason to send them in pieces.
    const fake = mediaServer({ async request() { throw Object.assign(new Error("no"), { status: 403, detail: { code: "chat_restricted" } }); } });
    await assert.rejects(deliverPhotoGroup(fake, "me", mix(true)), { status: 403 });
    assert.deepEqual([fake.calls.posts, fake.calls.singles], [[], []]);
});

test("sent separately, a failed one holds those after it, and the retry sends only what is left", async () => {
    let broken = true;
    const fake = mediaServer({ async finalizeMediaIngest() { if (broken) throw Object.assign(new Error("offline"), { status: 0 }); return { state: "ready", segments: [{ media_asset_id: "clip-1" }] }; } });
    const saved = mix(false);
    await assert.rejects(deliverPhotoGroup(fake, "me", saved), { status: 0 });
    assert.deepEqual(fake.calls.singles.map((body) => body.client_request_id), ["s-a", "s-b"]);
    assert.deepEqual(fake.calls.posts, []);
    assert.deepEqual(saved.photos.map((photo) => Boolean(photo.sent)), [true, true, false, false, false]);
    broken = false;
    await deliverPhotoGroup(fake, "me", saved);
    assert.deepEqual(fake.calls.singles.map((body) => [body.client_request_id, body.reply_to_message_id]), [["s-a", "r"], ["s-b", null], ["s-c", null]]);
    assert.deepEqual(fake.calls.posts.map((body) => body.photo_group_id), ["run-4"]);
});

test("saved bytes come back as they were, and a block saved before videos could go still goes out as photos", async () => {
    const poster = new Blob(["poster"], { type: "image/jpeg" }), video = new Blob(["a long video"], { type: "video/webm" }), picture = new Blob(["pic"], { type: "image/jpeg" });
    const packed = packPhotos([{ kind: "photo", file: picture, thumbnail: null }, { kind: "video", content_type: "video/webm", file: video, thumbnail: poster, url: "blob:1", clip: "blob:2" }, { kind: "photo", file: picture, thumbnail: poster }]);
    assert.ok(packed.photos.every((photo) => !photo.url && !photo.clip && !photo.file));
    const back = unpackPhotos(packed);
    assert.deepEqual(await Promise.all(back.flatMap((photo) => [photo.file, photo.thumbnail]).map(async (blob) => blob && [blob.type, await blob.text()])),
        [["image/jpeg", "pic"], null, ["video/webm", "a long video"], ["image/jpeg", "poster"], ["image/jpeg", "pic"], ["image/jpeg", "poster"]]);

    // The record as the last version wrote it: no kind, no together, no run_id.
    const old = {
        id: "me:chat-photos:g", user_id: "me", kind: "chat_photo_group", chat_id: "c", photo_group_id: "g", reply_to_message_id: null, sent_at: 1, caption: null,
        file: new Blob(["onepre", "two"], { type: "application/octet-stream" }),
        photos: [{ preview_hash: "h", upload_request_id: "u-1", send_request_id: "s-1", size: 3, thumbnail_size: 3 }, { preview_hash: null, upload_request_id: "u-2", send_request_id: "s-2", size: 3, thumbnail_size: 0 }],
    };
    const options = [], fake = mediaServer(), create = fake.createChatMediaUpload;
    fake.createChatMediaUpload = (user, value) => { options.push([value.contentType, value.sizeBytes, value.thumbnailSizeBytes]); return create(user, value); };
    await deliverPhotoGroup(fake, "me", { ...old, photos: unpackPhotos(old) });
    assert.deepEqual(options, [["image/jpeg", 3, 3], ["image/jpeg", 3, null]]);
    assert.deepEqual(fake.calls.posts, [{ photo_group_id: "g", reply_to_message_id: null, photos: [1, 2].map((n) => ({ media_asset_id: `asset-u-${n}`, client_request_id: `s-${n}` })) }]);
    assert.deepEqual([fake.calls.blocks, fake.calls.singles], [[], []]);
});
