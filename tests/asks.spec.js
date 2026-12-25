import { expect, test } from "@playwright/test";
import { modulePath, moduleRoute } from "./fixtures/app-modules.js";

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

async function openBlocked(page, extra, prepare) {
    await page.goto(`/app/?demo=1&signin=1&recap=off&tab=profile${extra}`);
    await page.getByRole("button", { name: /^sign in$/i }).click();
    await prepare?.();
    await page.locator("#privacyButton").click();
    await page.getByRole("dialog", { name: "Privacy", exact: true }).getByRole("button", { name: /^Blocked/ }).click();
    return page.getByRole("dialog", { name: "Blocked", exact: true });
}

test("Hidden askers list, unblock with confirmation, and the report-made row", async ({ page }) => {
    const dialog = await openBlocked(page, "&askers=1");
    const section = dialog.locator("[data-hidden-askers]");
    await expect(section.getByRole("heading", { name: "Hidden askers" })).toBeVisible();
    // The title is centred, as on every Settings screen.
    const middle = (box) => box.x + box.width / 2;
    expect(Math.abs(middle(await dialog.getByRole("heading", { name: "Blocked", exact: true }).boundingBox()) - middle(await dialog.boundingBox()))).toBeLessThan(1);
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

// Review of PR #64, finding 3: an in-place sign-out must not leave the last
// account's Ask Me inbox for the next account to see while its own loads.
const FIRST_ACCOUNT_WORDS = [
    "What is something you are genuinely proud", "Who has been making school better lately",
    "Maya replied to you", "Your impressions of our history teacher", "You asked Noah",
    "What song do you have on repeat", "Eli replied to you", "Ava",
];

async function expectNoFirstAccountAsks(page) {
    await expect(page.locator("[data-anonymous-question], [data-ask-sent-row]")).toHaveCount(0);
    await expect(page.locator("#askSentDetailScreen")).toBeHidden();
    const feed = page.locator("#feedPanel");
    for (const words of FIRST_ACCOUNT_WORDS) await expect(feed).not.toContainText(words);
}

async function signOutThenHoldNextInbox(page, signOut) {
    const control = await openAskMe(page);
    await control.getByRole("button", { name: "Sent" }).click();
    await page.locator('[data-ask-sent-row="ask-sent-maya"] .ask-sent-open').click();
    await expect(page.getByRole("dialog", { name: "Reply", exact: true })).toBeVisible();
    await page.evaluate(() => { window.__asksDemoNextAccount = { hold: new Promise((resolve) => { window.__asksDemoRelease = resolve; }) }; });
    await signOut();
    await page.getByRole("button", { name: /^sign in$/i }).click();
    await expect(page.locator("#feedPanel")).toBeVisible();
    await expect.poll(() => page.evaluate(() => (window.__asksDemoRequests || []).filter((line) => line.includes("/anonymous-inbox?")).length)).toBe(2);
    await expectNoFirstAccountAsks(page);
    await page.evaluate(() => window.__asksDemoRelease());
    await expectNoFirstAccountAsks(page);
}

test("after a session expires in place, the next account never sees the last one's Ask Me", async ({ page }) => {
    await signOutThenHoldNextInbox(page, () => page.evaluate(() => window.dispatchEvent(new Event("valid:session-expired"))));
});

test("after Sign out, the next account never sees the last one's Ask Me", async ({ page }) => {
    const control = await openAskMe(page);
    await control.getByRole("button", { name: "Sent" }).click();
    await expect(page.locator("[data-ask-sent-row]").first()).toBeVisible();
    // The next document's inbox answers as another account, slowly.
    await page.addInitScript(() => { window.__asksDemoNextAccount = { hold: new Promise((resolve) => { window.__asksDemoRelease = resolve; }) }; });
    await page.getByRole("button", { name: "Profile", exact: true }).click();
    await page.locator("#profileSignOutButton").click();
    // Sign out leaves for a fresh document (?signin=1, outside the demo), so nothing
    // in memory survives; the next account signs in on the demo again.
    await page.waitForURL(/signin=1/);
    await signIn(page, "&asks=mixed");
    await expect(page.locator("#feedPanel")).toBeVisible();
    await expect.poll(() => page.evaluate(() => (window.__asksDemoRequests || []).filter((line) => line.includes("/anonymous-inbox?")).length)).toBe(1);
    await expectNoFirstAccountAsks(page);
    await page.evaluate(() => window.__asksDemoRelease());
    await expectNoFirstAccountAsks(page);
});

// Finding 2: a reply push for an ask the loaded page still shows unanswered.
test("a reply push for a stale unanswered row fetches and opens the reply, and the row then agrees", async ({ page }) => {
    const control = await openAskMe(page, "&asks=stale");
    await control.getByRole("button", { name: "Sent" }).click();
    const row = page.locator('[data-ask-sent-row="ask-sent-late"]');
    await expect(row.locator(".ask-sent-title")).toHaveText("You asked Ava");
    await page.evaluate(() => navigator.serviceWorker.dispatchEvent(new MessageEvent("message", {
        data: { type: "VALID_NOTIFICATION_CLICK", url: "/app/?notification=inbox&anonymous_question_id=ask-sent-late&anonymous_answer_id=ask-sent-late" },
    })));
    const reply = page.getByRole("dialog", { name: "Reply", exact: true });
    await expect(reply.locator(".anonymous-response-card small")).toHaveText(["Your message", "Their reply"]);
    await expect(reply.locator(".anonymous-response-card.reply p")).toHaveText("Finally finishing my art project!");
    expect(await requests(page)).toContain("GET /users/demo-user/anonymous-question-answers/ask-sent-late");
    await reply.getByRole("button", { name: "Done" }).click();
    await expect(row.locator(".ask-sent-title")).toHaveText("Ava replied to you");
    await expect(row).toContainText("Finally finishing my art project!");
});

test("names, questions and replies made of markup render as text in rows and both details", async ({ page }) => {
    const control = await openAskMe(page, "&asks=markup");
    await control.getByRole("button", { name: "Sent" }).click();
    const img = '<img src="x" onerror="window.__asksMarkupRan = true">';
    const replied = page.locator('[data-ask-sent-row="ask-sent-markup-reply"]');
    await expect(replied.locator(".ask-sent-title")).toHaveText(`${img}<b>Maya</b> replied to you`);
    await expect(replied.locator(".anonymous-row-message")).toHaveText(`${img}<b>reply</b>`);
    await expect(page.locator('[data-ask-sent-row="ask-sent-markup-asked"] .ask-sent-title')).toHaveText(`You asked <b>Noah</b>${img}`);
    await replied.locator(".ask-sent-open").click();
    const reply = page.getByRole("dialog", { name: "Reply", exact: true });
    await expect(reply.getByText("@<b>maya_c</b>")).toBeVisible();
    await expect(reply.locator(".anonymous-response-card p")).toHaveText([`<b>bold?</b>${img}`, `${img}<b>reply</b>`]);
    await reply.getByRole("button", { name: "Done" }).click();
    await page.locator('[data-ask-sent-row="ask-sent-markup-asked"] .ask-sent-open').click();
    const asked = page.locator("#askSentDetailScreen");
    await expect(asked.locator(".ask-sent-asked-title")).toHaveText(`You asked <b>Noah</b>${img}`);
    await expect(asked.locator(".ask-sent-asked-question")).toHaveText(`<i>question</i>${img}`);
    await expect(page.locator('#feedList img[src="x"], #askSentDetailScreen img[src="x"], #feedList b, #askSentDetailScreen b, #askSentDetailScreen i')).toHaveCount(0);
    expect(await page.evaluate(() => window.__asksMarkupRan === true)).toBe(false);
});

test("on a narrow phone the selected Ask Me chip scrolls fully into view", async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 740 });
    await openAskMe(page);
    const inside = () => page.evaluate(() => {
        const rail = document.querySelector(".personal-inbox-filter-rail").getBoundingClientRect();
        const chip = document.querySelector('[data-inbox-filter="ask_me"]').getBoundingClientRect();
        return chip.left >= rail.left - 1 && chip.right <= rail.right + 1;
    });
    await expect.poll(inside).toBe(true);
});

// The screen's own reads. The Feed reads the named list once for itself too, whenever it gets to it.
async function expectReads(page, named, hidden) {
    const [namedReads, hiddenReads] = await page.evaluate(() => [window.namedReads, window.hiddenReads]);
    expect(hiddenReads).toBe(hidden);
    expect([named, named + 1]).toContain(namedReads);
}

// Intercept only the anonymous list. Keep the actual demo routes and record
// the two independent reads so Retry can never silently resend an unblock.
async function interruptedAskers(page, mode, named = false) {
    const demo = modulePath("asks/demo.js");
    await page.route(moduleRoute("asks/demo.js"), route => {
        if (route.request().url().endsWith("?original")) return route.continue();
        return route.fulfill({ contentType: "text/javascript", body: `
            import { createDemo as original } from "${demo}?original";
            export function createDemo(api) {
                const demo = original(api);
                return { async request(path, options) {
                    if (path.endsWith("/anonymous-asks/blocked-senders") && ++window.hiddenReads === (window.askerMode === "refresh" ? 2 : 1)) {
                        if (window.askerMode === "slow") await new Promise(resolve => { window.finishAskers = resolve; });
                        else if (window.askerMode === "invalid") return {};
                        else throw { status: 503 };
                    }
                    return demo.request(path, options);
                }};
            }` });
    });
    return openBlocked(page, mode === "refresh" ? "&askers=1&unblock=404" : "&askers=1", () => page.evaluate(async ({ path, mode, named }) => {
        const { DemoAPI } = await import(path);
        window.hiddenReads = window.namedReads = 0;
        window.askerMode = mode;
        DemoAPI.prototype.getBlockedUsers = async () => {
            ++window.namedReads;
            if (mode === "both" && window.namedReads === 1) throw Error("offline");
            return named ? [{ user_id: "demo-1", first_name: "Maya", last_name: "Chen" }] : [];
        };
    }, { path: modulePath("demo-api.js"), mode, named }));
}

test("Hidden askers waits for the anonymous list before showing an empty state", async ({ page }) => {
    const dialog = await interruptedAskers(page, "slow");
    await page.waitForFunction(() => window.finishAskers && window.namedReads >= 1);
    await expect(dialog.getByText("Loading blocked users…")).toBeVisible({ timeout: 1500 });
    await expect(dialog.getByText("No one blocked")).toBeHidden();
    await page.evaluate(() => window.finishAskers());
    await expect(dialog.locator("[data-hidden-asker]")).toHaveCount(3);
    await expect(dialog.getByText("Loading blocked users…")).toBeHidden();
});

for (const colorScheme of ["light", "dark"]) {
    test("Hidden askers recovers with one read and preserves the named list in " + colorScheme, async ({ page }, info) => {
        await page.setViewportSize({ width: 393, height: 852 });
        await page.emulateMedia({ colorScheme });
        const dialog = await interruptedAskers(page, "offline", true);
        const named = dialog.getByRole("button", { name: "Unblock Maya Chen" });
        await expect(named).toBeEnabled();
        const retry = dialog.getByRole("button", { name: "Try again" });
        await expect(retry).toBeVisible({ timeout: 1500 });
        await expect(dialog.getByText("No one blocked")).toBeHidden();
        await page.screenshot({ path: info.outputPath("askers-retry-" + colorScheme + ".png"), scale: "css" });
        const named0 = await page.evaluate(() => window.namedReads);
        await retry.evaluate(button => { button.click(); button.click(); });
        const section = dialog.locator("[data-hidden-askers]");
        await expect(section.locator("[data-hidden-asker]")).toHaveCount(3);
        await expect(retry).toBeHidden();
        await expect(named).toBeEnabled();
        await expectReads(page, named0, 2);
        await section.screenshot({ path: info.outputPath("askers-list-" + colorScheme + ".png"), scale: "css" });
        await section.getByRole("button", { name: "Unblock" }).first().click();
        const confirm = page.getByRole("dialog", { name: "Unblock this asker?" });
        await confirm.screenshot({ path: info.outputPath("askers-confirm-" + colorScheme + ".png"), scale: "css", animations: "disabled" });
        await confirm.getByRole("button", { name: "Cancel" }).click();
        expect((await requests(page)).some(line => line.startsWith("DELETE"))).toBe(false);
    });
}

for (const mode of ["both", "invalid"]) {
    test("Hidden askers retries failed lists without reporting a false empty state for " + mode, async ({ page }) => {
        const dialog = await interruptedAskers(page, mode);
        await page.waitForFunction(() => window.hiddenReads === 1);
        const retry = dialog.getByRole("button", { name: "Try again" });
        await expect(retry).toBeVisible({ timeout: 1500 });
        await expect(dialog.getByText("No one blocked")).toBeHidden();
        const named0 = await page.evaluate(() => window.namedReads);
        await retry.click();
        await expect(dialog.locator("[data-hidden-asker]")).toHaveCount(3, { timeout: 1500 });
        await expectReads(page, named0 + (mode === "both" ? 1 : 0), 2);
    });
}

test("Hidden askers offers retry when its screen module fails to load", async ({ page }) => {
    await page.route(moduleRoute("asks/index.js"), route => route.abort());
    const dialog = await openBlocked(page, "&askers=1");
    await expect(dialog.getByRole("button", { name: "Try again" })).toBeVisible();
    await expect(dialog.getByText("No one blocked")).toBeHidden();
});

test("Hidden askers retries a failed safety refresh without replaying the unblock", async ({ page }) => {
    const dialog = await interruptedAskers(page, "refresh");
    const alert = await confirmFirstUnblock(page, dialog);
    await alert.getByRole("button", { name: "OK" }).click();
    const retry = dialog.getByRole("button", { name: "Try again" });
    await expect(retry).toBeVisible({ timeout: 1500 });
    const named0 = await page.evaluate(() => window.namedReads);
    await retry.click();
    const first = dialog.locator("[data-hidden-asker]").first();
    await expect(first).toContainText("Blocked after a report");
    await expect(first.getByRole("button")).toHaveCount(0);
    expect((await requests(page)).filter(line => line.startsWith("DELETE"))).toHaveLength(1);
    await expectReads(page, named0, 3);
});
