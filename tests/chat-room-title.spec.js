import { expect, test } from "@playwright/test";
import { modulePath } from "./fixtures/app-modules.js";

const title = page => page.locator(".chat-room-screen .chat-room-title");
const profile = page => page.locator("#classmateProfileDialog");
const settings = page => page.locator("[data-chat-settings-dialog]");

async function openRoom(page, mode = "normal") {
    await page.goto("/app/?demo=1&signin=1&recap=off&tab=chats");
    await page.evaluate(async ({path, mode}) => {
        const { DemoAPI } = await import(path);
        const config = DemoAPI.prototype.getConfig;
        DemoAPI.prototype.getConfig = async function (...args) {
            return { ...await config.apply(this, args), friends_enabled: mode !== "off" };
        };
        if (mode === "delayed") {
            const ready = new Promise(resolve => { window.finishBlocks = resolve; });
            DemoAPI.prototype.getBlockedUsers = async () => ready;
        }
        if (mode === "blocked-list") DemoAPI.prototype.getBlockedUsers = async () => [{user_id:"classmate-2"}];
        if (mode === "offline") DemoAPI.prototype.getBlockedUsers = async () => { throw new Error("Offline"); };
        const patch = chat => {
            if (chat?.id !== "chat-noah") return;
            if (mode === "other") chat.member_previews = [{user_id:"unknown-classmate",first_name:"Noah"}];
            if (mode === "missing") chat.member_previews = [];
            if (mode === "self") chat.member_previews = [{user_id:"demo-user"}];
            if (mode === "blocked") chat.has_viewer_blocked_member = true;
        };
        const list = DemoAPI.prototype.getChats, detail = DemoAPI.prototype.getChat;
        DemoAPI.prototype.getChats = async function (...args) {
            const result = await list.apply(this, args);
            result.items.forEach(patch);
            return result;
        };
        DemoAPI.prototype.getChat = async function (...args) {
            if (mode === "denied" && args[1] === "chat-noah") throw {status:403};
            const result = await detail.apply(this, args);
            patch(result.chat);
            return result;
        };
        const lookup = DemoAPI.prototype.getProfile;
        window.titleLookups = [];
        DemoAPI.prototype.getProfile = async function (id) {
            if (id && id !== "demo-user") titleLookups.push(id);
            if (id === "unknown-classmate") throw {status:503};
            if (mode === "gone" && id === "classmate-2") throw {status:404};
            return lookup.call(this, id);
        };
    }, {path: modulePath("demo-api.js"), mode});
    await page.getByRole("button", {name: /^sign in$/i}).click();
    const name = mode === "group" ? /Weekend Crew/ : /Noah Williams/;
    await page.getByRole("button", {name}).first().click();
    await expect(title(page)).toContainText(name);
}

for (const theme of ["light","dark"]) test("a direct title opens the other person, ellipsis stays details · " + theme, async ({page}, info) => {
    await page.setViewportSize({width: 320, height: 640});
    await page.emulateMedia({colorScheme:theme});
    await openRoom(page);
    await title(page).click();
    await expect(profile(page)).toBeVisible({ timeout: 1700 });
    await expect(profile(page)).toContainText("Noah");
    await expect(settings(page)).toBeHidden();
    expect(await page.evaluate(() => titleLookups)).toEqual(["classmate-2"]);
    await expect(profile(page).locator("[data-friend-profile-slot] button").first()).toBeVisible();
    const poke = profile(page).locator("[data-poke-act=back] span");
    await expect(poke).toHaveText("Poke back");
    await expect(poke).toHaveCSS("color", "rgb(0, 0, 0)");
    await page.evaluate(() => document.fonts.ready);
    await page.screenshot({path:info.outputPath("chat-peer-" + theme + ".png"),scale:"css",animations:"disabled"});
    await page.goBack();
    await expect(profile(page)).toBeHidden();
    await expect(title(page)).toBeVisible();
    await expect(title(page)).toHaveAccessibleDescription("Opens their profile");
    await page.getByRole("button", {name:"Chat details", exact:true}).click();
    await expect(settings(page)).toBeVisible();
});
for (const mode of ["group","off","missing","self","blocked"]) test("room title retains details for " + mode, async ({page}) => {
    await openRoom(page, mode);
    await title(page).click();
    await expect(settings(page)).toBeVisible();
    await expect(profile(page)).toBeHidden();
    expect(await page.evaluate(() => titleLookups)).toEqual([]);
});

for (const mode of ["offline", "blocked-list"]) test("title protects an unavailable profile · " + mode, async ({page}) => {
    await openRoom(page, mode);
    await title(page).click();
    await expect(page.locator("#toast.visible")).toHaveText(mode === "offline" ? "Couldn’t load the profile. Try again." : "Profile unavailable");
    await expect(profile(page)).toBeHidden();
    expect(await page.evaluate(() => titleLookups)).toEqual([]);
});

test("a title whose person is gone, or blocked this account, opens This account isn't available", async ({page}) => {
    await openRoom(page, "gone");
    await title(page).click();
    await expect(profile(page).getByRole("heading", {name:"This account isn't available"})).toBeVisible();
    await expect(profile(page)).not.toContainText("Noah");
    await expect(profile(page).getByRole("button", {name:"More profile actions"})).toBeHidden();
    await page.goBack();
    await expect(profile(page)).toBeHidden();
    await expect(title(page)).toBeVisible();
});

test("leaving the room while checking blocks cancels the profile", async ({page}) => {
    await openRoom(page, "delayed");
    await title(page).click();
    await page.getByRole("button",{name:"Back to chats",exact:true}).click();
    await expect(title(page)).toBeHidden();
    await page.evaluate(async () => {
        window.finishBlocks([]);
        await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    });
    await expect(profile(page)).toBeHidden();
    expect(await page.evaluate(() => titleLookups)).toEqual([]);
});

test("a stale inbox card cannot open a refused room's peer", async ({page}) => {
    await openRoom(page, "denied");
    await title(page).evaluate(button => button.click());
    await expect(title(page)).toBeDisabled({ timeout: 1500 });
    await expect(profile(page)).toBeHidden();
    expect(await page.evaluate(() => titleLookups)).toEqual([]);
});

test("a peer outside the roster has no invented totals when profile lookup fails", async ({page}) => {
    await openRoom(page, "other");
    await title(page).click();
    await expect(profile(page)).toBeVisible();
    await expect(profile(page).locator(".profile-stat-card strong").first()).not.toHaveText("0", {timeout:1500});
    expect(await page.evaluate(() => titleLookups)).toEqual(["unknown-classmate"]);
});
