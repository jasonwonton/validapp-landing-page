import { test, expect } from "@playwright/test";
import { modulePath } from "./fixtures/app-modules.js";

async function openFollowers(page, scenario) {
    await page.goto("/app/?demo=1&signin=1&recap=off&tab=feed&foryou=1&fysetup=private");
    await page.getByRole("button", { name: /^sign in$/i }).first().click();
    await page.locator(".fy-page .fy-avatar-button").first().click();
    await page.evaluate(async ({path,scenario}) => {
        const setup = await (await import(path)).forYouSetupAPI();
        window.reads = [];
        setup.ownFollowPage = async (_,list,{cursor,search,sort}) => {
            reads.push({cursor,list,search,sort});
            if (reads.length === 2) {
                if (scenario === "refresh") await new Promise(resolve => { window.finish = resolve; });
                throw {status:503};
            }
            const id = reads.length === 1 ? "first" : "new";
            return { [list]:[{id,username:id}], next_cursor:scenario === "paging" && !cursor ? "2" : null };
        };
    }, {path:modulePath("for-you/profile-gate.js"),scenario});
    await page.locator(".fy-profile-screen:not(.hidden) [data-fy-follow-list=followers]").click();
    const list = page.locator(".fy-follows-screen:not(.hidden)").last();
    await expect(list.getByText("@first",{exact:true})).toBeVisible();
    return list;
}

test("Try again requests only the failed next follower page", async ({page}) => {
    const list = await openFollowers(page,"paging");
    await list.getByRole("button",{name:"Try again"}).click();
    await expect(list.getByText("@new",{exact:true})).toBeVisible({timeout:1500});
    await expect(list.getByText("@first",{exact:true})).toBeVisible();
    expect(await page.evaluate(() => reads.map(read => read.cursor))).toEqual([null,"2","2"]);
});

for (const theme of ["light","dark"]) test("refresh locks stale rows and retries the first page in " + theme, async ({page},info) => {
    await page.emulateMedia({colorScheme:theme});
    await page.setViewportSize({width:360,height:760});
    const list = await openFollowers(page,"refresh");
    const refresh = list.getByRole("button",{name:"Refresh"});
    await expect(refresh).toBeVisible({timeout:1500});
    await refresh.click();
    await expect(refresh).toBeDisabled();
    await expect(list.locator(".fy-follows-list")).toHaveJSProperty("inert",true);
    await page.evaluate(() => window.finish());
    const retry = list.getByRole("button",{name:"Try again"});
    await expect(retry).toBeVisible();
    await page.screenshot({path:info.outputPath("followers-failed-" + theme + ".png"),scale:"css"});
    await retry.click();
    await expect(list.getByText("@new",{exact:true})).toBeVisible();
    await expect(list.getByText("@first",{exact:true})).toHaveCount(0);
    await expect(list.locator(".fy-follows-list")).toHaveJSProperty("inert",false);
    await page.screenshot({path:info.outputPath("followers-refreshed-" + theme + ".png"),scale:"css"});
    await list.getByRole("tab",{name:"Following"}).click();
    await expect(refresh).toBeEnabled();
    await refresh.click();
    await expect.poll(() => page.evaluate(() => reads.map(r => r.list))).toEqual(["followers","followers","followers","following","following"]);
});

test("an interrupted reload after an approval can retry without a second approval", async ({page}) => {
    const list = await openFollowers(page,"approval");
    await page.evaluate(async path => {
        const setup = await (await import(path)).forYouSetupAPI();
        window.writes = 0;
        setup.approveRequest = async () => { writes++; };
    },modulePath("for-you/profile-gate.js"));
    await list.getByRole("button",{name:/^Follow requests/}).click();
    const requests = page.locator(".fy-requests-screen:not(.hidden)");
    await requests.locator("[data-requests-approve]").first().click();
    await requests.locator("[data-requests=close]").click();
    await list.getByRole("button",{name:"Try again"}).click();
    await expect(list.getByText("@new",{exact:true})).toBeVisible();
    expect(await page.evaluate(() => [writes, reads.map(read => read.cursor)])).toEqual([1,[null,null,null]]);
});

test("an in-flight follower removal disables refresh until its decision is final", async ({page}) => {
    const list = await openFollowers(page,"remove");
    await page.evaluate(async path => {
        const setup = await (await import(path)).forYouSetupAPI();
        setup.removeFollower = () => new Promise(resolve => { window.finish = resolve; });
    },modulePath("for-you/profile-gate.js"));
    await list.locator("[data-follows-more]").click();
    await page.getByRole("button",{name:"Remove follower"}).click();
    await page.getByRole("button",{name:"Remove",exact:true}).click();
    const refresh = list.getByRole("button",{name:"Refresh"});
    await expect(refresh).toBeDisabled();
    await page.evaluate(() => window.finish());
    await expect(refresh).toBeEnabled();
    await expect(list.getByText("@first",{exact:true})).toHaveCount(0);
    expect(await page.evaluate(() => reads.length)).toBe(1);
});
