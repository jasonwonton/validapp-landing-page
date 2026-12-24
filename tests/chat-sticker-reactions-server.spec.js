import { readFileSync } from "node:fs";
import { expect, test } from "@playwright/test";

// Sticker reactions between the app's own API client and what the server
// answers: fixtures/chat-sticker-reactions-server.json, printed by its code.
const SERVER = JSON.parse(readFileSync(new URL("./fixtures/chat-sticker-reactions-server.json", import.meta.url), "utf8"));
const { chat, message, photo, video_processing, video_ready, reactions, library, reactors, refusals } = SERVER;
const ME = "00000001-0000-4000-8000-000000000000";
const STICKER = library.stickers[0].id;
const ROOM = `/users/${ME}/chats/${chat.chat.id}`;
const STORAGE = "https://9472d27fa2e1a3762bd91728bb7d9437.r2.cloudflarestorage.com";

test.use({ serviceWorkers: "block" });

const row = page => page.locator(`[data-message-id="${message.id}"]`);
const picker = page => row(page).locator(".chat-reaction-picker");
const cluster = page => row(page).locator(".chat-reaction-cluster");
const tile = page => picker(page).locator(`[data-reaction-sticker="${STICKER}"]`);
const stickers = page => cluster(page).locator("img, [data-sticker-picture]");
const refused = page => page.getByText("Couldn't update that reaction.", { exact: true });

/** `server.now` names the reactions the message has, `server.later` what a read
 *  of that message alone finds; `server.puts` is what was asked. */
async function open(page, options = {}) {
    const server = { now: "none", switch: true, saves: true, refusal: null, extra: {}, puts: [], reads: [], asked: [], pictures: [], ...options };
    const current = () => ({ ...message, ...server.extra, ...reactions[server.now] });
    await page.addInitScript(() => {
        window.EventSource = class {
            constructor(url) { this.url = url; this.readyState = 1; this.heard = {}; window.stream = this; }
            addEventListener(name, listener) { this.heard[name] = listener; }
            close() { this.readyState = 2; }
        };
    });
    await page.route(`${STORAGE}/**`, async route => {
        const request = route.request(), url = new URL(request.url());
        if (!url.pathname.includes("/stickers/")) return route.fulfill({ status: 403, body: "" });
        server.pictures.push({ id: url.pathname.split("/").at(-2), headers: await request.allHeaders() });
        await route.fulfill({ path: "assets/app/crown.webp", contentType: "image/webp", headers: { "access-control-allow-origin": request.headers().origin || "null" } });
    });
    await page.route("https://validappcdn.com/**", route => route.fulfill({ status: 404, body: "" }));
    await page.route("**/api/v1/**", async route => {
        const request = route.request(), url = new URL(request.url());
        const path = url.pathname.replace(/^\/api\/v1/, "");
        const json = (body, status = 200, headers = {}) => route.fulfill({ status, headers, json: body });
        server.asked.push(`${request.method()} ${path}`);
        if (path === "/auth/session") return json({ user: { id: ME } });
        if (path === "/config") return json({ enable_chats: true, enable_web_chats: true, chat_sticker_reactions_enabled: server.switch });
        if (path === `/users/${ME}`) return json({ id: ME, first_name: "Sam" });
        if (path === `/users/${ME}/profile`) return json({ user_id: ME, first_name: "Sam", last_name: "Lane", username: "sam.lane", aura_points: 0 });
        if (path === `/users/${ME}/classmates/status`) return json({ is_unlocked: true, lock_reasons: [], votes_cast: 0, required_votes: 0 });
        if (path === `/users/${ME}/feed` || path === `/users/${ME}/classmates`) return json([]);
        if (path === `/users/${ME}/chats`) return json({ items: [chat.chat] });
        if (path === `/users/${ME}/blocks/profiles`) return json([]);
        if (path === "/stickers") return json(library);
        if (path === ROOM) return json(chat);
        if (path === `${ROOM}/messages`) {
            server.reads.push(Object.fromEntries(url.searchParams));
            if (url.searchParams.get("limit") === "1" && server.later) Object.assign(server, server.later);
            return json({ items: [current()], next_before_sequence: null, latest_sequence: message.room_sequence });
        }
        if (path === `${ROOM}/messages/${message.id}/reactors`) return json(reactors);
        if (path === `${ROOM}/messages/${message.id}/reaction` && request.method() === "PUT") {
            const body = request.postDataJSON();
            server.puts.push({ body, query: url.search, type: request.headers()["content-type"] });
            if (server.refusal) return json(server.refusal.body, server.refusal.status, server.refusal.headers);
            server.now = body.reaction_type === null ? "none" : body.reaction_type === "fire" ? "my_fire" : body.sticker_id && server.saves ? "mine" : "heart";
            return json(current());
        }
        return json({ detail: "Not Found" }, 404);
    });
    await page.goto(`/app/?tab=chats&chat=${chat.chat.id}`);
    await expect(row(page)).toBeVisible();
    return server;
}
// The row offers a sticker once its picture is here.
async function hold(page, offered = true) {
    await expect(async () => {
        await page.keyboard.press("Escape");
        await row(page).locator("[data-message-menu]").evaluate(button => button.click());
        await expect(offered ? tile(page) : picker(page)).toBeVisible({ timeout: 700 });
    }).toPass({ timeout: 8000 });
}
const tell = (page, event) => page.evaluate(payload => window.stream.heard.chat({ data: JSON.stringify(payload), lastEventId: payload.id }), event);

test("a sticker is sent as the server takes it, shown from its answer, and taken off", async ({ page }) => {
    const server = await open(page);
    await hold(page);
    await tile(page).click();
    await expect(cluster(page).locator("img")).toHaveAttribute("src", /^blob:/);
    await expect(row(page).locator(".chat-reaction-count")).toHaveText("1");
    await expect.poll(() => server.now).toBe("mine");
    // Its picture is asked of storage without the account's cookie or token.
    expect(server.pictures[0].id).toBe(STICKER);
    expect(server.pictures[0].headers.cookie).toBeUndefined();
    expect(server.pictures[0].headers.authorization).toBeUndefined();

    await hold(page);
    await expect(tile(page)).toHaveAccessibleName("Remove your sticker");
    await tile(page).click();
    await expect(cluster(page)).toHaveCount(0);
    await expect.poll(() => server.now).toBe("none");
    const timezone = await page.evaluate(() => Intl.DateTimeFormat().resolvedOptions().timeZone);
    expect(server.puts).toEqual([
        { body: { reaction_type: "love", sticker_id: STICKER, timezone }, query: "", type: "application/json" },
        { body: { reaction_type: null, timezone }, query: "", type: "application/json" },
    ]);
    await expect(refused(page)).toHaveCount(0);
});

test("a friend's sticker arrives live, is named in who reacted, and leaves when it is taken off", async ({ page }) => {
    const server = await open(page);
    server.reads = [];
    server.now = "friend";
    await tell(page, SERVER.event);
    await expect(cluster(page).locator("img")).toHaveAttribute("src", /^blob:/);
    // The event names the message; that message alone is read again.
    expect(server.reads[0]).toMatchObject({ limit: "1", after_sequence: String(message.room_sequence - 1) });

    await row(page).locator("[data-view-reactions]").click();
    const people = page.locator("[data-chat-reactors-dialog] .chat-reactor-row");
    await expect(people).toHaveCount(2);
    await expect(people.nth(0)).toContainText("Robin Vale");
    await expect(people.nth(0).locator("b img")).toHaveAttribute("src", /^blob:/);
    await expect(people.nth(1).locator('b [data-mark="love"]')).toHaveText("❤️");
    await page.getByRole("button", { name: "Done", exact: true }).click();

    // Taken off from Admin: the same event id again, nobody named, and an
    // answer that leaves reaction_stickers out.
    expect(SERVER.event_from_admin.id).toBe(SERVER.event.id);
    server.now = "none";
    await tell(page, SERVER.event_from_admin);
    await expect(cluster(page)).toHaveCount(0);
});

test("switched off, only the six are offered and a sticker is the heart it was saved as", async ({ page }) => {
    const server = await open(page, { switch: false, now: "heart" });
    await expect(cluster(page)).toHaveText("❤️");
    await hold(page, false);
    await expect(picker(page).locator("button")).toHaveCount(6);
    expect(server.asked).not.toContain("GET /stickers");
});

test("switched off after this page read /config, a sticker becomes a heart without an error", async ({ page }) => {
    const server = await open(page, { saves: false });
    await hold(page);
    await tile(page).click();
    await expect.poll(() => server.now).toBe("heart");
    await expect(cluster(page)).toHaveText("❤️");
    await expect(stickers(page)).toHaveCount(0);
    await expect(refused(page)).toHaveCount(0);
});

for (const [name, refusal] of Object.entries(refusals)) test(`refused (${name}, ${refusal.status}): the reaction from before comes back`, async ({ page }) => {
    const server = await open(page, { now: "my_fire" });
    server.refusal = refusal;
    await hold(page);
    await tile(page).click();
    await expect(refused(page)).toBeVisible();
    await expect(cluster(page)).toHaveText("🔥");
    await expect(stickers(page)).toHaveCount(0);
    await expect(row(page).locator(".chat-reaction-count")).toHaveText("1");
    expect(server.puts).toHaveLength(1);
});

// Those reads put the whole answer over the message that was there.
for (const [name, before, after] of [
    ["a photo whose link ran out", photo, photo],
    ["a video that finished processing", video_processing, video_ready],
]) test(`${name} is read again without keeping a sticker that is gone`, async ({ page }) => {
    // The friend's sticker became a fire, and no live event said so yet.
    const server = await open(page, { extra: before, now: "friend", later: { now: "fire", extra: after } });
    await expect.poll(() => server.reads.some(read => read.limit === "1"), { timeout: 8000 }).toBe(true);
    await expect(cluster(page)).toHaveText("🔥");
    await expect(stickers(page)).toHaveCount(0);
});
