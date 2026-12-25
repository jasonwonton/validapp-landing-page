import { test, expect } from "@playwright/test";

// What the web shows when the server refuses for safety reasons, matched to
// the iPhone app: Polls are off (PlayPollsOffView), a parent's lock ("Set
// by your parent."), the moderation notice at launch (read-only accounts
// and comment pauses), and Ask Me's paused/removed titles.

async function signIn(page, query = "") {
    await page.goto(`/app/?demo=1&signin=1&recap=off${query}`);
    await page.getByRole("button", { name: /^sign in$/i }).click();
    await expect(page.getByRole("button", { name: "Feed", exact: true })).toBeVisible();
}

const calls = (page) => page.evaluate(() => window.__demoSafetyCalls || []);

test("a vote refused because polls are off shows Polls are off, and Turn polls on brings cards back", async ({ page }) => {
    await signIn(page, "&pollsoff=1");
    await page.getByRole("button", { name: "Play", exact: true }).click();
    await page.locator("#playCard [data-choice]").first().click();
    const off = page.getByRole("region", { name: "Polls are off" });
    await expect(off).toContainText("You’re not in anyone’s polls, and you don’t answer them. You can still watch, post and chat.");
    await expect(page.locator("#toast")).not.toContainText("Polls are off for your account");
    // Remembered for this account, as iOS does.
    await page.reload();
    await page.getByRole("button", { name: /^sign in$/i }).click().catch(() => {});
    await page.getByRole("button", { name: "Play", exact: true }).click();
    await expect(off).toBeVisible();
    await off.getByRole("button", { name: "Turn polls on" }).click();
    await expect(off).toBeHidden();
    await expect(page.locator("#playCard [data-choice]").first()).toBeVisible();
    expect((await calls(page)).filter((call) => call.kind === "setPollParticipation")).toEqual([{ kind: "setPollParticipation", in_polls: true }]);
});

test("polls a parent turned off say who set them, with no button", async ({ page }) => {
    await signIn(page, "&pollsoff=1&parentlock=polls");
    await page.getByRole("button", { name: "Play", exact: true }).click();
    await page.locator("#playCard [data-choice]").first().click();
    const off = page.getByRole("region", { name: "Polls are off" });
    await expect(off.getByText("Set by your parent.")).toBeVisible();
    await expect(off.getByRole("button", { name: "Turn polls on" })).toHaveCount(0);
});

test("a read-only account sees its notice at launch, closed only by I understand", async ({ page }) => {
    await signIn(page, "&commentnotice=readonly");
    const notice = page.getByRole("dialog", { name: "Your account is read-only" });
    await expect(notice).toContainText("You can still read.");
    await expect(notice.getByText(/returns/)).toHaveCount(0);
    await expect(notice.getByRole("button", { name: "Ask to check again" })).toHaveCount(0);
    await page.keyboard.press("Escape");
    await expect(notice).toBeVisible();
    await notice.getByRole("button", { name: "I understand" }).click();
    await expect(notice).toBeHidden();
    expect(await calls(page)).toContainEqual({ kind: "acknowledgeCommentModerationNotice", noticeId: 72 });
});

test("a comment pause says when it ends and offers one review", async ({ page }) => {
    await signIn(page, "&commentnotice=pause");
    const notice = page.getByRole("dialog", { name: "Commenting paused" });
    await expect(notice.getByText(/^Commenting returns .+\.$/)).toBeVisible();
    await notice.getByRole("button", { name: "Ask to check again" }).click();
    await expect(notice.getByText("Thanks. If the pause was a mistake, it'll end early.")).toBeVisible();
    await expect(notice.getByRole("button", { name: "Ask to check again" })).toHaveCount(0);
    await notice.getByRole("button", { name: "I understand" }).click();
    await expect(notice).toBeHidden();
});

test("activity status a parent hid is off, can't change, and says who set it", async ({ page }) => {
    await signIn(page, "&parentlock=activity&presence=1");
    await page.getByRole("button", { name: "Profile", exact: true }).click();
    await page.locator("#privacyButton").click();
    const dialog = page.getByRole("dialog", { name: "Privacy", exact: true });
    const toggle = dialog.getByRole("switch", { name: /Show when I’m active/ });
    await expect(toggle).toHaveAttribute("aria-checked", "false");
    await expect(toggle).toBeDisabled();
    await expect(dialog.locator('[data-locked="activity"]')).toHaveText("Set by your parent.");
});

test("Ask Me's reply screen names a pause the way iOS does", async ({ page }) => {
    await signIn(page, "&askrestriction=timeout");
    await page.getByRole("button", { name: "Profile", exact: true }).click();
    await expect(page.locator("#askLinkCard")).toContainText("paused");
});
