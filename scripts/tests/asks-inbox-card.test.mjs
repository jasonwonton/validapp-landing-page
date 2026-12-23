import assert from "node:assert/strict";
import { test } from "node:test";
import { COPY, canShareStory, cardShown, displayedActive, toggleDisabled } from "../../app/asks/inbox-card-model.js";
import { dragCloses } from "../../app/asks/story-picture.js";

test("the iPhone's words", () => {
    assert.equal(COPY.subtitle(true), "On · people with your link can ask you anything, anonymously");
    assert.equal(COPY.subtitle(false), "Off · turn it on to get anonymous questions from your link");
    assert.equal(COPY.settings, "Ask Me settings");
    assert.equal(COPY.switchPrompt, "Switch prompt");
    assert.equal(COPY.switchLabel, "Switch");
    assert.equal(COPY.pictureHint, "Shows the Story picture full screen");
});

test("the card shows on Ask Me, and on All only while it's empty, with Ask Me and For You on, for a profile, not while searching", () => {
    const base = { config: {}, hasProfile: true, filter: "ask_me", personal: true, searching: false };
    assert.equal(cardShown(base), true);
    assert.equal(cardShown({ ...base, filter: "all" }), false);
    assert.equal(cardShown({ ...base, filter: "all", empty: true }), true);
    assert.equal(cardShown({ ...base, filter: "polls", empty: true }), false);
    assert.equal(cardShown({ ...base, searching: true }), false);
    assert.equal(cardShown({ ...base, personal: false }), false);
    assert.equal(cardShown({ ...base, hasProfile: false }), false);
    assert.equal(cardShown({ ...base, config: { enable_ngl_link: false } }), false);
    assert.equal(cardShown({ ...base, config: { for_you_enabled: false } }), false);
});

test("a Story needs the link and access loaded and allowed, nothing in flight; the switch shows a pending change", () => {
    const ok = { link: { is_active: true }, access: { status: "allowed" }, pending: null, busy: null };
    assert.equal(canShareStory(ok), true);
    assert.equal(canShareStory({ ...ok, link: { is_active: false } }), true, "off: the tap turns it on first");
    assert.equal(canShareStory({ ...ok, link: null }), false);
    assert.equal(canShareStory({ ...ok, access: null }), false);
    assert.equal(canShareStory({ ...ok, access: { status: "timed_out" } }), false);
    assert.equal(canShareStory({ ...ok, pending: false }), false);
    assert.equal(canShareStory({ ...ok, busy: "snapchat" }), false);
    assert.equal(displayedActive({ link: { is_active: true }, pending: false }), false);
    assert.equal(displayedActive({ link: null, pending: null }), false);
    assert.equal(toggleDisabled({ access: { status: "banned" }, pending: null, busy: null }), true);
    assert.equal(toggleDisabled({ access: { status: "allowed" }, pending: null, busy: null }), false);
});

test("a drag down closes the picture far enough down or flicked; a short one springs back", () => {
    assert.equal(dragCloses(111, 0), true);
    assert.equal(dragCloses(60, 1), true);
    assert.equal(dragCloses(60, .2), false);
    assert.equal(dragCloses(0, 5), false);
});
