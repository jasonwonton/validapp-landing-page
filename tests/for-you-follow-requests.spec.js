import { test, expect } from "@playwright/test";
import { modulePath } from "./fixtures/app-modules.js";

async function openRequests(page) {
    await page.goto("/app/?demo=1&signin=1&recap=off&tab=feed&foryou=1&fysetup=private&fyreqmore=1");
    await page.getByRole("button", { name: /^sign in$/i }).first().click();
    await page.locator(".fy-page .fy-avatar-button").first().click();
    await page.locator(".fy-profile-screen:not(.hidden) [data-fy-follow-list=followers]").click();
    const lists = page.locator(".fy-follows-screen:not(.hidden)").last();
    await lists.getByRole("button", { name: /^Follow requests/ }).click();
    const screen = page.locator(".fy-requests-screen:not(.hidden)");
    await expect(screen.locator(".fy-requests-item")).toHaveCount(3);
    await expect(screen.locator("[data-requests-more]")).toHaveCount(0);
    return screen;
}

for (const theme of ["light", "dark"]) test("a short follow request list can recover a failed second page in " + theme, async ({page}, info) => {
    await page.emulateMedia({ colorScheme: theme });
    await page.setViewportSize({width: 390, height: 850});
    const screen = await openRequests(page);
    const retry = screen.getByRole("button", {name:"Try again"});
    const firstRemove = screen.getByRole("button", {name:/^Remove @/}).first();
    for (let i = 0; i < 3; i++) await firstRemove.click();
    await expect(screen.getByText("No follow requests right now.")).toHaveCount(0);
    await expect(retry).toBeVisible();
    await page.screenshot({path:info.outputPath("requests-retry-" + theme + ".png"),scale:"css"});
    await page.evaluate(async path => {
        const setup = await (await import(path)).forYouSetupAPI();
        window.reads = [];
        setup.followRequests = async (id, {cursor} = {}) => {
            reads.push(cursor || "first");
            return {requests: [{id:"demo", username:cursor ? "next" : "newest"}],next_cursor:null};
        };
    }, modulePath("for-you/profile-gate.js"));
    await retry.click();
    await expect(screen.getByRole("button",{name:"Approve @next"})).toBeVisible();
    await screen.getByRole("button",{name:"Refresh"}).click();
    await expect(screen.getByRole("button",{name:"Approve @newest"})).toBeVisible();
    await expect(screen.getByRole("button",{name:"Approve @next"})).toHaveCount(0);
    expect(await page.evaluate(() => reads)).toEqual(["p2","first"]);
    await page.screenshot({path:info.outputPath("requests-refreshed-" + theme + ".png"),scale:"css"});
});

test("a denied decision hides requester profiles until a new read authorizes them", async ({page}) => {
    const screen = await openRequests(page);
    await page.evaluate(async path => {
        const setup = await (await import(path)).forYouSetupAPI();
        window.reads = 0;
        window.writes = 0;
        setup.approveRequest = async () => { writes++; throw {status:404}; };
        setup.followRequests = async () => {
            if (++reads === 1) throw {status:404};
            return {requests:[{id:"new",username:"new"}]};
        };
    },modulePath("for-you/profile-gate.js"));
    await screen.locator("[data-requests-approve]").first().click();
    await expect(screen.getByText("Couldn’t load follow requests.")).toBeVisible();
    await expect(screen.locator(".fy-requests-item")).toHaveCount(0);
    await screen.getByRole("button",{name:"Try again"}).click();
    await expect(screen.getByRole("button",{name:"Approve @new"})).toBeVisible();
    await expect(screen.locator(".fy-requests-item")).toHaveCount(1);
    expect(await page.evaluate(() => [reads,writes])).toEqual([2,1]);
});
