import { test, expect } from "@playwright/test";
import { modulePath } from "./fixtures/app-modules.js";

async function signIn(page, {offline = false, reached = false} = {}) {
    await page.goto("/app/?demo=1&signin=1&recap=off");
    await page.evaluate(async ({path,offline,reached}) => {
        const { DemoAPI } = await import(path);
        window.receipts = [];
        window.fail = offline;
        DemoAPI.prototype.recordInviteSent = async (user,invite,{sendEventId}) => {
            receipts.push({ user, invite, sendEventId });
            if (window.fail) throw { status:0 };
            return { recorded:true };
        };
        if (reached) {
            const get = DemoAPI.prototype.getInviteStatus;
            DemoAPI.prototype.getInviteStatus = async function(...args) {
                return { ...await get.apply(this,args), god_mode_invite_progress:5, god_mode_invite_goal_reached:true };
            };
        }
        Object.defineProperty(navigator, "clipboard", {configurable:true, value:{
            writeText: async link => { window.copied = link; }
        }});
    }, {path: modulePath("demo-api.js"), offline, reached});
    await page.getByRole("button", {name:/^sign in$/i}).first().click();
    await page.getByRole("button", {name:"Profile",exact:true}).click();
    await expect(page.locator("#profileInviteCard")).toBeVisible();
}
const reports = page => page.evaluate(() => receipts);
async function copy(page) {
    await page.locator('#profileInviteCard [data-profile-invite="web"]').click();
    await expect.poll(() => reports(page)).toHaveLength(1);
    return (await reports(page))[0];
}
test("a completed invite survives reload and reconnect without another share", async ({page})=>{
    await signIn(page,{offline:true});
    const initial = await copy(page);
    expect(await page.evaluate(()=>window.copied.includes("/invite/"))).toBe(true);
    await signIn(page,{offline:true});
    await expect.poll(()=>reports(page),{timeout:1600}).toEqual([initial]);
    await page.evaluate(()=>{
        window.fail = false;
        window.dispatchEvent(new Event("online"));
        window.dispatchEvent(new Event("online"));
    });
    await expect.poll(()=>reports(page)).toEqual([initial,initial]);
    expect(await page.evaluate(()=>window.copied)).toBeUndefined();
    await signIn(page);
    expect(await reports(page)).toEqual([]);
});

for (const colorScheme of ["light","dark"]) test("meeting the invite count does not claim a subscription in "+colorScheme,async({ page }, info)=>{
    await page.emulateMedia({colorScheme});
    await page.setViewportSize({width:320,height:640});
    await signIn(page,{reached:true});
    await page.locator("#godModeCard").getByRole("button",{name:"Start God Mode"}).click();
    await page.locator("[data-earn-god-mode]").click();
    await page.locator('[data-earn-option="invite"]').click();
    const sheet=page.locator("#earnGodModeDialog");
    await expect(sheet).toContainText("Invites: 5/5");
    await expect(sheet).toContainText("God Mode invite goal reached",{timeout:1500});
    await expect(sheet).not.toContainText("Reward earned");
    expect(await sheet.evaluate(s=>s.scrollWidth<=s.clientWidth)).toBe(true);
    await page.evaluate(()=>document.fonts.ready.then(()=>true));
    const count = sheet.locator(".earn-invite-progress strong");
    expect(await count.evaluate(el=>{
        const range=document.createRange();
        range.selectNodeContents(el);
        return new Set(Array.from(range.getClientRects(),r=>Math.round(r.y))).size;
    })).toBe(1);
    await page.screenshot({path:info.outputPath("invite-goal-"+colorScheme+".png"),scale:"css",animations:"disabled"});
});

test("signing out removes pending delivery without resending in a later session",async({page})=>{
    await signIn(page,{offline:true});
    const initial=await copy(page);
    const retained=()=>page.evaluate(id=>Object.keys(localStorage).some(k=>k.endsWith(id)),initial.sendEventId);
    expect(await retained()).toBe(true);
    await page.evaluate(()=>window.dispatchEvent(new Event("valid:session-expired")));
    await expect.poll(retained).toBe(false);
    await signIn(page);
    await page.evaluate(()=>window.dispatchEvent(new Event("online")));
    expect(await reports(page)).toEqual([]);
});

test("an onboarding invite cannot open a share after Continue", async({page}, info)=>{
    test.skip(info.project.name==="android","Desktop exercises the browser share path. Android hands off to SMS.");
    await page.goto("/app/?demo=1&signin=1&postauth=1");
    await page.evaluate(async path=>{
        const {DemoAPI}=await import(path);
        DemoAPI.prototype.getAllContacts = async()=>[];
        DemoAPI.prototype.getClassmatesWithMetadata = async()=>({classmates:[]});
        const create=DemoAPI.prototype.createInvite;
        DemoAPI.prototype.createInvite=async function(...args){
            await new Promise(resolve=>window.releaseInvite=resolve);
            return create.apply(this,args);
        };
        window.shares=0;
        Object.defineProperty(navigator,"share",{configurable:true,value:async()=>{window.shares++}});
    },modulePath("demo-api.js"));
    await page.getByRole("button",{name:/^sign in$/i}).first().click();
    const dialog=page.locator("#friendsClassmatesDialog");
    const invite=dialog.locator("[data-onboarding-invite]").first();
    await invite.click();
    await page.waitForFunction(()=>Boolean(window.releaseInvite));
    await dialog.getByRole("button",{name:"Continue"}).click();
    await page.evaluate(()=>window.releaseInvite());
    await expect(invite).toBeEnabled();
    expect(await page.evaluate(()=>window.shares)).toBe(0);
    await dialog.getByRole("button",{name:"Get Started!"}).click();
    await expect(dialog).toBeHidden();
});
