import { expect, test } from "@playwright/test";
import { modulePath } from "./fixtures/app-modules.js";

const card = page => page.locator("[data-plan-recap]");
const viewer = page => page.getByRole("dialog", { name: "You and Noah got boba 🧋" });
const reads = page => page.evaluate(() => window.photoReads);

async function openRoom(page, mode = "ok") {
    await page.goto("/app/?demo=1&signin=1&recap=off&social=1");
    await page.evaluate(async ({ path, mode }) => {
        const { DemoAPI } = await import(path);
        const api = DemoAPI.prototype, messages = api.getChatMessages, request = api.request;
        const config = api.getConfig;
        window.photoReads = [];
        api.getConfig = async function (...args) {
            const result = await config.apply(this, args);
            if (mode === "off") result.plans_enabled = false;
            return result;
        };
        api.getBlockedUsers = async () => {
            if (mode === "unsafe") throw new Error("Offline");
            return [{ user_id: "blocked" }];
        };
        api.getChatMessages = async function (user, chat, options) {
            if (chat === "chat-noah" && !this.inserted) {
                this.inserted = true;
                const items = this.chatMessages[chat];
                items.push({ ...items.at(-1), id: "boba-card", kind: "system", room_sequence: items.at(-1).room_sequence + 1,
                    body: "Hangout ended", status: "active", plan_message_role: "recap", plan_id: "boba",
                    history_expires_at: mode === "expire" ? new Date(Date.now() + 1700).toISOString() : null,
                    plan: { id: "boba", chat_id: mode === "moved" ? "other-room" : chat, status: "active", memento_count: mode === "zero" ? 0 : 2,
                        activity: { key: "boba", label: "Get boba", emoji: "🧋" }, participant_count: 2,
                        participants: [{ user_id: "classmate-2", first_name: "Noah" }, { user_id: mode === "stranger" ? "someone" : user, first_name: "Jules" }] },
                });
            }
            return messages.call(this, user, chat, options);
        };
        api.request = async function (url, options) {
            if (!url.includes("/plans/boba/")) return request.call(this, url, options);
            window.photoReads.push(url);
            if (url !== "/users/" + this.user.id + "/plans/boba/memento-photos") throw new Error("Wrong album");
            if (mode === "late") await new Promise(resolve => { window.finishPhotos = resolve; window.signal = options.signal; });
            if (mode === "denied") throw { status: 403 };
            if (mode === "retry" && window.photoReads.length === 1) throw { status: 503 };
            const photo = { plan_id: "boba", message_id: "one", user_id: "classmate-2", first_name: "Noah",
                image_url: "/tests/fixtures/for-you/photo1.jpg", swapped_image_url: "/tests/fixtures/for-you/photo2.jpg",
                published_at: new Date().toISOString() };
            return { mementos: mode === "empty" ? [] : [
                { ...photo, plan_id: "different", message_id: "wrong", image_url: "/not-allowed.jpg" },
                { ...photo, user_id: "blocked", message_id: "blocked", image_url: "/not-allowed.jpg" },
                photo, { ...photo, user_id: this.user.id, message_id: "two", image_url: "/tests/fixtures/for-you/photo3.jpg", swapped_image_url: null },
            ] };
        };
    }, { path: modulePath("demo-api.js"), mode });
    await page.getByRole("button", { name: /^sign in$/i }).first().click();
    await page.getByRole("button", { name: "Chats", exact: true }).click();
    await page.getByRole("button", { name: /Noah Williams/ }).first().click();
    await expect(page.locator('[data-list-key="boba-card"]')).toBeVisible();
}

for (const colorScheme of ["light", "dark"]) test("member recap uses only the plan's photos and swaps cameras in " + colorScheme, async ({ page }, info) => {
    await page.emulateMedia({ colorScheme, reducedMotion: "reduce" });
    await page.setViewportSize({ width: 320, height: 650 });
    const rejected = [];
    page.on("request", request => { if (request.url().endsWith("/not-allowed.jpg")) rejected.push(request.url()); });
    await openRoom(page);
    await expect(card(page)).toHaveAccessibleName("You and Noah got boba 🧋 · 2 pics", { timeout: 1400 });
    expect(await reads(page)).toEqual([]);
    await expect(card(page)).toHaveCSS("display", "grid");
    await expect(card(page)).toBeInViewport({ ratio: 0.99 });
    await page.screenshot({ path: info.outputPath("plan-recap-" + colorScheme + ".png"), scale: "css", animations: "disabled" });
    await card(page).click();
    const sheet = viewer(page);
    await expect(sheet).toContainText("1 of 2");
    await expect(sheet.locator("img")).toHaveAttribute("src", /photo1.jpg/);
    await sheet.locator("img").click();
    await expect(sheet.locator("img")).toHaveAttribute("src", /photo2.jpg/);
    await page.screenshot({ path: info.outputPath("plan-recap-viewer-" + colorScheme + ".png"), scale: "css", animations: "disabled" });
    await page.mouse.move(260, 300);
    await page.mouse.down();
    await page.mouse.move(45, 300, { steps: 5 });
    await page.mouse.up();
    await expect(sheet).toContainText("2 of 2");
    await expect(sheet.locator("img")).toHaveAttribute("src", /photo3.jpg/);
    await sheet.getByRole("button", { name: "Previous" }).click();
    await expect(sheet).toContainText("1 of 2");
    await sheet.getByRole("button", { name: "Close" }).click();
    await expect(sheet).toHaveCount(0);
    await expect(card(page)).toBeVisible();
    expect(await reads(page)).toHaveLength(1);
    expect(rejected).toEqual([]);
});

for (const mode of ["off", "zero", "moved", "stranger"]) test("recap stays a notice when " + mode, async ({ page }) => {
    await openRoom(page, mode);
    await expect(page.locator('[data-list-key="boba-card"] button')).toHaveCount(0);
    expect(await reads(page)).toEqual([]);
});

for (const mode of ["empty", "denied", "retry"]) test("member recap handles " + mode, async ({ page }) => {
    await openRoom(page, mode);
    await card(page).click();
    const sheet = viewer(page);
    if (mode === "retry") {
        await sheet.getByRole("button", { name: "Try again" }).click();
        await expect(sheet).toContainText("1 of 2");
    } else {
        await expect(sheet).toContainText("No pics here anymore.");
        await expect(sheet.locator("img")).toHaveCount(0);
    }
    expect(await reads(page)).toHaveLength(mode === "retry" ? 2 : 1);
});

for (const event of ["valid:signed-out", "valid:blocked-people-updated", "valid:session-expired"]) test("late recap ignored after " + event, async ({ page }) => {
    await openRoom(page, "late");
    await card(page).click();
    await page.waitForFunction(() => !!window.finishPhotos);
    expect(await page.evaluate(event => {
        dispatchEvent(new Event(event));
        window.finishPhotos();
        return window.signal.aborted;
    }, event)).toBe(true);
    await expect(viewer(page)).toHaveCount(0);
});


test("recap waits for a successful block check before fetching photos", async ({ page }) => {
    await openRoom(page, "unsafe");
    await card(page).click();
    await expect(page.getByText("Couldn't load the Hangout. Try again.")).toBeVisible();
    expect(await reads(page)).toEqual([]);
});

test("recap disappears when its chat history expires", async ({ page }) => {
    await openRoom(page, "expire");
    await card(page).click();
    await expect(viewer(page).locator("img")).toBeVisible();
    await expect(viewer(page)).toHaveCount(0, { timeout: 3000 });
    await expect(card(page)).toHaveCount(0);
});
