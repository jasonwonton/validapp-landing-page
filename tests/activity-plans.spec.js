import { test, expect } from "@playwright/test";
import { modulePath, moduleRoute, moduleText, withExports } from "./fixtures/app-modules.js";

const plans = page => page.locator("#plansScreen");
const inbox = page => page.getByRole("dialog", { name:"Notifications" });
const calls = page => page.evaluate(() => window.planCalls);

async function openNotification(page, { destination = { plan_id:"invite" }, enabled = true, result = "" } = {}) {
    // Replace a single demo destination. The signed-in app owns rendering,
    // navigation, session checks and requests as usual.
    const fixture = moduleText("activity/demo.js").replace(/route:\s*"mystery"/,
        '"route":"plan",' + JSON.stringify(destination).slice(1,-1));
    await page.route(moduleRoute("activity/demo.js"), route => route.fulfill({contentType:"text/javascript", body:fixture}));
    const api = moduleText("demo-api.js") + withExports("demo-api.js", ["DemoAPI"], `
        const originalRequest = DemoAPI.prototype.request;
        window.planCalls = [];
        DemoAPI.prototype.request = async function(path, options = {}) {
            window.viewerAPI = this;
            if (!path.includes("/plan")) return originalRequest.call(this,path,options);
            window.planCalls.push([options.method || "GET",path]);
            const response = await originalRequest.call(this,path,options);
            const result = ${JSON.stringify(result)};
            if (result === "denied") throw Object.assign(new Error("Blocked by Maya"),{status:403});
            if (result === "mismatch") return {...response,id:"movie"};
            if (result === "pause") await new Promise(resolve => window.releasePlan = resolve);
            return response;
        };`);
    await page.route(moduleRoute("demo-api.js"), route => route.fulfill({contentType:"text/javascript", body:api}));
    await page.goto("/app/?demo=1&signin=1&recap=off&hangouts=" + Number(enabled));
    await page.getByRole("button",{ name:/^sign in$/i }).click();
    await page.getByRole("button",{ name:"Chats",exact:true }).click();
    await page.locator("[data-open-notifications]").click();
    await inbox(page).locator("[data-activity-row]").filter({hasText:"Something new happened"}).click();
}

const read = ["GET","/users/demo-user/plans/invite"];
for (const theme of ["light","dark"]) test("pending plan opens from Activity without claiming a link, " + theme, async ({page}, info) => {
    await page.emulateMedia({colorScheme:theme});
    await openNotification(page);
    await expect(plans(page).getByText("Get boba")).toBeVisible({timeout:3000});
    await expect(inbox(page)).toBeHidden();
    expect(await calls(page)).toEqual([read]);
    await page.screenshot({scale:"css",animations:"disabled",path:info.outputPath("plan-" + theme + ".png")});
    await plans(page).getByRole("button",{name:"I'm in"}).click();
    await expect(page.locator(".chat-room-screen")).toBeVisible();
    expect(await calls(page)).toEqual([read,["POST",read[1]+"/accept"]]);
});

for (const result of ["denied","mismatch"]) test("unavailable Activity plan stays private: "+result, async ({page}) => {
    await openNotification(page,{result});
    await expect(plans(page)).toContainText("This plan isn't available",{timeout:3000});
    await expect(plans(page)).not.toContainText(/Maya|boba/);
    await plans(page).getByRole("button",{name:"Done"}).click();
    await expect(inbox(page)).toBeVisible();
    expect(await calls(page)).toEqual([read]);
});

test("a chat destination still takes priority with Plans off", async ({page}) => {
    await openNotification(page,{destination:{plan_id:"invite",chat_id:"chat-noah"},enabled:false});
    await expect(page.locator(".chat-room-title strong")).toContainText("Noah");
    expect(await calls(page)).toEqual([]);
});

test("Plans off leaves the pending row in Activity", async ({page}) => {
    await openNotification(page,{enabled:false});
    await expect(inbox(page)).toBeVisible();
    await expect(plans(page)).toHaveCount(0);
    expect(await calls(page)).toEqual([]);
});

test("a late plan read cannot show an invite after session replacement", async ({page}) => {
    await openNotification(page,{result:"pause"});
    await page.waitForFunction(() => !!window.releasePlan, null,{timeout:3000});
    await page.evaluate(() => {
        window.viewerAPI.sessionRevision = 2;
        window.releasePlan();
    });
    await expect(plans(page)).toHaveCount(0,{timeout:2000});
    expect(await calls(page)).toEqual([read]);
});

test("switching accounts during the cold import cancels the plan lookup", async ({page}) => {
    let unblock;
    const cold = new Promise(resolve => { unblock = resolve; });
    const requested = page.waitForRequest(moduleRoute("plans/index.js"), {timeout:6000});
    await page.route(moduleRoute("plans/index.js"), async route => {
        await cold;
        await route.continue();
    });
    try {
        await openNotification(page);
        await requested;
        await page.evaluate(() => window.viewerAPI.user = {id:"another-user"});
    } finally {
        unblock();
    }
    await page.evaluate(async path => { await import(path); },modulePath("plans/index.js"));
    await expect(inbox(page)).toBeVisible();
    await expect(plans(page)).toHaveCount(0);
    expect(await calls(page)).toEqual([]);
});

for (const leave of [true, false]) test("delayed follow request from Notifications, leave = " + leave, async ({ page }) => {
    const fixture = moduleText("activity/demo.js").replace(/route:\s*"mystery"/,
        'route:"for_you_follow_requests",identity_id:"d4000000-0000-4000-8000-000000000001"');
    await page.route(moduleRoute("activity/demo.js"), route => route.fulfill({ contentType: "text/javascript", body: fixture }));
    await page.goto("/app/?demo=1&signin=1&recap=off&fychat=1&foryou=1&fysetup=private");
    await page.getByRole("button", { name: /^sign in$/i }).first().click();
    await page.getByRole("button", { name: "Chats", exact: true }).click();
    await page.locator("[data-open-notifications]").click();
    await page.evaluate(async path => {
        const host = (await import(path)).forYouScreens();
        const original = host.api.raw;
        host.api.raw = async (...args) => {
            const response = await original(...args);
            if (args[0].endsWith("/posting-identities")) await new Promise(resolve => { window.finishLookup = resolve; });
            return response;
        };
        const open = window.__validForYou.openDestination;
        window.__validForYou.openDestination = (...args) => open(...args).finally(() => { window.finishedRoute = true; });
    }, modulePath("for-you/profile-gate.js"));
    await inbox(page).locator("[data-activity-row]").filter({ hasText: "Something new happened" }).click();
    await page.waitForFunction(() => !!window.finishLookup, null, { timeout: 3000 });
    if (leave) await inbox(page).locator("[data-activity-action=close]").click();
    await page.evaluate(() => finishLookup());
    await expect.poll(() => page.evaluate(() => !!window.finishedRoute || !!document.querySelector(".fy-requests-screen:not(.hidden)"))).toBe(true);
    const sheet = page.locator(".fy-requests-screen:not(.hidden)");
    if (leave) return expect(sheet).toHaveCount(0, { timeout: 900 });
    const approve = sheet.locator("[data-requests-approve]");
    await expect(approve.first()).toBeVisible();
    const count = await approve.count();
    await approve.first().click();
    await expect(sheet).toBeVisible();
    await expect(approve).toHaveCount(count - 1);
});
