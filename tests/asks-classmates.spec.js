import { expect, test } from "@playwright/test";
import { moduleRoute } from "./fixtures/app-modules.js";

// Ask a classmate: the directory, the School row and the in-app composer
// (app/asks/classmates.js), against app/asks/classmates-demo.js.
// iOS: AskClassmatesDirectory.swift, AskClassmatesEntry.swift, AnonymousAskComposerView.swift.

async function signIn(page, extra = "") {
    await page.goto(`/app/?demo=1&signin=1&recap=off${extra}`);
    await page.getByRole("button", { name: /^sign in$/i }).click();
    await expect(page.locator("#feedPanel")).toBeVisible();
}

async function openDirectory(page, extra = "") {
    await signIn(page, extra);
    await page.locator('[data-inbox-filter="ask_me"]').click();
    const pill = page.getByRole("button", { name: "Ask classmates" });
    await expect(pill).toBeVisible();
    await expect(pill).toHaveText("Ask a classmate");
    // Styled with the inbox (asks/styles.css), before classmates.js loads: AskMePillStyle's 40 pt.
    expect(await pill.evaluate((button) => button.getBoundingClientRect().height)).toBeGreaterThanOrEqual(40);
    await pill.click();
    const screen = page.getByRole("dialog", { name: "Ask classmates" });
    await expect(screen).toBeVisible();
    return screen;
}

const calls = (page) => page.evaluate(() => [...(window.__askClassmatesRequests || [])]);
const bodies = (page) => page.evaluate(() => [...(window.__askClassmatesBodies || [])]);

test("who appears: friends with Ask Me on, then classmates with it on; never blocked people, the viewer or a friend twice", async ({ page }) => {
    const screen = await openDirectory(page);
    await expect(screen.locator(".ask-classmates-section")).toHaveText(["Friends", "Classmates"]);
    await expect(screen.locator(".ask-classmates-row .ask-classmates-name strong")).toHaveText(["Maya Chen", "Theo Grant", "Noah Williams", "Ava Patel"]);
    await expect(screen).not.toContainText(/Eli|Sofia|Mateo|Zoe/);
    await expect(screen.getByRole("button", { name: "Ask Theo anonymously" })).toHaveText("Ask");
    await expect(screen.getByText("@theog")).toBeVisible();
    const made = await calls(page);
    expect(made).toEqual(expect.arrayContaining([
        expect.stringMatching(/^GET \/users\/[^/]+\/classmates$/),
        expect.stringMatching(/^GET \/users\/[^/]+\/friends\?limit=200$/),
        expect.stringMatching(/^GET \/users\/[^/]+\/blocks$/),
    ]));
    // Search narrows both parts; Done closes.
    await screen.getByRole("searchbox", { name: "Find a classmate" }).fill("wil");
    await expect(screen.locator(".ask-classmates-row")).toHaveCount(1);
    await expect(screen.locator(".ask-classmates-section")).toHaveCount(0);
    await screen.getByRole("searchbox", { name: "Find a classmate" }).fill("zzz");
    await expect(screen.getByText("No matches")).toBeVisible();
    await screen.getByRole("button", { name: "Done" }).click();
    await expect(screen).toBeHidden();
});

test("a locked roster shows the unlock card with Vote now, and friends still show", async ({ page }) => {
    const screen = await openDirectory(page, "&askclassmates=locked");
    await expect(screen.locator(".ask-classmates-unlock")).toContainText("Classmates unlock soon");
    await expect(screen.locator(".ask-classmates-unlock")).toContainText("Unlocks when you finish voting.");
    await expect(screen.locator(".ask-classmates-unlock")).toContainText("2 / 5 votes cast");
    await expect(screen.locator(".ask-classmates-row .ask-classmates-name strong")).toHaveText(["Maya Chen", "Theo Grant"]);
    await screen.getByRole("button", { name: "Vote now" }).click();
    await expect(screen).toBeHidden();
    await expect(page.locator("#playPanel")).toBeVisible();
});

test("locked for joined users: More classmates needed, no Vote now", async ({ page }) => {
    const screen = await openDirectory(page, "&askclassmates=invite");
    await expect(screen.locator(".ask-classmates-unlock")).toContainText("More classmates needed");
    await expect(screen.locator(".ask-classmates-unlock")).toContainText("Invite friends to see who else is here 👀");
    await expect(screen.getByRole("button", { name: "Vote now" })).toHaveCount(0);
});

test("no block list means nobody is offered; Try again reloads", async ({ page }) => {
    const screen = await openDirectory(page, "&askclassmates=blockfail");
    await expect(screen.getByText("Couldn’t load classmates")).toBeVisible();
    await expect(screen.locator(".ask-classmates-row")).toHaveCount(0);
    const before = (await calls(page)).length;
    await screen.getByRole("button", { name: "Try again" }).click();
    await expect.poll(async () => (await calls(page)).length).toBe(before + 3);
});

test("a failed friends read leaves the Friends part out", async ({ page }) => {
    const screen = await openDirectory(page, "&askclassmates=nofriends");
    await expect(screen.locator(".ask-classmates-section")).toHaveCount(0);
    await expect(screen.locator(".ask-classmates-row .ask-classmates-name strong")).toHaveText(["Maya Chen", "Noah Williams", "Ava Patel"]);
});

for (const mode of ["null", "404"]) {
    test(`a link turned off since the list loaded (ask-target ${mode}) says so`, async ({ page }) => {
        const screen = await openDirectory(page, `&asktarget=${mode}`);
        await screen.getByRole("button", { name: "Ask Noah anonymously" }).click();
        const alert = page.getByRole("dialog", { name: "Couldn't open Ask Me" });
        await expect(alert).toContainText("Their Ask link is off right now.");
        await alert.getByRole("button", { name: "OK" }).click();
        await expect(page.getByRole("dialog", { name: "Valid" })).toBeHidden();
    });
}

test("the composer: the iPhone's screen and words, the counter, and a send that reloads Sent", async ({ page }) => {
    const screen = await openDirectory(page);
    await screen.getByRole("button", { name: "Ask Theo anonymously" }).click();
    const composer = page.getByRole("dialog", { name: "Valid" });
    await expect(composer).toBeVisible();
    await expect(composer.getByRole("heading", { name: "Message Theo" })).toBeVisible();
    await expect(composer.getByText("@theog")).toBeVisible();
    // The sender's own badge, on the sender's own screen only.
    await expect(composer.locator(".ask-composer-badge")).toHaveText("?A Junior girl 👧💗");
    await expect(composer.getByText("Your gender and grade will be shown, never your name.")).toBeVisible();
    await expect(composer.getByText("Be kind. Threats, harassment, sexual content, and contact information are filtered.")).toBeVisible();
    const send = composer.getByRole("button", { name: "Send" });
    await expect(send).toBeDisabled();
    const text = composer.getByPlaceholder("Write something…");
    await text.fill("   ");
    await expect(send).toBeDisabled();
    await text.fill("What's your go-to snack?");
    await expect(composer.locator("[data-ask-compose-count]")).toHaveText("24/500");
    await expect(send).toBeEnabled();
    await send.click();
    await expect(composer.getByRole("heading", { name: "Message sent" })).toBeVisible();
    const [body] = await bodies(page);
    expect(body).toEqual({ body: "What's your go-to snack?", sender_nonce: expect.stringMatching(/^.{8,}$/) });
    expect(await calls(page)).toEqual(expect.arrayContaining(["GET /a/demo-theog/context", "POST /a/demo-theog"]));
    // didSendAnonymousQuestion: the inbox (Sent) reloads.
    await expect.poll(() => page.evaluate(() => (window.__asksDemoRequests || []).filter((line) => line.includes("/anonymous-inbox?")).length)).toBeGreaterThan(1);
    await composer.getByRole("button", { name: "Done" }).click();
    await expect(composer).toBeHidden();
    // The directory is still under it.
    await expect(screen).toBeVisible();
});

for (const colorScheme of ["light", "dark"]) {
    test(`composer keyboard Done keeps the draft without sending · ${colorScheme}`, async ({ page }, info) => {
        await page.setViewportSize({ width: 360, height: 640 });
        await page.emulateMedia({ colorScheme });
        const screen = await openDirectory(page);
        await screen.getByRole("button", { name: "Ask Theo anonymously" }).click();
        const composer = page.getByRole("dialog", { name: "Valid" });
        const text = composer.getByPlaceholder("Write something…");
        const done = composer.getByRole("button", { name: "Done" });
        await expect(text).toBeEditable();
        await expect(done).toBeHidden();
        await text.fill("What's your go-to snack?");
        await expect(done).toBeInViewport();
        await expect(page.locator("html")).toHaveAttribute("data-theme", colorScheme);
        await page.evaluate(() => document.fonts.ready);
        expect(await done.evaluate(el => el.offsetWidth >= 44 && el.offsetHeight >= 44 && el.scrollWidth <= el.clientWidth)).toBe(true);
        expect(await composer.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
        await page.screenshot({ animations: "disabled", scale: "css", path: info.outputPath(`ask-composer-${colorScheme}.png`) });
        if (info.project.use.hasTouch) await done.tap();
        else await done.click();
        await expect(text).not.toBeFocused();
        await expect(done).toBeHidden();
        await expect(text).toHaveValue("What's your go-to snack?");
        await expect(composer.locator("[data-ask-compose-count]")).toHaveText("24/500");
        await expect(composer.getByRole("button", { name: "Send" })).toBeEnabled();
        expect(await bodies(page)).toEqual([]);
    });
}

test("the draft stops at the link's limit", async ({ page }) => {
    const screen = await openDirectory(page);
    await screen.getByRole("button", { name: "Ask Theo anonymously" }).click();
    const composer = page.getByRole("dialog", { name: "Valid" });
    await composer.getByPlaceholder("Write something…").fill("x".repeat(520));
    await expect(composer.locator("[data-ask-compose-count]")).toHaveText("500/500");
});

test("a refused send shows Couldn't send with the server's words and keeps the draft", async ({ page }) => {
    const screen = await openDirectory(page, "&asksend=fail");
    await screen.getByRole("button", { name: "Ask Theo anonymously" }).click();
    const composer = page.getByRole("dialog", { name: "Valid" });
    await composer.getByPlaceholder("Write something…").fill("call me 555 0100");
    // Read the in-flight frame before the demo POST settles.
    const pending = await composer.evaluate(root => {
        root.querySelector("[data-ask-compose-send]").click();
        const field = root.querySelector("[data-ask-compose-text]");
        const send = root.querySelector("[data-ask-compose-send]");
        return { readOnly: field.readOnly, disabled: send.disabled, busy: send.getAttribute("aria-busy") };
    });
    expect(pending).toEqual({ readOnly: true, disabled: true, busy: "true" });
    const alert = page.getByRole("dialog", { name: "Couldn't send" });
    await expect(alert).toContainText("Remove contact information before sending.");
    await alert.getByRole("button", { name: "OK" }).click();
    await expect(composer.getByPlaceholder("Write something…")).toHaveValue("call me 555 0100");
    await expect(composer.getByPlaceholder("Write something…")).toBeEditable();
    expect(await bodies(page)).toHaveLength(1);
});

test("a restricted sender sees the notice and no editor or Send", async ({ page }) => {
    const screen = await openDirectory(page, "&askrestriction=ban");
    await screen.getByRole("button", { name: "Ask Theo anonymously" }).click();
    const composer = page.getByRole("dialog", { name: "Valid" });
    await expect(composer.getByText("Ask Me access removed")).toBeVisible();
    await expect(composer).toContainText("Your access to Ask Me has been permanently removed");
    await expect(composer.getByPlaceholder("Write something…")).toHaveCount(0);
    await expect(composer.getByRole("button", { name: "Send" })).toHaveCount(0);
});

test("a paused link keeps Send off; a gone link shows Ask link unavailable", async ({ page }) => {
    let screen = await openDirectory(page, "&askcontext=paused");
    await screen.getByRole("button", { name: "Ask Theo anonymously" }).click();
    let composer = page.getByRole("dialog", { name: "Valid" });
    await composer.getByPlaceholder("Write something…").fill("hi");
    await expect(composer.getByRole("button", { name: "Send" })).toBeDisabled();

    screen = await openDirectory(page, "&askcontext=gone");
    await screen.getByRole("button", { name: "Ask Theo anonymously" }).click();
    composer = page.getByRole("dialog", { name: "Valid" });
    await expect(composer.getByRole("heading", { name: "Ask link unavailable" })).toBeVisible();
    await expect(composer).toContainText("This ask link is unavailable");
});

test("a profile's Ask anonymously opens the in-app composer, not the public page", async ({ page }) => {
    const screen = await openDirectory(page);
    await screen.getByRole("button", { name: "Maya Chen" }).first().click();
    const profile = page.locator("#classmateProfileDialog");
    await expect(profile).toBeVisible();
    const ask = profile.locator(".classmate-ask-button");
    await expect(ask).toBeVisible();
    await ask.click();
    const composer = page.getByRole("dialog", { name: "Valid" });
    await expect(composer.getByRole("heading", { name: "Message Maya" })).toBeVisible();
    expect(new URL(page.url()).pathname).toBe("/app/");
});

test.describe("School before the Ask Me module arrives", () => {
    test.use({ serviceWorkers: "block" });

    test("the row appears without switching feeds again or mixing in personal questions", async ({ page }) => {
        let release;
        const delayed = new Promise(resolve => { release = resolve; });
        let waiting = false;
        await page.route(moduleRoute("asks/index.js"), async route => {
            waiting = true;
            await delayed;
            await route.continue();
        });
        const school = page.locator('[data-feed-detail="9010"]');
        const row = page.getByRole("region", { name: "Ask your classmates" });
        try {
            await signIn(page, "&nominations=1&asks=mixed");
            await expect.poll(() => waiting).toBe(true);
            await page.locator('.segment[data-feed="school"]').click();
            await expect(school).toContainText("Ava Patel got nominated");
            await expect(row).toBeHidden();
        } finally {
            release();
        }
        await expect(row.getByRole("button", { name: "Ask Ava anonymously" })).toBeVisible();
        await expect(school).toBeVisible();
        await expect(page.locator("#feedList [data-anonymous-question]")).toHaveCount(0);
        expect(await page.evaluate(() => (window.__asksDemoRequests || []).filter(path => path.includes("/anonymous-inbox")))).toEqual([]);
        await page.locator('.segment[data-feed="personal"]').click();
        await expect(row).toBeHidden();
        await expect(page.locator("#feedList [data-anonymous-question]").first()).toBeVisible();
    });
});

test("the School row: four classmates with Ask Me on, See all, and a tap opens the composer", async ({ page }) => {
    await signIn(page);
    await page.locator('.segment[data-feed="school"]').click();
    const row = page.getByRole("region", { name: "Ask your classmates" });
    await expect(row).toBeVisible();
    // No friends read for the row; Eli (blocked) and the off links never show.
    await expect(row.locator(".ask-preview-person > span:last-child")).toHaveText(["Maya", "Noah", "Ava"]);
    expect((await calls(page)).some((line) => line.includes("/friends"))).toBe(false);
    await row.getByRole("button", { name: "Ask Ava anonymously" }).click();
    await expect(page.getByRole("dialog", { name: "Valid" }).getByRole("heading", { name: "Message Ava" })).toBeVisible();
    await page.getByRole("dialog", { name: "Valid" }).getByRole("button", { name: "Close" }).click();
    await row.getByRole("button", { name: "See all" }).click();
    await expect(page.getByRole("dialog", { name: "Ask classmates" })).toBeVisible();
    await page.getByRole("dialog", { name: "Ask classmates" }).getByRole("button", { name: "Done" }).click();
    // Inbox: the row goes.
    await page.locator('.segment[data-feed="personal"]').click();
    await expect(row).toBeHidden();
});

test("after the session expires in place, nothing of the last account's directory or draft is left", async ({ page }) => {
    const screen = await openDirectory(page);
    await screen.getByRole("button", { name: "Ask Theo anonymously" }).click();
    const composer = page.getByRole("dialog", { name: "Valid" });
    await composer.getByPlaceholder("Write something…").fill("private draft");
    await page.evaluate(() => window.dispatchEvent(new Event("valid:session-expired")));
    await expect(page.locator("#askComposerScreen")).toBeHidden();
    await expect(page.locator("#askClassmatesScreen")).toBeHidden();
    expect(await page.locator("#askComposerScreen").innerHTML()).toBe("");
    expect(await page.locator("#askClassmatesScreen [data-ask-dir-list]").innerHTML()).toBe("");
});

test("names made of markup render as text", async ({ page }) => {
    await page.route("**/app/asks/classmates-demo.js", async (route) => {
        const response = await route.fetch();
        const body = (await response.text()).replace('first_name: "Theo"', 'first_name: "<img src=x onerror=window.__askXss=1>Theo"');
        await route.fulfill({ response, body });
    });
    test.skip(Boolean(process.env.PLAYWRIGHT_DIST), "the demo is inside the bundle");
    const screen = await openDirectory(page);
    await expect(screen.locator(".ask-classmates-row").nth(1)).toContainText("<img src=x onerror=window.__askXss=1>Theo");
    expect(await page.evaluate(() => window.__askXss)).toBeUndefined();
});

for (const [width, height] of [[320, 568], [360, 740], [390, 844], [412, 915]]) {
    test(`directory and composer fit ${width}x${height} with 44 px targets`, async ({ page }) => {
        await page.setViewportSize({ width, height });
        const screen = await openDirectory(page);
        await expect(screen.locator(".ask-classmates-row")).toHaveCount(4);
        const check = (root) => root.evaluate((element) => ({
            overflow: element.scrollWidth - element.clientWidth,
            small: [...element.querySelectorAll("button, input")].filter((control) => {
                const box = control.getBoundingClientRect();
                // Sub-pixel slack: mid push-in animation a 44 px box measures 43.99999.
                return box.width && Math.min(box.width, box.height) < 43.5;
            }).map((control) => control.outerHTML.slice(0, 80)),
        }));
        expect(await check(screen)).toEqual({ overflow: 0, small: [] });
        await screen.getByRole("button", { name: "Ask Theo anonymously" }).click();
        const composer = page.getByRole("dialog", { name: "Valid" });
        await expect(composer.getByPlaceholder("Write something…")).toBeVisible();
        expect(await check(composer)).toEqual({ overflow: 0, small: [] });
    });
}
