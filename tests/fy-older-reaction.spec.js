import { expect, test } from "@playwright/test";
import { openForYouInbox } from "./fixtures/chat-accounts.js";
import { modulePath } from "./fixtures/app-modules.js";

async function history(page, theme = "light", earlier = true) {
    await page.setViewportSize({ width: theme === "light" ? 320 : 390, height: 680 });
    await page.emulateMedia({ colorScheme: theme, reducedMotion: "reduce" });
    await page.addInitScript(() => {
        window.EventSource = class extends EventTarget {
            constructor() { super(); window.fixtureStream = this; }
            close() {}
        };
    });
    await page.goto("/app/?demo=1&signin=1&recap=off&tab=chats&fychat=1");
    await page.getByRole("button", { name: /^sign in$/i }).first().click();
    await page.evaluate(async path => {
        const { DemoAPI } = await import(path);
        DemoAPI.prototype.chatEventsURL = () => "/fixture";
    }, modulePath("demo-api.js"));
    await openForYouInbox(page);
    await page.evaluate(async path => {
        const { api } = (await import(path)).forYouScreens();
        const request = api.request;
        window.reads = [];
        window.permissionChecks = 0;
        window.reactions = {};
        api.request = async (url, options) => {
            const { pathname, searchParams } = new URL(url, location.origin);
            if (window.revoke && /\/for-you-chats\/room-\d+$/.test(pathname)) {
                permissionChecks++;
                return { ...await request(url, options), can_send: false };
            }
            if (!pathname.endsWith("/messages") || options?.method) return request(url, options);
            const actor = searchParams.get("identity_id");
            window.signal = (n, type = "reaction", id = "m" + n) => {
                const event = { identity_id: actor, for_you_chat_id: pathname.split("/").at(-2),
                    type: "for_you_chat_" + type, sequence: n, message_id: id };
                fixtureStream.dispatchEvent(new MessageEvent("chat", { data: JSON.stringify(event) }));
            };
            const before = Number(searchParams.get("before"));
            reads.push(before);
            if (before && window.failOnce) {
                window.failOnce = false;
                throw new Error("Offline");
            }
            const end = before ? before - 1 : window.newest || 110;
            const messages = Array.from({ length: Math.min(50, end) }, (_, i) => {
                const sequence = end - i;
                return { sequence, id: "m" + sequence, body: "Practice " + sequence,
                    sender_identity_id: sequence % 2 ? actor : "peer", their_reaction: reactions[sequence] };
            });
            if (before && window.hold) await new Promise(resolve => { window.release = resolve; });
            return { messages, next_before: messages.length === 50 ? messages.at(-1).sequence : null };
        };
    }, modulePath("for-you/profile-gate.js"));
    const dm = page.locator(".fy-dm");
    await dm.locator(".dm-row").first().click();
    // The newest page draws at the bottom; reaching the top then loads the one before it.
    await expect(dm.locator(".dm-line")).toHaveCount(50);
    if (earlier) {
        await dm.locator(".dm-scroll").evaluate(el => { el.scrollTop = 0; });
        await expect(dm.locator(".dm-line")).toHaveCount(100);
    }
    await dm.locator(".dm-scroll").evaluate(el => { el.scrollTop = 240; });
    await page.evaluate(() => { reads.length = 0; });
    return dm;
}

for (const theme of ["light", "dark"]) test("older reactions add and clear in place during a burst · " + theme, async ({ page }, info) => {
    const dm = await history(page, theme);
    const target = dm.locator("[data-id=m18]");
    const y = () => target.evaluate(el => el.getBoundingClientRect().top);
    const top = await y();
    await page.evaluate(() => {
        reactions[11] = reactions[18] = reactions[110] = "🔥";
        for (let i = 0; i < 10; i++) { signal(11); signal(18); signal(110); }
    });
    await expect(target.locator("em").getByRole("img", { name: "🔥" })).toBeVisible({ timeout: 3000 });
    await expect(dm.locator("[data-id=m110] em").getByRole("img", { name: "🔥" })).toBeVisible();
    await expect(dm.locator(".dm-line")).toHaveCount(100);
    expect(await y()).toBeCloseTo(top, 0);
    expect(await page.evaluate(() => reads)).toEqual([0, 19]);
    await page.screenshot({ path: info.outputPath("older-reaction-" + theme + ".png"), scale: "css", animations: "disabled" });
    await page.evaluate(() => { reactions[18] = null; signal(18); });
    await expect(target.locator("em")).toHaveCount(0);
    await dm.locator(".dm-scroll").evaluate(el => { el.scrollTop = 0; });
    await expect(dm.locator(".dm-line")).toHaveCount(110);
    expect(await page.evaluate(() => reads.at(-1))).toBe(11);
});

for (const change of ["unsend", "switch"]) test("delayed older reaction cannot undo " + change, async ({ page }) => {
    const dm = await history(page);
    await page.evaluate(() => { window.hold = true; reactions[18] = "🔥"; signal(18); });
    await page.waitForFunction(() => !!window.release, undefined, { timeout: 3000 });
    await page.evaluate(change => {
        if (change === "unsend") signal(18, "message_deleted");
        else dispatchEvent(new CustomEvent("valid:for-you-profiles"));
        release();
    }, change);
    if (change === "switch") await expect(dm).toHaveCount(0);
    else {
        await expect.poll(() => page.evaluate(() => reads.at(-1))).toBe(0);
        await expect(dm.locator("[data-id=m18]")).toHaveCount(0);
    }
});

test("retry repairs an older reaction after a failed read", async ({ page }) => {
    const dm = await history(page);
    await page.evaluate(() => { window.failOnce = true; reactions[18] = "🔥"; signal(18); });
    await dm.getByRole("button", { name: "Try again" }).click();
    await expect(dm.locator("[data-id=m18] em").getByRole("img", { name: "🔥" })).toBeVisible();
    expect(await page.evaluate(() => reads)).toEqual([19, 0, 19]);
});

test("a new arrival can move the reacted message just outside the latest page", async ({ page }) => {
    const dm = await history(page);
    await page.evaluate(() => { window.newest = 111; reactions[61] = "🔥"; signal(61); signal(111, "message"); });
    await expect(dm.locator("[data-id=m111]")).toHaveCount(1);
    await expect(dm.locator("[data-id=m61] em").getByRole("img", { name: "🔥" })).toBeVisible({ timeout: 2500 });
    expect(await page.evaluate(() => reads)).toEqual([0, 62]);
});

test("a reaction during pagination repairs only messages that arrive in that page", async ({ page }) => {
    const dm = await history(page);
    await page.evaluate(() => { window.hold = true; });
    await dm.locator(".dm-scroll").evaluate(el => { el.scrollTop = 0; });
    await page.waitForFunction(() => !!window.release);
    await page.evaluate(() => {
        reactions[5] = "🔥";
        signal(5);
        signal(9, "reaction", "missing");
        window.hold = false;
        release();
    });
    await expect(dm.locator(".dm-line")).toHaveCount(110);
    await expect(dm.locator("[data-id=m5] em").getByRole("img", { name: "🔥" })).toBeVisible({ timeout: 2200 });
    expect(await page.evaluate(() => reads)).toEqual([11, 6]);
});

for (const held of [false, true]) test("older reactions preserve the permission refresh deadline, held = " + held, async ({ page }) => {
    await page.clock.install();
    const dm = await history(page);
    await page.clock.fastForward(57_000);
    await page.evaluate(hold => { window.hold = hold; window.revoke = true; reactions[18] = "🔥"; signal(18); }, held);
    await page.clock.fastForward(500);
    await expect.poll(() => page.evaluate(() => reads)).toEqual([19]);
    if (!held) await expect(dm.locator("[data-id=m18] em").getByRole("img", { name: "🔥" })).toBeVisible();
    await page.clock.fastForward(4000);
    if (held) {
        expect(await page.evaluate(() => permissionChecks)).toBe(0);
        expect(await page.evaluate(() => reads)).toEqual([19]);
        await page.evaluate(() => { window.hold = false; release(); });
        await page.clock.fastForward(500);
    }
    await expect(dm.locator("form")).toBeHidden({ timeout: 2000 });
    await expect(dm).toContainText("You can no longer send messages");
    expect(await page.evaluate(() => permissionChecks)).toBe(1);
    expect(await page.evaluate(() => reads)).toEqual([19, 0]);
});

test("a burst larger than one pending page repairs that page just once", async ({ page }) => {
    const dm = await history(page, "light", false);
    await page.evaluate(() => { window.hold = true; });
    await dm.locator(".dm-scroll").evaluate(el => { el.scrollTop = 0; });
    await page.waitForFunction(() => !!window.release);
    await page.evaluate(() => {
        for (let i = 1; i <= 60; i++) { reactions[i] = "🔥"; signal(i); }
        window.hold = false;
        release();
    });
    await expect(dm.locator(".dm-line em")).toHaveCount(50);
    await expect(dm.locator(".dm-line")).toHaveCount(100);
    expect(await page.evaluate(() => reads)).toEqual([61, 61]);
});
