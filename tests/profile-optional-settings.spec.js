import { test, expect } from "@playwright/test";
import { modulePath } from "./fixtures/app-modules.js";

for (const redesigned of [false, true]) for (const theme of ["light", "dark"]) {
    test("no empty For You card with " + (redesigned ? "separate" : "inline") + " settings in " + theme, async ({page},info) => {
        await page.setViewportSize({width:320,height:650});
        await page.emulateMedia({colorScheme:theme});
        await page.goto("/app/?demo=1&signin=1&recap=off&tab=profile");
        await page.evaluate(async ({path,redesigned}) => {
            const {DemoAPI} = await import(path);
            const load = DemoAPI.prototype.getConfig;
            DemoAPI.prototype.getConfig = async function (...args) {
                return {...await load.apply(this,args), enable_web_for_you:false, profile_redesign_enabled:redesigned};
            };
        }, {path:modulePath("demo-api.js"),redesigned});
        await page.getByRole("button",{name:/^sign in$/i}).first().click();
        if (redesigned) await page.locator("[data-profile-settings]").click();
        await expect(page.locator("#privacySettings")).toBeVisible();
        await page.locator("#privacySettings").evaluate(el => el.scrollIntoView({block:"center"}));
        await page.screenshot({path:info.outputPath("settings-"+(redesigned?"sheet":"inline")+"-"+theme+".png"),scale:"css",animations:"disabled"});
        await expect(page.locator("#forYouSettings")).toBeHidden({timeout:1000});
        await expect(page.locator("#privacyButton")).toBeVisible();
    });
}
