import assert from "node:assert/strict";
import test from "node:test";
import { mementoCameraPrompt, mementoPromptMarkup } from "../../app/memento/camera-prompt.js";

// MementoCameraPrompt.make: the same facts give the iPhone's words.
const TODAY = "2026-12-24";
const entry = (author, name, chat = "a", extra = {}) => ({ author_user_id: author, first_name: name, chat_id: chat, ledger_date: TODAY, published_at: "2026-12-24T18:00:00Z", ...extra });
const feed = (entries = [], extra = {}) => ({ ledger_date: TODAY, viewer_has_posted_today: false, entries, locked_chats: [], ...extra });
const day = (chats = [], hasPosted = false) => ({ hasPosted, openChats: chats });
const chat = (id, name = "Crew", streak = 0) => ({ id, display_name: name, moment_streak: streak });
const words = (...args) => { const { headline, detail } = mementoCameraPrompt(...args, TODAY); return [headline, detail]; };

test("who posted, by name, newest first", () => {
    const open = day([chat("a")]);
    assert.deepEqual(words(feed([entry("1", "Ana")]), open), ["Ana posted today", "Send yours to see it"]);
    const later = { published_at: "2026-12-24T19:00:00Z" };
    assert.deepEqual(words(feed([entry("1", "Ana"), entry("2", "Ben", "a", later)]), open), ["Ben and Ana posted", "Send yours to see them"]);
    assert.deepEqual(words(feed([entry("1", "Ana"), entry("2", "Ben"), entry("3", "Cy")]), open), ["Ana + 2 friends posted", "Send yours to see them"]);
    assert.equal(words(feed([entry("1", "Maximiliano Jose"), entry("2", "Christopher")]), open)[0], "Maximiliano + 1 friend posted");
    assert.equal(words(feed([entry("1", "Bartholomewina")]), open)[0], "Bartholomew… posted today");
});

test("a chat with no names gives a count; the same person in two chats counts once", () => {
    assert.deepEqual(words(feed([], { locked_chats: [{ chat_id: "a", posted_count: 3, author_names: [] }] }), day([chat("a")])), ["3 friends posted today", "Send yours to see them"]);
    const twice = mementoCameraPrompt(feed([entry("1", "Ana"), entry("1", "Ana", "b")]), day([chat("a"), chat("b")]), TODAY);
    assert.equal(twice.headline, "Ana posted today");
    assert.equal(twice.posters.length, 1);
});

test("only what is still locked: a chat that has the viewer's Memento, or another day's, says nothing", () => {
    assert.equal(words(feed([entry("1", "Ana", "sent")]), day([chat("a")], true))[0], "Crew is still waiting");
    assert.equal(words(feed([entry("1", "Ana", "a", { ledger_date: "2026-12-23" })]), day([chat("a")]))[0], "Be first today");
    assert.equal(words({ ...feed([entry("1", "Ana")]), ledger_date: "2026-12-23" }, day([chat("a")]))[0], "Be first today");
});

test("chats waiting, the streak, classmates, then first today; also with no answer", () => {
    assert.deepEqual(words(feed(), day([chat("a")], true)), ["Crew is still waiting", "Send them today's Memento"]);
    assert.deepEqual(words(feed(), day([chat("a", "Crew", 6), chat("b")], true)), ["2 chats still waiting", "Keep your 6-day streak"]);
    assert.deepEqual(words(null, day([chat("a", "Crew", 6)])), ["Keep your 6-day streak", "Send before midnight"]);
    assert.deepEqual(words(feed([], { classmates_posted_today: 15 }), day([chat("a")])), ["15+ classmates posted", "Post yours"]);
    assert.deepEqual(words(feed([], { classmates_posted_today: 3 }), null), ["Be first today", "Friends see it once they post"]);
});

test("names are escaped, and a face without a photo is its initial", () => {
    const prompt = mementoCameraPrompt(feed([entry("1", "<b>")]), day([chat("a", "Crew", 4)]), TODAY);
    const markup = mementoPromptMarkup(prompt, { escape: (value) => String(value).replaceAll("<", "&lt;"), photoURL: () => null });
    assert.ok(markup.includes("&lt;b> posted today") && !markup.includes("<img"));
    assert.match(markup, /memento-prompt-streak/);
});
