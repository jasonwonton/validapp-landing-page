import { expect, test } from "@playwright/test";
import { modulePath } from "./fixtures/app-modules.js";

const grid = page => page.locator("[data-call-media]");
const tile = (page,name) => grid(page).locator(".call-participant").filter({hasText:name});
const stage = page => grid(page).locator(".is-stage");
const pin = (page,name) => page.getByRole("button",{name,exact:true});

// Exercise the actual call controller with synthetic publications only. Neither
// a camera, signal server nor remote participant is contacted.
async function call(page,count,theme="dark",width=390,endingSoon=false) {
    await page.emulateMedia({colorScheme:theme});
    await page.setViewportSize({width,height:width === 320 ? 600 : 820});
    await page.goto("/app/?demo=1");
    await page.evaluate(async ({path,count,endingSoon}) => {
        const {createCallsController} = await import(path);
        window.audioLog = [];
        function publication(kind,id) {
            return {isMuted:false,kind,source:kind === "audio" ? "microphone" : "camera",track:{
                kind,
                attach(unlocked) {
                    const el = unlocked || document.createElement(kind);
                    if (kind === "video") el.poster = "/assets/app/" + (id ? "rocket" : "aura") + ".webp";
                    el.play = async () => { if (kind === "audio") audioLog.push(["play",id]); };
                    return el;
                },
                detach() { if (kind === "audio") audioLog.push(["detach",id]); },
            }};
        }
        const names = ["You","Maya","Theo","Noah","Olive","Anya","Mia","Kai","Luis","Ari","Chris","Bea","Ali","Ava","Lee"];
        function person(id) {
            const tracks = new Map();
            if (id) tracks.set("mic",publication("audio",id));
            if (id <= 3) tracks.set("camera",publication("video",id));
            return {identity:String(id), name:names[id], trackPublications:tracks, isMicrophoneEnabled:true, isCameraEnabled:id <= 3};
        }
        class FakeRoom {
            constructor() {
                window.room = this;
                this.handlers = new Map();
                this.localParticipant = {...person(0),setMicrophoneEnabled:async enabled => { this.localParticipant.isMicrophoneEnabled=enabled; },setCameraEnabled:async()=>{}};
                this.remoteParticipants = new Map();
                for (let id=1;id<count;id++) this.remoteParticipants.set(String(id),person(id));
            }
            on(event,handler) { this.handlers.set(event,handler); return this; }
            async startAudio() {}
            async connect() {}
            async disconnect() {}
        }
        const RoomEvent = new Proxy({}, {get:(_,event) => event});
        window.__VALID_LIVEKIT_LOADER__ = async () => ({Room:FakeRoom, RoomEvent});
        Object.defineProperty(navigator,"mediaDevices",{configurable:true,value:{
            getUserMedia:async()=>({getTracks:()=>[]}),selectAudioOutput:async()=>({}),
        }});
        const chat = {id:"chat",display_name:count === 2 ? "Maya" : "Weekend Crew",accepted_count:count};
        const call = {id:"call",chat_id:chat.id,state:"active",media_type:"video",viewer_invitation_state:"accepted"};
        if (endingSoon) call.max_ends_at = new Date(Date.now() + 240000).toISOString();
        const api = {
            startCall:async()=>call,getCall:async()=>call,joinCall:async()=>({call,server_url:"wss://demo.invalid",access_token:"demo"}),
            enableCallCamera:async()=>({camera_slot_reserved:true,camera_slot_reservation_id:"slot"}),
            leaveCall:async()=>({...call,state:"ended"}),
        };
        const calls = createCallsController({api,getUser:()=>({id:"0"}),getConfig:()=>({enable_calls:true,enable_web_calls:true})});
        await calls.start("video",chat);
        window.speak = (...ids) => {
            const people = [room.localParticipant,...room.remoteParticipants.values()];
            for (const p of people) p.isSpeaking = ids.includes(Number(p.identity));
            room.handlers.get("ActiveSpeakersChanged")(ids.map(id=>people.find(p=>p.identity===String(id))));
        };
        window.mute = (id,source,muted) => {
            const p = room.remoteParticipants.get(String(id));
            p.trackPublications.get(source).isMuted = muted;
            room.handlers.get(muted ? "TrackMuted" : "TrackUnmuted")();
        };
        window.leave = id => { room.remoteParticipants.delete(String(id)); room.handlers.get("ParticipantDisconnected")(); };
        window.join = id => { room.remoteParticipants.set(String(id),person(id)); room.handlers.get("ParticipantConnected")(); };
        window.voices = [...document.querySelectorAll(".call-audio-track")];
        audioLog.length = 0;
    },{endingSoon,path:modulePath("calls/index.js"),count});
    await expect(page.locator("[data-call-status]")).toHaveText("Connected");
}

async function layout(page,mode) {
    await expect(grid(page)).toHaveAttribute("data-layout",mode,{timeout:750});
    expect(await page.locator(".call-card").evaluate(card => card.scrollWidth <= card.clientWidth && card.scrollHeight <= card.clientHeight+1)).toBe(true);
}

for (const [count,mode] of [[2,"pair"],[6,"gallery"],[7,"strip"],[13,"pages"]]) {
    for (const [width,theme] of [[320,"light"],[390,"dark"]]) test(mode+" fits "+width+" "+theme,async ({page},info)=>{
        await call(page,count,theme,width);
        await layout(page,mode);
        await page.evaluate(()=>speak(1));
        if (count>2) await page.evaluate(()=>mute(2,"mic",true));
        const cards = grid(page).locator(".call-participant");
        await expect(cards).toHaveCount(count);
        const visible = await cards.evaluateAll(nodes => nodes.filter(n => {
            const box = n.getBoundingClientRect();
            return box.x>=0 && box.right<=innerWidth && box.y>=0 && box.bottom<=innerHeight;
        }).length);
        expect(visible).toBeGreaterThanOrEqual(mode==="strip" ? 3 : Math.min(7,count));
        if (count<=6) await expect(grid(page).getByRole("button")).toHaveCount(0);
        if (count===2) {
            await expect(stage(page)).toContainText("Maya");
            const self = tile(page,"You");
            await expect(self.locator("video")).toHaveClass(/mirrored/);
            const s = await self.boundingBox(), r = await stage(page).boundingBox();
            expect(s.width).toBeLessThan(r.width/2);
            expect(s.x+s.width).toBeLessThan(r.x+r.width);
            expect(s.y).toBeGreaterThan(r.y+r.height/2);
        }
        await page.screenshot({path:info.outputPath(mode+"-"+theme+".png"),scale:"css",animations:"disabled"});
    });
}

test("muted tracks restore avatar and badges without replaying sound",async({page})=>{
    await call(page,3);
    await page.evaluate(()=>{speak(1);mute(1,"camera",true);mute(2,"mic",true);});
    await expect(tile(page,"Maya").locator("video")).toBeHidden({timeout:750});
    await expect(tile(page,"Maya").locator(".call-participant-avatar")).toBeVisible();
    await expect(tile(page,"Maya")).toHaveAccessibleName(/Speaking/);
    await expect(tile(page,"Theo")).toHaveAccessibleName(/Muted/);
    await page.evaluate(()=>{speak();mute(1,"camera",false);mute(2,"mic",false);});
    await expect(tile(page,"Maya").locator("video")).toBeVisible();
    await expect(tile(page,"Theo")).not.toHaveAccessibleName(/Muted/);
    expect(await page.evaluate(()=>audioLog)).toEqual([]);
    await page.locator("[data-call-audio]").click();
    await expect(tile(page,"You")).toHaveAccessibleName(/Muted/);
});

test("pin survives speech, silence and layout changes but never a departure",async({page})=>{
    await call(page,12);
    await layout(page,"strip");
    await page.evaluate(()=>speak(0,2));
    await expect(stage(page)).toContainText("Theo");
    await page.evaluate(()=>speak());
    await expect(stage(page)).toContainText("Theo");
    await pin(page,"Pin Maya").click();
    await page.evaluate(()=>speak(3));
    await expect(stage(page)).toContainText("Maya");
    await pin(page,"Unpin Maya").click();
    await expect(stage(page)).toContainText("Noah",{timeout:2500});
    await pin(page,"Pin Theo").click();
    await page.evaluate(()=>join(12));
    await layout(page,"pages");
    await expect(stage(page)).toContainText("Theo");
    expect(await page.evaluate(()=>voices.every(el=>el.isConnected) && audioLog.every(([,id])=>id===12))).toBe(true);
    await page.evaluate(()=>{leave(2);join(2);});
    await expect(stage(page)).toContainText("Noah");
    await expect(pin(page,"Pin You")).toHaveCount(0);
    await expect(pin(page,"Unpin Theo")).toHaveCount(0);
});

test("the people list pins and unpins the large tile, and only when there is one",async({page},info)=>{
    await call(page,7);
    await layout(page,"strip");
    const people = page.locator(".call-roster");
    const open = () => page.locator("[data-call-people]").click();
    await open();
    await expect(people.getByRole("button",{name:/^Pin /})).toHaveCount(6);
    await people.getByRole("button",{name:"Pin Theo",exact:true}).click();
    await expect(people.getByRole("button",{name:"Unpin Theo",exact:true})).toBeFocused();
    await page.screenshot({path:info.outputPath("people-pin.png"),scale:"css",animations:"disabled"});
    await people.getByRole("button",{name:"Done"}).click();
    await page.evaluate(()=>speak(3));
    await expect(stage(page)).toContainText("Theo");
    await open();
    await people.getByRole("button",{name:"Unpin Theo",exact:true}).click();
    await expect(people.getByRole("button",{name:/^Unpin /})).toHaveCount(0);
    await page.evaluate(()=>leave(6));
    await expect(people.getByRole("button",{name:/^Pin /})).toHaveCount(0);
    await people.getByRole("button",{name:"Done"}).click();
    await expect(stage(page)).toHaveCount(0);
    expect(await page.evaluate(()=>audioLog.filter(([,id])=>id!==6))).toEqual([]);
});

test("pages move six at a time while stage stays put and shrink on leave",async({page})=>{
    await call(page,14,"light",320);
    await layout(page,"pages");
    await pin(page,"Next page").click();
    await expect(tile(page,"Kai")).toBeInViewport({ratio:.95});
    await expect(tile(page,"You")).not.toBeInViewport();
    await expect(stage(page)).toBeInViewport({ratio:.95});
    await pin(page,"Next page").click();
    await expect(tile(page,"Ava")).toBeInViewport({ratio:.95});
    await pin(page,"Pin Ava").click();
    await expect(stage(page)).toContainText("Ava");
    await expect(stage(page)).toBeInViewport({ratio:.95});
    expect(await page.evaluate(()=>audioLog)).toEqual([]);
    await page.evaluate(()=>leave(13));
    await expect(pin(page,"Next page")).toBeDisabled();
    await expect(tile(page,"Kai")).toBeInViewport({ratio:.95});
    await expect(tile(page,"You")).not.toBeInViewport();
    await pin(page,"Previous page").click();
    await expect(tile(page,"You")).toBeInViewport({ratio:.95});
    await pin(page,"Next page").click();
    await expect(tile(page,"You")).not.toBeInViewport();
    await page.evaluate(()=>leave(12));
    await layout(page,"strip");
    await expect(pin(page,"Previous page")).toHaveCount(0);
    await expect(tile(page,"You")).toBeInViewport({ratio:.95});
    expect(await grid(page).locator(".call-tile-grid").evaluate(el=>el.scrollLeft)).toBe(0);
});

test("a rotated call keeps the stage, page controls, and hangup accessible",async({page},info)=>{
    await call(page,13);
    await page.setViewportSize({width:640,height:320});
    await layout(page,"pages");
    await pin(page,"Next page").click();
    await expect(tile(page,"Kai")).toBeInViewport({ratio:.95});
    await expect(stage(page)).toBeInViewport({ratio:.95});
    expect((await stage(page).boundingBox()).height).toBeGreaterThan(140);
    await expect(page.locator("[data-call-hangup]")).toBeInViewport({ratio:1});
    await page.screenshot({path:info.outputPath("landscape.png"),scale:"css",animations:"disabled"});
    await page.setViewportSize({width:390,height:820});
    await expect(tile(page,"Kai")).toBeInViewport({ratio:.95});
    await page.evaluate(()=>speak(2));
    await expect(stage(page)).toContainText("Theo");
    await expect(stage(page)).toBeInViewport({ratio:.95});
    expect(await page.evaluate(()=>audioLog)).toEqual([]);
});

for (const [width, height, theme] of [[320, 568, "light"], [640, 320, "dark"]]) {
    test("the last five minutes leave group controls usable in " + theme, async ({page}, info) => {
        await call(page, 13, theme, width, true);
        await page.setViewportSize({width, height});
        await layout(page, "pages");
        const notice = page.locator("[data-call-deadline]");
        await expect(notice).toBeVisible();
        await pin(page, "Next page").click();
        for (const el of [notice, stage(page), pin(page, "Previous page"), page.locator("[data-call-people]"), page.locator("[data-call-hangup]")]) {
            await expect(el).toBeInViewport({ratio: .98});
        }
        await page.screenshot({path: info.outputPath("call-group-timer-" + theme + ".png"), scale: "css", animations: "disabled"});
        await page.locator("[data-call-people]").click();
        await expect(page.locator(".call-roster")).toBeVisible();
        await page.keyboard.press("Escape");
        await expect(notice).toBeVisible();
        expect(await page.evaluate(() => audioLog)).toEqual([]);
    });
}
