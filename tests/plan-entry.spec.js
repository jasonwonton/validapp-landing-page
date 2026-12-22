import { test, expect } from "@playwright/test";
import { moduleRoute, modulePath } from "./fixtures/app-modules.js";

const token = "pl.abcdefghijklmnopqrstuv";
const signin = "/app/?demo=1&signin=1&recap=off&social=1";
test("a private invite is scrubbed before sign-in and opens once inside Chats", async ({page}) => {
    await page.goto(signin + "#hangout=" + token);
    await expect(page).not.toHaveURL(/hangout=/, {timeout:2000});
    await page.getByRole("button", {name:/^sign in$/i}).first().click();
    await expect(page.locator("#plansScreen")).toBeVisible();
    expect(await page.evaluate(value => JSON.stringify([localStorage, sessionStorage, history.state, location.href]).includes(value),token)).toBe(false);
    await page.reload();
    await page.getByRole("button", {name:/^sign in$/i}).first().click();
    await expect(page.locator("#bottomNav")).toBeVisible();
    await expect(page.locator("#plansScreen")).toHaveCount(0);
});

test("a malformed link is scrubbed without opening Plans", async ({page}) => {
    await page.goto(signin + "#hangout=" + token + "/extra");
    await expect(page).not.toHaveURL(/hangout=/, {timeout:2000});
    await page.getByRole("button", {name:/^sign in$/i}).first().click();
    await expect(page.locator("#bottomNav")).toBeVisible();
    await expect(page.locator("#plansScreen")).toHaveCount(0);
});

test("a disabled Plans rollout consumes the link without opening a private route", async ({page}) => {
    await page.goto(signin.replace("social=1","social=0") + "#hangout=" + token);
    await expect(page).not.toHaveURL(/hangout=/);
    await page.getByRole("button", {name:/^sign in$/i}).first().click();
    await expect(page.locator("#bottomNav")).toBeVisible();
    await expect(page.locator("#plansScreen")).toHaveCount(0);
    await expect(page.locator('.nav-item[data-panel="chats"]')).not.toHaveAttribute("aria-current", "page");
});

test("a shared hangout in a chat opens in place and Back returns to that room", async ({page}) => {
    await page.goto(signin);
    await page.getByRole("button",{name:/^sign in$/i}).first().click();
    await page.getByRole("button",{name:"Chats",exact:true}).click();
    await page.getByRole("button",{name:/Noah Williams/}).first().click();
    const url = "https://validapp.lol/h/" + token;
    const input = page.locator(".chat-composer textarea");
    await input.fill(url);
    await page.getByRole("button", {name:"Send message",exact:true}).click();
    const link = page.getByRole("link", {name:url,exact:true}).first();
    await link.click({timeout:4000});
    await expect(page.locator("#plansScreen")).toBeVisible();
    expect(page.context().pages()).toHaveLength(1);
    await page.goBack();
    await expect(page.locator("#plansScreen")).toBeHidden();
    await expect(input).toBeVisible();
});

test("an invite arriving in a running PWA opens once without a cold start", async ({page}) => {
    await page.goto(signin);
    await page.getByRole("button",{name:/^sign in$/i}).first().click();
    await expect(page.locator("#bottomNav")).toBeVisible();
    await page.evaluate(value => { location.hash = "hangout=" + value; }, token);
    await expect(page).not.toHaveURL(/hangout=/, {timeout:1800});
    await expect(page.locator("#plansScreen")).toBeVisible();
    await expect(page.locator("#plansScreen [data-plan=accept]")).toBeVisible();
});

test("leaving Chats while an invite loads cannot create a late ask", async ({page}) => {
    let release;
    const blocked = new Promise(resolve => { release = resolve; });
    let seen;
    const started = new Promise(resolve => { seen = resolve; });
    await page.route(moduleRoute("plans/index.js"),async route => {
        seen();
        await blocked;
        await route.continue();
    });
    await page.goto(signin + "#hangout=" + token);
    await page.evaluate(async path => {
        const {DemoAPI} = await import(path);
        const request = DemoAPI.prototype.request;
        window.resolutions = 0;
        DemoAPI.prototype.request = function(path,...args) {
            if (path.endsWith("/plan-links/resolve")) window.resolutions++;
            return request.call(this,path,...args);
        };
    },modulePath("demo-api.js"));
    await page.getByRole("button", {name:/^sign in$/i}).first().click();
    await started;
    await page.getByRole("button", {name:"Feed",exact:true}).click();
    release();
    await page.evaluate(path=>import(path).then(()=>{}),modulePath("plans/index.js"));
    await page.waitForLoadState("networkidle");
    await expect(page.locator("#plansScreen")).toHaveCount(0);
    expect(await page.evaluate(()=>window.resolutions)).toBe(0);
});
