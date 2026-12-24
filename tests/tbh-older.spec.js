import { expect, test } from "@playwright/test";
import { modulePath } from "./fixtures/app-modules.js";

const lastRequest = page => page.locator('[data-tbh-request="older-21"]');
const lastInbox = page => page.locator('[data-tbh-detail="received:received-51"]');
const lastSent = page => page.locator('[data-tbh-detail="sent:sent-51"]');
const reads = page => page.evaluate(() => window.pageReads);
async function inbox(page, mode = "ok", link = "") {
    await page.goto("/app/?demo=1&signin=1&recap=off&tab=feed" + (link ? "&notification=tbh_request&tbh_request_id=" + link : ""));
    await page.evaluate(async ({ path, mode }) => {
        const { DemoAPI } = await import(path);
        const api = DemoAPI.prototype;
        window.pageReads = [];
        window.opened = [];
        api.openTbhRequest = async (_, id) => { window.opened.push(id); };
        const stamp = i => new Date(Date.UTC(2026, 9, 1, 12, -i)).toISOString();
        const request = (base, n) => ({ ...base, id: "older-" + n, requester_user_id: "peer-" + n,
            requester_first_name: n === 21 ? "Robin" : "Friend " + n, created_at: stamp(n), opened_at: null });
        api.getPendingTbhRequests = async function (user, cursor) {
            if (!cursor) return { items: Array.from({length:20}, (_,i) => request(this.tbhPending[0], i+1)), next_cursor: "20", actionable_count: 21, snoozed_count: 1 };
            window.pageReads.push(["pending", user, cursor]);
            if (mode === "hold") await new Promise(resolve => { window.finishPage = resolve; });
            return { items: [request(this.tbhPending[0],20), request(this.tbhPending[0],21),
                { ...request(this.tbhPending[0],22), snoozed_until:"2099-01-01T00:00:00Z" }], next_cursor: mode === "repeat" ? "20" : null };
        };
        for (const [method, key, kind] of [["getTbhInbox","tbhInbox","received"],["getSentTbhs","tbhSent","sent"]]) {
            api[method] = async function (user, page) {
                const row = i => ({ ...this[key][0], id: kind + "-" + i, activity_id: null, created_at: stamp(i), body: "An older " + kind + " TBH " + i });
                if (!page) return { items: Array.from({length:50}, (_,i) => row(i+1)) };
                window.pageReads.push([kind, user, page]);
                if (mode === "retry" && kind === "sent" && !window.didFail) {
                    window.didFail = true;
                    throw new Error("Offline");
                }
                return { items: [row(50), row(51)] };
            };
        }
    }, { path: modulePath("demo-api.js"), mode });
    await page.getByRole("button", { name: /^sign in$/i }).first().click();
    if (link) return;
    await page.locator('[data-inbox-filter="tbhs"]').click();
    await expect(page.locator('[data-tbh-request="older-20"]')).toBeVisible();
}
async function bottom(page) {
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
}

for (const colorScheme of ["light","dark"]) test("older TBHs continue each feed independently in " + colorScheme, async ({ page }, info) => {
    await page.emulateMedia({ colorScheme, reducedMotion: "reduce" });
    await inbox(page);
    expect(await reads(page)).toEqual([]);
    await bottom(page);
    await expect(lastRequest(page)).toHaveCount(1, {timeout: 2000});
    await expect(lastInbox(page)).toHaveCount(1);
    await expect(lastSent(page)).toHaveCount(1);
    await expect(page.locator('[data-tbh-request="older-22"]')).toHaveCount(0);
    await expect(page.locator('[data-tbh-detail="sent:sent-50"]')).toHaveCount(1);
    expect(await reads(page)).toEqual(expect.arrayContaining([
        ["pending", "demo-user", "20"],
        ...["received", "sent"].map(kind => [kind, "demo-user", expect.objectContaining({
            offset: 50, before_created_at: "2026-10-01T11:10:00.000Z", before_id: kind + "-50",
        })]),
    ]));
    await lastRequest(page).evaluate(node => node.scrollIntoView({ block: "center", behavior: "instant" }));
    await expect(lastRequest(page)).toBeInViewport({ ratio: 1 });
    await page.screenshot({ path: info.outputPath("tbh-older-" + colorScheme + ".png"), animations: "disabled", scale: "css" });
    await lastRequest(page).click();
    await expect(page.getByRole("heading", {name:"TBH for Robin"})).toBeVisible();
    expect(await page.evaluate(() => window.opened)).toEqual(["older-21"]);
});

test("an older linked request opens only the matching composer", async ({page}) => {
    await inbox(page,"ok","older-21");
    await expect(page.getByRole("heading", {name:"TBH for Robin"})).toBeVisible({timeout:2200});
    expect(await reads(page)).toEqual([["pending","demo-user","20"]]);
    expect(await page.evaluate(() => window.opened)).toEqual(["older-21"]);
});

test("retry only the failed continuation and preserve the two successful pages", async ({ page }) => {
    await inbox(page, "retry");
    await bottom(page);
    const retry = page.locator("[data-tbh-more]");
    await expect(retry).toHaveText("Try again");
    await expect(lastRequest(page)).toHaveCount(1);
    await expect(lastInbox(page)).toHaveCount(1);
    await expect(lastSent(page)).toHaveCount(0);
    await retry.click();
    await expect(lastSent(page)).toHaveCount(1);
    expect((await reads(page)).map(([kind]) => kind)).toEqual(["pending", "received", "sent", "sent"]);
    await expect(retry).toBeHidden();
});

test("Give a TBH loads just pending requests and opens the chosen person", async ({ page }) => {
    await inbox(page);
    await page.locator("[data-give-tbh]").click();
    const sheet = page.locator("#giveTbhDialog");
    await sheet.getByRole("button", { name: "Show more requests" }).click();
    await sheet.locator('[data-give-tbh-request="older-21"]').click();
    await expect(page.getByRole("heading", { name: "TBH for Robin" })).toBeVisible();
    expect(await reads(page)).toEqual([["pending", "demo-user", "20"]]);
    expect(await page.evaluate(() => window.opened)).toEqual(["older-21"]);
});

test("a repeated cursor stops and a snoozed link never opens", async ({ page }) => {
    await inbox(page, "repeat", "older-22");
    await expect(lastRequest(page)).toHaveCount(1);
    await expect(page.locator("#tbhComposerDialog")).toBeHidden();
    expect(await reads(page)).toEqual([["pending", "demo-user", "20"]]);
    expect(await page.evaluate(() => window.opened)).toEqual([]);
});

test("a late pending page cannot open a linked composer after sign out", async ({ page }) => {
    await inbox(page, "hold", "older-21");
    await page.waitForFunction(() => window.finishPage);
    await page.evaluate(() => {
        window.dispatchEvent(new Event("valid:session-expired"));
        window.finishPage();
    });
    await expect(page.locator("#tbhComposerDialog")).toBeHidden();
    await expect(lastRequest(page)).toHaveCount(0);
    expect(await page.evaluate(() => window.opened)).toEqual([]);
});

test("TBH continuation parameters match the real adapter", async ({ page }) => {
    await page.goto("/app/?demo=1&signin=1");
    const urls = await page.evaluate(async path => {
        const { ValidAPI } = await import(path);
        const api = new ValidAPI();
        api.request = path => path;
        const query = { limit: 50, offset: 100, before_created_at: "2026-09-10T10:30:00+00:00", before_id: "example" };
        return [api.getPendingTbhRequests("me", "40"), api.getTbhInbox("me", query), api.getSentTbhs("me", query)];
    }, modulePath("api.js"));
    const suffix = "?limit=50&offset=100&before_created_at=2026-09-10T10%3A30%3A00%2B00%3A00&before_id=example";
    expect(urls).toEqual(["/users/me/tbh-requests/pending?limit=20&cursor=40", "/users/me/tbh-inbox" + suffix, "/users/me/tbh-sent" + suffix]);
});

test("dismissal during a pending read invalidates the old page and adjusts the queue offset", async ({ page }) => {
    await inbox(page, "hold");
    await bottom(page);
    await page.waitForFunction(() => window.finishPage);
    const row = page.locator('[data-tbh-request="older-20"]').locator("..");
    await row.locator("[data-tbh-menu]").click();
    await page.locator('dialog.safety-action-sheet [data-sheet-action="dismiss"]').click();
    await expect(row).toHaveCount(0);
    await page.evaluate(() => { window.finishPage(); window.finishPage = null; });
    const more = page.locator("[data-tbh-more]");
    await expect(more).toBeEnabled();
    await expect(lastRequest(page)).toHaveCount(0);
    await bottom(page);
    await page.waitForFunction(() => window.finishPage);
    await page.evaluate(() => window.finishPage());
    await expect(lastRequest(page)).toHaveCount(1);
    await expect(row).toHaveCount(0);
    expect((await reads(page)).filter(([key]) => key === "pending")).toEqual([
        ["pending", "demo-user", "20"], ["pending", "demo-user", "19"],
    ]);
});
