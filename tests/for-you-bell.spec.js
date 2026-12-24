import { expect, test } from "@playwright/test";
import { modulePath } from "./fixtures/app-modules.js";

// The bell on a For You profile in a browser (AltPostProfileScreen.setBell):
// the tap turns it on and asks this browser for notifications, and the line
// under it says only what is true. ?postbell=1 is a server that sends the
// bell to browsers; ?push= is what this browser had said before.

const LEO = "a1000000-0000-4000-8000-000000000002";
const ON = "You’ll get a notification when @leo_on_keys posts.";
const OFF = "You won’t get notifications for @leo_on_keys’s posts.";
const BLOCKED = "Notifications are off.";
const NOT_ENABLED = "Notifications were not enabled.";
const FAILED = "Couldn’t update notifications. Please try again.";

const profile = (page) => page.locator(".fy-profile-screen:not(.hidden)").last();
const bell = (page) => profile(page).getByRole("button", { name: "Post notifications for @leo_on_keys" });
const saves = (page) => page.evaluate(() => window.__validForYou.debug().requests.filter((item) => item.path.endsWith("/post-notifications")).map((item) => item.body.on));

/** Leo's profile, followed, so it has a bell. */
async function openBell(page, query) {
    await page.goto(`/app/?demo=1&signin=1&recap=off&tab=feed&foryou=1&${query}`);
    await page.getByRole("button", { name: /^sign in$/i }).first().click();
    await expect(page.locator(".fy-page").first()).toBeVisible({ timeout: 20_000 });
    const open = () => page.evaluate((id) => void window.__validForYou.openProfile({ identityId: id }), LEO);
    await open();
    await profile(page).locator("[data-fy-follow-action=follow]").click();
    await expect(profile(page).locator("[data-fy-follow-action=unfollow]")).toBeVisible();
    await profile(page).locator("[data-fy-close]").click();
    await open();
    await expect(bell(page)).toHaveAttribute("aria-pressed", "false");
}

/** The bell's PUT is refused once with `status`. */
const refuseSave = (page, status) => page.evaluate(async ([path, code]) => {
    const { api } = (await import(path)).forYouScreens();
    const save = api.setPostBell;
    api.setPostBell = async () => {
        api.setPostBell = save;
        throw Object.assign(new Error("refused"), { name: "APIError", status: code, detail: {} });
    };
}, [modulePath("for-you/profile-gate.js"), status]);

test("allowing at the tap: the bell is on and says so, then the line goes", async ({ page }) => {
    await openBell(page, "postbell=1&push=default&pushanswer=granted");
    await bell(page).click();
    await expect(bell(page)).toHaveAttribute("aria-pressed", "true");
    await expect(profile(page).getByText(ON)).toBeVisible();
    await expect(profile(page).getByText(ON)).toHaveCount(0, { timeout: 5_000 });
    await bell(page).click();
    await expect(profile(page).getByText(OFF)).toBeVisible();
    await expect(bell(page)).toHaveAttribute("aria-pressed", "false");
    expect(await saves(page)).toEqual([true, false]);
});

for (const [name, query, line] of [
    ["refusing at the tap", "push=default&pushanswer=denied", BLOCKED],
    ["blocked before", "push=denied", BLOCKED],
    ["closing the question without an answer", "push=default&pushanswer=default", NOT_ENABLED],
]) test(`${name}: the bell stays on for the account, and the line says this browser won't alert`, async ({ page }, info) => {
    await openBell(page, `postbell=1&${query}`);
    await bell(page).click();
    await expect(profile(page).getByText(line)).toBeVisible();
    await expect(bell(page)).toHaveAttribute("aria-pressed", "true");
    await expect(profile(page).getByText(ON)).toHaveCount(0);
    if (name === "blocked before") for (const colorScheme of ["light", "dark"]) for (const [width, height] of [[412, 915], [320, 568]]) {
        await page.emulateMedia({ colorScheme });
        await page.setViewportSize({ width, height });
        await page.screenshot({ path: info.outputPath(`bell-blocked-${width}-${colorScheme}.png`), animations: "disabled", scale: "css" });
    }
    if (line === BLOCKED) {
        await profile(page).getByRole("button", { name: "How to turn on" }).click();
        const steps = page.getByRole("dialog", { name: "Turn on notifications" });
        await expect(steps).toBeVisible();
        await steps.getByRole("button", { name: "Got it" }).click();
        await expect(steps).toHaveCount(0);
    }
    // It stays: there is something to do about it.
    await page.waitForTimeout(3_500);
    await expect(profile(page).getByText(line)).toBeVisible();
    // Turning it off asks nothing and replaces the line.
    await bell(page).click();
    await expect(profile(page).getByText(OFF)).toBeVisible();
    await expect(profile(page).getByText(line)).toHaveCount(0);
});

test("the line while it is on, in light and dark", async ({ page }, info) => {
    await openBell(page, "postbell=1&push=granted");
    for (const colorScheme of ["light", "dark"]) for (const [width, height] of [[412, 915], [320, 568]]) {
        await page.emulateMedia({ colorScheme });
        await page.setViewportSize({ width, height });
        if (await bell(page).getAttribute("aria-pressed") === "true") await bell(page).click();
        await expect(bell(page)).toHaveAttribute("aria-pressed", "false");
        await bell(page).click();
        await expect(profile(page).getByText(ON)).toBeVisible();
        await page.screenshot({ path: info.outputPath(`bell-on-${width}-${colorScheme}.png`), animations: "disabled", scale: "css" });
    }
});

test("before the server sends the bell to browsers: it saves, asks nothing and promises nothing", async ({ page }) => {
    await openBell(page, "push=default&pushanswer=granted");
    await bell(page).click();
    await expect(bell(page)).toHaveAttribute("aria-pressed", "true");
    await page.waitForTimeout(600);
    for (const line of [ON, BLOCKED, NOT_ENABLED]) await expect(profile(page).getByText(line)).toHaveCount(0);
    expect(await saves(page)).toEqual([true]);
    await bell(page).click();
    await expect(profile(page).getByText(OFF)).toBeVisible();
});

test("a save that fails puts the bell back and says so; one refused because the follow ended reads the profile again", async ({ page }) => {
    await openBell(page, "postbell=1&push=granted");
    await refuseSave(page, 500);
    await bell(page).click();
    await expect(profile(page).getByText(FAILED)).toBeVisible();
    await expect(bell(page)).toHaveAttribute("aria-pressed", "false");
    await expect(profile(page).getByText(ON)).toHaveCount(0);
    const reads = () => page.evaluate((id) => window.__validForYou.debug().requests.filter((item) => item.path.split("?")[0].endsWith(`${id}/public`)).length, LEO);
    const before = await reads();
    await refuseSave(page, 409);
    await bell(page).click();
    await expect.poll(reads).toBeGreaterThan(before);
    await expect(profile(page).getByText(ON)).toHaveCount(0);
});
