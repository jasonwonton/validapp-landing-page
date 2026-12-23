import { expect, test } from "@playwright/test";
import { modulePath } from "./fixtures/app-modules.js";

const picker = page => page.locator('[data-chat-screen="create"]');
const person = (page, id) => picker(page).locator(`[data-pick-person="${id}"]`);
const search = page => picker(page).locator(".chat-person-search input");

async function openChats(page, failBlocks = false, existingGroup = false) {
    await page.goto("/app/?demo=1&signin=1&recap=off&tab=chats");
    await page.evaluate(async ({ path, failBlocks, existingGroup }) => {
        const { DemoAPI } = await import(path);
        const api = DemoAPI.prototype;
        const roster = Array.from({ length: 550 }, (_, i) => ({
            user_id: "student-" + i, first_name: "Alex", last_name: "Hill " + i, grade: "Senior",
        }));
        roster.push(
            { user_id: "late", first_name: "Zoe", last_name: "Reed" },
            { user_id: "blocked", first_name: "Zoe", last_name: "Blocked" },
            { user_id: "demo-user", first_name: "Zoe", last_name: "Self" },
            { user_id: "classmate-1", first_name: "Zoe", last_name: "Member" },
        );
        const status = api.getClassmatesStatus;
        api.getClassmatesStatus = async function (...args) {
            return { ...await status.apply(this, args), total_classmates: roster.length, is_unlocked: true, lock_reasons: [] };
        };
        api.getClassmates = async function (_id, query = "", limit) {
            const rows = roster.filter(p => (p.first_name + " " + p.last_name).toLowerCase().includes(query.toLowerCase()));
            return structuredClone(limit == null ? rows : rows.slice(0, limit));
        };
        api.getClassmatesWithMetadata = async function (...args) {
            return { classmates: await this.getClassmates(...args), headers: new Headers({ "X-Classmates-Unlocked": "true" }) };
        };
        api.getAllContacts = async () => [{ user_id: "outside", name: "Zoe Outside", is_six7_user: true }];
        window.blockReadFailed = failBlocks;
        api.getBlockedUsers = async function () {
            if (window.blockReadFailed) throw new Error("Offline");
            return [{ user_id: "blocked" }];
        };
        if (existingGroup) {
            const chats = api.getChats;
            api.getChats = async function (...args) {
                const result = await chats.apply(this, args);
                Object.assign(result.items.find(item => item.id === "chat-friends"), {
                    member_previews: roster.filter(person => ["late", "blocked"].includes(person.user_id)),
                    accepted_count: 3, pending_count: 0, has_viewer_blocked_member: true,
                });
                return result;
            };
        }
        window.chatWrites = [];
        for (const name of ["createChat", "inviteChatMembers", "sendChatMessage", "unblockUser"]) {
            api[name] = async () => { window.chatWrites.push(name); throw new Error("Unexpected demo write"); };
        }
    }, { path: modulePath("demo-api.js"), failBlocks, existingGroup });
    await page.getByRole("button", { name: /^sign in$/i }).first().click();
    await expect(page.getByRole("button", { name: "New chat", exact: true })).toBeVisible();
}

async function openPicker(page, mode) {
    if (mode === "Add people") {
        await page.getByRole("button", { name: /Weekend Crew/ }).click();
        await page.getByRole("button", { name: "Chat details" }).click();
        await page.getByRole("dialog", { name: "Chat settings" }).getByRole("button", { name: "Add people" }).click();
    } else {
        await page.getByRole("button", { name: "New chat", exact: true }).click();
        if (mode === "New Group") await picker(page).locator("[data-new-group]").click();
    }
    await expect(picker(page).locator(".chat-create-header strong")).toHaveText(mode);
}

for (const mode of ["New Chat", "New Group", "Add people"]) {
    test(mode + " finds classmates past 500 and outside contacts while bounding the list", async ({ page }) => {
        await openChats(page);
        await openPicker(page, mode);
        await expect(search(page)).toBeVisible();
        expect(await picker(page).locator("[data-pick-person]").count()).toBeLessThanOrEqual(50);
        await search(page).fill("Zoe");
        await expect(person(page, "late")).toContainText("Zoe Reed");
        await expect(person(page, "outside")).toContainText("Zoe Outside");
        await expect(person(page, "demo-user")).toHaveCount(0);
        if (mode === "Add people") await expect(person(page, "classmate-1")).toHaveCount(0);
        await person(page, "late").click();
        await expect(person(page, "late")).toHaveAttribute("aria-pressed", "true");
        await expect(picker(page).locator(".chat-create-bar")).toBeVisible();
        expect(await page.evaluate(() => window.chatWrites)).toEqual([]);
    });
}

for (const mode of ["New Chat", "Add people"]) {
    test(mode + " waits for a successful block read and retries in place", async ({ page }) => {
        await openChats(page, true);
        await openPicker(page, mode);
        const retry = picker(page).locator("[data-create-reload]");
        await expect(retry).toBeVisible();
        await expect(picker(page).locator("[data-pick-person]")).toHaveCount(0);
        await page.evaluate(() => { window.blockReadFailed = false; });
        await retry.click();
        await search(page).fill("Zoe");
        await expect(picker(page).locator(".chat-create-header strong")).toHaveText(mode);
        await expect(person(page, "late")).toBeVisible();
        if (mode === "Add people") await expect(person(page, "classmate-1")).toHaveCount(0);
        expect(await page.evaluate(() => window.chatWrites)).toEqual([]);
    });
}

for (const mode of ["New Chat", "Add people"]) {
    test(mode + " cannot proceed with a blocked person without an explicit unblock", async ({ page }) => {
        await openChats(page);
        await openPicker(page, mode);
        await search(page).fill("Zoe Blocked");
        await expect(person(page, "blocked")).toContainText("You blocked them");
        await person(page, "blocked").click();
        await picker(page).locator("[data-create-start]").click();
        const warning = page.getByRole("dialog", { name: "You blocked this person" });
        await expect(warning.getByRole("button", { name: mode === "Add people" ? "Unblock & Invite" : "Unblock & Start" })).toBeVisible();
        await warning.getByRole("button", { name: "Cancel" }).click();
        await expect(warning).toBeHidden();
        expect(await page.evaluate(() => window.chatWrites)).toEqual([]);
    });
}

test("a closed picker cannot restore stale classmates, contacts or selections in New Chat", async ({ page }) => {
    await openChats(page);
    await openPicker(page, "New Chat");
    await search(page).fill("Zoe");
    await person(page, "outside").click();
    await expect(person(page, "outside")).toHaveAttribute("aria-pressed", "true");
    await picker(page).locator("[data-create-back]").click();
    await expect(picker(page)).toBeHidden();
    await page.evaluate(async path => {
        const { DemoAPI } = await import(path);
        const api = DemoAPI.prototype;
        const roster = api.getClassmatesWithMetadata;
        const contacts = api.getAllContacts;
        const pending = new Promise(resolve => { window.releaseOldRoster = resolve; });
        api.getClassmatesWithMetadata = async () => {
            api.getClassmatesWithMetadata = roster;
            window.rosterWaiting = true;
            await pending;
            return { classmates: [{ user_id: "old", first_name: "Zoe", last_name: "Previous" }], headers: new Headers() };
        };
        api.getAllContacts = async () => {
            api.getAllContacts = contacts;
            window.contactsWaiting = true;
            await pending;
            return [{ user_id: "old-contact", name: "Zoe Contact", is_six7_user: true }];
        };
    }, modulePath("demo-api.js"));
    await openPicker(page, "New Chat");
    await page.waitForFunction(() => window.rosterWaiting && window.contactsWaiting);
    await picker(page).locator("[data-create-back]").click();
    await expect(picker(page)).toBeHidden();
    await openPicker(page, "New Chat");
    await search(page).fill("Zoe");
    await expect(person(page, "outside")).toBeVisible();
    await page.evaluate(async () => {
        window.releaseOldRoster();
        await new Promise(requestAnimationFrame);
    });
    await expect(person(page, "old")).toHaveCount(0);
    await expect(person(page, "old-contact")).toHaveCount(0);
    await expect(person(page, "late")).toBeVisible();
    await expect(person(page, "outside")).toHaveAttribute("aria-pressed", "false");
    await expect(picker(page).locator(".chat-create-bar")).toBeHidden();
    expect(await page.evaluate(() => window.chatWrites)).toEqual([]);
});

test("New Group checks blocked people even when the same group already exists", async ({ page }, info) => {
    await openChats(page, false, true);
    await openPicker(page, "New Group");
    await search(page).fill("Zoe");
    await person(page, "blocked").click();
    await person(page, "late").click();
    const summary = picker(page).locator(".chat-send-summary");
    await expect(summary).toContainText("Zoe Blocked, Zoe Reed", { timeout: 600 });
    await expect(summary).not.toContainText("Pick at least 2");
    for (const colorScheme of ["light", "dark"]) {
        await page.emulateMedia({ colorScheme });
        await expect(page.locator("html")).toHaveAttribute("data-theme", colorScheme);
        await page.screenshot({ path: info.outputPath("chat-roster-" + colorScheme + ".png"), scale: "css", animations: "disabled" });
    }
    await picker(page).locator("[data-create-start]").click();
    const warning = page.getByRole("dialog", { name: "You blocked this person" });
    await expect(warning).toBeVisible({ timeout: 1500 });
    await warning.getByRole("button", { name: "Cancel" }).click();
    await expect(picker(page)).toBeVisible();
    expect(await page.evaluate(() => window.chatWrites)).toEqual([]);
});
