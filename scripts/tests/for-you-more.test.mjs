import assert from "node:assert/strict";
import { test } from "node:test";

globalThis.btoa ||= (value) => Buffer.from(value, "binary").toString("base64");
const { postLink, profileLink, compactId, newShareToken, shareLine, sendableChats } = await import("../../app/for-you/share.js");
const { captionLinks } = await import("../../app/for-you/view.js");
const { knownLine, newPostsLabel, bioMarkup, favoriteSongMarkup } = await import("../../app/for-you/profile-more.js");
const { postMissing } = await import("../../app/for-you/post-route.js");
const { refreshMessage } = await import("../../app/for-you/settings.js");

const ID = "a1000000-0000-4000-8000-000000000001";

test("links are the iPhone's (Six7Core ShareLinkTargets): /v or /post, compact ids, ?s= tokens", () => {
    assert.equal(postLink(ID), `https://validapp.lol/v/${ID}`);
    assert.equal(postLink(ID, { descriptive: true }), `https://validapp.lol/post/${ID}`);
    assert.equal(compactId(ID), "oQAAAAAAQACAAAAAAAAAAQ");
    assert.equal(postLink(ID, { compact: true, token: "abcDEF123-_x" }), "https://validapp.lol/v/oQAAAAAAQACAAAAAAAAAAQ?s=abcDEF123-_x");
    assert.equal(profileLink(ID), "https://validapp.lol/u/oQAAAAAAQACAAAAAAAAAAQ");
    assert.equal(profileLink(ID, { descriptive: true }), "https://validapp.lol/profile/oQAAAAAAQACAAAAAAAAAAQ");
    assert.match(newShareToken(), /^[A-Za-z0-9_-]{12}$/);
    assert.equal(shareLine({ owner: { username: "maya" } }), "@maya on Valid");
    assert.equal(shareLine({ owner: {} }), "On Valid");
});

test("only chats a post can go to (ForYouShareSheet.sendable)", () => {
    const base = { id: "c", status: "active", membership_status: "accepted", accepted_count: 2 };
    assert.equal(sendableChats([base]).length, 1);
    for (const change of [{ status: "pending" }, { membership_status: "invited" }, { accepted_count: 1 }, { read_only: true },
        { friendship_state: "ended" }, { people_request_messages_held: true }, { has_viewer_blocked_member: true }]) {
        assert.equal(sendableChats([{ ...base, ...change }]).length, 0, JSON.stringify(change));
    }
});

test("caption links: stored #tags and server @mentions only, escaped", () => {
    const html = captionLinks("go #Skate #other @leo <b>", { hashtags: ["skate"], caption_mentions: [{ username: "leo", identity_id: "i-1" }] });
    assert.match(html, /data-fy-tag="skate">#Skate<\/button>/);
    assert.doesNotMatch(html, /data-fy-tag="other"/);
    assert.match(html, /data-fy-caption-mention="i-1">@leo<\/button>/);
    assert.match(html, /&lt;b&gt;/);
});

test("Followed by … you know, new posts, bio mentions, the favorite song", () => {
    assert.equal(knownLine({ known_preview: ["a"], known_count: 1 }), "Followed by @a");
    assert.equal(knownLine({ known_preview: ["a", "b"], known_count: 2 }), "Followed by @a and @b");
    assert.equal(knownLine({ known_preview: ["a"], known_count: 2 }), "Followed by @a and 1 other you know");
    assert.equal(knownLine({ known_preview: ["a", "b"], known_count: 5 }), "Followed by @a, @b and 3 others you know");
    assert.equal(knownLine({ known_preview: [], known_count: 0 }), null);
    assert.equal(newPostsLabel(0), null);
    assert.equal(newPostsLabel(1), "1 new post");
    assert.equal(newPostsLabel(4), "4 new posts");
    assert.equal(newPostsLabel(12), "9+ new posts");
    assert.match(bioMarkup("hi @maya and @nobody", [{ username: "maya", identity_id: "m1" }]), /data-fy-mention="m1">@maya<\/button> and @nobody/);
    assert.equal(favoriteSongMarkup({ status: "unavailable", title: "x", provider: "spotify", track_id: "1" }), "");
    assert.match(favoriteSongMarkup({ status: "ok", title: "Song", provider: "spotify", track_id: "abc" }), /open\.spotify\.com\/track\/abc/);
    assert.match(favoriteSongMarkup({ status: "ok", title: "Song", provider: "apple", link_url: "https://music.apple.com/x" }), /Apple Music/);
});

test("a post read on its own: private, gone, or failed (ForYouPostMissing)", () => {
    assert.equal(postMissing({ status: 404, detail: { code: "post_private" } }).title, "This post is private");
    assert.equal(postMissing({ status: 404, detail: { code: "post_unavailable" } }).title, "This post isn't available");
    assert.equal(postMissing({ status: 404, detail: "Not found" }).title, "This post isn't available");
    assert.equal(postMissing({ status: 503 }).title, "Couldn't load this post");
    assert.equal(postMissing({ status: 503 }).retry, true);
});

test("Refresh your For You's refusals (ForYouRefreshModel.message)", () => {
    assert.equal(refreshMessage({ detail: { code: "for_you_refresh_limited" } }), "You've refreshed For You a few times today. Try again tomorrow.");
    assert.equal(refreshMessage({ detail: { code: "for_you_refresh_busy" } }), "Your For You is already refreshing.");
    assert.equal(refreshMessage({ detail: { code: "for_you_refresh_unavailable" } }), "Refresh isn't available right now.");
    assert.equal(refreshMessage({ status: 500 }), "Couldn't refresh. Check your connection and try again.");
});

test("Watch history's day titles (WatchHistoryModel.title)", async () => {
    const { dayTitle } = await import("../../app/for-you/watch-history.js");
    const now = new Date(2026, 11, 17, 12);
    assert.equal(dayTitle(new Date(2026, 11, 17, 8), now), "Today");
    assert.equal(dayTitle(new Date(2026, 11, 16, 23), now), "Yesterday");
    assert.equal(dayTitle(new Date(2026, 11, 14, 9), now), "Monday");
    assert.equal(dayTitle(new Date(2026, 10, 3, 9), now), "Nov 3");
    assert.equal(dayTitle(new Date(2025, 10, 3, 9), now), "Nov 3, 2025");
});
