import { expect, test } from "@playwright/test";
import { syntheticCamera } from "./fixtures/synthetic-camera.js";
import { BUNDLED } from "./fixtures/app-modules.js";

// Post to For You in the camera's Send To (CaptureSendSheet.forYouRow): the
// posting helper's row (for-you/post.js mountSendSheetForYou) sits after My
// Story; the one Send posts there too. The camera's caption is not carried to
// For You (CaptureFlowModel.deliver), while chats and the Story keep it.

// A stand-in for the posting helper's row, by its contract.
const FAKE_POST_MODULE = `
export async function mountSendSheetForYou(host, context, { kind }) {
    window.forYouMounts = (window.forYouMounts || 0) + 1;
    let selected = false;
    host.innerHTML = '<button type="button" class="fake-for-you" aria-pressed="false">Post to For You</button>';
    const button = host.querySelector("button");
    button.addEventListener("click", () => { selected = !selected; button.setAttribute("aria-pressed", String(selected)); });
    return {
        selected: () => selected,
        ready: () => window.forYouReady !== false,
        setSelected(value) { selected = Boolean(value); },
        async post(payload) {
            if (window.rejectPost) return false;
            const keys = Object.keys(payload).sort();
            window.forYouPosts = [...(window.forYouPosts || []), { kind: payload.kind, keys, type: payload.blob?.type, size: payload.blob?.size || 0, mountedKind: kind }];
            return true;
        },
        destroy() { window.forYouDestroyed = (window.forYouDestroyed || 0) + 1; host.innerHTML = ""; },
    };
}`;

async function signIn(page, { flags = true } = {}) {
    await page.route("**/app/for-you/post.js", (route) => route.fulfill({ body: FAKE_POST_MODULE, contentType: "text/javascript" }));
    await page.goto("/app/?demo=1&signin=1&stories=1");
    await page.evaluate(async (flags) => {
        const { DemoAPI } = await import("/app/demo-api.js");
        const getConfig = DemoAPI.prototype.getConfig;
        DemoAPI.prototype.getConfig = async function (...args) { return { ...(await getConfig.apply(this, args)), enable_web_for_you: flags, for_you_enabled: flags }; };
        window.sends = { chats: [], stories: [] };
        const wrap = (name, record) => {
            const original = DemoAPI.prototype[name];
            DemoAPI.prototype[name] = async function (...args) { record(...args); return original.apply(this, args); };
        };
        wrap("sendChatMessage", (_user, chatId, payload) => { if (payload.media_asset_id) sends.chats.push({ chatId, overlay: payload.media_text_overlay || null }); });
        wrap("publishStory", (_user, _asset, payload) => sends.stories.push(JSON.stringify(payload)));
    }, flags);
    await page.getByRole("button", { name: /^sign in$/i }).click();
    await expect(page.getByRole("button", { name: "Chats", exact: true })).toBeVisible({ timeout: 20_000 });
}

async function captureWithCaption(page) {
    await page.getByRole("button", { name: "Camera", exact: true }).click();
    const memento = page.getByRole("dialog", { name: "Today's Memento" });
    const camera = page.getByRole("dialog", { name: "Send media" });
    // The tab opens the Memento camera while one is due; its mode bar switches.
    await expect(memento.or(camera)).toBeVisible();
    if (await memento.isVisible()) await memento.getByRole("button", { name: "Camera", exact: true }).click();
    await camera.getByRole("button", { name: "Take photo", exact: true }).click();
    await expect(camera.locator(".chat-media-publish")).toBeEnabled();
    const box = await camera.locator(".review-stage").boundingBox();
    await page.mouse.click(box.x + box.width / 2, box.y + box.height * 0.6);
    const editor = camera.getByRole("textbox", { name: "Caption" });
    await editor.fill("After practice");
    await editor.press("Enter");
    await camera.locator(".chat-media-publish").click();
    return page.getByRole("dialog", { name: "Send to" });
}

test.describe("Post to For You in Send To", () => {
    test.skip(BUNDLED, "The release bundle holds the placeholder module, so the row stays hidden there (tested below).");
    test.beforeEach(async ({ page }) => { await syntheticCamera(page); });

    test("For You alone can send; the caption goes to chats and the Story, not to For You", async ({ page }) => {
        await signIn(page);
        const sheet = await captureWithCaption(page);
        const row = sheet.getByRole("button", { name: "Post to For You" });
        await expect(row).toBeVisible();
        // Right after My Story.
        expect(await sheet.evaluate((node) => node.querySelector(".send-to-story-slot").nextElementSibling.classList.contains("send-to-foryou-slot"))).toBe(true);
        const send = sheet.locator("[data-send-to-confirm]");
        await expect(send).toBeDisabled();
        await row.click();
        await expect(send).toBeEnabled();
        await expect(send).toHaveText(/Post to For You/);
        await sheet.getByRole("button", { name: "My Story", exact: true }).click();
        await expect(send).toHaveText(/^Post/);
        await sheet.getByRole("button", { name: "Mateo Lee", exact: true }).click();
        await expect(send).toHaveText(/Post \+ send to Mateo Lee/);
        await expect(sheet.locator(".send-to-summary")).toHaveText("My Story, For You, Mateo Lee");
        await send.click();
        await expect(sheet).toHaveCount(0);
        await expect.poll(() => page.evaluate(() => window.forYouPosts?.length || 0)).toBe(1);
        const [post] = await page.evaluate(() => window.forYouPosts);
        expect(post).toMatchObject({ kind: "photo", type: "image/jpeg", mountedKind: "photo" });
        expect(post.size).toBeGreaterThan(0);
        expect(post.keys).toEqual(["blob", "kind"]);
        await expect.poll(() => page.evaluate(() => sends.chats.length)).toBe(1);
        // The Story is its own post, and may follow the chat's.
        await expect.poll(() => page.evaluate(() => sends.stories.length)).toBe(1);
        const sent = await page.evaluate(() => window.sends);
        expect(sent.chats[0].overlay).toMatchObject({ text: "After practice" });
        expect(sent.stories.join("")).toContain("After practice");
        await expect.poll(() => page.evaluate(() => window.forYouDestroyed)).toBe(1);
    });

    test("a rejected post keeps the capture for retry and never reports success", async ({ page }) => {
        await signIn(page);
        await page.evaluate(() => { window.rejectPost = true; });
        const sheet = await captureWithCaption(page);
        await sheet.getByRole("button", { name: "Post to For You" }).click();
        await sheet.locator("[data-send-to-confirm]").click();
        const alert = page.getByText("Couldn't post to For You. Try again.");
        await expect(alert).toBeVisible();
        await expect(sheet).toBeVisible();
        await page.keyboard.press("Escape");
        await page.evaluate(() => { window.rejectPost = false; });
        await sheet.locator("[data-send-to-confirm]").click();
        await expect(sheet).toHaveCount(0);
        expect(await page.evaluate(() => window.forYouPosts.length)).toBe(1);
    });

    test("a row that is not ready keeps Send off; Cancel destroys it and posts nothing", async ({ page }) => {
        await signIn(page);
        await page.evaluate(() => { window.forYouReady = false; });
        const sheet = await captureWithCaption(page);
        await sheet.getByRole("button", { name: "Post to For You" }).click();
        await expect(sheet.locator("[data-send-to-confirm]")).toBeDisabled();
        await sheet.getByRole("button", { name: "Cancel" }).click();
        await expect(sheet).toHaveCount(0);
        await expect.poll(() => page.evaluate(() => [window.forYouPosts?.length || 0, window.forYouDestroyed])).toEqual([0, 1]);
    });

    test("a session that ends in place closes the sheet and its row", async ({ page }) => {
        await signIn(page);
        const sheet = await captureWithCaption(page);
        await expect(sheet.getByRole("button", { name: "Post to For You" })).toBeVisible();
        await page.evaluate(() => window.dispatchEvent(new Event("valid:session-expired")));
        await expect(sheet).toHaveCount(0);
        await expect.poll(() => page.evaluate(() => window.forYouDestroyed)).toBe(1);
    });

    test("with For You off the row is never asked for", async ({ page }) => {
        await signIn(page, { flags: false });
        const sheet = await captureWithCaption(page);
        await expect(sheet.getByRole("button", { name: "My Story", exact: true })).toBeVisible();
        await expect(sheet.getByRole("button", { name: "Post to For You" })).toHaveCount(0);
        expect(await page.evaluate(() => window.forYouMounts || 0)).toBe(0);
    });
});

test("with the posting module's real row, Send To shows Post to For You after My Story", async ({ page }) => {
    await syntheticCamera(page);
    await page.goto("/app/?demo=1&signin=1&stories=1");
    await page.evaluate(async () => {
        const { DemoAPI } = await import("/app/demo-api.js");
        const getConfig = DemoAPI.prototype.getConfig;
        DemoAPI.prototype.getConfig = async function (...args) { return { ...(await getConfig.apply(this, args)), enable_web_for_you: true, for_you_enabled: true }; };
    });
    await page.getByRole("button", { name: /^sign in$/i }).click();
    await expect(page.getByRole("button", { name: "Chats", exact: true })).toBeVisible({ timeout: 20_000 });
    const sheet = await captureWithCaption(page);
    await expect(sheet.getByRole("button", { name: "My Story", exact: true })).toBeVisible();
    // for-you/post.js now draws the real row (posting slice 4a) where the placeholder drew none.
    await expect(sheet.locator(".send-to-foryou-slot")).toBeVisible();
    await expect(sheet.getByRole("button", { name: "Post to For You" })).toBeVisible();
});
