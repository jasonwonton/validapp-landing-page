import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { test } from "node:test";
import {
    COPY, PILL_LABELS, STORY_NAMESPACE, THEMES, canStartStoryShare, cardShown, displayedActive, showsStories, storyPercent, toggleDisabled,
} from "../../app/asks/inbox-card-model.js";

test("the iPhone's words", () => {
    assert.equal(COPY.subtitle(true), "On · people with your link can ask you anything, anonymously");
    assert.equal(COPY.subtitle(false), "Off · turn it on to get anonymous questions from your link");
    assert.deepEqual(PILL_LABELS, ["Ask me anything", "First impression?", "3 words about me", "Who do u ship me with?", "Never told me…"]);
    assert.equal(PILL_LABELS.length, THEMES.length);
    assert.equal(COPY.settings, "Ask Me settings");
});

test("the card shows on All and Ask Me, with Ask Me and For You on, for a profile, not while searching", () => {
    const base = { config: {}, hasProfile: true, filter: "all", personal: true, searching: false };
    assert.equal(cardShown(base), true);
    assert.equal(cardShown({ ...base, filter: "ask_me" }), true);
    assert.equal(cardShown({ ...base, filter: "polls" }), false);
    assert.equal(cardShown({ ...base, searching: true }), false);
    assert.equal(cardShown({ ...base, personal: false }), false);
    assert.equal(cardShown({ ...base, hasProfile: false }), false);
    assert.equal(cardShown({ ...base, config: { enable_ngl_link: false } }), false);
    assert.equal(cardShown({ ...base, config: { for_you_enabled: false } }), false);
});

test("Story buttons follow ask_inbox_story_percent through the ask-inbox-story bucket", async () => {
    const id = "0b7f1a8e-3c2d-4e5f-8a9b-1c2d3e4f5a6b";
    const bucket = createHash("sha256").update(`${STORY_NAMESPACE}:${id}`).digest().readUInt32BE(0) % 100;
    assert.equal(await showsStories(id, {}), true);
    assert.equal(await showsStories(id, { ask_inbox_story_percent: null }), true);
    assert.equal(await showsStories(id, { ask_inbox_story_percent: bucket }), false);
    assert.equal(await showsStories(id, { ask_inbox_story_percent: bucket + 1 }), true);
    assert.equal(storyPercent({ ask_inbox_story_percent: 0 }), 0);
});

test("sharing needs the link on, access loaded and allowed, nothing in flight; the switch shows a pending change", () => {
    const ok = { link: { is_active: true }, access: { status: "allowed" }, pending: null, busy: null };
    assert.equal(canStartStoryShare(ok), true);
    assert.equal(canStartStoryShare({ ...ok, link: { is_active: false } }), false);
    assert.equal(canStartStoryShare({ ...ok, access: null }), false);
    assert.equal(canStartStoryShare({ ...ok, access: { status: "timed_out" } }), false);
    assert.equal(canStartStoryShare({ ...ok, pending: false }), false);
    assert.equal(canStartStoryShare({ ...ok, busy: "snapchat" }), false);
    assert.equal(displayedActive({ link: { is_active: true }, pending: false }), false);
    assert.equal(displayedActive({ link: null, pending: null }), false);
    assert.equal(toggleDisabled({ access: { status: "banned" }, pending: null, busy: null }), true);
    assert.equal(toggleDisabled({ access: { status: "allowed" }, pending: null, busy: null }), false);
});
