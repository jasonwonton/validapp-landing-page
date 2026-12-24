import { test, expect } from "@playwright/test";
import { moduleRoute } from "./fixtures/app-modules.js";

// Review follow-ups to the safety pack: offline entry points, sign-out
// closing account-bound overlays, failure paths, and lost save responses.

async function signIn(page, query = "") {
    await page.goto(`/app/?demo=1&signin=1&recap=off${query}`);
    await page.getByRole("button", { name: /^sign in$/i }).click();
    await expect(page.getByRole("button", { name: "Feed", exact: true })).toBeVisible();
}

const calls = (page) => page.evaluate(() => window.__demoSafetyCalls || []);
const failNext = (page, failures) => page.evaluate((value) => { window.__demoSafetyFailure = value; }, failures);
const OFFLINE = "Reporting is unavailable offline. Try again.";

test("offline, the profile's actions say so instead of doing nothing", async ({ page }) => {
    await page.route(moduleRoute("safety/index.js"), (route) => route.abort());
    await signIn(page, "&nominations=1");
    await page.getByRole("button", { name: "School", exact: true }).click();
    await page.getByRole("button", { name: "Open Maya Chen’s profile." }).click();
    const profile = page.locator("#classmateProfileDialog");
    await profile.getByRole("button", { name: "More profile actions" }).click();
    await expect(page.locator("#toast")).toHaveText(OFFLINE);
    await expect(page.locator("dialog.safety-action-sheet, dialog.report-flow")).toHaveCount(0);
});

test("offline, a comment's actions say so too", async ({ page }) => {
    await page.route(moduleRoute("safety/index.js"), (route) => route.abort());
    await signIn(page);
    await page.getByRole("button", { name: "School", exact: true }).click();
    await page.locator("[data-feed-detail='9003']").click();
    await page.locator("#feedDetailDialog").getByRole("button", { name: "Open 4 comments" }).click();
    await page.locator("[data-comment-id='11111111-1111-4111-8111-111111111111']").getByRole("button", { name: /More actions/ }).click();
    await expect(page.locator("#toast")).toHaveText(OFFLINE);
});

test("with polls off, Play shows Polls are off even when the report flows can't load", async ({ page }) => {
    await page.route(moduleRoute("safety/index.js"), (route) => route.abort());
    await signIn(page, "&pollsoff=1");
    await page.getByRole("button", { name: "Play", exact: true }).click();
    await page.locator("#playCard [data-choice]").first().click();
    const off = page.getByRole("region", { name: "Polls are off" });
    await expect(off).toBeVisible();
    // The refused vote's aura doesn't float over it.
    await expect(page.locator(".aura-flight")).toHaveCount(0);
});

test("a sign-out in place closes Privacy and the moderation notice, unacknowledged, and forgets polls-off", async ({ page }) => {
    await signIn(page, "&commentnotice=readonly&pollsoff=1");
    const notice = page.getByRole("dialog", { name: "Your account is read-only" });
    await expect(notice).toBeVisible();
    await page.evaluate(() => window.dispatchEvent(new CustomEvent("valid:session-expired")));
    await expect(notice).toBeHidden();
    expect((await calls(page)).filter((call) => call.kind === "acknowledgeCommentModerationNotice")).toEqual([]);
    expect(await page.evaluate(() => localStorage.getItem("valid.privacy.pollsOffUserIds"))).toBeNull();
});

test("Privacy closes when the session ends under it", async ({ page }) => {
    await signIn(page, "&tab=profile");
    await page.locator("#privacyButton").click();
    const screen = page.getByRole("dialog", { name: "Privacy", exact: true });
    await expect(screen).toBeVisible();
    await page.evaluate(() => window.dispatchEvent(new CustomEvent("valid:session-expired")));
    await expect(screen).toHaveCount(0);
});

test("a lost save response whose change landed shows no error", async ({ page }) => {
    await signIn(page, "&tab=profile");
    await page.locator("#privacyButton").click();
    const screen = page.getByRole("dialog", { name: "Privacy", exact: true });
    await page.evaluate(async () => {
        const { DemoAPI } = await import("/app/demo-api.js");
        const original = DemoAPI.prototype.setCommentAudience;
        // Saved on the server, then the response is lost.
        DemoAPI.prototype.setCommentAudience = async function (...args) {
            await original.apply(this, args);
            throw Object.assign(new Error("Request failed"), { name: "APIError", status: 503, detail: "Lost confirmation" });
        };
    });
    await screen.locator('[data-who-can="comments"]').click();
    const sheet = page.getByRole("dialog", { name: "Who can comment on my posts" });
    await sheet.getByRole("radio", { name: /Friends/ }).click();
    await expect(sheet.getByRole("radio", { name: /Friends/ })).toHaveAttribute("aria-checked", "true");
    await expect(sheet.getByRole("alert")).toHaveCount(0);
});

test("a chat report that fails stays open with the error", async ({ page }) => {
    await signIn(page);
    await page.getByRole("button", { name: "Chats", exact: true }).click();
    await page.getByRole("button", { name: /Noah Williams/ }).first().click();
    await page.getByRole("button", { name: "Chat details" }).click();
    await page.getByRole("button", { name: "Report chat" }).click();
    const sheet = page.locator("dialog.report-flow");
    await sheet.getByRole("button", { name: "Spam or scam" }).click();
    await failNext(page, { reportChat: { status: 500, message: "Valid is having trouble right now. Please try again in a moment." } });
    await sheet.getByRole("button", { name: "Send Report" }).click();
    await expect(sheet.getByRole("alert")).not.toBeEmpty();
    await expect(page.getByRole("dialog", { name: "Report submitted" })).toHaveCount(0);
    await failNext(page, null);
    await sheet.getByRole("button", { name: "Send Report" }).click();
    await expect(page.getByRole("dialog", { name: "Report submitted" })).toBeVisible();
});

test("a question report that fails stays open, then sends", async ({ page }) => {
    await signIn(page);
    await page.locator("[data-feed-detail='9001']").click();
    const detail = page.locator("#feedDetailDialog");
    await detail.getByRole("button", { name: "More poll actions" }).click();
    await detail.getByRole("menuitem", { name: "Report a Safety Issue" }).click();
    const sheet = page.locator("dialog.report-flow");
    await sheet.getByRole("button", { name: "Spam or scam" }).click();
    await failNext(page, { reportQuestion: { status: 500, message: "Valid is having trouble right now. Please try again in a moment." } });
    await sheet.getByRole("button", { name: "Send Report" }).click();
    await expect(sheet.getByRole("alert")).not.toBeEmpty();
    await expect(detail).toBeVisible();
    await failNext(page, null);
    await sheet.getByRole("button", { name: "Send Report" }).click();
    await expect(detail).toBeHidden();
});

test("a comment report that fails puts the comment back and says so", async ({ page }) => {
    await signIn(page);
    await page.getByRole("button", { name: "School", exact: true }).click();
    await page.locator("[data-feed-detail='9003']").click();
    await page.locator("#feedDetailDialog").getByRole("button", { name: "Open 4 comments" }).click();
    const row = page.locator("[data-comment-id='11111111-1111-4111-8111-111111111111']");
    await failNext(page, { reportPollComment: { status: 500 } });
    await row.getByRole("button", { name: /More actions/ }).click();
    await page.getByRole("button", { name: "Report…" }).click();
    await page.getByRole("dialog", { name: "Why are you reporting this?" }).getByRole("button", { name: "Spam or scam" }).click();
    await expect(page.locator("#toast .toast-title")).toHaveText("Couldn't send your report");
    await expect(page.locator("#toast .toast-detail")).toHaveText("It's back in the list. Check your connection and try again.");
    await expect(row).toBeVisible();
});

test("a photo that doesn't upload keeps the report open and says so", async ({ page }) => {
    await signIn(page, "&nominations=1");
    await page.getByRole("button", { name: "School", exact: true }).click();
    await page.getByRole("button", { name: "Open Maya Chen’s profile." }).click();
    const profile = page.locator("#classmateProfileDialog");
    await profile.getByRole("button", { name: "More profile actions" }).click();
    await page.locator("dialog.safety-action-sheet[open]").getByRole("button", { name: "Report", exact: true }).click();
    const sheet = page.locator("dialog.report-flow");
    await sheet.getByRole("button", { name: "Bullying or harassment" }).click();
    const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");
    await sheet.locator("[data-report-photo-input]").setInputFiles({ name: "proof.png", mimeType: "image/png", buffer: png });
    await expect(sheet.getByText("Photo added")).toBeVisible();
    await failNext(page, { uploadReportPhoto: { status: 503 } });
    await sheet.getByRole("button", { name: "Report & Block" }).click();
    await expect(sheet.getByRole("alert")).toHaveText("The photo couldn't be added. Try again, or remove it to report without it.");
    expect((await calls(page)).filter((call) => call.kind === "reportUser")).toEqual([]);
    await failNext(page, null);
    await sheet.getByRole("button", { name: "Report & Block" }).click();
    await expect(sheet).toBeHidden();
    await expect(page.locator("#toast")).toHaveText("Report sent. Thank you for helping keep Valid safe.");
});

test("a notice whose acknowledgement fails still closes", async ({ page }) => {
    await page.addInitScript(() => { window.__demoSafetyFailure = { acknowledgeCommentModerationNotice: { status: 503 } }; });
    await signIn(page, "&commentnotice=readonly");
    const notice = page.getByRole("dialog", { name: "Your account is read-only" });
    await notice.getByRole("button", { name: "I understand" }).click();
    await expect(notice).toBeHidden();
    expect((await calls(page)).filter((call) => call.kind === "acknowledgeCommentModerationNotice")).toHaveLength(1);
});

test("Report this Story reports every segment of a recording, as iOS", async ({ page }) => {
    await signIn(page, "&stories=1&storyrecording=1");
    await page.getByRole("button", { name: "Noah Williams's Story, new" }).click();
    const viewer = page.getByRole("dialog", { name: "Story viewer" });
    await viewer.getByRole("button", { name: "Story options" }).click();
    await page.locator("dialog.story-options-sheet").getByRole("button", { name: "Report this Story" }).click();
    await expect(viewer).toBeHidden();
    expect((await calls(page)).filter((call) => call.kind === "reportStory")).toEqual([
        { kind: "reportStory", storyId: "story-noah", reason: "inappropriate_content" },
        { kind: "reportStory", storyId: "story-noah-2", reason: "inappropriate_content" },
    ]);
});

test("Sign out forgets polls-off on this device", async ({ page }) => {
    await signIn(page, "&pollsoff=1&tab=profile");
    await page.getByRole("button", { name: "Play", exact: true }).click();
    await page.locator("#playCard [data-choice]").first().click();
    await expect(page.getByRole("region", { name: "Polls are off" })).toBeVisible();
    expect(await page.evaluate(() => localStorage.getItem("valid.privacy.pollsOffUserIds"))).not.toBeNull();
    await page.getByRole("button", { name: "Profile", exact: true }).click();
    await page.locator("#profileSignOutButton").click();
    await page.waitForURL(/signin=1/);
    expect(await page.evaluate(() => localStorage.getItem("valid.privacy.pollsOffUserIds"))).toBeNull();
});

test("Polls are off removes only Play's own aura flight", async ({ page }) => {
    await signIn(page, "&pollsoff=1");
    await page.getByRole("button", { name: "Play", exact: true }).click();
    // Another surface's reward (Ask Me answers use the same class) mid-flight.
    await page.evaluate(() => {
        const other = document.createElement("span");
        other.className = "aura-flight";
        other.id = "otherFlight";
        document.body.append(other);
    });
    await page.locator("#playCard [data-choice]").first().click();
    await expect(page.getByRole("region", { name: "Polls are off" })).toBeVisible();
    await expect(page.locator('.aura-flight[data-aura-source="play"]')).toHaveCount(0);
    await expect(page.locator("#otherFlight")).toHaveCount(1);
});

test("a Privacy confirmation closes on an in-place sign-out and sends nothing", async ({ page }) => {
    await signIn(page, "&tab=profile");
    await page.locator("#privacyButton").click();
    const screen = page.getByRole("dialog", { name: "Privacy", exact: true });
    await screen.getByRole("switch", { name: /Appear in polls/ }).click();
    const confirm = page.getByRole("dialog", { name: "Turn polls off?" });
    await expect(confirm).toBeVisible();
    await page.evaluate(() => window.dispatchEvent(new CustomEvent("valid:session-expired")));
    await expect(confirm).toHaveCount(0);
    await expect(screen).toHaveCount(0);
    expect((await calls(page)).filter((call) => call.kind === "setPollParticipation")).toEqual([]);
});
