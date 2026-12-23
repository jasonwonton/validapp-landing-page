import { test, expect } from "@playwright/test";
import { modulePath } from "./fixtures/app-modules.js";

const row = page => page.locator('[data-message-id="msg-n3"]');
const picker = page => row(page).locator(".chat-reaction-picker");
const cluster = page => row(page).locator(".chat-reaction-cluster");
const tile = (page, name) => picker(page).locator(`[data-reaction-sticker="sticker-${name}"]`);
const tiles = page => picker(page).locator("button").evaluateAll(all => all.map(button =>
    button.dataset.reactionSticker || button.dataset.reaction || (button.dataset.moreReactions && "+")));
const EIGHT = ["rocket", "crown", "aura", "magnifying_glass", "scroll", "lock", "setting-gear", "memento-camera"].map(name => `sticker-${name}`);
const more = page => picker(page).getByRole("button", { name: "All your stickers" });
const SIX = ["love", "funny", "eyes", "fire", "surprised", "thumbs_down"];

async function open(page, query) {
    await page.goto("/app/?demo=1&signin=1&tab=chats&chat=chat-noah" + query);
    await page.evaluate(async path => {
        const { DemoAPI } = await import(path);
        const write = DemoAPI.prototype.setChatMessageReaction;
        window.writes = [];
        DemoAPI.prototype.setChatMessageReaction = async function (...args) {
            window.writes.push(args.slice(3).map(value => value ?? null));
            if (window.refuse) throw Object.assign(new Error("Sticker is unavailable"), { status: 400 });
            return write.apply(this, args);
        };
    }, modulePath("demo-api.js"));
    await page.getByRole("button", { name: /^sign in$/i }).click();
    await expect(row(page)).toBeVisible();
}
// The row offers a sticker once its picture is here, never a stand-in.
const pictures = (page, count) => page.waitForFunction(count => performance.getEntriesByType("resource")
    .filter(entry => entry.initiatorType === "fetch" && entry.name.endsWith(".webp") && entry.responseEnd).length >= count, count);
const hold = async page => {
    await row(page).locator("[data-message-menu]").evaluate(button => button.click());
    await expect(picker(page)).toBeVisible();
    await row(page).locator(".chat-message-actions").evaluate(dialog => Promise.all(dialog.getAnimations().map(item => item.finished)));
};
const shot = (page, name) => page.screenshot({ path: `artifacts/sticker-reactions/${name}.png`, animations: "disabled" });

test("own stickers lead the row; a tap reacts and a second tap takes it off", async ({ page }) => {
    await open(page, "&ownreactions=10");
    await pictures(page, 8);
    for (const width of [412, 320]) for (const colorScheme of ["light", "dark"]) {
        await page.setViewportSize({ width, height: 800 });
        await page.emulateMedia({ colorScheme });
        await hold(page);
        // Their newest eight, then the six; the rest are behind "+".
        expect(await tiles(page)).toEqual([...EIGHT, ...SIX, "+"]);
        await expect(tile(page, "rocket")).toHaveAccessibleName("React with your sticker 1 of 8");
        await expect(tile(page, "rocket").locator("img")).toHaveAttribute("src", /^blob:/);
        const slide = picker(page).locator(".chat-reaction-slide"), box = await slide.boundingBox(), plus = await more(page).boundingBox();
        const boxes = await slide.locator("button").evaluateAll(all => all.map(button => button.getBoundingClientRect().toJSON()));
        for (const at of boxes) { expect(at.width).toBeGreaterThanOrEqual(43.9); expect(at.height).toBeGreaterThanOrEqual(44); }
        // Half of the next tile shows, so it is plain that the row slides.
        const cut = boxes.find(at => at.right > box.x + box.width);
        expect((box.x + box.width - cut.left) / cut.width).toBeCloseTo(0.5, 1);
        expect(plus.x).toBeGreaterThanOrEqual(box.x + box.width);
        await shot(page, `row-many-${width}-${colorScheme}`);
        // "+" stays where it is while the row slides under it.
        await slide.evaluate(element => { element.scrollLeft = element.scrollWidth; });
        await expect(slide.locator('[data-reaction="thumbs_down"]')).toBeInViewport({ ratio: 0.9 });
        expect((await more(page).boundingBox()).x).toBeCloseTo(plus.x, 0);
        await shot(page, `row-many-end-${width}-${colorScheme}`);
        await page.keyboard.press("Escape");
    }
    await page.setViewportSize({ width: 412, height: 800 });
    await hold(page);
    await tile(page, "crown").click();
    await expect(cluster(page).locator("img")).toHaveCount(1);
    await expect(cluster(page).locator("img")).toHaveAttribute("src", /^blob:/);
    await expect(row(page).locator(".chat-reaction-count")).toHaveText("1");
    for (const colorScheme of ["light", "dark"]) for (const width of [412, 320]) {
        await page.setViewportSize({ width, height: 800 });
        await page.emulateMedia({ colorScheme });
        await shot(page, `message-${width}-${colorScheme}`);
    }
    await hold(page);
    await expect(tile(page, "crown")).toHaveAttribute("aria-pressed", "true");
    // First now, so a second tap never takes sliding to find.
    expect((await tiles(page)).slice(0, 3)).toEqual(["sticker-crown", "sticker-rocket", "sticker-aura"]);
    await expect(tile(page, "crown")).toHaveAccessibleName("Remove your sticker");
    // The count beside their own reaction is as readable as any text.
    for (const colorScheme of ["light", "dark"]) {
        await page.emulateMedia({ colorScheme });
        expect(await row(page).locator(".chat-reaction-count").evaluate(count => getComputedStyle(count).color === getComputedStyle(document.body).color)).toBe(true);
    }
    await expect(picker(page).getByRole("button", { name: "React love", exact: true })).toHaveAttribute("aria-pressed", "false");
    await shot(page, "row-chosen");
    await tile(page, "crown").click();
    await expect(cluster(page)).toHaveCount(0);
    expect(await page.evaluate(() => window.writes)).toEqual([["love", "sticker-crown"], [null, null]]);

    const messages = await page.locator(".chat-timeline .chat-message").count();
    // "+" opens all of theirs, and picking one reacts instead of sending it.
    await hold(page);
    await more(page).click();
    const library = page.getByRole("dialog", { name: "React with a Sticker" });
    await expect(library.locator("[data-send-sticker]")).toHaveCount(10);
    await expect(library.getByText("Tap a sticker to react with it.", { exact: true })).toBeVisible();
    await shot(page, "library");
    await library.locator('[data-send-sticker="sticker-message"]').click();
    await expect(library).toBeHidden();
    await expect(cluster(page).locator("img")).toHaveAttribute("src", /^blob:/);
    await expect(page.locator(".chat-timeline .chat-message")).toHaveCount(messages);
    await hold(page);
    expect((await tiles(page)).slice(0, 3)).toEqual(["sticker-message", "sticker-rocket", "sticker-crown"]);
    // One of the six on the message leads too.
    await picker(page).getByRole("button", { name: "React fire", exact: true }).click();
    await hold(page);
    expect((await tiles(page)).slice(0, 2)).toEqual(["fire", "sticker-rocket"]);
    await page.keyboard.press("Escape");

    // Who reacted, with a sticker this browser has never seen.
    await page.locator('[data-view-reactions="msg-n2"]').click();
    const sheet = page.locator("[data-chat-reactors-dialog]");
    await expect(sheet.locator("b img[data-sticker-picture]")).toHaveAttribute("src", /^blob:/);
    for (const colorScheme of ["light", "dark"]) {
        await page.emulateMedia({ colorScheme });
        await shot(page, `reactors-${colorScheme}`);
    }
});

test("someone with no stickers sees the six and +, and with the switch off only the six", async ({ page }) => {
    await open(page, "&ownreactions=0");
    for (const width of [412, 320]) for (const colorScheme of ["light", "dark"]) {
        await page.setViewportSize({ width, height: 800 });
        await page.emulateMedia({ colorScheme });
        await hold(page);
        expect(await tiles(page)).toEqual([...SIX, "+"]);
        await expect(picker(page).locator("button").first()).toBeFocused();
        await shot(page, `row-none-${width}-${colorScheme}`);
        await page.keyboard.press("Escape");
    }
    await open(page, "");
    await hold(page);
    expect(await tiles(page)).toEqual(SIX);
    await shot(page, "row-switch-off");
});

test("a refused sticker puts the old reaction back, and a missing picture is a heart", async ({ page }) => {
    await page.route("**/assets/app/crown.webp", route => route.abort());
    await open(page, "&ownreactions=3");
    await pictures(page, 2);
    await hold(page);
    expect(await tiles(page)).toEqual(["sticker-rocket", "sticker-aura", ...SIX, "+"]);
    await picker(page).getByRole("button", { name: "React fire", exact: true }).click();
    await expect(cluster(page).locator('[data-mark="fire"]')).toBeVisible();
    await page.evaluate(() => { window.refuse = true; });
    await hold(page);
    await tile(page, "rocket").click();
    await expect(page.getByText("Couldn't update that reaction.", { exact: true })).toBeVisible();
    await expect(cluster(page).locator("img")).toHaveCount(1);
    await expect(cluster(page).locator('[data-mark="fire"]')).toBeVisible();
    await page.evaluate(() => { window.refuse = false; });
    await hold(page);
    await more(page).click();
    await page.locator('[data-send-sticker="sticker-crown"]').click();
    await expect(cluster(page).locator('[data-mark="love"]')).toBeVisible();
    await expect(row(page).locator(".chat-reaction-count")).toHaveText("1");
    // Signing out lets go of every kept picture.
    await hold(page);
    await expect(tile(page, "rocket").locator("img")).toHaveAttribute("src", /^blob:/);
    const kept = await tile(page, "rocket").locator("img").getAttribute("src");
    await page.evaluate(() => window.dispatchEvent(new Event("valid:signed-out")));
    await expect(page.locator("[data-sticker-picture]")).toHaveCount(0);
    expect(await page.evaluate(url => fetch(url).then(() => "kept", () => "gone"), kept)).toBe("gone");
});
