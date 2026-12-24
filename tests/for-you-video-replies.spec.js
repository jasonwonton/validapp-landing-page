import { expect, test } from "@playwright/test";
import { modulePath } from "./fixtures/app-modules.js";

const sheet = page => page.locator("dialog.fy-comments-sheet[open]");
const strip = page => sheet(page).locator("[data-c-videos]");
const requests = page => page.evaluate(() => window.__validForYouComments.requests().map(r => r.path));
const fail = (page, path, status) => page.evaluate(([name, code]) => window.__validForYouComments.failNext(name, { status: code }), [path, status]);

async function start(page, { mode = "1", enabled = true, count = 3, share = false, scenario = {} } = {}) {
    await page.goto(`/app/?demo=1&signin=1&recap=off&tab=feed&foryou=${mode}&fypost=ingest`);
    await page.evaluate(async ({ demo, enabled }) => {
        const { DemoAPI } = await import(demo);
        const get = DemoAPI.prototype.getConfig;
        DemoAPI.prototype.getConfig = async function (...args) {
            return { ...await get.apply(this, args), enable_web_media_ingest: true, for_you_video_replies_enabled: enabled };
        };
    }, { demo: modulePath("demo-api.js"), enabled });
    await page.getByRole("button", { name: /^sign in$/i }).first().click();
    await expect(page.locator(".fy-page").first()).toBeVisible();
    const id = await page.evaluate(options => {
        const id = window.__validForYou.debug().current;
        window.__validForYouComments.scenario(id, options);
        return id;
    }, { count: 2, canVideoReply: true, videoCount: count, ...scenario });
    await page.locator(`[data-fy-page="${id}"] [data-fy-action=${share ? "share" : "comments"}]`).click();
    return id;
}

for (const colorScheme of ["light", "dark"]) test("video reply strip and comment chip in " + colorScheme, async ({ page }, info) => {
    await page.emulateMedia({ colorScheme });
    await page.setViewportSize({ width: 360, height: 780 });
    await start(page);
    await expect(strip(page)).toContainText("Replies to this video");
    await expect(strip(page).locator("[data-c-watch-video]")).toHaveCount(2);
    await expect(sheet(page).getByRole("button", { name: "Watch latest reply" })).toBeVisible();
    await expect(strip(page).getByRole("button", { name: "Reply with video" })).toBeVisible();
    await expect.poll(() => strip(page).locator("img").evaluateAll(images => images.filter(i => i.naturalWidth).length)).toBe(2);
    await page.screenshot({ path: info.outputPath("video-replies-" + colorScheme + ".png"), scale: "css", animations: "disabled" });
    await fail(page, "video-replies", 503);
    await strip(page).getByRole("button", { name: "More replies" }).click();
    await strip(page).getByRole("button", { name: "Try again" }).click();
    await expect(strip(page).locator("[data-c-watch-video]")).toHaveCount(3);
    await expect(strip(page).getByRole("button", { name: "More replies" })).toHaveCount(0);
});

test("watch latest reply opens the correct video and Back restores the comments", async ({ page }) => {
    await start(page);
    const chip = sheet(page).getByRole("button", { name: "Watch latest reply" });
    const id = await chip.getAttribute("data-c-watch-video");
    await chip.click();
    await expect(page.locator(`.fy-post-route [data-fy-page="${id}"]`)).toBeVisible();
    await page.goBack();
    await expect(chip).toBeVisible();
});

test("a video reply opened over a post on its own stops the video under it, and Back plays it again", async ({ page }) => {
    const id = await start(page);
    await expect(sheet(page)).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(sheet(page)).toHaveCount(0);
    await page.evaluate(id => void window.__validForYou.openPost(id), id);
    const route = page.locator(".fy-post-route:not(.hidden)");
    const playing = () => page.locator("video").evaluateAll(all => all.filter(v => v.isConnected && !v.paused).length);
    await expect(route.locator(`[data-fy-page="${id}"]`)).toBeVisible();
    await expect.poll(playing).toBe(1);
    await route.locator("[data-fy-action=comments]").first().click();
    await sheet(page).getByRole("button", { name: "Watch latest reply" }).click();
    await expect(page.locator(".fy-post-route:not(.hidden)")).toHaveCount(2);
    await page.waitForTimeout(600);
    expect(await playing()).toBeLessThanOrEqual(1);
    await page.goBack();
    await expect(sheet(page)).toBeVisible();
    await expect.poll(playing).toBe(1);
});

test("camera checks the post even when there are no replies and blocks a refused target", async ({ page }) => {
    const id = await start(page, { count: 0 });
    const camera = sheet(page).getByRole("button", { name: "Reply with video" });
    await expect(camera).toBeVisible();
    await expect(strip(page)).toBeHidden();
    await fail(page, "video-reply-target", 403);
    await camera.click();
    await expect(sheet(page)).toContainText("You can't reply to this post with a video.");
    await expect(page.locator("[data-fy-rec-file]")).toHaveCount(0);
    await camera.evaluate(b => { b.click(); b.click(); });
    await expect(page.locator("[data-fy-rec-file]")).toHaveAttribute("accept", "video/*");
    expect((await requests(page)).filter(p => p.endsWith("/posts/" + id + "/video-reply-target"))).toHaveLength(2);
});

test("a comment checks its own target, independent of the post switch", async ({ page }) => {
    await start(page, { enabled: false, count: 1 });
    await expect(strip(page)).toBeHidden();
    await expect(sheet(page).getByRole("button", { name: "Watch reply" })).toBeVisible();
    await sheet(page).getByRole("button", { name: "Reply", exact: true }).first().click();
    await sheet(page).getByRole("button", { name: "Reply with video" }).click();
    await expect(page.locator("[data-fy-rec-file]")).toHaveAttribute("accept", "video/*");
    const paths = await requests(page);
    expect(paths.some(p => p.includes("video-reply-target?comment_id="))).toBe(true);
    expect(paths.some(p => p.includes("video-replies"))).toBe(false);
});

test("watch only has no video replies read or camera", async ({ page }) => {
    await start(page, { mode: "watch" });
    await expect(sheet(page).locator(".fy-c-row").first()).toBeVisible();
    await expect(sheet(page).locator("[data-c-video-reply], [data-c-watch-video]")).toHaveCount(0);
    expect((await requests(page)).some(p => p.includes("video-repl"))).toBe(false);
});

test("share sheet offers a video reply after a fresh permission check", async ({ page }) => {
    await start(page, { share: true });
    await page.getByRole("button", { name: "Reply with video" }).click();
    await expect(page.locator("[data-fy-rec-file]")).toHaveAttribute("accept", "video/*");
    expect((await requests(page)).some(p => p.endsWith("video-reply-target"))).toBe(true);
});

test("switching For You profiles retires the old profile's reply strip", async ({ page }) => {
    await start(page, { mode: "1&fysetup=two" });
    await expect(strip(page)).toBeVisible();
    await page.evaluate(async path => {
        const { forYouSetupAPI, profilesChanged } = await import(path);
        const setup = await forYouSetupAPI();
        profilesChanged({ selection: await setup.select((await setup.profiles())[1].id) });
    }, modulePath("for-you/profile-gate.js"));
    await expect(page.locator("[data-c-watch-video], [data-c-video-reply]")).toHaveCount(0);
});

test("an unavailable reply target leaves no camera on the share sheet", async ({ page }) => {
    await start(page, { share: true, scenario: { canReplyToPost: false } });
    await expect(page.locator(".fy-share-sheet[open]")).toBeVisible();
    await expect.poll(async () => (await requests(page)).some(path => /\/posts\/[^/]+$/.test(path))).toBe(true);
    await expect(page.locator("[data-fy-choice=video_reply]")).toHaveCount(0);
});

test("a reply started from comments posts against the original post only", async ({ page }) => {
    const id = await start(page, { mode: "1&fypost=ingest,nosounds" });
    await strip(page).getByRole("button", { name: "Reply with video" }).click();
    await page.locator("[data-fy-rec-file]").setInputFiles("tests/fixtures/for-you/post/portrait.mp4");
    // A library video opens the clip editor first.
    await expect(page.locator("[data-fy-ed-clip]")).toHaveCount(1, { timeout: 15000 });
    await page.locator("[data-fy-ed-next]").click();
    await expect(page.locator("[data-fy-step] video.fy-step-video")).toBeVisible({ timeout: 15000 });
    await page.locator("[data-fy-step-caption]").click();
    await page.locator("[data-fy-cap-text]").fill("a video reply");
    await page.getByRole("button", { name: "Done", exact: true }).click();
    await page.locator("[data-fy-step-post]").click();
    await expect.poll(() => page.evaluate(async () => (await window.__validForYouPost.demo()).requests.filter(r => r.method === "POST" && r.path.endsWith("/posts")).length), { timeout: 18000 }).toBe(1);
    const body = await page.evaluate(async () => (await window.__validForYouPost.demo()).requests.find(r => r.method === "POST" && r.path.endsWith("/posts")).body);
    expect(body).toMatchObject({ kind: "video", reply_to_post_id: id });
    expect(body.reply_to_comment_id).toBeUndefined();
});

for (const change of ["blocked owner", "wrong post", "expired grant", "session replaced", "profile switch", "profile switch during playback"]) {
    test("reply access · " + change, async ({ page }) => {
        await start(page, { mode: "1&fysetup=two" });
        const chip = sheet(page).getByRole("button", { name: "Watch latest reply" });
        const id = await chip.getAttribute("data-c-watch-video");
        await page.evaluate(async ({ path, id, change }) => {
            const gate = await import(path);
            const { api, blockOwner } = gate.forYouScreens();
            const post = api.post;
            api.post = async (...args) => {
                const answer = await post(...args);
                if (args[0] !== id) return answer;
                if (change !== "profile switch during playback") {
                    await new Promise(resolve => { window.releaseReply = resolve; });
                }
                if (change === "blocked owner") blockOwner(answer.owner.user_id);
                if (change === "wrong post") answer.id = "different";
                if (change === "expired grant") answer.reply_access_expires_at = 1;
                if (change === "session replaced") gate.forYouScreens().getAPI().sessionRevision = 123;
                return answer;
            };
            window.switchActor = async () => {
                const setup = await gate.forYouSetupAPI();
                gate.profilesChanged({ selection: await setup.select((await setup.profiles())[1].id) });
            };
        }, { path: modulePath("for-you/profile-gate.js"), id, change });
        await chip.click();
        const route = page.locator(".fy-post-route");
        if (change === "profile switch during playback") {
            await expect(route.locator("[data-fy-page]")).toBeVisible();
            await page.evaluate(() => window.switchActor());
        } else {
            await page.waitForFunction(() => Boolean(window.releaseReply));
            if (change === "profile switch") await page.evaluate(() => window.switchActor());
            await page.evaluate(() => window.releaseReply());
        }
        await expect(route).toHaveCount(0, { timeout: 2300 });
        if (change === "session replaced") await expect(page.locator("dialog.fy-comments-sheet")).toHaveCount(0);
        else await expect(sheet(page)).toBeVisible();
    });
}
