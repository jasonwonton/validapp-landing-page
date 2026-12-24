import { test, expect } from "@playwright/test";
import { modulePath } from "./fixtures/app-modules.js";

// Drive the real createInvite serializer with a fake transport. Never create a
// real link or simulate an award just because someone copied it.
async function setup(page, mode = "share") {
    await page.goto("/app/?demo=1&signin=1&recap=off");
    await page.evaluate(async ({demo,adapter,mode}) => {
        const {DemoAPI} = await import(demo);
        // The production bundle minifies shared export names. Resolve the
        // real serializer before installing any of the demo overrides.
        const ValidAPI = Object.values(await import(adapter)).find(value =>
            typeof value?.prototype?.createInvite === "function" && typeof value.prototype.recordInviteSent === "function");
        if (!ValidAPI) throw new Error("Invite API missing from the tested build");
        const create = DemoAPI.prototype.createInvite;
        window.logInvites = {links:[],copies:[],shares:[],sent:[]};
        DemoAPI.prototype.createInvite = async function(...args) {
            const client = Object.create(ValidAPI.prototype);
            client.request = async (path,{body}) => {
                logInvites.links.push(JSON.parse(body));
                const result = await create.apply(this,args);
                if (mode === "wait") await new Promise(resolve=>window.finishLink=resolve);
                if (mode === "switch") Object.defineProperty(this,"sessionRevision",{configurable:true,value:9999});
                return result;
            };
            return client.createInvite(...args);
        };
        DemoAPI.prototype.recordInviteSent = async function(user,id) { logInvites.sent.push(id); };
        Object.defineProperty(navigator,"share",{ configurable:true,value:async ({url})=>{
            if (mode === "cancel") throw new DOMException("Canceled","AbortError");
            logInvites.shares.push(url);
        }});
        Object.defineProperty(navigator,"clipboard",{ configurable:true,value:{
            async writeText(url) {
                if (mode === "denied") throw new DOMException("Denied","NotAllowedError");
                logInvites.copies.push(url);
            },
        }});
    },{demo:modulePath("demo-api.js"),adapter:modulePath("api.js"),mode});
    await page.getByRole("button",{name:/^sign in$/i}).first().click();
    await page.getByRole("button",{name:"Profile",exact:true}).click();
    await expect(page.locator("#profileInviteCard")).toContainText(/1 of 5|1 \/ 5/);
}

async function openEarn(page) {
    await page.locator("#godModeCard").getByRole("button",{name:"Start God Mode"}).click();
    await page.locator("[data-earn-god-mode]").click();
    await page.locator('[data-earn-option="invite"]').click();
    const sheet = page.locator("#earnGodModeDialog");
    await expect(sheet).toContainText("Invites: 1/5");
    // ProfileInviteTracker.countsRule, the same line as the card behind it.
    await expect(sheet).toContainText("A friend counts after 3 days on Valid");
    await expect(sheet).not.toContainText("get verified");
    return sheet;
}

const events = page => page.evaluate(()=>logInvites);
const credit = (surface,channel) => ({invite_origin:"god_mode_pitch",invite_surface:surface,share_channel:channel});

for (const theme of ["light","dark"]) test("copy a qualifying link without opening another app in "+theme,async ({page},info)=>{
    await page.setViewportSize({width:320,height:640});
    await page.emulateMedia({colorScheme:theme});
    await setup(page);
    const sheet = await openEarn(page);
    await expect(sheet.getByText("Share invite link",{exact:true})).toBeVisible();
    await sheet.getByRole("button",{name:"Copy link",exact:true}).click();
    await expect(sheet.getByRole("status")).toHaveText("Invite link copied.");
    await expect(sheet).toContainText("Invites: 1/5");
    const log=await events(page);
    expect(log.links).toEqual([credit("god_mode_earn","web")]);
    expect(log.shares).toEqual([]);
    expect(log.copies).toEqual([expect.stringContaining("/invite/demo-")]);
    expect(log.sent).toHaveLength(1);
    expect(await sheet.evaluate(node=>node.scrollWidth<=node.clientWidth)).toBe(true);
    await expect(sheet.getByRole("status")).toHaveClass(/is-neutral/);
    await page.evaluate(()=>document.fonts.ready.then(()=>true));
    const spacing = await sheet.evaluate(node=>{
        const title = node.querySelector("h2").getBoundingClientRect();
        return node.querySelector("[data-close-dialog]").getBoundingClientRect().left-title.right;
    });
    expect(spacing).toBeGreaterThanOrEqual(4);
    for (const label of [".earn-invite-card small",".earn-message-button strong",".earn-message-button small"]) {
        await expect(sheet.locator(label)).toHaveCSS("color","rgb(0, 0, 0)");
    }
    await page.screenshot({path:info.outputPath("god-mode-copy-"+theme+".png"),scale:"css"});
});

test("the profile progress card and the earn sheet both request qualifying links",async ({page})=>{
    await setup(page);
    await page.locator('#profileInviteCard [data-profile-invite="web"]').click();
    await expect.poll(async ()=>(await events(page)).sent.length).toBe(1);
    const sheet=await openEarn(page);
    await sheet.locator('[data-share-god-mode-invite="other"]').click();
    await expect.poll(async ()=>(await events(page)).sent.length).toBe(2);
    const log=await events(page);
    expect(log.links).toEqual([credit("profile_invite","web"),credit("god_mode_earn","other")]);
    expect(log.copies).toHaveLength(1);
    expect(log.shares).toHaveLength(1);
});

for (const mode of ["cancel","denied","switch","wait"]) test("no completed invite on "+mode,async ({page})=>{
    await setup(page,mode);
    const sheet=await openEarn(page);
    const button=sheet.locator(mode==="cancel" ? '[data-share-god-mode-invite="other"]' : '[data-share-god-mode-invite="web"]');
    await button.click();
    if (mode==="wait") {
        await page.waitForFunction(()=>!!window.finishLink);
        // A closed dialog parks its children in a fragment. Keep the original
        // button so the assertion waits for its cleanup even after parking.
        await button.evaluate(node=>{ window.pendingShareButton=node; });
        await sheet.getByRole("button",{name:"Close"}).click();
        await page.evaluate(()=>window.finishLink());
        await page.waitForFunction(()=>!window.pendingShareButton.hasAttribute("aria-busy"));
        await expect(sheet).not.toBeVisible();
    } else {
        await expect(button).not.toHaveAttribute("aria-busy","true");
    }
    const log=await events(page);
    expect(log.links).toHaveLength(1);
    expect([log.sent,log.shares,log.copies]).toEqual([[],[],[]]);
});

test("a delayed copy cannot follow someone to another tab",async ({page})=>{
    await setup(page,"wait");
    await page.locator('#profileInviteCard [data-profile-invite="web"]').click();
    await page.waitForFunction(()=>!!window.finishLink);
    await page.locator('[data-panel="feed"]').click();
    await page.evaluate(()=>window.finishLink());
    await expect(page.locator("#profileInviteCard")).toHaveJSProperty("inert",false);
    const log=await events(page);
    expect([log.sent,log.shares,log.copies]).toEqual([[],[],[]]);
});

test("returning to Earn does not revive an abandoned copy",async ({page})=>{
    await setup(page,"wait");
    const sheet=await openEarn(page);
    await sheet.getByRole("button",{name:"Copy link",exact:true}).click();
    await page.waitForFunction(()=>!!window.finishLink);
    await sheet.getByRole("button",{name:"Close"}).click();
    await openEarn(page);
    await page.evaluate(()=>window.finishLink());
    await expect(sheet.locator(".earn-god-mode-actions")).toHaveJSProperty("inert",false);
    await expect(sheet.locator("#earnGodModeStatus")).toBeEmpty();
    const log=await events(page);
    expect([log.sent,log.shares,log.copies]).toEqual([[],[],[]]);
});
