import { expect, test } from "@playwright/test";
import path from "node:path";

// A challenge's card in Discover and its hashtag page (iPhone: ChallengeCard,
// HashtagHeaderCard and ForYouSoundLauncher.tryChallenge): what to do, and Try
// it. Localhost demo: #skate has no video with a sound; #piano's first one has
// "Valid theme".
test.use({ launchOptions: async ({ launchOptions, browserName }, use) => use(browserName === "chromium" ? { ...launchOptions, args: [...(launchOptions.args || []), "--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"] } : launchOptions) });

const PHOTOS = [1, 2].map((n) => path.resolve(`tests/fixtures/for-you/photo${n}.jpg`));
const screen = (page) => page.locator(".fy-tag-screen:not(.hidden)");
const tryIt = (page) => screen(page).getByRole("button", { name: "Try it", exact: true });
const discover = (page) => page.locator(".fy-discover-screen:not(.hidden)");
const card = (page, title) => discover(page).locator(".fy-challenge", { hasText: title });
const cardTry = (page, title) => card(page, title).getByRole("button", { name: "Try it", exact: true });

async function openForYou(page, { query = "foryou=1&foryoudiscover=on", theme = "light" } = {}) {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.emulateMedia({ colorScheme: theme, reducedMotion: "reduce" });
    await page.goto(`/app/?demo=1&signin=1&recap=off&tab=feed&${query}`);
    const dialog = page.locator("#signInDialog[open]");
    await page.waitForTimeout(300);
    await ((await dialog.count()) ? dialog : page).getByRole("button", { name: /^sign in$/i }).first().click();
    await expect(page.locator(".fy-page").first()).toBeVisible({ timeout: 20_000 });
}

async function openDiscover(page, options) {
    await openForYou(page, options);
    await page.evaluate(() => void window.__validForYou.openDiscover());
    await expect(discover(page).locator(".fy-challenge")).toHaveCount(2);
}

async function openTag(page, tag, options) {
    await openForYou(page, options);
    await page.evaluate((name) => void window.__validForYou.openTag(name), tag);
    await expect(screen(page).getByRole("heading", { name: `#${tag}` })).toBeVisible();
    await expect(screen(page).locator(".fy-tag-challenge")).toBeVisible();
}

async function photosToPostStep(page) {
    await expect(page.getByRole("button", { name: "Upload photos or videos" })).toBeVisible({ timeout: 15_000 });
    await page.locator("[data-fy-rec-file]").setInputFiles(PHOTOS);
    await expect(page.locator("[data-fy-car-tile]")).toHaveCount(2, { timeout: 15_000 });
    await page.getByRole("button", { name: "Next", exact: true }).click();
    await expect(page.locator("[data-fy-step]")).toBeVisible();
}

async function postedBody(page) {
    await page.locator("[data-fy-step-post]").click();
    await expect(page.locator(".fy-post-status")).toContainText("Posted to For You", { timeout: 15_000 });
    const { requests } = await page.evaluate(() => window.__validForYouPost.demo());
    return requests.find((request) => request.method === "POST" && request.path.endsWith("/posts")).body;
}

for (const theme of ["light", "dark"]) test(`the challenge says what to do, with Try it under it (${theme})`, async ({ page }, info) => {
    await openTag(page, "skate", { theme });
    await expect(screen(page).locator(".fy-tag-challenge p")).toHaveText(["🛹 Kickflip week", "Land it, miss it, post it anyway."]);
    const [card, button] = await Promise.all([screen(page).locator(".fy-tag-challenge").boundingBox(), tryIt(page).boundingBox()]);
    expect(button.height).toBe(50);
    expect(button.y - (card.y + card.height)).toBeCloseTo(12, 0);
    await page.screenshot({ path: info.outputPath(`tag-try-it-${theme}.png`), animations: "disabled", scale: "css" });
});

test("a challenge without a description is just its name", async ({ page }, info) => {
    await openTag(page, "piano");
    await expect(screen(page).locator(".fy-tag-challenge p")).toHaveText(["🎹 One song"]);
    await page.screenshot({ path: info.outputPath("tag-try-it-dark-card.png"), animations: "disabled", scale: "css" });
});

test("Try it opens posting with the tag written, and the post names its challenge", async ({ page }) => {
    await openTag(page, "skate");
    await tryIt(page).click();
    await photosToPostStep(page);
    await expect(page.getByRole("button", { name: /^Caption, #skate/ })).toBeVisible();
    expect(await postedBody(page)).toMatchObject({ caption: expect.stringMatching(/^#skate ?$/), challenge_id: "f1000000-0000-4000-8000-000000000001" });
    // Back on the challenge's page, ready again.
    await expect(tryIt(page)).toBeEnabled();
});

test("its top video's sound comes along", async ({ page }) => {
    await openTag(page, "piano");
    await tryIt(page).click();
    await photosToPostStep(page);
    await expect(page.locator("[data-fy-step-sound]")).toHaveText("Valid theme");
    const body = await postedBody(page);
    expect(body).toMatchObject({ caption: expect.stringMatching(/^#piano ?$/), sound_id: "e1000000-0000-4000-8000-000000000003", sound_pick: { source: "try_it" } });
});

test("an ordinary post names no challenge", async ({ page }) => {
    await openTag(page, "skate");
    await page.evaluate(() => void window.__validForYouPost.open(null));
    await photosToPostStep(page);
    await expect(page.locator("[data-fy-step-caption]")).toHaveAccessibleName("Add a caption");
});

test("a challenge that is one of the live games opens that game, or says it isn't on now", async ({ page }) => {
    await openTag(page, "skate", { query: "foryou=1&foryoudiscover=on&fytaggame=67-challenge" });
    await tryIt(page).click();
    const game = page.getByRole("dialog", { name: "Weekly game" });
    await expect(game).toContainText("67 Challenge", { timeout: 15_000 });
    await page.goBack();
    await expect(game).toHaveCount(0);
    await expect(tryIt(page)).toBeEnabled();
    await openTag(page, "skate", { query: "foryou=1&foryoudiscover=on&fytaggame=not-on" });
    await tryIt(page).click();
    await expect(page.locator("dialog[open]").getByText("This challenge's camera game isn't available right now. Please try again later.")).toBeVisible();
});

test("watching only: the challenge, and no Try it", async ({ page }) => {
    await openTag(page, "skate", { query: "foryou=watch&foryoudiscover=on" });
    await expect(tryIt(page)).toHaveCount(0);
});

// ---- Discover's cards -------------------------------------------------------------------
for (const theme of ["light", "dark"]) test(`Discover's challenge card: who tried it, and Try it at its foot (${theme})`, async ({ page }, info) => {
    await openDiscover(page, { theme });
    await expect(card(page, "Kickflip week").locator("small")).toHaveText(/^128 tried · 9 at .+/);
    await expect(card(page, "One song").locator("small")).toHaveText("340 tried");
    const [box, button, row, page_] = await Promise.all([card(page, "Kickflip week"), cardTry(page, "Kickflip week"), discover(page).locator(".fy-challenges"), discover(page)].map((item) => item.boundingBox()));
    expect([box.width, box.height]).toEqual([168, 228]);
    // Across the card, with its edge's 3 to the right and 4 below (Six7ActionButtonStyle).
    expect([button.x - box.x, button.width, button.height]).toEqual([14, 137, 42]);
    expect(box.y + box.height - (button.y + button.height)).toBe(18);
    // The row scrolls edge to edge, its first card 20 in.
    expect([row.x, row.width, box.x]).toEqual([page_.x, 390, page_.x + 20]);
    await page.screenshot({ path: info.outputPath(`discover-try-it-${theme}.png`), animations: "disabled", scale: "css" });
});

test("long names stay inside the card, above Try it", async ({ page }, info) => {
    await page.route("**/for-you/demo.js", async (route) => {
        const answer = await route.fetch();
        await route.fulfill({ response: answer, body: (await answer.text()).replace("Kickflip week", "The whole skate park learns one dance together") });
    });
    await openDiscover(page);
    const words = card(page, "The whole skate park").locator(".fy-challenge-open");
    const fits = await words.evaluate((node) => ({ over: node.scrollHeight - node.clientHeight, title: getComputedStyle(node.querySelector("strong")).fontSize }));
    await page.screenshot({ path: info.outputPath("discover-try-it-long.png"), animations: "disabled", scale: "css" });
    expect(fits).toEqual({ over: 0, title: "16px" });
});

test("the card's words open its tag; its Try it opens posting, and the post names the challenge", async ({ page }) => {
    await openDiscover(page);
    await card(page, "Kickflip week").getByRole("button", { name: /Kickflip week/ }).click();
    await expect(screen(page).getByRole("heading", { name: "#skate" })).toBeVisible();
    await page.goBack();
    await expect(screen(page)).toHaveCount(0);
    // By keyboard: the next button after the words.
    await card(page, "Kickflip week").getByRole("button", { name: /Kickflip week/ }).focus();
    await page.keyboard.press("Tab");
    await expect(cardTry(page, "Kickflip week")).toBeFocused();
    await page.keyboard.press("Enter");
    await photosToPostStep(page);
    await expect(page.getByRole("button", { name: /^Caption, #skate/ })).toBeVisible();
    expect(await postedBody(page)).toMatchObject({ challenge_id: "f1000000-0000-4000-8000-000000000001" });
    await expect(cardTry(page, "Kickflip week")).toBeEnabled();
});

test("a card's live game opens from Discover, or says it isn't on now", async ({ page }) => {
    await openDiscover(page, { query: "foryou=1&foryoudiscover=on&fytaggame=67-challenge" });
    await cardTry(page, "Kickflip week").click();
    const game = page.getByRole("dialog", { name: "Weekly game" });
    await expect(game).toContainText("67 Challenge", { timeout: 15_000 });
    await page.goBack();
    await expect(game).toHaveCount(0);
    await expect(cardTry(page, "Kickflip week")).toBeEnabled();
    await openDiscover(page, { query: "foryou=1&foryoudiscover=on&fytaggame=not-on" });
    await cardTry(page, "Kickflip week").click();
    await expect(page.locator("dialog[open]").getByText("This challenge's camera game isn't available right now. Please try again later.")).toBeVisible();
});

test("watching only: Discover's cards have no Try it", async ({ page }) => {
    await openDiscover(page, { query: "foryou=watch&foryoudiscover=on" });
    await expect(cardTry(page, "Kickflip week")).toHaveCount(0);
    expect((await card(page, "Kickflip week").boundingBox()).height).toBe(228);
});

// ---- A live game's video ----------------------------------------------------------------
const LIVE = "foryou=1&foryoudiscover=on&fytaggame=67-challenge&ingest=1&fypost=ingest&fychat=1";
const review = (page) => page.locator("[data-chat-media-dialog][open]");
const sendTo = (page) => page.getByRole("dialog", { name: "Send to" });

/** Send to, opened for the challenge: Post to For You chosen, the tag written (CaptureSendSheet.forYouStart). */
async function expectChallengeRow(page) {
    await expect(sendTo(page).getByRole("button", { name: "Post to For You", exact: true }).first()).toHaveAttribute("aria-pressed", "true", { timeout: 15_000 });
    await expect(sendTo(page).getByRole("textbox", { name: "Add a caption" })).toHaveValue("#skate ");
    await expect(sendTo(page).locator("[data-send-to-confirm]")).toHaveText("Post to For You");
}

async function sentBody(page) {
    await expect(page.locator(".fy-post-status")).toContainText("Posted to For You", { timeout: 20_000 });
    const { requests } = await page.evaluate(() => window.__validForYouPost.demo());
    return requests.find((request) => request.method === "POST" && request.path.endsWith("/posts")).body;
}

test("a live game's finished video is posted with the tag and its challenge", async ({ page, browserName }, info) => {
    test.setTimeout(120_000);
    test.skip(browserName !== "chromium", "Synthetic browser camera is Chromium-only.");
    // Two hands going up and down, as the reader reports them.
    await page.addInitScript(() => {
        const Native = window.Worker;
        window.Worker = class {
            constructor(url, options) { if (!String(url).includes("/assets/weekly-game/tracker-")) return new Native(url, options); }
            postMessage(data) {
                if (this.closed) return;
                if (data.type === "init") return void setTimeout(() => this.onmessage?.({ data: { type: "ready" } }), 0);
                if (data.type !== "frame") return;
                data.image.close();
                const hands = [.4, .62, .72 + .1 * Math.sin(2 * Math.PI * 2.5 * data.timestamp / 1000), .6];
                setTimeout(() => { if (!this.closed) this.onmessage?.({ data: { type: "sample", timestamp: data.timestamp, pair: hands, hands, ms: 20 } }); }, 4);
            }
            terminate() { this.closed = true; }
        };
    });
    await openDiscover(page, { query: LIVE });
    await cardTry(page, "Kickflip week").click();
    const game = page.getByRole("dialog", { name: "Weekly game" });
    await game.locator("[data-enable]").click({ timeout: 20_000 });
    await expect(game.locator("[data-start]")).toBeEnabled({ timeout: 15_000 });
    await game.locator("[data-start]").click();
    await expect(game.locator("[data-result]")).toBeVisible({ timeout: 60_000 });
    await game.getByRole("button", { name: "Send", exact: true }).click();
    await expect(review(page).getByLabel("Video preview")).toBeVisible({ timeout: 20_000 });
    await expect(review(page).locator(".chat-media-publish")).toBeEnabled();
    await review(page).locator(".chat-media-publish").click();
    await expectChallengeRow(page);
    await page.screenshot({ path: info.outputPath("live-game-send-to.png"), animations: "disabled", scale: "css" });
    await sendTo(page).locator("[data-send-to-confirm]").click();
    const body = await sentBody(page);
    expect(body).toMatchObject({ kind: "video", caption: "#skate", challenge_id: "f1000000-0000-4000-8000-000000000001" });
    // The hashtag's challenge, not one of the camera's own (PostsAPI.swift camera_challenge).
    expect(body).not.toHaveProperty("camera_challenge");
    await expect(cardTry(page, "Kickflip week")).toBeEnabled();
});

test("Retake in that camera still answers the challenge; the camera opened by itself doesn't", async ({ page, browserName }) => {
    test.skip(browserName !== "chromium", "Synthetic browser camera is Chromium-only.");
    // The game, finished at once.
    await page.route("**/weekly-game/camera.js", (route) => route.fulfill({ contentType: "text/javascript", body: `
        export const createCameraWeeklyGame = ({ onVideo, onClose }) => ({
            async open() {
                const file = new File([await (await fetch("/tests/fixtures/for-you/portrait.mp4")).blob()], "game.mp4", { type: "video/mp4" });
                onVideo({ file, durationMs: 1000, poster: null });
            },
            close() { onClose(); },
        });` }));
    await openDiscover(page, { query: LIVE });
    await cardTry(page, "Kickflip week").click();
    await expect(review(page).getByLabel("Video preview")).toBeVisible({ timeout: 20_000 });
    await review(page).getByRole("button", { name: "Retake" }).click();
    await review(page).getByRole("button", { name: "Take photo", exact: true }).click();
    await expect(review(page).locator(".chat-media-publish")).toBeEnabled({ timeout: 15_000 });
    await review(page).locator(".chat-media-publish").click();
    await expectChallengeRow(page);
    await sendTo(page).locator("[data-send-to-confirm]").click();
    expect(await sentBody(page)).toMatchObject({ kind: "carousel", caption: "#skate", challenge_id: "f1000000-0000-4000-8000-000000000001" });
    // The app's own camera next: nothing chosen, nothing written.
    await expect(cardTry(page, "Kickflip week")).toBeEnabled();
    await page.goBack();
    await page.getByRole("button", { name: "Camera", exact: true }).click();
    const memento = page.getByRole("dialog", { name: "Today's Memento" });
    await expect(memento.or(review(page))).toBeVisible();
    if (await memento.isVisible()) await memento.getByRole("button", { name: "Camera", exact: true }).click();
    await review(page).getByRole("button", { name: "Take photo", exact: true }).click();
    await expect(review(page).locator(".chat-media-publish")).toBeEnabled({ timeout: 15_000 });
    await review(page).locator(".chat-media-publish").click();
    await expect(sendTo(page).getByRole("button", { name: "Post to For You", exact: true }).first()).toHaveAttribute("aria-pressed", "false", { timeout: 15_000 });
});

// ---- Drafts keep their challenge -------------------------------------------------------
const KICKFLIP = "f1000000-0000-4000-8000-000000000001";
const VIDEO = path.resolve("tests/fixtures/for-you/post/portrait.mp4");

async function saveDraft(page) {
    await page.getByRole("button", { name: "Save draft" }).click();
    await expect(page.getByRole("dialog", { name: "Post to For You" })).toHaveCount(0);
}

/** The recorder's Drafts, opened from the feed's own + (no challenge there). */
async function openOnlyDraft(page) {
    await page.evaluate(() => void window.__validForYouPost.open(null));
    await page.getByRole("button", { name: "Drafts: 1" }).click();
    await page.getByRole("dialog", { name: "Drafts" }).getByRole("button", { name: /^(Photo|Video) draft, / }).click();
}

async function videoToPostStep(page) {
    await expect(page.locator("[data-fy-ed-clip]")).toHaveCount(1, { timeout: 15_000 });
    await page.locator("[data-fy-ed-next]").click();
    await expect(page.locator("[data-fy-step] video.fy-step-video")).toBeVisible({ timeout: 30_000 });
}

test("photos saved as a draft from Try it still answer the challenge when posted later", async ({ page }) => {
    await openTag(page, "skate");
    await tryIt(page).click();
    await photosToPostStep(page);
    await saveDraft(page);
    await openOnlyDraft(page);
    await page.getByRole("button", { name: "Next", exact: true }).click();
    // Saved again from the draft, and opened once more.
    await saveDraft(page);
    await openOnlyDraft(page);
    await page.getByRole("button", { name: "Next", exact: true }).click();
    await expect(page.getByRole("button", { name: /^Caption, #skate/ })).toBeVisible();
    expect(await postedBody(page)).toMatchObject({ kind: "carousel", challenge_id: KICKFLIP });
});

test("a video draft keeps it too", async ({ page }) => {
    await openTag(page, "skate", { query: "foryou=1&foryoudiscover=on&ingest=1&fypost=ingest,nosounds" });
    await tryIt(page).click();
    await page.locator("[data-fy-rec-file]").setInputFiles(VIDEO);
    await videoToPostStep(page);
    await saveDraft(page);
    await openOnlyDraft(page);
    await videoToPostStep(page);
    expect(await postedBody(page)).toMatchObject({ kind: "video", challenge_id: KICKFLIP });
});

test("a draft made without a challenge gets none from the camera it is opened in", async ({ page }) => {
    await openTag(page, "skate");
    await page.evaluate(() => void window.__validForYouPost.open(null));
    await photosToPostStep(page);
    await saveDraft(page);
    await tryIt(page).click();
    await page.getByRole("button", { name: "Drafts: 1" }).click();
    await page.getByRole("dialog", { name: "Drafts" }).getByRole("button", { name: /^Photo draft, / }).click();
    await page.getByRole("button", { name: "Next", exact: true }).click();
    // No caption: Post asks for one first.
    await page.locator("[data-fy-step-post]").click();
    await page.getByRole("button", { name: "Post anyway" }).click();
    expect(await sentBody(page)).not.toHaveProperty("challenge_id");
});

test("a video sent back to Drafts for its sound keeps its challenge", async ({ page }) => {
    await openTag(page, "skate", { query: "foryou=1&foryoudiscover=on&ingest=1&fypost=ingest,soundgone" });
    await tryIt(page).click();
    await page.locator("[data-fy-rec-file]").setInputFiles(VIDEO);
    // A silent video gets a random sound.
    await expect(page.locator('[data-fy-ed-track="sound"]')).toBeVisible({ timeout: 15_000 });
    await videoToPostStep(page);
    await page.locator("[data-fy-step-post]").click();
    await expect(page.locator(".fy-post-status")).toContainText("Pick another sound to post this video.", { timeout: 20_000 });
    const saved = await page.evaluate(() => new Promise((resolve, reject) => {
        const open = indexedDB.open("valid-for-you-posts");
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
            const read = open.result.transaction("drafts").objectStore("drafts").getAll();
            read.onsuccess = () => { open.result.close(); resolve(read.result.map(({ caption, challengeId }) => ({ caption: caption.trim(), challengeId }))); };
        };
    }));
    expect(saved).toEqual([{ caption: "#skate", challengeId: KICKFLIP }]);
});
