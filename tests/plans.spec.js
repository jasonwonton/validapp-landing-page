import { test, expect } from "@playwright/test";
import { START, openPlans, openStart } from "./fixtures/plans.js";
import { modulePath } from "./fixtures/app-modules.js";

async function chats(page,mode = "") {
    await page.goto("/app/?demo=1&signin=1&recap=off&social=1");
    await page.evaluate(async ([path,mode]) => {
        const {DemoAPI} = await import(path);
        window.cameraTracks = [];
        window.shotLog = [];
        // Keep a stable fixture across style loads and GC, including WebKit.
        Object.defineProperty(navigator, "mediaDevices", {configurable:true,value:{getUserMedia:async ({video})=>{
            if (!mode.startsWith("shot-")) throw new DOMException("Off","NotAllowedError");
            if (mode === "shot-hide") {
                Object.defineProperty(document,"hidden",{configurable:true,value:true});
                document.dispatchEvent(new Event("visibilitychange"));
            }
            if (mode === "shot-late" || mode === "shot-hide") await new Promise(resolve=>window.allowShot = resolve);
            const canvas = document.createElement("canvas");
            canvas.width = 360;
            canvas.height = 480;
            const ctx = canvas.getContext("2d");
            const front = video.facingMode.ideal === "user";
            ctx.fillStyle = front ? "#eeaa66" : "#327692";
            ctx.fillRect(0,0,360,480);
            const stream = canvas.captureStream(15);
            const track = stream.getVideoTracks()[0];
            window.cameraTracks.push(track);
            const timer = setInterval(()=>{
                if (track.readyState === "ended") return clearInterval(timer);
                ctx.fillRect(0,0,360,480);
            },60);
            return stream;
        }}});
        if (mode.startsWith("shot-")) {
            DemoAPI.prototype.createDailyHighlightUpload = async function (user,bytes,id,secondary) {
                shotLog.push({step:"create",user,bytes,id,secondary});
                return {media_asset_id:"cover",upload_url:"one",secondary_upload_url:"two"};
            };
            DemoAPI.prototype.putDirectUpload = async function (file,part) {
                shotLog.push({step:part.upload_url,type:file.type});
            };
            DemoAPI.prototype.finalizeDailyHighlightUpload = async function () {
                shotLog.push({step:"finalize"});
                if (mode === "shot-delay") await new Promise(resolve=>window.finishUpload = resolve);
                if (mode === "shot-processing" && shotLog.filter(x=>x.step==="finalize").length <= 2) {
                    throw Object.assign(new Error(),{status:409,detail:{code:"daily_processing"}});
                }
                if (mode === "shot-expired" && shotLog.length === 4) {
                    throw Object.assign(new Error(),{status:409,detail:{code:"daily_upload_expired"}});
                }
                return {state:"ready",media_asset_id:"cover"};
            };
            DemoAPI.prototype.publishDailyHighlight = async function () { shotLog.push({step:"published"}); };
        }
        const original = DemoAPI.prototype.request;
        const config = DemoAPI.prototype.getConfig;
        DemoAPI.prototype.getConfig = async function () {
            return {...await config.call(this), plans_school_post_enabled:mode !== "school-off",enable_web_mementos:mode !== "shot-off",enable_chat_daily_ledger:mode !== "ledger-off"};
        };
        window.planRequests = [];
        DemoAPI.prototype.request = async function (route,options = {}) {
            if (route.endsWith("/whos-down") && window.restrictPlans) {
                return {plans:[],open_plans_left:0};
            }
            if (route.includes("/memento-school-posts/eligibility")) {
                window.planRequests.push({route, method:options.method});
                if (mode === "school-slow") await new Promise(resolve=>window.finishSchool = resolve);
                if (mode === "school-missing") throw Object.assign(new Error(),{status:404});
                if (mode === "school-restricted") return {available:false,code:"school_post_audience"};
                if (mode === "school-slow") return {available:false,message:"School posting is paused."};
                if (mode === "school-unreachable") throw new TypeError("Failed to fetch");
                return {available:true};
            }
            if (/\/(plans|whos-down|hangouts|plan-mutes)\b/.test(route)) {
                window.planRequests.push({route,method:options.method,body:JSON.parse(options.body || "{}")});
                if (route.endsWith("/plans") && options.method === "POST" && mode.startsWith("school-")) {
                    const plan = await original.call(this,route,options);
                    if (mode === "school-unreachable") return plan;
                    return {...plan,whos_down:{post_hangout_to_school:mode === "school-ready"}};
                }
                if (mode === "audience" && route.endsWith("/plans/eligibility")) {
                    const data = await original.call(this,route,options);
                    return {...data,people:data.people.map((p,i)=>({...p,sees_whos_down:i===1}))};
                }
                if (mode === "conflict" && route.endsWith("/accept")) throw Object.assign(new Error(),{status:409});
                if (mode === "slow" && route.endsWith("/hangout")) await new Promise(resolve=>window.finishPlanRead = resolve);
                if ((mode === "retry" || mode === "shot-retry") && route.endsWith("/plans") && options.method === "POST") {
                    mode = "";
                    await original.call(this,route,options);
                    throw new TypeError("Failed to fetch");
                }
                if (mode === "school" && route.endsWith("/hangout")) {
                    return {...await original.call(this,route,options),view:"school",role:null};
                }
                if (mode === "old" && /\/(whos-down|hangouts)$/.test(route)) throw Object.assign(new Error(),{status:404});
            }
            return original.call(this,route,options);
        };
    },[modulePath("demo-api.js"),mode]);
    await page.getByRole("button",{name:/^sign in$/i}).first().click();
    await page.getByRole("button",{name:"Chats",exact:true}).click();
    await expect(page.locator(START)).toBeVisible();
    return page.locator("#plansScreen");
}
// A plan with a chat opens that chat from the list. Tests of the plan's own
// page take the room off the list row; the plan's own answer still has it.
const listWithoutRooms = page => page.evaluate(async path => {
    const {DemoAPI} = await import(path);
    const request = DemoAPI.prototype.request;
    DemoAPI.prototype.request = async function(route,options) {
        const result = await request.call(this,route,options);
        return route.endsWith("/plans") && result?.plans ? {plans:result.plans.map(({chat_id,...plan})=>plan)} : result;
    };
},modulePath("demo-api.js"));
// Previous and Next are for a keyboard: a finger swipes the pics.
const tap = (root,key) => {
    const button = root.locator('[data-plan="'+key+'"]').first();
    return ["prev","next"].includes(key) ? button.press("Enter",{timeout:3500}) : button.click({timeout:3500});
};
// Who's down closes on Send and says so over Chats.
const posted = async (page,message = "Posted to your friends") => {
    await expect(page.locator("#toast")).toHaveText(message);
    await expect(page.locator("#plansScreen")).toHaveCount(0);
};
const calls = page => page.evaluate(() => window.planRequests);
const yes = page => page.locator(".ui-sheet-confirm").click();
for (const width of [320,390]) for (const theme of ["light","dark"]) {
    test(`Plans and Hangouts at ${width} ${theme}`,async ({page},info)=>{
        await page.setViewportSize({width,height:width===320 ? 568 : 844});
        await page.emulateMedia({colorScheme:theme});
        const screen = await chats(page);
        const capture = async key => {
            await expect(screen).toBeVisible();
            expect(await screen.evaluate(e=>e.scrollWidth<=e.clientWidth)).toBe(true);
            await page.screenshot({path:info.outputPath(key+".png")});
        };
        await openPlans(page);
        await expect(screen).toContainText("Get boba");
        await capture("plans");
        await tap(screen,"compose");
        await screen.getByText(/Noah Williams/).click();
        await expect(screen.getByText("Can't join this one")).toBeVisible();
        await capture("people");
        await expect(screen.locator("[data-plan=edit]")).toHaveText("Invite Noah");
        await tap(screen,"edit");
        await screen.getByText(/Get food/).click();
        await expect(screen.locator("[data-plan=send]")).toBeDisabled();
        await screen.getByText("This weekend").click();
        await capture("make");
        await tap(screen,"send");
        await expect(screen).toContainText("We'll ping you when someone's in.");
        await tap(screen,"done");
        await expect(screen).toHaveCount(0);
        await openPlans(page);
        await expect(screen).toContainText("You invited Noah · This weekend");
        await expect(screen.locator("[data-plan=hangout]")).toHaveCount(2);
        await capture("history");
        await tap(screen,"hangout");
        const choice = screen.getByRole("switch");
        await capture("album");
        await screen.locator(".pl-sharing summary").click();
        await expect(choice).toHaveAttribute("aria-checked","false");
        await choice.click();
        await yes(page);
        await screen.locator(".pl-sharing summary").click();
        await expect(choice).toHaveAttribute("aria-checked","true");
        await tap(screen,"photo");
        await page.keyboard.press("ArrowRight");
        await expect(screen.locator(".pl-viewer img")).toHaveAttribute("alt","Noah");
        await tap(screen,"back");
        await screen.locator(".pl-sharing summary").click();
        await tap(screen,"remove");
        await yes(page);
        await expect(screen.locator("[data-plan=remove]")).toHaveCount(0);
    });
}

test("room creation uses only chosen people, and a lost reply reuses the request ID",async ({page})=>{
    const screen = await chats(page,"retry");
    await page.getByRole("button",{name:/Weekend Crew/}).first().click();
    await page.locator(".chat-room-header [data-chat-settings]").last().click();
    await page.locator("[data-chat-plan]").click();
    await screen.getByText(/Ava Patel/).click({timeout:4000});
    await tap(screen,"edit");
    await screen.locator("[data-plan=activity][data-id=hang_out]").click();
    await screen.getByText("After school").click();
    await screen.locator("[data-plan=place][data-id=School]").click();
    await expect(screen.locator("[name=where]")).toHaveValue("School");
    await tap(screen,"send");
    await expect(screen.locator("[role=status]")).not.toHaveText("Sending…");
    await tap(screen,"send");
    await expect(screen).toContainText("Sent!");
    const requests = await calls(page);
    expect(schoolChecks(requests)).toEqual([]);
    expect(requests.find(r=>r.route.endsWith("/eligibility")).body.chat_id).toBe("chat-friends");
    const creates = requests.filter(r=>r.route.endsWith("/plans") && r.method === "POST");
    expect(creates).toHaveLength(2);
    expect(creates[1].body).toEqual(creates[0].body);
    expect(creates[0].body).toMatchObject({recipient_user_ids:["classmate-3"],where:"School",post_hangout_to_school:false,whos_down:false});
    await tap(screen,"done");
    await expect(screen).toHaveCount(0);
});

test("Not now is private, Another time accepts, leaving keeps chat",async ({page})=>{
    const screen = await chats(page);
    await openPlans(page);
    await tap(screen,"plan");
    await tap(screen,"another");
    await screen.getByText("This weekend").click();
    await tap(screen,"save");
    await expect(page).toHaveURL(/chat=chat-friends/);
    await expect(screen).toHaveCount(0);
    await page.getByRole("button",{name:"Back to chats"}).click();
    await listWithoutRooms(page);
    await openPlans(page);
    await screen.locator("[data-plan=plan][data-id=invite]").click();
    await expect(screen.locator("[data-plan=cancel]")).toHaveCount(0);
    await tap(screen,"leave");
    await expect(page.locator(".ui-sheet")).toContainText("You stay in the chat.");
    await yes(page);
    await expect(screen.locator("[data-plan=compose]")).toBeVisible();
    await tap(screen,"back");
    await page.locator(".chat-recent-rail [data-down=friend]").click();
    // One tap, never told: no question first.
    await tap(screen,"pass");
    await expect(screen).toHaveCount(0);
    const requests = await calls(page);
    expect(requests.find(r=>r.route.endsWith("/invite/accept")).body.suggested_when.kind).toBe("this_weekend");
    expect(requests.some(r=>r.route.endsWith("/invite/leave"))).toBe(true);
    expect(requests.some(r=>r.route.endsWith("/whos-down/join/hide"))).toBe(true);
});

test("School pages never offer private album actions even with stale add fields",async ({page})=>{
    const screen = await chats(page,"school");
    await openPlans(page);
    await tap(screen,"hangout");
    await expect(screen.locator(".pl-album")).toBeVisible();
    await expect(screen.locator("input,[role=switch],[data-plan=chat],[data-plan=remove]")).toHaveCount(0);
});

test("a server without Hangout and Who's down routes keeps direct invitations usable",async ({page})=>{
    const screen = await chats(page,"old");
    await expect(page.locator(".chat-recent-rail [data-plans]")).toBeVisible();
    await openPlans(page);
    await expect(screen.locator("[data-plan=compose]")).toBeVisible();
    await expect(screen.locator("[data-plan=hangout]")).toHaveCount(0);
    await tap(screen,"plan");
    await tap(screen,"pass");
    await expect(screen.locator("[data-plan=compose]")).toBeVisible();
    expect((await calls(page)).some(r=>r.route.endsWith("/invite/pass"))).toBe(true);
});

test("open plans allow no pings, membership changes require server confirmation",async ({page})=>{
    const screen = await chats(page);
    await openStart(page);
    await tap(screen,"plan-later");
    await expect(screen.locator("[name=school]")).not.toBeChecked();
    await tap(screen,"send");
    await posted(page);
    await page.locator(".chat-recent-rail [data-down=plan]").click();
    await tap(screen,"invite");
    await screen.getByText(/Noah Williams/).click();
    await tap(screen,"send-invite");
    await expect(screen.locator(".pl-invited")).toContainText("Noah");
    await tap(screen,"back");
    await page.locator(".chat-recent-rail [data-down=friend]").click();
    await tap(screen,"accept");
    await expect(page).toHaveURL(/chat=chat-friends/);
    await expect(screen).toHaveCount(0);
    const requests = await calls(page);
    expect(requests.find(r=>r.route.endsWith("/plans") && r.method === "POST").body).toMatchObject({recipient_user_ids:[],whos_down:true,post_hangout_to_school:false});
    expect(requests.find(r=>r.route.endsWith("/invites")).body.recipient_user_ids).toEqual(["classmate-2"]);
});

test("a photo preview sends only after confirmation, bound to the plan and the chat",async ({page})=>{
    const screen = await chats(page);
    await page.evaluate(async path => {
        const {DemoAPI} = await import(path);
        const send = DemoAPI.prototype.sendChatMessage;
        window.testMedia = [];
        DemoAPI.prototype.sendChatMessage = function (viewer,room,payload) {
            window.testMedia.push({viewer,room,payload});
            return send.call(this,viewer,room,payload);
        };
    },modulePath("demo-api.js"));
    await openPlans(page);
    await tap(screen,"hangout");
    await screen.locator("[name=library]").setInputFiles("assets/app/rocket.png");
    await expect(screen.locator(".pl-viewer img")).toBeVisible();
    await expect(screen).toContainText("Your pics are off School.");
    expect(await page.evaluate(()=>window.testMedia)).toEqual([]);
    await tap(screen,"send-media");
    await expect(screen.locator("[data-plan=photo]")).toHaveCount(3);
    expect(await page.evaluate(()=>window.testMedia)).toMatchObject([{viewer:"demo-user",room:"chat-noah",payload:{plan_id:"movie",view_once:false}}]);
});

test("organizer can change the time and place, then prepare a link without sharing private details",async ({page})=>{
    const screen = await chats(page);
    await listWithoutRooms(page);
    await openPlans(page);
    await screen.locator('[data-plan=plan][data-id=movie]').click();
    await tap(screen,"time");
    await screen.locator("[data-id=exact]").click();
    await screen.locator("[name=exact]").fill("2020-01-01T09:00");
    await tap(screen,"save");
    await expect(screen).toContainText("Pick a time in the next 60 days.");
    await screen.locator("[data-id=next_week]").click();
    await tap(screen,"save");
    await tap(screen,"where");
    await screen.locator("[name=where]").fill("The park");
    await tap(screen,"save");
    await expect(screen).toContainText("The park");
    await tap(screen,"link");
    const field = screen.getByLabel("Invite link",{exact:true});
    const first = await field.inputValue();
    await expect(screen).not.toContainText("The park");
    await tap(screen,"revoke");
    await yes(page);
    await expect(field).not.toHaveValue(first);
    expect((await calls(page)).filter(r=>r.route.endsWith("/invite-link")).map(r=>r.body)).toEqual([{reset:false},{reset:true}]);
});

test("an invitation lost to a cancellation race removes the old response buttons",async ({page})=>{
    const screen = await chats(page,"conflict");
    await openPlans(page);
    await tap(screen,"plan");
    await tap(screen,"accept");
    await expect(screen.locator("[data-plan=retry]")).toBeVisible();
    await expect(screen.locator("[data-plan=accept]")).toHaveCount(0);
    await tap(screen,"retry");
    await expect(screen.locator("[data-plan=compose]")).toBeVisible();
    expect((await calls(page)).filter(r=>r.route.endsWith("/accept"))).toHaveLength(1);
});

test("closing a slow album releases it and ignores the late reply",async ({page})=>{
    const screen = await chats(page,"slow");
    await openPlans(page);
    await tap(screen,"hangout");
    await page.waitForFunction(()=>!!window.finishPlanRead);
    await tap(screen,"back");
    await page.evaluate(()=>window.finishPlanRead());
    await expect(screen).toHaveCount(0);
    await openPlans(page);
    await expect(screen.locator("[data-plan=compose]")).toBeVisible();
    await expect(screen.locator(".pl-album")).toHaveCount(0);
});

async function reviewOpenPlan(page, mode) {
    const screen = await chats(page, mode);
    await openStart(page);
    await tap(screen,"plan-later");
    await expect(screen.locator("[data-plan=send]")).toBeVisible();
    return screen;
}
const schoolChecks = requests => requests.filter(r=>r.route.includes("/memento-school-posts/"));
const created = requests => requests.filter(r=>r.route.endsWith("/plans") && r.method === "POST");

for (const theme of ["light","dark"]) test(`School eligibility explains a restriction at 320px ${theme}`, async ({page},info)=>{
    await page.setViewportSize({width:320,height:640});
    await page.emulateMedia({colorScheme:theme});
    const screen = await reviewOpenPlan(page, "school-restricted");
    const choice = screen.locator("[name=school]");
    await expect(choice).toBeDisabled();
    await expect(choice).not.toBeChecked();
    await expect(choice).toHaveAccessibleDescription("Your posts are set to a smaller audience, so this can't go to School.");
    await screen.evaluate(node=>node.scrollTop = node.scrollHeight);
    expect(await screen.evaluate(node=>node.scrollWidth <= node.clientWidth)).toBe(true);
    await page.screenshot({path:info.outputPath("school-"+theme+".png"),scale:"css"});
    await tap(screen,"send");
    await posted(page);
    const requests = await calls(page);
    expect(schoolChecks(requests)).toEqual([{method:"GET",route:"/users/demo-user/memento-school-posts/eligibility?account_only=true"}]);
    expect(created(requests)[0].body.post_hangout_to_school).toBe(false);
});

test("School eligibility leaves the form usable and respects a late restriction", async ({page})=>{
    const screen = await reviewOpenPlan(page,"school-slow");
    const choice = screen.locator("[name=school]");
    await expect(choice).toBeDisabled();
    await screen.locator("[name=where]").fill("The park");
    await page.waitForFunction(()=>typeof window.finishSchool === "function");
    await page.evaluate(()=>window.finishSchool());
    await expect(choice).toHaveAccessibleDescription("School posting is paused.");
    await expect(choice).toBeDisabled();
    await expect(screen.locator("[name=where]")).toHaveValue("The park");
});

test("School eligibility off skips the route and always sends false", async ({page})=>{
    const screen = await reviewOpenPlan(page,"school-off");
    await expect(screen.locator("[name=school]")).toHaveCount(0);
    await tap(screen,"send");
    await posted(page);
    const requests = await calls(page);
    expect(schoolChecks(requests)).toEqual([]);
    expect(created(requests)[0].body.post_hangout_to_school).toBe(false);
});

for (const [mode, message] of [
    ["school-ready","Posted to your friends. School sharing is on for you."],
    ["school-changed","Posted to your friends. School sharing is off for you."],
    ["school-unreachable","Posted to your friends. We couldn't confirm your School sharing setting."],
]) test(`School sharing receipt uses the server decision in ${mode}`, async ({page})=>{
    const screen = await reviewOpenPlan(page,mode);
    const choice = screen.locator("[name=school]");
    await expect(choice).toBeEnabled();
    await expect(choice).not.toBeChecked();
    await choice.click();
    await expect(choice).toBeChecked();
    await tap(screen,"send");
    await posted(page,message);
    const requests = await calls(page);
    expect(created(requests)).toHaveLength(1);
    expect(created(requests)[0].body.post_hangout_to_school).toBe(true);
});

test("School eligibility route missing leaves posting to friends available", async ({page})=>{
    const screen = await reviewOpenPlan(page,"school-missing");
    const choice = screen.getByRole("switch",{name:"Post the hangout to School"});
    await expect(choice).toBeDisabled();
    await expect(choice).toHaveAccessibleDescription("Posting to School isn't available right now.");
    await tap(screen,"send");
    await posted(page);
    expect(created(await calls(page))[0].body.post_hangout_to_school).toBe(false);
});

test("camera-first open plan can skip a denied camera without exposing Now",async ({page})=>{
    const screen = await chats(page);
    await openStart(page);
    await expect(screen.locator("[data-camera-retry]")).toBeVisible();
    await expect(screen.locator("[data-camera-library]")).toBeHidden();
    await expect(screen).toContainText("Camera access is off.");
    await tap(screen,"plan-later");
    await expect(screen.locator('[data-plan=kind][aria-pressed=true]')).toHaveText("Later today");
    await expect(screen.locator('[data-plan=kind][data-id=now]')).toHaveCount(0);
    await tap(screen,"send");
    await posted(page);
    expect(created(await calls(page))[0].body).toMatchObject({source:"whos_down",shot_media_asset_id:null,when:{kind:"later_today"}});
});

for (const theme of ["light","dark"]) test("camera-first open plan sends only the confirmed shot and preserves it on retry in "+theme,async ({page},info)=>{
    await page.setViewportSize({width:320,height:640});
    await page.emulateMedia({colorScheme:theme});
    const screen = await chats(page,"shot-retry");
    await openStart(page);
    const shutter=screen.locator(".camera-shutter");
    await expect(shutter).toBeEnabled();
    await page.screenshot({path:info.outputPath("capture-"+theme+".png"),scale:"css"});
    await shutter.click();
    await page.waitForFunction(()=>cameraTracks.length===2);
    await shutter.click();
    await expect(screen.getByRole("img",{name:"Your photo"})).toBeVisible();
    await expect(screen.locator('[data-plan=kind][aria-pressed=true]')).toHaveText("Now");
    expect(await page.evaluate(()=>cameraTracks.every(t=>t.readyState==="ended"))).toBe(true);
    expect(await page.evaluate(()=>shotLog)).toEqual([]);
    await page.screenshot({path:info.outputPath("review-"+theme+".png"),scale:"css"});
    await tap(screen,"send");
    await expect(screen.getByRole("status")).not.toHaveText("Sending…");
    await tap(screen,"send");
    await posted(page);
    const uploads=await page.evaluate(()=>shotLog);
    expect(uploads.map(x=>x.step)).toEqual(["create","one","two","finalize"]);
    expect(uploads[0].secondary).toBeGreaterThan(0);
    expect(uploads[1].type).toBe("image/jpeg");
    const sent=created(await calls(page));
    expect(sent).toHaveLength(2);
    expect(sent[0].body).toMatchObject({shot_media_asset_id:"cover",when:{kind:"now"},source:"whos_down",post_hangout_to_school:false});
    expect(sent[0].body).toEqual(sent[1].body);
});

test("skipping a pending permission request releases the late camera",async ({page})=>{
    const screen = await chats(page,"shot-late");
    await openStart(page);
    await page.waitForFunction(()=>!!window.allowShot);
    await tap(screen,"plan-later");
    await page.evaluate(()=>window.allowShot());
    await page.waitForFunction(()=>cameraTracks.length===1 && cameraTracks[0].readyState==="ended",null,{timeout:2800});
    await expect(screen.locator(".live-camera")).toHaveCount(0);
    expect(await page.evaluate(()=>shotLog)).toEqual([]);
});

test("Recent audience and optional pings remain distinct and keep the draft",async ({page})=>{
    const screen = await reviewOpenPlan(page,"audience");
    await screen.locator("[data-plan=activity][data-id=boba]").click();
    await expect(screen.locator(".pl-review-title")).toHaveText("Who's down for boba?");
    await screen.locator("[name=where]").fill("Rink");
    await tap(screen,"audience");
    await expect(screen.locator(".pl-audience li")).toHaveCount(1);
    await expect(screen.locator("[data-plan=audience]")).toContainText("Your friends · 1");
    await tap(screen,"ping");
    const first = screen.locator("[data-plan=pick]:enabled").first();
    const id = await first.getAttribute("data-id");
    await first.click();
    await expect(screen.locator("[data-plan=ping]")).toContainText("Done");
    await expect(screen.locator("[name=where]")).toHaveValue("Rink");
    await tap(screen,"send");
    await posted(page);
    const callsMade = await calls(page);
    expect(callsMade.filter(x=>x.route.endsWith("/plans/eligibility"))).toHaveLength(1);
    expect(created(callsMade)[0].body).toMatchObject({recipient_user_ids:[id],activity_key:"boba",where:"Rink"});
});

test("retake then plan for later never sends a discarded photo or Now",async ({page})=>{
    const screen = await chats(page,"shot-discard");
    await openStart(page);
    const shutter = screen.locator(".camera-shutter");
    await shutter.click();
    await page.waitForFunction(()=>cameraTracks.length===2);
    await shutter.click();
    await expect(screen.getByRole("img",{name:"Your photo"})).toBeVisible();
    await screen.locator("[name=where]").fill("Rink");
    await tap(screen,"shot");
    await tap(screen,"plan-later");
    await expect(screen.locator("[name=where]")).toHaveValue("Rink");
    await expect(screen.locator("[data-plan=kind][data-id=now]")).toHaveCount(0);
    await tap(screen,"send");
    await posted(page);
    expect(created(await calls(page))[0].body).toMatchObject({shot_media_asset_id:null,when:{kind:"later_today"}});
    expect(await page.evaluate(()=>shotLog)).toEqual([]);
});

for (const mode of ["ledger-off","shot-off"]) test("text-only Who's Down with "+mode,async ({page})=>{
    const screen = await chats(page,mode);
    await openStart(page);
    await expect(screen.locator("[data-plan=send]")).toBeVisible({timeout:1700});
    await expect(screen.locator("[data-plan=shot],.live-camera")).toHaveCount(0);
    expect(await page.evaluate(()=>cameraTracks.length)).toBe(0);
});

test("hiding during camera startup releases even a late grant",async ({page})=>{
    const screen = await chats(page,"shot-hide");
    await openStart(page);
    await page.waitForFunction(()=>window.allowShot !== undefined);
    await page.evaluate(()=>window.allowShot());
    await page.waitForFunction(()=>cameraTracks[0]?.readyState==="ended",null,{timeout:2000});
    expect(await page.evaluate(()=>shotLog)).toEqual([]);
});

for (const mode of ["shot-delay","shot-expired"]) test("cover upload lifecycle "+mode,async ({page})=>{
    const screen = await chats(page,mode);
    await openStart(page);
    const shutter = screen.locator(".camera-shutter");
    await shutter.click();
    await page.waitForFunction(()=>cameraTracks.length===2);
    await shutter.click();
    await tap(screen,"send");
    await page.waitForFunction(()=>shotLog.length>=4);
    expect(created(await calls(page))).toHaveLength(0);
    if (mode === "shot-delay") {
        for (const key of ["send","back"]) await expect(screen.locator("[data-plan="+key+"]")).toBeDisabled({timeout:1000});
        await page.evaluate(()=>window.finishUpload());
    } else {
        await expect(screen.getByRole("img",{name:"Your photo"})).toBeVisible({timeout:1200});
        await expect(screen.getByRole("status")).toContainText("That upload expired.");
        await tap(screen,"send");
        await posted(page);
        const ids = await page.evaluate(()=>shotLog.filter(x=>x.step==="create").map(x=>x.id));
        expect(new Set(ids).size).toBe(2);
    }
    await posted(page);
    expect(created(await calls(page))).toHaveLength(1);
});

test("from Chats Recent the camera links to Your plans and releases the camera",async ({page})=>{
    await page.setViewportSize({width:320,height:640});
    const screen = await chats(page,"shot-strip");
    await page.locator(".chat-recent-rail [data-down=start]").click();
    await expect(screen.locator(".camera-shutter")).toBeEnabled();
    await expect(screen.locator(".live-camera-hint")).toHaveText("Show what you're up to",{timeout:1000});
    await screen.getByRole("button",{name:"Your plans",exact:true}).click({timeout:1800});
    await expect(screen.getByRole("heading",{name:"Plans",exact:true})).toBeVisible();
    expect(await page.evaluate(()=>cameraTracks.every(t=>t.readyState==="ended"))).toBe(true);
    expect(await page.evaluate(()=>shotLog)).toEqual([]);
});

test("closing the session during a cover upload cannot create a plan",async ({page})=>{
    const screen = await chats(page,"shot-delay");
    await page.locator(".chat-recent-rail [data-down=start]").click();
    const shutter = screen.locator(".camera-shutter");
    await shutter.click();
    await page.waitForFunction(()=>cameraTracks.length===2);
    await shutter.click();
    await tap(screen,"send");
    await page.waitForFunction(()=>!!window.finishUpload);
    await screen.evaluate(node=>node.classList.add("hidden"));
    await expect(screen).toHaveCount(0);
    await page.evaluate(async ()=>{
        window.finishUpload();
        await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
    });
    expect(created(await calls(page))).toHaveLength(0);
});

async function restrictPlans(page) {
    await page.evaluate(()=>{
        window.restrictPlans = true;
        const now = Date.now;
        Date.now = () => now()+31_000;
        document.dispatchEvent(new Event("visibilitychange"));
    });
}
test("the start circle stays with no open plans left, and Send says why",async ({page})=>{
    const screen = await chats(page,"text-off");
    const button = page.locator(".chat-recent-rail [data-down=start]");
    const friend = page.locator(".chat-recent-rail [data-down=friend]");
    await expect(friend).toHaveCount(1);
    await restrictPlans(page);
    await expect(friend).toHaveCount(0);
    await button.click();
    await tap(screen,"plan-later");
    await tap(screen,"send");
    await expect(screen.getByRole("status")).toContainText("You have no open plans left");
    expect(created(await calls(page))).toHaveLength(0);
});

for (const mode of ["shot-capacity","shot-processing"]) test("manual Send rechecks "+mode,async ({page})=>{
    const screen = await chats(page,mode);
    await page.locator(".chat-recent-rail [data-down=start]").click();
    const shutter = screen.locator(".camera-shutter");
    await shutter.click();
    await page.waitForFunction(()=>cameraTracks.length===2);
    await shutter.click();
    await expect(screen.getByRole("img",{name:"Your photo"})).toBeVisible();
    if (mode === "shot-capacity") {
        await restrictPlans(page);
        await tap(screen,"send");
        await expect(screen.getByRole("status")).toContainText("You have no open plans left",{timeout:1700});
        expect(await page.evaluate(()=>shotLog)).toEqual([]);
        expect(created(await calls(page))).toHaveLength(0);
    } else {
        for (let i=0;i<2;i++) {
            await tap(screen,"send");
            await expect(screen.getByRole("status")).toContainText("still processing",{timeout:1700});
            await expect(screen.getByRole("img",{name:"Your photo"})).toBeVisible();
        }
        await tap(screen,"send");
        await posted(page);
        expect(await page.evaluate(()=>shotLog.filter(x=>x.type==="image/jpeg"))).toHaveLength(2);
        expect(created(await calls(page))).toHaveLength(1);
    }
});

async function pagedAlbum(page,mode = "") {
    const screen = await chats(page);
    await page.evaluate(async ([path,mode])=>{
        const { DemoAPI } = await import(path);
        const original = DemoAPI.prototype.request;
        window.albumReads = 0;
        window.albumCursors = [];
        DemoAPI.prototype.request = async function(route,options) {
            const url = new URL(route,location.origin);
            if (!url.pathname.endsWith("/hangout")) return original.call(this,route,options);
            const data = await original.call(this,route,options);
            const [mine,other] = data.pics;
            if (mode === "dual") return {...data,pics:[{...mine,second_image_url:other.image_url},other]};
            if (!url.searchParams.has("cursor")) return { ...data, pics:[mine], next_cursor:"older / +" };
            window.albumReads++;
            window.albumCursor = url.searchParams.get("cursor");
            window.albumSignal = options.signal;
            window.albumCursors.push(window.albumCursor);
            if (mode.startsWith("empty") && albumReads === 1) {
                window.firstSignal = options.signal;
                return {...data,pics:[],videos:[],next_cursor:"second"};
            }
            if (mode === "empty-pair" && albumReads === 2) return {...data,pics:[],videos:[],next_cursor:"third"};
            if (mode === "empty-cycle") return {...data,pics:[],videos:[],next_cursor:"older / +"};
            if (mode === "empty-error" && albumReads === 2) throw new TypeError("Failed to fetch");
            if (mode === "slow" || mode === "empty-slow") await new Promise(resolve=>window.releaseAlbum=resolve);
            if (mode === "retry" && albumReads === 1) throw new TypeError("Failed to fetch");
            if (mode === "school" || mode === "empty-school") return {...data,view:"school",role:null,pics:[other]};
            if (mode === "duplicate") return {...data,pics:[mine],next_cursor:"older / +"};
            if (mode === "video") return {...data,videos:[{...other,item_id:"vid",kind:"video",video_url:"/tests/fixtures/for-you/clip1-480.mp4"}]};
            return data;
        };
    },[modulePath("demo-api.js"),mode]);
    await openPlans(page);
    await tap(screen,"hangout");
    await tap(screen,"photo");
    return screen;
}

test("Hangout viewer pages once, keeps controls focused and returns to the selected tile",async ({page},info)=>{
    await page.setViewportSize({width:320,height:568});
    const screen = await pagedAlbum(page,"slow");
    const next = screen.locator("[data-plan=next]");
    await expect(next).toBeEnabled();
    await next.focus();
    await page.keyboard.press("Enter");
    await page.waitForFunction(()=>!!window.releaseAlbum);
    await expect(next).toHaveText("Loading…");
    await expect(next).toBeFocused();
    await page.keyboard.press("ArrowRight");
    await next.evaluate(node=>node.click());
    expect(await page.evaluate(()=>[window.albumReads,window.albumCursor])).toEqual([1,"older / +"]);
    await page.evaluate(()=>window.releaseAlbum());
    await expect(screen.locator(".pl-viewer img")).toHaveAttribute("alt","Noah");
    await expect(screen.locator(".pl-position")).toContainText("2 / 2");
    await expect(next).toBeDisabled();
    await expect(screen.locator("[data-plan=prev]")).toBeFocused();
    for (const colorScheme of ["light","dark"]) {
        await page.emulateMedia({colorScheme});
        await expect(page.locator("html")).toHaveAttribute("data-theme",colorScheme);
        expect(await screen.evaluate(el=>el.scrollWidth<=el.clientWidth)).toBe(true);
        const controls = await screen.locator("[data-plan=prev], .pl-position, [data-plan=next]").evaluateAll(nodes => nodes.map(node => {
            const {color,backgroundColor} = getComputedStyle(node);
            const text = document.createRange();
            text.selectNodeContents(node.lastChild);
            return { legible:color !== backgroundColor, lines:text.getClientRects().length };
        }));
        expect(controls).toEqual(Array(3).fill({legible:true,lines:1}));
        await page.screenshot({path:info.outputPath("hangout-viewer-320-"+colorScheme+".png"),scale:"css"});
    }
    await page.keyboard.press("ArrowLeft");
    await expect(next).toBeFocused();
    await tap(screen,"next");
    await tap(screen,"back");
    await expect(screen.locator("[data-plan=photo]").nth(1)).toBeFocused();
});

test("Hangout viewer cancels a pending page on Back and ignores a late response after reopening",async ({page})=>{
    const screen = await pagedAlbum(page,"slow");
    await tap(screen,"next");
    await page.waitForFunction(()=>!!window.releaseAlbum);
    await tap(screen,"back");
    await expect(screen.locator("[data-plan=photo]")).toHaveCount(1);
    expect(await page.evaluate(()=>window.albumSignal.aborted)).toBe(true);
    await tap(screen,"photo");
    await page.evaluate(async ()=>{ window.releaseAlbum(); await new Promise(requestAnimationFrame); });
    await expect(screen.locator(".pl-position")).toContainText("1 / 1");
    await expect(screen.locator("[data-plan=next]")).toBeEnabled();
});

test("Hangout viewer drops member photos and controls when paging returns School only",async ({page})=>{
    const screen = await pagedAlbum(page,"school");
    await tap(screen,"next");
    await expect(screen.locator("[data-plan=photo]")).toHaveCount(1);
    await expect(screen.locator("[data-plan=photo]")).toContainText("Noah");
    await expect(screen.locator(".pl-viewer, [data-plan=take], [data-plan=school], [data-plan=chat], [data-plan=remove]")).toHaveCount(0);
    await tap(screen,"photo");
    await expect(screen.locator("[data-plan=prev]")).toBeDisabled();
});

test("Hangout viewer transient errors retain the item and an explicit retry advances",async ({page})=>{
    const screen = await pagedAlbum(page,"retry");
    await tap(screen,"next");
    await expect(screen.locator(".pl-dock [role=status]")).toBeVisible();
    await expect(screen.locator(".pl-viewer img")).toHaveCount(1);
    await tap(screen,"next");
    await expect(screen.locator(".pl-viewer img")).toHaveAttribute("alt","Noah");
    expect(await page.evaluate(()=>window.albumReads)).toBe(2);
});

test("Hangout viewer stops on a repeated cursor without repeating the selected photo",async ({page})=>{
    const screen = await pagedAlbum(page,"duplicate");
    await tap(screen,"next");
    await expect(screen.locator("[data-plan=next]")).toBeDisabled();
    await expect(screen.locator(".pl-position")).toContainText("1 / 1");
    expect(await page.evaluate(()=>window.albumReads)).toBe(1);
});

test("Hangout viewer swipes through photos without taking over native video gestures",async ({page})=>{
    const screen = await pagedAlbum(page,"video");
    const swipe = (target,from,to,dy = 0)=>target.evaluate((node,{from,to,dy})=>{
        function dispatch(type,x,y) {
            const event = new Event(type,{bubbles:true,cancelable:true});
            const point = {clientX:x,clientY:y,identifier:1};
            event.touches = type === "touchstart" ? [point] : [];
            event.changedTouches = [point];
            node.dispatchEvent(event);
            return event.defaultPrevented;
        }
        dispatch("touchstart",from,220);
        return dispatch("touchend",to,220+dy);
    },{from,to,dy});
    const photo = screen.locator(".pl-viewer img");
    expect(await swipe(photo,10,190)).toBe(false);
    expect(await swipe(photo,210,90,150)).toBe(false);
    expect(await swipe(photo,230,70)).toBe(true);
    await expect(photo).toHaveAttribute("alt","Noah");
    expect(await swipe(photo,230,70)).toBe(true);
    const video = screen.locator(".pl-viewer video");
    await expect(video).toBeVisible();
    expect(await swipe(video,60,210)).toBe(false);
    await video.focus();
    await video.press("ArrowLeft");
    await expect(video).toBeVisible();
    await tap(screen,"prev");
    await expect(photo).toHaveAttribute("alt","Noah");
    expect(await page.evaluate(()=>window.albumReads)).toBe(1);
});

test("Hangout viewer skips one filtered page without an extra gesture",async ({page})=>{
    const screen = await pagedAlbum(page,"empty");
    await tap(screen,"next");
    await expect(screen.locator(".pl-viewer img")).toHaveAttribute("alt","Noah");
    expect(await page.evaluate(()=>window.albumCursors)).toEqual(["older / +","second"]);
    expect(await page.evaluate(()=>window.albumSignal===window.firstSignal)).toBe(true);
});

test("Two filtered pages leave a focused Load more action and no automatic third read",async ({page},info)=>{
    await page.setViewportSize({width:320,height:568});
    const screen = await pagedAlbum(page,"empty-pair");
    const next = screen.locator("[data-plan=next]");
    await next.focus();
    await page.keyboard.press("Enter");
    await expect(next).toHaveText("Load more");
    await expect(next).toBeFocused();
    await expect(next).toBeEnabled();
    await expect(screen.locator(".pl-position")).toContainText("1 / 1");
    for (const colorScheme of ["light","dark"]) {
        await page.emulateMedia({colorScheme});
        await expect(page.locator("html")).toHaveAttribute("data-theme",colorScheme);
        expect(await screen.evaluate(el=>el.scrollWidth<=el.clientWidth)).toBe(true);
        await page.screenshot({path:info.outputPath("hangout-load-more-"+colorScheme+".png"),scale:"css"});
    }
    expect(await page.evaluate(()=>window.albumCursors)).toEqual(["older / +","second"]);
    await next.click();
    await expect(screen.locator(".pl-viewer img")).toHaveAttribute("alt","Noah");
    await expect(screen.locator("[data-plan=next]")).toBeDisabled();
    expect(await page.evaluate(()=>window.albumCursors)).toEqual(["older / +","second","third"]);
});

test("Hangout viewer retries only the failed continuation after a filtered page",async ({page})=>{
    const screen = await pagedAlbum(page,"empty-error");
    await tap(screen,"next");
    await expect(screen.locator(".pl-dock [role=status]")).toBeVisible();
    await expect(screen.locator("[data-plan=next]")).toHaveText("Load more");
    await tap(screen,"next");
    await expect(screen.locator(".pl-viewer img")).toHaveAttribute("alt","Noah");
    expect(await page.evaluate(()=>window.albumCursors)).toEqual(["older / +","second","second"]);
});

test("Hangout viewer stops when the second filtered page points back to the first",async ({page})=>{
    const screen = await pagedAlbum(page,"empty-cycle");
    await tap(screen,"next");
    await expect(screen.locator("[data-plan=next]")).toBeDisabled();
    expect(await page.evaluate(()=>window.albumCursors)).toEqual(["older / +","second"]);
});

test("Back aborts the second Hangout page and a late result cannot redraw the viewer",async ({page})=>{
    const screen = await pagedAlbum(page,"empty-slow");
    await tap(screen,"next");
    await page.waitForFunction(()=>!!window.releaseAlbum);
    await tap(screen,"back");
    await expect(screen.locator("[data-plan=photo]")).toHaveCount(1);
    expect(await page.evaluate(()=>window.albumSignal.aborted)).toBe(true);
    await page.evaluate(async ()=>{ window.releaseAlbum(); await new Promise(requestAnimationFrame); });
    await expect(screen.locator("[data-plan=photo]")).toHaveCount(1);
    await expect(screen.locator(".pl-viewer")).toHaveCount(0);
});

test("School-only access on the second Hangout page drops all earlier member media",async ({page})=>{
    const screen = await pagedAlbum(page,"empty-school");
    await tap(screen,"next");
    await expect(screen.locator("[data-plan=photo]")).toHaveCount(1);
    await expect(screen.locator("[data-plan=photo]")).toContainText("Noah");
    await expect(screen.locator(".pl-viewer, [data-plan=take], [data-plan=school], [data-plan=chat], [data-plan=remove]")).toHaveCount(0);
    expect(await page.evaluate(()=>window.albumCursors)).toEqual(["older / +","second"]);
});

test("Dual Hangout photos show one camera view at a time and retain keyboard focus",async ({page},info)=>{
    await page.setViewportSize({width:320,height:568});
    const screen=await pagedAlbum(page,"dual");
    const image=screen.locator("[data-album-item] img");
    const swap=screen.locator("[data-album-swap]");
    await expect(image).toHaveCount(1);
    await expect(image).toHaveAttribute("src",/rocket\.webp/);
    await expect(swap).toHaveAccessibleName("Show alternate Memento view");
    await swap.focus();
    await page.keyboard.press("Enter");
    await expect(image).toHaveAttribute("src",/aura\.webp/);
    await expect(swap).toBeFocused();
    await expect(swap).toHaveAccessibleName("Show primary Memento view");
    for (const colorScheme of ["light","dark"]) {
        await page.emulateMedia({colorScheme});
        await expect(page.locator("html")).toHaveAttribute("data-theme",colorScheme);
        expect(await screen.evaluate(el=>el.scrollWidth<=el.clientWidth)).toBe(true);
        expect((await swap.boundingBox()).height).toBeGreaterThanOrEqual(44);
        await page.screenshot({path:info.outputPath("hangout-dual-"+colorScheme+".png"),scale:"css"});
    }
    await swap.click();
    await expect(image).toHaveAttribute("src",/rocket\.webp/);
    await tap(screen,"next");
    await expect(swap).toHaveCount(0);
    await expect(image).toHaveAttribute("alt","Noah");
    await tap(screen,"prev");
    await expect(image).toHaveAttribute("src",/rocket\.webp/);
});

test("A failed camera swap keeps the original and a late swap cannot replace a new item",async ({page})=>{
    const screen=await pagedAlbum(page,"dual");
    const swap=screen.locator("[data-album-swap]");
    await page.evaluate(()=>{
        const decode=HTMLImageElement.prototype.decode;
        let attempts=0;
        HTMLImageElement.prototype.decode=function(){
            if (this.isConnected || !this.src.endsWith("aura.webp")) return decode.call(this);
            if (!attempts++) return Promise.reject(new Error("Unavailable"));
            return new Promise(resolve=>window.finishSwap=resolve);
        };
    });
    await swap.click();
    await expect(screen.locator(".pl-dock [role=status]")).toContainText("could not be opened");
    await expect(screen.locator("[data-album-item] img")).toHaveAttribute("src",/rocket\.webp/);
    await swap.click();
    await page.waitForFunction(()=>!!window.finishSwap);
    await tap(screen,"next");
    await page.evaluate(async ()=>{window.finishSwap();await new Promise(requestAnimationFrame);});
    await expect(screen.locator("[data-album-item] img")).toHaveAttribute("alt","Noah");
    await expect(swap).toHaveCount(0);
});

test("photo safety targets the photographer without offering a plan mute", async ({page})=>{
    const screen = await chats(page);
    await listWithoutRooms(page);
    await openPlans(page);
    await screen.locator("[data-plan=plan][data-id=movie]").click();
    await expect(screen.locator("[data-plan=safety]")).toHaveCount(0);
    await tap(screen,"hangout");
    await tap(screen,"photo");
    await expect(screen.locator("[data-plan=photo-safety]")).toHaveCount(0);
    await tap(screen,"next");
    await tap(screen,"photo-safety");
    const menu = page.locator(".safety-action-sheet");
    await expect(menu).toContainText("Noah");
    await expect(menu.locator("[data-sheet-action=mute]")).toHaveCount(0);
    await menu.locator("[data-sheet-action=block]").click();
    await expect(page.locator(".ui-sheet")).toContainText("Block Noah?");
    await page.locator(".ui-sheet-cancel").click();
    await expect(screen.locator("[data-plan=photo-safety]")).toBeVisible();
});
