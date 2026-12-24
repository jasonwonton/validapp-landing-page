import { expect, test } from "@playwright/test";
import { modulePath } from "./fixtures/app-modules.js";

async function openLargeSchool(page, mode = "") {
    await page.goto("/app/?demo=1&signin=1&recap=off");
    await page.evaluate(async ({ path, mode }) => {
        const { DemoAPI } = await import(path);
        const roster = Array.from({ length: 550 }, (_, i) => ({
            user_id: "classmate-" + i, first_name: "Alex", last_name: "Hill " + i,
            username: "alex_" + i, grade: "Senior",
        }));
        roster.push({ user_id: "classmate-zoe", first_name: "Zoe", last_name: "Reed", username: "zoe_reed", grade: "Senior" });
        const zoe = roster.at(-1);
        if (mode === "order") {
            roster.push({ ...zoe, user_id: "m", first_name: "Zach", gender: "boy" });
            const original = DemoAPI.prototype.getProfile;
            DemoAPI.prototype.getProfile = async function (id) {
                return { ...await original.call(this, id), gender: "female", active_targeted_boosts: [
                    { target_user_id: "classmate-2", remaining_uses: 1 },
                    { target_user_id: "classmate-3", remaining_uses: 3 },
                ] };
            };
        }
        if (mode === "filtered" || mode === "retry") {
            roster.unshift({ ...zoe, user_id: "demo-user", last_name: "Self" },
                { ...zoe, user_id: "blocked-peer", last_name: "Blocked" });
        }
        window.failBlockRead = mode === "retry";
        DemoAPI.prototype.getBlockedUsers = async function () {
            if (window.failBlockRead) throw new Error("Offline");
            return [{ user_id: "blocked-peer" }];
        };
        const getProfile = DemoAPI.prototype.getProfile;
        DemoAPI.prototype.getProfile = async function (id) {
            if (id === zoe.user_id) return { ...zoe };
            return getProfile.call(this, id);
        };
        const status = DemoAPI.prototype.getClassmatesStatus;
        DemoAPI.prototype.getClassmatesStatus = async function (...args) {
            return { ...await status.apply(this, args), total_classmates: roster.length,
                joined_users: roster.length, is_unlocked: true, lock_reasons: [] };
        };
        DemoAPI.prototype.getClassmates = async function (_userId, search = "", limit) {
            const query = search.trim().toLowerCase();
            const matches = roster.filter(person =>
                (person.first_name + " " + person.last_name + " " + person.username).toLowerCase().includes(query));
            return structuredClone(limit == null ? matches : matches.slice(0, limit));
        };
        DemoAPI.prototype.getClassmatesWithMetadata = async function (...args) {
            const headers = new Headers({ "X-Total-Classmates": String(roster.length) });
            if (mode === "locked") {
                headers.set("X-Classmates-Unlocked", "false");
                headers.set("X-Classmates-Lock-Reasons", "votes");
                headers.set("X-Classmates-Votes-Cast", "1");
                headers.set("X-Classmates-Required-Votes", "3");
            }
            return { classmates: await this.getClassmates(...args), activeThisWeekCount: 6, headers };
        };
        window.boostPurchases = 0;
        DemoAPI.prototype.purchaseTargetedBoost = async () => { window.boostPurchases++; };
    }, { path: modulePath("demo-api.js"), mode });
    await page.getByRole("button", { name: /^sign in$/i }).first().click();
    await page.getByRole("button", { name: "Profile", exact: true }).click();
}

for (const [name, trigger, picker, key] of [
    ["Classmates", /^Classmates$/, "classmateDirectory", "data-directory-classmate"],
    ["Target a classmate", /Target a classmate/, "targetedBoost", "data-targeted-boost"],
]) {
    test(name + " can find a student beyond the first 500 without drawing the whole school", async ({ page }, info) => {
        await openLargeSchool(page);
        await page.getByRole("button", { name: trigger }).click();
        const dialog = page.locator("#" + picker + "Dialog");
        const rows = dialog.locator(".classmate-picker-row");
        await expect(rows.first()).toBeVisible();
        expect(await rows.count()).toBeLessThanOrEqual(50);
        await dialog.locator("#" + picker + "Search").fill("Zoe");
        await expect(rows).toHaveCount(1);
        // A classmate's row is a card with Add beside the person; a boost's is one button.
        const person = dialog.locator(`[${key}="classmate-zoe"]`);
        await expect(person).toHaveCount(1);
        await expect(rows).toContainText("Zoe Reed");
        await expect(person).toBeEnabled();
        for (const colorScheme of ["light", "dark"]) {
            await page.emulateMedia({ colorScheme });
            await expect(page.locator("html")).toHaveAttribute("data-theme", colorScheme);
            await page.screenshot({ path: info.outputPath(picker + "-" + colorScheme + ".png"), animations: "disabled", scale: "css" });
        }
        await person.click();
        if (picker === "classmateDirectory") {
            await expect(page.locator("#classmateProfileDialog")).toBeVisible();
            await expect(page.locator("#classmateProfileCard")).toContainText("Zoe Reed");
            await expect(page.locator("#auraSpendDialog")).toBeHidden();
        } else {
            await expect(page.locator("#auraSpendDialog")).toBeVisible();
            await expect(page.locator("#auraSpendTitle")).toHaveText("Target Zoe");
            await expect(page.locator("#auraSpendMessage")).toContainText("Zoe's polls");
        }
        expect(await page.evaluate(() => window.boostPurchases)).toBe(0);
    });
}

for (const [trigger, picker] of [[/^Classmates$/, "classmateDirectory"], [/Target a classmate/, "targetedBoost"]]) {
    test(picker + " rechecks unlock before offering cached people", async ({ page }) => {
        await openLargeSchool(page);
        await page.evaluate(async path => {
            const { DemoAPI } = await import(path);
            DemoAPI.prototype.getClassmatesStatus = async () => ({
                is_unlocked: false, votes_cast: 1, required_votes: 3, lock_reasons: ["votes"],
            });
        }, modulePath("demo-api.js"));
        await page.getByRole("button", { name: trigger }).click();
        const dialog = page.locator("#" + picker + "Dialog");
        await expect(dialog.getByRole("button", { name: /vote/i })).toBeVisible({ timeout: 2500 });
        await expect(dialog.locator(".classmate-picker-row")).toHaveCount(0);
        await expect(page.locator("#schoolCard .school-leaderboard")).toHaveAttribute("inert", "", { timeout: 800 });
        await expect(dialog.locator("input")).toBeHidden();
        await dialog.getByRole("button", { name: /vote/i }).click();
        await expect(dialog).toBeHidden();
        expect(await page.evaluate(() => window.boostPurchases)).toBe(0);
    });
}

for (const [trigger, picker] of [[/^Classmates$/, "classmateDirectory"], [/Target a classmate/, "targetedBoost"]]) {
    test(picker + " honors a locked roster header even with unlocked status and rows", async ({ page }) => {
        await openLargeSchool(page, "locked");
        await page.getByRole("button", { name: trigger }).click();
        const dialog = page.locator("#" + picker + "Dialog");
        await expect(dialog.getByRole("button", { name: /vote/i })).toBeVisible();
        await expect(dialog.locator(".classmate-picker-row")).toHaveCount(0);
    });

    for (const mode of ["filtered", "retry"]) {
        test(picker + " excludes self and blocked accounts" + (mode === "retry" ? " after a failed block read" : ""), async ({ page }) => {
            await openLargeSchool(page, mode);
            await page.getByRole("button", { name: trigger }).click();
            const dialog = page.locator("#" + picker + "Dialog");
            const rows = dialog.locator(".classmate-picker-row");
            if (mode === "retry") {
                const retry = dialog.getByRole("button", { name: "Try again" });
                await expect(retry).toBeVisible();
                await expect(rows).toHaveCount(0);
                await page.evaluate(() => { window.failBlockRead = false; });
                await retry.click();
            }
            await expect(rows.first()).toBeVisible();
            await expect(dialog).not.toContainText("Zoe Self");
            await expect(dialog).not.toContainText("Zoe Blocked");
            await dialog.locator("#" + picker + "Search").fill("Zoe");
            await expect(rows).toHaveCount(1);
            await expect(rows).toContainText("Zoe Reed");
            expect(await page.evaluate(() => window.boostPurchases)).toBe(0);
        });
    }
}

test("targeted boosts show active people by remaining uses, then use the iOS order", async ({ page }) => {
    await openLargeSchool(page, "order");
    await page.getByRole("button", { name: /Target a classmate/ }).click();
    const rows = page.locator("#targetedBoostList [data-targeted-boost]");
    await expect(rows.nth(0)).toHaveAttribute("data-targeted-boost", "classmate-3", { timeout: 1200 });
    await expect(rows.nth(0)).toBeDisabled();
    await expect(rows.nth(1)).toHaveAttribute("data-targeted-boost", "classmate-2");
    await expect(rows.nth(1)).toBeDisabled();
    await expect(rows.nth(2)).toHaveAttribute("data-targeted-boost", "m");
    await expect(rows.nth(2)).toBeEnabled();
});

// TargetedBoostSheetView: the server says how long a boost lasts.
for (const [days, duration] of [[undefined, "for 24 hours (or until they vote)"], [0, "until they vote"], [1, "for 24 hours (or until they vote)"], [5, "for 5 days (or until they vote)"]]) {
    test(`Target Classmates says a boost lasts ${duration} when the server sends ${days} days`, async ({ page }) => {
        await page.goto("/app/?demo=1&signin=1&recap=off");
        await page.evaluate(async ({ path, days }) => {
            const { DemoAPI } = await import(path);
            const getConfig = DemoAPI.prototype.getConfig;
            DemoAPI.prototype.getConfig = async function () { return { ...await getConfig.call(this), targeted_visibility_boost_duration_days: days }; };
        }, { path: modulePath("demo-api.js"), days });
        await page.getByRole("button", { name: /^sign in$/i }).first().click();
        await page.getByRole("button", { name: "Profile", exact: true }).click();
        await page.getByRole("button", { name: /Target a classmate/ }).click();
        const sheet = page.getByRole("dialog", { name: "Target Classmates", exact: true });
        await expect(sheet.locator(".classmate-picker-note")).toHaveText(`Jump to the top of your classmate's polls ${duration}.`);
        const search = sheet.getByPlaceholder("Search classmates", { exact: true });
        await search.fill("nobody by this name");
        await expect(sheet.locator(".classmate-picker-list")).toHaveText(/^\s*No classmates yet\s*Invite more classmates to unlock targeted boosts\.\s*$/);
        await search.fill("Maya");
        await sheet.locator("[data-targeted-boost]").first().click();
        const card = page.getByRole("dialog", { name: "Target Maya", exact: true });
        await expect(card.locator("#auraSpendMessage")).toHaveText(`Jump to the top of Maya's polls ${duration}.`);
    });
}
