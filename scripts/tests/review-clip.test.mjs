import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { createReviewClip } from "../../app/camera/review-clip.js";
import { hasAudioTrack } from "../../app/for-you/post-editor-sources.js";

// A clip under review plays as on the iPhone (ChatCaptureVideoPreview): with
// its sound, over and over, stopped while the app is away or a sheet is up.
// And "No sound" (ReviewVideoSoundLabel) is read from the file itself.

const settled = () => new Promise((resolve) => setImmediate(resolve));

/** A <video> in a browser that lets it play: "any", "muted" only, or "none", until a tap. */
function browser(allows = "any") {
    const video = {
        allows, src: "", muted: true, paused: true, calls: [],
        async play() {
            const allowed = this.allows === "any" || (this.allows === "muted" && this.muted);
            this.calls.push(this.muted ? "play muted" : "play");
            await null;
            if (!allowed) throw Object.assign(new Error("no"), { name: "NotAllowedError" });
            this.paused = false;
        },
        pause() { this.paused = true; },
    };
    const shown = [];
    const clip = createReviewClip(video, { onChange: () => shown.push([clip?.offer, clip?.paused]) });
    return { video, clip, shown, tap: () => { video.allows = "any"; clip.tapped(); } };
}

test("a clip plays with its sound at once, and offers nothing", async () => {
    const { video, clip } = browser();
    await clip.show("blob:one");
    assert.deepEqual([video.src, video.muted, video.paused], ["blob:one", false, false]);
    assert.deepEqual([clip.offer, clip.paused], [null, false]);
    clip.tapped();
    await settled();
    assert.deepEqual(video.calls, ["play"], "a tap for a caption leaves it alone");
});

test("a browser that wants a tap before sound plays it muted, and any tap brings the sound", async () => {
    const { video, clip, shown, tap } = browser("muted");
    await clip.show("blob:one");
    assert.deepEqual([video.muted, video.paused, clip.offer], [true, false, "sound"]);
    assert.deepEqual(shown.at(-1), ["sound", false]);
    tap();
    await settled();
    assert.deepEqual([video.muted, video.paused, clip.offer], [false, false, null]);
    assert.deepEqual(shown.at(-1), [null, false]);
});

test("one that wants a tap before anything offers to play it, with its sound", async () => {
    const { video, clip, tap } = browser("none");
    await clip.show("blob:one");
    assert.deepEqual([video.paused, clip.offer, clip.paused], [true, "play", true]);
    tap();
    await settled();
    assert.deepEqual([video.muted, video.paused, clip.offer, clip.paused], [false, false, null, false]);
});

test("a clip that can't play offers no tap that would change nothing", async () => {
    const { video, clip } = browser();
    video.play = async () => { throw Object.assign(new Error("no"), { name: "NotSupportedError" }); };
    await clip.show("blob:one");
    assert.equal(clip.offer, null);
    assert.equal(video.muted, false);
});

test("it stops while the page is away or a sheet is up, and goes on when both are over", async () => {
    const { video, clip } = browser();
    await clip.show("blob:one");
    clip.hold("sheet", true);
    clip.hold("page", true);
    assert.equal(video.paused, true);
    clip.hold("sheet", false);
    await settled();
    assert.equal(video.paused, true);
    clip.hold("page", false);
    await settled();
    assert.equal(video.paused, false);
    // Another file (a sound added in the sheet) waits for the sheet too.
    clip.hold("sheet", true);
    await clip.show("blob:two");
    assert.deepEqual([video.src, video.paused], ["blob:two", true]);
    clip.hold("sheet", false);
    await settled();
    assert.equal(video.paused, false);
});

test("a pause for the keyboard and screen readers stays through a hold, and Play goes on with sound", async () => {
    const { video, clip } = browser("muted");
    await clip.show("blob:one");
    clip.toggle();
    assert.deepEqual([video.paused, clip.paused, clip.offer], [true, true, null]);
    clip.hold("page", true);
    clip.hold("page", false);
    clip.tapped();
    await settled();
    assert.equal(video.paused, true);
    video.allows = "any";
    clip.toggle();
    await settled();
    assert.deepEqual([video.paused, video.muted, clip.paused, clip.offer], [false, false, false, null]);
});

test("closed before it began, it never starts", async () => {
    const { video, clip, shown } = browser("muted");
    const showing = clip.show("blob:one");
    const told = shown.length;
    clip.close();
    await showing;
    await settled();
    assert.deepEqual([video.paused, shown.length, video.calls], [true, told, ["play"]]);
});

// ---- "No sound" ------------------------------------------------------------------------

const file = (name) => readFile(fileURLToPath(new URL(`../../tests/fixtures/${name}`, import.meta.url))).then((bytes) => new Blob([bytes]));
const webm = (...tracks) => new Blob([Uint8Array.from([
    0x1a, 0x45, 0xdf, 0xa3, 0x80,
    0x18, 0x53, 0x80, 0x67, 0x01, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff,
    ...(tracks.length ? [0x16, 0x54, 0xae, 0x6b, 0x80 + tracks.length * 5, ...tracks.flatMap((type) => [0xae, 0x83, 0x83, 0x81, type])] : []),
    0x1f, 0x43, 0xb6, 0x75, 0x84, 0x83, 0x81, 0x02, 0x00,
])]);

test("a file with a picture and no audio track has no sound", async () => {
    assert.equal(await hasAudioTrack(await file("view-once.mp4")), false);
    assert.equal(await hasAudioTrack(await file("for-you/clip1-720.mp4")), true);
    assert.equal(await hasAudioTrack(webm(1)), false);
    assert.equal(await hasAudioTrack(webm(1, 2)), true);
});

// The start of a recording from Chrome: an index (SeekHead) that names the
// cluster comes before the tracks.
test("an index in front of the tracks doesn't hide them", async () => {
    const seek = (id) => [0x4d, 0xbb, 0x8b, 0x53, 0xab, 0x84, ...id, 0x53, 0xac, 0x81, 0x40];
    const indexed = (...types) => new Blob([Uint8Array.from([
        0x1a, 0x45, 0xdf, 0xa3, 0x80, 0x18, 0x53, 0x80, 0x67, 0xff,
        0x11, 0x4d, 0x9b, 0x74, 0x9c, ...seek([0x16, 0x54, 0xae, 0x6b]), ...seek([0x1f, 0x43, 0xb6, 0x75]),
        0x16, 0x54, 0xae, 0x6b, 0x80 + types.length * 5, ...types.flatMap((type) => [0xae, 0x83, 0x83, 0x81, type]),
        // The first cluster's bytes can say anything.
        0x1f, 0x43, 0xb6, 0x75, 0xff, 0x83, 0x81, 0x02,
    ])]);
    assert.equal(await hasAudioTrack(indexed(1)), false);
    assert.equal(await hasAudioTrack(indexed(1, 2)), true);
});

test("a file it can't look into is never called silent", async () => {
    assert.equal(await hasAudioTrack(webm()), null);
    assert.equal(await hasAudioTrack(new Blob(["not a video"])), null);
    assert.equal(await hasAudioTrack(new Blob([])), null);
    // An MP4 whose moov lists no picture.
    const text = (value) => Array.from(value, (character) => character.charCodeAt(0));
    assert.equal(await hasAudioTrack(new Blob([Uint8Array.from([0, 0, 0, 8, ...text("ftyp"), 0, 0, 0, 8, ...text("moov")])])), null);
});
