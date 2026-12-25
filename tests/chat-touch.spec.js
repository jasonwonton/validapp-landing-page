import { test, expect } from "@playwright/test";
import { modulePath } from "./fixtures/app-modules.js";

const row = (page, id) => page.locator('[data-message-id="' + id + '"]');
const bubble = (page, id) => row(page, id).locator(".chat-bubble");
const draft = page => page.locator(".chat-reply-draft");
const tap = (node, options) => test.info().project.use.hasTouch ? node.tap(options) : node.click(options);

async function open(page, kind = "") {
    await page.goto("/app/?demo=1&signin=1&tab=chats&chat=chat-noah");
    await page.evaluate(async ([path, kind]) => {
        const { DemoAPI } = await import(path);
        const proto = DemoAPI.prototype;
        const read = proto.getChatMessages;
        window.saves = [];
        const write = proto.saveChatMessage;
        proto.saveChatMessage = function (...args) { window.saves.push(args.slice(1)); return write.apply(this, args); };
        proto.getChatMessages = async function (...args) {
            const page = await read.apply(this, args);
            const msg = page.items.find(item => item.id === "msg-n3");
            if (kind === "link" && msg) msg.body = "See https://validapp.lol/quiz/";
            if (kind === "sticker" && msg) Object.assign(msg, { kind, body: null, sticker_image_url: location.origin + "/tests/fixtures/for-you/photo2.jpg" });
            return page;
        };
    }, [modulePath("demo-api.js"), kind]);
    await page.getByRole("button", { name: /^sign in$/i }).click();
    await expect(bubble(page, "msg-n4")).toBeVisible();
    await page.evaluate(async path => { await import(path); }, modulePath("chat/room-tools.js"));
    // A finished build has its own copy of that file, so give the app's a moment to arrive too.
    await page.waitForTimeout(250);
}

async function drag(target, dx, dy = 1, x = 110, end = "pointerup") {
    const send = (type, clientX, clientY) => target.dispatchEvent(type, {
        pointerType: "touch", isPrimary: true, button: 0, pointerId: 88, clientX, clientY,
    });
    await send("pointerdown", x, 200);
    await send("pointermove", x + dx, 200 + dy);
    await send(end, x + dx, 200 + dy);
}

for (const theme of ["light", "dark"]) test("swiping a sent message replies in place in " + theme, async ({ page }, info) => {
    await page.emulateMedia({ colorScheme: theme });
    await page.setViewportSize({ width: 320, height: 690 });
    await open(page);
    await drag(bubble(page, "msg-n3"), 58);
    await expect(draft(page)).toBeVisible({ timeout: 1800 });
    await expect(draft(page)).toContainText("Replying to yourself");
    await expect(draft(page)).toContainText("That was hilarious");
    await expect(page.locator(".chat-composer textarea")).toBeFocused();
    await page.screenshot({ path: info.outputPath("chat-reply-" + theme + ".png"), scale: "css", animations: "disabled" });
    await draft(page).getByRole("button", { name: "Cancel reply" }).click();
    await drag(bubble(page, "msg-n1"), 74);
    await expect(draft(page)).toContainText("Replying to Noah");
    await expect(draft(page)).toContainText("presentation");
    await page.locator(".chat-composer textarea").fill("I did!");
    await page.getByRole("button", { name: "Send message", exact: true }).click();
    await expect(page.locator(".chat-message.mine").filter({ hasText: "I did!" }).locator('[data-scroll-message="msg-n1"]')).toBeVisible();
});

test("Chromium touch capture commits one swipe without opening the photo", async ({ page, browserName }) => {
    test.skip(browserName !== "chromium", "Chromium touch input");
    await open(page);
    const session = await page.context().newCDPSession(page);
    try {
        const box = await bubble(page, "msg-n4").locator("[data-open-view-once]").boundingBox();
        for (const x of [34, 49, 64, 79, 94, 109]) {
            await session.send("Input.dispatchTouchEvent", {
                type: x === 34 ? "touchStart" : "touchMove",
                touchPoints: [{ x: box.x + x, y: box.y + box.height / 2 }],
            });
        }
        await session.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
        await expect(draft(page)).toContainText("Replying to Noah", { timeout: 2000 });
        await expect(draft(page)).toContainText("Photo");
        await expect(page.locator("[data-chat-media-viewer]")).toBeHidden();
        expect(await page.evaluate(() => window.saves)).toEqual([]);
    } finally { await session.detach(); }
});

test("Back edge, short drag, vertical scroll and cancellation do not reply or save", async ({ page }) => {
    await open(page);
    const text = bubble(page, "msg-n3");
    await drag(text, 85, 0, 18);
    await drag(text, 57);
    await drag(text, 60, 53);
    await drag(text, 92, 1, 112, "pointercancel");
    await expect(draft(page)).toBeHidden();
    expect(await page.evaluate(() => window.saves)).toEqual([]);
    const media = bubble(page, "msg-n4").locator("[data-open-view-once]");
    await drag(media, 65);
    await media.dispatchEvent("click");
    await expect(draft(page)).toContainText("Photo", { timeout: 1800 });
    await expect(page.locator("[data-chat-media-viewer]")).toBeHidden();
});

test("single tap saves and unsaves, a double tap only hearts", async ({ page }) => {
    await open(page);
    const text = bubble(page, "msg-n3").locator("p").first();
    await tap(text);
    await expect(row(page, "msg-n3").locator(".chat-saved-label")).toBeVisible({ timeout: 2000 });
    await tap(text);
    await expect(row(page, "msg-n3").locator(".chat-saved-label")).toHaveCount(0);
    await tap(text);
    await tap(text);
    await expect(row(page, "msg-n3").locator(".has-own-reaction")).toBeVisible();
    await page.waitForTimeout(420);
    expect(await page.evaluate(() => window.saves)).toEqual([["chat-noah", "msg-n3", true], ["chat-noah", "msg-n3", false]]);
});

test("a finger on the message menu's hidden button taps or holds the message; other ways in still open the menu", async ({ page }) => {
    test.skip(!test.info().project.use.hasTouch, "Needs a finger");
    await open(page);
    const menu = row(page, "msg-n3").locator("[data-message-menu]"), actions = row(page, "msg-n3").locator(".chat-message-actions");
    await menu.tap();
    await expect(row(page, "msg-n3").locator(".chat-saved-label")).toBeVisible({ timeout: 2000 });
    await expect(actions).not.toHaveAttribute("open");
    await menu.dispatchEvent("pointerdown", { pointerType: "touch", isPrimary: true, button: 0, pointerId: 88 });
    await expect(actions).toHaveAttribute("open");
    await menu.dispatchEvent("pointerup", { pointerType: "touch", isPrimary: true, button: 0, pointerId: 88 });
    await page.keyboard.press("Escape");
    await expect(actions).not.toHaveAttribute("open");
    // A screen reader's press is a click with no pointer behind it.
    await menu.evaluate(button => button.click());
    await expect(actions).toHaveAttribute("open");
});

test("a tap next to a link or leaving before the tap resolves never saves", async ({ page }) => {
    await open(page, "link");
    const linked = bubble(page, "msg-n3");
    await expect(linked.locator("a").first()).toHaveCount(1);
    await tap(linked.locator("p").first(), { position: { x: 2, y: 6 } });
    await page.waitForTimeout(420);
    await tap(bubble(page, "msg-n1").locator("p").first());
    await page.getByRole("button", { name: "Back to chats", exact: true }).click();
    await page.waitForTimeout(420);
    expect(await page.evaluate(() => window.saves)).toEqual([]);
});

test("only a deliberate hold beside a row toggles save", async ({ page }) => {
    await open(page);
    const text = bubble(page, "msg-n3");
    const box = await text.boundingBox();
    const x = box.x - 30, y = box.y + box.height / 2;
    await page.mouse.move(x, y);
    await page.mouse.down();
    await expect(row(page, "msg-n3")).toHaveClass(/is-save-hold/);
    expect(await page.evaluate(() => window.saves)).toEqual([]);
    await page.mouse.up();
    await expect(text.locator(".chat-saved-label")).toBeVisible();
    const updated = await text.boundingBox();
    await page.mouse.move(updated.x - 30, updated.y + updated.height / 2);
    await page.mouse.down();
    await expect(row(page, "msg-n3")).toHaveClass(/is-save-hold/);
    await expect(row(page, "msg-n3")).not.toHaveClass(/is-save-hold/);
    await page.mouse.up();
    expect(await page.evaluate(() => window.saves)).toHaveLength(1);
});

test("sticker taps toggle save without opening the media viewer", async ({ page }) => {
    await open(page, "sticker");
    const sticker = bubble(page, "msg-n3").locator(".chat-message-media.sticker");
    await tap(sticker, { timeout: 2500 });
    await expect(bubble(page, "msg-n3").locator(".chat-saved-label")).toBeVisible();
    await expect(page.locator("[data-chat-media-viewer]")).toBeHidden();
});

test("three rapid taps only heart the message", async ({ page }) => {
    await open(page);
    const text = bubble(page, "msg-n3").locator("p").first();
    for (let i = 0; i < 3; i++) await tap(text);
    await page.waitForTimeout(410);
    expect(await page.evaluate(() => window.saves)).toEqual([]);
    await expect(row(page, "msg-n3").locator(".has-own-reaction")).toBeVisible();
});

for (const change of ["keyboard", "composer", "scroll"]) test(change + " movement disarms chat save", async ({ page }) => {
    await open(page);
    const text = bubble(page, "msg-n3");
    if (change === "scroll") {
        const box = await text.boundingBox();
        await page.mouse.move(box.x - 30, box.y + box.height / 2);
        await page.mouse.down();
        await expect(row(page, "msg-n3")).toHaveClass(/is-save-hold/);
        await page.locator(".chat-timeline").dispatchEvent("scroll");
        await page.mouse.up();
    } else {
        await tap(text.locator("p").first());
        if (change === "keyboard") await page.evaluate(() => visualViewport.dispatchEvent(new Event("resize")));
        else await page.locator(".chat-composer textarea").focus();
    }
    await page.waitForTimeout(410);
    expect(await page.evaluate(() => window.saves)).toEqual([]);
});
