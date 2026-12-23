import { expect, test } from "@playwright/test";
import { modulePath } from "./fixtures/app-modules.js";

const purchase = page => page.getByRole("button", { name: /Request a TBH for/ });
const picker = page => page.getByRole("dialog", { name: "Request a TBH", exact: true });
const rows = page => picker(page).locator("[data-tbh-target]");
const search = page => picker(page).getByPlaceholder("Search classmates");
const target = (page, name) => picker(page).getByRole("button", { name });

async function openPicker(page, failPage = false) {
    await page.goto("/app/?demo=1&signin=1");
    await page.evaluate(async ({ path, failPage }) => {
        const { DemoAPI } = await import(path);
        const person = (first_name, last_name, state = "eligible") => ({
            user_id: first_name + "-" + last_name, first_name, last_name, grade: "Senior", state,
            next_allowed_at: state === "cooldown" ? new Date(Date.now() + 6 * 3_600_000).toISOString() : null,
        });
        const people = Array.from({ length: 50 }, (_, i) => person(i < 25 ? "Alex" : "Blair", String(i).padStart(2, "0")));
        people.push(person("Kai", "Lane"), person("Zoe", "Reed"), person("Zoe", "Hill", "cooldown"),
            person("Zoe", "Day", "active"), person("Zoe", "Fox", "unavailable"));
        window.tbhReads = [];
        DemoAPI.prototype.getTbhRequestTargets = async function (_userId, query = "", cursor = null) {
            const term = query.trim().toLowerCase();
            window.tbhReads.push([term, cursor]);
            // Simulate an old server result that still arrives after a cancelled read.
            if (term === "kai") await new Promise(resolve => { window.finishKai = resolve; });
            if (cursor === "after-ab" && failPage) {
                failPage = false;
                throw Object.assign(new Error("Temporarily offline"), { status: 503 });
            }
            const matches = people.filter(p => (p.first_name + " " + p.last_name).toLowerCase().includes(term));
            const start = cursor === "after-ab" ? 50 : 0;
            return { items: matches.slice(start, start + 50), next_cursor: matches.length > start + 50 ? "after-ab" : null };
        };
    }, { path: modulePath("demo-api.js"), failPage });
    await page.getByRole("button", { name: /^sign in$/i }).first().click();
    await page.getByRole("button", { name: "Profile", exact: true }).click();
    await purchase(page).click();
    await expect(rows(page)).toHaveCount(50);
}

async function scrollToEnd(page) {
    await picker(page).locator("#tbhTargetList").evaluate(list => { list.scrollTop = list.scrollHeight; });
}

async function holdSearch(page) {
    await search(page).fill("Kai");
    await page.waitForFunction(() => !!window.finishKai, null, { timeout: 3000 });
}

async function finishSearch(page) {
    await page.evaluate(async () => {
        window.finishKai();
        await new Promise(requestAnimationFrame);
    });
}

test("scrolling past A and B reaches a later eligible TBH recipient without spending aura", async ({ page }) => {
    await openPicker(page);
    await scrollToEnd(page);
    await expect(target(page, /Zoe Reed/)).toBeEnabled();
    await expect(rows(page)).toHaveCount(55);
    expect(await page.evaluate(() => window.tbhReads)).toEqual([["", null], ["", "after-ab"]]);
    await target(page, /Zoe Reed/).click();
    await expect(picker(page)).toContainText("Asking Zoe");
});

test("search covers classmates beyond page one and respects server eligibility", async ({ page }, info) => {
    await openPicker(page);
    await search(page).fill("Zoe");
    await expect(rows(page)).toHaveCount(4);
    expect(await page.evaluate(() => window.tbhReads)).toEqual([["", null], ["zoe", null]]);
    await expect(target(page, /Zoe Reed/)).toBeEnabled();
    for (const [name, status] of [[/Zoe Hill/, /Again in/], [/Zoe Day/, /Requested/], [/Zoe Fox/, /Unavailable/]]) {
        await expect(target(page, name)).toBeDisabled();
        await expect(target(page, name)).toContainText(status);
    }
    for (const colorScheme of ["light", "dark"]) {
        await page.emulateMedia({ colorScheme });
        await expect(page.locator("html")).toHaveAttribute("data-theme", colorScheme);
        // Status text must remain legible even on an unavailable row.
        await expect(target(page, /Zoe Hill/)).toHaveCSS("opacity", "1", { timeout: 800 });
        await page.screenshot({ path: info.outputPath("tbh-" + colorScheme + ".png"), scale: "css", animations: "disabled" });
    }
});

test("a delayed TBH search cannot replace a newer query", async ({ page }) => {
    await openPicker(page);
    await holdSearch(page);
    await search(page).fill("Zoe");
    await expect(target(page, /Zoe Reed/)).toBeVisible();
    await finishSearch(page);
    await expect(search(page)).toHaveValue("Zoe");
    await expect(target(page, /Zoe Reed/)).toBeVisible();
    await expect(target(page, /Kai Lane/)).toHaveCount(0);
});

test("closing and reopening the TBH picker discards the previous search", async ({ page }) => {
    await openPicker(page);
    await holdSearch(page);
    await picker(page).getByRole("button", { name: "Close", exact: true }).click();
    await expect(picker(page)).toBeHidden();
    await purchase(page).click();
    await expect(rows(page)).toHaveCount(50);
    await finishSearch(page);
    await expect(search(page)).toHaveValue("");
    await expect(rows(page)).toHaveCount(50);
    await expect(target(page, /Kai Lane/)).toHaveCount(0);
});

test("a failed later page keeps existing TBH recipients and retries the same cursor", async ({ page }) => {
    await openPicker(page, true);
    await scrollToEnd(page);
    const retry = picker(page).getByRole("button", { name: /try again|retry/i });
    await expect(retry).toBeVisible();
    await expect(rows(page)).toHaveCount(50);
    await retry.click();
    await expect(target(page, /Zoe Reed/)).toBeEnabled();
    await expect(rows(page)).toHaveCount(55);
    expect(await page.evaluate(() => window.tbhReads)).toEqual([["", null], ["", "after-ab"], ["", "after-ab"]]);
});

test("TBH browser Back releases the roster and Forward restores a working search", async ({ page }) => {
    await openPicker(page);
    await holdSearch(page);
    await page.goBack();
    await expect(picker(page)).toBeHidden();
    await expect(page.locator("#tbhRequestBody")).toBeEmpty();
    await page.goForward();
    await expect(rows(page)).toHaveCount(50);
    await finishSearch(page);
    await search(page).fill("Zoe");
    await target(page, /Zoe Reed/).click();
    await expect(picker(page)).toContainText("Asking Zoe");
    await picker(page).getByRole("button", { name: "Back", exact: true }).click();
    await expect(search(page)).toHaveValue("Zoe");
    await expect(rows(page)).toHaveCount(4);
});

test("TBH expiry removes the picker and late results", async ({ page }) => {
    await openPicker(page);
    await holdSearch(page);
    await page.evaluate(() => window.dispatchEvent(new Event("valid:session-expired")));
    await finishSearch(page);
    await expect(page.locator("#tbhRequestDialog")).toHaveClass(/hidden/);
    await expect(page.locator("#tbhRequestBody")).toBeEmpty();
});

test("a TBH profile outside the initial page selects only the exact eligible account", async ({ page }) => {
    await page.goto("/app/?demo=1&signin=1&recap=off&tab=feed&foryou=1");
    await page.evaluate(async path => {
        const { DemoAPI } = await import(path);
        const config = DemoAPI.prototype.getConfig;
        DemoAPI.prototype.getConfig = async function () {
            return { ...await config.call(this), profile_redesign_enabled: true };
        };
        DemoAPI.prototype.getTbhRequestTargets = async function (_owner, query) {
            const maya = this.tbhTargets.find(person => person.first_name === "Maya");
            const twin = { ...maya, user_id: "twin", first_name: "Ana Maya" };
            return { items: query === "Maya Chen" ? [twin, maya] : [twin], next_cursor: null };
        };
    }, modulePath("demo-api.js"));
    await page.getByRole("button", { name: /^sign in$/i }).first().click();
    await page.getByRole("button", { name: "Profile", exact: true }).click();
    await page.locator("[data-school-classmate]").first().click();
    await page.locator("[data-classmate-tbh]").click();
    await expect(picker(page)).toContainText("Asking Maya");
    await picker(page).getByRole("button", { name: "Back", exact: true }).click();
    await expect(rows(page)).toHaveCount(2);
    await expect(search(page)).toHaveValue("Maya Chen");
});

test("filtered TBH pages deduplicate, stop at repeated cursors and clear to the first page", async ({ page }) => {
    await openPicker(page);
    await page.evaluate(async path => {
        const { DemoAPI } = await import(path);
        const get = DemoAPI.prototype.getTbhRequestTargets;
        DemoAPI.prototype.getTbhRequestTargets = async function (owner, term, cursor) {
            if (!term) return get.call(this, owner, term, cursor);
            const person = { user_id: "1", first_name: "Zoe", last_name: "Reed", state: "eligible" };
            window.tbhReads.push([term, cursor]);
            return { items: cursor ? [person, { ...person, user_id: "2", last_name: "Hill" }] : [person], next_cursor: "again" };
        };
    }, modulePath("demo-api.js"));
    await search(page).fill("Zoe");
    await target(page, "Load more").click();
    await expect(rows(page)).toHaveCount(2);
    await expect(target(page, "Load more")).toHaveCount(0);
    await search(page).clear();
    await expect(rows(page)).toHaveCount(50);
    expect(await page.evaluate(() => window.tbhReads)).toEqual([["", null], ["Zoe", null], ["Zoe", "again"], ["", null]]);
});
