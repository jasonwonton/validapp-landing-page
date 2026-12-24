import { test, expect } from "@playwright/test";

// Block, Unblock and hide, with iOS's rows and words everywhere the web
// shows a person (PersonSafetyActions / PersonSafetyCopy, BlockedUsersView,
// CommentActionSheets, AnonymousQuestionDetailView, StoryViewerView).

const BLOCK_MESSAGE = "They won't be able to message you or see your Story. They won't be told. You both stay in any groups you share.";

async function signIn(page, query = "") {
    await page.goto(`/app/?demo=1&signin=1&recap=off${query}`);
    await page.getByRole("button", { name: /^sign in$/i }).click();
    await expect(page.getByRole("button", { name: "Feed", exact: true })).toBeVisible();
}

const calls = (page) => page.evaluate(() => window.__demoSafetyCalls || []);

test("blocking from a profile says what it does, as iOS", async ({ page }) => {
    await signIn(page, "&nominations=1");
    await page.getByRole("button", { name: "School", exact: true }).click();
    await page.getByRole("button", { name: "Open Maya Chen’s profile." }).click();
    const profile = page.locator("#classmateProfileDialog");
    await profile.getByRole("button", { name: "More profile actions" }).click();
    await page.locator("dialog.safety-action-sheet[open]").getByRole("button", { name: "Block", exact: true }).click();
    const confirm = page.getByRole("dialog", { name: "Block Maya?" });
    await expect(confirm).toContainText(BLOCK_MESSAGE);
    await confirm.getByRole("button", { name: "Block" }).click();
    await expect(profile).toBeHidden();
    expect(await calls(page)).toContainEqual({ kind: "blockUser", blockedUserId: expect.any(String) });
});

test("Blocked lists each person with their @username or poll, and unblocks with iOS's words", async ({ page }) => {
    await signIn(page, "&tab=profile");
    await page.evaluate(async () => {
        const { DemoAPI } = await import("/app/demo-api.js");
        DemoAPI.prototype.getBlockedUsers = async function () {
            return this.__blocked ??= [
                { user_id: "b1", first_name: "Maya", last_name: "Chen", username: "maya.chen" },
                { user_id: "b2", first_name: "Anonymous", last_name: "sender", anonymous_sender: true },
            ];
        };
        DemoAPI.prototype.unblockUser = async function (_u, id) { this.__blocked = this.__blocked.filter((p) => p.user_id !== id); };
    });
    await page.locator("#privacyButton").click();
    await page.getByRole("dialog", { name: "Privacy", exact: true }).getByRole("button", { name: /^Blocked/ }).click();
    const blocked = page.getByRole("dialog", { name: "Blocked", exact: true });
    await expect(blocked.getByText("@maya.chen")).toBeVisible();
    await expect(blocked.getByText("From an anonymous poll")).toBeVisible();
    await blocked.getByRole("button", { name: "Unblock Anonymous sender" }).click();
    const sender = page.getByRole("dialog", { name: "Unblock this sender?" });
    await expect(sender).toContainText("Their polls can show up for you again.");
    await sender.getByRole("button", { name: "Unblock" }).click();
    await blocked.getByRole("button", { name: "Unblock Maya Chen" }).click();
    const person = page.getByRole("dialog", { name: "Unblock Maya?" });
    await expect(person).toContainText("They can find and message you again, based on your privacy settings. They won’t be told.");
    await person.getByRole("button", { name: "Unblock" }).click();
    await expect(blocked.getByText("No one blocked")).toBeVisible();
    await expect(blocked.getByText("People you block show up here.")).toBeVisible();
});

test("someone else's comment offers Report…, and Block {first} takes their comments away", async ({ page }) => {
    await signIn(page);
    await page.getByRole("button", { name: "School", exact: true }).click();
    await page.locator("[data-feed-detail='9003']").click();
    await page.locator("#feedDetailDialog").getByRole("button", { name: "Open 4 comments" }).click();
    const comments = page.getByRole("dialog", { name: "Comments" });
    const row = comments.locator("[data-comment-id='11111111-1111-4111-8111-111111111111']");
    await row.getByRole("button", { name: /More actions for .+’s comment/ }).click();
    const menu = page.getByRole("dialog", { name: "Maya Chen" });
    await expect(menu.getByRole("button", { name: "Report…" })).toBeVisible();
    await expect(menu.getByRole("button", { name: "Delete comment" })).toHaveCount(0);
    await menu.getByRole("button", { name: "Block Maya" }).click();
    const confirm = page.locator("dialog.ui-sheet", { hasText: BLOCK_MESSAGE });
    await confirm.getByRole("button", { name: "Block" }).click();
    await expect(row).toHaveCount(0);
    expect(await calls(page)).toContainEqual({ kind: "blockUser", blockedUserId: expect.any(String) });
});

test("Ask Me: Remove from inbox, Stop questions from this asker, Report a safety issue", async ({ page }) => {
    await signIn(page);
    await page.locator("[data-anonymous-question='ask-demo-2']").click();
    const question = page.locator("#anonymousQuestionDialog");
    await question.getByRole("button", { name: "More message actions" }).click();
    await expect(question.getByRole("menuitem")).toHaveText(["Remove from inbox", "Stop questions from this asker", "Report a safety issue"]);
    await question.getByRole("menuitem", { name: "Stop questions from this asker" }).click();
    const confirm = page.getByRole("dialog", { name: "Stop questions from this asker?" });
    await expect(confirm).toContainText("This hidden Valid member won't be able to send you more Ask Me questions. This does not report them.");
    await confirm.getByRole("button", { name: "Block hidden asker" }).click();
    await expect(question).toBeHidden();
    expect(await calls(page)).toContainEqual({ kind: "blockAnonymousQuestion", questionId: expect.anything() });
    // A guest's question has no account to block.
    await page.getByRole("button", { name: /What is something you are genuinely proud/ }).click();
    await question.getByRole("button", { name: "More message actions" }).click();
    await expect(question.getByRole("menuitem", { name: "Stop questions from this asker" })).toBeHidden();
    await question.getByRole("menuitem", { name: "Remove from inbox" }).click();
    await expect(question).toBeHidden();
});

test("a Story's author can be blocked from its menu, which closes the viewer", async ({ page }) => {
    await signIn(page, "&stories=1");
    await page.getByRole("button", { name: "Noah Williams's Story, new" }).click();
    const viewer = page.getByRole("dialog", { name: "Story viewer" });
    await viewer.getByRole("button", { name: "Story options" }).click();
    await expect(page.locator("dialog.story-options-sheet").getByRole("button")).toHaveText(["Send Story", "Report this Story", "Report", "Block", "Cancel"]);
    await page.locator("dialog.story-options-sheet").getByRole("button", { name: "Block" }).click();
    await page.getByRole("dialog", { name: "Block Noah?" }).getByRole("button", { name: "Block" }).click();
    await expect(viewer).toBeHidden();
    expect(await calls(page)).toContainEqual({ kind: "blockUser", blockedUserId: expect.any(String) });
});

test("a chat member can be reported or blocked, and a group says what leaving does", async ({ page }) => {
    await signIn(page);
    await page.getByRole("button", { name: "Chats", exact: true }).click();
    await page.getByRole("button", { name: /Noah Williams/ }).first().click();
    await page.getByRole("button", { name: "Chat details" }).click();
    const settings = page.getByRole("dialog", { name: "Chat settings" });
    await expect(settings).toContainText("This setting applies to your account, not the other people in this chat.");
    // The person's own sheet holds Report and Block (PersonActionsSheet).
    await settings.getByRole("button", { name: "Actions for Noah Williams" }).click();
    const person = page.getByRole("dialog", { name: "Noah Williams", exact: true });
    await expect(person.getByRole("button", { name: "Report", exact: true })).toBeVisible();
    await person.getByRole("button", { name: "Block", exact: true }).click();
    await expect(page.getByRole("dialog", { name: "Block Noah?" })).toContainText(BLOCK_MESSAGE);
    await page.getByRole("dialog", { name: "Block Noah?" }).getByRole("button", { name: "Cancel" }).click();
    await expect(settings.getByRole("button", { name: "Leave and delete chat" })).toBeVisible();
});

test("a poll whose anonymous sender you revealed can block them as 'this person'", async ({ page }) => {
    await signIn(page);
    await page.locator("[data-feed-detail='9002']").locator(".feed-question").click();
    const detail = page.getByRole("dialog", { name: "Poll details" });
    await detail.getByRole("button", { name: "More poll actions" }).click();
    await detail.getByRole("menuitem", { name: "Block the sender" }).click();
    const confirm = page.getByRole("dialog", { name: "Block this person?" });
    await expect(confirm).toContainText("You won't see their questions anymore. They won't be told.");
    await confirm.getByRole("button", { name: "Block" }).click();
    await expect(detail).toBeHidden();
    await expect(page.locator("[data-feed-detail='9002']")).toHaveCount(0);
});

test("an anonymous poll you haven't revealed has no sender id and offers no block", async ({ page }) => {
    await signIn(page);
    await page.locator("[data-feed-detail='9001']").locator(".feed-question").click();
    const detail = page.getByRole("dialog", { name: "Poll details" });
    await detail.getByRole("button", { name: "More poll actions" }).click();
    await expect(detail.getByRole("menuitem", { name: "Report a Safety Issue" })).toBeVisible();
    await expect(detail.getByRole("menuitem", { name: "Block the sender" })).toBeHidden();
});
