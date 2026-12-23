import { expect, test } from "@playwright/test";
import { modulePath } from "./fixtures/app-modules.js";
import { school, card, ids } from "./fixtures/school-feed.js";

const expand = page => card(page, ids.single).getByRole("button", { name: "Open full screen" });
const viewer = page => page.getByRole("dialog", { name: "Maya Chen's Memento" });
const swap = root => root.getByRole("button", { name: "Swap front and back photos" });

for (const colorScheme of ["light", "dark"]) test("two-shot School Memento swaps in the feed and full screen in " + colorScheme, async ({ page }, info) => {
    await page.emulateMedia({ colorScheme });
    await school(page, { twoShots: true });
    const single = card(page, ids.single);
    await expect(expand(page)).toBeVisible({ timeout: 3000 });
    const flip = swap(single);
    await flip.click();
    await expect(flip).toHaveAttribute("aria-pressed", "true");
    await expect(flip.locator("img").last()).toHaveCSS("opacity", "1");
    await single.evaluate(card => card.scrollIntoView({ block: "center", behavior: "instant" }));
    await single.screenshot({ path: info.outputPath("school-card-" + colorScheme + ".png"), scale: "css", animations: "disabled" });
    await expand(page).click();
    const modal = viewer(page);
    await expect(modal).toBeVisible();
    await expect(modal).toContainText("Sunset walk");
    await expect(swap(modal)).toHaveAttribute("aria-pressed", "false");
    await swap(modal).click();
    await expect(swap(modal)).toHaveAttribute("aria-pressed", "true");
    await expect(swap(modal).locator("img").last()).toHaveCSS("opacity", "1");
    await page.screenshot({ path: info.outputPath("school-photo-" + colorScheme + ".png"), scale: "css", animations: "disabled" });
    await modal.getByRole("button", { name: "Close" }).click();
    await expect(modal).toHaveCount(0);
    await expect(flip).toHaveAttribute("aria-pressed", "true");
    await expand(page).click();
    await page.keyboard.press("Escape");
    await expect(modal).toHaveCount(0);
});

test("blocking a School Memento author closes the full screen photo immediately", async ({ page }) => {
    await school(page, { twoShots: true });
    await expand(page).click();
    await expect(viewer(page)).toBeVisible();
    await page.evaluate(() => window.dispatchEvent(new CustomEvent("valid:block-change", {
        detail: { viewerId: "demo-user", personId: "5f5aa68a-945c-4877-8dbe-4611973d9806", blocked: true },
    })));
    await expect(viewer(page)).toHaveCount(0);
    await expect(card(page, ids.single)).toHaveCount(0);
});

test("a changed session dismisses the two-shot viewer", async ({ page }) => {
    await school(page, { twoShots: true });
    await expand(page).click();
    await expect(viewer(page)).toBeVisible();
    await page.evaluate(async (path) => {
        const { DemoAPI } = await import(path);
        DemoAPI.prototype.sessionRevision = 999;
        window.dispatchEvent(new Event("pageshow"));
    }, modulePath("demo-api.js"));
    await expect(viewer(page)).toHaveCount(0);
});

test("a failed swap keeps the current photo and the next tap retries", async ({ page }) => {
    await page.route("**/for-you/photo2.jpg", route => route.abort());
    await school(page, { twoShots: true });
    await expand(page).click();
    const flip = swap(viewer(page));
    await flip.click();
    await expect(page.locator("#toast")).toContainText("Couldn't load this photo");
    await expect(flip).toHaveAttribute("aria-pressed", "false");
    await expect(flip.locator("img").first()).toHaveCSS("opacity", "1");
    await page.unroute("**/for-you/photo2.jpg");
    await flip.click();
    await expect(flip).toHaveAttribute("aria-pressed", "true");
});

test("an expired session immediately dismisses a School photo", async ({ page }) => {
    await school(page, { twoShots: true });
    await expand(page).click();
    await expect(viewer(page)).toBeVisible();
    await page.evaluate(() => window.dispatchEvent(new Event("valid:session-expired")));
    await expect(viewer(page)).toHaveCount(0, { timeout: 1500 });
});
