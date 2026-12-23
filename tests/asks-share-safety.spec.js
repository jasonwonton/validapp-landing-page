import { test, expect } from "@playwright/test";
import { modulePath } from "./fixtures/app-modules.js";

async function setup(page, prompt = false) {
    await page.goto("/app/?demo=1&signin=1&recap=off" + (prompt ? "&askprompt=due" : ""));
    await page.evaluate(async ({ demo, prompt }) => {
        const { DemoAPI } = await import(demo);
        window.askActions = [];
        Object.defineProperty(navigator, "clipboard", {configurable:true, value:{
            writeText: async () => { askActions.push("copy"); },
        }});
        navigator.canShare = () => true;
        navigator.share = async () => { askActions.push("share"); };
        if (prompt) {
            const track = DemoAPI.prototype.trackAskShare;
            DemoAPI.prototype.trackAskShare = async function (...args) {
                await new Promise(resolve => { window.resolveTrack = resolve; });
                const result = await track.apply(this, args);
                window.tracked = true;
                return { get share_url() { askActions.push("use-link"); return result.share_url; } };
            };
        } else {
            DemoAPI.prototype.getAnonymousAskAccess = async () => {
                if (!window.nextAccess) throw new Error("Offline");
                return { status: window.nextAccess };
            };
        }
    }, {demo:modulePath("demo-api.js"), prompt});
    await page.getByRole("button", {name:/^sign in$/i}).first().click();
}

test("closing the Ask Me prompt cancels a late Story and clipboard write", async ({page}) => {
    await setup(page, true);
    const screen = page.getByRole("dialog", {name:"What would people ask you?"});
    await screen.getByRole("button", {name:"Instagram Story"}).click();
    await page.waitForFunction(() => !!window.resolveTrack);
    await screen.getByRole("button", {name:"Close"}).click();
    await expect(screen).toBeHidden();
    await page.evaluate(() => window.resolveTrack());
    await page.waitForFunction(() => window.tracked);
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve(true)))));
    await expect(page.locator("#askStoryInstructionsDialog")).toBeHidden();
    expect(await page.evaluate(() => window.askActions)).toEqual([]);
});

for (const access of ["allowed", "restricted"]) test("profile waits for Ask Me access, then retries into " + access, async ({page}) => {
    await setup(page);
    await page.getByRole("button", {name:"Profile",exact:true}).click();
    const card = page.locator("#askLinkCard");
    await expect(card).toBeVisible();
    const shares = card.locator("[data-share-link], [data-copy-link]");
    const retry = card.getByRole("button", {name:"Try again"});
    await expect(retry).toBeVisible();
    await expect(shares).toHaveCount(0);
    await page.evaluate(status => { window.nextAccess = status; }, access);
    await retry.click();
    await expect(retry).toHaveCount(0);
    if (access === "allowed") await expect(shares.first()).toBeVisible();
    else {
        await expect(card.getByRole("switch")).toBeDisabled();
        await expect(shares).toHaveCount(0);
    }
    expect(await page.evaluate(() => window.askActions)).toEqual([]);
});

for (const colorScheme of ["light","dark"]) test("unavailable access still lets me turn off an active link in "+colorScheme, async ({page},info) => {
    await page.setViewportSize({width:320,height:640});
    await page.emulateMedia({colorScheme});
    await setup(page);
    await page.getByRole("button",{name:"Profile",exact:true}).click();
    const card = page.locator("#askLinkCard");
    await expect(card.getByRole("button",{name:"Try again"})).toBeVisible();
    const toggle = card.getByRole("switch");
    await expect(toggle).toHaveAttribute("aria-checked","true");
    await card.scrollIntoViewIfNeeded();
    const space = await card.evaluate(el => {
        const track = el.querySelector(".settings-switch").getBoundingClientRect();
        const knob = el.querySelector(".settings-switch > span").getBoundingClientRect();
        const retry = el.querySelector("[data-retry-ask-access]").getBoundingClientRect();
        const toggle = el.querySelector("[data-toggle-link]").getBoundingClientRect();
        return { inset: track.right-knob.right, gap: toggle.top-retry.bottom };
    });
    expect(space.inset).toBeGreaterThanOrEqual(3);
    expect(space.gap).toBeGreaterThanOrEqual(8);
    await expect(card).toContainText("We couldn’t check your Ask Me access.");
    expect(await card.evaluate(e=>e.scrollWidth<=e.clientWidth)).toBe(true);
    await card.screenshot({path:info.outputPath("ask-access-"+colorScheme+".png"),scale:"css"});
    await toggle.click();
    await expect(toggle).toHaveAttribute("aria-checked","false");
    await expect(toggle).toBeDisabled();
    await expect(card.locator("[data-share-link], [data-copy-link]")).toHaveCount(0);
    expect(await page.evaluate(()=>window.askActions)).toEqual([]);
});

test("a delayed link reset cannot replace the next session's Ask Me link", async ({page}) => {
    await setup(page);
    await page.evaluate(async path => {
        const { DemoAPI } = await import(path);
        DemoAPI.prototype.rotateAskLink = async function() {
            await new Promise(resolve => { window.finishReset = resolve; });
            Object.defineProperty(this,"sessionRevision",{configurable:true,value:87654});
            return { get is_active() { askActions.push("stale-render"); return true; }, share_url:"https://validapp.lol/a/stale-session-link" };
        };
    },modulePath("demo-api.js"));
    await page.getByRole("button",{name:"Profile",exact:true}).click();
    const card = page.locator("#askLinkCard");
    await card.locator("[data-rotate-link]").click();
    await page.getByRole("button",{name:"Reset link",exact:true}).click();
    await page.waitForFunction(() => !!window.finishReset);
    await page.evaluate(() => window.finishReset());
    await page.evaluate(() => new Promise(resolve=>requestAnimationFrame(()=>resolve(true))));
    await expect(page.locator("#toast")).not.toContainText("New ask me link created");
    expect(await page.evaluate(() => window.askActions)).toEqual([]);
});
