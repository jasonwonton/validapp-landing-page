import assert from "node:assert/strict";
import test from "node:test";
import {
    ClipModel, POST_TEXT_MAX, TEXT_COLORS, TEXT_FONTS, carouselTextPayloads, clipSeconds, clock, clockTenths, fitted, importMessage,
    keptText, limitText, movedText, newText, nextStyle, renderSize, saveText, textFrame, textPayload, textPlacement, textShows, textTiming,
    untouchedSource, videoTextPayloads,
} from "../../app/for-you/post-editor-model.js";
import { webmWithDuration } from "../../app/for-you/post-editor-sources.js";
import { wrapLines } from "../../app/for-you/post-text-render.js";

// The clip editor's timeline and the texts, as ForYouRecorderModel.swift,
// ForYouTextOverlay.swift and PostTextOverlayPayload.swift have them.

const near = (actual, expected, within = 1e-6) => assert.ok(Math.abs(actual - expected) <= within, `${actual} is not ${expected}`);
const take = (model, to, from = 0, extra = {}) => model.add({ source: "a", from, to, ...extra });

test("times read as the iPhone's", () => {
    assert.deepEqual([clock(7.9), clock(83), clock(-1)], ["0:07", "1:23", "0:00"]);
    assert.deepEqual([clockTenths(7.35), clockTenths(61), clockTenths(NaN), clockTenths(0.3)], ["0:07.3", "1:01.0", "0:00.0", "0:00.3"]);
});

test("takes add up at their speed; the limit is the length, or a shorter sound", () => {
    const model = new ClipModel({ length: 15 });
    assert.equal(take(model, 0.05), null);
    take(model, 4);
    model.speed = 2;
    take(model, 8, 4);
    near(model.recordedSeconds, 6);
    near(model.takeLimitSeconds, 18);
    assert.deepEqual(model.starts, [0, 4]);
    model.soundRemaining = 9.4;
    near(model.limitSeconds, 9.4);
    assert.equal(model.canChangeSpeed, false);
    assert.equal(model.lengthNote(60), "This sound is 9 s, so your video can be up to 9 s.");
    model.soundRemaining = 14.8;
    assert.equal(model.lengthNote(15), null);
});

test("trim: at least 0.3 s, inside the take's own part, and never past the post's length", () => {
    const model = new ClipModel({ length: 15 });
    take(model, 10);
    const second = take(model, 14, 10);
    model.setTrim(second.id, 2, 13);
    assert.deepEqual([second.trimStart, second.trimEnd], [10, 13]);
    model.setTrim(second.id, 12.9, 13);
    near(second.trimEnd - second.trimStart, 0.3);
    const upload = new ClipModel();
    const clip = upload.addLibrary({ source: "b", seconds: 90 });
    assert.deepEqual([clip.trimStart, clip.trimEnd, upload.length], [0, 60, 60]);
    upload.setTrim(clip.id, 20, 90);
    near(clipSeconds(clip), 60);
    near(clip.trimEnd, 90);
    assert.equal(upload.addLibrary({ source: "c", seconds: 5 }), null);
});

test("split only at the playhead, away from the ends; both halves keep speed and sound", () => {
    const model = new ClipModel();
    const clip = take(model, 6);
    model.setMuted(clip.id, true);
    model.setSpeed(clip.id, 0.5);
    assert.equal(model.split(clip.id, 0.2), null);
    const at = model.locate(4);
    near(at.seconds, 2);
    const second = model.split(clip.id, at.seconds);
    assert.deepEqual([clip.trimEnd, second.trimStart, second.trimEnd, second.muted, second.speed], [2, 2, 6, true, 0.5]);
    near(model.recordedSeconds, 12);
    model.move(second.id, -1);
    assert.equal(model.index(second.id), 0);
    model.move(second.id, -1);
    assert.equal(model.index(second.id), 0);
});

test("a slower clip that no longer fits is refused, not cut", () => {
    const model = new ClipModel({ length: 15 });
    const clip = take(model, 10);
    assert.equal(model.setSpeed(clip.id, 0.5), false);
    assert.equal(clip.speed, 1);
    assert.equal(model.setSpeed(clip.id, 2), true);
});

test("the recording posts as it is only when nothing was changed", () => {
    const lengths = () => 8;
    const whole = () => { const model = new ClipModel(); take(model, 3); take(model, 8, 3); return model; };
    assert.equal(untouchedSource(whole(), { lengths }), "a");
    assert.equal(untouchedSource(whole(), { lengths, sound: {} }), null);
    const changes = [
        (model) => model.removeLast(),
        (model) => model.move(model.clips[0].id, 1),
        (model) => model.setMuted(model.clips[0].id, true),
        (model) => model.setSpeed(model.clips[1].id, 2),
        (model) => model.setTrim(model.clips[0].id, 0, 2),
        (model) => model.saveText(newText({ text: "hi" })),
        (model) => model.add({ source: "b", to: 2 }),
    ];
    for (const change of changes) {
        const model = whole();
        change(model);
        assert.equal(untouchedSource(model, { lengths }), null, String(change));
    }
    const split = whole();
    split.split(split.clips[0].id, 1.5);
    assert.equal(untouchedSource(split, { lengths }), "a");
});

test("the made video: portrait for a library clip, the camera's own shape otherwise", () => {
    const model = new ClipModel();
    take(model, 2);
    assert.deepEqual(renderSize(model.clips, () => ({ width: 1280, height: 720 })), { width: 1280, height: 720 });
    model.addLibrary({ source: "b", seconds: 2 });
    assert.deepEqual(renderSize(model.clips, () => ({ width: 1280, height: 720 })), { width: 720, height: 1280 });
    assert.deepEqual(fitted(1280, 720, { width: 720, height: 1280 }), { x: 0, y: 437.5, width: 720, height: 405 });
});

test("what Upload says about the videos left out", () => {
    assert.equal(importMessage({ added: 2 }), null);
    assert.equal(importMessage({ added: 1, tooLarge: 1 }), "Some videos couldn't be added. Choose files under 512 MB.");
    assert.equal(importMessage({ added: 0, noRoom: 2 }), "Your video is full. Delete or trim a clip to add more.");
    assert.equal(importMessage({ added: 1, noRoom: 1 }), "Your video is full: 1 more video didn't fit.");
    assert.equal(importMessage({ added: 1, unread: 2 }), "2 videos couldn't be added. Try them again.");
    assert.equal(importMessage({ added: 0, unread: 1 }), "Those videos couldn't be added. Try them again.");
});

test("five texts at most; an emptied one goes; the words are cut to the limit by what people see", () => {
    const model = new ClipModel();
    take(model, 5);
    for (let index = 0; index < 6; index += 1) assert.equal(model.saveText(newText({ text: `t${index}` })), index < 5);
    assert.equal(model.canAddText, false);
    assert.equal(model.saveText({ ...model.texts[0], text: "  " }), false);
    assert.equal(model.texts.length, 4);
    const family = "👨‍👩‍👧‍👦";
    assert.equal(limitText(family.repeat(3), 2), family.repeat(2));
    // Hidden marks can't carry words past what the server reads.
    assert.ok([...limitText(`a${"\u0301".repeat(3000)}b`, 120)].length <= 2048);
    assert.equal(keptText(newText({ text: ` ${"x".repeat(130)} ` })).text.length, 120);
    const list = [];
    assert.equal(saveText(list, newText({ text: "x" }), { room: 0 }), false);
});

test("a text's place: the frame around the picture, snapping, and its range", () => {
    assert.deepEqual(textFrame(720, 1280), { x: 0, y: 0, width: 720, height: 1280 });
    const wide = textFrame(1280, 720);
    near(wide.height, 1280 / (9 / 16));
    near(wide.y, (720 - wide.height) / 2);
    const placed = textPlacement(newText({ x: 0.25, y: 0.5, scale: 2, size: 1.5 }), textFrame(1080, 1920));
    near(placed.x, 270);
    near(placed.fontSize, 1080 * 0.075 * 3);
    near(placed.wrapWidth, 1080 * 0.84 * 2);
    const moved = movedText(newText({ x: 0.4 }), { dx: 0.11, dy: 2, magnification: 9, rotation: 0.03 });
    assert.deepEqual([moved.text.x, moved.snappedX, moved.text.y, moved.text.scale, moved.text.rotation], [0.5, true, 0.95, 4, 0]);
});

test("timing stays in the post, at least 0.3 s; an end at the end is no end", () => {
    assert.deepEqual(textTiming(9.9, 12, 10), { start: 9.7, end: null });
    assert.deepEqual(textTiming(-1, 0.1, 10), { start: 0, end: 0.3 });
    assert.deepEqual(textTiming(2, 4, 10), { start: 2, end: 4 });
    const text = newText({ start: 2, end: 4 });
    assert.deepEqual([1.9, 2, 3.9, 4].map((at) => textShows(text, at)), [false, true, true, false]);
});

test("the server gets every word drawn, with its layout, as the iPhone sends it", () => {
    const text = newText({ id: "t", text: " hello ", start: 1.25, end: 3, style: "outline", color: "#FF3B5C", font: "neon", alignment: "left" });
    assert.deepEqual(textPayload(text), {
        position: 0, text: "hello", style: "outline", font: "neon", color: "#FF3B5C", alignment: "left", x: 0.5, y: 0.5, scale: 1, rotation: 0,
        size: 1, start_ms: 1250, end_ms: 3000,
    });
    assert.equal("end_ms" in textPayload(newText({ text: "x" })), false);
    assert.deepEqual(videoTextPayloads([newText({ text: "" }), newText({ text: "a" })]).map((item) => item.text), ["a"]);
    const photos = [{ edit: { texts: [] } }, { edit: { texts: [newText({ text: "on two" })] } }, { edit: {} }];
    assert.deepEqual(carouselTextPayloads(photos).map((item) => [item.position, item.text]), [[1, "on two"]]);
    const many = Array.from({ length: 15 }, () => ({ edit: { texts: Array.from({ length: 5 }, () => newText({ text: "x" })) } }));
    assert.equal(carouselTextPayloads(many).length, POST_TEXT_MAX);
});

test("the iPhone's fonts, colours and highlight steps", () => {
    assert.equal(TEXT_FONTS.length, 10);
    assert.equal(TEXT_COLORS.length, 14);
    assert.deepEqual(["shadow", "background", "translucent", "outline", "none"].map(nextStyle), ["background", "translucent", "shadow", "background", "background"]);
});

test("a recording's playback copy gets its length written in, once, and nothing else is changed", () => {
    // EBML header, a Segment of unknown size, Info (scale 1 ms, no duration), a Cluster.
    const info = [0x2a, 0xd7, 0xb1, 0x83, 0x0f, 0x42, 0x40, 0x4d, 0x80, 0x81, 0x61];
    const bytes = (body) => Uint8Array.from([0x1a, 0x45, 0xdf, 0xa3, 0x84, 1, 2, 3, 4, 0x18, 0x53, 0x80, 0x67, 0x01, 255, 255, 255, 255, 255, 255, 255,
        0x15, 0x49, 0xa9, 0x66, 0x80 + body.length, ...body, 0x1f, 0x43, 0xb6, 0x75, 0x01, 255, 255, 255, 255, 255, 255, 255, 9, 9]);
    const file = bytes(info);
    const { head, skip } = webmWithDuration(file, 2.5);
    assert.deepEqual([...head.slice(0, 25)], [...file.slice(0, 25)]);
    assert.deepEqual([...head.slice(25, 33)], [1, 0, 0, 0, 0, 0, 0, info.length + 11]);
    assert.deepEqual([...head.slice(33, 36)], [0x44, 0x89, 0x88]);
    assert.equal(new DataView(head.buffer).getFloat64(36), 2500);
    assert.deepEqual([...head.slice(44)], info);
    assert.deepEqual([...file.slice(skip, skip + 4)], [0x1f, 0x43, 0xb6, 0x75]);
    // One that has a length, another kind of file, or a cut-off header is left alone.
    assert.equal(webmWithDuration(bytes([...info, 0x44, 0x89, 0x84, 0, 0, 0, 0]), 2.5), null);
    assert.equal(webmWithDuration(Uint8Array.from([0, 0, 0, 24, 0x66, 0x74, 0x79, 0x70]), 2.5), null);
    assert.equal(webmWithDuration(file.slice(0, 28), 2.5), null);
});

test("text wraps between words, breaks a word too long for a line, and keeps its own line breaks", () => {
    const wrap = (text, columns) => wrapLines(text, columns, (line) => Array.from(line).length);
    assert.deepEqual(wrap("snow day at school", 9), ["snow day", "at school"]);
    assert.deepEqual(wrap("one\n\ntwo", 9), ["one", "", "two"]);
    assert.deepEqual(wrap("abcdefghij", 4), ["abcd", "efgh", "ij"]);
    // A family emoji is one letter, never split.
    assert.deepEqual(wrapLines("👨‍👩‍👧👨‍👩‍👧", 1, (line) => [...new Intl.Segmenter().segment(line)].length), ["👨‍👩‍👧", "👨‍👩‍👧"]);
});
