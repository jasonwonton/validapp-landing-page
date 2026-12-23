import { test, expect } from "@playwright/test";
import { modulePath } from "./fixtures/app-modules.js";

const sheet = page => page.locator("[data-chat-reactors-dialog]");
const open = page => page.locator('[data-view-reactions="msg-n2"]').click();
const done = page => sheet(page).getByRole("button", { name: "Done" }).click();

async function room(page, mode = "people") {
    await page.goto("/app/?demo=1&signin=1&tab=chats&chat=chat-noah");
    await page.evaluate(async ({ path, mode }) => {
        const { DemoAPI } = await import(path);
        const api = DemoAPI.prototype;
        window.reads = [];
        api.getBlockedUsers = async () => {
            if (mode === "offline") throw new Error("offline");
            return [{ user_id: "blocked" }];
        };
        api.getChatMessageReactors = async (...args) => {
            reads.push(args);
            if (reads.length === 1 && mode === "error") throw new Error("timeout");
            if (reads.length === 1 && mode === "slow") {
                await new Promise(resolve => { window.finishRead = resolve; });
                return [{ user_id: "old", first_name: "Old result", reaction_type: "funny" }];
            }
            if (mode === "empty") return [];
            const ago = mins => new Date(Date.now() - mins * 60000).toISOString();
            if (mode === "many") return Array.from({ length: 60 }, (_, index) => ({
                user_id: "person-" + index, first_name: "Classmate " + index, reaction_type: "eyes", reacted_at: ago(index),
            }));
            return [
                { user_id: "classmate-1", first_name: "Maya", last_name: "Chen", reaction_type: "funny", reacted_at: ago(3), profile_picture_url: "/assets/app/anonymous.webp" },
                { user_id: "classmate-2", first_name: "Noah", last_name: "Williams", reaction_type: "love", reacted_at: ago(122) },
                { user_id: "blocked", first_name: "Not shown", reaction_type: "eyes", profile_picture_url: "/assets/blocked.jpg" },
                { user_id: "classmate-3", first_name: "Ava", last_name: "Patel", reaction_type: "fire", reacted_at: ago(1490), profile_picture_url: "javascript:alert(1)" },
            ];
        };
    }, { path: modulePath("demo-api.js"), mode });
    await page.getByRole("button", { name: /^sign in$/i }).click();
    await open(page);
}

test("chat reactors show avatars, times and open the right person's profile", async ({ page }, info) => {
    await room(page);
    const list = sheet(page);
    const row = list.getByRole("button", { name: /^Maya Chen/ });
    await expect(row).toContainText("3m");
    await expect(list.locator(".chat-reactor-row").filter({ hasText: "Maya Chen" }).locator("b img")).toHaveAttribute("alt", "😂");
    await expect.poll(() => row.locator(".chat-avatar img").evaluate(img => img.naturalWidth)).toBeGreaterThan(0);
    await expect(list.getByRole("button", { name: /^Noah Williams/ })).toContainText("2h");
    await expect(list.getByRole("button", { name: /^Ava Patel/ })).toContainText("1d");
    await expect(list.locator(".chat-avatar img")).toHaveCount(1);
    for (const colorScheme of ["light", "dark"]) {
        await page.emulateMedia({ colorScheme });
        await expect(page.locator("html")).toHaveAttribute("data-theme", colorScheme);
        await page.screenshot({ path: info.outputPath("reactor-list-" + colorScheme + ".png"), animations: "disabled", scale: "css" });
    }
    await row.click();
    await expect(list).toBeHidden();
    await expect(page.locator("#classmateProfileDialog")).toBeVisible();
    await expect(page.locator("#classmateProfileDialog")).toContainText("Maya");
});

test("reaction lookup retries in place for the original room and message", async ({ page }) => {
    await room(page, "error");
    await sheet(page).getByRole("button", { name: "Try again" }).click({ timeout: 2300 });
    await expect(sheet(page)).toContainText("Maya Chen");
    const expected = ["demo-user", "chat-noah", "msg-n2"];
    expect(await page.evaluate(() => reads)).toEqual([expected, expected]);
});

test("reaction rows hide blocked people before drawing and on later block changes", async ({ page }) => {
    const blockedRequests = [];
    page.on("request", request => { if (request.url().endsWith("/assets/blocked.jpg")) blockedRequests.push(request.url()); });
    await room(page);
    await expect(sheet(page)).toContainText("Maya Chen");
    await expect(sheet(page)).not.toContainText("Not shown");
    await page.evaluate(() => dispatchEvent(new CustomEvent("valid:block-change", {
        detail: { viewerId: "demo-user", personId: "classmate-1", blocked: true },
    })));
    await expect(sheet(page)).not.toContainText("Maya Chen");
    expect(blockedRequests).toEqual([]);
});

test("unavailable block state cannot expose reactions", async ({ page }) => {
    await room(page, "offline");
    await expect(sheet(page)).toContainText("Try again");
    await expect(sheet(page)).not.toContainText("Maya Chen");
});

test("a late answer cannot replace a reopened reaction list", async ({ page }) => {
    await room(page, "slow");
    await page.waitForFunction(() => !!window.finishRead);
    await done(page);
    await open(page);
    await expect(sheet(page)).toContainText("Maya Chen");
    await page.evaluate(() => window.finishRead());
    await expect(sheet(page)).toContainText("Maya Chen");
    await expect(sheet(page)).not.toContainText("Old result");
});

test("sign-out clears a pending reaction list and ignores late results", async ({ page }) => {
    await room(page, "slow");
    await page.waitForFunction(() => !!window.finishRead);
    await page.evaluate(() => { dispatchEvent(new Event("valid:session-expired")); window.finishRead(); });
    await expect(sheet(page)).toBeHidden();
    await expect(sheet(page)).not.toContainText("Old result");
});

test("an empty reaction list explains where future reactions appear", async ({ page }) => {
    await room(page, "empty");
    await expect(sheet(page)).toContainText("Reactions to this message will appear here.");
    await page.keyboard.press("Escape");
    await expect(sheet(page)).toBeHidden();
});

test("returning to the chat list clears a pending reaction request", async ({ page }) => {
    await room(page, "slow");
    await page.waitForFunction(() => !!window.finishRead);
    await page.evaluate(() => {
        history.pushState({ validApp: true, panel: "chats" }, "", "/app/?demo=1&tab=chats");
        window.dispatchEvent(new PopStateEvent("popstate", { state: history.state }));
    });
    await expect(sheet(page)).toBeHidden();
    await page.evaluate(() => window.finishRead());
    await expect(sheet(page)).not.toContainText("Old result");
});

test("large groups can reach the last reaction and Done on a short screen", async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 480 });
    await room(page, "many");
    const last = sheet(page).getByRole("button", { name: /^Classmate 59/ });
    await last.scrollIntoViewIfNeeded();
    await expect(last).toBeInViewport();
    await expect(sheet(page).getByRole("button", { name: "Done" })).toBeInViewport();
    await done(page);
    await expect(sheet(page)).toBeHidden();
});
