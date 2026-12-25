import { openForYouInbox } from "./fixtures/chat-accounts.js";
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
    await openForYouInbox(page);
    if (requests) await button(page,"Requests (1)").click();
    await expect(dm(page).locator(".dm-row")).toHaveCount(requests ? 1 : 3);
}
async function openMenu(page) {
    // The previous sheet can be closed while its row write is still pending.
    await expect(menu(page)).not.toHaveAttribute("aria-busy","true");
    await menu(page).click();
}
async function select(page,name) {
    await openMenu(page);
    await choice(page,name).click();
}

test("Reading a request preview never marks it read before Accept", async ({page}) => {
    await inbox(page,true);
    await expect(dm(page)).toContainText("They won’t know you’ve read them until you accept.", { timeout: 1500 });
    await entry(page).locator(".dm-row").click();
    await expect(button(page,"Accept")).toBeVisible();
    await expect(dm(page)).toContainText("They won’t know you’ve seen it unless you accept.", { timeout: 1500 });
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
        await openMenu(page);
        await expect(choice(page,"accept")).toBeVisible();
        await expect(choice(page,"decline")).toBeVisible();
        await expect(choice(page,"read")).toHaveCount(0);
        await expect(choice(page,"unread")).toHaveCount(0);
        await page.screenshot({path:info.outputPath("request-menu-"+theme+".png"),animations:"disabled",scale:"css"});
        await page.locator("dialog[open] [data-sheet-cancel]").click();
    }
    await select(page,"mute");
    await expect(entry(page).locator(".dm-muted svg")).toBeVisible();
    await expect(entry(page).locator("em")).toHaveText("1");
    await openMenu(page);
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
    // The next page starts by itself; hold it while a row changes.
    await button(page,"Back").click();
    await openForYouInbox(page);
    await page.waitForFunction(()=>typeof window.finishPage==="function");
    await select(page,"mute");
    await expect(entry(page).locator(".dm-muted svg")).toBeVisible();
    await page.evaluate(()=>window.finishPage());
    await expect(entry(page)).toContainText("Fresh inbox preview");
    await expect(dm(page).locator(".dm-row")).toHaveCount(2);
    await expect(entry(page).locator(".dm-muted svg")).toBeVisible();
    await expect.poll(()=>page.evaluate(()=>window.pages)).toEqual(["2",null,"2"]);
    expect(errors).toEqual([]);
});

for (const leave of ["Back","Requests","switch profiles"]) test("Confirmed block finishes after "+leave+" only for its profile",async ({page})=>{
    await inbox(page);
    await page.evaluate(async path=>{
        const host = (await import(path)).forYouScreens();
        const request = host.api.request;
        const remove = host.blockOwner;
        window.blockedPeers = [];
        host.blockOwner = id => { window.blockedPeers.push(id); remove(id); };
        host.api.request = async (path,options) => {
            const response = await request(path,options);
            if (path.endsWith("/block")) await new Promise(resolve=>window.finishBlock=resolve);
            return response;
        };
    },modulePath("for-you/profile-gate.js"));
    await select(page,"block");
    await confirm(page).click();
    await page.waitForFunction(()=>typeof window.finishBlock==="function");
    if (leave==="switch profiles") await page.evaluate(()=>window.dispatchEvent(new CustomEvent("valid:for-you-profiles")));
    else await button(page,leave==="Back"?"Back":"Requests (1)").click();
    if (leave==="Requests") await expect(entry(page)).toContainText("@maya.makes");
    else await expect(dm(page)).toHaveCount(0);
    const removed = await page.evaluate(async ()=>{
        window.finishBlock();
        await new Promise(requestAnimationFrame);
        return window.blockedPeers;
    });
    expect(removed).toEqual(leave==="switch profiles" ? [] : ["a1000000-0000-4000-8000-000000000002"]);
    if (leave==="Requests") await expect(entry(page)).toContainText("@maya.makes");
    else await expect(dm(page)).toHaveCount(0);
    expect((await writes(page)).map(r=>[r.method,r.body.identity_id])).toEqual([["PUT",actor]]);
});

test("A primary touch hold opens actions once and absorbs the release click after Cancel",async ({page})=>{
    await inbox(page);
    await page.clock.install();
    const row = entry(page).locator(".dm-row");
    const touch = {isPrimary:true,pointerType:"touch",pointerId:8,button:0,clientX:76,clientY:152};
    await row.evaluate((node,touch)=>node.dispatchEvent(new PointerEvent("pointerdown",touch)),touch);
    await page.clock.fastForward(410);
    await expect(choice(page,"mute")).toBeVisible();
    await row.evaluate((node,touch)=>node.dispatchEvent(new PointerEvent("pointerup",touch)),touch);
    await page.locator("dialog[open] [data-sheet-cancel]").click();
    await expect(menu(page)).not.toHaveAttribute("aria-busy","true");
    await row.dispatchEvent("click",{detail:1});
    await expect(row).toBeVisible();
    expect(await calls(page)).toHaveLength(0);
    await row.evaluate((node,touch)=>{
        node.dispatchEvent(new PointerEvent("pointerdown",touch));
        node.dispatchEvent(new PointerEvent("pointerup",touch));
        node.dispatchEvent(new MouseEvent("click",{detail:1}));
    },touch);
    await expect(dm(page).locator("[data-messages]")).toBeVisible();
});

for (const interrupt of ["pointermove","pointercancel"]) test(interrupt+" cancels an inbox touch hold",async ({page})=>{
    await inbox(page);
    await page.clock.install();
    const row = entry(page).locator(".dm-row");
    await row.evaluate((node,interrupt)=>{
        const touch = {isPrimary:true,pointerType:"touch",pointerId:3,button:0,clientX:55,clientY:129};
        node.dispatchEvent(new PointerEvent("pointerdown",touch));
        node.dispatchEvent(new PointerEvent(interrupt,{...touch,clientY:interrupt==="pointermove"?140:129}));
    },interrupt);
    await page.clock.fastForward(500);
    await expect(menu(page)).not.toHaveAttribute("aria-busy","true");
    await expect(page.locator("dialog.fy-dm-action-sheet")).toHaveCount(0);
    expect(await calls(page)).toHaveLength(0);
});
