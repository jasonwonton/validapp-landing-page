import { test, expect } from "@playwright/test";
// Temporary: screenshots for the parity report. Not committed.
const DIR = process.env.SHOTS_DIR;
const SIZES = [[320, 568], [360, 740], [390, 844], [412, 915]];
test.skip(!DIR, "shots only");
for (const [width, height] of SIZES) for (const theme of ["light", "dark"]) for (const big of [false, true]) {
    test(`phone warning ${width}x${height} ${theme}${big ? " 150%" : ""}`, async ({ page }, info) => {
        test.skip(info.project.name !== "android");
        await page.setViewportSize({ width, height });
        await page.goto("/app/?demo=1&signin=1");
        await page.evaluate(async () => {
            const { DemoAPI } = await import("/app/demo-api.js");
            const { APIError } = await import("/app/api.js");
            const original = DemoAPI.prototype.getChatMessages;
            DemoAPI.prototype.getChatMessages = async function (...args) {
                const r = await original.apply(this, args);
                const theirs = r.items.filter(i => !i.viewer_is_sender && i.kind === "text" && i.status === "active");
                if (theirs.length) Object.assign(theirs.at(-1), { body: "my number is 408 555 0134", notice: "phone_number" });
                return r;
            };
            DemoAPI.prototype.sendChatMessage = async function () { throw new APIError("x", 409, { code: "phone_number_warning" }); };
        });
        await page.getByRole("button", { name: /^sign in$/i }).click();
        await page.locator("html").evaluate((el, [t, b]) => { el.dataset.theme = t; if (b) el.style.fontSize = "150%"; }, [theme, big]);
        await page.getByRole("button", { name: "Chats", exact: true }).click();
        await page.getByRole("button", { name: /Noah Williams/ }).first().click();
        await expect(page.locator("[data-phone-number-notice]")).toBeVisible();
        const tag = `${width}x${height}-${theme}${big ? "-150" : ""}`;
        await page.screenshot({ path: `${DIR}/phone-notice-${tag}.png` });
        await page.locator(".chat-composer textarea").fill("text me 408 555 0134");
        await page.getByRole("button", { name: "Send message", exact: true }).click();
        await expect(page.locator("[data-phone-warning]")).toBeVisible();
        await page.waitForTimeout(300);
        await page.screenshot({ path: `${DIR}/phone-warning-${tag}.png` });
    });
}
