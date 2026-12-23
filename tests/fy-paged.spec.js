import { expect, test } from "@playwright/test";
import { openForYouInbox } from "./fixtures/chat-accounts.js";
import { modulePath } from "./fixtures/app-modules.js";

const dm = page => page.locator(".fy-dm");
const requests = page => dm(page).locator("[data-folder=requests]");
const rows = page => dm(page).locator(".dm-row");

async function open(page, mode, colorScheme = "light") {
    await page.setViewportSize({ width: 320, height: 640 });
    await page.emulateMedia({ colorScheme, reducedMotion: "reduce" });
    await page.goto("/app/?demo=1&signin=1&recap=off&tab=chats&fychat=1");
    await page.evaluate(async path => {
        window.EventSource = class extends EventTarget {
            constructor() { super(); window.stream = this; }
            close() {}
        };
        (await import(path)).DemoAPI.prototype.chatEventsURL = () => "/stream";
    }, modulePath("demo-api.js"));
    await page.getByRole("button", { name: /^sign in$/i }).first().click();
    await expect(page.locator("[data-chat-accounts]")).toBeVisible();
    await page.evaluate(async ({ path, mode }) => {
        const gate = await import(path);
        const { api } = gate.forYouScreens(), request = api.request;
        const actor = (await gate.currentForYouSelection()).identity_id;
        const make = (i, state = "open") => ({ identity_id: actor, id: "room-" + i, peer_identity_id: "peer-" + i, state,
            peer_username: "peer" + i, last_message: "Hello " + i, unread_count: 0, can_send: true });
        window.pages = [];
        window.bump = (type = "for_you_chat_message") => {
            window.changed = true;
            for (let i = 0; i < 3; i++) stream.dispatchEvent(new MessageEvent("chat", {
                data: JSON.stringify({ type, identity_id: actor, for_you_chat_id: "room-31" }),
            }));
        };
        api.request = async (url, options) => {
            if (!url.includes("/for-you-chats?")) return request(url, options);
            const params = new URL(url, location.origin).searchParams;
            const folder = params.get("folder"), cursor = params.get("cursor");
            if (folder === "requests") return { chats: [make(5), make(6, "request_sent"),
                { ...make(7, "request_received"), identity_id: "foreign" }, make(8, "request_received")] };
            const requests = mode === "legacy" ? null : mode === "zero" ? { count: 0, unread: 0 } : { count: 3, unread: 1 };
            if (mode === "boundary") {
                pages.push(cursor);
                if (cursor === "second") return { chats: [make(3), make(4)], next_cursor: "third" };
                if (cursor === "shift" && window.offline) throw new Error("Offline");
                if (cursor === "shift") return { chats: [make(2), make(3)], next_cursor: "shifted-third" };
                if (cursor === "third") return { chats: [make(5)] };
                return window.changed
                    ? { chats: [make(0), make(1)], next_cursor: "shift", requests }
                    : { chats: [make(1), make(2)], next_cursor: "second", requests };
            }
            if (mode === "read") return { chats: [make(1)], requests: { count: 1, unread: 0 } };
            if (mode !== "paged") return { chats: [make(1), make(2)], requests };
            if (!params.has("limit")) pages.push(cursor);
            if (!cursor && window.offline) throw new Error("Offline");
            if (!cursor && window.shrunk) return { chats: [make(32)], requests };
            if (cursor) return { chats: [make(30), make(31), make(32)], requests };
            const chats = Array.from({ length: 30 }, (_, i) => make(i));
            if (window.changed) {
                requests.count = requests.unread = 0;
                chats[0] = { ...make(31), last_message: "New preview" };
                chats[1].last_message = "Updated preview";
            }
            return { chats, next_cursor: "older", requests };
        };
    }, { path: modulePath("for-you/profile-gate.js"), mode });
    await openForYouInbox(page);
    await expect(rows(page).first()).toBeVisible();
}

for (const mode of ["legacy", "zero"]) test("Requests is absent for " + mode + " counts", async ({ page }) => {
    await open(page, mode);
    await expect(requests(page)).toBeHidden({ timeout: 1100 });
});

for (const theme of ["light", "dark"]) test("Requests separates total and unread and filters the received folder in " + theme, async ({ page }, info) => {
    await open(page, "mixed", theme);
    await expect(requests(page)).toContainText("3 message requests", { timeout: 1100 });
    await expect(requests(page).getByRole("img", { name: "1 unread" })).toBeVisible();
    await page.screenshot({ path: info.outputPath("fy-paged-" + theme + ".png"), animations: "disabled", scale: "css" });
    await requests(page).click();
    await expect(rows(page)).toHaveCount(1);
    await expect(rows(page)).toContainText("@peer8");
    await expect(dm(page)).not.toContainText("@peer7");
});

test("a paged inbox refreshes on a burst without jumping or losing later rooms", async ({ page }) => {
    await open(page, "paged");
    await dm(page).getByRole("button", { name: "Show more" }).click();
    await expect(rows(page)).toHaveCount(33);
    const anchor = rows(page).filter({ hasText: "@peer26" });
    await anchor.evaluate(node => node.scrollIntoView({ block: "center" }));
    const y = (await anchor.boundingBox()).y;
    await page.evaluate(() => bump());
    await expect(rows(page).first()).toContainText("New preview", { timeout: 2000 });
    await expect(requests(page)).toBeHidden();
    await expect(rows(page).nth(1)).toContainText("Updated preview");
    await expect(rows(page).filter({ hasText: "@peer31" })).toHaveCount(1);
    await expect(rows(page).last()).toContainText("@peer32");
    await expect(dm(page).getByRole("button", { name: "Show more" })).toBeHidden();
    expect(Math.abs((await anchor.boundingBox()).y - y)).toBeLessThan(2);
    expect(await page.evaluate(() => pages.slice(-3))).toEqual([null, "older", null]);
});

test("a single, read request stays available without a badge", async ({ page }) => {
    await open(page, "read");
    await expect(requests(page)).toContainText("1 message request");
    await expect(requests(page)).toHaveAccessibleDescription("1 message request");
    await expect(requests(page).locator(".fy-unread-count")).toHaveCount(0);
});

test("retry refresh reads page one and a shortened inbox drops stale rows", async ({ page }) => {
    await open(page, "paged");
    await page.evaluate(() => { window.offline = true; bump("for_you_chat_deleted"); });
    await expect(dm(page).getByRole("button", { name: "Try again" })).toBeVisible();
    await page.evaluate(() => { window.offline = false; });
    await dm(page).getByRole("button", { name: "Try again" }).click();
    await expect(rows(page).first()).toContainText("New preview");
    await dm(page).getByRole("button", { name: "Show more" }).click();
    await expect(rows(page)).toHaveCount(32);
    await page.evaluate(() => { window.shrunk = true; bump(); });
    await expect(rows(page)).toHaveCount(1);
    await expect(rows(page)).toContainText("@peer32");
    expect(await page.evaluate(() => pages)).toEqual([null, null, null, "older", null]);
});

test("a new chat displaces the old page boundary without skipping a room", async ({ page }) => {
    await open(page, "boundary");
    const more = dm(page).getByRole("button", { name: "Show more" });
    await more.click();
    await expect(rows(page)).toHaveCount(4);
    await page.evaluate(() => bump());
    await expect(rows(page).first()).toContainText("@peer0");
    await expect(rows(page)).toHaveCount(5, { timeout: 1250 });
    await more.click();
    await expect(rows(page).locator(".dm-peer b")).toHaveText(["@peer0", "@peer1", "@peer2", "@peer3", "@peer4", "@peer5"]);
    expect(await page.evaluate(() => pages)).toEqual([null, "second", null, "shift", "third"]);
});

test("an unavailable page boundary never restores an unverified old preview", async ({ page }) => {
    await open(page, "boundary");
    const more = dm(page).getByRole("button", { name: "Show more" });
    await more.click();
    await expect(rows(page)).toHaveCount(4);
    await page.evaluate(() => { window.offline = true; bump(); });
    await expect(rows(page).locator(".dm-peer b")).toHaveText(["@peer0", "@peer1"]);
    await page.evaluate(() => { window.offline = false; });
    await more.click();
    await expect(rows(page).locator(".dm-peer b")).toHaveText(["@peer0", "@peer1", "@peer2", "@peer3"]);
    expect(await page.evaluate(() => pages)).toEqual([null, "second", null, "shift", "shift"]);
});

test("a promoted chat near the end clamps only to the new scroll limit", async ({ page }) => {
    await open(page, "paged");
    await dm(page).getByRole("button", { name: "Show more" }).click();
    await expect(rows(page)).toHaveCount(33);
    const anchor = rows(page).filter({ hasText: "@peer29" });
    await anchor.evaluate(node => node.scrollIntoView({ block: "center" }));
    const y = (await anchor.boundingBox()).y;
    await page.evaluate(() => bump());
    await expect(rows(page).first()).toContainText("New preview");
    const bottom = await dm(page).locator(".dm-scroll").evaluate(el => el.scrollHeight - el.clientHeight - el.scrollTop);
    expect(bottom).toBeLessThan(2);
    const shift = (await anchor.boundingBox()).y - y;
    expect(shift).toBeGreaterThanOrEqual(0);
    expect(shift).toBeLessThan((await anchor.boundingBox()).height);
});
