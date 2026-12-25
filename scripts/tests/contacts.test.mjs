import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { chromeLink } from "../../app/contacts/chrome.js";
import { contactMessage, inviteByText, messagesLink } from "../../app/contacts/invite.js";
import { COPY, addPicks, friendsOnValid, pendingRows, readSettings, showsSwitch, sortPicks } from "../../app/contacts/model.js";
import { uploadContacts } from "../../app/contacts/upload.js";
import { noteMarkup } from "../../app/contacts/view.js";
import { contactUploadPayload } from "../../app/play-choices.js";

const pick = (...people) => contactUploadPayload(people.map(([name, ...tel]) => ({ name: [name], tel })));
const hash = (digit) => digit.repeat(64);

test("picks add up over several trips to the picker, once per person", () => {
    const first = addPicks([], pick(["Riley Demo", "(415) 555-0111"], ["Casey Demo", "4155550112", "4155550113"]));
    const both = addPicks(first, pick(["Riley Demo", "415-555-0111"], ["Theo Demo", "4155550114"]));
    assert.deepEqual(both.map((person) => person.name), ["Theo Demo", "Riley Demo", "Casey Demo"]);
    assert.equal(new Set(both.map((person) => person.id)).size, 3);
    assert.deepEqual(pendingRows(both, new Map([["4155550111", hash("a")], ["4155550112", ""]])).map((row) => row.phone_number.slice(-10)), ["4155550114", "4155550113"]);
});

test("everyone picked who isn't shown on Valid is one list, in the order picked, with nothing to tell them apart", () => {
    const people = addPicks([], pick(["Riley Demo", "4155550111"], ["Casey Demo", "4155550112"], ["Theo Demo", "4155550113"], ["Blocked Demo", "4155550114"]));
    const hashes = new Map([["4155550111", hash("a")], ["4155550112", hash("b")], ["4155550113", hash("c")], ["4155550114", hash("d")]]);
    const rows = [
        { phone_number: hash("a"), name: "Riley D", is_six7_user: true, user_id: "riley" },
        { phone_number: hash("b"), name: "Casey Demo", is_six7_user: false },
        { phone_number: hash("d"), name: "Blocked", is_six7_user: true, user_id: "blocked" },
    ];
    const sorted = sortPicks({ people, hashes, rows, userId: "me", isBlocked: (id) => id === "blocked" });
    assert.deepEqual(sorted.onValid.map((friend) => friend.id), ["riley"]);
    // Not on Valid, left out by the server, blocked by the viewer: all here.
    assert.deepEqual(sorted.others.map((person) => person.name), ["Casey Demo", "Theo Demo", "Blocked Demo"]);
    // An older server gives a browser an empty list.
    const silent = sortPicks({ people, hashes, rows: [], userId: "me" });
    assert.deepEqual([silent.onValid.length, silent.others.length], [0, 4]);
    assert.deepEqual(friendsOnValid(rows, { userId: "riley", isBlocked: () => false }).map((friend) => friend.id), ["blocked"]);
});

test("the switch shows only with contacts for it to show or hide, and stays once used", () => {
    const shows = (enabled, contacts, picked) => showsSwitch(readSettings({ web_contacts_enabled: enabled, contact_count: contacts, picked_contact_count: picked }));
    assert.equal(shows(false, 40, 2), true);
    assert.equal(shows(false, 2, 2), false);
    assert.equal(shows(true, 2, 2), true);
    assert.equal(shows(true, 0, 0), false);
    assert.equal(shows(false, 0, 0), false);
    assert.equal(showsSwitch(readSettings({ web_contacts_enabled: false, contact_count: 0, picked_contact_count: 0 }), true), true);
    assert.equal(showsSwitch(null, true), false);
    assert.equal(showsSwitch(readSettings(null)), false);
    assert.equal(showsSwitch(readSettings({ detail: "Not Found" })), false);
});

test("the privacy line is the server's, else one sentence, the same at sign-up", async () => {
    assert.match(noteMarkup("Server <words>."), /^Server &lt;words&gt;\. <a href="[^"]*privacy-policy\.html"/);
    for (const none of [undefined, null, "  "]) assert.ok(noteMarkup(none).startsWith(`${COPY.note} <a `));
    const page = await readFile(new URL("../../app/index.html", import.meta.url), "utf8");
    assert.ok(page.includes(`class="signup-contacts-privacy">${COPY.note} <a href="../privacy-policy.html"`));
});

test("an upload tries a busy server once more, and stops for an account that left", async () => {
    let calls = 0;
    const rows = pick(["Riley Demo", "4155550111"]).contacts;
    const busy = { addContacts: async () => { calls += 1; throw Object.assign(new Error("busy"), { status: 503 }); } };
    const failed = await uploadContacts(busy, "me", rows, { wait: 0 });
    assert.equal(calls, 2);
    assert.equal(failed.error.status, 503);
    calls = 0;
    // Stopped while it waits to try again: nothing more is sent.
    let on = true;
    const stopping = uploadContacts(busy, "me", rows, { current: () => on, wait: 5 });
    on = false;
    assert.equal((await stopping).error.status, 503);
    assert.equal(calls, 1);
    calls = 0;
    // The server echoes the number as it was sent; the key is its last ten digits.
    const echo = { addContacts: async () => [{ phone_number: "+1 (415) 555-0120", hashed_phone_number: "AB" }] };
    assert.deepEqual((await uploadContacts(echo, "me", rows.slice(0, 1), { wait: 0 })).hashes, [["4155550120", "ab"]]);

    const limited = { addContacts: async () => { calls += 1; throw Object.assign(new Error("limit"), { status: 429 }); } };
    assert.equal((await uploadContacts(limited, "me", rows, { wait: 0 })).error.status, 429);
    assert.equal(calls, 1);
});

test("Invite opens Messages to one person with only the link", () => {
    assert.equal(messagesLink("+1 (415) 555-0111", "https://validapp.lol/invite/demo"), "sms:+14155550111?&body=https%3A%2F%2Fvalidapp.lol%2Finvite%2Fdemo");
    assert.equal(messagesLink(null, "x"), "sms:?&body=x");
});

test("an invite from Contacts says who it is from, once, before the link; without a name it is only the link", () => {
    assert.equal(contactMessage(" Maya "), "It's Maya! Join me on Valid:");
    for (const name of ["", "  ", null, undefined]) assert.equal(contactMessage(name), "");
});

/** The address as the browser hands it on (new URL is the browsers' own parser), read the two ways phones read it. */
const readers = {
    // iPhone: the address is split first, then the text is decoded.
    apple: (href) => decodeURIComponent(new URL(href).search.split("&").find((part) => part.startsWith("body=")).slice(5)),
    // Android's Messages: all of it is decoded, then split, then the text is decoded again as a form's.
    android(href) {
        const all = decodeURIComponent(new URL(href).href.slice("sms:".length));
        const part = all.slice(all.indexOf("?") + 1).split("&").find((item) => item.startsWith("body="));
        return decodeURIComponent(part.slice(5).replaceAll("+", " "));
    },
};

test("the whole name and a working link arrive, however the phone reads the address", async () => {
    const link = "https://validapp.lol/invite/tok_-1";
    const names = [["Maya"], ["D'Arcy"], ["Zoë 🌸"], ["👩🏽‍🚀"], ["Mary Ann"], ["Mo & Jo", "Mo ＆ Jo"], ["100% Kit", "100％ Kit"], ["A+", "A＋"], ["body=#?"]];
    for (const phone of ["apple", "android"]) {
        const text = async (from) => {
            globalThis.window = {};
            const host = { [phone]: true, demoMode: true, createTrackedInvite: async () => ({ share_url: link, sent() {} }) };
            try {
                await (await inviteByText(host, { phone: "4155550111", from })).opened;
                return window.__validOpenedMessages;
            } finally { delete globalThis.window; }
        };
        for (const [name, onAndroid = name] of names) {
            const [href, ...more] = await text(name);
            assert.equal(more.length, 0);
            assert.ok(href.startsWith("sms:+14155550111?&body="));
            assert.equal(readers[phone](href), `It's ${phone === "android" ? onAndroid : name}! Join me on Valid: ${link}`);
        }
        for (const name of ["  ", undefined]) assert.deepEqual(await text(name), [messagesLink("4155550111", link)]);
    }
});

test("Open in Chrome keeps the page, the invite and a waiting link, and falls back to the store", () => {
    const link = chromeLink({
        href: "https://validapp.lol/app/?signup=1&utm_source=text", inviteToken: "tok_1",
        sharedLink: { kind: "post", value: "abc", shareToken: "s1" }, hangout: "plan1",
    });
    const [target, intent] = [link.slice(0, link.lastIndexOf("#Intent;")), link.slice(link.lastIndexOf("#Intent;"))];
    const url = new URL(target.replace("intent:", "https:"));
    assert.equal(url.origin + url.pathname, "https://validapp.lol/app/");
    assert.deepEqual(Object.fromEntries(url.searchParams), { signup: "1", utm_source: "text", invite: "tok_1", post: "abc", s: "s1" });
    assert.equal(url.hash, "#hangout=plan1");
    assert.match(intent, /^#Intent;scheme=https;package=com\.android\.chrome;S\.browser_fallback_url=https%3A%2F%2Fplay\.google\.com%2F[^;]+;end$/);
    const signedIn = chromeLink({ href: "http://localhost:4000/app/?demo=1&tab=play", signedIn: true });
    assert.match(signedIn, /^intent:\/\/validapp\.lol\/app\/\?tab=play&signin=1#Intent;/);
});
