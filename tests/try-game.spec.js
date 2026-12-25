// `npm run games:try` (scripts/weekly-game/try-game.mjs): plays whatever files it was given. On its own there is nothing to do.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { expect, test } from "@playwright/test";
import { openApp, ready } from "./fixtures/race/app.js";

const folder = new URL("../artifacts/try-games/", import.meta.url);
const games = (() => { try { return JSON.parse(readFileSync(new URL("list.json", folder), "utf8")); } catch { return []; } })();
// Most games are over within a minute; one with a board to fill up takes this player longer.
const FINISHED = 170_000;

/** A player who knows no game: taps, holds, circles, throws, drags, and types words. Different every few seconds, the same every time. */
async function poke(page, screen, box, over) {
    let seed = 11;
    const any = (from = 0, to = 1) => from + (to - from) * ((seed = (Math.imul(seed, 1103515245) + 12345) >>> 0) / 2 ** 32);
    const at = (x, y) => [box.x + box.width * x, box.y + box.height * y], { mouse, keyboard } = page;
    const circle = async (turns, size = .22) => {
        const point = (angle) => at(.5 + Math.cos(angle) * size, .5 + Math.sin(angle) * size * box.width / box.height);
        await mouse.move(...point(0)); await mouse.down();
        for (let step = 1; step <= 40 * turns; step++) await mouse.move(...point(step / 40 * Math.PI * 2));
        await mouse.up();
    };
    const drag = async (from, to, steps) => { await mouse.move(...at(...from)); await mouse.down(); await mouse.move(...at(...to), { steps }); await mouse.up(); };
    // Pieces from a tray under a board: three places, whatever height it has them at.
    const pieces = async () => { for (let piece = 0; piece < 12; piece++) await drag([[.18, .5, .82][piece % 3], any(.7, .82)], [any(.08, .92), any(.2, .75)], 1); };
    const words = ["CRANE", "SLOTH", "BUMPY", "FIGHT", "WORLD", "QUEEN"], moves = [
        () => mouse.click(...at(.5, .5)),
        async () => { for (let taps = 0; taps < 12; taps++) await mouse.click(...at(any(.15, .85), any(.25, .9))); },
        () => circle(1),
        async () => { for (let throws = 0; throws < 3; throws++) await drag([.5, .85], [any(.35, .65), any(.1, .3)], 4); },
        pieces,
        async () => { await mouse.move(...at(.5, .5)); await mouse.down(); await page.waitForTimeout(700); await mouse.up(); },
        async () => { for (const side of [.2, .8, .2, .8]) await mouse.click(...at(side, .85)); },
        async () => { for (let letters = 0; letters < 5; letters++) await keyboard.press("Backspace"); await keyboard.type(words[Math.floor(any(0, words.length))]); await keyboard.press("Enter"); },
        // A page made of buttons: the one that starts it.
        async () => { const game = page.frames().find((frame) => frame.url().includes("/assets/weekly-game/host/")); await game?.evaluate(() => {
            const shown = [...document.querySelectorAll("button")].filter((button) => button.checkVisibility?.({ opacityProperty: true, visibilityProperty: true }) && !button.disabled);
            shown.find((button) => /^(race|play|start|go)$/i.test(button.textContent.trim()))?.click();
        }).catch(() => null); },
    ];
    // Still going after a while: a board that has to fill up, so mostly pieces from then on.
    const slow = Date.now() + 20_000;
    for (let turn = 0; !await over(); turn++) await (Date.now() > slow && turn % 4 ? pieces : moves[turn % moves.length])();
}

test.skip(!games.length, "nothing to try: npm run games:try -- <file>");
for (const { file, release } of games) test(`${release.title} (${file.slice(-79, -67)}) plays in the web app's locked frame`, async ({ page }) => {
    test.setTimeout(FINISHED + 60_000);
    const wrong = [];
    page.on("console", (message) => { if (message.type() === "error" && /game\/host|Content Security Policy|blob:/.test(message.text() + message.location().url)) wrong.push(message.text()); });
    // Live rooms stay off here: tests/race-game.spec.js plays those.
    await openApp(page, { release });
    await page.route("https://validappcdn.com/games/**", (route) => route.request().url() === release.bundle.url ? route.fulfill({ body: readFileSync(new URL(file, folder)), contentType: "application/json", headers: { "Access-Control-Allow-Origin": "*" } }) : route.abort());
    await page.getByRole("button", { name: "Inbox", exact: true }).click();
    await page.locator("[data-weekly-game-tile], [data-weekly-game-open]").first().click();
    await page.getByRole("dialog", { name: "Game of the Week" }).getByRole("button", { name: "Play", exact: true }).click();

    const { screen } = await ready(page), score = screen.locator("[data-score]"), until = Date.now() + FINISHED;
    await page.waitForTimeout(700);
    // The buttons come up where it is still tapping: they wait until it has seen the end.
    await page.evaluate(() => { window.poking = true; for (const type of ["click", "keydown"]) addEventListener(type, (event) => { if (window.poking) { event.stopImmediatePropagation(); event.preventDefault(); } }, true); });
    await poke(page, screen, await screen.locator(".race-stage").boundingBox(), async () => {
        await expect(screen.locator("[data-failed]")).toBeHidden();
        expect(Date.now(), "a round comes to an end").toBeLessThan(until);
        return score.isVisible();
    });
    await page.evaluate(() => { window.poking = false; });
    await expect(score).toHaveText(/^Score: \d+$/);

    // What our server takes for a finished round, and nothing else (easter_egg_web_games.py).
    const [evidence] = await page.evaluate(() => window.race.finished), whole = (value, least, most) => Number.isInteger(value) && value >= least && value <= most;
    expect(whole(evidence.score, 0, release.max_score), `a score of ${evidence.score}, at most ${release.max_score}`).toBe(true);
    expect(whole(evidence.frames, 1, 216_000), `${evidence.frames} steps`).toBe(true);
    if (release.score_validator === "self-reported-v1") expect(Object.keys(evidence).sort()).toEqual(["frames", "score"]);

    await page.waitForTimeout(1200);
    await screen.getByRole("button", { name: "Share score to TikTok" }).click();
    await expect.poll(() => page.evaluate(() => window.race.shared.length), { message: "its picture is shared" }).toBe(1);
    const [{ files: [picture] }] = await page.evaluate(() => window.race.shared);
    expect(picture).toMatchObject({ type: "image/png", size: [1080, 1920] });
    mkdirSync("test-results/tried", { recursive: true });
    writeFileSync(`test-results/tried/${release.game_id}-2-picture.png`, Buffer.from(picture.url.split(",")[1], "base64"));

    // Another round starts in the same frame. (Pressed from the page: once a picture is taken, this browser may send taps to the wrong place.)
    await page.screenshot({ path: `test-results/tried/${release.game_id}-1-over.png` });
    await screen.locator("[data-quiet=again]:visible, [data-big]:visible").last().evaluate((button) => button.click());
    await expect(score).toBeHidden(); await expect(screen.getByRole("button", { name: "Pause game" })).toBeEnabled({ timeout: 15_000 });
    await expect(screen.locator("[data-failed]")).toBeHidden();
    expect(wrong).toEqual([]);
});
