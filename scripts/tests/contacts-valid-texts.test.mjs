import assert from "node:assert/strict";
import test from "node:test";

import { COPY } from "../../app/contacts/model.js";
import { readOffer, readTexts } from "../../app/contacts/valid-texts.js";
import { whoGetsItMarkup } from "../../app/contacts/view.js";

test("Valid can text only when the server plainly says so", () => {
    assert.deepEqual(readOffer({ can_send: true, max_people: null, arrives: "now" }), { morning: false });
    assert.deepEqual(readOffer({ can_send: true, max_people: null, arrives: "morning" }), { morning: true });
    for (const answer of [null, undefined, {}, { can_send: false, arrives: "now" }, { can_send: "true" }]) assert.equal(readOffer(answer), null);
});

test("the words are shown only when everybody's are there, in the order asked", () => {
    const phones = ["4155550111", "4155550112"];
    const row = (recipient_phone_number, text = "Hello") => ({ recipient_phone_number, text });
    assert.deepEqual(readTexts({ texts: [row("+14155550111", " One "), row("4155550112", "Two")] }, phones), [" One ", "Two"]);
    for (const texts of [undefined, null, [], [row(phones[0])], [row(phones[1]), row(phones[0])], [row(phones[0]), row(phones[1], " ")], [row(phones[0]), { text: "Two" }], [row(phones[0]), null]]) {
        assert.equal(readTexts({ texts }, phones), null);
    }
    assert.equal(readTexts(null, phones), null);
});

test("names are buttons only when the words differ, and nothing is markup", () => {
    const people = [{ name: "Mei <b>" }, { name: "Noor" }];
    for (const texts of [null, ["A", "A"]]) assert.equal(whoGetsItMarkup(people, texts), "<p>Mei &lt;b&gt; and Noor</p>");
    const own = whoGetsItMarkup(people, ["One", "Two"]);
    assert.match(own, /data-contacts-text="0">Mei &lt;b&gt;</);
    assert.match(own, /data-contacts-text="1">Noor</);
    assert.doesNotMatch(own, /One|Two/);
});

test("whose words they are, by first name", () => {
    assert.equal(COPY.willText(""), "Valid will text them this:");
    assert.equal(COPY.willText("Noor Haddad"), "Valid will text Noor this:");
    assert.equal(COPY.willText("  Mei"), "Valid will text Mei this:");
});

test("one or several people who couldn't be texted", () => {
    assert.equal(COPY.notTexted(1), "Couldn't text 1 person. Tap Invite to text them yourself.");
    assert.equal(COPY.notTexted(2), "Couldn't text 2 people. Tap Invite to text them yourself.");
});
