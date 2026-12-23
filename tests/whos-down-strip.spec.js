import {test, expect} from "@playwright/test";
import { START, openPlans } from "./fixtures/plans.js";
import {modulePath} from "./fixtures/app-modules.js";

const rail = page => page.locator(".chat-recent-rail");
const screen = page => page.locator("#plansScreen");
const tap = (page, action) => screen(page).locator('[data-plan="'+action+'"]').first().click({timeout:3500});

async function start(page, mode = "") {
    await page.goto("/app/?demo=1&signin=1&recap=off&social=1");
    await page.evaluate(async ({path,mode}) => {
        const {DemoAPI} = await import(path);
        const request = DemoAPI.prototype.request, config = DemoAPI.prototype.getConfig;
        window.log = [];
        const card = (id,name,time,extras={}) => ({
            plan_id:id,organizer:{user_id:name,first_name:name},viewer_state:"open",organizer_muted:false,
            activity:{key:"boba",label:"Get boba",emoji:"🧋"},when:{kind:"later_today"},
            headline:name+" wants boba",in:[],created_at:new Date(1e6*time).toISOString(),...extras,
        });
        window.cards = [card("older","Ava",2,{headline:"Ava wants a snack"}),
            card("first","Maya",3),card("join","Ava",10,{where:"PRIVATE PLACE",note:"PRIVATE NOTE",
                shot:{image_url:"/assets/app/rocket.webp",second_image_url:"/assets/app/aura.webp"}}),
            card("mine","Jules",1,{mine:true,headline:"You want boba",organizer:{user_id:"demo-user",first_name:"Jules"}}),
            card("x","Jordan",7),card("y","Clara",6),card("z","Gigi",5),
            card("gone","Expired",15,{open_until:"2020-01-01T00:00:00Z"})];
        if (mode === "hangout") cards.unshift(card("movie","Ava",0,{activity:{key:"other"},open_until:"2020-01-01T00:00:00Z",hangout:{title:"Movie night",pics:4,unseen:true,newest_at:new Date().toISOString()}}));
        if (mode === "own") cards.push(card("movie","Jules",0,{mine:true,organizer:{user_id:"demo-user",first_name:"Jules"},
            viewer_state:"in",hangout:{title:"Movie night",pics:4,unseen:true,newest_at:new Date().toISOString()}}));
        DemoAPI.prototype.getConfig = async function() {
            return {...await config.call(this),plans_whos_down_enabled:mode!=="off"};
        };
        DemoAPI.prototype.request = async function(route,options={}) {
            if (/\/(whos-down|plans|plan-mutes)\b/.test(route)) log.push([route,options.method || "GET"]);
            if (route.endsWith("/whos-down")) {
                if (mode === "missing") throw Object.assign(new Error(),{status:404});
                if (mode === "defer") await new Promise(resolve=>window.finishStrip = resolve);
                window.stripDone = true;
                return {plans:structuredClone(cards),open_plans_left:mode==="own"?0:2};
            }
            if (route.endsWith("/hide") && mode === "hide-fails") throw new TypeError("Failed to fetch");
            if (route.endsWith("/hide") || (route.endsWith("/join/accept") && mode !== "gone")) window.cards = cards.filter(c=>c.plan_id!==route.split("/").at(-2));
            if (route.endsWith("/join/accept") && mode === "gone") throw Object.assign(new Error(),{status:409});
            return request.call(this,route,options);
        };
    },{path:modulePath("demo-api.js"),mode});
    await page.getByRole("button",{name:/^sign in$/i}).click();
    await page.getByRole("button",{name:"Chats",exact:true}).click();
    await expect(page.locator(START)).toBeVisible();
}
const reads = page => page.evaluate(()=>log.filter(([path])=>path.endsWith("/whos-down")).length);
const ava = page => rail(page).getByRole("button",{name:/Ava.*1 more/});
for (const theme of ["light","dark"]) test("Recent groups friends and opens the selected page in "+theme,async ({page},info)=>{
    await page.setViewportSize({width:360,height:740});
    await page.emulateMedia({colorScheme:theme});
    await start(page);
    const circles = rail(page).locator("[data-down]");
    await expect(circles).toHaveCount(6);
    await expect(circles.nth(0)).toHaveAccessibleName("Who's down?");
    await expect(circles.nth(0).locator("svg[aria-hidden=true]")).toBeVisible({timeout:1500});
    await expect(circles.nth(1).locator(".pl-art")).toHaveText("🧋");
    await expect(circles.nth(1)).toContainText("You");
    await expect(circles.nth(2)).toContainText("Ava");
    await expect(ava(page)).toHaveAccessibleName(/Ava wants boba.*1 more/);
    await expect(ava(page).locator("i")).toHaveText("🧋");
    await expect(ava(page).locator("small")).toHaveText("later today");
    await expect(page.locator(".chat-recent")).not.toContainText("Plans");
    await expect(page.locator(".chat-recent")).not.toContainText("PRIVATE");
    await expect(page.locator(".chat-recent [data-open-chat]").first()).toBeVisible();
    expect(await reads(page)).toBe(1);
    await page.locator(".chat-recent").evaluate(async node => {
        node.scrollIntoView({block:"center"});
        // Let WebKit paint newly visible content-visibility:auto rows.
        await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    });
    await page.screenshot({path:info.outputPath("chats-"+theme+".png"),scale:"css"});
    await circles.last().click();
    await expect(screen(page).locator(".pl-all")).toContainText("🧋 Get boba · later today");
    await expect(screen(page)).toContainText("Gigi");
    await expect(screen(page)).not.toContainText("Expired");
    await screen(page).locator("[data-plan=friend][data-id=older]").click();
    await expect(screen(page)).toContainText("2 of 2");
    await page.keyboard.press("ArrowLeft");
    await expect(screen(page)).toContainText("1 of 2");
    await expect(screen(page)).not.toContainText("PRIVATE");
    await tap(page,"swap-photo");
    await expect(screen(page).locator(".pl-friend-photo img").first()).toHaveAttribute("src",/aura\.webp/);
    await page.screenshot({path:info.outputPath("friend-"+theme+".png"),scale:"css"});
    await tap(page,"safety");
    await expect(page.locator("[data-sheet-action=report]")).toBeVisible();
    await expect(page.locator("[data-sheet-action=block]")).toBeVisible();
    await page.locator("[data-sheet-action=mute]").click();
    await page.keyboard.press("ArrowRight");
    await expect(screen(page)).toContainText("2 of 2");
    await tap(page,"safety");
    await expect(page.locator("[data-sheet-action=mute]")).toContainText("Unmute plans from Ava");
    await page.locator("[data-sheet-cancel]").click();
    await tap(page,"pass");
    await expect(screen(page)).toContainText("Ava wants boba");
    await expect(screen(page)).not.toContainText("Ava wants a snack");
    await expect(screen(page).locator("[data-plan=next-plan]")).toHaveCount(0);
});

const writes = page => page.evaluate(()=>log.filter(([,method])=>method!=="GET"));
const quick = (page,action) => page.locator(".pl-inbox [data-down="+action+"]").click({timeout:3500});

for (const mode of ["off","missing"]) test("Direct invites still work with discovery "+mode,async ({page})=>{
    await start(page,mode);
    await page.locator(".chat-recent-rail [data-plans]").click();
    await expect(screen(page)).toContainText("Maya wants to hang out");
    await expect(rail(page).locator("[data-down]")).toHaveCount(0);
    expect(await reads(page)).toBe(mode==="off" ? 0 : 1);
});

test("Late discovery after sign-out cannot populate the next list",async ({page})=>{
    await start(page,"defer");
    await page.waitForFunction(()=>typeof window.finishStrip==="function");
    await page.evaluate(()=>{
        window.dispatchEvent(new Event("valid:signed-out"));
        window.finishStrip();
    });
    await page.waitForFunction(()=>window.stripDone);
    await expect(rail(page).locator("[data-down]")).toHaveCount(0);
    await expect(page.locator(".pl-inbox")).toBeHidden();
});

test("Blocking an organizer closes the pager and removes all their cards even on stale refresh",async ({page})=>{
    await start(page);
    await ava(page).click();
    await expect(screen(page)).toContainText("1 of 2");
    await page.evaluate(()=>window.dispatchEvent(new CustomEvent("valid:block-change",{detail:{viewerId:"demo-user",personId:"Ava",blocked:true}})));
    await expect(screen(page)).toHaveCount(0);
    await expect(page.locator(".pl-inbox")).toContainText("Jordan");
    await expect(rail(page)).not.toContainText("Ava");
    expect(await reads(page)).toBe(2);
});

test("Recent joins once and opens the server-selected chat",async ({page})=>{
    await start(page);
    await quick(page,"join");
    await expect(page).toHaveURL(/chat=chat-friends/);
    await expect(screen(page)).toHaveCount(0);
    expect(await writes(page)).toEqual([["/users/demo-user/plans/join/accept","POST"]]);
});

test("Retry after an unavailable quick join never repeats the write",async ({page})=>{
    await start(page,"gone");
    await quick(page,"join");
    await tap(page,"retry");
    await expect(screen(page)).toContainText("Maya wants to hang out");
    expect(await writes(page)).toEqual([["/users/demo-user/plans/join/accept","POST"]]);
});

test("Recent hides one plan privately and keeps the older page",async ({page})=>{
    await start(page);
    await quick(page,"hide");
    await expect(page.locator("#toast")).toHaveText("Hidden. They won't know.");
    await expect(page.locator(".pl-inbox")).toContainText("Jordan");
    await expect(rail(page).locator("[data-id=join]")).toHaveCount(0);
    await rail(page).locator("[data-down=all]").click();
    await expect(screen(page).locator("[data-id=older]")).toBeVisible();
    await tap(page,"back");
    await expect(screen(page)).toHaveCount(0);
    expect(await writes(page)).toEqual([["/users/demo-user/whos-down/join/hide","POST"]]);
});

test("Holding a friend's circle offers Not now, and a failed hide brings the plan back",async ({page})=>{
    await start(page,"hide-fails");
    await ava(page).click({delay:700});
    await page.locator("[data-sheet-action=hide]").click();
    await expect(page.locator("#toast")).toHaveText("Couldn't hide that. Try again.");
    await expect(page.locator(".pl-inbox")).toContainText("Ava");
    await expect(screen(page)).toHaveCount(0);
});

test("A recent Hangout keeps server order and opens its album without joining",async ({page})=>{
    await start(page,"hangout");
    const circle = rail(page).locator("[data-down]").nth(2);
    await expect(circle).toHaveAccessibleName(/^Ava wants boba/);
    await expect(circle).toContainText("Movie night");
    await expect(circle.locator("small")).toHaveText("📸 4");
    await expect(circle.locator(".pl-art")).toHaveText("✨");
    await circle.click();
    await expect(screen(page).locator(".pl-album")).toBeVisible();
    await expect(screen(page).locator("[data-plan=accept]")).toHaveCount(0);
    expect(await writes(page)).toEqual([]);
});

test("A horizontal swipe pages through only this friend, without sending a response",async ({page})=>{
    await start(page);
    await ava(page).click();
    const hero = screen(page).locator(".pl-friend");
    await expect(hero).toContainText("1 of 2");
    await hero.evaluate(node=>{
        for (const [type,x] of [["touchstart",200],["touchend",80]]) {
            const event = new Event(type,{bubbles:true,cancelable:true});
            const finger = {clientX:x,clientY:100};
            node.dispatchEvent(Object.assign(event,{touches:[finger],changedTouches:[finger]}));
        }
    });
    await expect(hero).toContainText("2 of 2");
    await expect(screen(page).locator("[data-plan=next-plan]")).toBeDisabled();
    expect(await writes(page)).toEqual([]);
});

test("The overflow list opens the accepted chat and returning never offers the card again",async ({page})=>{
    await start(page);
    await rail(page).locator("[data-down=all]").click();
    await screen(page).locator("[data-id=join]").click();
    await tap(page,"accept");
    await expect(page).toHaveURL(/chat=chat-friends/);
    await expect(screen(page)).toHaveCount(0);
    await page.getByRole("button",{name:"Back to chats"}).click();
    await rail(page).locator("[data-down=all]").click();
    await expect(screen(page).locator("[data-id=older]")).toBeVisible();
    await expect(screen(page).locator("[data-id=join]")).toHaveCount(0);
    expect(await writes(page)).toEqual([["/users/demo-user/plans/join/accept","POST"]]);
});

test("Several of your own open Your plans, and the start circle stays with none left",async ({page})=>{
    await start(page,"own");
    await expect(rail(page).locator("[data-down=start]")).toHaveCount(1);
    const you = rail(page).locator("[data-down=mine]");
    await expect(you).toHaveAccessibleName(/1 more/);
    await expect(you).toContainText("You");
    await you.click();
    await expect(screen(page)).toContainText("Your plans");
    await expect(screen(page).locator("[data-plan=compose]")).toBeVisible();
    expect(await writes(page)).toEqual([]);
});

test("A late block cannot resurrect plans from an older in-flight response",async ({page})=>{
    await start(page,"defer");
    await page.waitForFunction(()=>typeof window.finishStrip==="function");
    await page.evaluate(()=>{
        const first = window.finishStrip;
        window.dispatchEvent(new CustomEvent("valid:block-change",{detail:{viewerId:"demo-user",personId:"Ava",blocked:true}}));
        window.finishStrip();
        window.finishFirst = first;
    });
    await expect(page.locator(".pl-inbox")).toContainText("Jordan");
    await page.evaluate(()=>window.finishFirst());
    await expect(rail(page)).not.toContainText("Ava");
    expect(await reads(page)).toBe(2);
});

test("Your plans opens while the strip is still loading, on one read",async ({page})=>{
    await start(page,"defer");
    await page.waitForFunction(()=>typeof window.finishStrip==="function");
    await openPlans(page);
    await expect(screen(page)).toContainText("Maya wants to hang out");
    await page.evaluate(()=>window.finishStrip());
    await expect(rail(page)).toContainText("Ava");
    expect(await reads(page)).toBe(1);
});

test("A direct circle can suggest another time and goes to the accepted chat",async ({page})=>{
    await start(page);
    await ava(page).click();
    await tap(page,"another");
    await screen(page).getByText("This weekend").click();
    await tap(page,"save");
    await expect(page).toHaveURL(/chat=chat-friends/);
    expect(await writes(page)).toEqual([["/users/demo-user/plans/join/accept","POST"]]);
});
