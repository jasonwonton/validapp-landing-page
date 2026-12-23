import assert from "node:assert/strict";
import { test } from "node:test";
import {
    SETUP_COPY, STARTS_PRIVATE, checkDraft, createJournal, createTitle, creationFailure, hasForYouProfile, isValidHandle,
    isWatchOnly, mainPhotoPath, normalizedHandle, refusalMessage, setupPhase,
} from "../../app/for-you/setup-model.js";
import {
    closedReason, initialSort, knownLine, newPostsLabel, othersAction, ownAction, sectionHeader, sortOptions,
} from "../../app/for-you/follow-lists-model.js";
import { checkEdit } from "../../app/for-you/profile-edit-model.js";

const apiError = (status, code, message = "x") => Object.assign(new Error(message), { status, detail: { code, message } });

function memoryStorage() {
    const values = new Map();
    return { getItem: (key) => values.get(key) ?? null, setItem: (key, value) => values.set(key, String(value)), removeItem: (key) => values.delete(key) };
}

test("handles follow ValidUsername: 3–30 of a-z 0-9 _, periods only between", () => {
    for (const ok of ["abc", "jules.fy", "a_b.c_d", "x".repeat(30), "a1.b2.c3"]) assert.equal(isValidHandle(ok), true, ok);
    for (const bad of ["ab", "x".repeat(31), ".abc", "abc.", "a..b", "Abc", "a-b", "a b", "émile", ""]) assert.equal(isValidHandle(bad), false, bad);
});

test("the card's handle is trimmed, lowercased and loses its @; Create says it", () => {
    assert.equal(normalizedHandle("  @Jules.FY "), "jules.fy");
    assert.equal(createTitle("@Maya"), "Create @maya");
    assert.equal(createTitle("   "), "Create your profile");
});

test("a create is checked as the iPhone checks it, with its words", () => {
    assert.deepEqual(checkDraft({ handle: "a", bio: "" }), { ok: false, message: "Use 3–30 letters, numbers or underscores, with periods between characters." });
    assert.deepEqual(checkDraft({ handle: "jules", bio: "", photoBytes: 6 * 1024 * 1024 }), { ok: false, message: "That photo is too large. Choose another." });
    assert.deepEqual(checkDraft({ handle: "jules", bio: "x".repeat(161) }), { ok: false, message: "Your bio can be up to 160 characters." });
    assert.deepEqual(checkDraft({ handle: " Jules ", bio: "  hi  " }), { ok: true, username: "jules", bio: "hi" });
    assert.deepEqual(checkDraft({ handle: "jules", bio: "   " }), { ok: true, username: "jules", bio: null });
});

test("only refusals that prove nothing was made clear the saved request", () => {
    assert.deepEqual(creationFailure(apiError(409, "username_taken", "That username is already taken."), "jules"), { final: true, message: "That username is already taken." });
    assert.equal(creationFailure(apiError(400, "invalid_username", "bad"), "jules").final, true);
    assert.deepEqual(creationFailure(apiError(403, "for_you_profile_age"), "jules"), { final: true, message: "For You profiles are for 13 and up. Your posts go to your friends." });
    assert.deepEqual(creationFailure(apiError(503, null), "jules"), { final: false, message: "Couldn't finish creating @jules. Retry to check the same request." });
    assert.equal(creationFailure(Object.assign(new Error("lost"), { status: 0 }), "jules").final, false);
    assert.equal(creationFailure(apiError(401, "auth"), "jules").final, false);
});

test("where setup stands: create, choose, ready, friends only, unavailable", () => {
    assert.equal(setupPhase({ identity_id: null, for_you_mode: "profile" }, []).phase, "create");
    assert.equal(setupPhase({ identity_id: null, for_you_mode: "profile" }, [{ id: "a", slot: 1 }, { id: "b", slot: 0 }]).phase, "choose");
    assert.deepEqual(setupPhase({ identity_id: null }, [{ id: "a", slot: 1 }, { id: "b", slot: 0 }]).profiles.map((item) => item.id), ["b", "a"]);
    assert.equal(setupPhase({ identity_id: "a", for_you_mode: "profile" }, [{ id: "a" }]).profile.id, "a");
    assert.deepEqual(setupPhase({ identity_id: "gone" }, [{ id: "a" }]).message, "Couldn't confirm your For You profile. Try again.");
    assert.equal(setupPhase({ for_you_mode: "watch_only", for_you_mode_reason: "age" }, []).phase, "friendsOnly");
});

test("who has a profile and who only watches", () => {
    assert.equal(hasForYouProfile({ identity_id: "a", for_you_mode: "profile" }), true);
    assert.equal(hasForYouProfile({ identity_id: null, for_you_mode: "profile" }), false);
    assert.equal(hasForYouProfile(undefined), false);
    assert.equal(isWatchOnly({ for_you_mode: "watch_only" }), true);
    assert.equal(isWatchOnly({ for_you_mode: "profile" }), false);
    assert.equal(isWatchOnly(null), false);
});

test("refusals read as the iPhone's ForYouProfileCopy", () => {
    assert.equal(refusalMessage(apiError(403, "for_you_profile_parent_off")), "A parent turned off For You profiles.");
    assert.equal(refusalMessage(apiError(403, "for_you_profile_audience_locked")), "A parent setting keeps this to followers.");
    assert.equal(refusalMessage(apiError(500, "other")), null);
});

test("no one starts private (ForYouPrivacyDefaults), so setup shows no private line", () => {
    assert.equal(STARTS_PRIVATE, false);
    assert.equal(SETUP_COPY.teenDefault, "Your profile is private. Only followers you approve see your posts.");
});

test("the create request is kept until the server answers, without the photo", () => {
    const storage = memoryStorage();
    const journal = createJournal("u1", storage);
    assert.equal(journal.load(), null);
    journal.save({ username: "jules", requestId: "r1", bio: null, photo: new Uint8Array(4), hadPhoto: true });
    assert.deepEqual(journal.load(), { username: "jules", requestId: "r1", bio: null, hadPhoto: true });
    assert.equal(createJournal("u2", storage).load(), null);
    journal.clear();
    assert.equal(journal.load(), null);
});

test("the main photo is offered unless it is the default picture", () => {
    assert.equal(mainPhotoPath({ profile_picture_url: "/media/p.jpg" }), "/media/p.jpg");
    assert.equal(mainPhotoPath({ profile_picture_url: "/static/default.png" }), null);
    assert.equal(mainPhotoPath({}), null);
});

test("Edit profile checks the handle and the bio as typed", () => {
    assert.deepEqual(checkEdit({ username: " Jules ", bio: "" }), { ok: true, username: "jules" });
    assert.equal(checkEdit({ username: "j", bio: "" }).message, "Use 3–30 letters, numbers or underscores, with periods between characters.");
    assert.equal(checkEdit({ username: "jules", bio: "x".repeat(161) }).message, "Your bio can be up to 160 characters.");
});

test("follow list Message requires the chat gate and the server's eligibility for this profile", () => {
    const eligible = { is_following: true, is_mutual: true, can_message: true };
    const request = { is_following: true, can_message: true, message_request: true };
    assert.equal(ownAction(eligible, "followers", true), "message");
    assert.equal(ownAction(request, "following", true), "message");
    assert.equal(othersAction(eligible, true, true), "message");
    assert.equal(othersAction(request, true, true), "message");

    assert.equal(othersAction(eligible, false, true), null);
    assert.equal(othersAction(eligible, true, false), "following");
    assert.equal(ownAction(eligible, "followers", false), null);
    assert.equal(ownAction(eligible, "following", false), "following");
    for (const can_message of [undefined, false, "true"]) {
        const denied = { ...eligible, can_message, message_request: true };
        assert.equal(othersAction(denied, true, true), "following");
        assert.equal(ownAction(denied, "followers", true), null);
        assert.equal(ownAction(denied, "following", true), "following");
    }
    assert.equal(ownAction({ ...eligible, is_self: true }, "followers", true), null);
    assert.equal(ownAction(request, "followers", true), "followBack");
    assert.equal(ownAction({ ...request, is_requested: true }, "followers", true), "requested");
    assert.equal(othersAction({ ...request, is_following: false }, true, true), "follow");
    assert.equal(othersAction({ ...request, is_following: false, is_requested: true }, true, true), "requested");
});

test("follow lists: Followed by, sorts, sections, row actions and closed lists", () => {
    assert.equal(knownLine({ known_preview: ["a"], known_count: 1 }), "Followed by @a");
    assert.equal(knownLine({ known_preview: ["a", "b"], known_count: 2 }), "Followed by @a and @b");
    assert.equal(knownLine({ known_preview: ["a"], known_count: 2 }), "Followed by @a and 1 other you know");
    assert.equal(knownLine({ known_preview: ["a", "b", "c"], known_count: 5 }), "Followed by @a, @b and 3 others you know");
    assert.equal(knownLine({ known_preview: [], known_count: 3 }), null);
    assert.deepEqual(sortOptions("followers", true), ["newest", "oldest"]);
    assert.deepEqual(sortOptions("following", true), ["default", "newest", "oldest"]);
    assert.equal(initialSort("followers", true), "newest");
    assert.equal(initialSort("followers", false), "default");
    const rows = [{ known_as: "friend" }, { known_as: "following" }, { known_as: null }, { known_as: null }];
    assert.deepEqual(rows.map((_, index) => sectionHeader(rows, index)), ["People you know", null, "Everyone else", null]);
    assert.equal(sectionHeader([{ known_as: null }], 0), null);
    assert.equal(othersAction({ is_following: false }, true), "follow");
    assert.equal(othersAction({ is_following: false, is_requested: true }, true), "requested");
    assert.equal(othersAction({ is_following: true }, true), "following");
    assert.equal(othersAction({ is_following: false }, false), null);
    assert.equal(ownAction({ is_mutual: false }, "followers"), "followBack");
    assert.equal(ownAction({ is_mutual: false, is_requested: true }, "followers"), "requested");
    assert.equal(ownAction({ is_mutual: true }, "followers"), null);
    assert.equal(ownAction({}, "following"), "following");
    assert.equal(newPostsLabel(0), null);
    assert.equal(newPostsLabel(1), "1 new post");
    assert.equal(newPostsLabel(4), "4 new posts");
    assert.equal(newPostsLabel(12), "9+ new posts");
    assert.equal(closedReason(apiError(403, "for_you_follow_lists_hidden")), "hidden");
    assert.equal(closedReason(apiError(403, "for_you_profile_private")), "privateProfile");
    assert.equal(closedReason({ status: 404 }), "unavailable");
    assert.equal(closedReason(apiError(503, null)), null);
});

test("a first photo stops when the account changes between tries", async () => {
    const { sendFirstPhoto } = await import("../../app/for-you/setup.js");
    let user = "a";
    const calls = [];
    const setupAPI = { uploadAvatar: async (id) => { calls.push([id, user]); user = "b"; throw Object.assign(new Error("x"), { status: 503 }); } };
    const sent = await sendFirstPhoto(setupAPI, "i1", new Uint8Array(1), { pause: () => 0, getUserId: () => user });
    assert.equal(sent, false);
    assert.deepEqual(calls, [["i1", "a"]]);
});
