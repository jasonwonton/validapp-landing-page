import { expect, test } from "@playwright/test";
import { modulePath } from "./fixtures/app-modules.js";

const results = page => page.locator(".chat-search-results");
const more = (page, category) => results(page).locator(`[data-search-more="${category}"]`);
async function start(page) {
    await page.goto("/app/?demo=1&signin=1&tab=chats&recap=off");
    await page.evaluate(async path => {
        const { DemoAPI } = await import(path);
        window.pages = [];
        const first = { result_type:"message", id:"msg-n1", chat_id:"chat-noah", title:"Noah", snippet:"First result" };
        DemoAPI.prototype.searchChats = async function () {
            window.client = this;
            if (window.waitSearch) await new Promise(resolve => { window.finishSearch = resolve; });
            if (window.failSearch) throw new Error("Offline");
            return {
                chats: { items:[{result_type:"chat",id:"chat-noah",chat_id:"chat-noah",title:"Noah"}], next_cursor:"c1" },
                messages: { items:[first], next_cursor:"m1" },
            };
        };
        DemoAPI.prototype.searchContent = async (id, body) => {
            const type = body.cursor_type;
            pages.push([id,body.q,body.types,type,body.cursor]);
            if (window.waitPage === type) await new Promise(resolve => { window.finishPage = resolve; });
            if (window.failPage) throw new Error("Offline");
            if (type === "chats") return { chats:{items:[{result_type:"chat",id:"chat-weekend",chat_id:"chat-weekend",title:"Older group"}]} };
            return { messages:{items:[first,{...first,id:"msg-n3",snippet:"Older snippet"}],next_cursor:"m1"} };
        };
    },modulePath("demo-api.js"));
    await page.getByRole("button",{name:/^sign in$/i}).first().click();
    await page.locator("[data-focus-chat-search]").click();
    const input = page.locator(".chat-search-form input");
    await input.fill("needle");
    return input;
}

for (const state of ["loaded", "pending", "new session"]) test("search forgets private results at session end while " + state, async ({page}) => {
    const input = await start(page);
    await page.evaluate(state => { window.waitSearch = state !== "loaded"; },state);
    await input.press("Enter");
    if (state === "loaded") await expect(results(page)).toContainText("First result");
    else await page.waitForFunction(() => !!window.finishSearch);
    await page.evaluate(state => {
        if (state === "new session") client.sessionRevision = (client.sessionRevision || 0) + 1;
        else dispatchEvent(new Event("valid:session-expired"));
        window.finishSearch?.();
    },state);
    await expect(input).toHaveValue("",{timeout:1000});
    await expect(results(page)).toBeEmpty();
    await expect(page.locator(".chat-search-form")).toHaveClass(/hidden/);
});

for (const theme of ["light","dark"]) test("chat and message pages are independent and Back restores the search in " + theme, async ({page},info) => {
    await page.setViewportSize(theme === "dark" ? {width:320,height:568} : {width:390,height:844});
    await page.emulateMedia({colorScheme:theme});
    const input = await start(page);
    await input.press("Enter");
    await expect(more(page,"chats")).toBeVisible({timeout:1500});
    await page.screenshot({path:info.outputPath("show-more-"+theme+".png"),scale:"css",animations:"disabled"});
    await page.evaluate(() => { window.waitPage = "chats"; });
    await more(page,"chats").click();
    await expect(more(page,"chats")).toBeDisabled();
    await more(page,"messages").click();
    await expect(results(page)).toContainText("Older snippet");
    await page.evaluate(() => finishPage());
    await expect(results(page)).toContainText("Older group");
    await expect(results(page).locator("[data-search-message]")).toHaveCount(2);
    await expect(results(page).locator("[data-search-more]")).toHaveCount(0);
    await page.screenshot({path:info.outputPath("search-"+theme+".png"),scale:"css",animations:"disabled"});
    await results(page).getByText("Older snippet").click();
    await expect(page.locator('[data-message-id="msg-n3"]')).toHaveClass(/deep-linked/);
    await page.locator("[data-chat-screen=room] [data-chat-list]").first().click({timeout:2000});
    await expect(input).toHaveValue("needle");
    await expect(results(page).getByText("Older snippet")).toBeVisible();
    expect(await page.evaluate(() => pages)).toEqual([
        ["demo-user","needle",["chats"],"chats","c1"],["demo-user","needle",["messages"],"messages","m1"],
    ]);
});

test("an interrupted message page never restores snippets after a sign-out", async ({page}) => {
    const input = await start(page);
    await input.press("Enter");
    await page.evaluate(() => { window.waitPage = "messages"; });
    await more(page,"messages").click();
    await page.waitForFunction(() => !!window.finishPage);
    await page.evaluate(() => {
        dispatchEvent(new Event("valid:session-expired"));
        finishPage();
    });
    await expect(results(page)).toBeEmpty();
    await expect(input).toHaveValue("");
});

test("a failed page keeps results and retries only that category, editing drops late pages", async ({page}) => {
    const input = await start(page);
    await input.press("Enter");
    await page.evaluate(() => { window.failPage = true; });
    const button = more(page,"messages");
    await expect(button).toBeVisible({timeout:1500});
    await button.click();
    await expect(button).toHaveText("Try again");
    await expect(results(page)).toContainText("First result");
    await page.evaluate(() => { window.failPage = false; window.waitPage = "messages"; });
    await button.click();
    await page.waitForFunction(() => !!window.finishPage);
    await input.fill("other");
    await page.evaluate(() => finishPage());
    await expect(results(page)).not.toContainText("Older snippet");
    await expect(results(page).locator("[data-search-all]")).toBeVisible();
    expect(await page.evaluate(() => pages.map(row => row[4]))).toEqual(["m1","m1"]);
});

test("a failed resubmission clears old remote results and can retry without editing", async ({page}) => {
    const input = await start(page);
    await input.press("Enter");
    await expect(results(page)).toContainText("First result");
    await page.evaluate(() => { window.failSearch = true; });
    await input.press("Enter");
    await expect(results(page)).not.toContainText("First result",{timeout:1000});
    await expect(results(page)).not.toContainText("No results found");
    await page.evaluate(() => { window.failSearch = false; });
    await results(page).locator("[data-search-all]").click();
    await expect(results(page)).toContainText("First result");
});
