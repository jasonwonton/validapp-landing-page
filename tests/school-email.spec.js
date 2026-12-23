import { expect, test } from "@playwright/test";

// School email verification (app/settings/school-email.js) on the localhost
// demo, as on the iPhone. app/settings/school-email-demo.js lists the
// ?schoolemail= states and the made-up addresses.

const ADDRESS = "maya.demo@lincolnhs.org";
const CODE = "123456";
const WRONG = "904817";

async function openProfile(page, query = "schoolemail=1") {
    await page.goto(`/app/?demo=1&signin=1&recap=off&tab=profile&${query}`);
    await page.getByRole("button", { name: /^sign in$/i }).click();
    await expect(page.locator("#profileCard h3")).toHaveText("Jules Rivera");
}
const verifyRow = (page) => page.getByRole("button", { name: "Verify school email, optional" });
const badge = (page) => page.getByRole("button", { name: "School email verified, more information" });
const settingsRow = (page) => page.locator("#privacySettings").getByRole("button", { name: /School email/ });
const sheet = (page) => page.locator("#schoolEmailDialog");
const calls = (page) => page.evaluate(() => window.__validSchoolEmailDemo.requests.map(({ method, path, body }) => ({ method, route: path.split("/school-email")[1], body })));

async function sendCode(page, address = ADDRESS) {
    await verifyRow(page).click();
    await sheet(page).getByRole("textbox", { name: "School email" }).fill(address);
    await sheet(page).getByRole("button", { name: "Send code" }).click();
}
async function enterCode(page, code) {
    await sheet(page).getByRole("textbox", { name: "Verification code" }).fill(code);
    await sheet(page).getByRole("button", { name: "Verify", exact: true }).click();
}

test("earn the badge: a wrong code, then the right one; no address or code leaves memory", async ({ page }) => {
    const seen = [];
    page.on("console", (message) => seen.push(message.text()));
    page.on("request", (request) => seen.push(request.url(), request.postData() || ""));
    page.on("framenavigated", (frame) => seen.push(frame.url()));
    await openProfile(page);
    await expect(settingsRow(page)).toContainText("Optional: verify your school email");
    await expect(page.getByText("Tap to verify")).toBeVisible();
    await sendCode(page);
    await expect(sheet(page).getByRole("heading", { name: "Enter your code" })).toBeVisible();
    await expect(sheet(page)).toContainText("We sent a 6-digit code to m***@lincolnhs.org.");
    await expect(sheet(page)).toContainText("Don't see it? Check your spam or junk folder. It comes from no-reply@verify.validapp.lol.");
    await expect(sheet(page).getByRole("textbox", { name: "Verification code" })).toBeFocused();
    await expect(sheet(page).getByRole("button", { name: /^Resend code in \d+s$/ })).toBeDisabled();
    await enterCode(page, WRONG);
    await expect(sheet(page).getByRole("alert")).toHaveText("That code isn't right. Try again.");
    await expect(badge(page)).toHaveCount(0);

    // Everything the browser keeps or shows, with the address and a code typed.
    seen.push(...await page.evaluate(async () => {
        const databases = await indexedDB.databases();
        const rows = await Promise.all(databases.map(({ name }) => new Promise((resolve) => {
            const open = indexedDB.open(name);
            open.onerror = () => resolve([]);
            open.onsuccess = () => {
                const stores = [...open.result.objectStoreNames];
                Promise.all(stores.map((store) => new Promise((done) => {
                    const all = open.result.transaction(store).objectStore(store).getAll();
                    all.onsuccess = () => done(JSON.stringify(all.result));
                    all.onerror = () => done("");
                }))).then((values) => { open.result.close(); resolve(values); });
            };
        })));
        const cached = (await Promise.all((await caches.keys()).map(async (key) => (await (await caches.open(key)).keys()).map(({ url }) => url)))).flat();
        return [location.href, document.cookie, JSON.stringify(history.state), JSON.stringify({ ...localStorage }), JSON.stringify({ ...sessionStorage }),
            ...rows.flat(), ...cached, ...performance.getEntries().map(({ name }) => name)];
    }));
    await enterCode(page, "123 456");
    await expect(sheet(page).getByRole("heading", { name: "School email verified!" })).toBeVisible();
    await expect(sheet(page)).toBeHidden();
    await expect(badge(page)).toBeFocused();
    await expect(verifyRow(page)).toHaveCount(0);
    seen.push(...await page.evaluate(() => [location.href, JSON.stringify({ ...localStorage }), JSON.stringify({ ...sessionStorage })]));
    for (const text of seen) {
        // The local part, whole or masked away by an encoding; either code.
        expect(text).not.toMatch(new RegExp(`maya\\.demo|lincolnhs|${WRONG}|\\b${CODE}\\b`, "i"));
    }
    const sent = await calls(page);
    expect(sent.map(({ method, route }) => `${method} ${route.replace(/[0-9a-f-]{36}/, "ID")}`)).toEqual([
        "POST /events", "GET ", "POST /challenges", "POST /challenges/ID/verify", "POST /challenges/ID/verify",
    ]);

    await badge(page).click();
    const explanation = page.getByRole("dialog", { name: "School email verified" });
    await expect(explanation).toContainText("It does not verify identity, age, or which school the person attends.");
    await explanation.getByRole("button", { name: "Done" }).click();
    await expect(explanation).toHaveCount(0);

    // Settings removes it.
    await settingsRow(page).click();
    const confirm = page.getByRole("dialog", { name: "Remove school email verification?" });
    await expect(confirm).toContainText("Your School email verified badge goes away. You can verify again later.");
    await confirm.getByRole("button", { name: "Remove verification" }).click();
    await expect(verifyRow(page)).toBeVisible();
    await expect(badge(page)).toHaveCount(0);
    await expect(settingsRow(page)).toContainText("Optional: verify your school email");
    await expect(page.getByText("Tap to verify")).toHaveCount(0);
});

test("the address step says what's wrong and keeps the text", async ({ page }) => {
    await openProfile(page);
    await verifyRow(page).click();
    const field = sheet(page).getByRole("textbox", { name: "School email" });
    const send = sheet(page).getByRole("button", { name: "Send code" });
    const error = sheet(page).getByRole("alert");
    await expect(send).toBeDisabled();
    for (const [address, message] of [
        ["maya@gmail.com", "Please use your school email. Personal email addresses can't be used for verification."],
        ["maya@", "Enter your full school email address."],
        ["maya@nomail.org", "That email address can't get mail. Check it for typos."],
        ["limited@lincolnhs.org", "Too many tries for now. Try again later."],
        ["maya@unlisted.org", "We can't verify this school email yet. Check the address and try again."],
    ]) {
        await field.fill(address);
        await send.click();
        await expect(error).toHaveText(message);
        await expect(field).toHaveValue(address);
        await expect(field).toBeFocused();
    }
    await sheet(page).getByRole("button", { name: "Request my school" }).click();
    await expect(sheet(page)).toContainText("Thanks, we'll look into it.");
    // "No school email?" goes back to the address, with Done or Android Back.
    for (const back of [() => sheet(page).getByRole("button", { name: "Done" }).click(), () => page.goBack()]) {
        await sheet(page).getByRole("button", { name: "Don't have a school email?" }).click();
        await expect(sheet(page).getByRole("heading", { name: "No school email?" })).toBeVisible();
        await back();
        await expect(field).toHaveValue("maya@unlisted.org");
    }
    await page.goBack();
    await expect(sheet(page)).toHaveCount(0);
    await expect(verifyRow(page)).toBeFocused();
});

test("a code already out resumes; after 45 s Didn't get it? offers another; an address in use stays generic", async ({ page }) => {
    await page.clock.install();
    await openProfile(page, "schoolemail=pending");
    await settingsRow(page).click();
    await expect(sheet(page)).toContainText("We sent a 6-digit code to j***@westview.edu.");
    await page.clock.runFor(46_000);
    const help = sheet(page).locator("[data-help]");
    await expect(help).toContainText("Some schools block email from outside the school.");
    await page.clock.runFor(16_000);
    await help.getByRole("button", { name: "Resend code", exact: true }).click();
    await page.clock.runFor(1_000);
    await expect(help).toBeHidden();
    await sheet(page).getByRole("button", { name: "Change email" }).click();
    await sheet(page).getByRole("textbox", { name: "School email" }).fill("taken@lincolnhs.org");
    await sheet(page).getByRole("button", { name: "Send code" }).click();
    await page.clock.runFor(1_000);
    await enterCode(page, "000000");
    await page.clock.runFor(1_000);
    await expect(sheet(page).getByRole("alert")).toHaveText("That code expired. Send a new one.");
    await enterCode(page, CODE);
    await page.clock.runFor(1_000);
    await expect(sheet(page).getByRole("alert")).toHaveText("We couldn't verify this email. Contact support for help.");
});

test("an account the server refuses sees it once, then no entry point", async ({ page }) => {
    for (const mode of ["ineligible", "gone"]) {
        await openProfile(page, `schoolemail=${mode}`);
        await verifyRow(page).click();
        await expect(sheet(page)).toContainText("School email verification isn't available right now.");
        await sheet(page).getByRole("button", { name: "Close" }).click();
        await expect(verifyRow(page)).toHaveCount(0);
        await expect(settingsRow(page)).toHaveCount(0);
    }
    // Switched off in /config: never shown.
    await openProfile(page, "x=1");
    await expect(verifyRow(page).or(settingsRow(page))).toHaveCount(0);
});

test("signing out while a code is being checked closes the sheet, and the late answer draws nothing", async ({ page }) => {
    await openProfile(page, "schoolemail=1&schoolemailhold=1");
    await sendCode(page);
    await enterCode(page, CODE);
    await expect.poll(async () => (await calls(page)).at(-1).route).toMatch(/verify$/);
    await page.evaluate(() => window.dispatchEvent(new CustomEvent("valid:session-expired")));
    await expect(sheet(page)).toHaveCount(0);
    await expect(verifyRow(page)).toHaveCount(0);
    await page.evaluate(() => window.__validSchoolEmailDemo.release());
    await page.waitForTimeout(300);
    await expect(sheet(page)).toHaveCount(0);
    await expect(badge(page)).toHaveCount(0);
});
