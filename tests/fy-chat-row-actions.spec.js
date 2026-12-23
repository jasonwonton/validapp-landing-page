import { expect, test } from "@playwright/test";
import { modulePath } from "./fixtures/app-modules.js";

const actor = "d4000000-0000-4000-8000-000000000001";
const dm = page => page.locator(".fy-dm");
const entry = page => dm(page).locator(".dm-entry").first();
const menu = page => entry(page).getByRole("button", { name:"More actions" });
const button = (page,name) => dm(page).getByRole("button", { name, exact:true });
const choice = (page,name) => page.locator(`dialog[open] [data-sheet-action="${name}"]`);
const confirm = page => page.locator("dialog[open] .ui-sheet-confirm");
const cancel = page => page.locator("dialog[open] .ui-sheet-cancel");
const calls = page => page.evaluate(() => window.__validForYou.debug().requests.filter(r => r.path.includes("/for-you-chats/")));
const writes = async page => (await calls(page)).filter(r => r.method !== "GET");
const reads = async page => (await writes(page)).filter(r => r.path.endsWith("/read"));

async function inbox(page, requests = false) {
    await page.setViewportSize({ width:320, height:568 });
    await page.goto("/app/?demo=1&signin=1&recap=off&tab=chats&fychat=1");
    await page.getByRole("button", {name:/^sign in$/i}).first().click();
    await page.locator("[data-fy-inbox]").click();
    if (requests) await button(page,"Requests (1)").click();
    await expect(dm(page).locator(".dm-row")).toHaveCount(requests ? 1 : 2);
}
async function select(page,name) {
    await menu(page).click();
    await choice(page,name).click();
}

test("Reading a request preview never marks it read before Accept", async ({page}) => {
    await inbox(page,true);
    await entry(page).locator(".dm-row").click();
    await expect(button(page,"Accept")).toBeVisible();
    expect(await reads(page)).toHaveLength(0);
    await button(page,"Back").click();
    await expect(entry(page).locator("em")).toHaveText("1");
    await entry(page).locator(".dm-row").click();
    await button(page,"Accept").click();
    await expect(dm(page).locator("textarea")).toBeVisible();
    await expect.poll(async()=> (await reads(page)).length).toBe(1);
    const actions = await writes(page);
    expect(actions.map(r=>r.path.split("/").at(-1))).toEqual(["accept","read"]);
    expect(actions[1].body).toMatchObject({ identity_id:actor, through_sequence:3 });
});

test("Requests can be muted or accepted from the inbox without loading a message",async ({page},info)=>{
    await inbox(page,true);
    for (const theme of ["light","dark"]) {
        await page.evaluate(value=>document.documentElement.dataset.theme=value,theme);
        await page.evaluate(()=>document.fonts.ready);
        await expect(menu(page)).toHaveAccessibleDescription(/@maya\.makes/);
        expect(await entry(page).evaluate(el=>el.scrollWidth <= el.clientWidth)).toBe(true);
        expect((await menu(page).boundingBox()).height).toBeGreaterThanOrEqual(44);
        await page.screenshot({path:info.outputPath("request-"+theme+".png"),animations:"disabled",scale:"css"});
        await menu(page).click();
        await expect(choice(page,"accept")).toBeVisible();
        await expect(choice(page,"decline")).toBeVisible();
        await expect(choice(page,"read")).toHaveCount(0);
        await expect(choice(page,"unread")).toHaveCount(0);
        await page.screenshot({path:info.outputPath("request-menu-"+theme+".png"),animations:"disabled",scale:"css"});
        await page.locator("dialog[open] [data-sheet-cancel]").click();
    }
    await select(page,"mute");
    await expect(entry(page).locator("em")).toHaveText("1");
    await menu(page).click();
    await expect(choice(page,"mute")).toHaveText("Unmute");
    await choice(page,"accept").click();
    await expect(dm(page)).toContainText("No message requests");
    const operations = await calls(page);
    expect(operations.map(r=>r.path.split("/").at(-1))).toEqual(["notifications","accept","read"]);
    expect(operations.map(r=>r.method)).toEqual(["PUT","POST","POST"]);
    expect(operations.every(r=>r.body.identity_id===actor)).toBe(true);
    expect(operations[2].body.through_sequence).toBe(2147483647);
    await button(page,"Chats").click();
    await expect(entry(page)).toContainText("@maya.makes");
    await expect(entry(page).locator("em")).toHaveCount(0);
});

test("More actions and a hold manage read state and deletion without opening the room",async ({page})=>{
    await inbox(page);
    const row = entry(page).locator(".dm-row");
    await row.dispatchEvent("contextmenu");
    await expect(choice(page,"unread")).toBeVisible();
    await row.dispatchEvent("click",{detail:1});
    await choice(page,"unread").click();
    await expect(row.locator("em")).toHaveText("1");
    await select(page,"read");
    await expect(row.locator("em")).toHaveCount(0);
    await select(page,"delete");
    await cancel(page).click();
    await expect(row).toContainText("leo_on_keys");
    await select(page,"delete");
    await confirm(page).click();
    await expect(row).toContainText("sunny.days");
    const operations = await calls(page);
    expect(operations.map(r=>r.method)).toEqual(["PUT","POST","DELETE"]);
    expect(operations.at(-1).path).toMatch(new RegExp("/room-1/for-me\\?identity_id="+actor+"$"));
});

test("Decline and block each need confirmation, report alone leaves the request unread",async ({page})=>{
    await inbox(page,true);
    await select(page,"decline");
    await cancel(page).click();
    expect(await writes(page)).toHaveLength(0);
    await select(page,"report");
    await page.locator('[data-report-category="harassment"]').click();
    await page.locator("[data-report-submit]").click();
    await expect(confirm(page)).toHaveText("Block");
    await cancel(page).click();
    await expect(entry(page).locator("em")).toHaveText("1");
    await select(page,"block");
    await confirm(page).click();
    await expect(dm(page)).toContainText("No message requests");
    const operations = await calls(page);
    expect(operations.map(r=>r.path.split("/").at(-1))).toEqual(["report","block"]);
    expect(operations[0].body).toMatchObject({ identity_id:actor, category:"harassment" });
    expect(operations[0].body).not.toHaveProperty("message_id");
    expect(operations[1].body).toMatchObject({ identity_id:actor });
});

test("Switching profiles cancels a pending confirmation",async ({page})=>{
    await inbox(page,true);
    await select(page,"decline");
    await expect(confirm(page)).toBeVisible();
    await page.evaluate(()=>window.dispatchEvent(new CustomEvent("valid:for-you-profiles")));
    await expect(dm(page)).toHaveCount(0);
    await expect(confirm(page)).toHaveCount(0);
    expect(await writes(page)).toHaveLength(0);
});

test("A late Accept cannot send a read from the next profile",async ({page})=>{
    await inbox(page,true);
    await page.evaluate(async path=>{
        const {api} = (await import(path)).forYouScreens();
        const request = api.request;
        api.request = async (path,options) => {
            const response = await request(path,options);
            if (path.endsWith("/accept")) await new Promise(resolve=>window.resolveAccept=resolve);
            return response;
        };
    },modulePath("for-you/profile-gate.js"));
    await select(page,"accept");
    await page.waitForFunction(()=>typeof window.resolveAccept==="function");
    await page.evaluate(()=>{
        window.dispatchEvent(new CustomEvent("valid:for-you-profiles"));
        window.resolveAccept();
    });
    await expect(dm(page)).toHaveCount(0);
    expect((await writes(page)).map(r=>r.path.split("/").at(-1))).toEqual(["accept"]);
});

test("A late page after muting is discarded and refreshes the inbox without a page error",async ({page})=>{
    const errors = [];
    page.on("pageerror",error=>errors.push(error.message));
    await inbox(page);
    await page.evaluate(async path=>{
        const {api} = (await import(path)).forYouScreens();
        const request = api.request;
        window.pages = [];
        api.request = async (path,options) => {
            const {pathname,searchParams} = new URL(path,location.origin);
            const result = await request(path,options);
            if (!pathname.endsWith("/for-you-chats") || searchParams.get("folder") !== "inbox" || searchParams.has("limit")) return result;
            const cursor = searchParams.get("cursor");
            if (!cursor && !window.pages.length) return result;
            window.pages.push(cursor);
            if (cursor) await new Promise(resolve=>window.finishPage=resolve);
            else result.chats[0].last_message = "Fresh inbox preview";
            return result;
        };
    },modulePath("for-you/profile-gate.js"));
    await button(page,"Show more").click();
    await page.waitForFunction(()=>typeof window.finishPage==="function");
    await select(page,"mute");
    await expect(entry(page).locator(".dm-row > svg")).toBeVisible();
    await page.evaluate(()=>window.finishPage());
    await expect(entry(page)).toContainText("Fresh inbox preview");
    await expect(dm(page).locator(".dm-row")).toHaveCount(2);
    await expect(entry(page).locator(".dm-row > svg")).toBeVisible();
    expect(await page.evaluate(()=>window.pages)).toEqual(["2",null]);
    expect(errors).toEqual([]);
});
