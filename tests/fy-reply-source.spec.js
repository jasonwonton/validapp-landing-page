// What a video reply answers (six7 ios ForYouReplyToChip, ForYouPostReplyCard,
// ForYouReplyCommentSticker), in the demo at ?fyreply=.
import { expect, test } from "@playwright/test";

const first = "c3000000-0000-4000-8000-000000000001";
const page1 = page => page.locator(`.fy-layer [data-fy-page="${first}"]`);
const reply = page => page1(page).locator("[data-fy-reply]");
const route = page => page.locator(".fy-post-route:not(.hidden)");

async function start(page, state, { colorScheme = "light", extra = "" } = {}) {
    await page.setViewportSize({ width: 393, height: 852 });
    await page.emulateMedia({ colorScheme });
    await page.goto(`/app/?demo=1&signin=1&recap=off&tab=feed&foryou=1&fyreply=${state}${extra}`);
    await page.getByRole("button", { name: /^sign in$/i }).first().click();
    await expect(page1(page)).toBeVisible();
}

test("the chip names the post it answers, opens it, and Back returns to the video", async ({ page }, info) => {
    await start(page, "chip");
    const chip = reply(page);
    await expect(chip).toHaveText("Reply to @private.priya");
    await expect(chip).toHaveAttribute("aria-description", "Opens the post this replies to");
    const above = await chip.evaluate(node => node.getBoundingClientRect().bottom <= node.parentElement.querySelector(".fy-owner").getBoundingClientRect().top + 12);
    expect(above).toBe(true);
    await page.screenshot({ path: info.outputPath("chip.png"), scale: "css", animations: "disabled" });
    await chip.click();
    await expect(route(page).locator('[data-fy-page="c3000000-0000-4000-8000-000000000003"]')).toBeVisible();
    await page.goBack();
    await expect(route(page)).toHaveCount(0);
    await expect(chip).toBeFocused();
});

test("the movable card sits on the video where its creator put it", async ({ page }, info) => {
    await start(page, "card");
    await expect(reply(page)).toHaveAccessibleName("Reply to @maya.makes’s video");
    await expect(page1(page).locator(".fy-reply-chip")).toHaveCount(0);
    const [card, hit, media] = await Promise.all([".fy-reply-card", "[data-fy-reply]", ".fy-media"].map(name => page1(page).locator(name).boundingBox()));
    expect(Math.abs(card.x - hit.x) + Math.abs(card.y - hit.y)).toBeLessThan(2);
    expect(card.y).toBeGreaterThan(media.y + media.height * .16 - 1);
    expect(card.x + card.width).toBeLessThan(media.x + media.width * .83);
    await page.screenshot({ path: info.outputPath("card.png"), scale: "css", animations: "disabled" });
    await reply(page).click();
    await expect(route(page).locator('[data-fy-page="c3000000-0000-4000-8000-000000000004"]')).toBeVisible();
});

for (const colorScheme of ["light", "dark"]) test(`the comment on the video asks first, then opens its comments (${colorScheme})`, async ({ page }, info) => {
    await start(page, "comment", { colorScheme });
    await expect(page1(page).locator(".fy-reply-card b")).toHaveText(/^Reply to @.+’s comment$/);
    const see = page1(page).getByRole("button", { name: "See comment", exact: true });
    await reply(page).click();
    await expect(see.locator("img")).toBeVisible();
    await page.screenshot({ path: info.outputPath(`comment-${colorScheme}.png`), scale: "css", animations: "disabled" });
    // A tap elsewhere, a second tap, or four seconds put it away.
    await reply(page).click();
    await expect(see).toHaveCount(0);
    await reply(page).click();
    await expect(see).toBeVisible();
    await expect(see).toHaveCount(0, { timeout: 6000 });
    await reply(page).click();
    await see.click();
    await expect(route(page).locator('[data-fy-page="c3000000-0000-4000-8000-000000000002"]')).toBeVisible();
    await expect(page.locator("dialog.fy-comments-sheet[open] .fy-c-row.is-focused")).toBeVisible();
});

test("with the first design, or from a keyboard, the comment opens at once", async ({ page }) => {
    await start(page, "fixed");
    await reply(page).click();
    await expect(page.locator("dialog.fy-comments-sheet[open] .fy-c-row.is-focused")).toBeVisible();
    await start(page, "comment");
    await reply(page).press("Enter");
    await expect(page.locator("dialog.fy-comments-sheet[open] .fy-c-row.is-focused")).toBeVisible();
});

test("other videos have nothing", async ({ page }) => {
    await start(page, "chip");
    await expect(reply(page)).toBeVisible();
    await expect(page.locator(".fy-layer [data-fy-reply]")).toHaveCount(1);
});
