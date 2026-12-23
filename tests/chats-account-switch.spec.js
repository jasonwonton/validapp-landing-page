import { expect, test } from "@playwright/test";
import { modulePath } from "./fixtures/app-modules.js";

const main = page => page.locator(".chat-page-header [data-chat-accounts]");
const sheet = page => page.locator("dialog[data-for-you-switcher][open]");
const inbox = page => page.locator(".fy-dm:not(.hidden)");
const heading = page => inbox(page).locator("[data-dm-accounts]");
const pick = (page, who) => sheet(page).locator("[data-switcher-use]").filter({ hasText: who }).click();
const snapshot = page => page.evaluate(() => window.__validForYou.debug());
const serverChoice = page => page.evaluate(async path => {
    const gate = await import(path);
    return (await (await gate.forYouSetupAPI()).selection()).identity_id;
}, modulePath("for-you/profile-gate.js"));
const other = "d4000000-0000-4000-8000-000000000021";

async function start(page, width = 320, theme = "light", query = "social=1&fysetup=two") {
    await page.setViewportSize({ width, height: width === 320 ? 568 : 844 });
    await page.emulateMedia({ colorScheme: theme });
    await page.goto("/app/?demo=1&signin=1&recap=off&tab=chats&" + query);
    await page.getByRole("button", {name: /^sign in$/i}).first().click();
    await expect(page.locator(".chat-page-header").first()).toBeVisible();
}
async function openAccounts(page) {
    await expect(main(page)).toBeVisible({timeout: 2400});
    await main(page).click();
    await expect(sheet(page)).toBeVisible();
}

for (const [width, theme] of [[320, "light"], [390, "dark"]]) test("switch inbox and send as the visible account in " + theme, async ({page}, info) => {
    await start(page, width, theme);
    await openAccounts(page);
    await expect(sheet(page).locator("[data-switcher-main]")).toHaveAttribute("aria-pressed","true");
    await expect(sheet(page).locator("[data-switcher-use]")).toHaveCount(2);
    await expect(sheet(page).locator("[data-switcher-edit]")).toHaveCount(0);
    await expect(sheet(page).locator(".fy-unread-count").first()).toBeVisible();
    await page.screenshot({path:info.outputPath("account-list-"+theme+".png"),scale:"css",animations:"disabled"});
    await pick(page, "@jules.plays");
    await expect(heading(page)).toContainText("@jules.plays");
    await expect(inbox(page).locator(".dm-row").first()).toBeVisible();
    expect((await snapshot(page)).selection.identity_id).toBe(other);
    await page.screenshot({path:info.outputPath("account-inbox-"+theme+".png"),scale:"css",animations:"disabled"});
    await inbox(page).locator(".dm-row").first().click();
    await expect(inbox(page).locator("header")).toContainText("As @jules.plays");
    await inbox(page).locator("textarea").fill("Nice drawing!");
    await inbox(page).getByRole("button", {name:"Send",exact:true}).click();
    const sent = async () => (await snapshot(page)).requests.filter(r => r.method === "POST" && r.path.endsWith("/messages"));
    await expect.poll(async () => (await sent()).map(r => r.body.identity_id)).toEqual([other]);
    await inbox(page).locator("[data-dm-back]").click();
    await heading(page).click();
    await expect(sheet(page).locator('[data-switcher-use="'+other+'"]')).toHaveAttribute("aria-pressed","true");
    await sheet(page).locator("[data-switcher-main]").click();
    await expect(inbox(page)).toHaveCount(0);
    await expect(main(page)).toBeVisible();
    expect((await snapshot(page)).selection.identity_id).toBe(other);
    await page.locator("[data-fy-inbox]").click();
    await expect(heading(page)).toContainText("@jules.plays");
});

test("changing profiles from the inbox replaces its actor and Back returns to main Chats", async ({page}) => {
    await start(page);
    await page.locator("[data-fy-inbox]").click();
    await expect(heading(page)).toBeVisible({timeout: 1800});
    await heading(page).click();
    await pick(page, "@jules.plays");
    await expect(heading(page)).toContainText("@jules.plays");
    await expect(inbox(page).locator(".dm-row").first()).toBeVisible();
    await expect(inbox(page)).toHaveCount(1);
    await page.goBack();
    await expect(inbox(page)).toHaveCount(0);
    await expect(main(page)).toBeVisible();
});

test("cancelling the picker leaves the current profile untouched", async ({page}) => {
    await start(page);
    await openAccounts(page);
    const before = (await snapshot(page)).selection.identity_id;
    await sheet(page).getByRole("button", {name:"Done"}).click();
    await expect(sheet(page)).toHaveCount(0);
    await expect(inbox(page)).toHaveCount(0);
    expect((await snapshot(page)).selection.identity_id).toBe(before);
});

test("no entry point when the messaging gate is off", async ({page}) => {
    await start(page,320,"light","foryou=1&fysetup=two");
    await expect(page.locator("[data-fy-inbox]")).toBeHidden();
    await expect(main(page)).toBeHidden();
    await expect(page.locator(".chat-page-header h1")).toHaveText("Chats");
});

async function intercept(page, mode) {
    await page.evaluate(async ({path, mode, other}) => {
        const gate = await import(path);
        const setup = await gate.forYouSetupAPI();
        const api = gate.forYouScreens().getAPI();
        const original = setup.select;
        window.changes = [];
        addEventListener(gate.PROFILES_CHANGED, () => window.changes.push(true));
        if (mode === "elsewhere") return void await original(other);
        if (mode === "long") {
            const profiles = setup.profiles;
            setup.profiles = async () => {
                const rows = await profiles();
                (rows.identities || rows)[0].username = "a_really_long_profile_here";
                return rows;
            };
        }
        setup.select = async id => {
            if (mode === "denied") throw new Error();
            const answer = await original(id);
            if (mode === "lost") throw new Error();
            if (mode === "session") api.sessionRevision = 42;
            if (mode === "hold" && id === other) await new Promise(resolve => window.releaseChoice = resolve);
            return answer;
        };
    }, {mode,other,path:modulePath("for-you/profile-gate.js")});
}

test("an explicit pick from main restores this profile even if another device switched", async ({page}) => {
    await start(page);
    await expect(main(page)).toBeVisible();
    const original = (await snapshot(page)).selection.identity_id;
    await intercept(page,"elsewhere");
    expect(await serverChoice(page)).toBe(other);
    await openAccounts(page);
    await pick(page,"@jules.fy");
    await expect(heading(page)).toContainText("@jules.fy");
    expect(await serverChoice(page)).toBe(original);
    expect((await snapshot(page)).selection.identity_id).toEqual(original);
});

test("a rejected selection keeps the previous inbox and a retryable picker", async ({page}) => {
    await start(page);
    await page.locator("[data-fy-inbox]").click();
    await heading(page).click();
    await intercept(page, "denied");
    await pick(page,"@jules.plays");
    await expect(sheet(page)).toContainText("Couldn’t switch profiles.",{timeout:1500});
    await sheet(page).locator("[data-switcher=done]").click();
    await expect(heading(page)).toContainText("@jules.fy",{timeout:1500});
});

test("a committed selection with a lost response opens the correct inbox once", async ({page}) => {
    await start(page);
    await openAccounts(page);
    await intercept(page,"lost");
    await pick(page,"@jules.plays");
    await expect(heading(page)).toContainText("@jules.plays");
    expect(await page.evaluate(()=>window.changes.length)).toBe(1);
});

test("an old session cannot publish a choice after re-login", async ({page}) => {
    await start(page);
    await openAccounts(page);
    await intercept(page,"session");
    await pick(page,"@jules.plays");
    await expect(sheet(page)).toHaveCount(0,{timeout:1500});
    expect(await page.evaluate(()=>window.changes.length)).toBe(0);
    await expect(inbox(page)).toHaveCount(0);
});

test("a dismissed selection arriving after the next one cannot replace it", async ({page}) => {
    await start(page,320,"light","social=1&fysetup=five");
    await openAccounts(page);
    await intercept(page,"hold");
    await pick(page,"@jules.plays");
    await page.waitForFunction(()=>!!window.releaseChoice);
    await page.keyboard.press("Escape");
    await expect(sheet(page)).toHaveCount(0);
    await openAccounts(page);
    await pick(page,"@jules.cooks");
    await expect(heading(page)).toContainText("@jules.cooks");
    const count = await page.evaluate(()=>window.changes.length);
    await page.evaluate(async ()=>{ window.releaseChoice(); await new Promise(requestAnimationFrame); });
    expect(await page.evaluate(()=>window.changes.length)).toBe(count);
    await expect(heading(page)).toContainText("@jules.cooks");
});

test("main handle and five profiles fit at 320px", async ({page},info) => {
    await start(page,320,"dark","social=1&fysetup=five");
    await expect(main(page)).toHaveText("@jules",{timeout:1800});
    await intercept(page,"long");
    await openAccounts(page);
    await expect(sheet(page).locator("[data-switcher-main]")).toContainText("@jules");
    await expect(sheet(page).locator("[data-switcher-use]")).toHaveCount(5);
    await expect(sheet(page).locator(".fy-unread-count").first()).toBeVisible();
    expect(await sheet(page).evaluate(el => el.scrollWidth <= el.clientWidth)).toBeTruthy();
    await page.screenshot({path:info.outputPath("account-five-dark.png"),scale:"css",animations:"disabled"});
    await pick(page,"@jules.reads");
    await expect(heading(page)).toContainText("@jules.reads");
});

test("turning off messages closes a pending picker without reopening the inbox", async ({page}) => {
    await start(page);
    await openAccounts(page);
    await intercept(page,"hold");
    await pick(page,"@jules.plays");
    await page.waitForFunction(()=>!!window.releaseChoice);
    await page.evaluate(async path => {
        const gate = await import(path);
        gate.forYouConfig().for_you_chat_enabled = false;
        dispatchEvent(new Event("valid:config-refreshed"));
    }, modulePath("for-you/profile-gate.js"));
    await expect(sheet(page)).toHaveCount(0);
    await page.evaluate(()=>window.releaseChoice());
    await expect.poll(async ()=>(await snapshot(page)).selection.identity_id).toBe(other);
    await expect(inbox(page)).toHaveCount(0);
});

test("a profile change on another surface closes an open picker", async ({page}) => {
    await start(page);
    await openAccounts(page);
    await page.evaluate(async ({path,other}) => {
        const gate = await import(path);
        gate.profilesChanged({selection:await (await gate.forYouSetupAPI()).select(other)});
    }, {path:modulePath("for-you/profile-gate.js"),other});
    await expect(sheet(page)).toHaveCount(0);
    await expect(inbox(page)).toHaveCount(0);
    await page.locator("[data-fy-inbox]").click();
    await expect(heading(page)).toContainText("@jules.plays");
});

test("turning off only web chats dismisses accounts and their badges", async ({page}) => {
    await start(page);
    await openAccounts(page);
    await page.evaluate(async path => {
        const gate = await import(path);
        gate.forYouConfig().enable_web_chats = false;
        dispatchEvent(new Event("valid:config-refreshed"));
    }, modulePath("for-you/profile-gate.js"));
    await expect(sheet(page)).toHaveCount(0,{timeout:1400});
});

test("explicitly keeping the current inbox supersedes a dismissed pending switch", async ({page}) => {
    await start(page);
    await page.locator("[data-fy-inbox]").click();
    const original = await serverChoice(page);
    await heading(page).click();
    await intercept(page,"hold");
    await pick(page,"@jules.plays");
    await page.waitForFunction(()=>!!window.releaseChoice);
    await page.keyboard.press("Escape");
    await expect(sheet(page)).toHaveCount(0);
    await heading(page).click();
    await pick(page,"@jules.fy");
    await expect(sheet(page)).toHaveCount(0);
    await page.evaluate(async ()=>{ window.releaseChoice(); await new Promise(requestAnimationFrame); });
    expect(await serverChoice(page)).toEqual(original);
    await expect(heading(page)).toContainText("@jules.fy");
});

test("the picker identifies main Chats and its unread count", async ({page}) => {
    await start(page);
    await openAccounts(page);
    const primary = sheet(page).locator("[data-switcher-main]");
    await expect(primary).toContainText("Your chats",{timeout:1300});
    await expect(primary.locator(".fy-unread-count")).toHaveAttribute("aria-label",/^\d+ unread$/);
    await expect(sheet(page).getByRole("heading",{name:"For You profiles"})).toBeVisible();
});

test("failed profile list stays on Chats and a fresh tap can retry", async ({page}) => {
    await start(page);
    await expect(main(page)).toBeVisible();
    await page.evaluate(async path => {
        const api = await (await import(path)).forYouSetupAPI();
        const profiles = api.profiles;
        api.profiles = async () => { api.profiles = profiles; throw new Error(); };
    },modulePath("for-you/profile-gate.js"));
    await main(page).click();
    await expect(page.getByText("Couldn’t load. Try again.",{exact:true}).first()).toBeVisible({timeout:1600});
    await expect(inbox(page)).toHaveCount(0);
    await openAccounts(page);
});
