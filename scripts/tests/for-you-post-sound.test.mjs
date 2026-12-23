import assert from "node:assert/strict";
import test from "node:test";
import { PickerLists, SoundWindow, autoCandidates, latestStart, soundDetail, soundFields, soundLine, soundWindow, trendingDetail, windowLength, windowTimes } from "../../app/for-you/post-sound-model.js";

// Sounds on a For You post, as SoundPickerModel.swift, ForYouAutoSound.swift,
// VideoSoundOverlay.swift and PostsAPI.swift have them.

const s = (id, extra = {}) => ({ id, title: id, ...extra });

test("the lines under a sound", () => {
    assert.equal(soundLine({ title: " ", owner_username: "maya" }), "original sound · @maya");
    assert.equal(soundLine({ title: "Hallway Hype" }), "Hallway Hype");
    assert.equal(soundDetail({ owner_username: "maya", posts_count: 1 }), "@maya · 1 post");
    assert.equal(soundDetail({ posts_count: 1204 }), "1.2K posts");
    assert.equal(trendingDetail({ owner_username: "leo", week_uses: 38 }), "@leo · 38 uses this week");
});

test("the picker: only reusable sounds, each once, pins first, and where a pick came from", () => {
    const lists = new PickerLists("r1");
    lists.discovered({
        sounds: [s("a", { shelf: "tail", slot: "explore" }), s("pin", { pinned: true }), s("no", { reusable: false }), s("t")],
        trending_sounds: [s("t")], fresh_sounds: [s("f", { slot: "explore" })],
    }, () => 0);
    lists.saved = [s("mine")];
    lists.receivedCatalog({ sounds: [s("a"), s("c"), s("c"), s("x", { reusable: false })], next_cursor: "n" });
    assert.deepEqual(lists.rest.map((sound) => sound.id), ["pin", "a", "c"]);
    assert.equal(lists.offersMore, true);
    assert.deepEqual(lists.pick("a"), { source: "picker", request_id: "r1", section: "tail", slot: "explore" });
    assert.deepEqual(lists.pick("mine"), { source: "picker", request_id: "r1", section: "saved" });
    assert.deepEqual(lists.pick("c").section, "catalog");
    assert.deepEqual(lists.pick("c", true).section, "search");
    assert.deepEqual(lists.impressions, { saved: ["mine"], trending: ["t"], fresh: ["f"], popular: ["pin"], tail: ["a"], catalog: ["a", "c"] });
});

test("a server without the catalog ends it quietly; a lost network offers a retry", () => {
    const lists = new PickerLists();
    lists.catalogRefused(404);
    assert.deepEqual([lists.canLoadCatalog, lists.offersMore], [false, false]);
    const offline = new PickerLists();
    offline.catalogRefused(undefined);
    assert.deepEqual([offline.canLoadCatalog, offline.offersMore], [true, true]);
});

test("the part that plays: a take's, or an edited video's with trimmed ends", () => {
    const sound = { duration: 42, startSeconds: 12 };
    const take = soundWindow(sound, { recordingSeconds: 15 });
    assert.deepEqual([windowTimes(take), windowLength(take)], ["0:12 – 0:27", "15s of 0:42"]);
    const near = soundWindow({ duration: 42, startSeconds: 40 }, { recordingSeconds: 60 });
    assert.deepEqual([near.start, near.length], [40, 2]);
    const edited = soundWindow({ ...sound, timelineStart: 4, lengthSeconds: 3 }, { recordingSeconds: 10, editingVideo: true });
    assert.deepEqual([edited.length, edited.longest], [3, 6]);
    edited.trimEnd(99);
    assert.equal(edited.length, 6);
    edited.trimStart(17.9);
    assert.deepEqual([edited.start, edited.length], [17, 1]);
    edited.move(100);
    assert.equal(edited.end, 42);
    const short = new SoundWindow({ sound: 0.5, clip: 10 });
    assert.equal(short.trimEnd(0.1).length, 0.5);
    assert.deepEqual([latestStart(10), latestStart(0.4)], [9, 0]);
});

test("a silent post's random sound is never a trending one, and long enough when one is", () => {
    const discover = { trending_sounds: [s("hot")], sounds: [s("hot"), s("d", { duration_ms: 3000 })] };
    assert.deepEqual(autoCandidates({ catalog: [s("hot"), s("a"), s("a"), s("b", { reusable: false })], discover }).map((x) => x.id), ["a"]);
    assert.deepEqual(autoCandidates({ discover }).map((x) => x.id), ["d"]);
    assert.deepEqual(autoCandidates({ catalog: [s("hot")], discover }).map((x) => x.id), ["hot"]);
    const lengths = [s("short", { duration_ms: 4000 }), s("long", { duration_ms: 20_000 })];
    assert.deepEqual(autoCandidates({ catalog: lengths, minimumSeconds: 10 }).map((x) => x.id), ["long"]);
    assert.equal(autoCandidates({ catalog: lengths, minimumSeconds: 30 }).length, 2);
});

test("what the post sends of its sound", () => {
    const pick = { source: "picker", section: "saved" };
    assert.deepEqual(soundFields({ id: "a", startSeconds: 1.2345, pick }), { sound_id: "a", sound_start_ms: 1235, sound_pick: pick });
    assert.deepEqual(soundFields({ id: "a", fromDevice: true, pick: { source: "from_video" } }), { sound_pick: { source: "from_video" } });
    assert.deepEqual(soundFields(null, "removed"), { auto_sound_skipped: "removed" });
    assert.deepEqual(soundFields(null), {});
});
