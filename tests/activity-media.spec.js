import { test, expect } from "@playwright/test";
import { BUNDLED } from "./fixtures/app-modules.js";

test.skip(BUNDLED, "The release bundle folds this module into Activity.");

test.beforeEach(async ({ page }) => {
    await page.route("**/activity-media-test", route => route.fulfill({
        contentType: "text/html",
        body: "<!doctype html><meta name='viewport' content='width=device-width'><style>img,span{display:block;width:44px;height:44px} div{display:flex}</style><body>",
    }));
    await page.goto("/activity-media-test");
    await page.evaluate(async () => {
        const { createActivityMedia } = await import("/app/activity/media.js");
        const fixture = await (await fetch("/tests/fixtures/for-you/photo1.jpg")).blob();
        const owner = "demo-user";
        const api = { baseURL: "/api/v1", user: { id: owner } };
        window.viewer = true;
        window.blocked = new Set();
        window.media = createActivityMedia({ owner, api, current: () => window.viewer, canOpen: id => !window.blocked.has(id) });
        window.reads = [];
        window.hold = [];
        window.revoked = [];
        const revoke = URL.revokeObjectURL;
        URL.revokeObjectURL = url => { revoked.push(url); revoke(url); };
        window.fetch = async (url, options) => {
            const { headers, signal, credentials, redirect } = options;
            reads.push({ url, headers: Object.fromEntries(new Headers(headers)), credentials, redirect, signal });
            if (url.includes("slow")) await new Promise(resolve => hold.push(resolve));
            if (url.includes("reject") && window.denied) return new Response(null, { status: window.denied });
            if (url.includes("gone")) return new Response(null, { status: 403 });
            return new Response(fixture);
        };
        window.edge = name => "https://stories.validappcdn.com/" + name + "?v=fixture";
        window.grant = { "X-Valid-Media-Key": "test-key", "Authorization": "must not be forwarded" };
        window.actor = { user_id: "author", identity_kind: "alt", has_avatar: true, avatar_version: "a" };
        window.add = (item, top = 0) => {
            const row = document.createElement("div");
            row.style.marginTop = top + "px";
            row.innerHTML = '<span data-activity-avatar="0">A</span><span data-activity-avatar="1">B</span><span data-activity-thumbnail>□</span>';
            document.body.append(row);
            media.mount(row, item);
        };
    });
});

const count = page => page.evaluate(() => reads.length);

test("edge photos send just the media grant, duplicate avatars share one read, reset frees both images", async ({ page }) => {
    await page.evaluate(() => {
        const person = { ...actor, avatar_url: edge("avatar"), avatar_request_headers: grant };
        add({ actors: [person], thumbnail: { url: edge("tile"), request_headers: grant } });
        add({ actors: [{ identity_kind: "main" }, person] });
    });
    await expect(page.locator("[data-activity-avatar] img")).toHaveCount(2);
    await expect(page.locator("[data-activity-thumbnail] img")).toHaveCount(1);
    const reads = await page.evaluate(() => window.reads);
    expect(reads).toHaveLength(2);
    for (const entry of reads) {
        expect(entry.headers).toEqual({ "x-valid-media-key": "test-key" });
        expect(entry.credentials).toBe("omit");
        expect(entry.redirect).toBe("error");
    }
    await page.evaluate(() => media.reset());
    await expect(page.locator("img")).toHaveCount(0);
    await expect(page.locator("[data-activity-avatar]").first()).toHaveText("A");
    expect(await page.evaluate(() => revoked.length)).toBe(2);
});

test("a denied edge request tries the viewer-authorized route only for a public profile photo", async ({ page }) => {
    await page.evaluate(() => add({
        actors: [{ ...actor, avatar_url: edge("gone"), avatar_request_headers: grant }],
        thumbnail: { url: edge("gone-post"), request_headers: grant },
    }));
    await expect(page.locator("[data-activity-avatar] img")).toHaveCount(1);
    expect(await page.evaluate(() => reads.map(read => read.url))).toContain(
        "/api/v1/users/demo-user/posting-identities/author/public/avatar?variant=thumb");
    await expect(page.locator("[data-activity-thumbnail] img")).toHaveCount(0);
});

test("never load hidden faces, main account fields on alt profiles, or keys on other origins", async ({ page }) => {
    await page.evaluate(() => {
        const hidden = { ...actor, avatar_url: edge("private"), avatar_request_headers: grant };
        add({ actors: [hidden], anonymous: true });
        add({ actors: [{ ...hidden, has_avatar: false }, { ...hidden, identity_kind: "main" }] });
        for (const url of ["https://other.example/image", "http://stories.validappcdn.com/a", "https://validappcdn.com/private"]) {
            add({ thumbnail: { url, request_headers: grant } });
        }
        add({ actors: [{ ...actor, profile_picture_url: "https://validappcdn.com/main.jpg" }] });
    });
    await expect(page.locator("[data-activity-avatar] img")).toHaveCount(1);
    expect(await page.evaluate(() => reads.map(read => read.url))).toEqual([
        "/api/v1/users/demo-user/posting-identities/author/public/avatar?variant=thumb",
    ]);
});

test("bounded and lazy, resetting a pending list aborts requests and drops waiting rows", async ({ page }) => {
    await page.evaluate(() => {
        for (let i = 0; i < 10; i++) add({ thumbnail: { url: edge("slow" + i), request_headers: grant } });
    });
    await expect.poll(() => count(page)).toBe(4);
    await page.evaluate(() => { media.reset(); hold.forEach(done => done()); });
    expect(await page.evaluate(() => reads.every(entry => entry.signal.aborted))).toBe(true);
    await expect(page.locator("img")).toHaveCount(0);
    await page.evaluate(() => add({ thumbnail: { url: edge("late"), request_headers: grant } }, 5000));
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    expect(await count(page)).toBe(4);
    await page.locator("[data-activity-thumbnail]").last().scrollIntoViewIfNeeded();
    await expect(page.locator("[data-activity-thumbnail] img")).toHaveCount(1);
    expect(await count(page)).toBe(5);
});

test("a response from a past login cannot populate a fresh screen", async ({ page }) => {
    await page.evaluate(() => add({ actors: [{ ...actor, user_id: "slow" }] }));
    await expect.poll(() => count(page)).toBe(1);
    await page.evaluate(() => { window.viewer = false; hold[0](); });
    await expect.poll(() => page.evaluate(() => revoked.length)).toBe(1);
    await expect(page.locator("img")).toHaveCount(0);
});

test("a removed photo or a switch to anonymous on a reused row clears the old face", async ({ page }) => {
    await page.evaluate(() => add({ actors: [actor] }));
    await expect(page.locator("img")).toHaveCount(1);
    await page.evaluate(() => media.mount(document.body.firstElementChild, { actors: [{ ...actor, has_avatar: false }] }));
    await expect(page.locator("img")).toHaveCount(0);
    await page.evaluate(() => media.mount(document.body.firstElementChild, { actors: [actor] }));
    await expect(page.locator("img")).toHaveCount(1);
    await page.evaluate(() => media.mount(document.body.firstElementChild, { anonymous: true, actors: [actor] }));
    await expect(page.locator("img")).toHaveCount(0);
    expect(await page.evaluate(() => revoked.length)).toBe(2);
});

test("the installed worker receives the filtered grant before the request starts", async ({ page }) => {
    await page.evaluate(() => {
        Object.defineProperty(navigator, "serviceWorker", { value: { controller: {
            postMessage(message, [port]) { window.grantMessage = message; window.replyPort = port; },
        } } });
        add({ thumbnail: { url: edge("tile"), request_headers: grant } });
    });
    await expect.poll(() => page.evaluate(() => window.grantMessage)).toEqual({
        type: "VALID_MEDIA_KEY", origin: "https://stories.validappcdn.com", headers: { "x-valid-media-key": "test-key" },
    });
    expect(await count(page)).toBe(0);
    await page.evaluate(() => replyPort.postMessage("ok"));
    await expect(page.locator("img")).toHaveCount(1);
});

test("local demo images stay on fixture paths, without requiring the real API", async ({ page }) => {
    await page.evaluate(async () => {
        const { createActivityMedia } = await import("/app/activity/media.js");
        window.media = createActivityMedia({ owner: "demo-user", api: { demoLogin() {} }, current: () => true });
        add({
            actors: [{ ...actor, avatar_url: "/tests/fixtures/for-you/photo1.jpg" }],
            thumbnail: { url: "/tests/fixtures/for-you/photo2.jpg" },
        });
        add({ thumbnail: { url: edge("tile"), request_headers: grant } });
    });
    await expect(page.locator("img")).toHaveCount(2);
    expect(await count(page)).toBe(0);
});

test("missing, blocked and malformed photos do not trigger lookups, and a late block prevents paint", async ({ page }) => {
    await page.evaluate(() => {
        blocked.add("forbidden");
        add({ actors: [{ ...actor, user_id: "forbidden", avatar_url: edge("blocked"), avatar_request_headers: grant }] });
        add({ actors: [{ ...actor, user_id: "missing", has_avatar: null }, { ...actor, user_id: "bad", has_avatar: undefined, avatar_url: "https://other.example/u" }] });
        add({ actors: [{ ...actor, user_id: "slow" }] });
    });
    await expect.poll(() => count(page)).toBe(1);
    expect(await page.evaluate(() => reads[0].url)).toContain("/slow/public/avatar");
    await page.evaluate(() => { blocked.add("slow"); hold[0](); });
    await expect.poll(() => page.evaluate(() => revoked.length)).toBe(1);
    await expect(page.locator("img")).toHaveCount(0);
});

test("a block while a signed request is pending prevents its fallback request", async ({ page }) => {
    await page.evaluate(() => add({ actors: [{ ...actor, avatar_url: edge("slow-gone"), avatar_request_headers: grant }] }));
    await expect.poll(() => count(page)).toBe(1);
    await page.evaluate(() => { blocked.add(actor.user_id); hold[0](); add({ thumbnail: { url: edge("ok"), request_headers: grant } }); });
    await expect(page.locator("[data-activity-thumbnail] img")).toHaveCount(1);
    expect(await count(page)).toBe(2);
    await expect(page.locator("[data-activity-avatar] img")).toHaveCount(0);
});

for (const status of [401, 403, 429]) test("a " + status + " pauses only public reads until the next visit", async ({ page }) => {
    await page.evaluate(code => { window.denied = code; add({ actors: [{ ...actor, user_id: "reject" }] }); }, status);
    await expect.poll(() => count(page)).toBe(1);
    await page.evaluate(() => {
        media.clearRows();
        add({ actors: [actor, { ...actor, user_id: "granted", has_avatar: null, avatar_url: edge("ok"), avatar_request_headers: grant }] });
    });
    await expect(page.locator('[data-activity-avatar="1"] img')).toHaveCount(1);
    expect(await count(page)).toBe(2);
    await page.evaluate(() => { media.reset(); add({ actors: [actor] }); });
    await expect(page.locator('[data-activity-avatar="0"] img')).toHaveCount(1);
    expect(await count(page)).toBe(3);
});

test("a missing public photo is not retried on redraw, but a new version loads", async ({ page }) => {
    await page.evaluate(() => { window.denied = 404; add({ actors: [{ ...actor, user_id: "reject" }] }); });
    await expect.poll(() => count(page)).toBe(1);
    await page.evaluate(() => {
        media.clearRows();
        window.denied = null;
        add({ actors: [{ ...actor, user_id: "reject" }, { ...actor, user_id: "reject", avatar_version: "b" }] });
    });
    await expect(page.locator('[data-activity-avatar="1"] img')).toHaveCount(1);
    expect(await count(page)).toBe(2);
    await expect(page.locator('[data-activity-avatar="0"] img')).toHaveCount(0);
});
