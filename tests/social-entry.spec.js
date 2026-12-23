import { test, expect } from "@playwright/test";
import { modulePath, moduleRoute } from "./fixtures/app-modules.js";
import { openForYouInbox } from "./fixtures/chat-accounts.js";
for (const on of [true, false]) test(`Chats honors social gates (enabled=${on})`, async ({page}) => {
    await page.setViewportSize({width:320, height:710});
    await page.goto('/app/?demo=1&signin=1&recap=off&social='+Number(on));
    await page.getByRole('button',{name:/^sign in$/i}).first().click();
    await page.getByRole('button',{name:'Chats',exact:true}).click();
    await expect(page.locator('.chat-list-screen')).toBeVisible();
    for (const id of ['plans','chat-accounts']) {
        const button = page.locator(`[data-${id}]`).first();
        if (on) await expect(button).toBeVisible();
        else await expect(button).toBeHidden();
    }
    await expect(page.locator(".chat-social")).toHaveCount(0);
});

test("a plan invitation in Chats opens the current plan", async ({page}) => {
    await page.goto('/app/?demo=1&signin=1&recap=off&hangouts=1&plancard=1');
    await page.getByRole('button',{name:/^sign in$/i}).first().click();
    await page.getByRole('button',{name:'Chats',exact:true}).click();
    await page.getByRole("button", { name:/Noah Williams/ }).first().click();
    await page.locator('[data-open-plan="movie"]').click({timeout:3000});
    await expect(page.locator("#plansScreen")).toContainText(/movie/i);
});

test("session expiration removes another account's open Hangout immediately", async ({page}) => {
    await page.goto('/app/?demo=1&signin=1&recap=off&hangouts=1');
    await page.getByRole("button", { name:/^sign in$/i }).first().click();
    await page.getByRole("button", { name:"Chats", exact:true }).click();
    await page.locator("[data-plans]").click();
    await page.locator("#plansScreen [data-plan=hangouts]").click();
    await expect(page.locator("#plansScreen")).toBeVisible();
    await page.evaluate(()=> window.dispatchEvent(new Event("valid:session-expired")));
    await expect(page.locator("#plansScreen")).toHaveCount(0, { timeout:2000 });
    await expect(page.locator("[data-plans]")).toHaveCount(0);
});

for (const [width, theme, empty] of [[390,"light",false],[320,"dark",true]]) {
    test("Hang out leads Recent without a second toolbar in " + theme, async ({page},info) => {
        await page.setViewportSize({width,height:780});
        await page.emulateMedia({colorScheme:theme});
        await page.goto("/app/?demo=1&signin=1&recap=off&tab=chats&hangouts=1&fychat=1");
        await page.evaluate(async ({path,empty}) => {
            const {DemoAPI} = await import(path);
            const config = DemoAPI.prototype.getConfig;
            DemoAPI.prototype.getConfig = async function() {
                return {...await config.call(this), plans_whos_down_enabled:false};
            };
            if (empty) DemoAPI.prototype.getChats = async () => ({items:[]});
        }, {path:modulePath("demo-api.js"),empty});
        await page.getByRole("button",{name:/^sign in$/i}).first().click();
        await expect(page.locator("[data-chat-accounts] .chat-account-dot")).toBeVisible();
        await expect(page.locator("[data-plans]")).toBeVisible();
        const friends = page.locator(".chat-recent-rail [data-open-chat]");
        if (empty) await expect(friends).toHaveCount(0);
        else await expect(friends.first()).toBeVisible();
        await page.screenshot({path:info.outputPath("circle-"+theme+".png"),animations:"disabled",scale:"css"});
        await expect(page.locator(".chat-social")).toHaveCount(0);
        const first = page.locator(".chat-recent-rail > :first-child");
        await expect(first).toHaveAccessibleName("Make a plan");
        await expect(first).toContainText("Hang out");
        await expect(page.locator(".chat-list-screen [data-plans]")).toHaveCount(1);
        await page.locator("[data-focus-chat-search]").click();
        await expect(first).toBeHidden();
        await page.locator("[data-cancel-chat-search]").click();
        await first.click();
        await expect(page.locator("#plansScreen [data-plan=compose]")).toBeVisible();
        await page.locator("#plansScreen [data-plan=hangouts]").click();
        await expect(page.locator("#plansScreen h2")).toHaveText("Hangouts");
    });
}

test("Chats swaps the leading circle on live plan gate changes without duplicate actions", async ({page}) => {
    await page.goto("/app/?demo=1&signin=1&recap=off&tab=chats&social=1");
    await page.getByRole("button",{name:/^sign in$/i}).first().click();
    const update = flags => page.evaluate(async ({path,flags}) => {
        Object.assign((await import(path)).forYouConfig(), flags);
        dispatchEvent(new Event("valid:config-refreshed"));
    }, {path:modulePath("for-you/profile-gate.js"),flags});
    const rail = page.locator(".chat-recent-rail");
    const first = rail.locator(":scope > :first-child");
    await expect(first).toHaveAccessibleName("Who's down?");
    await expect(rail.locator("[data-plans]")).toHaveCount(0);
    await expect(page.locator(".chat-plans-link")).toBeVisible();
    await update({plans_whos_down_enabled:false});
    await expect(first).toHaveAccessibleName("Make a plan");
    await expect(page.locator(".chat-plans-link")).toBeHidden();
    await update({plans_enabled:false});
    await expect(rail.locator("[data-open-chat]").first()).toBeVisible();
    await expect(page.locator("[data-down],[data-plans]")).toHaveCount(0);
    await update({plans_enabled:true});
    await expect(first).toHaveAccessibleName("Make a plan");
    await expect(page.locator("[data-plans]")).toHaveCount(1);
});

for (const target of ["For You", "search", "main Chats after switching back"]) test("a delayed Recent circle cannot cover " + target + " and works on return", async ({page}) => {
    const switching = target !== "search";
    await page.goto("/app/?demo=1&signin=1&recap=off&tab=chats&social=1&fysetup=two");
    await page.evaluate(async ({path,switching}) => {
        const {DemoAPI} = await import(path);
        const config = DemoAPI.prototype.getConfig;
        DemoAPI.prototype.getConfig = async function() {
            return {...await config.call(this), plans_whos_down_enabled:!switching, enable_web_mementos:false};
        };
    }, {path:modulePath("demo-api.js"),switching});
    await page.getByRole("button",{name:/^sign in$/i}).first().click();
    const circle = page.locator(switching ? ".chat-recent-rail [data-plans]" : "[data-down=start]");
    await expect(circle).toBeVisible();
    let release;
    const cold = new Promise(resolve => { release = resolve; });
    await page.route(moduleRoute("plans/index.js"), async route => {
        await cold;
        await route.continue();
    });
    const accounts = page.locator(".fy-dm [data-dm-accounts]");
    const cancel = page.locator("[data-cancel-chat-search]");
    async function backToMain() {
        await accounts.click();
        await page.locator("[data-switcher-main]").click();
        await expect(accounts).toHaveCount(0);
    }
    try {
        const requested = page.waitForRequest(moduleRoute("plans/index.js"), {timeout:6000});
        await circle.click();
        await requested;
        if (switching) await openForYouInbox(page);
        else await page.locator("[data-focus-chat-search]").click();
        await expect(switching ? accounts : cancel).toBeVisible();
        if (target.startsWith("main")) await backToMain();
    } finally { release(); }
    await page.evaluate(async path => { await import(path); },modulePath("plans/index.js"));
    await page.waitForLoadState("networkidle");
    await expect(page.locator("#plansScreen")).toHaveCount(0,{timeout:1200});
    if (target === "For You") await backToMain();
    if (target === "search") await cancel.click();
    await circle.click();
    await expect(page.locator("#plansScreen h2")).toHaveText(switching ? "Plans" : "Who's down?");
});
