import test from "node:test";
import assert from "node:assert/strict";
import { createForYouAPI } from "../../app/for-you/api.js";

for (const demo of [false, true]) {
    test("For You passes cancellation through to " + (demo ? "the demo" : "ValidAPI"), async () => {
        const controller = new AbortController();
        let forwarded;
        const api = { request(_path, options) { forwarded = options.signal; } };
        const fy = createForYouAPI({ getAPI: () => api, getUserId: () => "u", demo: demo ? api : null });
        await fy.request("/users/u/for-you-profiles/search", { signal: controller.signal });
        controller.abort();
        assert.equal(forwarded, controller.signal);
        assert.equal(forwarded.aborted, true);
    });
}
