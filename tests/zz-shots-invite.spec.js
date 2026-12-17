import { test, expect } from "@playwright/test";
const DIR = process.env.SHOTS_DIR;
const SIZES = [[320, 568], [360, 740], [390, 844], [412, 915]];
test.skip(!DIR, "shots only");
const REQUEST = { id: "chat-request", display_name: "Riley Park", name: null, status: "pending", owner_user_id: "stranger-1", membership_id: "m", membership_status: "invited", role: "member", accepted_count: 1, pending_count: 1, member_previews: [], pair_display_name: "Riley Park", invited_by_first_name: "Riley", invited_by_last_name: "Park", people_request: "added_you", friend_request: "incoming" };
for (const [width, height] of SIZES) for (const theme of ["light", "dark"]) for (const big of [false, true]) {
    test(`invite ${width}x${height} ${theme}${big ? " 150%" : ""}`, async ({ page }, info) => {
        test.skip(info.project.name !== "android");
        await page.setViewportSize({ width, height });
        await page.goto("/app/?demo=1&signin=1");
        await page.evaluate(async (request) => {
            const { DemoAPI } = await import("/app/demo-api.js");
            const getChats = DemoAPI.prototype.getChats;
            DemoAPI.prototype.getChats = async function (...a) { if (!this.seeded) { this.seeded = true; this.chats.unshift({ ...request, last_message_at: new Date().toISOString(), updated_at: new Date().toISOString() }); } return getChats.apply(this, a); };
        }, REQUEST);
        await page.getByRole("button", { name: /^sign in$/i }).click();
        await page.locator("html").evaluate((el, [t, b]) => { el.dataset.theme = t; if (b) el.style.fontSize = "150%"; }, [theme, big]);
        await page.getByRole("button", { name: "Chats", exact: true }).click();
        await page.locator('[data-list-key="chat-request"] .chat-row-main').click();
        const tag = `${width}x${height}-${theme}${big ? "-150" : ""}`;
        await expect(page.getByRole("button", { name: "More" })).toBeVisible();
        await page.screenshot({ path: `${DIR}/friend-request-${tag}.png` });
        await page.getByRole("button", { name: "More" }).click();
        await page.waitForTimeout(300);
        await page.screenshot({ path: `${DIR}/friend-request-more-${tag}.png` });
    });
}
