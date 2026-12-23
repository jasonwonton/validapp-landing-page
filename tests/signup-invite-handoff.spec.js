import { test, expect } from "@playwright/test";

test.use({ serviceWorkers: "block", viewport: { width: 320, height: 640 } });

async function inviteSignup(page, invite, { deny = false, missingPasskeys = false } = {}) {
    await page.addInitScript(({ deny, missingPasskeys }) => {
        const ua = missingPasskeys ? "Mozilla/5.0 (Linux; Android 13) Mobile" : "Android; wv) Chrome/110 Instagram";
        Object.defineProperty(navigator, "userAgent", { value: ua });
        if (missingPasskeys) Object.defineProperty(window, "PublicKeyCredential", { value: undefined });
        window.copies = [];
        Object.defineProperty(navigator, "clipboard", { value: { writeText: async text => {
            if (deny) throw new Error("Denied");
            window.copies.push(text);
        } } });
    }, { deny, missingPasskeys });
    await page.route("**/api/v1/**", route => route.fulfill({ status: 401,
        headers: { "WWW-Authenticate": "Bearer" }, json: { detail: "Authentication required" } }));
    await page.goto("/app/?signup=1&invite=" + encodeURIComponent(invite) + "&phone=private#unrelated");
    const dialog = page.locator("#signupDialog");
    await dialog.locator('[data-signup-age="16"]').click();
    await dialog.getByRole("button", { name: "Get Started!" }).click();
    await expect(page.locator("#signupStatus")).toContainText("Chrome");
    expect(page.url()).not.toContain("invite=");
}

for (const missingPasskeys of [false, true]) for (const theme of ["light", "dark"]) {
    const source = missingPasskeys ? "a browser without passkeys" : "an embedded browser";
    test("Android invite from " + source + " reaches a fresh Chrome tab in " + theme, async ({ page, context }, info) => {
        await page.emulateMedia({ colorScheme: theme });
        await inviteSignup(page, "demo_invite_888", { missingPasskeys });
        const copy = page.getByRole("button", { name: "Copy invite link" });
        await expect(copy).toBeVisible({timeout:2500});
        await expect(page.locator("#signupBrowserHelp")).toBeHidden();
        await expect(page.locator("#signupBrowserHelp")).not.toHaveAttribute("href", /invite|private|unrelated/i);
        expect(await page.evaluate(() => window.copies)).toEqual([]);
        expect(await page.content()).not.toContain("demo_invite_888");
        await copy.scrollIntoViewIfNeeded();
        await expect(copy).toBeInViewport();
        await page.screenshot({ path:info.outputPath("invite-handoff-" + theme + ".png"), scale:"css", animations:"disabled" });
        await copy.click();
        await expect(page.locator("#signupStatus")).toContainText("Paste");
        const [copied] = await page.evaluate(() => window.copies);
        expect(copied).toBe("https://validapp.lol/app/?signup=1&invite=demo_invite_888");
        const chrome = await context.newPage();
        await chrome.route("**/api/v1/**", route => route.fulfill({ status: 401, headers: { "WWW-Authenticate": "Bearer" }, json: { detail: "Authentication required" } }));
        const target = new URL(copied);
        await chrome.goto(target.pathname + target.search);
        await expect(chrome.locator("#signupDialog")).toBeVisible();
        expect(await chrome.evaluate(() => sessionStorage.getItem("valid:invite-token"))).toBe("demo_invite_888");
        expect(chrome.url()).not.toContain("demo_invite_888");
        await chrome.close();
    });
}

for (const missingPasskeys of [false, true]) test("clipboard denial keeps the original-link fallback, missing passkeys " + missingPasskeys, async ({page}) => {
    await inviteSignup(page, "demo_invite_888", { deny:true, missingPasskeys });
    await page.getByRole("button",{name:"Copy invite link"}).click();
    await expect(page.locator("#signupStatus")).toContainText("original invite");
    expect(await page.evaluate(() => window.copies)).toEqual([]);
});

for (const invalid of ["bad/value", ""]) test("Bad or empty invite cannot export a previous invite " + JSON.stringify(invalid), async ({ page }) => {
    await page.addInitScript(() => sessionStorage.setItem("valid:invite-token", "previous_invite"));
    await inviteSignup(page, invalid);
    expect(await page.evaluate(() => sessionStorage.getItem("valid:invite-token"))).toBeNull();
    await expect(page.locator("#signupBrowserHelp")).toHaveAttribute("href", /^intent:.*signup=1/);
    await expect(page.locator("#signupBrowserHelp")).not.toHaveAttribute("href", /invite|private|bad|unrelated/i);
    await expect(page.getByRole("button",{name:"Copy invite link"})).toHaveCount(0);
});
