import assert from "node:assert/strict";
import test from "node:test";
import { copyBitRate, partPeaks } from "../../app/camera/review-sound.js";
import { clipVolume, percent, soundFields, soundVolume } from "../../app/for-you/post-sound-model.js";

// Add sound on a clip under review, as CaptureSoundModel.swift,
// CaptureSoundSheet.swift and VideoSoundOverlay.swift have it.

const MB = 1024 * 1024;

test("one slider: the clip's own audio, both in full, the sound alone", () => {
    const levels = (balance) => [percent(clipVolume(balance)), percent(soundVolume(balance))];
    assert.deepEqual(levels(0), ["100%", "0%"]);
    assert.deepEqual(levels(0.25), ["100%", "50%"]);
    assert.deepEqual(levels(0.5), ["100%", "100%"]);
    assert.deepEqual(levels(0.8), ["40%", "100%"]);
    assert.deepEqual(levels(1), ["0%", "100%"]);
    // A For You post's sound says no balance: it replaces the clips' audio.
    assert.deepEqual(levels(undefined), ["0%", "100%"]);
});

test("the copy keeps a little over the clip's own rate, and fits one upload", () => {
    const camera = { bytes: (10 * 2_600_000) / 8, seconds: 10, maxBytes: 50 * MB };
    assert.equal(copyBitRate(camera), 3_250_000);
    assert.equal(copyBitRate({ ...camera, bytes: MB }), 2_500_000);
    assert.equal(copyBitRate({ ...camera, bytes: 40 * MB }), 7_000_000);
    const long = copyBitRate({ bytes: 49 * MB, seconds: 60, maxBytes: 50 * MB });
    assert.ok(((long + 128_000) * 60) / 8 < 45 * MB, String(long));
});

test("the options' tile draws the loudest of each slice of the part that plays", () => {
    const peaks = Array.from({ length: 120 }, (_, index) => index / 120);
    const part = partPeaks({ peaks, duration: 12, startSeconds: 6, lengthSeconds: 5 });
    assert.equal(part.length, 22);
    assert.equal(part.at(-1), peaks[109]);
    assert.ok(part[0] >= 0.5);
    assert.equal(partPeaks({ peaks, duration: 12, startSeconds: 0, lengthSeconds: 1 }).length, 10);
    assert.deepEqual(partPeaks({ peaks: null, duration: 12, startSeconds: 0, lengthSeconds: 1 }), []);
});

test("a For You post from the camera credits Valid's sound from where it starts", () => {
    assert.deepEqual(soundFields({ id: "a", startSeconds: 3.5, lengthSeconds: 7, balance: 1, pick: { source: "picker" } }), { sound_id: "a", sound_start_ms: 3500, sound_pick: { source: "picker" } });
});
