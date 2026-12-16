import { expect, test } from "@playwright/test";

// Ask Me Received / Sent (Feed > Inbox > Ask Me) and Settings > Blocked's
// Hidden askers, against the demo fixtures in app/asks/demo.js.

async function signIn(page, extra = "") {
    await page.goto(`/app/?demo=1&signin=1&recap=off${extra}`);
    await page.getByRole("button", { name: /^sign in$/i }).click();
}

async function openAskMe(page, extra = "&asks=mixed") {
    await signIn(page, extra);
    await page.locator('[data-inbox-filter="ask_me"]').click();
    const control = page.getByRole("group", { name: "Ask Me messages" });
    await expect(control).toBeVisible();
    return control;
}

const requests = (page) => page.evaluate(() => [...(window.__asksDemoRequests || [])]);

test("Received is the default and Sent is a client-side filter of one loaded inbox", async ({ page }) => {
    const control = await openAskMe(page);
    await expect(control.getByRole("button", { name: "Received" })).toHaveAttribute("aria-pressed", "true");
    await expect(page.locator("#feedList [data-anonymous-question]")).toHaveCount(2);
    await expect(page.locator("#feedList [data-ask-sent-row]")).toHaveCount(0);
    const before = await requests(page);
    expect(before.filter((line) => line.includes("/anonymous-inbox?")).length).toBe(1);
    expect(before[0]).toMatch(/\/anonymous-inbox\?limit=50&offset=0&include_sent=true$/);

    await control.getByRole("button", { name: "Sent" }).click();
    await expect(control.getByRole("button", { name: "Sent" })).toHaveAttribute("aria-pressed", "true");
    await expect(page.locator("#feedList [data-anonymous-question]")).toHaveCount(0);
    // Maya's reply came after the newer ask to Noah, so it sorts first; Eli's comes from answers only.
    await expect(page.locator("#feedList [data-ask-sent-row] .ask-sent-title")).toHaveText([
        "Maya replied to you", "You asked Noah", "Account unavailable", "You asked Ava", "Eli replied to you",
    ]);
    const maya = page.locator('[data-ask-sent-row="ask-sent-maya"]');
    await expect(maya).toContainText("Your impressions of our history teacher");
    await expect(maya).toContainText("Your message: What always makes you laugh in class?");
    await expect(maya.locator(".inbox-content-badge")).toHaveText("ASK ME");
    await expect(page.locator('[data-ask-sent-row="ask-sent-noah"]')).toContainText("Sent anonymously");
    await expect(page.locator("#feedList")).not.toContainText(/delivered|seen|read/i);

    await control.getByRole("button", { name: "Received" }).click();
    await expect(page.locator("#feedList [data-anonymous-question]")).toHaveCount(2);
    expect(await requests(page)).toEqual(before);
});

test("All mixes received questions with sent asks and replies", async ({ page }) => {
    await signIn(page, "&asks=mixed");
    await expect(page.locator("#feedList [data-anonymous-question]")).toHaveCount(2);
    await expect(page.locator("#feedList [data-ask-sent-row]")).toHaveCount(5);
    await expect(page.getByRole("group", { name: "Ask Me messages" })).toBeHidden();
});

test("the reply detail and the You asked detail open full screen with no request", async ({ page }) => {
    const control = await openAskMe(page);
    await control.getByRole("button", { name: "Sent" }).click();
    const before = await requests(page);

    await page.locator('[data-ask-sent-row="ask-sent-maya"] .ask-sent-open').click();
    const reply = page.getByRole("dialog", { name: "Reply", exact: true });
    await expect(reply).toBeVisible();
    await expect(reply.locator(".detail-screen-header strong")).toHaveText("Reply");
    await expect(reply.getByText("Maya replied to you")).toBeVisible();
    await expect(reply.getByText("@maya_c")).toBeVisible();
    await expect(reply.locator(".anonymous-response-card small")).toHaveText(["Your message", "Their reply"]);
    await expect(reply.locator(".anonymous-response-card p")).toHaveText(["What always makes you laugh in class?", "Your impressions of our history teacher 😂"]);
    await page.goBack();
    await expect(reply).toBeHidden();

    await page.locator('[data-ask-sent-row="ask-sent-noah"] [aria-label="Open message"]').click();
    const asked = page.getByRole("dialog", { name: "You asked Noah", exact: true });
    await expect(asked).toBeVisible();
    await expect(asked.locator(".ask-sent-asked-question")).toHaveText("What song do you have on repeat right now?");
    await expect(asked.getByText("Sent anonymously. Your name stays private.")).toBeVisible();
    await asked.getByRole("button", { name: "Done" }).click();
    await expect(asked).toBeHidden();
    expect(await requests(page)).toEqual(before);
});

test("photo and title open the profile only for an available recipient", async ({ page }) => {
    const control = await openAskMe(page);
    await control.getByRole("button", { name: "Sent" }).click();
    const gone = page.locator('[data-ask-sent-row="ask-sent-gone"]');
    await expect(gone.locator("[data-ask-sent-profile]")).toHaveCount(0);
    await gone.locator(".ask-sent-open").click();
    const detail = page.getByRole("dialog", { name: "Account unavailable", exact: true });
    await expect(detail.locator("[data-ask-sent-profile]")).toHaveCount(0);
    await detail.getByRole("button", { name: "Done" }).click();

    await page.getByRole("button", { name: "Open Noah’s profile" }).click();
    const profile = page.locator("#classmateProfileDialog");
    await expect(profile).toBeVisible();
    await expect(profile).toContainText("Noah");
});

test("each segment has its own empty state under the control", async ({ page }) => {
    const control = await openAskMe(page, "&asks=empty-received");
    await expect(page.locator(".feed-empty-state strong")).toHaveText("No Ask Me yet");
    await expect(page.locator(".feed-empty-state p")).toHaveText("Share your Ask Me link, and anonymous questions show up here.");
    await control.getByRole("button", { name: "Sent" }).click();
    await expect(page.locator("#feedList [data-ask-sent-row]")).toHaveCount(5);

    await page.goto("/app/?demo=1&signin=1&recap=off&asks=empty-sent");
    await page.getByRole("button", { name: /^sign in$/i }).click();
    await page.locator('[data-inbox-filter="ask_me"]').click();
    await page.getByRole("group", { name: "Ask Me messages" }).getByRole("button", { name: "Sent" }).click();
    await expect(page.locator(".feed-empty-state strong")).toHaveText("No Ask Me yet");
    await expect(page.locator(".feed-empty-state p")).toHaveText("Questions you ask classmates show up here, with their replies.");
    await expect(page.getByRole("group", { name: "Ask Me messages" })).toBeVisible();
});

test("Sent pages on with the sent cursor and no duplicates", async ({ page }) => {
    const control = await openAskMe(page, "&asks=paged");
    await control.getByRole("button", { name: "Sent" }).click();
    await page.locator('[data-ask-sent-row="ask-sent-page-50"]').scrollIntoViewIfNeeded();
    await expect(page.locator("#feedList [data-ask-sent-row]")).toHaveCount(57);
    const calls = (await requests(page)).filter((line) => line.includes("/anonymous-inbox?"));
    expect(calls).toHaveLength(2);
    expect(calls[1]).toContain("offset=50");
    expect(calls[1]).toContain("sent_before_id=ask-sent-page-50");
    expect(calls[1]).toMatch(/sent_before_created_at=\d{4}-\d\d-\d\dT/);
    await expect(page.locator("[data-ask-load-more]")).toBeHidden();
});

test("a reply push opens Sent and that reply, fetching it when the page lacks it", async ({ page }) => {
    await signIn(page, "&asks=mixed&notification=inbox&anonymous_question_id=ask-sent-late&anonymous_answer_id=ask-sent-late");
    const reply = page.getByRole("dialog", { name: "Reply", exact: true });
    await expect(reply.getByText("Ava replied to you")).toBeVisible();
    await expect(reply.getByText("Finally finishing my art project!")).toBeVisible();
    expect(await requests(page)).toContain("GET /users/demo-user/anonymous-question-answers/ask-sent-late");
    await reply.getByRole("button", { name: "Done" }).click();
    await expect(page.getByRole("group", { name: "Ask Me messages" }).getByRole("button", { name: "Sent" })).toHaveAttribute("aria-pressed", "true");
});

async function openBlocked(page, extra) {
    await page.goto(`/app/?demo=1&signin=1&recap=off&tab=profile${extra}`);
    await page.getByRole("button", { name: /^sign in$/i }).click();
    await page.locator("#privacyButton").click();
    await page.getByRole("dialog", { name: "Privacy", exact: true }).getByRole("button", { name: /^Blocked/ }).click();
    return page.getByRole("dialog", { name: "Blocked", exact: true });
}

test("Hidden askers list, unblock with confirmation, and the report-made row", async ({ page }) => {
    const dialog = await openBlocked(page, "&askers=1");
    const section = dialog.locator("[data-hidden-askers]");
    await expect(section.getByRole("heading", { name: "Hidden askers" })).toBeVisible();
    await expect(dialog.getByText("No one blocked")).toBeHidden();
    const rows = section.locator("[data-hidden-asker]");
    await expect(rows).toHaveCount(3);
    await expect(rows.nth(0).locator(".hidden-asker-title")).toHaveText("why do you always act like you're better than everyone");
    await expect(rows.nth(0)).toContainText(/Blocked Dec \d, 2026/);
    await expect(rows.nth(0).locator("[data-ui-icon='eye-slash']")).toHaveCount(1);
    await expect(rows.nth(1).locator(".hidden-asker-title")).toHaveText("Anonymous message");
    await expect(rows.nth(1)).toContainText("Blocked after a report");
    await expect(rows.nth(1).getByRole("button", { name: "Unblock" })).toHaveCount(0);
    await expect(rows.nth(2).locator(".hidden-asker-title")).toHaveText("Anonymous message");

    await rows.nth(0).getByRole("button", { name: "Unblock" }).click();
    const sheet = page.getByRole("dialog", { name: "Unblock this asker?" });
    await expect(sheet).toContainText("They'll be able to send you anonymous messages again. You still won't see who they are, and anything they sent while blocked stays hidden.");
    await sheet.getByRole("button", { name: "Cancel" }).click();
    await expect(rows).toHaveCount(3);
    await rows.nth(0).getByRole("button", { name: "Unblock" }).click();
    await page.getByRole("dialog", { name: "Unblock this asker?" }).getByRole("button", { name: "Unblock", exact: true }).click();
    await expect(rows).toHaveCount(2);
    expect(await requests(page)).toContain("DELETE /users/demo-user/anonymous-asks/blocked-senders/5b0c1e9a-2f1d-4e7a-9c33-0d1f2a3b4c5d");
});

async function confirmFirstUnblock(page, dialog) {
    await dialog.locator("[data-hidden-asker]").first().getByRole("button", { name: "Unblock" }).click();
    await page.getByRole("dialog", { name: "Unblock this asker?" }).getByRole("button", { name: "Unblock", exact: true }).click();
    return page.getByRole("dialog", { name: "Couldn’t update blocked people" });
}

test("an unblock 404 re-fetches the list and shows the row as it is now", async ({ page }) => {
    const dialog = await openBlocked(page, "&askers=1&unblock=404");
    const alert = await confirmFirstUnblock(page, dialog);
    await expect(alert).toContainText("Please try again.");
    await alert.getByRole("button", { name: "OK" }).click();
    const first = dialog.locator("[data-hidden-asker]").first();
    await expect(first).toContainText("Blocked after a report");
    await expect(first.getByRole("button", { name: "Unblock" })).toHaveCount(0);
    expect((await requests(page)).filter((line) => line === "GET /users/demo-user/anonymous-asks/blocked-senders")).toHaveLength(2);
});

test("an unblock 429 says to wait and keeps the row", async ({ page }) => {
    const dialog = await openBlocked(page, "&askers=1&unblock=429");
    const alert = await confirmFirstUnblock(page, dialog);
    await expect(alert).toContainText("Too many tries. Wait a moment and try again.");
    await alert.getByRole("button", { name: "OK" }).click();
    await expect(dialog.locator("[data-hidden-asker]")).toHaveCount(3);
});

test("a read-only account's unblock shows the server's line", async ({ page }) => {
    const dialog = await openBlocked(page, "&askers=1&unblock=403");
    await expect(await confirmFirstUnblock(page, dialog)).toContainText("Your Valid account is read-only until");
});

test("no section when the list is empty or switched off", async ({ page }) => {
    let dialog = await openBlocked(page, "&askers=off");
    await expect(dialog.getByText("No one blocked")).toBeVisible();
    await expect(dialog.getByRole("heading", { name: "Hidden askers" })).toHaveCount(0);
    expect(await requests(page)).toContain("GET /users/demo-user/anonymous-asks/blocked-senders");
    dialog = await openBlocked(page, "");
    await expect(dialog.getByText("No one blocked")).toBeVisible();
    await expect(dialog.locator("[data-hidden-askers]")).toBeHidden();
});
