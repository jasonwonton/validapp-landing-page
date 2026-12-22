import { test, expect } from "@playwright/test";
for (const on of [true, false]) test(`Chats honors social gates (enabled=${on})`, async ({page}) => {
    await page.setViewportSize({width:320, height:710});
    await page.goto('/app/?demo=1&signin=1&recap=off&social='+Number(on));
    await page.getByRole('button',{name:/^sign in$/i}).first().click();
    await page.getByRole('button',{name:'Chats',exact:true}).click();
    await expect(page.locator('.chat-list-screen')).toBeVisible();
    for (const id of ['plans','hangouts','fy-inbox']) {
        const button = page.locator(`[data-${id}]`).first();
        if (on) await expect(button).toBeVisible();
        else await expect(button).toBeHidden();
    }
    if (on) expect(await page.locator('.chat-social').evaluate(e=>e.scrollWidth<=e.clientWidth)).toBe(true);
});

test("a plan invitation in Chats opens the current plan", async ({page}) => {
    await page.goto('/app/?demo=1&signin=1&recap=off&hangouts=1&plancard=1');
    await page.getByRole('button',{name:/^sign in$/i}).first().click();
    await page.getByRole('button',{name:'Chats',exact:true}).click();
    await page.getByRole("button", { name:/Noah Williams/ }).first().click();
    await page.locator('[data-open-plan="movie"]').click({timeout:3000});
    await expect(page.locator("#plansScreen")).toContainText(/movie/i);
});

test("session expiration removes another account's open Hangout immediately", async ({page}) => {
    await page.goto('/app/?demo=1&signin=1&recap=off&hangouts=1');
    await page.getByRole("button", { name:/^sign in$/i }).first().click();
    await page.getByRole("button", { name:"Chats", exact:true }).click();
    await page.locator("[data-hangouts]").click();
    await expect(page.locator("#plansScreen")).toBeVisible();
    await page.evaluate(()=> window.dispatchEvent(new Event("valid:session-expired")));
    await expect(page.locator("#plansScreen")).toHaveCount(0, { timeout:2000 });
    await expect(page.locator(".chat-social")).toBeHidden();
});
