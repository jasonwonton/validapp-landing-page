import { test } from "node:test";
import assert from "node:assert/strict";
import { needsActivityBanner } from "../../app/activity/banner.js";

const categories = { votes: true, activity: true, reminders: true, chats: true };

test("without an active local push registration, an in-app notification can reach this tab", () => {
    for (const permission of ["denied", "notAsked"]) {
        assert.equal(needsActivityBanner("vote_received", { permission, categories }), true);
    }
});

for (const [category, kinds] of [
    ["votes", ["vote_received", "identity_revealed", "question_submitter_identity_revealed", "targeted_by_boost", "target_voted", "free_week_reveal"]],
    ["reminders", ["boost_expired"]],
    ["activity", ["story_tagged", "profile_post_liked", "poll_commented", "aura_gifted", "future_kind"]],
]) test("with push on, fall back only for the corresponding " + category + " switch", () => {
    for (const kind of kinds) {
        const enabled = { permission: "allowed", categories };
        assert.equal(needsActivityBanner(kind, enabled), false);
        for (const key of Object.keys(categories)) {
            assert.equal(needsActivityBanner(kind, { ...enabled, categories: { ...categories, [key]: false } }), key === category);
        }
    }
});
