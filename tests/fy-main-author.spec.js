import { expect, test } from "@playwright/test";
import { scrollToFeedPost } from "./fixtures/for-you-pager.js";
import { modulePath } from "./fixtures/app-modules.js";

const postAt = (page, index) => page.locator(".fy-layer [data-fy-pager] [data-fy-page]").nth(index);
const main = page => page.locator("#classmateProfileDialog");
const alt = page => page.locator(".fy-profile-screen:not(.hidden)");
const debug = page => page.evaluate(() => window.__validForYou.debug());

async function open(page, theme = "light", setup = "") {
    await page.setViewportSize({ width: 320, height: 568 });
    await page.emulateMedia({ colorScheme: theme, reducedMotion: "reduce" });
    await page.goto("/app/?demo=1&signin=1&recap=off&tab=feed&foryou=1" + setup);
    await page.getByRole("button", { name: /^sign in$/i }).first().click();
    await expect(postAt(page, 4)).toBeAttached();
}

async function reachMain(page) {
    await scrollToFeedPost(page, 4);
    await expect(postAt(page, 4).locator(".fy-owner")).toHaveText("@jordan");
    await expect.poll(async () => (await debug(page)).current).toBe((await debug(page)).posts[4]);
}

for (const theme of ["light", "dark"]) test("main author opens above the " + (theme === "light" ? "feed" : "linked video"), async ({ page }, info) => {
    await open(page, theme);
    await reachMain(page);
    const linked = theme === "dark";
    if (linked) await page.evaluate(() => void window.__validForYou.openPost(window.__validForYou.debug().posts[4]));
    const post = linked ? page.locator(".fy-post-route:not(.hidden)") : postAt(page, 4);
    const video = post.locator("video");
    await expect.poll(() => video.evaluate(el => !el.paused && el.readyState >= 2)).toBe(true);
    const trigger = post.locator(linked ? ".fy-avatar-button" : ".fy-owner");
    if (linked) await trigger.click();
    else {
        await trigger.focus();
        await page.keyboard.press("Enter");
    }
    await expect(main(page)).toBeVisible({ timeout: 1400 });
    await expect(page.locator("#classmateProfileStatus")).toHaveText("");
    await expect(main(page)).toContainText("Jordan");
    await expect(main(page).locator(".friends-spinner")).toHaveCount(0);
    await expect(alt(page)).toHaveCount(0);
    await expect(video).toHaveJSProperty("paused", true);
    expect(await main(page).evaluate(el => el.contains(document.elementFromPoint(innerWidth / 2, innerHeight / 2)))).toBe(true);
    await page.screenshot({ path: info.outputPath("fy-main-author-" + theme + ".png"), animations: "disabled", scale: "css" });
    await page.goBack();
    await expect(main(page)).toBeHidden();
    await expect(trigger).toBeFocused();
    await expect(video).toHaveJSProperty("paused", false);
    if (linked) await expect(postAt(page, 4).locator("video")).toHaveJSProperty("paused", true);
    else {
        await page.evaluate(() => window.__validForYou.flush());
        const { posts, sent } = await debug(page);
        expect(sent.filter(event => event.type === "profile_open" && event.post_id === posts[4])).toHaveLength(1);
    }
});

test("main owner never opens self or an untyped identity, and alt still opens only the alt profile", async ({ page }) => {
    await open(page, "light", "&fysetup=mainowner");
    const mine = postAt(page, 0);
    await expect(mine.locator(".fy-owner")).toBeVisible();
    await expect(mine.locator("button[data-fy-action=profile]")).toHaveCount(0, { timeout: 900 });
    const invalid = await page.evaluate(async path => {
        const { postPageMarkup } = await import(path);
        return [undefined, "other"].map(identity_kind => postPageMarkup({ id: "p", owner: { user_id: "demo", identity_kind, username: "handle" } }));
    }, modulePath("for-you/view.js"));
    for (const html of invalid) expect(html).not.toContain('data-fy-action="profile"');
    await scrollToFeedPost(page, 1);
    await postAt(page, 1).locator(".fy-avatar-button").click();
    await expect(alt(page)).toBeVisible();
    await expect(main(page)).toBeHidden();
});

test("a stale main profile trigger disappears on block, and Back respects a manual pause", async ({ page }) => {
    await open(page);
    await reachMain(page);
    const post = postAt(page, 4), video = post.locator("video");
    await expect(video).toHaveJSProperty("paused", false);
    await video.evaluate(el => el.pause());
    await post.locator(".fy-avatar-button").click();
    await expect(main(page)).toBeVisible({ timeout: 1400 });
    await page.goBack();
    await expect(post.locator(".fy-avatar-button")).toBeFocused();
    await expect(video).toHaveJSProperty("paused", true);
    const handle = await post.locator(".fy-owner").elementHandle();
    await page.evaluate(() => dispatchEvent(new CustomEvent("valid:block-change", {
        detail: { personId: window.__validForYou.debug().owners[4], viewerId: "demo-user", blocked: true },
    })));
    await expect.poll(() => handle.evaluate(el => el.isConnected)).toBe(false);
    await handle.evaluate(el => el.click());
    await expect(main(page)).toBeHidden();
});

test("repeated taps cannot stack the main profile, and sign-out clears the player", async ({ page }) => {
    await open(page);
    await reachMain(page);
    await postAt(page, 4).locator(".fy-owner").evaluate(button => { button.click(); button.click(); });
    await expect(main(page)).toBeVisible();
    await page.evaluate(() => window.__validForYou.flush());
    const { posts, sent } = await debug(page);
    expect(sent.filter(event => event.type === "profile_open" && event.post_id === posts[4])).toHaveLength(1);
    await page.evaluate(() => window.dispatchEvent(new Event("valid:session-expired")));
    await expect(main(page)).toBeHidden();
    await expect(page.locator(".fy-layer video")).toHaveCount(0);
});
