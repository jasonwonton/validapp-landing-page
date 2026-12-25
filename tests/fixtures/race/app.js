// The demo app with the race game on, and our server's answers for it (docs/architecture/late-bell-friends.md in the
// server's repo): made-up people, plain circles for photos, and the game's real file in its real locked frame.
import { expect } from "@playwright/test";
import { readFileSync } from "node:fs";
import { modulePath } from "../app-modules.js";

const repo = (path) => new URL(`../../../${path}`, import.meta.url);
export const MAPS = JSON.parse(readFileSync(new URL("runs.json", import.meta.url), "utf8"));
const [{ sha256, byte_size }] = JSON.parse(readFileSync(repo("scripts/weekly-game/race-copies.json"), "utf8"));
export const RELEASE = {
    id: "b".repeat(64), game_id: "late-bell", title: "Late Bell", runtime: "web-v1", renderer_version: 1, score_validator: "late-bell-v1",
    max_score: 780, rules: {}, uses_profile_photo: true, bundle: { url: `https://validappcdn.com/games/late-bell-${sha256}.six7game.json`, sha256, byte_size },
};
export const ROOM = "11111111-1111-4111-8111-111111111111", SLIP = "22222222-2222-4222-8222-222222222222", ARRIVED = "33333333-3333-4333-8333-333333333333";

const near = (map, seconds) => MAPS[map].runs.reduce((best, run) => Math.abs(run.steps - seconds * 60) < Math.abs(best.steps - seconds * 60) ? run : best);
/** One saved run of somebody's, as our server offers it. */
export const kept = (map, name, face, seconds) => { const run = near(map, seconds); return { version: MAPS[map].version, steps: run.steps, face, inputs: run.taps, name, head: name && `head-${name}`, seal: `seal-${name}-${map}` }; };
const people = (map) => [kept(map, "Maya", 1, 27.5), kept(map, "Noah", 2, 30), kept(map, "Ava", 3, 31.5)];
/** Someone who raced before, with three friends' saved runs on every map. */
export const FRIENDS = { you: "Zoe", slips: true, map: 2, best: { 1: { version: MAPS[1].version, inputs: near(1, 29).taps }, 2: { version: MAPS[2].version, inputs: near(2, 29).taps } }, runs: Object.fromEntries(Object.keys(MAPS).map((map) => [map, people(map)])) };

/**
 * @param {object} [server] what our server says: `live` (people may race), `home` (saved runs), `links` by id, `racers` in a
 *   room, `heads` (which photos this player may see; all of them unless named), `release`, `time` (what to show for a saved score), `also` (more of the account's
 *   games), `page` (any browser can open a link), `chat` (the one with whoever a slip is for), `before` (the server from before it knew that word)
 */
export async function openApp(page, server = {}, { dark = false } = {}) {
    if (dark) await page.emulateMedia({ colorScheme: "dark" });
    const seen = [];
    // What the locked frame hears, to look through afterwards.
    await page.addInitScript(() => { if (self !== parent) { window.heard = []; addEventListener("message", ({ data }) => window.heard.push(JSON.stringify(data))); } });
    await page.context().route("**/*", (route) => {
        const url = new URL(route.request().url());
        if (url.hostname !== "127.0.0.1") return route.abort();
        if (url.pathname.startsWith("/api/v1/media/")) { seen.push(url.pathname); return route.fulfill({ contentType: "image/png", body: PIXEL }); }
        return route.continue();
    });
    await page.goto("/app/?demo=1&signin=1&recap=off");
    await page.evaluate(async ({ path, server, release, SLIP, ROOM }) => {
        const { DemoAPI } = await import(path), said = structuredClone(server), log = window.race = { said, asks: [], finished: [], runs: 0, sent: [], shared: [], score: 0 };
        const refuse = (status) => { throw Object.assign(new Error("no"), { status }); }, demo = DemoAPI.prototype, { request, sendChatMessage } = demo;
        const game = said.release === null ? null : { ...release, ...said.release };
        Object.assign(demo, {
            baseURL: "/api/v1",
            async getWeeklyGame() { return { release: game, games: [game, ...(said.also || [])].filter(Boolean).map((release) => ({ release, kind: "weekly" })) }; },
            async getWeeklyGameLeaderboard() { return { unlocked: true, personal_best: log.score, me: null, entries: [] }; },
            async startWeeklyGameRun(id) { log.runs++; return { release_id: id, version: 1, run_id: crypto.randomUUID(), seed: 7, ...(said.live && { live: true }) }; },
            async finishWeeklyGameRun(id, run, evidence) { if (said.saveFails) refuse(503); log.finished.push(evidence); log.score = Math.max(log.score, evidence.score); return { score: evidence.score, ...(said.time && { score_text: said.time }) }; },
            async sendChatMessage(owner, chat, message) { log.sent.push({ chat, body: message.body }); return sendChatMessage.call(this, owner, chat, message); },
            async request(path, options = {}) {
                if (/\/link-previews\?/.test(path) && /\/race\//.test(decodeURIComponent(path)) && said.card) return said.card;
                const [, what] = path.match(/^\/[a-z0-9-]+\/(live|heads)$/) || [];
                if (!what) return request.call(this, path, options);
                const body = JSON.parse(options.body); log.asks.push({ path, ...body });
                if (what === "heads") return { heads: Object.fromEntries(body.heads.filter((head) => !said.heads || said.heads.includes(head)).map((head) => [head, `https://validappcdn.com/profile-pictures/${head}.jpg`])) };
                const { op, invite, map = 1, face } = body;
                // With a runner you come to race: a place in a room, and the line to it.
                if (face !== undefined) return { invite: op === "find" ? null : invite ?? ROOM, map, live: { url: "wss://live.validappcdn.com/late-bell/room", pass: "a-made-up-pass" }, ...(said.racers && { racers: said.racers }) };
                if (op === "find") return said.home ?? refuse(404);
                if (op === "join") return said.links?.[invite] ?? refuse(404);
                const last = log.finished.at(-1);
                if (body.chat && said.before) refuse(422);
                // A slip for whoever was beaten, or, where any race can be a link, this very run.
                return last && (last.against || said.home?.links) ? { invite: SLIP, map, steps: last.frames, ...(said.page && { web: true }), ...(body.chat && said.chat && { chat: said.chat }) } : refuse(404);
            },
        });
        navigator.canShare = () => true;
        navigator.share = async ({ files, text, title, url }) => { log.shared.push({ text, title, url, files: await Promise.all((files || []).map(async (file) => { const bitmap = await createImageBitmap(file); return { name: file.name, type: file.type, size: [bitmap.width, bitmap.height], url: await new Promise((done) => { const reader = new FileReader(); reader.onload = () => done(reader.result); reader.readAsDataURL(file); }) }; })) }); };
    }, { path: modulePath("demo-api.js"), server, release: RELEASE, SLIP, ROOM });
    await page.getByRole("button", { name: /^sign in$/i }).first().click();
    return seen;
}
// Any picture will do: the test looks at which one was asked for.
const PIXEL = readFileSync(repo("assets/app/rocket.webp"));

/** The Inbox's tile, the game's home, then Play. */
export async function play(page) {
    await page.getByRole("button", { name: "Inbox", exact: true }).click();
    await page.locator("[data-weekly-game-tile], [data-weekly-game-open]").first().click();
    await page.getByRole("dialog", { name: "Game of the Week" }).getByRole("button", { name: "Play", exact: true }).click();
    return ready(page);
}
/** The race game's screen and the page in its frame, once the game says it's up. */
export async function ready(page) {
    const screen = page.locator("dialog.race-game");
    await expect(screen.getByRole("button", { name: "Pause game" })).toBeEnabled({ timeout: 30_000 });
    return { screen, game: page.frames().find((frame) => frame.url().includes("/assets/weekly-game/host/")) };
}
/** Somebody who taps like the run nearest this time. Set before the race is, so no tap comes late. */
export async function taps(game, map, seconds) {
    await game.evaluate((inputs) => {
        let next = 0;
        window.lateBell.scene.auto = { think: (you) => { const kinds = []; while (next < inputs.length && inputs[next].step <= you.step + 1) { if (inputs[next].step === you.step + 1 && inputs[next].kind < 3) kinds.push(inputs[next].kind); next++; } return kinds; } };
    }, near(map, seconds).inputs);
}
/** Presses the page's own Race button and runs these taps to the end, without waiting for the clock. */
export async function race(game, map, seconds, start = "race") {
    // A result ignores taps for its first third of a second.
    await game.waitForFunction(() => !document.querySelector("#result").classList.contains("settling"));
    await taps(game, map, seconds);
    if (start) await game.locator(`.screen.on [data-action=${start}]`).click();
    await game.waitForFunction(() => window.lateBell.scene.phase === "run" && !window.lateBell.scene.past);
    await game.evaluate(async () => {
        const { scene } = window.lateBell;
        scene.game.loop.stop(); let time = performance.now(), steps = 0;
        while (!document.querySelector("#result").classList.contains("on") && steps < 6000) { scene.game.headlessStep(time += 1000 / 60, 1000 / 60); if (++steps % 300 === 0) await new Promise((done) => setTimeout(done)); }
        scene.game.loop.start(scene.game.loop.callback);
    });
}
