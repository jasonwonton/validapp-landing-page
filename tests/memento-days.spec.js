import { expect, test } from "@playwright/test";
import { captureMemento, syntheticCamera } from "./fixtures/synthetic-camera.js";
import { expectFitsWhole } from "./fixtures/tall-photo.js";

// The Mementos page (OurDaysView.swift) and its full-screen viewer
// (PreservedMementoViewer.swift), opened from the chat room's Memento pill.

const ledger = (offset = 0) => {
    const date = new Date();
    date.setHours(12, 0, 0, 0);
    date.setDate(date.getDate() + offset);
    return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
};

// Evaluated as a string (CDP), so the page's CSP never sees an eval.
async function patchDemo(page, patch, arg = null) {
    await page.evaluate(`(async () => { const { DemoAPI } = await import("/app/demo-api.js"); (${patch})(DemoAPI, ${JSON.stringify(arg)}); })()`);
}

async function openRoom(page, name) {
    await page.getByRole("button", { name: /^sign in$/i }).click();
    await page.getByRole("button", { name: "Chats", exact: true }).click();
    await page.getByRole("button", { name: new RegExp(name) }).click();
}

const pageDialog = (page) => page.getByRole("dialog", { name: "Mementos", exact: true });

test("the page shows the day, its number, the week strip and every member's tile", async ({ page }) => {
    await page.goto("/app/?demo=1&signin=1");
    await openRoom(page, "Noah Williams");
    await page.locator("[data-open-memento-gallery]").click();
    const dialog = pageDialog(page);
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole("button", { name: "Close", exact: true })).toBeVisible();
    await expect(dialog.locator(".memento-days-title small").first()).toHaveText("NOAH WILLIAMS");
    const full = await page.evaluate(() => new Intl.DateTimeFormat(undefined, { weekday: "long", month: "long", day: "numeric" }).format(new Date()).toUpperCase());
    await expect(dialog.getByRole("heading", { level: 2 })).toHaveText(full);
    // The chat began ~14 days ago: DAY 14 or 15 by the local calendar, seven days in the strip.
    await expect(dialog.locator(".memento-days-title small").last()).toHaveText(/^DAY 1[45]$/);
    await expect(dialog.locator("[data-memento-date]")).toHaveCount(7);
    await expect(dialog.locator(`[data-memento-date="${ledger()}"]`)).toHaveAttribute("aria-pressed", "true");
    await expect(dialog.locator(`[data-memento-date="${ledger()}"]`)).toContainText("2/2");
    await expect(dialog.getByText("2 OF 2 CAPTURED")).toBeVisible();
    await expect(dialog.locator(".memento-days-tile")).toHaveCount(2);
    await expect(dialog.getByRole("button", { name: "Open Noah Williams's Memento full screen" })).toBeVisible();
    await expect(dialog.getByRole("button", { name: "Send a message about Noah Williams's Memento" })).toBeVisible();
    // Posted today: no camera, nothing locked.
    await expect(dialog.getByRole("button", { name: "Take a Memento" })).toHaveCount(0);
    await expect(dialog.getByText("Add yours to reveal")).toHaveCount(0);
    // Every day in the strip was loaded, so each shows its count.
    await expect(dialog.locator(`[data-memento-date="${ledger(-3)}"] span`)).toHaveText("2/2");
});

test("a tall picture is fitted whole in the full-screen viewer", async ({ page }) => {
    await page.goto("/app/?demo=1&signin=1");
    await openRoom(page, "Noah Williams");
    await page.locator("[data-open-memento-gallery]").click();
    await pageDialog(page).getByRole("button", { name: "Open Noah Williams's Memento full screen" }).click();
    const viewer = page.getByRole("dialog", { name: "Memento", exact: true });
    await expect(viewer.getByText("2 of 2")).toBeVisible();
    await expectFitsWhole(page, viewer.locator(".memento-days-pager img").last(), viewer.locator(".memento-days-pager"));
});

test("the full-screen viewer pages through the day and Send puts the Memento in the composer", async ({ page }) => {
    await page.goto("/app/?demo=1&signin=1");
    await openRoom(page, "Noah Williams");
    await page.locator("[data-open-memento-gallery]").click();
    await pageDialog(page).getByRole("button", { name: "Open Noah Williams's Memento full screen" }).click();
    const viewer = page.getByRole("dialog", { name: "Memento", exact: true });
    await expect(viewer).toBeVisible();
    await expect(viewer.getByText("2 of 2")).toBeVisible();
    await expect(viewer.locator(".memento-days-viewer-name strong")).toHaveText("Noah Williams");
    await expect(viewer.locator(".memento-days-viewer-name small")).toContainText("Noah Williams · ");
    await page.keyboard.press("ArrowLeft");
    await expect(viewer.getByText("1 of 2")).toBeVisible();
    await expect(viewer.locator(".memento-days-viewer-name strong")).toHaveText("Jules Rivera");
    await viewer.getByRole("button", { name: "Close full-screen Memento" }).click();
    await expect(viewer).toHaveCount(0);
    await expect(pageDialog(page)).toBeVisible();

    await pageDialog(page).getByRole("button", { name: "Open Noah Williams's Memento full screen" }).click();
    await viewer.getByRole("button", { name: "Send a message about Noah Williams's Memento" }).click();
    await expect(pageDialog(page)).toBeHidden();
    const draft = page.locator(".chat-memento-draft");
    await expect(draft).toContainText("Sharing Noah Williams's Memento");
    await page.getByRole("button", { name: "Send message" }).click();
    await expect(draft).toBeHidden();
    await expect(page.locator(".chat-message.mine .memento-label").last()).toBeVisible();
});

test("a locked day asks for yours: Add yours to reveal, Take yours, Still needs yours and theirs", async ({ page }) => {
    await syntheticCamera(page);
    await page.goto("/app/?demo=1&signin=1");
    await patchDemo(page, (DemoAPI) => {
        const original = DemoAPI.prototype.getChatDailyRow;
        DemoAPI.prototype.getChatDailyRow = async function (...args) {
            const row = await original.apply(this, args);
            if (row?.chat_id === "chat-friends" && (!args[2] || args[2] === row.ledger_date)) {
                // A locked row: the server sends no photo for a Memento you can't see yet.
                for (const entry of row.entries) if (entry.user_id !== "demo-user") delete entry.image_url;
                row.entries.push({ user_id: "classmate-4", first_name: "Eli", last_name: "Brooks", has_posted: false });
            }
            return row;
        };
    });
    await openRoom(page, "Weekend Crew");
    await page.locator("[data-open-memento-gallery]").click();
    const dialog = pageDialog(page);
    await expect(dialog.getByText("2 OF 4 CAPTURED")).toBeVisible();
    await expect(dialog.locator(".memento-days-lock")).toHaveText("Add yours to reveal");
    await expect(dialog.locator('[data-memento-tile="classmate-1"]')).toContainText("Add yours to reveal");
    await expect(dialog.locator('[data-memento-tile="demo-user"]')).toContainText("Take yours");
    await expect(dialog.locator('[data-memento-tile="demo-user"]')).toContainText("Still needs yours");
    await expect(dialog.locator('[data-memento-tile="classmate-4"]')).toContainText("Waiting on them");
    await expect(dialog.locator('[data-memento-tile="classmate-4"]')).toContainText("Still needs theirs");
    await expect(dialog.getByRole("button", { name: /Send a message about/ })).toHaveCount(0);
    // Take a Memento closes the page and opens the Memento camera.
    await dialog.getByRole("button", { name: "Take a Memento" }).click();
    await expect(dialog).toBeHidden();
    await expect(page.getByRole("dialog", { name: "Today's Memento" })).toBeVisible();
});

test("the viewer's own Memento shows as it sends, and the gate says it opens with it", async ({ page }) => {
    await syntheticCamera(page);
    await page.goto("/app/?demo=1&signin=1");
    await patchDemo(page, (DemoAPI) => {
        const original = DemoAPI.prototype.getChatDailyRow;
        DemoAPI.prototype.getChatDailyRow = async function (...args) {
            const row = await original.apply(this, args);
            if (row?.chat_id === "chat-friends" && (!args[2] || args[2] === row.ledger_date) && !row.viewer_has_shared) for (const entry of row.entries) if (entry.user_id !== "demo-user") delete entry.image_url;
            return row;
        };
        DemoAPI.prototype.createDailyHighlightUpload = () => new Promise((resolve, reject) => { window.failMementoUpload = () => reject(new Error("offline")); });
    });
    await openRoom(page, "Weekend Crew");
    const composer = await captureMemento(page);
    await composer.getByRole("button", { name: "Send to Weekend Crew", exact: true }).click();
    await expect(composer).toBeHidden();
    await page.locator("[data-open-memento-gallery]").click();
    const dialog = pageDialog(page);
    const own = dialog.locator('[data-memento-tile="demo-user"]');
    await expect(own.getByRole("img", { name: "Your Memento. Sending…" })).toBeVisible();
    await expect(dialog.locator(".memento-days-lock")).toHaveText("Unlocks when yours sends");
    await expect(dialog.getByRole("button", { name: "Take a Memento" })).toHaveCount(0);
    await page.evaluate(() => window.failMementoUpload());
    await expect(own.getByRole("img", { name: "Your Memento. Didn't send. Retry in the chat." })).toBeVisible();
});

test("a new chat's strip starts on its first day; empty and missed days say so", async ({ page }) => {
    await page.goto("/app/?demo=1&signin=1");
    await patchDemo(page, (DemoAPI, keys) => {
        const original = DemoAPI.prototype.getChatDailyRow;
        DemoAPI.prototype.getChatDailyRow = async function (...args) {
            const row = await original.apply(this, args);
            if (args[1] !== "chat-noah" || !args[2] || args[2] === keys.today) return row;
            if (args[2] === keys.first) return { ...row, posted_count: 0, eligible_count: 0, entries: [] };
            if (args[2] === keys.second) return { ...row, posted_count: 1, entries: [row.entries[0], { ...row.entries[1], has_posted: false, image_url: null, entry_id: null }] };
            throw Object.assign(new Error("Server error"), { status: 500 });
        };
        const chats = DemoAPI.prototype.getChats;
        DemoAPI.prototype.getChats = async function (...args) {
            const created = new Date(); created.setDate(created.getDate() - 3); created.setHours(9, 0, 0, 0);
            this.chats.find((chat) => chat.id === "chat-noah").created_at = created.toISOString();
            return chats.apply(this, args);
        };
    }, { today: ledger(), first: ledger(-3), second: ledger(-2) });
    await openRoom(page, "Noah Williams");
    await page.locator("[data-open-memento-gallery]").click();
    const dialog = pageDialog(page);
    await expect(dialog.locator("[data-memento-date]")).toHaveCount(4);
    await expect(dialog.locator(".memento-days-title small").last()).toHaveText("DAY 4");
    await dialog.locator(`[data-memento-date="${ledger(-3)}"]`).click();
    await expect(dialog.locator(".memento-days-title small").last()).toHaveText("DAY 1");
    await expect(dialog.getByText("No page yet")).toBeVisible();
    await expect(dialog.getByText("This chat had not started on this day.")).toBeVisible();
    await dialog.locator(`[data-memento-date="${ledger(-2)}"]`).click();
    await expect(dialog.locator('[data-memento-tile="classmate-2"]')).toContainText("No Memento");
    await expect(dialog.locator('[data-memento-tile="classmate-2"]')).toContainText("Missed this one");
    await dialog.locator(`[data-memento-date="${ledger(-1)}"]`).click();
    await expect(page.getByRole("dialog", { name: "Couldn't load Mementos" })).toBeVisible();
    await page.getByRole("button", { name: "OK", exact: true }).click();
    await expect(dialog.getByText("Page unavailable")).toBeVisible();
    await expect(dialog.getByText("Pull down to try loading this date again.")).toBeVisible();
});

test("the page closes with the room and keeps nothing for the next room or account", async ({ page }) => {
    await page.goto("/app/?demo=1&signin=1");
    await openRoom(page, "Noah Williams");
    await page.locator("[data-open-memento-gallery]").click();
    await expect(pageDialog(page).locator(".memento-days-tile")).toHaveCount(2);
    await page.keyboard.press("Escape");
    await expect(pageDialog(page)).toBeHidden();
    await expect(page.locator("[data-memento-gallery-dialog] *")).toHaveCount(0);
    await page.getByRole("button", { name: "Back to chats" }).click();
    await page.getByRole("button", { name: /Weekend Crew/ }).click();
    await page.locator("[data-open-memento-gallery]").click();
    await expect(pageDialog(page).locator(".memento-days-title small").first()).toHaveText("WEEKEND CREW");
    await expect(pageDialog(page).locator('[data-memento-tile="classmate-2"]')).toHaveCount(0);
    // Leaving the room (as sign-out does) closes the page and empties it.
    await page.evaluate(() => history.back());
    await expect(pageDialog(page)).toBeHidden();
    await expect(page.locator("[data-memento-gallery-dialog] *")).toHaveCount(0);
});

test("a session that ends in place while the viewer is open leaves no Memento on the page", async ({ page }) => {
    await page.goto("/app/?demo=1&signin=1");
    await openRoom(page, "Noah Williams");
    await page.locator("[data-open-memento-gallery]").click();
    await pageDialog(page).getByRole("button", { name: "Open Noah Williams's Memento full screen" }).click();
    const viewer = page.getByRole("dialog", { name: "Memento", exact: true });
    await expect(viewer).toBeVisible();
    await page.evaluate(() => window.dispatchEvent(new Event("valid:session-expired")));
    await expect(viewer).toHaveCount(0);
    await expect(pageDialog(page)).toBeHidden();
    await expect(page.locator("[data-memento-gallery-dialog] *")).toHaveCount(0);
    await expect(page.locator(".memento-days-viewer, .memento-days-tile")).toHaveCount(0);
    await expect(page.locator('img[src*="pencil-clipboard"], img[src*="lock.webp"]').filter({ visible: true })).toHaveCount(0);
});

for (const theme of ["light", "dark"]) {
    for (const [width, height] of [[320, 568], [390, 844]]) {
        test(`${theme} ${width}px: the page and viewer fit with 44px targets`, async ({ page }) => {
            await page.setViewportSize({ width, height });
            await page.emulateMedia({ colorScheme: theme });
            await page.goto("/app/?demo=1&signin=1");
            await openRoom(page, "Noah Williams");
            await page.locator("[data-open-memento-gallery]").click();
            const dialog = pageDialog(page);
            await expect(dialog.locator(".memento-days-tile")).toHaveCount(2);
            expect(await dialog.evaluate((node) => node.querySelector(".memento-days-scroll").scrollWidth <= node.clientWidth + 1)).toBe(true);
            for (const button of await dialog.locator(".memento-days-send, [data-close-memento-gallery]").all()) {
                const box = await button.boundingBox();
                expect(box.height).toBeGreaterThanOrEqual(44);
            }
            expect(await dialog.evaluate((node) => getComputedStyle(node.querySelector("[data-memento-date].selected")).backgroundColor !== getComputedStyle(node.querySelector("[data-memento-date]:not(.selected)")).backgroundColor)).toBe(true);
            await dialog.getByRole("button", { name: "Open Noah Williams's Memento full screen" }).click();
            const viewer = page.getByRole("dialog", { name: "Memento", exact: true });
            const send = await viewer.getByRole("button", { name: /Send a message/ }).boundingBox();
            expect(send.y + send.height).toBeLessThanOrEqual(height);
        });
    }
}
