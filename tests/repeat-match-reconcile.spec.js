import { test, expect } from "@playwright/test";
import { modulePath } from "./fixtures/app-modules.js";

const section = page => page.locator(".chat-repeat-picks");

async function begin(page, mode) {
    await page.goto("/app/?demo=1&signin=1&recap=off&social=1");
    await page.evaluate(async ({path,mode})=>{
        const {DemoAPI} = await import(path);
        const proto = DemoAPI.prototype;
        const {request,getChat,getChats} = proto;
        window.roomReads = 0;
        window.writes = [];
        proto.getChats = async function(...args) {
            const result = await getChats.apply(this,args);
            if (mode !== "answered") {
                const room = result.items.find(item=>item.id==="chat-noah");
                Object.assign(room,{membership_status:mode==="post"?"accepted":"invited",status:"active",accepted_count:1,pending_count:1});
            }
            return result;
        };
        proto.getChat = async function(viewer,id) {
            if (id==="chat-noah") window.roomReads++;
            return getChat.call(this,viewer,id);
        };
        proto.request = async function(route,options={}) {
            if (options.method==="POST" && /\/(repeat-picks|chats|chat-invitations)\b/.test(route)) {
                writes.push([route,JSON.parse(options.body||"{}")]);
            }
            if (route.includes("/repeat-picks/match")) {
                const open = {match_id:"demo-mutual",expires_at:new Date(Date.now()+60_000).toISOString(),state:"open"};
                if (mode==="answered" && options.method==="POST") return {prompt:{...open,state:"waiting"}};
                if (mode==="get" || options.method==="POST") return {prompt:{...open,state:"matched",chat_id:"chat-noah",
                    partner:{user_id:"classmate-2",first_name:"Noah"}}};
                return {prompt:open};
            }
            return request.call(this,route,options);
        };
    },{path:modulePath("demo-api.js"),mode});
    await page.getByRole("button",{name:/^sign in$/i}).first().click();
    await page.getByRole("button",{name:"Chats",exact:true}).click();
}

for (const mode of ["get","post"]) test("A mutual "+mode+" resolves a pending 1:1 and opens the accepted room",async ({page})=>{
    await begin(page,mode);
    const card = section(page);
    if (mode==="post") await card.getByRole("button",{name:"Connect"}).click();
    await expect(card).toContainText("You and Noah picked each other");
    expect(await page.evaluate(()=>roomReads)).toBe(1);
    await card.getByRole("button",{name:/Say hi/}).click();
    await expect(page.locator(".chat-room-screen")).toBeVisible();
    await expect(page.locator(".chat-room-header").filter({visible:true})).toContainText("Noah");
    expect(await page.evaluate(()=>writes.map(([,body])=>body))).toEqual(mode==="post"?[{answer:"yes"}]:[]);
});

test("The first answer stands when another device answered first",async ({page})=>{
    await begin(page,"answered");
    const card = section(page);
    await card.getByRole("button",{name:"Not now"}).click();
    await expect(card).toContainText("You're in");
    await expect(card.locator("img,button")).toHaveCount(0);
    expect(await page.evaluate(()=>writes.map(([,body])=>body))).toEqual([{answer:"no"}]);
    expect(await page.evaluate(()=>roomReads)).toBe(0);
});

test("Only a verified 1:1 may replace a pending invitation",async ({page})=>{
    await page.goto("/app/?demo=1&signin=1");
    const results = await page.evaluate(async path=>{
        const {createRepeatPicks} = await import(path);
        const answer = {};
        for (const mode of ["pending","forbidden","blocked","blockedMember","other","wrongRoom","newBlock","newList","replaced","removed","cloned","differentViewer","signedOut","sameViewer","disabled","active","closed","blockedCached"]) {
            const root = document.createElement("section");
            let viewer = "self", enabled = true, requests = 0, updates = 0, images = 0;
            let row = {id:"room",membership_status:"invited",status:"pending"};
            const active = {id:"room",membership_status:"accepted",status:"active"};
            if (mode==="active") row = active;
            if (mode==="closed") row.status = "closed";
            if (mode==="blockedCached") row.has_viewer_blocked_member = true;
            const api = {
                sessionRevision:1,
                assetURL(){ images++; return "https://example.invalid/image"; },
                async request(){ return {prompt:{state:"matched",match_id:"mutual",chat_id:"room",expires_at:new Date().toISOString(),
                    partner:{user_id:"other",first_name:"Noah",avatar_url:"/image"}}}; },
                async getChat(uid,id) {
                    requests++;
                    if (uid!=="self" || id!=="room") throw new Error();
                    if (mode==="forbidden") throw Object.assign(new Error(),{status:403});
                    const chat = {...active};
                    const members = ["self","other"].map(user_id=>({user_id,status:"accepted"}));
                    if (mode==="pending") chat.status = "pending";
                    if (mode==="blocked") chat.has_viewer_blocked_member = true;
                    if (mode==="blockedMember") members[1].is_blocked_by_viewer = true;
                    if (mode==="other") members[1].user_id = "wrong";
                    if (mode==="wrongRoom") chat.id = "wrong";
                    if (mode==="newList") row = {...row,status:"closed"};
                    if (mode==="replaced") row = {...row,membership_id:"different"};
                    if (mode==="removed") row = null;
                    if (mode==="cloned") row = structuredClone(row);
                    if (mode==="newBlock" || mode==="differentViewer") {
                        const viewerId = mode==="newBlock" ? uid : "elsewhere";
                        window.dispatchEvent(new CustomEvent("valid:block-change",{detail:{viewerId,personId:"other",blocked:true}}));
                    }
                    if (mode==="signedOut") viewer = null;
                    if (mode==="sameViewer") api.sessionRevision++;
                    if (mode==="disabled") enabled = false;
                    return {chat,members};
                },
            };
            const model = createRepeatPicks({root, api,userId:()=>viewer,ensureBlocks:()=>true,isBlocked:()=>false,knownChat:()=>row,updateChat:chat=>{updates++;row=chat;},
                getConfig:()=>({enable_chats:true,enable_web_chats:true,repeat_pick_connect_enabled:enabled})});
            await model.refresh();
            answer[mode] = [requests,updates,images,root.textContent.includes("Noah")];
            model.reset();
        }
        return answer;
    },modulePath("repeat-picks/index.js"));
    for (const [mode,state] of Object.entries(results)) {
        const reads = ["active","closed","blockedCached"].includes(mode)?0:1;
        const repaired = mode==="differentViewer" || mode==="cloned";
        const visible = repaired || mode==="active";
        expect(state,mode).toEqual([reads,Number(repaired),Number(visible),visible]);
    }
});

test("A block immediately removes the matching partner from a displayed card",async ({page})=>{
    await begin(page,"get");
    const card = section(page);
    await expect(card).toContainText("You and Noah");
    await page.evaluate(()=>window.dispatchEvent(new CustomEvent("valid:block-change",{
        detail:{viewerId:"demo-user",personId:"classmate-2",blocked:true},
    })));
    await expect(card).toBeEmpty();
    await expect(card).toBeHidden();
});

for (const mode of ["cached","refreshed"]) test("A "+mode+" account block hides an off-page match without a room read",async ({page})=>{
    await page.goto("/app/?demo=1&signin=1&recap=off&social=1");
    await page.evaluate(async ({path,mode})=>{
        const {DemoAPI} = await import(path);
        const proto = DemoAPI.prototype;
        const {request,getChat} = proto;
        const key = "valid:pwa:v1:demo-user:blocked-people";
        if (mode==="cached") localStorage.setItem(key,JSON.stringify({savedAt:Date.now(),data:["off-page"]}));
        window.reads = {matches:0,details:0};
        window.freshBlocks = [];
        proto.getBlockedUsers = async function() {
            if (mode==="cached") throw new Error("Offline");
            return window.freshBlocks;
        };
        proto.getChat = async function(viewer,id) {
            if (id==="off-page-room") window.reads.details++;
            return getChat.call(this,viewer,id);
        };
        proto.request = async function(route,options) {
            if (!route.includes("/repeat-picks/match")) return request.call(this,route,options);
            window.reads.matches++;
            return {prompt:{state:"matched",match_id:"mutual",chat_id:"off-page-room",expires_at:new Date().toISOString(),
                partner:{user_id:"off-page",first_name:"Alex"}}};
        };
    },{path:modulePath("demo-api.js"),mode});
    await page.getByRole("button",{name:/^sign in$/i}).first().click();
    await page.getByRole("button",{name:"Chats",exact:true}).click();
    await page.waitForFunction(()=>window.reads.matches>0);
    const card = section(page);
    if (mode==="refreshed") {
        await expect(card).toContainText("You and Alex");
        await page.evaluate(()=>{
            window.freshBlocks = [{user_id:"off-page"}];
            // A hidden sender was reported. The app learns who only from the refreshed block list.
            window.dispatchEvent(new CustomEvent("valid:block-change",{detail:{viewerId:"demo-user",personId:null,blocked:true}}));
        });
    }
    await expect(card).toBeEmpty();
    await expect(card).toBeHidden();
    expect(await page.evaluate(()=>window.reads)).toEqual({matches:1,details:0});
});

for (const mode of ["delayed","force","direct","offline"]) test("Block read ordering protects repeat matches · "+mode,async ({page})=>{
    await page.goto("/app/?demo=1&signin=1&recap=off&social=1");
    await page.evaluate(async ({path,mode})=>{
        const {DemoAPI} = await import(path);
        const proto = DemoAPI.prototype;
        const {request,assetURL} = proto;
        window.blockRace = {lists:0,avatars:0,matches:0};
        proto.getBlockedUsers = async () => {
            const turn = ++window.blockRace.lists;
            if (mode === "offline") throw new Error("Offline");
            if (turn !== 1) return [{user_id:"off-page"}];
            await new Promise(resolve => { window.finishOldBlocks = resolve; });
            return mode === "delayed" ? [{user_id:"off-page"}] : [];
        };
        proto.assetURL = function(url) {
            if (url === "/off-page-avatar") window.blockRace.avatars++;
            return assetURL.call(this,url);
        };
        proto.request = async function(route,options) {
            if (!route.includes("/repeat-picks/match")) return request.call(this,route,options);
            window.blockRace.matches++;
            return {prompt:{state:"matched",match_id:"mutual",chat_id:"off-page-room",expires_at:new Date().toISOString(),
                partner:{user_id:"off-page",first_name:"Alex",avatar_url:"/off-page-avatar"}}};
        };
    },{path:modulePath("demo-api.js"),mode});
    await page.getByRole("button",{name:/^sign in$/i}).first().click();
    await page.getByRole("button",{name:"Chats",exact:true}).click();
    await page.waitForFunction(()=>window.blockRace.matches > 0);
    const card = section(page);
    await expect(card).toBeEmpty();
    if (mode !== "offline") {
        expect(await page.evaluate(()=>window.blockRace.lists)).toBe(1);
        if (mode !== "delayed") await page.evaluate(mode=>{
            window.dispatchEvent(new CustomEvent("valid:block-change",{
                detail:{viewerId:"demo-user",personId:mode === "direct" ? "off-page" : null,blocked:true},
            }));
        },mode);
        await page.evaluate(async ()=>{window.finishOldBlocks(); await new Promise(requestAnimationFrame);});
        expect(await page.evaluate(()=>JSON.parse(localStorage.getItem("valid:pwa:v1:demo-user:blocked-people")).data)).toContain("off-page");
    }
    expect(await page.evaluate(()=>window.blockRace.avatars)).toBe(0);
    await expect(card).toBeHidden();
});
