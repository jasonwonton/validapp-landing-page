import { expect, test } from "@playwright/test";

// Contacts: two or more people picked, and Valid texts them itself
// (app/contacts/valid-texts.js). ?contactinvites= is a server that can, and
// window.__demoContactInvites(step, body, answer) changes what it says.
// Only window hooks here, so the finished build is tested the same way.

const ANDROID = "Mozilla/5.0 (Linux; Android 14; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36";
const TEXT = (votes = "") => `Jules at Westview High School invited you to Valid!${votes && ` You have ${votes}.`} validapp.lol/… Reply STOP to opt out`;
const forty = Array.from({ length: 40 }, (_, index) => ({ name: [`Friend ${String.fromCharCode(65 + index % 26)}${String.fromCharCode(97 + Math.floor(index / 26))}`], tel: [`555555${String(110 + index).padStart(4, "0")}`] }));
const six = ["Mei Tanaka", "Noor Haddad", "Ava Lindqvist", "Jalen Brooks", "Luke Moreau", "Rosa Delgado"].map((name, index) => ({ name: [name], tel: [`415555013${index}`] }));

/** Contacts' "Not on Valid" with friends picked in this tab: Zara, Mila and Theo, or `people`. */
async function contacts(page, { mode = "&contactinvites=now", people = null, server = null } = {}) {
    await page.addInitScript((userAgent) => {
        Object.defineProperty(navigator, "userAgent", { configurable: true, get: () => userAgent });
        const brands = [{ brand: "Google Chrome", version: "131" }, { brand: "Chromium", version: "131" }];
        Object.defineProperty(navigator, "userAgentData", { configurable: true, get: () => ({ brands, platform: "Android", mobile: true }) });
    }, ANDROID);
    await page.goto(`/app/?demo=1&signin=1&recap=off&webcontacts=web${mode}`);
    if (people) await page.evaluate((list) => { window.__demoPickedContacts = list; }, people);
    if (server) await page.evaluate(`window.__demoContactInvites = ${server}`);
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await page.getByRole("button", { name: "Profile", exact: true }).click();
    await page.locator("#findContactsButton").click();
    const screen = page.getByRole("dialog", { name: "Contacts" });
    await screen.getByRole("button", { name: "Choose Friends" }).click();
    const sheet = page.locator("#contactsSheet");
    await sheet.getByRole("button", { name: "Choose Friends" }).click();
    await expect(sheet.getByRole("heading", { name: "Invite Friends" })).toBeVisible();
    await sheet.getByRole("button", { name: "Done" }).click();
    if (!people) await screen.getByRole("tab", { name: /^Not on Valid/ }).click();
    await expect(screen.getByRole("checkbox")).toHaveCount(people?.length || 3);
    await expect.poll(async () => (await calls(page, "offer")).length).toBe(mode ? 1 : 0);
    return screen;
}
const calls = (page, step) => page.evaluate((step) => (window.__demoContactInviteCalls || []).filter((call) => call.step === step), step);
const messages = (page) => page.evaluate(() => (window.__validOpenedMessages || []).map((link) => link.match(/^sms:\+1(\d+)/)[1]));
const ask = (page, count) => page.getByRole("dialog", { name: `Invite ${count} people?` });
const send = (sheet) => sheet.getByRole("button", { name: "Send", exact: true });
/** Picks them and taps Invite. A tap in the sheet's first moment is part of the tap that opened it. */
async function invite(page, screen, names) {
    for (const name of names) await screen.getByRole("checkbox", { name }).click();
    await screen.getByRole("button", { name: `Invite ${names.length}`, exact: true }).click();
    await page.waitForTimeout(450);
    return ask(page, names.length);
}
const ZARA = "Zara Novak", MILA = "Mila Fontaine", THEO = "Theo Lindqvist";

test("the exact words and who gets them come first; then one Send texts them all", async ({ page }) => {
    const screen = await contacts(page, { server: async (step, body, answer) => {
        if (step === "preview") await new Promise((resolve) => { window.__showWords = resolve; });
        return answer();
    } });
    const sheet = await invite(page, screen, [ZARA, MILA, THEO]);
    await expect(sheet.locator(".contacts-who")).toHaveText(`${ZARA}, ${MILA}, and ${THEO}`);
    await expect(send(sheet)).toBeDisabled();
    await page.evaluate(() => window.__showWords());
    await expect(send(sheet)).toBeEnabled();
    await expect(sheet.locator("h2, li, .contacts-send-line:visible, .contacts-text, .ui-sheet-actions button")).toHaveText(["Invite 3 people?", ZARA, MILA, THEO, "Valid will text Zara this:", TEXT("2 votes"), "Cancel", "Send"]);
    // Nobody's number is in the page, and nothing is sent by opening it.
    expect(await page.content()).not.toMatch(/415\D*555/);
    expect(await calls(page, "send")).toEqual([]);

    await send(sheet).click();
    await expect(sheet).toHaveCount(0);
    const row = (name) => screen.getByRole("listitem").filter({ hasText: name });
    await expect(row(ZARA)).toContainText("Invited");
    await expect(row(MILA)).toContainText("Invited");
    const [sent, ...more] = await calls(page, "send");
    expect(more).toEqual([]);
    expect(sent).toEqual({
        step: "send", recipient_phone_numbers: ["4155550123", "4155550125", "4155550124"], client_request_id: expect.stringMatching(/^[0-9a-f-]{36}$/),
        timezone: expect.stringMatching(/\w/), texts: [TEXT("2 votes"), TEXT("1 vote"), TEXT()],
    });
    expect(await messages(page)).toEqual([]);

    // Theo couldn't be texted: still picked, and Invite is Messages for him.
    await expect(screen.getByText("Couldn't text 1 person. Tap Invite to text them yourself.")).toBeVisible();
    await expect(screen.getByRole("checkbox", { name: THEO })).toBeChecked();
    const again = screen.getByRole("button", { name: "Invite 1", exact: true });
    await expect(again).toHaveAccessibleDescription("Couldn't text 1 person. Tap Invite to text them yourself.");
    await again.click();
    await expect(row(THEO)).toContainText("Invited");
    expect(await messages(page)).toEqual(["4155550124"]);
    expect(await calls(page, "preview")).toHaveLength(1);
    await expect(screen.getByText(/^Couldn't text/)).toHaveCount(0);
});

test("somebody Valid couldn't text stays for Messages while it texts new people", async ({ page }) => {
    const screen = await contacts(page, { people: six, server: (step, body, answer) => (step === "send" ? { ...answer(), sent_to: body.recipient_phone_numbers.filter((phone) => phone !== "4155550130") } : answer()) });
    await send(await invite(page, screen, ["Mei Tanaka", "Noor Haddad"])).click();
    await expect(screen.getByText("Couldn't text 1 person.")).toBeVisible();
    for (const name of ["Ava Lindqvist", "Luke Moreau"]) await screen.getByRole("checkbox", { name }).click();
    await screen.getByRole("button", { name: "Invite 3", exact: true }).click();
    await page.waitForTimeout(450);
    await expect(ask(page, 2).locator(".contacts-who")).toHaveText("Ava Lindqvist and Luke Moreau");
    await send(ask(page, 2)).click();
    await expect(screen.getByText("Invited")).toHaveCount(3);
    expect(await messages(page)).toEqual([]);
    await screen.getByRole("button", { name: "Invite 1", exact: true }).click();
    await expect.poll(() => messages(page)).toEqual(["4155550130"]);
});

test("a name shows that person's own words when they differ, and says whose they are", async ({ page }) => {
    const screen = await contacts(page);
    const sheet = await invite(page, screen, [ZARA, MILA, THEO]);
    const name = (who) => sheet.getByRole("button", { name: who });
    await expect(name(ZARA)).toHaveAttribute("aria-pressed", "true");
    for (const [who, words] of [[MILA, TEXT("1 vote")], [THEO, TEXT()], [ZARA, TEXT("2 votes")]]) {
        await name(who).click();
        await expect(name(who)).toBeFocused();
        await expect(sheet.locator(".contacts-text")).toHaveText(words);
        await expect(sheet.locator(".contacts-send-line:visible")).toHaveText(`Valid will text ${who.split(" ")[0]} this:`);
        await expect(sheet.locator('[aria-pressed="true"]')).toHaveText([who]);
    }
});

test("the same words for everybody: names only", async ({ page }) => {
    const screen = await contacts(page, { people: six });
    const sheet = await invite(page, screen, ["Mei Tanaka", "Noor Haddad"]);
    await expect(sheet.locator(".contacts-text")).toHaveText(TEXT());
    await expect(sheet.locator(".contacts-send-line:visible")).toHaveText("Valid will text them this:");
    await expect(sheet.locator(".contacts-who")).toHaveText("Mei Tanaka and Noor Haddad");
    await expect(sheet.getByRole("button")).toHaveText(["Cancel", "Send"]);
});

test("Cancel, Escape and a tap beside it send nothing, and everybody stays picked", async ({ page }) => {
    const screen = await contacts(page);
    let sheet = await invite(page, screen, [ZARA, MILA]);
    for (const close of [() => sheet.getByRole("button", { name: "Cancel" }).click(), () => page.keyboard.press("Escape"), () => page.mouse.click(5, 5)]) {
        await expect(send(sheet)).toBeEnabled();
        await close();
        await expect(sheet).toHaveCount(0);
        await expect(screen.getByRole("checkbox", { checked: true })).toHaveCount(2);
        await screen.getByRole("button", { name: "Invite 2" }).click();
        await page.waitForTimeout(450);
        sheet = ask(page, 2);
    }
    expect(await calls(page, "send")).toEqual([]);
    expect(await messages(page)).toEqual([]);
});

test("a double tap on Invite neither sends nor closes the sheet", async ({ page }) => {
    const screen = await contacts(page);
    for (const name of [ZARA, MILA]) await screen.getByRole("checkbox", { name }).click();
    await screen.getByRole("button", { name: "Invite 2" }).click();
    await expect(send(ask(page, 2))).toBeEnabled();
    await page.evaluate(() => { document.querySelector(".contacts-send .ui-sheet-confirm").click(); });
    await page.waitForTimeout(450);
    await expect(ask(page, 2)).toBeVisible();
    expect(await calls(page, "send")).toEqual([]);
});

test("one person: Messages, as before", async ({ page }) => {
    const screen = await contacts(page);
    await screen.getByRole("checkbox", { name: MILA }).click();
    await screen.getByRole("button", { name: "Invite 1" }).click();
    await expect.poll(() => messages(page)).toEqual(["4155550125"]);
    expect(await calls(page, "preview")).toEqual([]);
    await expect(page.locator("dialog[open]")).toHaveCount(0);
});

for (const [name, options] of [
    ["an older server", { mode: "" }],
    ["the server says it can't", { server: (step, body, answer) => (step === "offer" ? { can_send: false, max_people: 0, arrives: "now" } : answer()) }],
    ["the question fails", { server: (step, body, answer) => (step === "offer" ? Promise.reject(Object.assign(new Error("Unavailable"), { status: 503 })) : answer()) }],
    ["the words can't be read", { server: (step, body, answer) => (step === "preview" ? Promise.reject(Object.assign(new Error("Unavailable"), { status: 500 })) : answer()) }],
    ["somebody's words are missing", { server: (step, body, answer) => (step === "preview" ? { texts: answer().texts.slice(1) } : answer()) }],
]) {
    test(`Messages for one person after another: ${name}`, async ({ page }) => {
        const screen = await contacts(page, options);
        await invite(page, screen, [ZARA, MILA]);
        await expect.poll(() => messages(page)).toEqual(["4155550123"]);
        await expect(page.locator("dialog[open]")).toHaveCount(0);
        await screen.getByRole("button", { name: `Invite ${MILA}` }).click();
        await expect.poll(() => messages(page)).toEqual(["4155550123", "4155550125"]);
        expect(await calls(page, "send")).toEqual([]);
    });
}

for (const [name, status] of [["not there any more", 404], ["not available", 429]]) {
    test(`Messages for one person after another: ${name}`, async ({ page }) => {
        const screen = await contacts(page, { server: `(step, body, answer) => step === "send" ? Promise.reject(Object.assign(new Error("No"), { status: ${status} })) : answer()` });
        const sheet = await invite(page, screen, [ZARA, MILA]);
        await send(sheet).click();
        await expect.poll(() => messages(page)).toEqual(["4155550123"]);
        await expect(sheet).toHaveCount(0);
        await screen.getByRole("button", { name: `Invite ${MILA}` }).click();
        await expect.poll(() => messages(page)).toEqual(["4155550123", "4155550125"]);
        expect(await calls(page, "send")).toHaveLength(1);
    });
}

test("a lost answer is asked for again as the same request, by itself", async ({ page }) => {
    const screen = await contacts(page, { server: async (step, body, answer) => {
        const value = answer();
        // It arrived; only the answer is lost.
        if (step === "send" && !window.__lost) { window.__lost = true; throw Object.assign(new Error("Lost"), { status: 0 }); }
        return value;
    } });
    const sheet = await invite(page, screen, [ZARA, MILA]);
    await send(sheet).click();
    await expect(screen.getByText("Invited")).toHaveCount(2);
    const sent = await calls(page, "send");
    expect(sent).toHaveLength(2);
    expect(sent[1]).toEqual(sent[0]);
    expect(await messages(page)).toEqual([]);
});

test("while the connection is gone nothing else is tried", async ({ page }) => {
    const screen = await contacts(page, { server: async (step, body, answer) => {
        if (step === "send" && !window.__back) throw Object.assign(new Error("Lost"), { status: 0 });
        return answer();
    } });
    const sheet = await invite(page, screen, [ZARA, MILA]);
    await send(sheet).click();
    await expect(sheet.getByRole("status")).toHaveText("Couldn't send. Try again.");
    await expect(send(sheet)).toBeEnabled();
    expect(await messages(page)).toEqual([]);
    await sheet.getByRole("button", { name: "Cancel" }).click();
    // With somebody else as well it would be another request, which could text these two twice: Messages.
    await screen.getByRole("checkbox", { name: THEO }).click();
    await screen.getByRole("button", { name: "Invite 3" }).click();
    await expect.poll(() => messages(page)).toEqual(["4155550123"]);
    await expect(page.locator("dialog[open]")).toHaveCount(0);
});

test("the same people again after a lost connection are the same request", async ({ page }) => {
    const screen = await contacts(page, { server: async (step, body, answer) => {
        if (step === "send" && !window.__back) throw Object.assign(new Error("Lost"), { status: 0 });
        return answer();
    } });
    let sheet = await invite(page, screen, [ZARA, MILA]);
    await send(sheet).click();
    await expect(sheet.getByRole("status")).toHaveText("Couldn't send. Try again.");
    await sheet.getByRole("button", { name: "Cancel" }).click();
    await screen.getByRole("button", { name: "Invite 2" }).click();
    await page.waitForTimeout(450);
    await page.evaluate(() => { window.__back = true; });
    sheet = ask(page, 2);
    await send(sheet).click();
    await expect(screen.getByText("Invited")).toHaveCount(2);
    const sent = await calls(page, "send");
    expect(sent).toHaveLength(3);
    expect(new Set(sent.map((call) => call.client_request_id)).size).toBe(1);
    // Later people are a request of their own.
    await page.evaluate(() => { window.__demoPickedContacts = [{ name: ["Rosa Delgado"], tel: ["4155550135"] }, { name: ["Luke Moreau"], tel: ["4155550134"] }]; });
    await screen.getByRole("button", { name: "Choose More Friends" }).click();
    await page.locator("#contactsSheet").getByRole("button", { name: "Done" }).click();
    sheet = await invite(page, screen, ["Rosa Delgado", "Luke Moreau"]);
    await send(sheet).click();
    await expect(screen.getByText("Invited")).toHaveCount(4);
    expect((await calls(page, "send"))[3].client_request_id).not.toBe(sent[0].client_request_id);
});

test("after a lost connection the words that may have gone out are shown and sent again, not newer ones", async ({ page }) => {
    const screen = await contacts(page, { server: async (step, body, answer) => {
        const value = answer();
        // It arrived; only the answers are lost.
        if (step === "send" && !window.__back) throw Object.assign(new Error("Lost"), { status: 0 });
        if (step === "preview" && window.__back) return { texts: value.texts.map((row) => ({ ...row, text: `Newer: ${row.text}` })) };
        return value;
    } });
    let sheet = await invite(page, screen, [ZARA, MILA]);
    const words = await sheet.locator(".contacts-text").textContent();
    await send(sheet).click();
    await expect(sheet.getByRole("status")).toHaveText("Couldn't send. Try again.");
    await sheet.getByRole("button", { name: "Cancel" }).click();
    await page.evaluate(() => { window.__back = true; });
    await screen.getByRole("button", { name: "Invite 2" }).click();
    sheet = ask(page, 2);
    await expect(sheet.locator(".contacts-text")).toHaveText(words);
    await page.waitForTimeout(450);
    await send(sheet).click();
    await expect(screen.getByText("Invited")).toHaveCount(2);
    const sent = await calls(page, "send");
    expect(sent).toHaveLength(3);
    expect(sent[2]).toEqual(sent[0]);
});

test("words that changed are shown again, and wait for another Send", async ({ page }) => {
    const screen = await contacts(page, { people: six, server: async (step, body, answer) => {
        if (step === "preview" && window.__changed) return { texts: answer().texts.map((row) => ({ ...row, text: row.text.replace("Valid!", "Valid! You have 4 votes.") })) };
        if (step === "send" && !window.__changed) { window.__changed = true; throw Object.assign(new Error("Changed"), { status: 409 }); }
        return answer();
    } });
    const sheet = await invite(page, screen, ["Mei Tanaka", "Noor Haddad"]);
    await send(sheet).click();
    await expect(sheet.locator(".contacts-text")).toHaveText(TEXT("4 votes"));
    await expect(send(sheet)).toBeEnabled();
    expect(await calls(page, "send")).toHaveLength(1);
    await send(sheet).click();
    await expect(screen.getByText("Invited")).toHaveCount(2);
    expect((await calls(page, "send"))[1].texts).toEqual([TEXT("4 votes"), TEXT("4 votes")]);
});

test("forty people at once: every name and its own words can be reached, with the words and Send in view", async ({ page }) => {
    const screen = await contacts(page, { people: forty, server: async (step, body, answer) => {
        const value = answer();
        return step === "preview" ? { texts: value.texts.map((row, index) => ({ ...row, text: row.text.replace("Valid!", `Valid! You have ${index + 1} votes.`) })) } : value;
    } });
    const names = forty.map(({ name }) => name[0]).sort();
    const sheet = await invite(page, screen, names);
    await expect(sheet.getByRole("listitem")).toHaveText(names);
    const last = sheet.getByRole("button", { name: names[39] });
    await expect(last).not.toBeInViewport();
    await last.click();
    await expect(last).toBeInViewport();
    await expect(sheet.locator(".contacts-text")).toHaveText(TEXT("40 votes"));
    // Showing one person's words doesn't send the names back to the top.
    expect(await sheet.locator(".contacts-who").evaluate((names) => names.scrollTop)).toBeGreaterThan(100);
    for (const part of [sheet.getByRole("heading"), sheet.locator(".contacts-text"), send(sheet)]) await expect(part).toBeInViewport({ ratio: 1 });
    await send(sheet).click();
    await expect(sheet).toHaveCount(0);
    expect((await calls(page, "send"))[0].recipient_phone_numbers).toHaveLength(40);
    await expect(screen.getByRole("checkbox")).toHaveCount(0);
});

test("forty people with the same words: a list of names that scrolls", async ({ page }) => {
    const screen = await contacts(page, { people: forty });
    const sheet = await invite(page, screen, forty.map(({ name }) => name[0]));
    const who = sheet.locator(".contacts-who");
    for (const { name } of forty) await expect(who).toContainText(name[0]);
    await who.hover();
    await page.mouse.wheel(0, 2000);
    await expect.poll(() => who.evaluate((names) => names.scrollHeight - names.clientHeight - names.scrollTop)).toBeLessThan(2);
    for (const part of [sheet.locator(".contacts-text"), send(sheet)]) await expect(part).toBeInViewport({ ratio: 1 });
});

test("a computer has no numbers to text: every row keeps its own Invite, and the server isn't asked", async ({ page }) => {
    await page.addInitScript(() => Object.defineProperty(navigator, "userAgent", { configurable: true, get: () => "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36" }));
    await page.goto("/app/?demo=1&signin=1&recap=off&webcontacts=iphone-on&contactinvites=now");
    await page.evaluate(() => { window.__demoNoContactPicker = true; });
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await page.getByRole("button", { name: "Profile", exact: true }).click();
    await page.locator("#findContactsButton").click();
    const screen = page.getByRole("dialog", { name: "Contacts" });
    await screen.getByRole("tab", { name: /^Not on Valid/ }).click();
    await expect(screen.getByRole("button", { name: `Invite ${ZARA}` })).toBeVisible();
    await expect(screen.getByRole("checkbox")).toHaveCount(0);
    expect(await calls(page, "offer")).toEqual([]);
});

test("quiet hours are on the sheet, or said after Send when they began meanwhile", async ({ page }) => {
    const screen = await contacts(page, { people: six, mode: "&contactinvites=morning", server: (step, body, answer) => ({ ...answer(), ...(step === "offer" && window.__evening && { arrives: "now" }) }) });
    let sheet = await invite(page, screen, ["Mei Tanaka", "Noor Haddad"]);
    await expect(sheet.getByText("They'll get it in the morning.")).toBeVisible();
    await send(sheet).click();
    await expect(screen.getByText("Invited")).toHaveCount(2);
    await expect(page.getByText("They'll get it in the morning.")).toHaveCount(0);

    await page.evaluate(() => { window.__evening = true; });
    sheet = await invite(page, screen, ["Ava Lindqvist", "Jalen Brooks"]);
    await expect(send(sheet)).toBeEnabled();
    await expect(sheet.getByText("They'll get it in the morning.")).toBeHidden();
    await send(sheet).click();
    await expect(page.getByText("They'll get it in the morning.")).toBeVisible();
});

test("closed while it sends, what was sent still shows", async ({ page }) => {
    const screen = await contacts(page, { server: async (step, body, answer) => {
        if (step === "send") await new Promise((resolve) => { window.__finishSend = resolve; });
        return answer();
    } });
    const sheet = await invite(page, screen, [ZARA, MILA]);
    await send(sheet).click();
    await expect(send(sheet)).toBeDisabled();
    await expect(sheet.getByRole("button", { name: "Cancel" })).toBeDisabled();
    await page.keyboard.press("Escape");
    await expect(sheet).toHaveCount(0);
    await page.evaluate(() => window.__finishSend());
    await expect(screen.getByText("Invited")).toHaveCount(2);
});
