import { expect, test } from "@playwright/test";
import { modulePath } from "./fixtures/app-modules.js";
import { openPlans } from "./fixtures/plans.js";
import { card, ids, school } from "./fixtures/school-feed.js";

// A Hangout's Story card (app/plans/story.js): under your own pic in the album
// (HangoutAlbumShareBar) and on top of the School Hangout's share sheet
// (HangoutStoryShareSection). Only ever from your own photo. Each app opens the
// phone's share sheet with the card, or downloads it where there is none.

const APPS = ["Snapchat", "Instagram", "TikTok", "Messages"];
const CARD = { name: "hangout.jpg", type: "image/jpeg", width: 1080, height: 1920 };

const stubShareSheet = (page) => page.addInitScript(() => {
    window.shared = [];
    navigator.canShare = (data) => Boolean(data?.files?.length);
    navigator.share = async (data) => {
        const { name, type } = data.files[0], { width, height } = await createImageBitmap(data.files[0]);
        window.shared.push({ text: data.text ?? null, name, type, width, height });
        if (window.closeSheet) throw new DOMException("Closed", "AbortError");
    };
});
const noShareSheet = (page) => page.addInitScript(() => {
    navigator.canShare = undefined;
    navigator.share = undefined;
});
const shared = (page) => page.evaluate(() => window.shared);

async function album(page, { query = "", mine = {} } = {}) {
    await page.goto(`/app/?demo=1&signin=1&recap=off&social=1${query}`);
    await page.evaluate(async ([path, mine]) => {
        const { DemoAPI } = await import(path);
        const request = DemoAPI.prototype.request;
        DemoAPI.prototype.request = async function (url, options) {
            const answer = await request.call(this, url, options);
            if (url.endsWith("/plans") && answer.plans) return { plans: answer.plans.map(({ chat_id, ...plan }) => plan) };
            if (url.endsWith("/plans/movie/hangout")) Object.assign(answer.pics[0], mine);
            return answer;
        };
    }, [modulePath("demo-api.js"), mine]);
    await page.getByRole("button", { name: /^sign in$/i }).first().click();
    await page.getByRole("button", { name: "Chats", exact: true }).click();
    const screen = await openPlans(page);
    await screen.locator("[data-plan=plan][data-id=movie]").click();
    await screen.locator("[data-plan=hangout]").first().click();
    await screen.locator("[data-plan=photo][data-id='1']").click();
    await expect(screen.locator("[data-album-item]")).toBeVisible();
    return screen;
}
const bar = (screen) => screen.locator(".pl-story");
const tile = (screen, key) => screen.locator(`[data-story=${key}]`);

test("your own pic goes to the apps as its Story card, and Save downloads the same card", async ({ page }) => {
    await stubShareSheet(page);
    const screen = await album(page);
    await expect(bar(screen).getByRole("button")).toHaveText([...APPS, "Save"]);
    await expect(tile(screen, "instagram")).toHaveAccessibleName("Share to Instagram Stories");
    await expect(tile(screen, "snapchat")).toHaveAccessibleName("Share, Snapchat");

    await tile(screen, "messages").click();
    await expect.poll(() => shared(page)).toEqual([{ ...CARD, text: "my pic from our hangout on Valid 📸" }]);
    await tile(screen, "instagram").click();
    await expect.poll(async () => (await shared(page))[1]).toEqual({ ...CARD, text: null });

    const download = page.waitForEvent("download");
    await tile(screen, "save").click();
    expect((await download).suggestedFilename()).toBe("hangout.jpg");
    await expect(tile(screen, "save")).toHaveText("Saved");
    await expect(tile(screen, "save")).toHaveAttribute("aria-disabled", "true");
    expect(await shared(page)).toHaveLength(2);
});

test("somebody else's pic offers nothing, and yours offers it again on the way back", async ({ page }) => {
    await stubShareSheet(page);
    const screen = await album(page);
    await tile(screen, "save").click();
    await expect(tile(screen, "save")).toHaveText("Saved");
    await screen.locator("[data-plan=next]").focus();
    await page.keyboard.press("Enter");
    await expect(screen.locator("[data-album-item] img")).toHaveAttribute("alt", "Noah");
    await expect(bar(screen)).toHaveCount(0);
    await page.keyboard.press("ArrowLeft");
    await expect(bar(screen).getByRole("button")).toHaveText([...APPS, "Save"]);
});

for (const [name, options] of [
    ["a pic marked yours that somebody else took", { mine: { user_id: "classmate-2" } }],
    ["your own video", { mine: { kind: "video", video_url: "/assets/app/none.mp4" } }],
    ["the server's switch off", { query: "&mementoshare=off" }],
]) test(`no Story card for ${name}`, async ({ page }) => {
    const screen = await album(page, options);
    await expect(screen.locator(".pl-position")).toContainText("1 / 2");
    await expect(bar(screen)).toHaveCount(0);
});

test("with no share sheet an app's button downloads the card; a pic that can't load says so", async ({ page }) => {
    await noShareSheet(page);
    let screen = await album(page);
    const download = page.waitForEvent("download");
    await tile(screen, "snapchat").click();
    expect((await download).suggestedFilename()).toBe("hangout.jpg");
    await expect(tile(screen, "save")).toHaveText("Saved");

    await page.route("**/assets/app/rocket.webp*", (route) => route.request().resourceType() === "fetch" ? route.abort() : route.continue());
    screen = await album(page);
    await tile(screen, "tiktok").click();
    await expect(bar(screen).getByRole("alert")).toHaveText("Couldn’t share this pic. Try again.");
    await tile(screen, "save").click();
    await expect(bar(screen).getByRole("alert")).toHaveText("Couldn’t save this pic. Try again.");
    await page.unroute("**/assets/app/rocket.webp*");
    await tile(screen, "save").click();
    await expect(tile(screen, "save")).toHaveText("Saved");
    await expect(bar(screen).getByRole("alert")).toHaveCount(0);
});

for (const theme of ["light", "dark"]) test(`the pic and its bar fit one phone screen in ${theme}`, async ({ page }, info) => {
    await page.setViewportSize({ width: 393, height: 852 });
    await page.emulateMedia({ colorScheme: theme });
    const screen = await album(page);
    await expect(tile(screen, "save")).toBeInViewport({ ratio: 1 });
    expect(await screen.evaluate((el) => el.scrollWidth <= el.clientWidth && el.scrollHeight <= el.clientHeight)).toBe(true);
    await page.screenshot({ path: info.outputPath(`hangout-pic-${theme}.png`), scale: "css" });
});

// ---- the School Hangout's share sheet ---------------------------------------

const photo = (n) => `/tests/fixtures/for-you/photo${n}.jpg`;
const item = (id, n, mine, more = {}) => ({ item_id: `item-${id}`, user_id: mine ? "demo-user" : "5f5aa68a-945c-4877-8dbe-4611973d9806",
    first_name: mine ? "Jules" : "Maya", mine, kind: "photo", image_url: photo(n), ...more });

async function schoolSheet(page, items) {
    await school(page, { hangout: { items } });
    const album = card(page, ids.album);
    await album.getByRole("button", { name: "More" }).click();
    await album.getByRole("button", { name: "Share", exact: true }).click();
    const sheet = page.locator("dialog.fy-share-sheet[open]");
    await expect(sheet).toBeVisible();
    return sheet;
}
const reports = (page) => page.evaluate(() => window.__validForYou.debug().shares);

for (const theme of ["light", "dark"]) test(`your pic's Story card is on top of the School Hangout's share sheet in ${theme}`, async ({ page }, info) => {
    await page.setViewportSize({ width: 393, height: 852 });
    await page.emulateMedia({ colorScheme: theme });
    await stubShareSheet(page);
    const sheet = await schoolSheet(page, [item("a", 2, false), item("b", 3, true)]);
    const story = sheet.locator("[data-fy-story]");
    await expect(story.getByRole("heading", { name: "Share your hangout photo" })).toBeVisible();
    const preview = story.getByRole("img", { name: "Story card preview" });
    await expect.poll(async () => { const box = await preview.boundingBox(); return box && [Math.round(box.width), Math.round(box.height)]; }).toEqual([191, 340]);
    expect(await sheet.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
    for (const name of [...APPS, "More"]) await expect(story.getByRole("button", { name })).toBeInViewport({ ratio: 1 });
    await expect(story.getByRole("button")).toHaveText([...APPS, "More"]);
    // The apps share the card, so only the link is left below.
    await expect(sheet.locator("[data-fy-app]")).toHaveCount(5);
    await expect(sheet.locator("[data-fy-post-actions] button")).toHaveText(["Copy link", "Report"]);
    await page.screenshot({ path: info.outputPath(`school-story-${theme}.png`), scale: "css" });

    await story.getByRole("button", { name: "Messages" }).click();
    await expect.poll(() => shared(page)).toHaveLength(1);
    const [message] = await shared(page);
    expect(message).toMatchObject(CARD);
    const token = message.text.match(new RegExp(`^my pic from our hangout on Valid 📸 https://validapp\\.lol/\\S*\\?s=([\\w-]{12})$`))?.[1];
    expect(token).toBeTruthy();
    await expect.poll(() => reports(page)).toHaveLength(1);
    expect((await reports(page))[0]).toMatchObject({ destination: "messages", share_token: token, post_id: ids.album });

    // An app takes the picture alone, and a closed sheet is no share.
    await page.evaluate(() => { window.closeSheet = true; });
    await story.getByRole("button", { name: "TikTok" }).click();
    await expect.poll(async () => (await shared(page))[1]).toEqual({ ...CARD, text: null });
    expect(await reports(page)).toHaveLength(1);
});

test("a School Hangout with only other people's pics keeps the link's share sheet", async ({ page }) => {
    await stubShareSheet(page);
    const sheet = await schoolSheet(page, [item("a", 2, false), item("b", 3, false, { mine: true }), item("c", 3, true, { kind: "video" })]);
    await expect(sheet.locator("[data-fy-story]")).toHaveCount(0);
    await expect(sheet.locator("[data-fy-apps] button")).toHaveText(["Copy link", ...APPS, "More"]);
});

test("with no share sheet the School Hangout's card downloads, and nothing counts as shared", async ({ page }) => {
    await noShareSheet(page);
    const sheet = await schoolSheet(page, [item("b", 3, true)]);
    const download = page.waitForEvent("download");
    await sheet.getByRole("button", { name: "Snapchat" }).click();
    expect((await download).suggestedFilename()).toBe("hangout.jpg");
    await expect(sheet.getByText("Download started.")).toBeVisible();
    expect(await reports(page)).toEqual([]);
});
