import assert from "node:assert/strict";
import { test } from "node:test";
import { ValidAPI } from "../../app/api.js";

test("TBH search carries the server cursor unchanged and can be cancelled", () => {
    const controller = new AbortController();
    const api = Object.create(ValidAPI.prototype);
    api.request = (path, options) => ({ path, signal: options?.signal });
    const request = api.getTbhRequestTargets("viewer", "  Zoe Hill ", "opaque+/=", { signal: controller.signal });
    const url = new URL(request.path, "https://example.test");
    assert.equal(url.pathname, "/users/viewer/tbh-request-targets");
    assert.equal(url.searchParams.get("search"), "Zoe Hill");
    assert.equal(url.searchParams.get("cursor"), "opaque+/=");
    assert.equal(request.signal, controller.signal);
    assert.equal(api.getTbhRequestTargets("viewer").path, url.pathname);
});
