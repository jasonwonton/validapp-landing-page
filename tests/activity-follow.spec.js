import { expect, test } from "@playwright/test";

// Exercise the same follow controller from both lists with the real setup API.
async function mount(page, state = "follow") {
    await page.goto("/app/?demo=1&signin=1&recap=off");
    await page.evaluate(async state => {
        const { followButton, changeFollow } = await import("/app/activity/follow.js");
        const { connectProfileGate } = await import("/app/for-you/profile-gate.js");
        const { createSetupAPI } = await import("/app/for-you/setup-api.js");
        const owner = "owner", account = { user: { id: owner }, sessionRevision: 1 };
        const f = window.fixture = {
            item: { kind: "profile_followed", profile: { id: "recipient" }, follow_back: state,
                follow_back_private: true, actors: [{ user_id: "follower", identity_kind: "alt", username: "lee" }] },
            selected: { identity_id: "recipient", for_you_mode: "profile" }, current: true,
            calls: [], updates: [], result: { following: true }, followButton,
        };
        const getAPI = () => account;
        const setupAPI = createSetupAPI({ getAPI, getUserId: () => owner, forYouAPI: {
            raw: async (path, options) => {
                f.calls.push({ path, ...options });
                if (f.pause) await new Promise(resolve => { f.release = resolve; });
                if (f.error) throw f.error;
                return f.result;
            },
        } });
        connectProfileGate({
            getAPI, ensureSelection: async () => f.selected, setupAPI: async () => setupAPI,
            screens: { getAPI, enabled: () => !f.off, blocked: () => !!f.blocked, turnOff: () => { f.off = true; },
                followChanged: (...args) => f.updates.push(args) },
        });
        const root = document.createElement("main");
        document.body.replaceChildren(root);
        f.render = () => { root.innerHTML = followButton(f.item); };
        f.tap = () => changeFollow({ item: f.item, owner, current: () => f.current, button: root.querySelector("button") });
        root.onclick = () => { f.pending = f.tap(); };
        f.render();
    }, state);
    return page.locator("[data-activity-follow]");
}

test("a follow uses the receiving profile, even with a different one selected", async ({ page }) => {
    const button = await mount(page);
    await page.evaluate(() => { fixture.selected.identity_id = "another"; fixture.result = { following: false, requested: true }; });
    await button.click();
    await expect(button).toHaveText("Requested");
    expect(await page.evaluate(() => fixture.calls)).toEqual([{
        path: "/users/owner/posting-identities/follower/public/follow", method: "PUT", body: { follower_identity_id: "recipient" },
    }]);
    expect(await page.evaluate(() => fixture.updates)).toEqual([]);
});

for (const state of ["requested", "following"]) test(state + " requires confirmation and only updates after success", async ({ page }) => {
    const button = await mount(page, state);
    await page.evaluate(() => { fixture.result = { following: false, requested: false }; });
    await button.click();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toContainText(state === "following" ? "request to follow @lee again" : "Cancel your request to follow @lee?");
    await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
    await expect(button).toBeEnabled();
    expect(await page.evaluate(() => fixture.calls)).toHaveLength(0);
    await button.click();
    await dialog.getByRole("button", { name: state === "following" ? "Unfollow" : "Cancel request" }).click();
    await expect(button).toHaveText("Follow back");
    expect(await page.evaluate(() => fixture.calls)).toEqual([{
        path: "/users/owner/posting-identities/follower/unfollow", method: "POST", body: { follower_identity_id: "recipient" },
    }]);
    expect(await page.evaluate(() => fixture.updates)).toEqual([["follower", { following: false, requested: false }]]);
});

test("replacing the row does not permit duplicate writes or leak a late success to another account", async ({ page }) => {
    const button = await mount(page);
    await page.evaluate(() => { fixture.pause = true; });
    await button.click();
    await page.waitForFunction(() => !!fixture.release);
    await page.evaluate(() => { fixture.render(); });
    await expect(button).toBeDisabled();
    await page.evaluate(async () => { await fixture.tap(); fixture.current = false; fixture.release(); await fixture.pending; fixture.render(); });
    await expect(button).toBeEnabled();
    await expect(button).toHaveText("Follow back");
    expect(await page.evaluate(() => [fixture.calls.length, fixture.updates.length])).toEqual([1, 0]);
});

test("only named profile follows with an explicit server action have a button", async ({ page }) => {
    await mount(page);
    expect(await page.evaluate(() => {
        const { item, followButton } = fixture;
        return [{ anonymous: true }, { kind: "profile_follow_requested" }, { actors: [] }, { actors: { length: 1 } }, { actor_count: 2 },
            { actors: [{ user_id: "main", identity_kind: "main" }] }, { actors: [...item.actors, ...item.actors] },
            { follow_back: null }, { follow_back: "unknown" }, { follow_back: ["follow"] }, { profile: null }, { profile: { id: "follower" } }]
            .filter(change => followButton({ ...item, ...change }));
    })).toEqual([]);
});

test("failure keeps Follow back available, blocked or watch-only never sends", async ({ page }) => {
    const button = await mount(page);
    await page.evaluate(async () => {
        fixture.off = true; await fixture.tap(); fixture.off = false;
        fixture.blocked = true; await fixture.tap(); fixture.blocked = false;
        fixture.selected.for_you_mode = "watch_only"; await fixture.tap(); fixture.selected.for_you_mode = "profile";
        fixture.error = true; await fixture.tap(); fixture.error = false;
    });
    await expect(button).toHaveText("Follow back");
    expect(await page.evaluate(() => fixture.calls.length)).toBe(1);
    await button.click();
    await expect(button).toHaveText("Following");
});

test("a block during confirmation cancels the pending change", async ({ page }) => {
    const button = await mount(page, "following");
    await button.click();
    await expect(page.getByRole("dialog")).toBeVisible();
    await page.evaluate(() => { fixture.blocked = true; });
    await page.getByRole("button", { name: "Unfollow" }).click();
    await expect(button).toBeEnabled();
    await expect(button).toHaveText("Following");
    expect(await page.evaluate(() => fixture.calls)).toHaveLength(0);
});

test("server turns For You off while the bell is open", async ({ page }) => {
    await mount(page);
    expect(await page.evaluate(async () => {
        fixture.error = { status: 404, detail: { code: "for_you_web_off" } };
        await fixture.tap();
        await fixture.tap();
        return [fixture.off, fixture.calls.length];
    })).toEqual([true, 1]);
});
