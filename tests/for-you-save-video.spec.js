import { expect, test } from "@playwright/test";
import { modulePath } from "./fixtures/app-modules.js";

// Save video on For You's Share sheet (ForYouShareSheet.swift, ForYouVideoDownload.swift).
// The server makes the copy (demo.js ?fysavevideo=…); the browser fetches it and
// hands it to the phone's share sheet, or downloads it.

const ON = { for_you_web_save_video_enabled: true, for_you_save_video_share_enabled: true };

async function openShare(page, { mode = "1", config = ON, share = null, query = "" } = {}) {
    await page.goto(`/app/?demo=1&signin=1&recap=off&tab=feed&foryou=1${mode ? `&fysavevideo=${mode}` : ""}${query}`);
    await page.evaluate(async ({ demoModule, extra, shareMode }) => {
        const { DemoAPI } = await import(demoModule);
        const getConfig = DemoAPI.prototype.getConfig;
        DemoAPI.prototype.getConfig = async function (...args) { return Object.assign(await getConfig.apply(this, args), extra); };
        window.__shared = [];
        window.__shareMode = shareMode;
        navigator.canShare = (data) => Boolean(window.__shareMode && data?.files?.length);
        navigator.share = async (data) => {
            window.__shared.push(data.files.map((file) => ({ name: file.name, type: file.type, size: file.size })));
            if (window.__shareMode === "cancel") throw new DOMException("cancelled", "AbortError");
            if (window.__shareMode === "expired") throw new DOMException("no activation", "NotAllowedError");
        };
    }, { demoModule: modulePath("demo-api.js"), extra: config, shareMode: share });
    const dialog = page.locator("#signInDialog[open]");
    await page.waitForTimeout(300);
    await ((await dialog.count()) ? dialog : page).getByRole("button", { name: /^sign in$/i }).first().click();
    await expect(page.locator(".fy-page").first()).toBeVisible({ timeout: 20_000 });
    const id = (await debug(page)).current;
    await page.locator(`[data-fy-page="${id}"] [data-fy-action=share]`).click();
    await expect(sheet(page).getByRole("heading", { name: "Share" })).toBeVisible();
    return id;
}

const debug = (page) => page.evaluate(() => window.__validForYou.debug());
const sheet = (page) => page.locator("dialog.fy-share-sheet[open]");
const row = (page, name) => sheet(page).getByRole("button", { name, exact: true });
const asks = async (page) => (await debug(page)).requests.filter((item) => item.path.endsWith("/saved-video")).length;

test("Save video hands the badged copy to the phone's share sheet, then says Saved", async ({ page }) => {
    let key = null;
    page.on("request", (request) => { if (/clip\d-720\.mp4/.test(request.url()) && request.headers()["x-valid-media-key"]) key = request.headers()["x-valid-media-key"]; });
    const id = await openShare(page, { share: "ok" });
    await row(page, "Save video").click();
    await expect(row(page, "Downloading…")).toBeDisabled();
    await expect(sheet(page).getByText("Keep this screen open while the video is saved.")).toBeVisible();
    // Leaving through another row would cancel the save; Close stays.
    for (const name of ["Copy link", "Snapchat", "More", "Not interested", "Report"]) await expect(row(page, name)).toBeDisabled();
    await expect(row(page, "Close")).toBeEnabled();
    await expect(row(page, "Saved")).toBeDisabled();
    await expect(sheet(page).getByText("Keep this screen open while the video is saved.")).toBeHidden();
    await expect(row(page, "Report")).toBeEnabled();
    const files = await page.evaluate(() => window.__shared);
    expect(files).toHaveLength(1);
    expect(files[0][0]).toMatchObject({ name: expect.stringMatching(/^valid-.+\.mp4$/), type: "video/mp4" });
    expect(files[0][0].size).toBeGreaterThan(50_000);
    expect(key).toBe("demo");
    const { shares } = await debug(page);
    expect(shares).toHaveLength(1);
    expect(shares[0]).toMatchObject({ post_id: id, destination: "save_video" });
    expect(shares[0].share_token).toBeUndefined();
});

test("without a share sheet the file downloads, and nothing claims it was saved", async ({ page }) => {
    await openShare(page);
    const download = page.waitForEvent("download");
    await row(page, "Save video").click();
    expect((await download).suggestedFilename()).toMatch(/^valid-.+\.mp4$/);
    await expect(sheet(page).getByText("Download started.")).toBeVisible();
    await expect(row(page, "Save video")).toBeEnabled();
    expect((await debug(page)).shares).toHaveLength(0);
});

test("a tap too old for the share sheet keeps the file for a second tap", async ({ page }) => {
    await openShare(page, { share: "expired" });
    let downloads = 0;
    page.on("download", () => { downloads += 1; });
    await row(page, "Save video").click();
    await expect(sheet(page).getByText("Your video is ready")).toBeVisible();
    await expect(row(page, "Save video")).toBeEnabled();
    expect((await debug(page)).shares).toHaveLength(0);
    const before = await asks(page);
    // The second tap opens the sheet while the browser still counts it.
    await page.evaluate(() => {
        window.__shareMode = "ok";
        const share = navigator.share;
        navigator.share = (data) => { window.__sharedInTap = window.event?.type === "click"; return share(data); };
    });
    await row(page, "Save video").click();
    await expect(row(page, "Saved")).toBeVisible();
    await expect(sheet(page).getByText("Your video is ready")).toBeHidden();
    expect(await page.evaluate(() => window.__sharedInTap)).toBe(true);
    expect(await asks(page)).toBe(before);
    expect(downloads).toBe(0);
    expect((await debug(page)).shares.map((share) => share.destination)).toEqual(["save_video"]);
});

test("a waiting file goes when the sheet closes, and a browser that never shares it downloads it", async ({ page }) => {
    const id = await openShare(page, { share: "expired" });
    await row(page, "Save video").click();
    await expect(sheet(page).getByText("Your video is ready")).toBeVisible();
    await row(page, "Close").click();
    await expect(sheet(page)).toHaveCount(0);
    await page.locator(`[data-fy-page="${id}"] [data-fy-action=share]`).click();
    await expect(sheet(page).getByText("Your video is ready")).toBeHidden();
    const before = await asks(page);
    await row(page, "Save video").click();
    await expect(sheet(page).getByText("Your video is ready")).toBeVisible();
    expect(await asks(page)).toBeGreaterThan(before);
    const download = page.waitForEvent("download");
    await row(page, "Save video").click();
    await download;
    await expect(sheet(page).getByText("Download started.")).toBeVisible();
    await expect(row(page, "Save video")).toBeEnabled();
    expect((await debug(page)).shares).toHaveLength(0);
});

test("a closed share sheet is not a save, and the next tap reuses the file", async ({ page }) => {
    await openShare(page, { share: "cancel" });
    await row(page, "Save video").click();
    await expect.poll(() => page.evaluate(() => window.__shared.length)).toBe(1);
    await expect(row(page, "Save video")).toBeEnabled();
    await expect(page.locator(".ui-sheet-alert")).toHaveCount(0);
    expect((await debug(page)).shares).toHaveLength(0);
    const before = await asks(page);
    await page.evaluate(() => { window.__shareMode = "ok"; });
    await row(page, "Save video").click();
    await expect(row(page, "Saved")).toBeVisible();
    expect(await asks(page)).toBe(before);
});

for (const [mode, message] of [
    ["failed", "The video couldn't be downloaded. Please try again."],
    ["gone", "This video is no longer available."],
    ["private", "Only public videos can be downloaded by others."],
]) test(`${mode}: the iPhone's alert, and the row can be tried again`, async ({ page }) => {
    await openShare(page, { mode, share: "ok" });
    await row(page, "Save video").click();
    const alert = page.getByRole("dialog", { name: "Couldn't save video" });
    await expect(alert).toContainText(message);
    await alert.getByRole("button", { name: "OK" }).click();
    await expect(row(page, "Save video")).toBeEnabled();
    expect((await debug(page)).shares).toHaveLength(0);
});

test("closing the sheet stops the save and leaves the feed alone", async ({ page }) => {
    await openShare(page, { mode: "slow", share: "ok" });
    await row(page, "Save video").click();
    await expect.poll(() => asks(page)).toBeGreaterThan(1);
    await row(page, "Close").click();
    await expect(sheet(page)).toHaveCount(0);
    const after = await asks(page);
    await page.waitForTimeout(1500);
    expect(await asks(page)).toBe(after);
    await expect(page.locator(".ui-sheet-alert")).toHaveCount(0);
    expect(await page.evaluate(() => window.__shared.length)).toBe(0);
    expect((await debug(page)).shares).toHaveLength(0);
});

test("Send waits for the save, so sending never cancels it", async ({ page }) => {
    await openShare(page, { share: "ok" });
    await page.evaluate(() => {
        // The share sheet stays up until the test closes it.
        const share = navigator.share;
        navigator.share = async (data) => { await new Promise((resolve) => { window.__finishShare = resolve; }); return share(data); };
    });
    await sheet(page).locator("[data-fy-chat]").first().click();
    const send = sheet(page).locator("[data-fy-send]");
    await expect(send).toBeEnabled();
    await row(page, "Save video").click();
    await expect(send).toBeDisabled();
    await expect(row(page, "Saving…")).toBeVisible();
    await expect(send).toBeDisabled();
    await page.evaluate(() => window.__finishShare());
    await expect(row(page, "Saved")).toBeVisible();
    await send.click();
    await expect(sheet(page)).toHaveCount(0);
    expect((await debug(page)).shares.map((share) => share.destination)).toEqual(["save_video", "in_app_dm"]);
});

test("today's server: no row, no request", async ({ page }) => {
    await openShare(page, { mode: null, config: {} });
    await expect(row(page, "Report")).toBeVisible();
    await expect(sheet(page).locator("[data-fy-save]")).toHaveCount(0);
    expect(await asks(page)).toBe(0);
});

// Needs MP4 playback (the Mac, not the Spark).
for (const mode of ["slow", "failed"]) test(`the video plays on behind a ${mode === "slow" ? "cancelled" : "failed"} save`, async ({ page }) => {
    const id = await openShare(page, { mode, share: "ok" });
    const playing = () => page.evaluate((postId) => {
        const video = document.querySelector(`[data-fy-page="${postId}"] video`);
        return { paused: video.paused, time: video.currentTime };
    }, id);
    const advances = async () => {
        const from = (await playing()).time;
        await expect.poll(async () => { const now = await playing(); return !now.paused && now.time !== from; }).toBe(true);
    };
    await advances();
    await row(page, "Save video").click();
    if (mode === "failed") {
        await page.getByRole("dialog", { name: "Couldn't save video" }).getByRole("button", { name: "OK" }).click();
        await advances();
    }
    await row(page, "Close").click();
    await expect(sheet(page)).toHaveCount(0);
    await advances();
});
