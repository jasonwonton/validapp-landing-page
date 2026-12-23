import { test, expect } from "@playwright/test";
import { modulePath } from "./fixtures/app-modules.js";

const viewer = page => page.getByRole("dialog", { name: "Chat media", exact: true });
const open = page => page.locator('[data-message-id="msg-n2"] [data-view-memento]').click();
const swap = page => viewer(page).getByRole("button", { name: "Show alternate Memento view" }).click();
const action = (page, name) => viewer(page).getByRole("group", { name: "share" }).getByRole("button", { name }).click();

async function setup(page, mode) {
    await page.goto("/app/?demo=1&signin=1&tab=chats&chat=chat-noah");
    await page.evaluate(async ({ path, mode }) => {
        const { DemoAPI } = await import(path);
        const p = DemoAPI.prototype, messages = p.getChatMessages, day = p.getChatDailyRow;
        const photos = new Map();
        const original = window.fetch.bind(window);
        window.fetch = (url, ...args) => photos.has(url) ? Promise.resolve(new Response(photos.get(url))) : original(url, ...args);
        const picture = async color => {
            const canvas = document.createElement("canvas");
            canvas.width = 300; canvas.height = 400;
            const ctx = canvas.getContext("2d");
            ctx.fillStyle = color; ctx.fillRect(0, 0, 300, 400);
            const blob = await new Promise(resolve => canvas.toBlob(resolve));
            const url = URL.createObjectURL(blob);
            photos.set(url, blob);
            return url;
        };
        window.red = await picture("red");
        window.blue = await picture("blue");
        window.refreshes = 0;
        const expired = "/assets/expired-side.webp";
        p.getChatMessages = async function (owner, chat, options) {
            const result = await messages.apply(this, arguments);
            const item = result.items.find(m => m.id === "msg-n2");
            if (item) {
                const retry = options?.limit === 1 && options.afterSequence === 1;
                if (retry) {
                    window.refreshes++;
                    if (mode === "slow") await new Promise(resolve => { window.release = resolve; });
                    if (mode === "removed") item.status = "deleted_by_author";
                    if (mode === "missing") return { ...result, items: [] };
                    if (mode === "once") item.view_once = true;
                    if (mode === "denied") throw Object.assign(new Error(), { status: 403 });
                    if (mode === "offline" && refreshes === 1) throw Object.assign(new Error(), { status: 503 });
                }
                item.memento_image_url = retry && mode === "still-broken" ? blue : red;
                item.memento_swapped_image_url = (retry && mode !== "still-broken") || mode === "save" ? blue : expired;
            }
            return result;
        };
        p.getChatDailyRow = async function (...args) {
            const row = await day.apply(this, args);
            if (mode === "daily") {
                const friend = row?.entries.find(entry => entry.user_id === "classmate-2");
                if (friend) friend.image_url = window.repairDay ? blue : expired;
                if (window.lockDay) row.view_gate_locked = true;
            }
            return row;
        };
        window.pixels = [];
        window.blurs = [];
        const ellipse = CanvasRenderingContext2D.prototype.ellipse;
        CanvasRenderingContext2D.prototype.ellipse = function (x, ...args) {
            if (this.canvas.width === 300) blurs.push(x);
            return ellipse.call(this, x, ...args);
        };
        let scan = 0;
        window.FaceDetector = class {
            async detect() { return [{ boundingBox: { x: scan++ % 2 ? 205 : 45, y: 200, width: 10, height: 12 } }]; }
        };
        const capture = async blob => {
            const image = await createImageBitmap(blob);
            const canvas = document.createElement("canvas");
            canvas.width = canvas.height = 1;
            const ctx = canvas.getContext("2d");
            ctx.drawImage(image, image.width / 2, image.height / 2, 1, 1, 0, 0, 1, 1);
            pixels.push([...ctx.getImageData(0, 0, 1, 1).data].slice(0, 3));
            image.close();
        };
        navigator.canShare = () => true;
        navigator.share = data => capture(data.files[0]);
        const create = URL.createObjectURL.bind(URL);
        URL.createObjectURL = file => {
            if (file.name === "memento.jpg") void capture(file);
            return create(file);
        };
    }, { path: modulePath("demo-api.js"), mode });
    await page.getByRole("button", { name: /^sign in$/i }).click();
    await expect(page.locator('[data-message-id="msg-n2"]')).toBeVisible();
}

test("Save uses the displayed side and its face scan while Share keeps the back photo", async ({ page }) => {
    await setup(page, "save");
    await open(page);
    await swap(page);
    const blur = () => page.getByRole("button", { name: "Blur faces" }).click();
    await action(page, "save");
    await blur();
    await expect.poll(() => page.evaluate(() => pixels.length)).toBe(1);
    expect(await page.evaluate(() => pixels[0][2])).toBeGreaterThan(245);
    const saved = viewer(page).getByText("saved", { exact: true });
    await expect(saved).toBeVisible();
    await viewer(page).getByRole("button", { name: "Show primary Memento view" }).click();
    await expect(viewer(page).getByRole("group", { name: "share" })).toBeVisible();
    await expect(saved).toBeHidden();
    await swap(page);
    await expect(saved).toBeVisible();
    await action(page, "share");
    await blur();
    await expect.poll(() => page.evaluate(() => pixels.length)).toBe(2);
    expect(await page.evaluate(() => pixels[1][0])).toBeGreaterThan(245);
    expect(await page.evaluate(() => blurs)).toEqual([210, 50]);
});

test("Retry restores the primary photo after a failed initial decode", async ({ page }) => {
    await setup(page, "save");
    await page.locator('[data-message-id="msg-n2"] [data-view-memento]').evaluate(button => {
        button.dataset.viewMemento = "/assets/expired-side.webp";
    });
    await open(page);
    await viewer(page).getByRole("button", { name: "Retry" }).click();
    await expect(viewer(page).getByRole("img", { name: /Jules.*preserved/ })).toHaveAttribute("src", await page.evaluate(() => red));
    await expect(viewer(page).getByRole("group", { name: "share" })).toBeVisible();
});

test("Retry reopens the selected alternate using the same chat message", async ({ page }, info) => {
    await setup(page, "swap");
    await open(page);
    await swap(page);
    const retry = viewer(page).getByRole("button", { name: "Retry", exact: true });
    await expect(retry).toBeVisible({ timeout: 2000 });
    for (const colorScheme of ["light", "dark"]) {
        await page.emulateMedia({ colorScheme });
        await expect(page.locator("html")).toHaveAttribute("data-theme", colorScheme);
        await page.screenshot({ path: info.outputPath("memento-side-" + colorScheme + ".png"), animations: "disabled", scale: "css" });
    }
    await retry.click();
    await expect(viewer(page).getByRole("button", { name: "Show primary Memento view" })).toBeVisible();
    await expect(viewer(page).locator(".chat-viewer-media img:not(.chat-viewer-placeholder)")).toHaveAttribute("src", await page.evaluate(() => blue));
    expect(await page.evaluate(() => refreshes)).toBe(1);
});

for (const mode of ["slow", "removed"]) test("a " + mode + " retry cannot restore an unavailable chat photo", async ({ page }) => {
    await setup(page, mode);
    await open(page);
    await swap(page);
    await viewer(page).getByRole("button", { name: "Retry", exact: true }).click({ timeout: 2000 });
    if (mode === "slow") {
        await page.waitForFunction(() => !!window.release);
        await viewer(page).getByRole("button", { name: "Close" }).click();
        await page.evaluate(() => window.release());
    }
    await expect(viewer(page)).toBeHidden();
    await expect(page.locator("[data-viewer-memento-share] *")).toHaveCount(0);
});

test("daily viewer can retry a failed renewal without closing or losing the selected person", async ({ page }) => {
    await setup(page, "daily");
    await page.locator("[data-open-memento-gallery]").click();
    await page.locator('[data-memento-open="classmate-2"]').click();
    const daily = page.getByRole("dialog", { name: "Memento", exact: true });
    const retry = daily.locator('[data-viewer-page="classmate-2"]').getByRole("button", { name: "Retry" });
    await expect(retry).toBeVisible({ timeout: 2300 });
    await page.evaluate(() => { window.repairDay = true; });
    await retry.click();
    const image = daily.locator('[data-viewer-image="classmate-2"]');
    await expect(image).toHaveAttribute("src", await page.evaluate(() => blue));
    await expect(image).toBeInViewport();
    await expect(daily.locator(".memento-days-viewer-name strong")).toHaveText("Noah Williams");
});

test("a renewed locked day cannot display or share the other person's photo", async ({ page }) => {
    await setup(page, "daily");
    await page.locator("[data-open-memento-gallery]").click();
    await page.locator('[data-memento-open="classmate-2"]').click();
    const daily = page.getByRole("dialog", { name: "Memento", exact: true });
    const retry = daily.locator('[data-viewer-page="classmate-2"]').getByRole("button", { name: "Retry" });
    await expect(retry).toBeVisible();
    await page.evaluate(() => { window.repairDay = window.lockDay = true; });
    await retry.click();
    await expect(daily).toBeHidden();
    await expect(page.locator('[data-memento-open="classmate-2"]')).toHaveCount(0);
    await expect(page.locator('[data-memento-reply="classmate-2"]')).toHaveCount(0);
});

for (const mode of ["denied", "missing", "once"]) test("a " + mode + " renewal removes both old sides", async ({ page }) => {
    await setup(page, mode);
    await open(page);
    await swap(page);
    await viewer(page).getByRole("button", { name: "Retry" }).click();
    await expect(viewer(page)).toBeHidden({ timeout: 1500 });
    await expect(page.locator("[data-viewer-memento-share] *")).toHaveCount(0);
    await expect(page.locator('[data-message-id="msg-n2"] [data-view-memento]')).toHaveCount(0, { timeout: 1000 });
});

test("offline renewal cannot swap or send the cached photo and retry remains available", async ({ page }) => {
    await setup(page, "offline");
    await open(page);
    await swap(page);
    const retry = viewer(page).getByRole("button", { name: "Retry" });
    await retry.click();
    await expect(retry).toBeVisible();
    await expect(viewer(page).getByRole("button", { name: "Show primary Memento view" })).toBeHidden({ timeout: 900 });
    await expect(viewer(page).getByRole("button", { name: "Send" })).toBeHidden();
    await retry.click();
    await expect(viewer(page).getByRole("img", { name: /preserved/ })).toHaveAttribute("src", await page.evaluate(() => blue));
});

test("a failed alternate decode after renewal saves only the new primary", async ({ page }) => {
    await setup(page, "still-broken");
    await open(page);
    await expect(viewer(page).getByRole("group", { name: "share" })).toBeVisible();
    await swap(page);
    const retry = viewer(page).getByRole("button", { name: "Retry" });
    await retry.click();
    await expect(retry).toBeVisible();
    await viewer(page).getByRole("button", { name: "Show primary Memento view" }).click();
    await expect(viewer(page).getByRole("img", { name: /preserved/ })).toHaveAttribute("src", await page.evaluate(() => blue));
    await action(page, "save");
    await page.getByRole("button", { name: "Blur faces" }).click();
    await expect.poll(() => page.evaluate(() => pixels.length)).toBe(1);
    expect(await page.evaluate(() => pixels[0][2])).toBeGreaterThan(245);
    await viewer(page).getByRole("button", { name: "Close" }).click();
    const fresh = await page.evaluate(() => blue);
    await expect(page.locator('[data-message-media="msg-n2"]')).toHaveAttribute("src", fresh, { timeout: 1000 });
    await open(page);
    await expect(viewer(page).getByRole("img", { name: /preserved/ })).toHaveAttribute("src", fresh);
});
