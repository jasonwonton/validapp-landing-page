import test from "node:test";
import assert from "node:assert/strict";
import { inviteError, notOnValid } from "../../app/plans/contact-invites.js";
import { shareCardFile } from "../../app/votes-are-in/model.js";

const numbers = new Map([["aa","4155550123"],["bb","4155550124"],["cc","4155550125"]]);
const held = (hash) => numbers.get(hash) || null;

test("only contacts not on Valid whose number this tab holds, once each, by name", () => {
    const rows = [
        { phone_number: "BB", name: " theo Demo " },
        { phone_number: "aa", name: "Zara Demo" },
        { phone_number: "aa", name: "Zara again" },
        { phone_number: "cc", name: "On Valid", is_six7_user: true, user_id: "u" },
        { phone_number: "cc", name: "Has an account", user_id: "u" },
        { phone_number: "dd", name: "Chosen on another device" },
        { hashed_phone_number: "cc", phone_number: "x", name: "  " },
        { hashed_phone_number: "cc", phone_number: "x", name: "Mila Demo" },
        null,
    ];
    assert.deepEqual(notOnValid(rows, held), [
        { id: "cc", name: "Mila Demo", phone: "4155550125" },
        { id: "bb", name: "theo Demo", phone: "4155550124" },
        { id: "aa", name: "Zara Demo", phone: "4155550123" },
    ]);
    assert.deepEqual(notOnValid(undefined, held), []);
});

test("a refused invite is said with the contact's name, as on the iPhone", () => {
    const say = (code, extra = {}) => inviteError({ status: 409, detail: { code }, ...extra }, "Zara Demo");
    assert.equal(say("plan_contact_on_valid"), "Zara Demo is already on Valid — invite them from your friends.");
    assert.equal(say("plan_contact_invited"), "Zara Demo is already invited.");
    assert.equal(say("plan_contact_invite_limit"), "That's a lot of invites. Try again tomorrow.");
    assert.equal(say("plan_full"), "This plan is full (50 people).");
    assert.equal(say("plan_unavailable"), "This plan isn't available anymore.");
    assert.equal(say("plan_not_found"), "This plan isn't available anymore.");
    // The server's own sentence, else the iPhone's.
    assert.equal(inviteError({ status: 400, name: "APIError", message: "Pick a contact with a US or Canadian mobile number.", detail: { code: "plan_invalid" } }, "Zara Demo"),
        "Pick a contact with a US or Canadian mobile number.");
    assert.equal(inviteError({ status: 418, message: "" }, "Zara Demo"), "Couldn't make the invite. Try again.");
});

test("words go with a shared card only where the browser takes both", async () => {
    const file = { name: "hangout.jpg" }, sent = [];
    const nav = (both) => ({ canShare: ({ text }) => both || !text, share: async (data) => { sent.push(data); } });
    const save = () => assert.fail("nothing is downloaded");
    assert.equal(await shareCardFile(file, { nav: nav(true), save, text: "words" }), "shared");
    assert.equal(await shareCardFile(file, { nav: nav(false), save, text: "words" }), "shared");
    assert.equal(await shareCardFile(file, { nav: nav(true), save }), "shared");
    assert.deepEqual(sent, [{ files: [file], text: "words" }, { files: [file] }, { files: [file] }]);
});
