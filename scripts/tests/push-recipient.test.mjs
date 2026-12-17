import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { test } from "node:test";
import { linkIsForSignedInAccount, recipientHint } from "../../app/push-recipient.js";

const user = "3f2b6c1e-8d4a-4b7e-9c2f-1a2b3c4d5e6f";
const expected = createHash("sha256").update(user).digest("hex").slice(0, 12);

test("the hint is the first 12 hex of SHA-256 over the user id string", async () => {
    assert.equal(await recipientHint(user), expected);
    assert.equal(await recipientHint(user.toUpperCase()), expected);
});

test("the server's test vector (six7 #2399)", async () => {
    assert.equal(await recipientHint("00000000-0000-4000-8000-000000000001"), "11e594f48195");
});

test("a link for the signed-in account passes; another account's never does", async () => {
    assert.equal(await linkIsForSignedInAccount(new URLSearchParams({ r: expected }), user), true);
    assert.equal(await linkIsForSignedInAccount(new URLSearchParams({ r: expected.toUpperCase() }), user), true);
    assert.equal(await linkIsForSignedInAccount(new URLSearchParams({ r: "000000000000" }), user), false);
    assert.equal(await linkIsForSignedInAccount(new URLSearchParams({ r: "nothex" }), user), false);
    assert.equal(await linkIsForSignedInAccount(new URLSearchParams({ r: expected }), null), false);
});

test("without a hint (an older server): allowed unless the destination requires one", async () => {
    assert.equal(await linkIsForSignedInAccount(new URLSearchParams(), user), true);
    assert.equal(await linkIsForSignedInAccount(new URLSearchParams(), user, { requireHint: true }), false);
});
