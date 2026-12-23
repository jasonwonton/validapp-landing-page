import { test, expect } from "@playwright/test";
import { START, openPlans } from "./fixtures/plans.js";
import { modulePath } from "./fixtures/app-modules.js";

// Plans, from Chats: the iPhone's trailing swipe on a row of "Your plans".
async function open(page) {
    await page.goto("/app/?demo=1&signin=1&recap=off&social=1");
    await page.evaluate(async path => {
        const {DemoAPI} = await import(path);
        const request = DemoAPI.prototype.request;
        window.ended = [];
        DemoAPI.prototype.request = async function (route,options = {}) {
            if (/\/plans\/[^/]+\/(cancel|leave)$/.test(route)) {
                window.ended.push(route.split("/").slice(-2).join("/"));
                if (window.failEnd) throw Object.assign(new TypeError("Failed to fetch"));
            }
            return request.call(this,route,options);
        };
    },modulePath("demo-api.js"));
    await page.getByRole("button",{name:/^sign in$/i}).first().click();
    await page.getByRole("button",{name:"Chats",exact:true}).click();
    await expect(page.locator(START)).toBeVisible();
    return openPlans(page);
}
async function swipe(page,row) {
    const box = await row.boundingBox();
    const client = await page.context().newCDPSession(page);
    const y = box.y+box.height/2, start = box.x+box.width*.7;
    const touch = (type,x) => client.send("Input.dispatchTouchEvent",{type,touchPoints:type === "touchEnd" ? [] : [{x,y}]});
    await touch("touchStart",start);
    for (let moved = 10; moved <= 130; moved += 10) await touch("touchMove",start-moved);
    await touch("touchEnd");
}

for (const theme of ["light","dark"]) test("swiping your own plan offers Cancel and asks first, "+theme, async ({page})=>{
    await page.setViewportSize({width:412,height:915});
    await page.emulateMedia({colorScheme:theme});
    const screen = await open(page);
    const row = screen.locator(".pl-swipe",{has:page.locator('[data-id="movie"]')});
    const cancel = row.getByRole("button",{name:"Cancel",exact:true});
    await expect(cancel).not.toBeInViewport();
    // An invitation still waiting for an answer has no swipe action.
    await expect(screen.locator('.pl-swipe [data-id="invite"]')).toHaveCount(0);
    await swipe(page,row);
    await expect(cancel).toBeInViewport({ratio:.99});
    await page.screenshot({path:`artifacts/leftovers/1-plan-swipe-cancel-${theme}.png`});
    // A tap on the open row closes it and goes nowhere.
    await row.locator(".pl-row").click({position:{x:200,y:30}});
    await expect(cancel).not.toBeInViewport();
    await expect(screen).toBeVisible();

    await swipe(page,row);
    await cancel.click();
    const sheet = page.locator(".ui-sheet");
    await expect(sheet).toContainText("Cancel this plan?");
    await expect(sheet).toContainText("Everyone in the chat sees it was cancelled. The chat stays.");
    await sheet.getByRole("button",{name:"Keep it"}).click();
    expect(await page.evaluate(()=>window.ended)).toEqual([]);
    await cancel.click();
    await page.locator(".ui-sheet-confirm").click();
    await expect(row).toHaveCount(0);
    expect(await page.evaluate(()=>window.ended)).toEqual(["movie/cancel"]);
});

test("a failed Can't make it keeps the row and says so, then goes through", async ({page})=>{
    await page.setViewportSize({width:320,height:640});
    const screen = await open(page);
    const row = screen.locator(".pl-swipe",{has:page.locator('[data-id="school"]')});
    const leave = row.getByRole("button",{name:"Can't make it",exact:true});
    await page.evaluate(()=>{ window.failEnd = true; });
    // A keyboard reaches the action without a swipe.
    await row.locator(".pl-row").focus();
    await page.keyboard.press("Tab");
    await expect(leave).toBeFocused();
    await expect(leave).toBeInViewport({ratio:.99});
    await page.keyboard.press("Enter");
    await expect(page.locator(".ui-sheet")).toContainText("You stay in the chat.");
    await page.locator(".ui-sheet-confirm").click();
    await expect(screen.getByRole("status")).toBeVisible();
    await expect(row).toBeVisible();
    await page.evaluate(()=>{ window.failEnd = false; });
    await leave.click();
    await page.locator(".ui-sheet-confirm").click();
    await expect(row).toHaveCount(0);
    await expect(screen.locator('[data-id="movie"]').first()).toBeVisible();
});
