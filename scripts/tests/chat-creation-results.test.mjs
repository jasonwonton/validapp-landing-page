import test from "node:test";
import assert from "node:assert/strict";
import { noticeAfterClose, resultsMarkup } from "../../app/chat/creation-results.js";

const result = (name, outcome, extra = {}) => ({ id: name, name, outcome, ...extra });
const text = html => html.replace(/<[^>]*>/g, "").replace(/\s+/g, " ").trim();
const joined = names => new Intl.ListFormat().format(names);

test("nothing to announce when every message went, including groups", () => {
    const sent = [result("Ana", "sent"), result("Team", "sent")];
    assert.equal(noticeAfterClose(sent), "");
    assert.equal(noticeAfterClose([]), "");
    assert.equal(resultsMarkup([], { done: true }), "");
    assert.match(resultsMarkup(sent, { done: true }), /Sent to 2/);
});

test("collapsed results show counts, no names, and a disclosure instead of Done while retrying", () => {
    const html = resultsMarkup([
        ...["Ana", "Bo", "Cam", "Team"].map(name => result(name, "sent")),
        result("T", "requestOnly"), result("Eve", "failed", { reason: "No connection." }),
    ], { done: false, expanded: false });
    assert.match(html, /Sent to 4 · 1 request only · 1 couldn’t be added/);
    assert.match(html, /<button [^>]*data-create-results\b[^>]*aria-expanded="false"/);
    assert.match(html, /aria-description="Shows the names"/);
    assert.doesNotMatch(html, /Ana|Team|Eve|No connection|data-create-results-done/);
});

test("request-only sends get the checkmark without claiming the message went", () => {
    const html = resultsMarkup([result("Tam", "requestOnly")], { done: true, expanded: true });
    assert.match(html, /data-ui-icon="checkmark-circle-filled"/);
    assert.match(html, /aria-expanded="true"/);
    assert.match(html, /aria-description="Hides the names"/);
    assert.match(text(html), /Request only: Tam\. They can see messages once they accept\./);
    assert.match(html, /<button [^>]*data-create-results-done[^>]*>Done<\/button>/);
    assert.doesNotMatch(html, /Sent to/);
});

test("mixed notices name failures and request-only recipients, never reasons", () => {
    const rows = [
        result("Alex", "sent"), result("Ben", "requestOnly"), result("Izzy", "failed", { reason: "Blocked." }),
        result("Team", "failed"), result("Jess", "requestOnly"), result("Rory", "limited", { limit: "pending" }),
    ];
    assert.equal(noticeAfterClose(rows), "Sent to 1 · 2 request only · 2 couldn’t be added. "
        + "1 person not added. You have a lot of pending adds. Cancel some before adding more. "
        + `Not sent to ${joined(["Izzy", "Team"])}. Only a friend request went to ${joined(["Ben", "Jess"])}.`);
    const details = text(resultsMarkup(rows, { expanded: true, done: false }));
    assert.ok(details.includes("Sent: Alex"));
    assert.ok(details.includes("Izzy: Blocked."));
    assert.ok(details.includes("Not added: Rory"));
});

test("duplicate people and groups keep separate reasons, long names and HTML render as text", () => {
    const name = "<img>" + "x".repeat(512);
    const rows = [result("Sam", "failed", { reason: "No." }), result("Sam", "failed", { id: "2", reason: "No." }),
        result("Team", "failed"), result("Team", "failed", { id: "3" }),
        result(name, "sent"), result("A&B", "failed", { reason: "<script>bad()</script>" })];
    const html = resultsMarkup(rows, { expanded: true });
    assert.doesNotMatch(html, /<img>|<script>/);
    assert.ok(html.includes("&lt;img&gt;" + "x".repeat(512)));
    assert.match(html, /&lt;script&gt;bad\(\)&lt;\/script&gt;/);
    assert.equal(text(html).match(/Sam: No\./g).length, 2);
    assert.equal(text(html).replaceAll("&#39;", "'").match(/Team: Couldn't send\. Try again\./g).length, 2);
    assert.ok(noticeAfterClose(rows).includes("A&B"));
});

test("limit-only summaries omit the counts line and use one daily reset over pending advice", () => {
    const tomorrow = new Date();
    tomorrow.setDate(tomorrow.getDate() + 1);
    tomorrow.setHours(9, 5, 0, 0);
    const rows = [result("A", "limited", { limit: "daily", resetsAt: tomorrow.toISOString() }),
        result("B", "limited", { limit: "pending" })];
    const expected = "Daily add limit reached — 2 people not added. Resets tomorrow at "
        + tomorrow.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" }) + ".";
    assert.equal(noticeAfterClose(rows), expected);
    assert.equal(text(resultsMarkup(rows, { done: false })), expected);
    assert.doesNotMatch(resultsMarkup(rows), /checkmark-circle-filled/);
});

test("a pending cap or unavailable daily reset time still gives the right advice", () => {
    for (const resetsAt of [undefined, "no date"]) {
        assert.equal(noticeAfterClose([result("A", "limited", { limit: "daily", resetsAt })]),
            "Daily add limit reached — 1 person not added. Try again tomorrow.");
    }
    assert.equal(noticeAfterClose(["A", "B", "C"].map(name => result(name, "limited", { limit: "pending" }))),
        "3 people not added. You have a lot of pending adds. Cancel some before adding more.");
});

test("same-day resets use the viewer's local time underneath successful sends", () => {
    const date = new Date();
    date.setHours(15, 42, 0, 0);
    const rows = [result("Jess", "sent"), result("Ryan", "limited", { limit: "daily", resetsAt: date.toISOString() })];
    const time = date.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
    const limit = `Daily add limit reached — 1 person not added. Resets at ${time}.`;
    assert.equal(noticeAfterClose(rows), "Sent to 1. " + limit);
    assert.ok(resultsMarkup(rows).includes(`<small>${limit}</small>`));
});
