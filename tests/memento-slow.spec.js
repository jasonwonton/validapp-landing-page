import { test, expect } from "@playwright/test";
import { modulePath } from "./fixtures/app-modules.js";

// A Memento's side on a slow or lost connection (SwappableChatMementoImage,
// MementoSwapNotice): a picture stands in, and one line says why.
const viewer = page => page.getByRole("dialog", { name: "Chat media", exact: true });
const line = page => viewer(page).locator("[data-memento-line]");
const layer = page => viewer(page).locator("[data-memento-side]");
const photo = page => viewer(page).locator(".chat-viewer-media img:not(.chat-viewer-placeholder)");
const open = page => page.locator('[data-message-id="msg-n2"] [data-view-memento]').click();
const swap = page => viewer(page).getByRole("button", { name: "Show alternate Memento view" }).click();
/** The stand-in's colour at a place in the photo (0 to 1 each way). */
const drawn = (page, x, y) => page.evaluate(([x, y]) => {
    const canvas = document.querySelector("[data-memento-side] canvas");
    return [...canvas.getContext("2d").getImageData(Math.round(x * canvas.width), Math.round(y * canvas.height), 1, 1).data];
}, [x, y]);
const RED = [255, 0, 0, 255], BLUE = [0, 0, 255, 255];

/**
 * The posted side is red with a small blue photo, the other one blue with a
 * small red one. `network.mode` says what a request for a side meets.
 */
async function setup(page, { mode = "ok", primary = "drawn", thumbnail = false } = {}) {
    const network = { mode, waiting: [] };
    await page.goto("/app/?demo=1&signin=1&tab=chats&chat=chat-noah");
    const pictures = await page.evaluate(() => {
        const picture = (color, small) => {
            const canvas = document.createElement("canvas");
            canvas.width = 1080; canvas.height = 1440;
            const context = canvas.getContext("2d");
            context.fillStyle = color; context.fillRect(0, 0, 1080, 1440);
            context.fillStyle = small; context.fillRect(684, 40, 356, 475);
            return canvas.toDataURL("image/png");
        };
        return { primary: picture("#f00", "#00f"), swapped: picture("#00f", "#f00") };
    });
    await page.route(/\/assets\/slow-(primary|swapped)\.png/, async route => {
        const name = route.request().url().match(/slow-(\w+)/)[1];
        if (network.mode === "slow") await new Promise(resolve => network.waiting.push(resolve));
        if (network.mode === "lost") return route.abort("internetdisconnected").catch(() => {});
        if (network.mode === "gone") return route.fulfill({ status: 404, body: "" }).catch(() => {});
        await route.fulfill({ contentType: "image/png", body: Buffer.from(pictures[name].split(",")[1], "base64") }).catch(() => {});
    });
    await page.evaluate(async ({ path, pictures, primary, thumbnail }) => {
        const { DemoAPI } = await import(path);
        const messages = DemoAPI.prototype.getChatMessages;
        const bytes = Uint8Array.from(atob(pictures.primary.split(",")[1]), character => character.charCodeAt(0));
        window.red = URL.createObjectURL(new Blob([bytes], { type: "image/png" }));
        window.renewals = 0;
        DemoAPI.prototype.getChatMessages = async function (owner, chat, options) {
            const result = await messages.apply(this, arguments);
            if (options?.limit === 1 && options.afterSequence === 1) window.renewals++;
            const item = result.items.find(message => message.id === "msg-n2");
            if (item) {
                item.memento_image_url = primary === "drawn" ? red : "/assets/slow-primary.png";
                item.memento_thumbnail_url = thumbnail ? red : null;
                item.memento_swapped_image_url = "/assets/slow-swapped.png";
            }
            return result;
        };
    }, { path: modulePath("demo-api.js"), pictures, primary, thumbnail });
    await page.getByRole("button", { name: /^sign in$/i }).click();
    await expect(page.locator('[data-message-id="msg-n2"]')).toBeVisible();
    network.release = next => { network.mode = next; network.waiting.splice(0).forEach(go => go()); };
    return network;
}

test("a slow side shows the small photo big, then says it is loading, then the full photo", async ({ page }) => {
    const network = await setup(page, { mode: "slow" });
    await open(page);
    await expect(layer(page)).toBeHidden();
    await expect(line(page)).toBeHidden();
    await swap(page);
    await expect(layer(page)).toBeVisible();
    // The other camera fills the frame; the side being left is small, where the photo has it.
    expect(await drawn(page, 0.3, 0.6)).toEqual(BLUE);
    expect(await drawn(page, 0.8, 0.2)).toEqual(RED);
    // A quick load would never have said a word.
    await expect(line(page)).toBeHidden();
    await expect(line(page)).toHaveText("Loading full photo…", { timeout: 5_000 });
    await expect(line(page).getByRole("button")).toHaveCount(0);
    const standIn = await layer(page).locator("div").boundingBox();

    network.release("ok");
    await expect(line(page)).toBeHidden();
    await expect(layer(page)).toBeHidden();
    await expect(photo(page)).toHaveAttribute("src", /slow-swapped\.png$/);
    const full = await photo(page).boundingBox();
    for (const side of ["x", "y", "width", "height"]) expect(Math.abs(full[side] - standIn[side])).toBeLessThan(2);
});

test("a slow side can be swapped back at once", async ({ page }) => {
    await setup(page, { mode: "slow" });
    await open(page);
    await swap(page);
    await viewer(page).getByRole("button", { name: "Show primary Memento view" }).click();
    await expect(layer(page)).toBeHidden();
    await expect(photo(page)).toHaveAttribute("src", await page.evaluate(() => red));
    await expect(photo(page)).toBeVisible();
});

test("a side lost offline shows its preview and loads by itself once back online", async ({ page, context }) => {
    const network = await setup(page, { mode: "lost" });
    await open(page);
    await context.setOffline(true);
    await swap(page);
    await expect(line(page)).toContainText("Offline — showing preview");
    expect(await drawn(page, 0.3, 0.6)).toEqual(BLUE);
    // Retry asks for the same photo: offline the chat can't say anything new about it.
    await line(page).getByRole("button", { name: "Retry" }).click();
    await expect(line(page)).toContainText("Offline — showing preview");
    expect(await page.evaluate(() => renewals)).toBe(0);
    await expect(viewer(page).getByRole("button", { name: "Show primary Memento view" })).toBeVisible();

    network.mode = "ok";
    await context.setOffline(false);
    await expect(line(page)).toBeHidden();
    await expect(photo(page)).toHaveAttribute("src", /slow-swapped\.png$/);
    await expect(photo(page)).toBeVisible();
});

test("offline with nothing of the photo here, it says when it will load and is never black", async ({ page, context }) => {
    await setup(page, { mode: "lost", primary: "slow" });
    await context.setOffline(true);
    await open(page);
    await expect(line(page)).toContainText("Offline — this photo loads when you're back online");
    await expect(line(page).getByRole("button", { name: "Retry" })).toBeVisible();
    await expect(layer(page).locator("div")).toHaveCSS("background-color", "rgb(36, 36, 36)");
});

test("a photo that fails online says so, and Retry asks the chat for it again", async ({ page }) => {
    const network = await setup(page, { mode: "gone" });
    await open(page);
    await swap(page);
    await expect(line(page)).toContainText("Couldn't load the full photo — showing preview");
    network.mode = "ok";
    await line(page).getByRole("button", { name: "Retry" }).click();
    await expect(line(page)).toBeHidden();
    await expect(photo(page)).toHaveAttribute("src", /slow-swapped\.png$/);
    expect(await page.evaluate(() => renewals)).toBe(1);
});

test("a slow posted side shows its small rendition", async ({ page }) => {
    await setup(page, { mode: "slow", primary: "slow", thumbnail: true });
    await open(page);
    await expect(layer(page)).toHaveClass(/has-preview/);
    expect(await drawn(page, 0.3, 0.6)).toEqual(RED);
    expect(await drawn(page, 0.8, 0.2)).toEqual(BLUE);
});
