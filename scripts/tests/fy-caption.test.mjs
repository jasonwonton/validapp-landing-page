import assert from "node:assert/strict";
import test from "node:test";

const { captionMarkup, displayCaption, postPageMarkup } = await import("../../app/for-you/view.js");

const likes = { friends: [{ user_id: "a", first_name: "Maya", username: "maya" }], total: 1 };

test("an imported caption that repeats itself in full is shown once", () => {
    assert.equal(displayCaption("so this is what happ...\n\nso this is what happened today"), "so this is what happened today");
    for (const kept of ["wait...\n\nsomething else", "...\n\nfull", "one\n\ntwo", "a...\n\nab\n\nabc", "just this"]) assert.equal(displayCaption(kept), kept);
});

test("one line, with … only when something waits behind it", () => {
    assert.equal(captionMarkup({ caption: " " }), "");
    const plain = captionMarkup({ caption: "hi" });
    assert.match(plain, /data-fy-action="caption"[^>]* hidden>/);
    assert.doesNotMatch(plain, /…|fy-caption-extras/);
    const more = captionMarkup({ caption: "hi" }, { likes });
    assert.match(more, />hi<span class="fy-caption-more"> …<\/span><\/p>/);
    assert.doesNotMatch(more, / hidden>/);
    assert.match(more, /fy-liked-by/);
});

test("the music stands in before the likes, and never on a post with its own sound", () => {
    const music_credit = { title: "Song <1>", artist: "" };
    assert.match(captionMarkup({ music_credit }, { likes }), /is-stand-in" data-fy-caption-text>♫ Song &lt;1&gt;<\/p>/);
    assert.match(captionMarkup({ music_credit, sound: { id: "s" } }, { likes }), /data-fy-caption-text>Liked by Maya<\/p>/);
    assert.equal(captionMarkup({ music_credit, sound: { id: "s" } }), "");
});

test("the friends who liked it are only inside the caption", () => {
    const html = postPageMarkup({ id: "p", owner: { user_id: "u", identity_kind: "main", username: "h" }, caption: "x" }, { likes });
    assert.ok(html.indexOf("fy-owner-row") < html.indexOf("fy-liked-by"));
    assert.equal(html.split("fy-liked-by").length, 2);
});
