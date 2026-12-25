// The race game in the web app: its screens, a friend's race from a chat and back, a live room, sharing, and what its
// locked frame can't have. The game's file is the real one; our server is a stand-in with made-up people.
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { expect, test } from "@playwright/test";
import { ARRIVED, FRIENDS, MAPS, RELEASE, ROOM, SLIP, kept, openApp, play, race, ready, taps } from "./fixtures/race/app.js";

test.use({ serviceWorkers: "block" });
test.setTimeout(60_000);

const said = (page) => page.evaluate(() => window.race);
const text = (game, selector) => game.locator(selector).first().textContent();
const over = (screen) => expect(screen.locator("[data-score]")).toHaveText(/^Score: \d{3}$/);
const link = (id) => `https://validapp.lol/race/${id}`;
/** Someone's slip, as our server tells its own player (`yours`) or anyone else about it. */
const slip = (more = {}) => ({ map: 2, slip: { id: ARRIVED, own: false, yours: true, late: 36, blame: 7, from: kept(2, "Maya", 1, 29), to: { face: 5, name: "Zoe" }, ...more } });

async function chat(page, person = /Noah Williams/) {
    await page.getByRole("button", { name: "Chats", exact: true }).click();
    await page.getByRole("button", { name: person }).first().click();
}
async function inChat(page, url) {
    await page.locator(".chat-composer textarea").fill(url);
    await page.getByRole("button", { name: "Send message", exact: true }).click();
    const card = page.locator(`.chat-bubble a[href="${url}"]`).first();
    await expect(card).toBeVisible();
    return card;
}

test("solo: a round is saved, Play again starts another, and Back leaves nothing running", async ({ page }) => {
    await openApp(page);
    const { screen, game } = await play(page);
    expect(await game.locator("#start .launch .action:visible").allTextContents()).toEqual(["Race"]);
    await race(game, 1, 29);
    await over(screen);
    await expect(screen.locator("[data-big]")).toHaveText("Play again");
    await screen.locator("[data-big]").click();
    await race(game, 1, 29);
    await over(screen);
    const { finished, runs, asks } = await said(page);
    expect([finished.length, runs, asks]).toEqual([2, 2, []]);
    expect(finished[0].run).toMatchObject({ map: 1 });
    await screen.getByRole("button", { name: "Leaderboard" }).click();
    await expect(screen).toHaveCount(0);
    await expect(page.locator("iframe")).toHaveCount(0);
    await expect(page.getByRole("dialog", { name: "Game of the Week" })).toContainText("Your best");
});

test("a friend you beat gets the slip in three taps", async ({ page }) => {
    await openApp(page, { live: true, home: FRIENDS });
    const { screen, game } = await play(page);
    expect(await game.locator("#start .launch .action:visible").allTextContents()).toEqual(["Race friends", "Race", "Race live"]);
    await race(game, 2, 29);
    expect(await text(game, ".verdict")).toBe("You beat Noah!");
    await over(screen);
    await expect(screen.locator("[data-quiet]:visible")).toHaveText(["Leaderboard", "Play again"]);
    await expect(screen.locator("[data-faces] img")).toHaveCount(1);
    await screen.getByRole("button", { name: "Send Noah the slip" }).click(); // 1
    const sheet = page.getByRole("dialog", { name: "Invite" });
    await expect(sheet.locator("[data-fy-app], [data-fy-copy]")).toHaveCount(0);
    await sheet.getByRole("button", { name: /Noah/ }).first().click(); // 2
    await sheet.locator("[data-fy-send]").click(); // 3
    await expect(sheet).toHaveCount(0);
    const { sent } = await said(page);
    expect(sent.map(({ body }) => body)).toEqual([link(SLIP)]);
    await expect(screen).toBeVisible();
});

test("a saved round shows the time our server says, and saves the number", async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 640 });
    await openApp(page, { time: "0:29.0" });
    const { screen, game } = await play(page);
    await race(game, 1, 29);
    await expect(screen.locator("[data-score]")).toHaveText("Score: 0:29.0");
    expect(await screen.locator("[data-score]").evaluate((line) => line.scrollWidth - line.clientWidth)).toBeLessThanOrEqual(1);
    expect(Math.abs((await said(page)).finished[0].score - 710)).toBeLessThan(3);
    await screen.locator("[data-big]").click();
    await expect(screen.locator("[data-score]")).toBeHidden();
});

test("the chat with whoever you beat comes first and ticked, and the game never hears of it", async ({ page }) => {
    await openApp(page, { live: true, home: FRIENDS });
    const { screen, game } = await play(page);
    await race(game, 2, 29);
    await over(screen);
    const send = screen.getByRole("button", { name: "Send Noah the slip" }), sheet = page.getByRole("dialog", { name: "Invite" });
    // Any chat but the first shows that it was moved.
    await send.click();
    const last = sheet.locator("[data-fy-chat]").last(), chat = await last.getAttribute("data-fy-chat"), name = await last.locator(".fy-share-chat-name").textContent();
    await sheet.getByRole("button", { name: "Close" }).click();
    await expect(sheet).toHaveCount(0);
    await page.evaluate((id) => { window.race.said.chat = id; }, chat);
    await screen.locator("[data-quiet=again]").click();
    await race(game, 2, 29);
    await over(screen);
    await send.click();
    await expect(sheet.locator("[data-fy-chat]").first()).toHaveAttribute("aria-label", new RegExp(`^${name}.*, selected$`));
    await sheet.locator("[data-fy-send]").click();
    await expect(sheet).toHaveCount(0);
    const { sent, asks } = await said(page);
    expect(sent.map(({ chat, body }) => [chat, body])).toEqual([[chat, link(SLIP)]]);
    expect(asks.filter(({ op }) => op === "open").map(({ chat }) => chat)).toEqual([true, true]);
    expect((await game.evaluate(() => window.heard)).join()).not.toContain(chat);
});

test("any race can go to a friend, and to other apps once any browser can open its link", async ({ page }) => {
    await openApp(page, { live: true, home: { ...FRIENDS, links: true }, page: true });
    const { screen, game } = await play(page);
    await race(game, 2, 45);
    await over(screen);
    await screen.getByRole("button", { name: "Race a friend" }).click();
    const sheet = page.getByRole("dialog", { name: "Invite" });
    await sheet.getByRole("button", { name: "Messages", exact: true }).scrollIntoViewIfNeeded();
    await sheet.getByRole("button", { name: "Snapchat", exact: true }).click();
    await expect.poll(async () => (await said(page)).shared.length).toBe(1);
    // The link, and no words of ours.
    expect((await said(page)).shared[0]).toMatchObject({ text: "", url: link(SLIP), files: [] });
});

test("a server from before the chat was asked for still makes the slip", async ({ page }) => {
    await openApp(page, { live: true, home: FRIENDS, before: true });
    const { screen, game } = await play(page);
    await race(game, 2, 29);
    await over(screen);
    await screen.getByRole("button", { name: "Send Noah the slip" }).click();
    await expect(page.getByRole("dialog", { name: "Invite" })).toBeVisible();
    expect((await said(page)).asks.filter(({ op }) => op === "open").map(({ chat }) => chat)).toEqual([true, undefined]);
});

test("a slip in a chat: one tap to the slip, one more to race back, and the slip back is two", async ({ page }) => {
    await openApp(page, { live: true, home: FRIENDS, links: { [ARRIVED]: slip() },
        card: { kind: "race", available: true, title: "You're late by 0.6 seconds", subtitle: null, action: "Race back", image_url: "/assets/app/rocket.webp", image_style: "photo", emoji: "🏁" } });
    await chat(page);
    const card = await inChat(page, link(ARRIVED));
    await expect(card).toContainText("You're late by 0.6 seconds");
    await expect(card.locator(".chat-card-pill")).toHaveText("Race back");
    await card.click(); // 1
    const { screen, game } = await ready(page);
    await expect(game.locator("#slip.on .sender-name")).toHaveText("Maya");
    await expect(game.locator("#slip .slip-name")).toHaveText("Zoe");
    await race(game, 2, 26);
    expect(await text(game, ".verdict")).toBe("You beat Maya!");
    await over(screen);
    await screen.getByRole("button", { name: "Send Maya the slip" }).click(); // 1
    const sheet = page.getByRole("dialog", { name: "Invite" });
    await expect(sheet.getByRole("button", { name: /Noah.*selected/ })).toBeVisible();
    await sheet.locator("[data-fy-send]").click(); // 2
    await expect(sheet).toHaveCount(0);
    expect((await said(page)).sent.map(({ body }) => body)).toEqual([link(ARRIVED), link(SLIP)]);
});

test("losing to the slip's sender: Race back starts it again at once", async ({ page }) => {
    await openApp(page, { live: true, home: FRIENDS, links: { [ARRIVED]: slip() } });
    await chat(page);
    await (await inChat(page, link(ARRIVED))).click();
    const { screen, game } = await ready(page);
    await race(game, 2, 33);
    expect(await text(game, ".verdict")).toBe("Maya beat you");
    await over(screen);
    await screen.getByRole("button", { name: "Race back" }).click();
    await race(game, 2, 26, null);
    expect(await text(game, ".verdict")).toBe("You beat Maya!");
});

test("a live room: the app holds the line, and the game never learns where it goes", async ({ page }) => {
    let line; const heard = [];
    await page.routeWebSocket(/live\.validappcdn\.com/, (socket) => { line = socket; socket.onMessage((message) => heard.push(message)); });
    const me = { face: 4, head: "own" }, maya = { face: 1, head: "head-Maya" };
    await openApp(page, { live: true, home: FRIENDS, racers: [me, { ...maya, name: "Maya" }], links: { [ROOM]: { map: 2, room: true, who: [{ head: "head-Maya", name: "Maya" }] } } });
    const { screen, game } = await play(page);
    await game.locator("#start [data-action=friends]").click();
    // The room is there, and the chats to send it to.
    const sheet = page.getByRole("dialog", { name: "Invite" });
    await sheet.getByRole("button", { name: /Noah/ }).first().click();
    await sheet.locator("[data-fy-send]").click();
    await expect(sheet).toHaveCount(0);
    expect((await said(page)).sent.map(({ body }) => body)).toEqual([link(ROOM)]);
    await expect.poll(() => Boolean(line)).toBe(true);
    const tell = (message) => line.send(JSON.stringify(message));
    tell({ phase: "waiting", here: [me, maya], side: 0, remaining: 200_000, solo: 30_000 });
    await expect(game.locator(".places .who")).toHaveText(["Zoe", "Maya"]);
    await expect.poll(() => heard.some((message) => message.includes('"here"'))).toBe(true);
    const told = (await game.evaluate(() => window.heard)).join();
    expect(told).not.toContain("a-made-up-pass");
    expect(told).not.toContain("live.validappcdn.com");
    expect(told).not.toContain("profile-pictures");
    // Leaving hangs up.
    let closed = false; line.onClose(() => { closed = true; });
    await screen.getByRole("button", { name: "Back" }).click();
    await expect.poll(() => closed).toBe(true);
});

test("a live race from the start to the next one: nobody can pause it, your taps go out, and the same room opens again", async ({ page }) => {
    test.setTimeout(120_000);
    const lines = [], heard = [];
    await page.routeWebSocket(/live\.validappcdn\.com/, (socket) => { lines.push(socket); socket.onMessage((message) => heard.push(JSON.parse(message))); });
    const me = { face: 4, head: "own" }, maya = { face: 1, head: "head-Maya" }, here = [me, maya];
    await openApp(page, { live: true, home: FRIENDS, racers: [me, { ...maya, name: "Maya" }], links: { [ROOM]: { map: 2, room: true, who: [{ head: "head-Maya", name: "Maya" }] } } });
    await chat(page);
    await (await inChat(page, link(ROOM))).click();
    const { screen, game } = await ready(page);
    await expect.poll(() => lines.length).toBe(1);
    const tell = (message) => lines.at(-1).send(JSON.stringify(message));
    tell({ phase: "waiting", here, side: 0, remaining: 200_000, solo: 30_000 });
    await expect(game.locator(".places .who")).toHaveText(["Zoe", "Maya"]);
    await taps(game, 2, 27);
    // A live race keeps the room's own time, so this one is run in full.
    const dealt = Date.now(), LEAD = 1500;
    const view = () => tell({ phase: "race", here, side: 0, bots: [null, null], map: 2, version: MAPS[2].version, start: LEAD, now: Date.now() - dealt, remaining: 1000, acts: ["", ""], upto: [0, 0], ends: [null, null], away: [false, false] });
    view(); const room = setInterval(view, 500);
    await expect(screen.getByRole("button", { name: "Pause game" })).toBeDisabled();
    await expect(game.locator("#result.on, #oops.on")).toBeVisible({ timeout: 80_000 });
    clearInterval(room);
    expect(heard.some(({ acts }) => acts)).toBe(true);
    tell({ phase: "result", side: 0, ends: [1660, 1700] });
    await over(screen);
    await expect(screen.getByRole("button", { name: "Pause game" })).toBeDisabled();
    await screen.locator("[data-big]").click();
    await expect.poll(() => lines.length).toBe(2);
    expect((await said(page)).asks.filter(({ op }) => op).at(-1)).toMatchObject({ invite: ROOM });
});

test("a live race's card in a chat: one tap, and you're on the starting line with them", async ({ page }) => {
    let line;
    await page.routeWebSocket(/live\.validappcdn\.com/, (socket) => { line = socket; });
    const me = { face: 4, head: "own" }, maya = { face: 1, head: "head-Maya" };
    await openApp(page, { live: true, home: FRIENDS, racers: [{ ...maya, name: "Maya" }, me], links: { [ROOM]: { map: 2, room: true, who: [{ head: "head-Maya", name: "Maya" }] } } });
    await chat(page);
    await (await inChat(page, link(ROOM))).click(); // 1
    const { screen, game } = await ready(page);
    await expect.poll(() => Boolean(line)).toBe(true);
    line.send(JSON.stringify({ phase: "waiting", here: [maya, me], side: 1, remaining: 200_000, solo: 30_000 }));
    await expect(game.locator(".places .who")).toHaveText(["Maya", "Zoe"]);
    // Back: the game's home, then the same chat.
    await screen.getByRole("button", { name: "Back" }).click();
    await page.getByRole("dialog", { name: "Game of the Week" }).getByRole("button", { name: "Done" }).click();
    await expect(page.locator(".chat-composer textarea")).toBeVisible();
});

for (const [why, code, words] of [["it's over", 4004, "This race is over"], ["the line is refused", 1011, "Couldn't connect"]]) test(`a room that can't be reached says so in the game: ${why}`, async ({ page }) => {
    await page.routeWebSocket(/live\.validappcdn\.com/, (socket) => socket.close({ code }));
    await openApp(page, { live: true, home: FRIENDS, links: { [ROOM]: { map: 2, room: true } } });
    await chat(page);
    await (await inChat(page, link(ROOM))).click();
    const { game } = await ready(page);
    await expect(game.locator("#oops.on h1")).toHaveText(words, { timeout: 40_000 });
    await expect(game.locator("#oops.on .action")).toBeVisible();
});

test("Race live with no line to be had is a race with the computer", async ({ page }) => {
    await page.routeWebSocket(/live\.validappcdn\.com/, (socket) => socket.close({ code: 1011 }));
    await openApp(page, { live: true, home: FRIENDS });
    const { game } = await play(page);
    await game.locator("#start [data-action=live]").click();
    await expect.poll(() => game.evaluate(() => window.lateBell.scene.phase), { timeout: 40_000 }).toBe("run");
});

test.describe("whose name and face show", () => {
    const requests = (page) => said(page).then(({ asks }) => asks.filter(({ path }) => path === "/late-bell/heads").flatMap(({ heads }) => heads));
    const everything = async (page, game) => [await page.locator("dialog.race-game").innerText(), await game.evaluate(() => document.body.innerText), ...(await game.evaluate(() => window.heard)).filter((told) => !told.includes('"do":"open"'))].join("\n").replace(/data:[^"\\]+|\\?"inputs\\?":\\?"[^"\\]+/g, "");

    test("friends our server names: their photo comes through our own server", async ({ page }) => {
        const seen = await openApp(page, { live: true, home: FRIENDS });
        await play(page);
        await expect.poll(async () => [...new Set(await requests(page))].sort()).toEqual(["head-Ava", "head-Maya", "head-Noah"]);
        await expect.poll(() => seen.filter((path) => path.includes("head-")).length).toBe(3);
    });
    test("someone they may not see comes without a name or a photo: nothing is asked and nothing says so", async ({ page }) => {
        // A block, an account that's gone, an under-13, and a classmate who asked not to be shown all arrive like this.
        const stranger = { ...kept(2, "", 2, 30), name: undefined, head: undefined, seal: "seal-x" };
        await openApp(page, { live: true, home: { ...FRIENDS, runs: { 2: [stranger] } } });
        const { screen, game } = await play(page);
        await race(game, 2, 29);
        await over(screen);
        expect(await requests(page)).toEqual([]);
        expect(await everything(page, game)).not.toMatch(/Noah|Maya|Ava|undefined/);
    });
    test("a photo our server no longer gives stays a drawn runner", async ({ page }) => {
        const seen = await openApp(page, { live: true, home: FRIENDS, heads: ["head-Maya"] });
        const { game } = await play(page);
        await expect.poll(async () => (await requests(page)).length).toBeGreaterThan(0);
        await expect.poll(() => seen.filter((path) => path.includes("head-")).length).toBe(1);
        expect((await game.evaluate(() => window.heard)).filter((told) => told.includes('"heads"')).join()).not.toMatch(/head-(Noah|Ava)/);
    });
    test("a stranger in a live room is a runner without a name", async ({ page }) => {
        let line;
        await page.routeWebSocket(/live\.validappcdn\.com/, (socket) => { line = socket; });
        await openApp(page, { live: true, home: FRIENDS, heads: [], racers: [{ face: 4 }, { face: 2 }] });
        const { game } = await play(page);
        await game.locator("#start [data-action=live]").click();
        await expect.poll(() => Boolean(line)).toBe(true);
        line.send(JSON.stringify({ phase: "waiting", here: [{ face: 4, head: "own" }, { face: 2, head: "someone-else" }], side: 0, remaining: 9000 }));
        await expect(game.locator(".places")).toBeVisible();
        await expect(game.locator(".places .who:visible")).toHaveCount(0);
    });
    test("somebody else's slip in a group says nothing about whose it is", async ({ page }) => {
        await openApp(page, { live: true, home: FRIENDS, links: { [ARRIVED]: slip({ yours: false, to: { face: 5 } }) } });
        await chat(page);
        await (await inChat(page, link(ARRIVED))).click();
        const { game } = await ready(page);
        await expect(game.locator("#slip.on .slip-name")).toHaveText("");
        await expect(game.locator("#slip .action")).toHaveText("Race");
    });
    test("with racing friends off, the page is the plain game and our server is asked nothing", async ({ page }) => {
        await openApp(page, { home: FRIENDS });
        const { screen, game } = await play(page);
        await race(game, 2, 29);
        await over(screen);
        expect((await said(page)).asks).toEqual([]);
        expect(await everything(page, game)).not.toMatch(/Noah|Maya|Ava/);
    });
    test("the picture that leaves Valid shows nobody else, and never says MY SCORE", async ({ page }) => {
        await page.addInitScript(() => { window.drawn = []; const write = CanvasRenderingContext2D.prototype.fillText; CanvasRenderingContext2D.prototype.fillText = function (words, ...rest) { window.drawn.push(words); return write.call(this, words, ...rest); }; });
        await openApp(page, { live: true, home: { ...FRIENDS, links: true }, page: true });
        const { screen, game } = await play(page);
        await race(game, 2, 29);
        await over(screen);
        await game.evaluate(() => { window.drawn.length = 0; });
        await page.evaluate(() => { window.drawn.length = 0; });
        await screen.getByRole("button", { name: "Share on Snapchat" }).click();
        await expect.poll(async () => (await said(page)).shared.length).toBe(1);
        const [{ files, text: words }] = (await said(page)).shared;
        expect(words).toBe(link(SLIP));
        expect(files.map(({ type, size }) => [type, size])).toEqual([["image/png", [1080, 1920]]]);
        const drawn = (await game.evaluate(() => window.drawn)).join(" ");
        expect(drawn).toContain("seconds");
        // The badge is ours, with the player's own name, so the game leaves out its own.
        expect(drawn).not.toMatch(/Noah|Maya|Ava|MY SCORE|validapp/i);
        expect(new Set(await page.evaluate(() => window.drawn))).toEqual(new Set(["@jules", "validapp.lol"]));
    });
});

test("the version before this one still plays, for whoever our server gives it to", async ({ page }) => {
    const [, { sha256, byte_size }] = JSON.parse(readFileSync(new URL("../scripts/weekly-game/race-copies.json", import.meta.url), "utf8"));
    await openApp(page, { live: true, release: { score_validator: "self-reported-v1", bundle: { ...RELEASE.bundle, sha256, byte_size } } });
    const { screen, game } = await play(page);
    await race(game, 1, 29);
    await over(screen);
    await expect(screen.locator("[data-score]")).toHaveText(/^Score: \d+$/);
});

test("shared without a page behind the link: the picture goes alone", async ({ page }) => {
    await openApp(page, { live: true, home: FRIENDS });
    const { screen, game } = await play(page);
    await race(game, 2, 29);
    await over(screen);
    await screen.getByRole("button", { name: "Share score to TikTok" }).click();
    await expect.poll(async () => (await said(page)).shared.length).toBe(1);
    expect((await said(page)).shared[0]).toMatchObject({ text: "", files: [{ type: "image/png" }] });
});

test("the game's frame has no sign-in, storage, network or way out", async ({ page }) => {
    await openApp(page, { live: true, home: FRIENDS });
    const { game } = await play(page);
    await expect(page.locator(".race-frame iframe")).toHaveAttribute("sandbox", "allow-scripts");
    const inside = await game.evaluate(async () => {
        const fails = async (what) => { try { await what(); return false; } catch { return true; } };
        return { origin: self.origin, storage: await fails(() => localStorage.length), cookie: await fails(() => document.cookie), parent: await fails(() => parent.document.body),
            fetch: await fails(() => fetch("https://validapp.lol/")), socket: await new Promise((done) => { try { const line = new WebSocket("wss://live.validappcdn.com/"); line.onopen = () => done(false); line.onerror = () => done(true); } catch { done(true); } }) };
    });
    expect(inside).toEqual({ origin: "null", storage: true, cookie: true, parent: true, fetch: true, socket: true });
    // Opened by itself it has our site's origin, and then it runs nothing.
    const alone = await page.context().newPage();
    await alone.goto(new URL(game.url()).pathname);
    expect(await alone.evaluate(() => [typeof window.webkit?.messageHandlers, document.scripts.length])).toEqual(["undefined", 1]);
});

test("a file that isn't the one our server named never runs, and Retry gets the right one", async ({ page }) => {
    await openApp(page);
    let broken = true;
    await page.route(`**/packages/${RELEASE.bundle.sha256}.six7game.json`, async (route) => {
        if (!broken) return route.continue();
        const response = await route.fetch();
        return route.fulfill({ response, body: (await response.text()).replace("Late", "Lat3") });
    });
    await page.locator("[data-weekly-game-tile], [data-weekly-game-open]").first().click();
    await page.getByRole("dialog", { name: "Game of the Week" }).getByRole("button", { name: "Play", exact: true }).click();
    const screen = page.locator("dialog.race-game");
    await expect(screen.getByRole("alert")).toContainText("Couldn’t download this game. Check your connection and retry.");
    await expect(page.locator(".race-frame iframe")).toHaveCount(0);
    broken = false;
    await screen.getByRole("button", { name: "Retry" }).click();
    await ready(page);
});

test("a score that couldn't be saved can be saved again", async ({ page }) => {
    await openApp(page, { saveFails: true });
    const { screen, game } = await play(page);
    await race(game, 1, 29);
    await expect(screen.locator("[data-score]")).toHaveText("Score not saved yet");
    await expect(screen).toContainText("Couldn’t save your score. Check your connection and retry.");
    await page.evaluate(() => { window.race.said.saveFails = false; });
    await screen.getByRole("button", { name: "Retry saving score" }).click();
    await over(screen);
});

test.describe("a browser that can't run it says so, and Retry or Back still work", () => {
    const start = async (page) => {
        await openApp(page);
        await page.locator("[data-weekly-game-tile], [data-weekly-game-open]").first().click();
        await page.getByRole("dialog", { name: "Game of the Week" }).getByRole("button", { name: "Play", exact: true }).click();
        return page.locator("dialog.race-game");
    };
    const inFrame = (page, change) => page.addInitScript(`if (self !== parent) { ${change} }`);

    test("nothing to draw on", async ({ page }) => {
        await inFrame(page, "HTMLCanvasElement.prototype.getContext = () => null;");
        const screen = await start(page);
        await expect(screen.getByRole("alert")).toContainText("Please retry.", { timeout: 25_000 });
        await screen.getByRole("button", { name: "Back to leaderboard" }).click();
        await expect(page.getByRole("dialog", { name: "Game of the Week" })).toContainText("Your best");
    });
    test("no 3D drawing: it still plays", async ({ page }) => {
        await inFrame(page, "const get = HTMLCanvasElement.prototype.getContext; HTMLCanvasElement.prototype.getContext = function (kind, ...rest) { return /webgl/.test(kind) ? null : get.call(this, kind, ...rest); };");
        const screen = await start(page);
        const { game } = await ready(page);
        await race(game, 1, 29);
        await over(screen);
    });
    test("a game that never answers", async ({ page }) => {
        await inFrame(page, "const make = URL.createObjectURL; URL.createObjectURL = (blob) => make(blob.type === 'text/javascript' ? new Blob([''], { type: blob.type }) : blob);");
        const screen = await start(page);
        await expect(screen.getByRole("alert")).toContainText("This game didn’t finish loading. Please retry.", { timeout: 25_000 });
        await expect(screen.getByRole("button", { name: "Retry" })).toBeEnabled();
    });
});

test.describe("a file this website has no copy of", () => {
    // The same game with a space after it: another file, with another fingerprint.
    const file = Buffer.concat([readFileSync(new URL(`../assets/weekly-game/packages/${RELEASE.bundle.sha256}.six7game.json`, import.meta.url)), Buffer.from(" ")]);
    const sha256 = createHash("sha256").update(file).digest("hex");
    const release = (id = RELEASE.game_id, folder = "", more = {}) => ({ game_id: id, bundle: { url: `https://validappcdn.com/games/${folder}${id}-${sha256}.six7game.json`, sha256, byte_size: file.length }, ...more });
    /** Our file server, with or without the header that lets a page read a game. Without it a page only sees that it failed. */
    const files = async (page, open) => {
        const asked = [];
        await page.route("https://validappcdn.com/games/**", (route) => {
            asked.push(route.request().method());
            return open ? route.fulfill({ body: file, contentType: "application/json", headers: { "Access-Control-Allow-Origin": "*" } }) : route.abort();
        });
        return asked;
    };
    const home = async (page) => {
        await page.locator("[data-weekly-game-tile], [data-weekly-game-open]").first().click();
        return page.getByRole("dialog", { name: "Game of the Week" });
    };
    const onlyInTheApp = async (screen) => {
        await expect(screen).toContainText("This week’s game is only in the Valid iPhone app for now.");
        await expect(screen.locator("[data-play]")).toBeHidden();
    };

    test("says where to play, with no way to an empty screen", async ({ page }) => {
        await openApp(page, { release: release() });
        const asked = await files(page, false);
        await onlyInTheApp(await home(page));
        expect(asked).toEqual(["HEAD"]);
    });
    for (const [what, given] of [["a new version", release()], ["another tap game of ours", release("hall-dash", "", { title: "Hall Dash", score_validator: "self-reported-v1" })]])
        test(`${what} plays without a new website, once our file server lets a page read it`, async ({ page }) => {
            await openApp(page, { release: given });
            const asked = await files(page, true);
            await (await home(page)).getByRole("button", { name: "Play", exact: true }).click();
            const { screen, game } = await ready(page);
            await race(game, 1, 29);
            await over(screen);
            expect(asked).toEqual(["HEAD", "GET"]);
        });
    test("another live game of ours talks to our server at its own address, and shares what it drew", async ({ page }) => {
        await openApp(page, { live: true, home: FRIENDS, release: release("hall-dash", "", { title: "Hall Dash" }) });
        await files(page, true);
        await (await home(page)).getByRole("button", { name: "Play", exact: true }).click();
        const { screen, game } = await ready(page);
        await race(game, 2, 29);
        await over(screen);
        await screen.getByRole("button", { name: "Share score to TikTok" }).click();
        await expect.poll(async () => (await said(page)).shared.length).toBe(1);
        const { asks, shared } = await said(page);
        expect(shared[0]).toMatchObject({ title: "Hall Dash", text: "", files: [{ name: "hall-dash.png" }] });
        expect(new Set(asks.map(({ path }) => path))).toEqual(new Set(["/hall-dash/live", "/hall-dash/heads"]));
    });
    test("a game that draws no picture gets the plain one", async ({ page }) => {
        const script = `const tell = (message) => window.webkit.messageHandlers.six7Game.postMessage({ protocol: 1, session: window.asked || "", ...message });
            window.Six7Game = { start: (options) => { window.asked = options.session; tell({ type: "loaded" }); window.onpointerdown = () => tell({ type: "complete", evidence: { score: 123, frames: 60 } }); } }; tell({ type: "ready" });`;
        const plain = Buffer.from(JSON.stringify({ ...JSON.parse(file), script, style: "", assets: {} })), its = createHash("sha256").update(plain).digest("hex");
        await page.addInitScript(() => { window.drawn = []; const write = CanvasRenderingContext2D.prototype.fillText; CanvasRenderingContext2D.prototype.fillText = function (words, ...rest) { window.drawn.push(words); return write.call(this, words, ...rest); }; });
        await openApp(page, { release: { ...release("hall-dash", "", { title: "Hall Dash", score_validator: "self-reported-v1", max_score: 5000 }), bundle: { url: `https://validappcdn.com/games/hall-dash-${its}.six7game.json`, sha256: its, byte_size: plain.length } } });
        await page.route("https://validappcdn.com/games/**", (route) => route.fulfill({ body: plain, contentType: "application/json", headers: { "Access-Control-Allow-Origin": "*" } }));
        await (await home(page)).getByRole("button", { name: "Play", exact: true }).click();
        const { screen } = await ready(page);
        await screen.locator(".race-stage").click();
        await over(screen);
        await page.evaluate(() => { window.drawn.length = 0; });
        await screen.getByRole("button", { name: "Share score to TikTok" }).click();
        await expect.poll(async () => (await said(page)).shared.length).toBe(1);
        expect((await said(page)).shared[0].files.map(({ name, type, size }) => [name, type, size])).toEqual([["hall-dash.png", "image/png", [1080, 1920]]]);
        expect(await page.evaluate(() => window.drawn)).toEqual(["Hall Dash", "MY SCORE", "123", "YOUR TURN.", "@jules", "validapp.lol"]);
    });
    const elsewhere = { bundle: { ...release().bundle, url: release().bundle.url.replace("validappcdn.com", "files.example") } };
    for (const [what, given] of [["another maker's game", release("studio-abc")], ["a file in the makers' folder", release("late-bell", "challenges/")],
        ["a file under another game's name", { ...release("hall-dash"), game_id: "late-bell" }], ["a file from somewhere else", elsewhere], ["a game without a score", release("late-bell", "", { max_score: null, score_validator: "unranked-v1" })]])
        test(`${what} can't come this way, even then`, async ({ page }) => {
            await openApp(page, { release: given });
            const asked = await files(page, true);
            await onlyInTheApp(await home(page));
            expect(asked.filter((method) => method === "GET")).toEqual([]);
        });
});

test("only a page of this website can run anything in the locked frame", async ({ page, baseURL }) => {
    const { HOST } = await import("../app/race/files.js"), frame = new URL(HOST, baseURL).href;
    const embed = async (from) => {
        await page.goto(from);
        return page.evaluate((src) => new Promise((done) => {
            const heard = [], inside = document.createElement("iframe");
            inside.sandbox = "allow-scripts"; inside.src = `${src}#token`;
            addEventListener("message", ({ data }) => {
                heard.push(data.host || data.game);
                if (data.host === "ready") { inside.contentWindow.postMessage({ bridge: "valid-race", token: "token", do: "open", script: "webkit.messageHandlers.six7Game.postMessage(Object.getOwnPropertyNames(self).filter(name=>/RTC|WebTransport/.test(name)).join()||'ran')", style: "", assets: {} }, "*"); setTimeout(done, 1500, heard); }
            });
            document.body.append(inside); setTimeout(done, 5000, heard);
        }), frame);
    };
    // The same plain file under this machine's other name is another site to the browser.
    const here = new URL("/robots.txt", baseURL), there = new URL(here);
    there.hostname = here.hostname === "localhost" ? "127.0.0.1" : "localhost";
    expect(await embed(here.href)).toEqual(["ready", "ran"]);
    expect(await embed(there.href)).toEqual(["ready"]);
});

test.describe("a second live game", () => {
    const HALL = { ...RELEASE, id: "c".repeat(64), game_id: "hall-dash", title: "Hall Dash" }, theirs = `${link(ARRIVED)}?game=hall-dash`;

    test("its links say whose they are, and one from a chat opens that game", async ({ page }) => {
        await openApp(page, { live: true, home: { ...FRIENDS, links: true }, also: [HALL], page: true, links: { [ARRIVED]: slip() } });
        await chat(page);
        await (await inChat(page, theirs)).click();
        const { screen, game } = await ready(page);
        await expect(screen).toContainText("Hall Dash");
        await race(game, 2, 26);
        await over(screen);
        await screen.getByRole("button", { name: "Send Maya the slip" }).click();
        const sheet = page.getByRole("dialog", { name: "Invite" });
        await sheet.locator("[data-fy-send]").click();
        await expect(sheet).toHaveCount(0);
        await screen.getByRole("button", { name: "Share on Snapchat" }).click();
        await expect.poll(async () => (await said(page)).shared.length).toBe(1);
        const { asks, sent, shared } = await said(page);
        expect(sent.map(({ body }) => body)).toEqual([theirs, `${link(SLIP)}?game=hall-dash`]);
        expect(shared[0]).toMatchObject({ title: "Hall Dash", text: `${link(SLIP)}?game=hall-dash` });
        expect(new Set(asks.map(({ path }) => path))).toEqual(new Set(["/hall-dash/live", "/hall-dash/heads"]));
    });

    test("a link that names no game is Late Bell's, whatever else is on the row", async ({ page }) => {
        await openApp(page, { live: true, home: FRIENDS, release: HALL, also: [RELEASE], links: { [ARRIVED]: slip() } });
        await chat(page);
        await (await inChat(page, link(ARRIVED))).click();
        const { screen, game } = await ready(page);
        await expect(screen).toContainText("Late Bell");
        await expect(game.locator("#slip.on .sender-name")).toHaveText("Maya");
        expect(new Set((await said(page)).asks.map(({ path }) => path))).toEqual(new Set(["/late-bell/live", "/late-bell/heads"]));
    });

    test("a game this account doesn't have: This race is over, and never another game", async ({ page }) => {
        await openApp(page, { live: true, home: FRIENDS, links: { [ARRIVED]: slip() } });
        await chat(page);
        await (await inChat(page, theirs)).click();
        await expect(page.getByRole("dialog", { name: "Race" })).toContainText("This race is over");
        await expect(page.locator("dialog.race-game")).toHaveCount(0);
        expect((await said(page)).asks).toEqual([]);
    });

    test("the app's own address keeps the game until sign-in, and a name that can't be one opens nothing", async ({ page }) => {
        const waiting = () => page.evaluate(() => JSON.parse(localStorage.getItem("valid:sharedLink.pending.v1")));
        await page.goto(`/app/?demo=1&signin=1&recap=off&race=${ARRIVED}&game=hall-dash`);
        await expect(page).not.toHaveURL(/race=|game=/);
        await expect.poll(waiting).toMatchObject({ kind: "race", value: ARRIVED, game: "hall-dash" });
        for (const game of ["Hall-Dash", "../late-bell", "studio-abc", "", "hall-dash&game=late-bell"]) {
            await page.evaluate(() => localStorage.removeItem("valid:sharedLink.pending.v1"));
            await page.goto(`/app/?demo=1&signin=1&recap=off&race=${ARRIVED}&game=${game}`);
            await expect(page).not.toHaveURL(/race=|game=/);
            await expect(page.getByRole("button", { name: /^sign in$/i }).first()).toBeVisible();
            expect(await waiting(), game).toBeNull();
        }
    });
});

test("a link to a race for an account without the game: This race is over", async ({ page }) => {
    await openApp(page, { release: null });
    await chat(page);
    await (await inChat(page, link(ROOM))).click();
    const gone = page.getByRole("dialog", { name: "Race" });
    await expect(gone).toContainText("This race is over");
    await gone.getByRole("button", { name: "Close" }).click();
    await expect(page.locator(".chat-composer textarea")).toBeEditable();
});
