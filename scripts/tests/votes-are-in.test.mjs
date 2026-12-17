import assert from "node:assert/strict";
import { test } from "node:test";
import {
    COPY, chatWith, envelopeFace, eventBody, initials, isAutoOpenDue, launchGateKey, markSeen,
    pickedMe, pickedYou, readReveal, recapCard, revealAfterOpen, shareCardFile, shareMethods,
} from "../../app/votes-are-in/model.js";
import { screenMarkup, shareTrayMarkup } from "../../app/votes-are-in/view.js";

const available = {
    available: true,
    reason: null,
    year: 2026,
    ends_at: "2027-01-15T08:00:00Z",
    username: "ivy",
    total_picks: 115,
    top_polls: ["Would always have your back", "Most unapologetically themselves", "Aces the vibe check", "A fourth"],
    share_url: "https://validapp.lol/votes/ivy",
    reveal: { state: "available", voter: null },
};

function memoryStorage() {
    const values = new Map();
    return { getItem: (key) => values.get(key) ?? null, setItem: (key, value) => values.set(key, String(value)) };
}

test("the card comes only from an available payload with everything it needs", () => {
    assert.deepEqual(recapCard(available), {
        year: 2026,
        username: "ivy",
        totalPicks: 115,
        topPolls: ["would always have your back", "most unapologetically themselves", "aces the vibe check"],
        shareURL: "https://validapp.lol/votes/ivy",
    });
    // Every reason reads the same: no card, so the UI can't tell them apart.
    for (const reason of ["ended", "no_picks", "counts_pending", "no_username"]) {
        assert.equal(recapCard({ available: false, reason, year: 2026 }), null, reason);
    }
    assert.equal(recapCard(null), null);
    assert.equal(recapCard({ ...available, username: "" }), null);
    assert.equal(recapCard({ ...available, share_url: null }), null);
});

test("no total below two picks: the server sends null and the card has none", () => {
    assert.equal(recapCard({ ...available, total_picks: null }).totalPicks, null);
    assert.equal(recapCard({ ...available, total_picks: undefined }).totalPicks, null);
    assert.equal(recapCard({ ...available, total_picks: 2 }).totalPicks, 2);
});

test("the reveal: sealed, opened on a voter, hidden otherwise", () => {
    assert.deepEqual(envelopeFace(readReveal({ state: "available" })), { kind: "sealed" });
    assert.deepEqual(envelopeFace(readReveal({ state: "unavailable" })), { kind: "hidden" });
    assert.deepEqual(envelopeFace(readReveal({ state: "something new" })), { kind: "hidden" });
    assert.deepEqual(envelopeFace(readReveal(null)), { kind: "hidden" });
    assert.deepEqual(envelopeFace(readReveal({ state: "used", voter: null })), { kind: "hidden" });
    const used = readReveal({ state: "used", picks: 14, voter: { user_id: "u1", full_name: "Maya Chen", profile_picture_url: "p.jpg" } });
    assert.deepEqual(envelopeFace(used), {
        kind: "opened", picks: 14, voter: { userId: "u1", fullName: "Maya Chen", profilePictureURL: "p.jpg" },
    });
    assert.deepEqual(revealAfterOpen({ state: "used", voter: null }), { state: "unavailable", voter: null, picks: null });
});

test("the reveal lines show the count from three picks, as iOS", () => {
    assert.equal(pickedYou(14, 2026), "picked you 14 times in 2026");
    assert.equal(pickedYou(3, 2026), "picked you 3 times in 2026");
    assert.equal(pickedYou(2, 2026), "picked you the most in 2026");
    assert.equal(pickedYou(null, 2026), "picked you the most in 2026");
    assert.equal(pickedMe(14, 2026), "picked me 14 times in 2026");
    assert.equal(pickedMe(undefined, 2026), "picked me the most in 2026");
    assert.equal(chatWith("Maya Chen"), "chat with Maya");
    assert.equal(chatWith("Maya"), "chat with Maya");
    assert.equal(initials("maya chen lee"), "MC");
});

test("the copy is the iOS app's and never says free reveal or AI", () => {
    const words = Object.values(COPY).map((value) => (typeof value === "function" ? value(2026) : value)).join(" | ");
    assert.doesNotMatch(words, /free reveal/i);
    assert.doesNotMatch(words, /\bAI\b/);
    assert.equal(COPY.entryTitle(2026), "2026: the votes are in");
    assert.equal(COPY.entryExpiry, "here until jan 15");
});

test("it opens on its own once per account", () => {
    const storage = memoryStorage();
    assert.equal(isAutoOpenDue(storage, "A-1"), true);
    markSeen(storage, "A-1");
    assert.equal(isAutoOpenDue(storage, "a-1"), false, "the key is per account, case-insensitive like iOS");
    assert.equal(isAutoOpenDue(storage, "B-2"), true, "another account on the browser still gets it");
    assert.equal(launchGateKey("A-1"), "valid:votesAreIn.autoShown.2026.a-1");
    assert.equal(isAutoOpenDue(storage, null), false);
    const broken = { getItem() { throw new Error("blocked"); }, setItem() { throw new Error("blocked"); } };
    assert.equal(isAutoOpenDue(broken, "A-1"), false, "without storage it would open every time: never");
    assert.doesNotThrow(() => markSeen(broken, "A-1"));
});

test("counts use the server's names and steps only", () => {
    const at = new Date("2026-12-16T18:00:00Z");
    assert.deepEqual(eventBody("votes_are_in.opened", "auto", "install-1", at), {
        install_id: "install-1",
        events: [{ event: "votes_are_in.opened", step: "auto", occurred_at: "2026-12-16T18:00:00.000Z" }],
    });
    assert.deepEqual(eventBody("votes_are_in.reveal_opened", null, "install-1", at).events[0],
        { event: "votes_are_in.reveal_opened", occurred_at: "2026-12-16T18:00:00.000Z" });
    assert.ok(eventBody("votes_are_in.card_share", "save", "install-1", at));
    assert.equal(eventBody("votes_are_in.card_share", "share", "install-1", at).events[0].step, "share", "the browser's share sheet");
    assert.equal(eventBody("votes_are_in.reveal_share", "share", "install-1", at).events[0].step, "share");
    assert.equal(eventBody("votes_are_in.card_share", "web", "install-1", at), null);
    assert.equal(eventBody("votes_are_in.opened", "web", "install-1", at), null);
    assert.equal(eventBody("votes_are_in.made_up", null, "install-1", at), null);
    assert.equal(eventBody("votes_are_in.opened", "auto", null, at), null);
});

test("share: the sheet when it takes files, else the image is saved", async () => {
    const file = { name: "card.png" };
    const saved = [];
    const save = (item) => saved.push(item);
    const shared = [];
    const nav = { canShare: () => true, share: async (data) => { shared.push(data); } };
    assert.deepEqual(shareMethods(nav, file), ["share", "save"]);
    assert.equal(await shareCardFile(file, { nav, save }), "shared");
    assert.deepEqual(shared, [{ files: [file] }], "files only: no link travels with the card");

    assert.equal(await shareCardFile(file, { nav, save, method: "save" }), "saved");
    assert.equal(await shareCardFile(file, { nav: { canShare: () => false, share: nav.share }, save }), "saved");
    assert.equal(await shareCardFile(file, { nav: {}, save }), "saved");
    assert.deepEqual(shareMethods({}, file), ["save"]);
    assert.deepEqual(shareMethods({ share() {}, canShare() { throw new TypeError("x"); } }, file), ["save"]);

    const cancelled = { canShare: () => true, share: async () => { throw Object.assign(new Error("x"), { name: "AbortError" }); } };
    assert.equal(await shareCardFile(file, { nav: cancelled, save }), "cancelled");
    const spent = { canShare: () => true, share: async () => { throw Object.assign(new Error("x"), { name: "NotAllowedError" }); } };
    assert.equal(await shareCardFile(file, { nav: spent, save }), "saved", "a refused sheet falls back to saving");
    assert.equal(saved.length, 4);
    const failing = { canShare: () => true, share: async () => { throw Object.assign(new Error("x"), { name: "DataError" }); } };
    await assert.rejects(shareCardFile(file, { nav: failing, save }));
});

// The tray as the recap drew it before shareTrayMarkup was shared (byte for byte).
const RECAP_TRAY_BEFORE = "<div class=\"votes-share-tray\" role=\"group\" aria-label=\"share\">\n        <span class=\"votes-share-tab\" aria-hidden=\"true\">share</span>\n        <button class=\"votes-share-option\" type=\"button\" data-votes-action=\"share-card\" data-method=\"share\"  >\n            <span class=\"votes-share-icon\" aria-hidden=\"true\">\n                <svg width=\"22\" height=\"22\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2.2\" stroke-linecap=\"round\" stroke-linejoin=\"round\">\n                    <path d=\"M12 15V2m-4 4 4-4 4 4M7.5 9H5v12h14V9h-2.5\"/>\n                </svg>\n            </span>\n            <span>share</span>\n        </button><button class=\"votes-share-option\" type=\"button\" data-votes-action=\"share-card\" data-method=\"save\"  >\n            <span class=\"votes-share-icon\" aria-hidden=\"true\">\n                <svg width=\"22\" height=\"22\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2.2\" stroke-linecap=\"round\" stroke-linejoin=\"round\">\n                    <path d=\"M12 3v13m-5-5 5 5 5-5M4 21h16\"/>\n                </svg>\n            </span>\n            <span>save</span>\n        </button>\n    </div>";

test("shareTrayMarkup: the recap's tray is unchanged, and the Memento card can draw the same one", () => {
    const state = { copy: COPY, phase: "loaded", page: "card", shareMethods: ["share", "save"], sharing: null, sharingReveal: false, card: {}, cardImageURL: "x", note: "", notePlace: "shares" };
    assert.ok(screenMarkup(state).includes(RECAP_TRAY_BEFORE));
    assert.equal(shareTrayMarkup({ label: COPY.share, shareLabel: COPY.share, saveLabel: COPY.save, methods: ["share", "save"], sharing: false, busyMethod: null, action: "share-card" }), RECAP_TRAY_BEFORE);
    const busy = shareTrayMarkup({ label: "share", shareLabel: "share", saveLabel: "save", methods: ["save"], sharing: true, busyMethod: "save", action: "memento-share", extraAttributes: 'data-memento-id="m1"' });
    assert.match(busy, /data-votes-action="memento-share" data-method="save" disabled aria-busy="true" data-memento-id="m1">/);
    assert.doesNotMatch(busy, /data-method="share"/);
});
