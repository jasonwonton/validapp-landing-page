import { test, expect } from "@playwright/test";
import { modulePath } from "./fixtures/app-modules.js";

const sheet = page => page.getByRole("dialog", { name: "Reactions", exact: true });
const trigger = page => page.locator("[data-feed-detail='9001'] [data-reactors]");
async function open(page) {
    await page.goto("/app/?demo=1&signin=1");
    await page.getByRole("button", { name: /^sign in$/i }).click();
    await expect(trigger(page)).toBeVisible();
}
async function comments(page) {
    await page.getByRole("button", { name: "School", exact: true }).click();
    await page.locator("[data-feed-detail='9003']").click();
    await page.locator("#feedDetailDialog").getByRole("button", { name: "Open 4 comments" }).click();
    await page.locator("#commentsDialog [data-comment-reactors]").first().click();
}
async function bottom(page) {
    await sheet(page).locator(".reactor-list").evaluate(el => { el.scrollTop = el.scrollHeight; });
}

for (const colorScheme of ["light", "dark"]) test("poll reactions show times and open the right main profile in " + colorScheme, async ({page}, info) => {
    await page.emulateMedia({ colorScheme });
    await page.setViewportSize({ width: 320, height: 580 });
    await open(page);
    await trigger(page).click();
    const person = sheet(page).getByRole("button", { name: /Maya Chen/ });
    await expect(person).toBeVisible({ timeout: 1700 });
    await expect(person.locator("time")).toHaveText(/\dm/);
    await page.screenshot({ path: info.outputPath("feed-reactors-" + colorScheme + ".png"), animations: "disabled", scale: "css" });
    await person.click();
    await expect(sheet(page)).toBeHidden();
    await expect(page.locator("#classmateProfileCard")).toContainText("Maya");
});

test("comment reactor pages pass 100, keep rows on failure and retry the same cursor", async ({page}) => {
    await open(page);
    await page.evaluate(async path => {
        const { DemoAPI } = await import(path);
        window.pages = [];
        DemoAPI.prototype.getPollCommentReactors = async function (viewer, id, comment, offset, limit, cursor) {
            window.pages.push([offset, limit, cursor?.user_id]);
            if (window.pages.length === 2) throw new Error("server detail");
            return Array.from({ length: offset < 100 ? 50 : 1 }, (_, i) => ({
                user_id: "peer-" + (i + offset), first_name: "Person " + (i + offset),
                reaction_type: "fire", reacted_at: new Date(Date.now() - (i + offset) * 60000).toISOString(),
            }));
        };
    }, modulePath("demo-api.js"));
    await comments(page);
    await expect(sheet(page).getByText("Person 49", { exact: true })).toHaveCount(1);
    await bottom(page);
    await expect(sheet(page).getByRole("button", { name: "Try again" })).toBeVisible({ timeout: 1700 });
    await expect(sheet(page)).not.toContainText("server detail");
    await expect(sheet(page).getByText("Person 0", { exact: true })).toHaveCount(1);
    await sheet(page).getByRole("button", { name: "Try again" }).click();
    await expect(sheet(page).getByText("Person 99", { exact: true })).toHaveCount(1);
    await bottom(page);
    await expect(sheet(page).getByText("Person 100", { exact: true })).toHaveCount(1);
    expect(await page.evaluate(() => JSON.stringify(window.pages))).toEqual(JSON.stringify([[0,50,null],[50,50,"peer-49"],[50,50,"peer-49"],[100,50,"peer-99"]]));
});

test("an old poll request cannot replace a reopened list and sign-out clears it", async ({page}) => {
    await open(page);
    await page.evaluate(async path => {
        const { DemoAPI } = await import(path);
        let calls = 0;
        DemoAPI.prototype.getFeedReactors = async function () {
            const first = !calls++;
            if (first) await new Promise(resolve => { window.release = resolve; });
            return [{ user_id: "classmate-1", first_name: first ? "Stale" : "Fresh", reaction_type: "love" }];
        };
    }, modulePath("demo-api.js"));
    await trigger(page).click();
    await page.waitForFunction(() => !!window.release);
    await sheet(page).getByRole("button", { name: "Done" }).click();
    await trigger(page).click();
    await expect(sheet(page)).toContainText("Fresh");
    await page.evaluate(() => window.release());
    await page.waitForTimeout(100);
    await expect(sheet(page)).toContainText("Fresh", {timeout:900});
    await page.evaluate(() => window.dispatchEvent(new CustomEvent("valid:signed-out")));
    await expect(sheet(page)).toBeHidden();
});

test("a TBH retries the failed first page and keeps blocked people out across refresh", async ({page}) => {
    await open(page);
    await page.evaluate(async path => {
        const { DemoAPI } = await import(path);
        let reads = 0;
        DemoAPI.prototype.getFeedActivityReactors = async function () {
            if (!reads++) throw Object.assign(new Error("Private error"), { status: 403 });
            await this.blockUser(this.user.id, "hidden-user");
            window.hideVisible = () => this.blockUser(this.user.id, "still-visible");
            return [
                { user_id: "hidden-user", first_name: "Hidden", reaction_type: "fire" },
                { user_id: "still-visible", first_name: "Visible", reaction_type: "love" },
                { user_id: "still-visible", first_name: "Duplicate", reaction_type: "funny" },
            ];
        };
    }, modulePath("demo-api.js"));
    await page.locator('[data-tbh-detail^="received:"]').first().click();
    await page.locator("#tbhDetailDialog [data-reactors]").click();
    await expect(sheet(page)).toContainText("Please try again.");
    await expect(sheet(page)).not.toContainText("Private error");
    await sheet(page).getByRole("button", { name: "Try again" }).click();
    await expect(sheet(page).getByText("Visible", { exact: true })).toBeVisible();
    await expect(sheet(page)).not.toContainText(/Hidden|Duplicate/);
    await page.evaluate(() => window.hideVisible());
    await expect(sheet(page)).toBeHidden();
    await expect(page.locator("#reactorList [data-reactor-id]")).toHaveCount(0);
});

test("all four real adapters page with the unmodified timestamp and matching user id", async ({page}) => {
    await page.goto("/app/?demo=1");
    const paths = await page.evaluate(async path => {
        const { ValidAPI } = await import(path);
        const api = new ValidAPI();
        api.request = url => url;
        const cursor = { user_id: "last", reacted_at: "2026-12-22T04:03:02.123456+00:00" };
        return [
            api.getFeedReactors("me", 12, "", 50, 50, cursor),
            api.getFeedActivityReactors("me", "activity", "", 50, 50, cursor),
            api.getPollCommentReactors("me", 12, "comment", 50, 50, cursor),
            api.getFeedActivityCommentReactors("me", "activity", "comment", 50, 50, cursor),
        ];
    }, modulePath("api.js"));
    for (const path of paths) {
        const query = new URL(path, page.url()).searchParams;
        expect(Object.fromEntries(query)).toEqual({ limit: "50", before_user_id: "last", before_reacted_at: "2026-12-22T04:03:02.123456+00:00" });
    }
});

test("a profile opened from a comment appears above the thread and Back restores the draft", async ({ page }) => {
    await open(page);
    await page.evaluate(async path => {
        const { DemoAPI } = await import(path);
        DemoAPI.prototype.getPollCommentReactors = async () => [
            { user_id: "classmate-1", first_name: "Maya", last_name: "Chen", reaction_type: "love" },
        ];
    }, modulePath("demo-api.js"));
    await page.getByRole("button", { name: "School", exact: true }).click();
    await page.locator("[data-feed-detail='9003']").click();
    await page.locator("#feedDetailDialog").getByRole("button", { name: "Open 4 comments" }).click();
    await page.locator("#commentDraft").fill("Still writing");
    await page.locator("#commentsDialog [data-comment-reactors]").first().click();
    await sheet(page).getByRole("button", { name: /Maya Chen/ }).click();
    await expect(page.locator("#classmateProfileCard")).toContainText("Maya");
    await expect.poll(() => page.evaluate(() => document.elementFromPoint(innerWidth / 2, innerHeight / 2)
        .closest(".detail-screen")?.id), { timeout: 1300 }).toBe("classmateProfileDialog");
    await page.goBack();
    await expect(page.locator("#classmateProfileDialog")).toBeHidden();
    await expect(page.locator("#commentDraft")).toBeEditable();
    await expect(page.locator("#commentDraft")).toHaveValue("Still writing");
});

test("a refused second page clears the list and retry restarts from the beginning", async ({ page }) => {
    await open(page);
    await page.evaluate(async path => {
        const { DemoAPI } = await import(path);
        window.offsets = [];
        DemoAPI.prototype.getFeedReactors = async (_, id, type, offset) => {
            window.offsets.push(offset);
            if (window.offsets.length === 2) throw Object.assign(new Error(), { status: 404 });
            return Array.from({ length: window.offsets.length === 1 ? 50 : 1 }, (_, i) => ({
                user_id: "p" + (offset + i), first_name: "Reactor" + (offset + i), reaction_type: "love", reacted_at: new Date().toISOString(),
            }));
        };
    }, modulePath("demo-api.js"));
    await trigger(page).click();
    await expect(sheet(page).getByText("Reactor49")).toHaveCount(1);
    await bottom(page);
    await sheet(page).getByRole("button", { name: "Try again" }).click();
    await expect(sheet(page).getByText("Reactor0")).toHaveCount(1, {timeout: 1300});
    expect(await page.evaluate(() => window.offsets)).toEqual([0, 50, 0]);
});
