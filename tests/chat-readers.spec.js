import { test, expect } from "@playwright/test";
import { modulePath } from "./fixtures/app-modules.js";

const sheet = page => page.getByRole("dialog", { name: "Read receipts" });
const openViews = page => page.locator('[data-view-once-receipts="msg-n5"]').click();
const done = page => sheet(page).getByRole("button", { name: "Done" }).click();
async function openReaders(page) {
    const item = page.locator('[data-message-id="msg-n3"]');
    await item.getByRole("button", { name: "Message actions" }).click();
    await item.getByRole("button", { name: "Read receipts", exact: true }).click();
}
async function room(page, mode = "ok") {
    await page.goto("/app/?demo=1&signin=1&tab=chats&chat=chat-noah");
    await page.evaluate(async ({ path, mode }) => {
        const { DemoAPI } = await import(path);
        const api = DemoAPI.prototype;
        const detail = api.getChat;
        const messages = api.getChatMessages;
        if (mode === "latest") api.getChatMessages = function (...args) {
            const last = this.chatMessages["chat-noah"].find(item => item.id === "msg-n5");
            Object.assign(last, { view_once: false, kind: "text", body: "Are you coming?" });
            return messages.apply(this, args);
        };
        window.reads = [];
        api.getBlockedUsers = async () => {
            if (mode === "offline") throw new Error("offline");
            return [{ user_id: "blocked" }];
        };
        api.getChat = async function (...args) {
            const result = await detail.apply(this, args);
            if (args[1] !== "chat-noah") return result;
            result.members.push(
                { user_id: "classmate-1", first_name: "Maya", last_name: "Chen", status: "accepted", last_read_sequence: 3, profile_picture_url: "/assets/app/anonymous.webp" },
                { user_id: "waiting", first_name: "Pending", status: "invited", last_read_sequence: 3 },
                { user_id: "blocked", first_name: "Hidden", status: "accepted", last_read_sequence: 3, profile_picture_url: "/assets/blocked.jpg" },
                { user_id: "local", first_name: "Roomblocked", status: "accepted", last_read_sequence: 3, is_blocked_by_viewer: true },
                { user_id: "unread", first_name: "Unseen", status: "accepted", last_read_sequence: 2 },
            );
            if (mode === "latest") for (const member of result.members) {
                if (member.last_read_sequence >= 3) member.last_read_sequence = 5;
            }
            if (mode === "many") result.members.push(...Array.from({ length: 35 }, (_, index) => ({
                user_id: "classmate-extra-" + index, first_name: "Reader " + index, status: "accepted", last_read_sequence: 3,
            })));
            return result;
        };
        api.getChatViewOnceReceipts = async function (...args) {
            window.reads.push(args);
            if (mode === "wrong" && window.reads.length === 1) return { message_id: "another", members: [{user_id:"stale",first_name:"Late reply"}] };
            if (mode.startsWith("late") && window.reads.length === 1) {
                await new Promise(resolve => { window.finishRead = resolve; });
                if (mode === "late-error") throw new Error("network");
                return { message_id: args[2], members: [{ user_id: "classmate-2", first_name: "Late reply", opened: true, view_count: 1 }] };
            }
            return { message_id: args[2], members: [
                { user_id: "classmate-2", first_name: "Noah", last_name: "Williams", opened: true, view_count: 2 },
                { user_id: "classmate-1", first_name: "Maya", last_name: "Chen", opened: false, view_count: 0 },
                { user_id: "former", first_name: "Former", opened: true, view_count: 1 },
                { user_id: "blocked", first_name: "Hidden", opened: true, view_count: 1 },
            ] };
        };
    }, { path: modulePath("demo-api.js"), mode });
    await page.getByRole("button", { name: /^sign in$/i }).click();
}

for (const colorScheme of ["light","dark"]) test("seen readers count only eligible people and open a profile in " + colorScheme, async ({ page }, info) => {
    await page.emulateMedia({ colorScheme, reducedMotion: "reduce" });
    await room(page);
    await openReaders(page);
    const list = sheet(page);
    await expect(list).toContainText("Seen by 2", { timeout: 1800 });
    await expect(list).not.toContainText(/Hidden|Pending|Unseen|Jules|Roomblocked/);
    const row = list.getByRole("button", { name: /Maya Chen/ });
    await expect.poll(() => row.locator("img").evaluate(img => img.naturalWidth)).toBeGreaterThan(0);
    await page.screenshot({ path: info.outputPath("readers-" + colorScheme + ".png"), animations: "disabled", scale: "css" });
    await row.click();
    await expect(list).toBeHidden();
    await expect(page.locator("#classmateProfileDialog")).toContainText("Maya");
    expect(await page.evaluate(() => reads)).toEqual([]);
});

for (const mode of ["late", "late-error"]) test("old view receipts cannot replace the reader list after " + mode, async ({ page }) => {
    const errors = [];
    page.on("pageerror", error => errors.push(error.message));
    await room(page, mode);
    await openViews(page);
    await page.waitForFunction(() => !!window.finishRead);
    await done(page);
    await openReaders(page);
    await expect(sheet(page)).toContainText("Noah Williams");
    await page.evaluate(async () => { finishRead(); await new Promise(requestAnimationFrame); });
    expect(await sheet(page).innerText()).toContain("Noah Williams");
    expect(errors).toEqual([]);
});

test("wrong message receipts never display, retry keeps the original target", async ({ page }) => {
    await room(page, "wrong");
    await openViews(page);
    await sheet(page).getByRole("button", { name: "Try again" }).click({ timeout: 1800 });
    await expect(sheet(page)).toContainText("2×");
    await expect(sheet(page)).toContainText("Not opened");
    await expect(sheet(page)).not.toContainText(/Late reply|Hidden|Former/);
    const expected = ["demo-user", "chat-noah", "msg-n5"];
    expect(await page.evaluate(() => reads)).toEqual([expected, expected]);
});

test("unavailable block data cannot expose names", async ({ page }) => {
    await room(page, "offline");
    await openViews(page);
    await expect(sheet(page)).toContainText("Try again");
    await expect(sheet(page)).not.toContainText(/Noah|Maya/);
    expect(await page.evaluate(() => reads)).toEqual([]);
});

for (const event of ["valid:signed-out","valid:session-expired","pagehide"]) test("retire held receipts on " + event, async ({ page }) => {
    await room(page, "late");
    await openViews(page);
    await page.waitForFunction(() => !!window.finishRead);
    await page.evaluate(event => { dispatchEvent(new Event(event)); finishRead(); }, event);
    await expect(sheet(page)).toHaveCount(0);
    await expect(page.locator("[data-chat-readers-dialog]")).not.toContainText("Late reply");
});

test("a later block dismisses a visible reader sheet", async ({ page }) => {
    await room(page);
    await openReaders(page);
    await expect(sheet(page)).toContainText("Maya Chen");
    await page.evaluate(() => dispatchEvent(new CustomEvent("valid:block-change", {
        detail: { viewerId: "demo-user", personId: "classmate-1", blocked: true },
    })));
    await expect(sheet(page)).toHaveCount(0);
});

test("returning to the chat list dismisses held view receipts", async ({ page }) => {
    await room(page, "late");
    await openViews(page);
    await page.waitForFunction(() => !!window.finishRead);
    await page.evaluate(() => {
        history.pushState({ validApp: true, panel: "chats" }, "", "/app/?demo=1&tab=chats");
        window.dispatchEvent(new PopStateEvent("popstate", { state: history.state }));
    });
    await expect(sheet(page)).toHaveCount(0);
    await page.evaluate(() => window.finishRead());
    await expect(page.locator("[data-chat-readers-dialog]")).not.toContainText("Late reply");
});

test("reopened receipts cannot be overwritten by an earlier answer for the same message", async ({ page }) => {
    await room(page, "late");
    await openViews(page);
    await page.waitForFunction(() => !!window.finishRead);
    await done(page);
    await openViews(page);
    await expect(sheet(page)).toContainText("Noah Williams");
    await page.evaluate(async () => { finishRead(); await new Promise(requestAnimationFrame); });
    await expect(sheet(page)).not.toContainText("Late reply");
});

test("the last reader in a large group stays reachable on a short phone", async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 480 });
    await room(page, "many");
    await openReaders(page);
    await expect(sheet(page)).toContainText("Seen by 37");
    const reader = sheet(page).getByRole("button", { name: "Reader 34, seen" });
    await reader.scrollIntoViewIfNeeded();
    await expect(reader).toBeInViewport();
    await done(page);
    await expect(sheet(page)).toHaveCount(0);
});

for (const theme of ["light", "dark"]) test("inline reader count and list exclude the same blocks in " + theme, async ({ page }, info) => {
    await page.emulateMedia({ colorScheme: theme, reducedMotion: "reduce" });
    await room(page, "latest");
    const count = page.locator('[data-view-readers="msg-n5"]');
    await count.click();
    await expect(sheet(page)).toContainText("Seen by 2");
    await done(page);
    await expect.soft(count).toHaveText("Read by 2", { timeout: 1100 });
    await page.evaluate(() => dispatchEvent(new CustomEvent("valid:block-change", {
        detail: { viewerId: "demo-user", personId: "classmate-1", blocked: true },
    })));
    await expect(count).toHaveText("Read by 1", { timeout: 1100 });
    await count.scrollIntoViewIfNeeded();
    await page.screenshot({ path: info.outputPath("inline-" + theme + ".png"), scale: "css" });
    await count.click();
    await expect(sheet(page)).toContainText("Seen by 1");
    await expect(sheet(page)).not.toContainText("Maya");
});
