import { expect, test } from "@playwright/test";
import { modulePath } from "./fixtures/app-modules.js";

const picker = page => page.locator('[data-chat-screen="create"]');
const person = (page, id) => picker(page).locator(`[data-pick-person="${id}"]`);
const writes = page => page.evaluate(() => window.__validFriendsDemo.requests.filter(r => r.method === "POST"));
const add = (page, name) => picker(page).getByRole("button", { name, exact: true });

async function openPicker(page, mode = "", pair = null) {
    await page.goto("/app/?demo=1&signin=1&recap=off&tab=chats&friends=" + mode);
    await page.evaluate(async ({ path, pair }) => {
        const { DemoAPI } = await import(path);
        const api = DemoAPI.prototype;
        const roster = [
            ["person-ben", "Ben", "Carter", "benc"],
            ["person-chris", "Chris"],
            ["person-lena", "Lena", "Ortiz", "lena.o"],
            ["person-jordan", "Jordan", "Reyes", "jordan_r"],
            ["classmate-2", "Noah"],
            ["person-dana", "Dana", "Fox", "dana_f"],
        ].map(([user_id, first_name, last_name, username]) => ({ user_id, first_name, last_name, username, grade: "Junior" }));
        if (pair) {
            const { getChats } = api;
            api.getChats = async function (...args) {
                const response = await getChats.apply(this, args);
                const room = response.items.find(row => row.id === "chat-noah");
                if (room) Object.assign(room, { member_previews: [roster[0]], ...pair });
                return response;
            };
        }
        const { getClassmatesStatus } = api;
        api.getClassmatesStatus = async function (...args) {
            return { ...await getClassmatesStatus.apply(this, args), total_classmates: roster.length, is_unlocked: true, lock_reasons: [] };
        };
        api.getClassmates = async () => roster;
        api.getClassmatesWithMetadata = async () => ({ classmates: roster, headers: new Headers({ "X-Classmates-Unlocked": "true" }) });
        api.getAllContacts = async () => [];
        api.getBlockedUsers = async () => [{ user_id: "person-dana" }];
    }, { path: modulePath("demo-api.js"), pair });
    await page.getByRole("button", { name: /^sign in$/i }).first().click();
    await page.getByRole("button", { name: "New chat", exact: true }).click();
    await expect(person(page, "person-ben")).toBeVisible();
}

test("Add and Add back share Friends state, safety checks and independent chat selection", async ({ page }, info) => {
    await openPicker(page);
    const ben = person(page, "person-ben");
    await expect(add(page, "Add Ben Carter")).toBeVisible();
    await expect(add(page, "Add back Chris")).toBeVisible();
    await expect(add(page, "Add Noah")).toHaveCount(0);
    await expect(add(page, "Add Dana Fox")).toHaveCount(0);
    await expect(picker(page).getByText("Requested", { exact: true })).toHaveCount(1);
    for (const [colorScheme, width] of [["light", 390], ["dark", 320]]) {
        await page.setViewportSize({ width, height: 844 });
        await page.emulateMedia({ colorScheme });
        await expect(page.locator("html")).toHaveAttribute("data-theme", colorScheme);
        await page.screenshot({ path: info.outputPath("new-person-" + colorScheme + ".png"), scale: "css", animations: "disabled" });
    }
    await add(page, "Add Ben Carter").click();
    const modal = page.getByRole("dialog");
    await modal.getByRole("button", { name: "Cancel" }).click();
    await expect(ben).toHaveAttribute("aria-pressed", "false");
    await ben.locator(".chat-person-check").click();
    await add(page, "Add back Chris").click();
    await expect(modal).toContainText("They go to college");
    await modal.getByRole("button", { name: "Cancel" }).click();
    expect(await writes(page)).toEqual([]);
    await add(page, "Add back Chris").click();
    await modal.getByRole("button", { name: "Follow back" }).click();
    await expect(add(page, "Add back Chris")).toHaveCount(0);
    await add(page, "Add Ben Carter").click();
    await modal.getByRole("button", { name: "Follow", exact: true }).click();
    await expect(picker(page).getByText("Requested", { exact: true })).toHaveCount(2);
    await expect(page.locator("[data-wave-send]")).toHaveCount(0);
    await expect(ben).toHaveAttribute("aria-pressed", "true");
    await expect(person(page, "person-chris")).toHaveAttribute("aria-pressed", "false");
    await picker(page).locator("[data-create-back]").click();
    await page.getByRole("button", { name: "New chat", exact: true }).click();
    await expect(picker(page).getByText("Requested", { exact: true })).toHaveCount(2);
    await expect(add(page, "Add back Chris")).toHaveCount(0);
    expect(await writes(page)).toHaveLength(2);
});

test("limit disables outgoing adds; entering New Group retains selection-only rows", async ({ page }) => {
    await openPicker(page, "limit");
    await expect(add(page, "Add Ben Carter")).toBeDisabled();
    await expect(add(page, "Add back Chris")).toBeEnabled();
    await picker(page).locator("[data-new-group]").click();
    await expect(picker(page).locator(".friends-pill")).toHaveCount(0);
    await person(page, "person-ben").click();
    await expect(person(page, "person-ben")).toHaveAttribute("aria-pressed", "true");
});

test("a failed add restores the action without selecting a chat", async ({ page }) => {
    await openPicker(page, "ratelimited");
    await add(page, "Add Lena Ortiz").click();
    await expect(page.getByText(/Too many tries/).first()).toBeVisible();
    await expect(add(page, "Add Lena Ortiz")).toBeEnabled();
    await expect(person(page, "person-lena")).toHaveAttribute("aria-pressed", "false");
});

test("closing the picker while checking a username prevents a late friend request", async ({ page }) => {
    await openPicker(page);
    await add(page, "Add Lena Ortiz").evaluate(button => {
        button.click();
        document.querySelector("[data-create-back]").click();
    });
    await page.waitForFunction(() => window.__validFriendsDemo.requests.some(r => r.path.includes("/people/lookup")));
    await page.getByRole("button", { name: "New chat", exact: true }).click();
    await expect(add(page, "Add Lena Ortiz")).toBeEnabled();
    expect(await writes(page)).toEqual([]);
});

for (const mode of ["under13", "off"]) test(mode + " stays selection-only", async ({ page }) => {
    await openPicker(page, mode);
    await person(page, "person-ben").click();
    await expect(person(page, "person-ben")).toHaveAttribute("aria-pressed", "true");
    await expect(picker(page).locator(".friends-pill")).toHaveCount(0);
});

test("only an eligible Add offers Wave and a profile hold never selects a person", async ({ page }) => {
    await openPicker(page);
    await add(page, "Add Lena Ortiz").click();
    await expect(page.locator("[data-wave-send]")).toBeVisible();
    expect(await writes(page)).toHaveLength(1);
    await person(page, "person-dana").dispatchEvent("contextmenu");
    const profile = page.locator("#classmateProfileDialog");
    await expect(profile).toBeHidden();
    const noah = person(page, "classmate-2");
    await noah.dispatchEvent("contextmenu");
    await expect(profile).toBeVisible();
    await expect(noah).toHaveAttribute("aria-pressed", "false");
    expect(await writes(page)).toHaveLength(1);
});

test("a long press opens a profile and blocking there removes the selected recipient", async ({ page }) => {
    await openPicker(page);
    await expect(add(page, "Add back Chris")).toBeVisible();
    const noah = person(page, "classmate-2");
    await noah.click();
    await expect(noah).toHaveAttribute("aria-pressed", "true");
    await noah.dispatchEvent("pointerdown", { isPrimary: true, pointerId: 5, pointerType: "touch", button: 0 });
    const profile = page.locator("#classmateProfileDialog");
    await expect(profile).toBeVisible();
    await noah.dispatchEvent("pointerup", { isPrimary: true, pointerId: 5, pointerType: "touch", button: 0 });
    await noah.evaluate(row => row.click());
    await expect(noah).toHaveAttribute("aria-pressed", "true");
    await profile.locator("[data-classmate-menu]").click();
    await page.locator("dialog.safety-action-sheet[open]").getByRole("button", { name: "Block", exact: true }).click();
    await page.locator("dialog.ui-sheet[open]").getByRole("button", { name: /^Block/ }).click();
    await expect(profile).toBeHidden();
    await expect(picker(page)).toBeVisible();
    await expect(noah).toHaveCount(0);
    await expect(picker(page).locator("[data-create-start]")).toBeHidden();
});

test("leaving during the Add back warning cancels the decision", async ({ page }) => {
    await openPicker(page);
    await add(page, "Add back Chris").click();
    const confirm = page.getByRole("button", { name: "Follow back", exact: true });
    await expect(confirm).toBeVisible();
    await picker(page).locator("[data-create-back]").evaluate(button => button.click());
    await expect(confirm).toBeHidden();
    await page.getByRole("button", { name: "New chat", exact: true }).click();
    await expect(add(page, "Add back Chris")).toBeEnabled();
    expect(await writes(page)).toEqual([]);
});

test("a separate block update removes only the new block from selected recipients", async ({ page }) => {
    await openPicker(page);
    await expect(add(page, "Add back Chris")).toBeVisible();
    await person(page, "person-chris").click();
    await person(page, "person-ben").click();
    await page.evaluate(() => window.dispatchEvent(new CustomEvent("valid:block-change", {
        detail: { viewerId: "demo-user", personId: "person-chris", blocked: true },
    })));
    await expect(add(page, "Add back Chris")).toHaveCount(0);
    await expect(person(page, "person-chris")).toHaveCount(0);
    await expect(person(page, "person-ben")).toHaveAttribute("aria-pressed", "true");
    await expect(picker(page).locator("[data-create-start]")).toHaveText("Chat with Ben");
    expect(await writes(page)).toEqual([]);
});

test("a blocked recipient drops out during room creation, before separate messages send", async ({ page }) => {
    await openPicker(page);
    await expect(add(page, "Add back Chris")).toBeVisible();
    await page.evaluate(async path => {
        const { DemoAPI } = await import(path);
        window.messages = [];
        DemoAPI.prototype.createChat = async (viewerId, [personId]) => {
            if (personId === "person-chris") window.dispatchEvent(new CustomEvent("valid:block-change", {
                detail: { viewerId, personId, blocked: true },
            }));
            return { id: "room-" + personId };
        };
        DemoAPI.prototype.sendChatMessage = async (_, room) => { window.messages.push(room); };
    }, modulePath("demo-api.js"));
    await person(page, "person-chris").click();
    await person(page, "person-ben").click();
    await picker(page).locator("[data-create-send]").click();
    await page.getByRole("button", { name: "Send anyway" }).click();
    await expect(picker(page)).toBeHidden();
    expect(await page.evaluate(() => window.messages)).toEqual(["room-person-ben"]);
});

test("an unsuccessful shared block refresh hides actions, keeps selection, then recovers", async ({ page }) => {
    await openPicker(page);
    await expect(add(page, "Add back Chris")).toBeVisible();
    await person(page, "person-ben").click();
    const reload = fail => page.evaluate(async ({ path, fail }) => {
        const { DemoAPI } = await import(path);
        DemoAPI.prototype.getBlockedUsers = async () => {
            if (fail) throw new Error("Offline");
            return [{ user_id: "person-dana" }];
        };
        window.dispatchEvent(new CustomEvent("valid:block-change", { detail: { viewerId: "demo-user", personId: null } }));
    }, { path: modulePath("demo-api.js"), fail });
    await reload(true);
    await expect(picker(page).locator(".friends-pill")).toHaveCount(0);
    await expect(person(page, "person-ben")).toHaveAttribute("aria-pressed", "true");
    await reload(false);
    await expect(add(page, "Add back Chris")).toBeVisible();
    await expect(person(page, "person-ben")).toHaveAttribute("aria-pressed", "true");
});

test("daily add reset appears only when separate messages need a new request", async ({ page }, info) => {
    await openPicker(page, "limit");
    const notice = picker(page).getByRole("status").filter({ hasText: "Daily add limit reached" });
    await expect(add(page, "Add Ben Carter")).toBeDisabled();
    await person(page, "classmate-2").click();
    await picker(page).locator("[data-pick-group]").first().click();
    const draft = picker(page).locator("[data-separate-message]");
    await draft.fill("Save my message");
    await expect(notice).toHaveCount(0);
    await person(page, "person-ben").click();
    await expect(notice).toContainText(/resets (tomorrow )?at /);
    await expect(picker(page).locator("[data-create-send]")).toBeEnabled();
    for (const [colorScheme, width] of [["light", 390], ["dark", 320]]) {
        await page.setViewportSize({ width, height: 844 });
        await page.emulateMedia({ colorScheme });
        await expect(page.locator("html")).toHaveAttribute("data-theme", colorScheme);
        await expect(notice).toBeInViewport();
        await page.screenshot({ path: info.outputPath("add-reset-" + colorScheme + ".png"), scale: "css", animations: "disabled" });
    }
    await person(page, "person-ben").click();
    await expect(notice).toHaveCount(0);
    await expect(draft).toHaveValue("Save my message");
});

for (const [name, pair, needsAdd] of [
    ["writable", {}, false],
    ["held", { people_request_messages_held: true }, true],
    ["ended", { friendship: "ended" }, true],
    ["read-only", { read_only: true }, true],
]) {
    test(`daily add reset for a nonfriend when the chat is ${name}`, async ({ page }) => {
        await openPicker(page, "limit", pair);
        await expect(add(page, "Add Ben Carter")).toBeDisabled();
        await person(page, "person-ben").click();
        await expect(picker(page).getByText(/Daily add limit reached/)).toHaveCount(0);
        await person(page, "classmate-2").click();
        await expect(picker(page).locator("[data-separate-message]")).toBeVisible();
        await expect(picker(page).getByText(/Daily add limit reached/)).toHaveCount(needsAdd ? 1 : 0);
    });
}
