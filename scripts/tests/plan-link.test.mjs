import assert from "node:assert/strict";
import test from "node:test";
import { planTokenFromURL, isPlanToken } from "../../app/routes/plan-link.js";

const shared = "pl.0123456789ABCDEFGHIJ-_";
const contact = "pi.0123456789abcdef";
test("only whole plan invite tokens from Valid links are actionable", () => {
    for (const token of [shared, contact, "pi." + "x".repeat(64)]) {
        assert.equal(isPlanToken(token), true);
        for (const prefix of ["https://validapp.lol/hangout/", "https://www.validapp.lol/h/", "http://validapp.lol/h/"]) {
            assert.equal(planTokenFromURL(prefix + token + "?from=message"), token);
        }
    }
    for (const token of [null, "pl.", shared + "t", shared.slice(1), contact.slice(0,-1), "pi." + "a".repeat(65), shared + "/other", shared + "\n"]) {
        assert.equal(isPlanToken(token), false);
    }
    for (const prefix of ["https://validapp.lol.bad/h/", "https://x@validapp.lol/h/", "https://validapp.lol:123/h/", "https://validapp.lol/p/", "https://another.test/hangout/", "blob:https://validapp.lol/hangout/", ""]) {
        assert.equal(planTokenFromURL(prefix + shared), null);
    }
});
