import { openForYouInbox } from "./fixtures/chat-accounts.js";
import { expect, test } from "@playwright/test";
import { modulePath } from "./fixtures/app-modules.js";

async function timeline(page, theme, width) {
    await page.setViewportSize({ width, height: width === 320 ? 568 : 812 });
    await page.emulateMedia({ colorScheme: theme, reducedMotion: "reduce" });
    await page.goto("/app/?demo=1&signin=1&recap=off&tab=chats&fychat=1");
    await page.getByRole("button", { name: /^sign in$/i }).first().click();
    await openForYouInbox(page);
    const dm = page.locator(".fy-dm");
    await page.evaluate(async path => {
        const { api } = (await import(path)).forYouScreens();
        const request = api.request;
        window.extra = 0;
        window.readTo = [];
        api.request = async (url, options) => {
            const route = new URL(url, location.origin).pathname;
            if (route.endsWith("/read")) readTo.push(options.body.through_sequence);
            if (route.endsWith("/messages") && !options?.method) {
                const actor = new URL(url, location.origin).searchParams.get("identity_id");
                const messages = Array.from({ length: 32 + extra }, (_, i) => ({
                    sequence: i + 1, id: "message-" + i, body: "Practice " + (i + 1),
                    sender_identity_id: i % 3 === 0 ? actor : "peer",
                }));
                if (window.drop) messages.splice(31, 1);
                return { messages: messages.reverse(), next_before: null };
            }
            if (route.endsWith("/messages") && options.method === "POST") {
                await new Promise(resolve => { window.finishSend = resolve; });
            }
            return request(url, options);
        };
    }, modulePath("for-you/profile-gate.js"));
    await dm.locator(".dm-row").first().click();
    await expect(dm.locator(".dm-line")).toHaveCount(32);
    return dm;
}
const distance = node => node.scrollHeight - node.clientHeight - node.scrollTop;
async function away(scroll, gap) {
    await scroll.evaluate((el, gap) => { el.scrollTop = el.scrollHeight - el.clientHeight - gap; }, gap);
}
async function add(page, count, drop = false) {
    await page.evaluate(([n, remove]) => {
        window.extra = n;
        window.drop = remove;
        document.dispatchEvent(new Event("visibilitychange"));
    }, [count, drop]);
}

for (const [theme, width] of [["light", 320], ["dark", 390]]) test(
    "jump to latest counts only incoming messages while away in " + theme, async ({ page }, info) => {
        const dm = await timeline(page, theme, width);
        const scroll = dm.locator(".dm-scroll");
        const jump = dm.getByRole("button", { name: /jump to the latest message/i });
        await expect.poll(() => scroll.evaluate(distance)).toBeLessThan(2);
        await away(scroll, 240);
        await expect(jump).toHaveCount(0);
        await away(scroll, 280);
        await expect(jump).toBeVisible({ timeout: 1500 });
        await expect(jump).toHaveAccessibleName("Jump to the latest message");
        const top = await scroll.evaluate(el => el.scrollTop);
        await add(page, 2);
        await expect(jump).toHaveText("1 new message");
        await add(page, 3);
        await expect(jump).toHaveText("2 new messages");
        await expect(jump).toHaveAccessibleName("2 new, jump to the latest message");
        expect(await scroll.evaluate(el => el.scrollTop)).toBeCloseTo(top, 0);
        expect(await jump.evaluate(el => el.offsetHeight >= 44 && el.offsetWidth >= 44 &&
            el.getBoundingClientRect().bottom <= document.querySelector(".fy-dm form").getBoundingClientRect().top)).toBe(true);
        expect(await page.evaluate(() => readTo)).toEqual([32]);
        await page.screenshot({ path: info.outputPath("jump-" + theme + ".png"), scale: "css", animations: "disabled" });
        await jump.click();
        await expect.poll(() => scroll.evaluate(distance)).toBeLessThan(2);
        await expect(jump).toHaveCount(0);
        await expect.poll(() => page.evaluate(() => readTo)).toEqual([32, 35]);
    });

test("a removed anchor clears arrivals and submitting jumps before the reply", async ({ page }) => {
    const dm = await timeline(page, "light", 390);
    const scroll = dm.locator(".dm-scroll");
    const jump = dm.getByRole("button", { name: /jump to the latest message/i });
    await away(scroll, 550);
    await expect(jump).toBeVisible({ timeout: 1500 });
    await add(page, 1);
    await expect(jump).toHaveText("1 new message");
    await add(page, 3, true);
    await expect(jump).toHaveAccessibleName("Jump to the latest message");
    await dm.locator("textarea").fill("test");
    await dm.getByRole("button", { name: "Send", exact: true }).click();
    await page.waitForFunction(() => !!window.finishSend);
    await expect.poll(() => scroll.evaluate(distance)).toBeLessThan(2);
    await page.evaluate(() => finishSend());
});

test("240px threshold, repeated updates, capped display and account switch", async ({ page }) => {
    const dm = await timeline(page, "dark", 320);
    const scroll = dm.locator(".dm-scroll");
    const jump = dm.getByRole("button", { name: /jump to the latest message/i });
    await away(scroll, 241);
    await expect(jump).toHaveAccessibleName("Jump to the latest message");
    await away(scroll, 240);
    await expect(jump).toHaveCount(0);
    await away(scroll, 460);
    await expect(jump).toBeVisible();
    await add(page, 153);
    await expect(jump).toHaveText("99 new messages");
    await expect(jump).toHaveAccessibleName("102 new, jump to the latest message");
    await add(page, 153);
    await page.setViewportSize({ width: 320, height: 440 });
    await expect(jump).toHaveAccessibleName("102 new, jump to the latest message");
    await page.evaluate(() => dispatchEvent(new CustomEvent("valid:for-you-profiles")));
    await expect(dm).toHaveCount(0);
    expect(await page.evaluate(() => readTo)).toEqual([32]);
});
