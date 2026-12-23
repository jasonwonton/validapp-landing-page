import { expect, test } from "@playwright/test";
import { modulePath } from "./fixtures/app-modules.js";

async function openEditor(page, query = "", chat = true) {
    await page.goto("/app/?demo=1&signin=1&recap=off&tab=feed&foryou=1" + query);
    await page.evaluate(async ({ path, chat }) => {
        const { DemoAPI } = await import(path);
        const config = DemoAPI.prototype.getConfig;
        DemoAPI.prototype.getConfig = async function (...args) {
            return { ...await config.apply(this, args), enable_web_for_you: true, for_you_enabled: true,
                for_you_saves_enabled: true, for_you_tiktok_import_enabled: true, for_you_chat_enabled: chat };
        };
    }, { path: modulePath("demo-api.js"), chat });
    await page.getByRole("button", { name: /^sign in$/i }).first().click();
    await page.locator(".fy-layer [data-fy-header-profile]").click();
    await page.locator(".fy-profile-screen:not(.hidden) [data-fy-edit-profile]").click();
    const editor = page.locator("[data-for-you-edit]");
    await expect(editor).toBeVisible();
    return editor;
}

const requests = page => page.evaluate(() => window.__validForYou.debug().requests);
const writes = async page => (await requests(page)).filter(r => r.method === "PUT" && r.path.includes("/posting-identities/"));

test("For You comment and message controls apply only to this profile and preserve unsaved fields", async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 568 });
    const editor = await openEditor(page);
    await editor.getByPlaceholder("Add a bio").fill("draft only");
    await editor.getByRole("button", { name: /Who can comment/ }).click({ timeout: 2500 });
    const comments = page.getByRole("dialog", { name: "Who can comment" });
    await expect(comments.getByRole("button", { pressed: true })).toContainText("Everyone");
    await comments.getByRole("button", { name: /Friends only/ }).click();
    await expect(comments.getByRole("button", { name: /Friends only/ })).toBeEnabled();
    await comments.getByRole("button", { name: "Back", exact: true }).click();
    await expect(editor.getByRole("button", { name: /Who can comment/ })).toContainText("Friends only");
    await editor.getByRole("button", { name: /No one can message/ }).click();
    await expect(editor.getByRole("button", { name: /No one can message/ })).toBeEnabled();
    await expect(editor.getByPlaceholder("Add a bio")).toHaveValue("draft only");
    await editor.getByRole("button", { name: "Cancel" }).click();
    const edits = await writes(page);
    expect(edits.map(r => r.body)).toEqual([{ comments_from: "friends" }, { messages_from: "nobody" }]);
    expect(edits[1].path).toBe(edits[0].path + "/messages");
});

test("blocked words keep server limits, reject duplicates, and allow removal without a bio save", async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 568 });
    const editor = await openEditor(page);
    await editor.getByRole("button", { name: /Blocked words/ }).click({ timeout: 2500 });
    const detail = page.getByRole("dialog", { name: "Blocked words" });
    const field = detail.getByPlaceholder("Add a word or phrase");
    const add = detail.getByRole("button", { name: "Add", exact: true });
    await field.fill("x".repeat(41));
    await expect(add).toBeDisabled();
    await field.fill("  test  phrase  ");
    await field.press("Enter");
    await expect(detail.getByText("1 of 50")).toBeVisible();
    expect(await detail.locator(".fy-setup-scroll").evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
    await field.fill("TEST PHRASE");
    await expect(add).toBeDisabled();
    await detail.getByRole("button", { name: "Remove test phrase" }).click();
    await expect(detail.getByText("0 of 50")).toBeVisible();
    expect((await writes(page)).map(r => r.body)).toEqual([{ words: ["test phrase"] }, { words: [] }]);
});

test("older server omits blocked words and chat off skips the messages request", async ({ page }) => {
    const editor = await openEditor(page, "&fyprivacy=old", false);
    await expect(editor.getByRole("button", { name: /Who can comment/ })).toBeVisible({ timeout: 2500 });
    await expect.poll(async () => (await requests(page)).some(r => r.path.endsWith("/blocked-words"))).toBe(true);
    await expect(editor.getByRole("switch", { name: /Suggest/ })).toBeEnabled();
    await expect(editor.getByText("Messages")).toHaveCount(0);
    await expect(editor.getByText("Blocked words")).toHaveCount(0);
    expect((await requests(page)).some(r => r.path.endsWith("/messages"))).toBe(false);
});

test("lost message confirmation reads back and a refused blocked word keeps the draft", async ({ page }) => {
    const editor = await openEditor(page, "&fyprivacy=lost");
    const nobody = editor.getByRole("button", { name: /No one can message/ });
    await nobody.click();
    await expect(nobody).toBeEnabled();
    await expect(nobody).toHaveAttribute("aria-pressed", "true");
    expect((await requests(page)).filter(r => r.method === "GET" && r.path.endsWith("/messages"))).toHaveLength(2);
    await editor.locator("[data-words]").click();
    const field = page.getByPlaceholder("Add a word or phrase");
    await field.fill("draft");
    await field.press("Enter");
    await expect(page.getByText("Couldn’t save your blocked words. Try again.")).toBeVisible();
    await expect(field).toHaveValue("draft");
    await expect(page.getByText("0 of 50")).toBeVisible();
});

test("lost privacy replies read back the same profile without replaying writes", async ({page}) => {
    const editor = await openEditor(page, "&fyprivacy=lostedit");
    const privacy = editor.getByRole("switch", {name:"Private profile"});
    await privacy.check();
    await expect(privacy).toBeEnabled();
    await expect(privacy).toBeChecked({timeout: 2000});
    const lists = editor.getByRole("switch",{name:"Show followers and following"});
    await lists.uncheck();
    await expect(lists).toBeEnabled();
    await expect(lists).not.toBeChecked();
    await editor.getByRole("button", {name:/Who can comment/}).click();
    const comments = page.getByRole("dialog", { name: "Who can comment" });
    await comments.getByRole("button", { name: /Friends only/ }).click();
    await expect(comments.getByRole("button", { name: /Friends only/ })).toBeEnabled();
    await expect(comments.getByRole("button", { pressed: true })).toContainText("Friends only");
    expect((await writes(page)).map(r => r.body)).toEqual([{is_private:true}, {show_follow_lists:false}, {comments_from:"friends"}]);
});

const wordCalls = async page => (await requests(page)).filter(r => r.path.endsWith("/blocked-words"));
async function openWords(page, editor) {
    await editor.locator("[data-words]").click();
    return page.getByRole("dialog", { name: "Blocked words" });
}

// Keep the demo server's actual per-profile list. Drop the reply after the
// replacement commits, or refuse it before a write, like the real transport.
async function interruptWords(page, mode) {
    await page.evaluate(async ({ path, mode }) => {
        const { forYouSetupAPI } = await import(path);
        const api = await forYouSetupAPI();
        const { setBlockedWords, blockedWords } = api;
        api.setBlockedWords = async (...args) => {
            if (mode === "denied") throw { status: 403 };
            await setBlockedWords(...args);
            if (mode === "pause") await new Promise(resolve => { window.releaseWords = resolve; });
            throw { status: 503 };
        };
        if (mode === "offline" || mode === "pauseRead") api.blockedWords = async id => {
            api.blockedWords = blockedWords;
            if (mode === "offline") throw { status: 0 };
            const result = await blockedWords(id);
            await new Promise(resolve => { window.releaseWords = resolve; });
            return result;
        };
    }, { path: modulePath("for-you/profile-gate.js"), mode });
}

for (const colorScheme of ["light", "dark"]) {
    test("lost blocked word add and removal persist after reopening in " + colorScheme, async ({ page }, info) => {
        await page.setViewportSize(colorScheme === "light" ? { width: 320, height: 568 } : { width: 390, height: 844 });
        await page.emulateMedia({ colorScheme });
        const editor = await openEditor(page);
        const detail = await openWords(page, editor);
        await interruptWords(page, "lost");
        const field = detail.getByPlaceholder("Add a word or phrase");
        await field.fill("  spoiler   alert ");
        await field.press("Enter");
        const remove = detail.getByRole("button", { name: "Remove spoiler alert" });
        await expect(remove).toBeEnabled({ timeout: 2000 });
        await expect(field).toHaveValue("");
        await page.screenshot({ path: info.outputPath("words-" + colorScheme + ".png"), scale: "css" });
        const reopen = async () => {
            await detail.getByRole("button", { name: "Back" }).click();
            await editor.getByRole("button", { name: "Cancel" }).click();
            await page.locator(".fy-profile-screen:not(.hidden) [data-fy-edit-profile]").click();
            await openWords(page, editor);
        };
        await reopen();
        await remove.click();
        await expect(detail.getByText("0 of 50")).toBeVisible({ timeout: 2000 });
        await reopen();
        await expect(detail.getByText("0 of 50")).toBeVisible();
        const calls = await wordCalls(page);
        expect(new Set(calls.map(r => r.path)).size).toBe(1);
        expect(calls.map(r => r.method)).toEqual(["GET", "PUT", "GET", "GET", "PUT", "GET", "GET"]);
    });
}

test("an unconfirmed blocked list must reload before another edit can replace it", async ({ page }) => {
    const editor = await openEditor(page);
    const detail = await openWords(page, editor);
    await interruptWords(page, "offline");
    const field = detail.getByPlaceholder("Add a word or phrase");
    await field.fill("first");
    await field.press("Enter");
    await expect(detail.getByText("Couldn't confirm this setting. Try again.")).toBeVisible({ timeout: 2000 });
    await expect(field).toHaveCount(0);
    await detail.getByRole("button", { name: "Try again" }).click();
    await expect(detail.getByRole("button", { name: "Remove first" })).toBeEnabled();
    await expect(field).toHaveValue("");
    await field.fill("second");
    await field.press("Enter");
    await expect(detail.getByText("2 of 50")).toBeVisible();
    expect((await writes(page)).map(r => r.body)).toEqual([{ words: ["first"] }, { words: ["first", "second"] }]);
});

test("blocked words stay with the edited profile, and a denial keeps the draft without a read", async ({ page }) => {
    const editor = await openEditor(page, "&fysetup=two");
    const detail = await openWords(page, editor);
    const field = detail.getByPlaceholder("Add a word or phrase");
    await field.fill("first profile");
    await field.press("Enter");
    await expect(detail.getByText("1 of 50")).toBeVisible();
    await field.fill("private draft");
    await detail.getByRole("button", { name: "Back" }).click();
    await editor.getByRole("button", { name: "Cancel" }).click();
    await page.getByRole("button", { name: "For You, @jules.fy" }).click();
    await page.getByRole("button", { name: "Edit @jules.plays" }).click();
    await openWords(page, editor);
    await expect(detail.getByText("0 of 50")).toBeVisible();
    await expect(field).toHaveValue("");
    await interruptWords(page, "denied");
    await field.fill("second profile");
    await field.press("Enter");
    await expect(detail.getByText("Couldn’t save your blocked words. Try again.")).toBeVisible();
    await expect(field).toHaveValue("second profile");
    const calls = await wordCalls(page);
    expect(calls.map(r => r.method)).toEqual(["GET", "PUT", "GET"]);
    expect(calls[0].path).not.toBe(calls[2].path);
});

for (const [mode, expected] of [["pause", ["GET", "PUT"]], ["pauseRead", ["GET", "PUT", "GET"]]]) {
    test("account reset discards a late blocked word " + (mode === "pause" ? "save" : "read-back"), async ({ page }) => {
        const editor = await openEditor(page);
        const detail = await openWords(page, editor);
        await interruptWords(page, mode);
        const field = detail.getByPlaceholder("Add a word or phrase");
        await field.fill("private");
        await field.press("Enter");
        await page.waitForFunction(() => !!window.releaseWords);
        await page.evaluate(() => {
            window.__validForYou.reset();
            window.releaseWords();
        });
        await expect(detail).toHaveCount(0);
        await expect(editor).toHaveCount(0);
        expect((await wordCalls(page)).map(r => r.method)).toEqual(expected);
    });
}
