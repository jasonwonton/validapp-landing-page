import { expect, test } from "@playwright/test";

// six7 ios ChatPendingCallNoticeCard: calling a group while someone hasn't
// accepted it says who won't be called, over the message bar.
const card = (page) => page.locator("[data-pending-call-slot] section");
const callButton = (page) => page.getByRole("button", { name: "Start voice call" });
const overlay = (page) => page.locator(".call-overlay[open]");

async function openRoom(page, pending, chat = "chat-friends") {
    await page.goto(`/app/?demo=1&signin=1&calls=1&recap=off&callpending=${pending}&tab=chats&chat=${chat}`);
    await page.getByRole("button", { name: /^sign in$/i }).click();
    await expect(page.locator(".chat-room-screen .chat-composer")).toBeVisible();
    await expect(callButton(page)).toBeVisible();
}

test("a group with people still invited says so first; Not now calls nobody", async ({ page }, info) => {
    await page.setViewportSize({ width: 393, height: 852 });
    await openRoom(page, 2);
    await callButton(page).click();
    await expect(card(page).locator("strong")).toHaveText("Eli and Sofia haven’t accepted yet");
    await expect(card(page).locator("small")).toHaveText("They won’t be notified about this call. You can still call everyone who has accepted.");
    await expect(overlay(page)).toHaveCount(0);
    const place = await page.evaluate(() => {
        const box = (selector) => document.querySelector(selector).getBoundingClientRect();
        return { card: box("[data-pending-call-slot] section").bottom, bar: box(".chat-composer").top, low: box(".chat-composer").bottom };
    });
    expect(place.card).toBeLessThanOrEqual(place.bar);
    expect(place.low).toBeLessThanOrEqual(852);
    for (const colorScheme of ["light", "dark"]) {
        await page.emulateMedia({ colorScheme });
        await page.screenshot({ path: info.outputPath(`pending-call-${colorScheme}.png`), animations: "disabled", scale: "css" });
    }
    await page.getByRole("button", { name: "Not now" }).click();
    await expect(card(page)).toHaveCount(0);
    await expect(overlay(page)).toHaveCount(0);
});

test("Call accepted members starts the call", async ({ page }) => {
    await openRoom(page, 1);
    await callButton(page).click();
    await expect(card(page).locator("strong")).toHaveText("Eli hasn’t accepted this chat yet");
    await page.getByRole("button", { name: "Call accepted members" }).click();
    await expect(overlay(page)).toBeVisible();
    await expect(overlay(page).locator("[data-call-title]")).toHaveText("Weekend Crew");
    await expect(card(page)).toHaveCount(0);
});

test("the card leaves with its room, and nobody waiting means no card", async ({ page }) => {
    await openRoom(page, 1);
    await callButton(page).click();
    await expect(card(page)).toBeVisible();
    await page.getByRole("button", { name: "Back to chats" }).click();
    await page.locator('[data-open-chat="chat-noah"]').first().click();
    await expect(callButton(page)).toBeVisible();
    await expect(card(page)).toHaveCount(0);
    await callButton(page).click();
    await expect(overlay(page)).toBeVisible();
    await expect(card(page)).toHaveCount(0);
});
