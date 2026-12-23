import { test } from "node:test";
import assert from "node:assert/strict";
import { ValidAPI } from "../../app/api.js";

test("an expanded classmate read omits the limit and retains the server's unlock header", async () => {
    const api = Object.create(ValidAPI.prototype);
    const paths = [];
    const headers = new Headers({ "X-Classmates-Unlocked": "false" });
    api.request = async path => {
        paths.push(path);
        return { data: [], headers };
    };
    await api.getClassmatesWithMetadata("me");
    const roster = await api.getClassmatesWithMetadata("me", "", null);
    assert.deepEqual(paths, ["/users/me/classmates?limit=500", "/users/me/classmates"]);
    assert.equal(roster.headers.get("X-Classmates-Unlocked"), "false");
});
