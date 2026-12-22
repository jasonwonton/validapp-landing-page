import { test, expect } from "@playwright/test";

// Settings > Privacy, matched to iOS PrivacySettingsView: the "Who can…"
// card and its sheets, Appear in polls, Show when I'm active and Blocked,
// reading and writing the same server settings (demo API records each PUT).

async function openPrivacy(page, query = "") {
    await page.goto(`/app/?demo=1&signin=1&recap=off&tab=profile${query}`);
    await page.getByRole("button", { name: /^sign in$/i }).click();
    await page.locator("#privacyButton").click();
    const screen = page.getByRole("dialog", { name: "Privacy", exact: true });
    await expect(screen.getByRole("heading", { name: "Who can…" })).toBeVisible();
    return screen;
}

const calls = (page) => page.evaluate(() => window.__demoSafetyCalls || []);
const row = (screen, name) => screen.locator(`[data-who-can="${name}"]`);

test("Privacy lists iOS's rows in order with each current choice", async ({ page }) => {
    const screen = await openPrivacy(page);
    await expect(screen.locator("[data-who-can] strong")).toHaveText(["Add me", "Message me", "See my posts and stories", "Comment on my posts"]);
    await expect(row(screen, "add")).toContainText("Everyone");
    await expect(row(screen, "message")).toContainText("School & contacts");
    await expect(row(screen, "posts")).toContainText("School & contacts");
    await expect(row(screen, "comments")).toContainText("Everyone");
    await expect(screen.getByRole("switch", { name: /Appear in polls/ })).toHaveAttribute("aria-checked", "true");
    await expect(screen.getByRole("switch", { name: /Show when I’m active/ })).toBeVisible();
    await expect(screen.getByRole("button", { name: /^Blocked/ })).toContainText("See and unblock people");
    await expect(screen).toContainText("Your school always sees your name and photo, and can pick you in polls unless you turn them off. Adults you don’t know can only send a friend request. They can’t message you until you accept.");
});

test("each Who can sheet saves a pick and round-trips the server's setting", async ({ page }) => {
    const screen = await openPrivacy(page);
    await row(screen, "message").click();
    const sheet = page.getByRole("dialog", { name: "Who can message me" });
    await expect(sheet.getByRole("radio")).toHaveCount(3);
    await expect(sheet.getByRole("radio", { name: /Friends/ })).toContainText("Your 62 friends");
    await expect(sheet.getByRole("radio", { name: /School & contacts/ })).toContainText("Lincoln High School, your friends and your contacts · about 1,200 people");
    await sheet.getByRole("radio", { name: /Friends/ }).click();
    await expect(sheet.getByRole("radio", { name: /Friends/ })).toHaveAttribute("aria-checked", "true");
    await expect(sheet).toContainText("Anyone who isn’t your friend waits until you accept their friend request.");
    await sheet.getByRole("button", { name: "Done" }).click();
    await expect(row(screen, "message")).toContainText("Friends");

    await row(screen, "add").click();
    const add = page.getByRole("dialog", { name: "Who can add me" });
    await add.getByRole("radio", { name: /School & contacts/ }).click();
    await expect(add).toContainText("You can only add people at your school, in your contacts, or who have your number, too.");
    await add.getByRole("button", { name: "Done" }).click();

    await row(screen, "comments").click();
    const comments = page.getByRole("dialog", { name: "Who can comment on my posts" });
    await expect(comments.getByRole("radio", { name: /Everyone/ })).toContainText("Anyone who can see the post");
    await comments.getByRole("radio", { name: /School & contacts/ }).click();
    await comments.getByRole("button", { name: "Done" }).click();

    expect((await calls(page)).filter((call) => call.kind.startsWith("set"))).toEqual([
        { kind: "setMessageRequestAudience", audience: "friends", from_anyone: false },
        { kind: "setFriendReach", school_contacts_only: true },
        { kind: "setCommentAudience", audience: "school_contacts" },
    ]);
    // Reopened, the server's answer is what shows.
    await screen.getByRole("button", { name: "Back to profile" }).click();
    await page.locator("#privacyButton").click();
    await expect(row(page.getByRole("dialog", { name: "Privacy", exact: true }), "add")).toContainText("School & contacts");
});

test("posting to Everyone asks first", async ({ page }) => {
    const screen = await openPrivacy(page);
    await row(screen, "posts").click();
    const sheet = page.getByRole("dialog", { name: "Who can see my posts and stories" });
    await sheet.getByRole("radio", { name: /Everyone/ }).click();
    const confirm = page.getByRole("dialog", { name: "Post to Everyone?" });
    await expect(confirm).toContainText("Anyone on Valid can see your posts and stories, and anyone can follow you.");
    await confirm.getByRole("button", { name: "Cancel" }).click();
    await expect(sheet.getByRole("radio", { name: /School & contacts/ })).toHaveAttribute("aria-checked", "true");
    await sheet.getByRole("radio", { name: /Everyone/ }).click();
    await page.getByRole("dialog", { name: "Post to Everyone?" }).getByRole("button", { name: "Post to Everyone" }).click();
    await expect(sheet.getByRole("radio", { name: /Everyone/ })).toHaveAttribute("aria-checked", "true");
});

test("a parent's choice is shown, locked, and says who set it", async ({ page }) => {
    const screen = await openPrivacy(page, "&parentlock=message,polls");
    await expect(row(screen, "message")).toContainText("School & contacts · Set by your parent");
    await row(screen, "message").click();
    const sheet = page.getByRole("dialog", { name: "Who can message me" });
    await expect(sheet.getByText("Set by your parent.")).toBeVisible();
    for (const choice of await sheet.getByRole("radio").all()) await expect(choice).toBeDisabled();
    await sheet.getByRole("button", { name: "Done" }).click();
    await expect(screen.getByRole("switch", { name: /Appear in polls/ })).toBeDisabled();
    await expect(screen.locator('[data-locked="polls"]')).toHaveText("Set by your parent.");
});

test("under 13: Add me is required School & contacts and Message me isn't offered", async ({ page }) => {
    const screen = await openPrivacy(page, "&under13=1");
    await expect(row(screen, "add")).toContainText("School & contacts · Required under 13");
    await expect(row(screen, "message")).toHaveCount(0);
    await row(screen, "add").click();
    const sheet = page.getByRole("dialog", { name: "Who can add me" });
    await expect(sheet).toContainText("School & contacts is required under 13.");
    await expect(sheet.getByText("Set by your parent.")).toHaveCount(0);
    await sheet.getByRole("button", { name: "Done" }).click();
    await row(screen, "posts").click();
    const posts = page.getByRole("dialog", { name: "Who can see my posts and stories" });
    await expect(posts.getByRole("radio")).toHaveCount(2);
    await expect(posts).toContainText("Everyone isn’t available under 13.");
});

test("turning polls off asks first, saves, and Play shows Polls are off", async ({ page }) => {
    const screen = await openPrivacy(page);
    const polls = screen.getByRole("switch", { name: /Appear in polls/ });
    await polls.click();
    const confirm = page.getByRole("dialog", { name: "Turn polls off?" });
    await expect(confirm).toContainText("Votes you already got stay.");
    await confirm.getByRole("button", { name: "Turn off" }).click();
    await expect(polls).toHaveAttribute("aria-checked", "false");
    await expect(polls).toContainText("You’re not in polls, and you don’t answer them");
    await screen.getByRole("button", { name: "Back to profile" }).click();
    await page.getByRole("button", { name: "Play", exact: true }).click();
    await expect(page.getByRole("region", { name: "Polls are off" })).toBeVisible();
    expect((await calls(page)).filter((call) => call.kind === "setPollParticipation")).toEqual([{ kind: "setPollParticipation", in_polls: false }]);
});

test("a failed save says so under its row and keeps the server's value", async ({ page }) => {
    const screen = await openPrivacy(page);
    await page.evaluate(() => { window.__demoSafetyFailure = { setCommentAudience: { status: 500 } }; });
    await row(screen, "comments").click();
    const sheet = page.getByRole("dialog", { name: "Who can comment on my posts" });
    await sheet.getByRole("radio", { name: /Friends/ }).click();
    await expect(sheet.getByRole("alert")).toHaveText("Couldn’t save your change. Try again.");
    await expect(sheet.getByRole("radio", { name: /Everyone/ })).toHaveAttribute("aria-checked", "true");
    await sheet.getByRole("button", { name: "Done" }).click();
    await expect(screen.getByRole("alert")).toHaveText("Couldn’t save your change. Try again.");
});

test("Texts: both switches start off, each saves on its own, and the reminder terms show", async ({ page }) => {
    const screen = await openPrivacy(page);
    await expect(screen.getByRole("heading", { name: "Give Valid permission to…", exact: true })).toBeVisible();
    const picks = screen.getByRole("switch", { name: /Text people I pick/ });
    const reminders = screen.getByRole("switch", { name: /Text me about votes/ });
    await expect(picks).toHaveAttribute("aria-checked", "false");
    await expect(reminders).toHaveAttribute("aria-checked", "false");
    await expect(screen).toContainText("Message frequency varies. Msg & data rates may apply. Reply STOP to opt out.");
    await reminders.click();
    await expect(reminders).toHaveAttribute("aria-checked", "true");
    await expect(picks).toHaveAttribute("aria-checked", "false");
    expect((await calls(page)).filter((call) => call.kind === "setTextSettings")).toEqual([{ kind: "setTextSettings", texts_to_me: true }]);
});
