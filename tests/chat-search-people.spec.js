import { expect, test } from "@playwright/test";
import { modulePath } from "./fixtures/app-modules.js";

const people = page => page.locator(".chat-search-people");
const rows = page => people(page).locator("[data-search-person]");
const input = page => page.locator(".chat-search-form input");
const button = (page, name) => people(page).getByRole("button", { name, exact: true });
const requests = page => page.evaluate(() => window.__validFriendsDemo?.requests || []);

async function openSearch(page, mode = "", { delaySchool = false, failBlocks = false } = {}) {
    await page.goto("/app/?demo=1&signin=1&recap=off&tab=chats&friends=" + mode);
    await page.evaluate(async ({ path, delaySchool, failBlocks }) => {
        window.delaySchool = delaySchool;
        const { DemoAPI } = await import(path);
        const api = DemoAPI.prototype;
        const base = [
            ["school", "Benc", "Lee"],
            ["contact", "Benc", "Reed"],
            ["blocked", "Benc", "Hidden"],
            ["person-chris", "Chris"],
            ["classmate-1", "Maya", "Chen", "maya_c"],
            ["classmate-2", "Noah", "Williams", "noahw"],
            ["person-lena", "Lena", "Ortiz", "lena.o"],
            ["demo-user", "Benc", "Me"],
        ];
        const roster = base.map(([user_id, first_name, last_name, username]) => ({
            user_id, first_name, last_name, username, school_name: "Westview High School",
        }));
        for (let i = 0; i < 600; i++) roster.push({ user_id: "school-" + i, first_name: "Reed", last_name: "School " + i });
        roster.push({ user_id: "late", first_name: "Zara", last_name: "Hale" });
        const status = api.getClassmatesStatus;
        api.getClassmatesStatus = async function (...args) {
            return { ...await status.apply(this, args), total_classmates: roster.length, is_unlocked: true, lock_reasons: [] };
        };
        api.getClassmates = async (_id, _query, limit) => structuredClone(limit == null ? roster : roster.slice(0, limit));
        api.getClassmatesWithMetadata = async function (...args) {
            window.directoryReads = (window.directoryReads || 0) + 1;
            if (window.delaySchool) await new Promise(done => { window.releaseSchool = done; });
            return { classmates: await this.getClassmates(...args), headers: new Headers({ "X-Classmates-Unlocked": "true" }) };
        };
        api.getAllContacts = async () => [
            { user_id: "contact", name: "Benc Reed", is_six7_user: true },
            { user_id: "outside", name: "Cora Reed", is_six7_user: true, school_name: "Oak High" },
        ];
        api.getBlockedUsers = async () => {
            if (failBlocks) throw new Error("Offline");
            return [{ user_id: "blocked" }];
        };
    }, { path: modulePath("demo-api.js"), delaySchool, failBlocks });
    await page.getByRole("button", { name: /^sign in$/i }).first().click();
    await page.getByRole("button", { name: "Search chats", exact: true }).click();
}

test("Chats search ranks an exact profile, contacts and classmates before conversation history", async ({ page }, info) => {
    await openSearch(page);
    const field = input(page);
    await field.fill("@benc");
    await expect(rows(page)).toHaveCount(3);
    await expect(rows(page)).toHaveText([/Ben Carter@benc/, /Benc Reed/, /Benc Lee/]);
    await expect(button(page, "Add Ben Carter")).toBeVisible();
    await expect(field).toHaveAttribute("placeholder", "Search people and chats");
    await field.press("Enter");
    await expect(page.locator(".chat-search-results").getByText("No results found")).toBeHidden();
    await expect(rows(page)).toHaveCount(3);
    for (const [colorScheme, width] of [["light", 390], ["dark", 320]]) {
        await page.setViewportSize({ width, height: 844 });
        await page.emulateMedia({ colorScheme });
        await expect(page.locator("html")).toHaveAttribute("data-theme", colorScheme);
        await page.screenshot({ path: info.outputPath("people-search-add-" + colorScheme + ".png"), scale: "css", animations: "disabled" });
    }
    await field.fill("Reed");
    await expect(rows(page)).toHaveCount(8);
    await expect(rows(page).nth(1)).toContainText("Cora Reed");
    await field.fill("Zara Hale");
    await expect(rows(page)).toHaveText([/Zara Hale/]);
    await field.fill("Noah");
    await expect(rows(page)).toHaveText([/Noah Williams/]);
    await expect(page.locator(".chat-search-results .chat-row").first()).toBeVisible();
    await expect(button(page, "Add Noah Williams")).toHaveCount(0);
    await expect(page.getByRole("button", { name: /Search all chats & messages/ })).toBeVisible();
    for (const [colorScheme, width] of [["light", 390], ["dark", 320]]) {
        await page.setViewportSize({ width, height: 844 });
        await page.emulateMedia({ colorScheme });
        await expect(page.locator("html")).toHaveAttribute("data-theme", colorScheme);
        await expect(people(page)).toBeInViewport();
        await page.screenshot({ path: info.outputPath("people-search-" + colorScheme + ".png"), scale: "css", animations: "disabled" });
    }
    expect(await page.evaluate(() => window.directoryReads)).toBeLessThanOrEqual(2);
});

test("profile Back preserves search, blocks revoke matches and Add back respects the warning", async ({ page }) => {
    await openSearch(page);
    await input(page).fill("Maya Chen");
    await rows(page).first().click();
    await expect(page.locator("#classmateProfileDialog")).toBeVisible();
    await page.goBack();
    await expect(page.locator("#classmateProfileDialog")).toBeHidden();
    await expect(input(page)).toHaveValue("Maya Chen");
    await expect(rows(page)).toHaveCount(1);
    await page.evaluate(() => dispatchEvent(new CustomEvent("valid:block-change", {
        detail: { viewerId: "demo-user", personId: "classmate-1", blocked: true },
    })));
    await expect(rows(page)).toHaveCount(0);
    await input(page).fill("Chris");
    await button(page, "Add back Chris").click();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toContainText("They go to college");
    await dialog.getByRole("button", { name: "Cancel" }).click();
    expect((await requests(page)).filter(r => r.method === "POST")).toHaveLength(0);
    await button(page, "Add back Chris").click();
    await dialog.getByRole("button", { name: "Follow back" }).click();
    await expect.poll(async () => (await requests(page)).filter(r => r.method === "POST").length).toBe(1);
    await expect(button(page, "Add back Chris")).toHaveCount(0);
    await expect(input(page)).toHaveValue("Chris");
});

test("a requested exact username stays requested when searched again, no Wave action", async ({ page }) => {
    await openSearch(page);
    await input(page).fill("@benc");
    await button(page, "Add Ben Carter").click();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toContainText("Do you know Ben?");
    await dialog.getByRole("button", { name: "Follow", exact: true }).click();
    await expect(people(page).getByText("Requested", { exact: true })).toBeVisible();
    await expect(page.locator("[data-wave-send]")).toHaveCount(0);
    await input(page).fill("Lena");
    await button(page, "Add Lena Ortiz").click();
    await expect(people(page).getByText("Requested", { exact: true })).toBeVisible();
    await expect(page.locator("[data-wave-send]")).toHaveCount(0);
    await input(page).fill("@benc");
    await expect(people(page).getByText("Requested", { exact: true })).toBeVisible();
    expect((await requests(page)).filter(r => r.method === "POST")).toHaveLength(2);
});

test("holding a match opens its profile without adding it", async ({ page }) => {
    await openSearch(page);
    await input(page).fill("Maya Chen");
    await rows(page).first().dispatchEvent("contextmenu", {}, { timeout: 3000 });
    await expect(page.locator("#classmateProfileDialog")).toBeVisible();
    expect((await requests(page)).filter(r => r.method === "POST")).toHaveLength(0);
});

test("a cancelled old roster cannot clear the next search or reopen after sign-out", async ({ page }) => {
    await openSearch(page, "", { delaySchool: true });
    await input(page).fill("Noah");
    await page.waitForFunction(() => window.releaseSchool);
    await page.locator("[data-cancel-chat-search]").click();
    await page.evaluate(() => { window.delaySchool = false; });
    await page.locator("[data-focus-chat-search]").click();
    await input(page).fill("Zara Hale");
    await expect(rows(page)).toHaveText([/Zara Hale/]);
    await page.evaluate(async () => { window.releaseSchool(); await new Promise(requestAnimationFrame); });
    await expect(rows(page)).toHaveText([/Zara Hale/]);
    await input(page).fill("Chris");
    await button(page, "Add back Chris").click();
    const dialog = page.getByRole("dialog", { name: "Do you know Chris?" });
    await expect(dialog).toBeVisible();
    await page.evaluate(() => dispatchEvent(new Event("valid:session-expired")));
    await expect(dialog).toBeHidden();
    await expect(people(page)).toBeEmpty();
    expect((await requests(page)).filter(r => r.method === "POST")).toHaveLength(0);
});

test("a failed block read leaves existing chat search available and shows no people", async ({ page }) => {
    await openSearch(page, "", { failBlocks: true });
    await input(page).fill("Noah");
    await page.waitForFunction(() => window.directoryReads > 0);
    await expect(page.locator(".chat-search-results .chat-row").first()).toBeVisible();
    await expect(people(page)).toBeHidden();
    await expect(rows(page)).toHaveCount(0);
});

test("restricted accounts get roster matches only, no exact username reads or actions", async ({ page }) => {
    await openSearch(page, "under13");
    await input(page).fill("@benc");
    await expect(rows(page)).toHaveCount(2);
    // Wait past the exact-username debounce and the demo lookup delay.
    await page.waitForTimeout(650);
    expect((await requests(page)).some(r => r.path.includes("/people/lookup"))).toBe(false);
    await expect(people(page).locator(".friends-pill")).toHaveCount(0);
});

test("disabled Friends leaves chat-only search", async ({ page }) => {
    await openSearch(page, "off");
    await input(page).fill("Noah");
    await expect(page.locator(".chat-search-results .chat-row").first()).toBeVisible();
    await expect(people(page)).toBeEmpty();
    await expect(input(page)).toHaveAttribute("placeholder", "Search chats & messages");
});

test("the daily limit disables Add but leaves incoming requests actionable", async ({ page }) => {
    await openSearch(page, "limit");
    await input(page).fill("Lena");
    await expect(button(page, "Add Lena Ortiz")).toBeDisabled();
    await input(page).fill("Chris");
    await expect(button(page, "Add back Chris")).toBeEnabled();
});
