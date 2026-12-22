import { test, expect } from "@playwright/test";
import { modulePath } from "./fixtures/app-modules.js";
for (const [width,height] of [[360,640],[412,915],[320,568]]) test(`For You touch actions at ${width}`, async ({page}, info) => {
    test.skip(info.project.name !== "android");
    await page.setViewportSize({width,height});
    const errors = [];
    page.on('pageerror', e=>errors.push(e.message));
    await page.goto('/app/?demo=1&signin=1&recap=off&tab=feed&foryou=1&fysetup=private');
    await page.evaluate(async path => {
        const {DemoAPI} = await import(path);
        const get = DemoAPI.prototype.getConfig;
        DemoAPI.prototype.getConfig = async function (...args) {
            return {...await get.apply(this,args), enable_web_for_you:true, for_you_enabled:true, for_you_saves_enabled:true, for_you_reposts_public:true};
        };
    }, modulePath("demo-api.js"));
    await page.getByRole("button",{name:/^sign in$/i}).first().click();
    await expect(page.locator(".fy-page").first()).toBeVisible();
    await page.locator("[data-fy-pager]").evaluate(e=>e.scrollTo({top:e.clientHeight,behavior:"instant"}));
    const debug = () => page.evaluate(()=>window.__validForYou.debug());
    await expect.poll(async()=> (await debug()).current).toEqual((await debug()).posts[1]);
    const {current:id} = await debug();
    const item = page.locator(`[data-fy-page="${id}"]`);
    for(const action of ["repost","like"]) {
        const button=item.locator(`[data-fy-action="${action}"]`);
        await expect(button).toBeVisible();
        await button.tap({timeout:3000});
        await expect(button).toHaveAttribute("aria-pressed","true");
        await button.tap();
        await expect(button).toHaveAttribute("aria-pressed","false");
    }
    const writes = async () => (await debug()).requests.filter(r=>/\/(save|like)(\?|$)/.test(r.path));
    await expect.poll(async () => (await writes()).length).toBe(4);
    const requests = await writes();
    expect(requests.map(r=>r.method)).toEqual(["PUT","DELETE","PUT","DELETE"]);
    expect(requests[0].path).toContain(`/posts/${id}/save?public=true`);
    expect(requests[2].path).toContain("/posting-identities/");
    expect(errors).toEqual([]);
});
