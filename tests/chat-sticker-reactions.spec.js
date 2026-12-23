import { test, expect } from "@playwright/test";
import { modulePath } from "./fixtures/app-modules.js";

const row = page => page.locator('[data-message-id="msg-n3"]');
const picker = page => row(page).locator(".chat-reaction-picker");
const cluster = page => row(page).locator(".chat-reaction-cluster");
const tile = (page, name) => picker(page).locator(`[data-reaction-sticker="sticker-${name}"]`);
const tiles = page => picker(page).locator("button").evaluateAll(all => all.map(button =>
    button.dataset.reactionSticker || button.dataset.reaction || (button.dataset.moreReactions && "+")));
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
const hold = async page => {
    await row(page).locator("[data-message-menu]").evaluate(button => button.click());
    await expect(picker(page)).toBeVisible();
    await row(page).locator(".chat-message-actions").evaluate(dialog => Promise.all(dialog.getAnimations().map(item => item.finished)));
};
const shot = (page, name) => page.screenshot({ path: `artifacts/sticker-reactions/${name}.png`, animations: "disabled" });

test("own stickers lead the row; a tap reacts and a second tap takes it off", async ({ page }) => {
    await open(page, "&ownreactions=6");
    for (const width of [412, 320]) for (const colorScheme of ["light", "dark"]) {
        await page.setViewportSize({ width, height: 800 });
        await page.emulateMedia({ colorScheme });
        await hold(page);
        expect(await tiles(page)).toEqual(["sticker-rocket", "sticker-crown", "sticker-aura", ...SIX, "+"]);
        await expect(tile(page, "rocket").locator("img")).toHaveAttribute("src", /^blob:/);
        const box = await picker(page).boundingBox();
        for (const name of ["rocket", "crown", "aura"]) {
            const at = await tile(page, name).boundingBox();
            expect(at.x).toBeGreaterThanOrEqual(box.x - 1);
            expect(at.x + at.width).toBeLessThanOrEqual(box.x + box.width + 1);
            expect(at.height).toBeGreaterThanOrEqual(44);
        }
        await shot(page, `row-many-${width}-${colorScheme}`);
        await picker(page).evaluate(element => { element.scrollLeft = element.scrollWidth; });
        await expect(picker(page).getByRole("button", { name: "My Stickers" })).toBeInViewport({ ratio: 0.9 });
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
    await expect(picker(page).getByRole("button", { name: "React love", exact: true })).toHaveAttribute("aria-pressed", "false");
    await shot(page, "row-chosen");
    await tile(page, "crown").click();
    await expect(cluster(page)).toHaveCount(0);
    expect(await page.evaluate(() => window.writes)).toEqual([["love", "sticker-crown"], [null, null]]);

    const messages = await page.locator(".chat-timeline .chat-message").count();
    // "+" opens all of theirs, and picking one reacts instead of sending it.
    await hold(page);
    await picker(page).getByRole("button", { name: "My Stickers" }).click();
    const library = page.locator("[data-sticker-library-dialog]");
    await expect(library.locator("[data-send-sticker]")).toHaveCount(6);
    await shot(page, "library");
    await library.locator('[data-send-sticker="sticker-lock"]').click();
    await expect(library).toBeHidden();
    await expect(cluster(page).locator("img")).toHaveAttribute("src", /^blob:/);
    await expect(page.locator(".chat-timeline .chat-message")).toHaveCount(messages);
    await hold(page);
    expect((await tiles(page)).slice(0, 3)).toEqual(["sticker-lock", "sticker-rocket", "sticker-crown"]);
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
    await hold(page);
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
    await tile(page, "crown").click();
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
