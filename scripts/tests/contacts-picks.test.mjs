import assert from "node:assert/strict";
import test from "node:test";
import { inviteByText } from "../../app/contacts/invite.js";
import { createPicks } from "../../app/contacts/picks.js";
import { inviteBarMarkup } from "../../app/contacts/view.js";

const rows = ["ana", "ben", "cleo", "dov"].map((id) => ({ id, name: id }));
const tick = () => new Promise((resolve) => setImmediate(resolve));

/** Picks over a pretend Messages: each opening waits until the test says whether it took over. */
function setup({ canText = () => true, fail = false } = {}) {
    const log = { asked: [], invited: [], failed: 0 };
    let answer;
    const picks = createPicks({
        canText,
        async text(person, { current, signal }) {
            await tick();
            if (fail) throw new Error("no link");
            if (!current()) return { opened: Promise.resolve(false) };
            log.asked.push(person.id);
            return { opened: new Promise((resolve) => { answer = resolve; signal.addEventListener("abort", () => resolve(false)); }) };
        },
        invited: (person) => log.invited.push(person.id), failed: () => { log.failed += 1; }, changed() {},
    });
    return { picks, log, async open(took = true) { await tick(); await tick(); answer(took); await tick(); } };
}

test("one person at a time, in the list's order, and only from a tap", async () => {
    const { picks, log, open } = setup();
    for (const id of ["cleo", "ana", "ben"]) picks.toggle(id);
    assert.equal(picks.inviting, false);
    void picks.next(rows);
    assert.equal(picks.busy, true);
    void picks.next(rows); // A second tap behind the first.
    await open();
    assert.deepEqual([log.asked, log.invited], [["ana"], ["ana"]]);
    assert.equal(picks.inviting, true);
    await tick();
    assert.deepEqual(log.asked, ["ana"], "the next one waits for a tap");
    void picks.next(rows);
    await open();
    picks.stop();
    assert.deepEqual(picks.waiting(rows).map(({ id }) => id), ["cleo"]);
    assert.equal(picks.inviting, false);
    void picks.next(rows);
    await open();
    assert.deepEqual(log.asked, ["ana", "ben", "cleo"]);
    assert.deepEqual([picks.waiting(rows).length, picks.inviting], [0, false]);
});

test("Messages that never opened, a failed link, and stopping leave everyone picked", async () => {
    const { picks, log, open } = setup();
    picks.toggle("ana");
    void picks.next(rows);
    await open(false);
    assert.deepEqual([log.invited, picks.busy, picks.inviting, picks.has("ana")], [[], false, false, true]);

    void picks.next(rows);
    await tick();
    await tick();
    picks.stop();
    await open();
    assert.deepEqual([log.invited, picks.busy, picks.has("ana")], [[], false, true]);

    // Unpicked while the link was being made: Messages never opens for them.
    const before = log.asked.length;
    void picks.next(rows);
    picks.toggle("ana");
    await tick();
    await tick();
    assert.equal(log.asked.length, before);

    const broken = setup({ fail: true });
    broken.picks.toggle("ben");
    await broken.picks.next(rows);
    assert.deepEqual([broken.log.failed, broken.picks.busy, broken.picks.has("ben")], [1, false, true]);
});

test("picks survive a new list; somebody who joined or has no number to text is not one", () => {
    const { picks } = setup({ canText: (id) => id !== "dov" });
    for (const { id } of rows) picks.toggle(id);
    assert.equal(picks.has("dov"), false);
    const later = structuredClone(rows).filter(({ id }) => id !== "ben").reverse();
    assert.deepEqual(picks.waiting(later).map(({ id }) => id), ["cleo", "ana"]);
    // Back on the list later, nobody is picked again by themselves.
    assert.deepEqual(picks.waiting(rows).map(({ id }) => id), ["ana", "cleo"]);
    picks.clear();
    assert.equal(picks.waiting(rows).length, 0);
});

test("the button counts who is picked, then names who is next", () => {
    const label = (bar) => inviteBarMarkup(bar).match(/<span>(.*?)<\/span>/)[1];
    const waiting = [{ id: "a", name: "Mei <Tanaka>" }, { id: "b", name: "Noor Haddad" }];
    assert.equal(label({ waiting, inviting: false }), "Invite 2");
    assert.doesNotMatch(inviteBarMarkup({ waiting, inviting: false }), /Not now/);
    assert.equal(label({ waiting, inviting: true }), "Invite Mei &lt;Tanaka&gt;");
    assert.match(inviteBarMarkup({ waiting, inviting: true }), /Not now/);
});

test("each opening goes to one number with its own link, and counts once Messages took over", async (t) => {
    const page = Object.assign(new EventTarget(), { visibilityState: "visible" });
    const place = { href: "" };
    for (const [name, value] of Object.entries({ document: page, window: new EventTarget(), location: place })) {
        const before = Object.getOwnPropertyDescriptor(globalThis, name);
        Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });
        t.after(() => (before ? Object.defineProperty(globalThis, name, before) : delete globalThis[name]));
    }
    let links = 0;
    const sent = [];
    const host = { android: true, createTrackedInvite: async () => { const link = ++links; return { share_url: `https://validapp.lol/invite/${link}`, sent: (to) => sent.push([link, to]) }; } };
    const hide = () => { page.visibilityState = "hidden"; page.dispatchEvent(new Event("visibilitychange")); page.visibilityState = "visible"; };

    const first = await inviteByText(host, { phone: "4155550111" });
    assert.equal(place.href, "sms:+14155550111?&body=https%3A%2F%2Fvalidapp.lol%2Finvite%2F1");
    hide();
    assert.equal(await first.opened, true);

    // Given up before Messages opened: leaving the page later counts for nobody.
    const stop = new AbortController();
    const second = await inviteByText(host, { phone: "4155550112", signal: stop.signal });
    stop.abort();
    hide();
    assert.equal(await second.opened, false);

    const third = await inviteByText(host, { phone: "4155550113" });
    assert.equal(place.href, "sms:+14155550113?&body=https%3A%2F%2Fvalidapp.lol%2Finvite%2F3");
    hide();
    await third.opened;
    assert.deepEqual(sent, [[1, ["4155550111"]], [3, ["4155550113"]]]);
});
