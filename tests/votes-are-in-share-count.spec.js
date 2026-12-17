import { expect, test } from "@playwright/test";

// VotesAreInModel's share events: a browser's share sheet counts as step
// "share" once it finishes; a cancel or a refusal counts nothing; a save is "save".

async function openRecap(page, shareBehaviour) {
    await page.addInitScript((behaviour) => {
        window.__shareCalls = 0;
        navigator.canShare = () => true;
        navigator.share = async () => {
            window.__shareCalls += 1;
            if (behaviour === "cancel") throw new DOMException("Share canceled", "AbortError");
            if (behaviour === "refuse") throw new DOMException("Not allowed", "NotAllowedError");
            if (behaviour === "hold") await new Promise((resolve) => { window.__finishShare = resolve; });
        };
    }, shareBehaviour);
    await page.goto("/app/?demo=1&signin=1&recap=on");
    await page.evaluate(async () => {
        const { DemoAPI } = await import("/app/demo-api.js");
        window.__events = [];
        DemoAPI.prototype.sendOnboardingEvents = async (body) => { window.__events.push(...body.events); return { accepted: body.events.length }; };
    });
    await page.getByRole("button", { name: /^sign in$/i }).click();
    const share = page.locator('[data-votes-action="share-card"][data-method="share"]');
    await expect(share.first()).toBeVisible({ timeout: 15_000 });
    return share.first();
}

const shareEvents = (page) => page.evaluate(() => window.__events.filter((event) => event.event === "votes_are_in.card_share"));

test("a finished share sheet counts one card share with step share", async ({ page }) => {
    const share = await openRecap(page, "share");
    await share.click();
    await expect.poll(() => shareEvents(page)).toEqual([expect.objectContaining({ event: "votes_are_in.card_share", step: "share" })]);
});

test("a cancelled share sheet counts nothing", async ({ page }) => {
    const share = await openRecap(page, "cancel");
    await share.click();
    await expect.poll(() => page.evaluate(() => window.__shareCalls)).toBe(1);
    await page.waitForTimeout(300);
    expect(await shareEvents(page)).toEqual([]);
});

test("a share that finishes after the account signed out counts nothing", async ({ page }) => {
    const share = await openRecap(page, "hold");
    await share.click();
    await expect.poll(() => page.evaluate(() => typeof window.__finishShare)).toBe("function");
    await page.evaluate(() => dispatchEvent(new Event("valid:session-expired")));
    await page.evaluate(() => window.__finishShare());
    await page.waitForTimeout(300);
    expect(await shareEvents(page)).toEqual([]);
});
