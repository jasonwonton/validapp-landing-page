import { expect, test } from "@playwright/test";
import { modulePath } from "./fixtures/app-modules.js";

const viewer = page => page.locator("[data-chat-media-viewer]");
const save = page => viewer(page).getByRole("button",{name:/^Save(d)? in chat$/});
const open = (page,id="msg-n3") => page.locator(`[data-open-chat-media-message="${id}"]`).click();
const close = page => viewer(page).getByRole("button",{name:"Close",exact:true}).click();

async function room(page,kind="photo") {
    await page.route("**/assets/test-clip.mp4",route=>route.fulfill({path:"tests/fixtures/for-you/clip1-480.mp4",contentType:"video/mp4"}));
    await page.goto("/app/?demo=1&signin=1&tab=chats&chat=chat-noah");
    await page.evaluate(async ({path,kind})=>{
        const {DemoAPI} = await import(path);
        const {getChatMessages, saveChatMessage} = DemoAPI.prototype;
        window.writes = [];
        DemoAPI.prototype.getChatMessages = function (...args) {
            window.testAPI = this;
            const photo = {kind:"photo",body:null,photo_image_url:"../assets/app/rocket.webp"};
            const video = {kind:"video",body:null,video_url:"../assets/test-clip.mp4",video_thumbnail_url:"../assets/app/aura.webp"};
            for (const row of this.chatMessages["chat-noah"]) {
                if (row.id === "msg-n3") Object.assign(row,kind==="photo"?photo:video);
                if (row.id === "msg-n1") Object.assign(row,photo);
            }
            return getChatMessages.apply(this,args);
        };
        DemoAPI.prototype.saveChatMessage = async function (...args) {
            window.writes.push(args.slice(1));
            if (window.delay) await new Promise(resolve=>{window.releaseWrite=resolve;});
            if (window.fail) throw new Error("offline");
            return saveChatMessage.apply(this,args);
        };
    },{path:modulePath("demo-api.js"),kind});
    await page.getByRole("button",{name:/^sign in$/i}).click();
    await expect(page.locator('[data-message-id="msg-n3"]')).toBeVisible();
}

for (const [theme,kind] of [["light","photo"],["dark","video"]]) test(kind+" saves and unsaves in chat from fullscreen, "+theme,async({page},info)=>{
    await page.emulateMedia({colorScheme:theme});
    await page.setViewportSize({width:theme==="light"?320:390,height:770});
    await room(page,kind);
    await open(page);
    await expect(save(page)).toHaveAccessibleName("Save in chat",{timeout:1300});
    await expect(save(page)).toHaveAttribute("aria-pressed","false");
    await save(page).click();
    await expect(save(page)).toHaveAccessibleName("Saved in chat");
    await expect(save(page)).toBeEnabled();
    await expect(page.locator('[data-message-id="msg-n3"] .chat-saved-label')).toBeAttached();
    await page.screenshot({path:info.outputPath("save-"+theme+".png"),scale:"css",animations:"disabled"});
    await close(page);
    await open(page);
    await expect(save(page)).toHaveAttribute("aria-pressed","true");
    await save(page).click();
    await expect(save(page)).toHaveAccessibleName("Save in chat");
    await expect(page.locator('[data-message-id="msg-n3"] .chat-saved-label')).toHaveCount(0);
    expect(await page.evaluate(()=>window.writes)).toEqual([["chat-noah","msg-n3",true],["chat-noah","msg-n3",false]]);
});

test("a failed fullscreen save rolls back in place and retries once",async({page})=>{
    await room(page);
    await open(page);
    await expect(save(page)).toBeVisible({timeout:1000});
    await page.evaluate(()=>{window.delay=window.fail=true;});
    await save(page).click();
    await expect(save(page)).toBeDisabled();
    await expect(save(page)).toHaveAccessibleName("Saved in chat");
    await save(page).evaluate(button=>button.click());
    await page.evaluate(()=>window.releaseWrite());
    await expect(viewer(page).getByRole("alert")).toContainText("Try again");
    await expect(save(page)).toHaveAccessibleName("Save in chat");
    await page.evaluate(()=>{window.delay=window.fail=false;});
    await save(page).click();
    await expect(save(page)).toHaveAccessibleName("Saved in chat");
    await expect(viewer(page).getByRole("alert")).toHaveCount(0);
    expect(await page.evaluate(()=>window.writes.length)).toBe(2);
});

test("late save cannot change another photo and a new session cannot use the old control",async({page})=>{
    await room(page);
    await open(page);
    await expect(save(page)).toBeVisible({timeout:1000});
    await page.evaluate(()=>{window.delay=true;});
    await save(page).click();
    await close(page);
    await open(page,"msg-n1");
    await page.evaluate(()=>window.releaseWrite());
    await expect(page.locator('[data-message-id="msg-n3"] .chat-saved-label')).toBeAttached();
    await expect(save(page)).toHaveAccessibleName("Save in chat");
    await page.evaluate(()=>{window.testAPI.sessionRevision=77;});
    await save(page).click();
    await expect(viewer(page)).toBeHidden();
    expect(await page.evaluate(()=>window.writes.length)).toBe(1);
});

test("expiry dismisses an open photo and view-once never offers shared saving",async({page})=>{
    await room(page);
    await open(page);
    await expect(save(page)).toBeVisible({timeout:1000});
    await page.evaluate(()=>{
        const photo=window.testAPI.chatMessages["chat-noah"].find(row=>row.id==="msg-n3");
        photo.history_expires_at = new Date(Date.now()-1000).toISOString();
        window.dispatchEvent(new Event("online"));
    });
    await expect(viewer(page)).toBeHidden({timeout:2000});
    await page.getByRole("button",{name:"Photo · Tap to view",exact:true}).click();
    await expect(viewer(page)).toBeVisible();
    await expect(save(page)).toHaveCount(0);
    expect(await page.evaluate(()=>window.writes)).toEqual([]);
});

test("a session replacement cannot inherit an unresolved save",async({page})=>{
    await room(page);
    await open(page);
    await page.evaluate(()=>{window.delay=true;});
    await save(page).click();
    await expect(save(page)).toBeDisabled();
    await close(page);
    await page.evaluate(()=>{window.testAPI.sessionRevision=99;});
    await open(page);
    await expect(save(page)).toHaveAccessibleName("Save in chat",{timeout:1000});
    await expect(save(page)).toBeEnabled();
    await page.evaluate(()=>window.releaseWrite());
    await expect(save(page)).toHaveAccessibleName("Save in chat");
});
