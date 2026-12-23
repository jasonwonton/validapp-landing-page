import assert from "node:assert/strict";
import test from "node:test";
import { bellAlerts } from "../../app/for-you/profile-more.js";

// The bell on a For You profile: what this browser may say once it is tapped
// on. The screens are in tests/for-you-bell.spec.js.

const live = { web_push_post_bell_enabled: true };
function browser(permission, { answer = permission, subscribed = answer === "granted" } = {}) {
    const calls = [];
    return { calls, permission: () => permission, install: () => calls.push("install"),
        enable: async () => { calls.push("enable"); return { permission: answer, prompted: true, subscribed }; },
        ensureSubscribed: async () => { calls.push("ensure"); return false; }, subscribed: () => subscribed };
}

test("a server that doesn't send the bell to browsers: nothing asked, nothing promised", async () => {
    for (const config of [null, {}, { report_details_in_body: true }, { web_push_post_bell_enabled: false, for_you_web_save_video_enabled: true }]) {
        const bridge = browser("default", { answer: "granted" });
        assert.equal(await bellAlerts(config, bridge), null);
        assert.deepEqual(bridge.calls, []);
    }
    // The batch that brought it always sends this one, on or off.
    for (const value of [true, false]) assert.equal(await bellAlerts({ for_you_web_save_video_enabled: value }, browser("granted")), "on");
});

test("the browser is asked inside the tap, before anything is awaited", () => {
    const bridge = browser("default", { answer: "granted" });
    void bellAlerts(live, bridge);
    assert.deepEqual(bridge.calls, ["enable"]);
});

test("allowed, refused, dismissed, blocked before, and turned off in Valid", async () => {
    assert.equal(await bellAlerts(live, browser("default", { answer: "granted" })), "on");
    assert.equal(await bellAlerts(live, browser("default", { answer: "granted", subscribed: false })), "off");
    assert.equal(await bellAlerts(live, browser("default", { answer: "denied" })), "blocked");
    assert.equal(await bellAlerts(live, browser("default", { answer: "default" })), "off");
    const blocked = browser("denied");
    assert.equal(await bellAlerts(live, blocked), "blocked");
    assert.deepEqual(blocked.calls, []);
    const quiet = browser("granted");
    assert.equal(await bellAlerts(live, quiet), "on");
    assert.deepEqual(quiet.calls, ["ensure"]);
    assert.equal(await bellAlerts(live, browser("granted", { subscribed: false })), "off");
});

test("iPhone Safari starts with Add to Home Screen; a browser without notifications says nothing", async () => {
    const safari = browser("install");
    assert.equal(await bellAlerts(live, safari), null);
    assert.deepEqual(safari.calls, ["install"]);
    assert.equal(await bellAlerts(live, browser("unsupported")), null);
    assert.equal(await bellAlerts(live, null), null);
});
