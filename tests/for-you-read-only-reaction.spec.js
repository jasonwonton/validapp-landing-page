import { expect, test } from "@playwright/test";
import { modulePath } from "./fixtures/app-modules.js";

async function open(page, main = false) {
    await page.goto("/app/?demo=1&signin=1&recap=off&tab=feed&foryou=1" + (main ? "&fysetup=mainowner" : ""));
    await page.getByRole("button", { name: /^sign in$/i }).first().click();
    const heart = page.locator(".fy-layer .fy-page").first().locator("[data-fy-action=like]");
    await expect(heart).toBeVisible();
    // Keep the demo feed and drive the actual browser transport for this tap.
    await page.evaluate(async path => {
        const { api } = (await import(path)).forYouScreens();
        const { ValidAPI } = await import("/app/api.js");
        const { createForYouAPI } = await import("/app/for-you/api.js");
        const client = new ValidAPI();
        const transport = createForYouAPI({getAPI: () => client, getUserId: api.userId});
        api.like = transport.like;
        api.unlike = transport.unlike;
    }, modulePath("for-you/profile-gate.js"));
    return heart;
}

const header = "X-Valid-Account-Suspension";
const title = "Your account is read-only";
for (const [theme, main] of [["dark", true], ["light", false]]) {
    test(`read-only heart denial explains the rollback in ${theme} without exposing details`, async ({page}, info) => {
        await page.emulateMedia({colorScheme: theme});
        const calls = [];
        await page.route("**/api/v1/users/**/like?*", route => {
            calls.push([route.request().method(), route.request().url().includes("/posting-identities/")]);
            return calls.length !== 2
                ? route.fulfill({status:403, headers:{[header]:"read_only"}, json:{detail:"private details @hidden"}})
                : route.fulfill({status:204});
        });
        const heart = await open(page, main);
        const count = await heart.textContent();
        await heart.click();
        await expect(page.locator("#toast.visible")).toHaveText(title, {timeout:1600});
        await expect(heart).toHaveAttribute("aria-pressed","false");
        await expect(heart).toHaveText(count);
        await expect(page.getByRole("dialog",{name:"Followers only"})).toHaveCount(0);
        expect(calls).toEqual([["PUT",!main]]);
        await page.screenshot({path: info.outputPath(`read-only-heart-${theme}.png`), scale:"css", animations:"disabled"});
        // The denial belongs to one response. No lock survives reinstatement.
        await heart.click();
        await expect.poll(() => calls.length).toBe(2);
        await expect(heart).toHaveAttribute("aria-pressed","true");
        await heart.click();
        await expect.poll(() => calls).toEqual([["PUT",!main],["PUT",!main],["DELETE",!main]]);
        await expect(heart).toHaveAttribute("aria-pressed","true");
        await expect(page.locator("#toast.visible")).toHaveText(title);
    });
}

test("only the exact read-only 403 header qualifies, never matching text in a body", async ({page}) => {
    const responses = [[403,null],[403,"full"],[403,"read_only_extra"],[400,"read_only"]];
    let calls = 0;
    await page.route("**/api/v1/users/**/like?*", route => {
        const [status, mode] = responses[calls++];
        return route.fulfill({status, headers:mode ? {[header]:mode} : {}, json:{detail:title + " @hidden"}});
    });
    const heart = await open(page);
    for (let i = 0; i < responses.length; i++) {
        await heart.click();
        await expect.poll(() => calls).toBe(i + 1);
        await expect(heart).toHaveAttribute("aria-pressed","false");
        await expect(page.locator("#toast.visible")).toHaveText("Couldn't update your like. Try again.");
    }
});
