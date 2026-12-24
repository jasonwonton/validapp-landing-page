import { expect, test } from "@playwright/test";
import { captureMemento, syntheticCamera } from "./fixtures/synthetic-camera.js";

// "Send to more…" under a Memento taken in a chat (iOS MementoReviewScreen,
// DailyHighlightComposerView.openSendToMore). "Weekend Crew" and "Mateo Lee"
// still take today's Memento in the demo; "Noah Williams" already has it.
test.use({ viewport: { width: 390, height: 844 } });

const mine = (page) => page.locator(".chat-message.mine .memento-label");
const sentAudiences = (page) => page.evaluate(() => window.audiences);

// A Memento from Weekend Crew, ready to send. `answer` changes what the
// server says to the publish: the chats it leaves out, or an error.
async function reviewFromCrew(page, answer = {}) {
    await syntheticCamera(page);
    await page.goto("/app/?demo=1&signin=1");
    await page.evaluate(async (answer) => {
        const { DemoAPI } = await import("/app/demo-api.js");
        const publish = DemoAPI.prototype.publishDailyHighlight;
        window.audiences = [];
        DemoAPI.prototype.publishDailyHighlight = async function (userId, mediaId, chatIds, ...rest) {
            window.audiences.push([...chatIds]);
            if (answer.refuses) throw Object.assign(new Error("None of the chosen chats can receive this Memento"), { status: 403 });
            const skipped = answer.skips || [];
            const result = await publish.call(this, userId, mediaId, chatIds.filter((id) => !skipped.includes(id)), ...rest);
            return { ...result, skipped_chat_ids: chatIds.filter((id) => skipped.includes(id)) };
        };
    }, answer);
    await page.getByRole("button", { name: /^sign in$/i }).click();
    await page.getByRole("button", { name: "Chats", exact: true }).click();
    await page.getByRole("button", { name: /Weekend Crew/ }).click();
    const review = await captureMemento(page);
    return { review, more: review.getByRole("button", { name: "Send to more…" }), sheet: page.getByRole("dialog", { name: "Send to" }) };
}

async function openMateo(page) {
    await page.getByRole("button", { name: "Back to chats" }).click();
    await page.getByRole("button", { name: /Mateo Lee/ }).click();
    await expect(page.locator(".chat-composer")).toBeVisible();
}

test.describe("Send to more from a chat's Memento", () => {
    test.beforeEach(() => test.slow());

    test("opens Send to with only this chat ticked, then sends one Memento to each chat picked, once", async ({ page }) => {
        const { review, more, sheet } = await reviewFromCrew(page);
        await expect(more).toHaveAttribute("aria-description", "Choose more chats and friends for this Memento");
        await more.click();
        const crew = sheet.getByRole("button", { name: "Weekend Crew", exact: true });
        const mateo = sheet.getByRole("button", { name: "Mateo Lee", exact: true });
        const noah = sheet.getByRole("button", { name: "Noah Williams", exact: true });
        await expect(crew).toHaveAttribute("aria-pressed", "true");
        await expect(crew).toContainText("You’re here");
        await expect(mateo).toHaveAttribute("aria-pressed", "false");
        await expect(noah).toBeDisabled();
        await expect(noah).toContainText("Already shared today");
        await expect(sheet.locator('.send-to-row[aria-pressed="true"]')).toHaveCount(1);
        await expect(sheet.locator(".send-to-send")).toHaveText("Send to Weekend Crew");
        // This chat always stays ticked.
        await crew.click();
        await expect(crew).toHaveAttribute("aria-pressed", "true");

        await mateo.click();
        await expect(sheet.locator(".send-to-send")).toHaveText("Send to 2");
        await sheet.locator(".send-to-send").click();
        await expect(sheet).toBeHidden();
        await expect(review).toBeHidden();
        await expect.poll(() => sentAudiences(page)).toEqual([["chat-friends", "chat-mateo"]]);
        await expect(mine(page)).toHaveCount(1);
        await expect(page.locator(".chat-message.mine.sending")).toHaveCount(0);
        await expect(page.getByRole("button", { name: "Take a Memento" })).toBeHidden();
        // The other chat has it too, and doesn't ask for one again.
        await openMateo(page);
        await expect(mine(page)).toHaveCount(1);
        await expect(page.getByRole("button", { name: "Take a Memento" })).toBeHidden();
        expect(await sentAudiences(page)).toHaveLength(1);
    });

    test("Cancel sends nothing, and the review's own Send still goes to this chat only", async ({ page }) => {
        const { review, more, sheet } = await reviewFromCrew(page);
        await more.click();
        await sheet.getByRole("button", { name: "Mateo Lee", exact: true }).click();
        await sheet.getByRole("button", { name: "Cancel" }).click();
        await expect(sheet).toBeHidden();
        await expect(review).toBeVisible();
        expect(await sentAudiences(page)).toEqual([]);
        await review.getByRole("button", { name: "Send to Weekend Crew", exact: true }).click();
        await expect(review).toBeHidden();
        await expect.poll(() => sentAudiences(page)).toEqual([["chat-friends"]]);
        await openMateo(page);
        await expect(mine(page)).toHaveCount(0);
        await expect(page.getByRole("button", { name: "Take a Memento" })).toBeVisible();
    });

    test("a chat that couldn't take it is named in the count and still asks for its own", async ({ page }) => {
        const { more, sheet } = await reviewFromCrew(page, { skips: ["chat-mateo"] });
        await more.click();
        await sheet.getByRole("button", { name: "Mateo Lee", exact: true }).click();
        await sheet.locator(".send-to-send").click();
        await expect(page.getByText("Sent to 1 chat. 1 chat couldn’t receive it — it may have closed or already have today’s Memento.")).toBeVisible();
        await expect(mine(page)).toHaveCount(1);
        await openMateo(page);
        await expect(mine(page)).toHaveCount(0);
        await expect(page.getByRole("button", { name: "Take a Memento" })).toBeVisible();
    });

    test("a refused Memento can be taken again in every chat it was for", async ({ page }) => {
        const { more, sheet } = await reviewFromCrew(page, { refuses: true });
        await more.click();
        await sheet.getByRole("button", { name: "Mateo Lee", exact: true }).click();
        await sheet.locator(".send-to-send").click();
        await expect(page.locator(".chat-message.mine.failed .memento-label")).toHaveCount(1);
        await expect(page.getByRole("button", { name: "Take a Memento" })).toBeVisible();
        await openMateo(page);
        await expect(page.getByRole("button", { name: "Take a Memento" })).toBeVisible();
    });

    test("Same as last time offers the others, and this chat alone doesn't replace it", async ({ page }) => {
        const { more, sheet } = await reviewFromCrew(page);
        const saved = () => page.evaluate(() => JSON.parse(localStorage.getItem("valid:memento-last-audience:demo-user")));
        await page.evaluate(() => localStorage.setItem("valid:memento-last-audience:demo-user", JSON.stringify(["chat-friends", "chat-mateo"])));
        await more.click();
        const last = sheet.getByRole("button", { name: "Same as last time" });
        await expect(last).toContainText("Mateo Lee");
        await expect(last).not.toContainText("Weekend Crew");
        await last.click();
        await expect(sheet.locator(".send-to-send")).toHaveText("Send to 2");
        await last.click();
        await expect(sheet.locator(".send-to-send")).toHaveText("Send to Weekend Crew");
        await sheet.locator(".send-to-send").click();
        await expect.poll(() => sentAudiences(page)).toEqual([["chat-friends"]]);
        expect(await saved()).toEqual(["chat-friends", "chat-mateo"]);
    });

    test("the Camera tab's Memento has no chat of its own, so no such button", async ({ page }) => {
        await syntheticCamera(page);
        await page.goto("/app/?demo=1&signin=1");
        await page.getByRole("button", { name: /^sign in$/i }).click();
        await page.getByRole("button", { name: "Camera", exact: true }).click();
        const review = page.getByRole("dialog", { name: "Today's Memento" });
        await review.getByRole("button", { name: "Take the back photo", exact: true }).click();
        await review.getByRole("button", { name: "Take the front photo", exact: true }).click();
        await expect(review.locator(".memento-publish")).toHaveText("Send");
        await expect(review.locator(".memento-publish")).toBeEnabled();
        await expect(review.locator("[data-memento-more]")).toBeHidden();
    });
});
