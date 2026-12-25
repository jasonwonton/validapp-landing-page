import { expect, test } from "@playwright/test";
import { modulePath } from "./fixtures/app-modules.js";

// A link's card in a chat is as tall in every state (loading, loaded, with nothing under its title, not
// available, not read): its kind decides, never what it says (chat/link-cards.js, link-cards.css).

const LONG = "Maximiliana Featherstonehaugh and everyone she knows ".repeat(4);
const preview = (more = {}) => ({ available: true, title: "Who gives the best advice?", subtitle: "A line", action: "Open", image_style: "emoji", emoji: "💬", ...more });
const LINKS = {
    loaded: preview(), avatar: preview({ image_style: "avatar", initial: "M" }), bare: preview({ subtitle: null }), long: preview({ title: LONG, subtitle: LONG, action: LONG }),
    gone: { available: false, title: "This link isn't available", subtitle: null, action: null }, failed: "failed", loading: "loading",
};
const challenge = (more = {}) => preview({ kind: "quiz", title: "Can you beat me?", subtitle: null, action: "Play now", image_style: "tiles", emoji: "🧠", ...more });
const QUIZZES = { loaded: challenge(), bare: challenge({ tiles: [18, 24, null, 31, 29] }), done: challenge({ title: "Can you beat Eli?", action: "See scores", tiles: [18, "x"] }), long: challenge({ title: LONG, subtitle: LONG, action: LONG }), rows: challenge({ rows: [{ name: "Eli", score: 576, tiles: [25, 21, 20, 30, 24] }, { score: 459 }, { name: LONG, score: 452 }, { name: "Noah", score: 338, tiles: [null, 22, 41, null, 30] }] }), failed: "failed", loading: "loading" };
const person = (more = {}) => ({ shows: true, profile: { username: "nightdrives", bio: "late drives, louder songs", ...more } });
const PROFILES = { loaded: person(), bare: person({ bio: null }), private: person({ bio: "  ", is_private: true }), long: person({ username: LONG.replaceAll(" ", ""), bio: LONG }), gone: null, failed: "failed", loading: "loading" };
const POSTS = {
    video: { shows: true, post: { id: "a", kind: "video", caption: LONG, owner: { username: "tidepool" }, counts: { views: 48200 }, media: [{}] } },
    photos: { shows: true, post: { id: "b", kind: "carousel", caption: "", owner: { username: "tidepool" }, counts: { views: 910 }, media: [{}, {}] } }, gone: null, failed: "failed", loading: "loading",
};

async function cards(page, kind, states) {
    await page.goto("/app/?demo=1");
    await page.evaluate(async ({ cardsPath, linkPath, kind, states }) => {
        const [{ createLinkCards, ensureCardStyles }, { renderLinkCard }] = await Promise.all([import(cardsPath), import(linkPath)]);
        const styles = new URL("./styles.css", cardsPath.startsWith("http") ? cardsPath : new URL(cardsPath, location.href));
        document.head.append(Object.assign(document.createElement("link"), { rel: "stylesheet", href: styles.href }));
        await ensureCardStyles();
        const answer = (key) => states[key] === "failed" ? Promise.reject(new Error("offline")) : states[key] === "loading" ? new Promise(() => {}) : Promise.resolve(states[key]);
        const path = { poll: "p", tbh: "tbh", ask: "a", add: "add", post: "v", profile: "u", quiz: "quiz/c" }[kind];
        const keys = Object.keys(states), id = (index) => `c3000000-0000-4000-8000-00000000000${index + 1}`;
        const value = (index) => ["post", "profile", "quiz"].includes(kind) ? id(index) : kind === "add" ? `demo.person${index}` : `demo-token-${index}`;
        const timeline = document.body.appendChild(document.createElement("div"));
        timeline.id = "cards";
        Object.assign(timeline.style, { position: "fixed", inset: "0", overflow: "auto", zIndex: "9999", background: "var(--aqua)", display: "flex", flexWrap: "wrap", alignContent: "flex-start", gap: "4px" });
        timeline.innerHTML = keys.map((key, index) => { const url = `https://validapp.lol/${path}/${value(index)}`; return `<article class="chat-message has-card theirs" data-state="${key}"><div class="chat-bubble"><p class="chat-card-link"><a class="chat-valid-card" href="${url}">${renderLinkCard(url)}</a></p></div></article>`; }).join("");
        const at = (text) => keys[keys.findIndex((_, index) => text.includes(value(index)))];
        createLinkCards({
            api: { user: { id: "demo-user" }, sessionRevision: 1, assetURL: (path) => new URL(path, location.origin).href, request: (route) => answer(at(decodeURIComponent(route))) }, timeline,
            forYou: () => ({ linkPreview: (_, wanted) => answer(at(wanted)) }),
        });
    }, { cardsPath: modulePath("chat/link-cards.js"), linkPath: modulePath("chat/valid-link.js"), kind, states });
    await expect(page.locator("#cards .is-loading")).toHaveCount(1);
    await page.evaluate(() => { for (const dialog of document.querySelectorAll("dialog[open]")) dialog.close(); });
    return page.locator("#cards .chat-link-card").evaluateAll((all) => all.map((card) => {
        const box = card.getBoundingClientRect(), pill = card.querySelector(".chat-card-pill")?.getBoundingClientRect();
        const words = [...card.querySelectorAll("small, b, .chat-card-detail")].map((el) => el.getBoundingClientRect().bottom - parseFloat(getComputedStyle(el).paddingBottom));
        return {
            state: card.closest("[data-state]").dataset.state, width: box.width, height: box.height, fits: card.scrollHeight <= card.clientHeight,
            pill: pill && { left: pill.left - box.left, right: box.right - pill.right, bottom: box.bottom - pill.bottom, height: pill.height },
            above: pill && pill.top - Math.max(...words), lines: words.length,
        };
    }));
}

// The iPhone's measures (ChatLinkCardParts.swift): 12 px in on each side, 3 px between lines, 10 px above a 34 px
// button, a 64 px photo or a 121.5 px picture. The text's lines are as tall as the app makes them.
const REST = { poll: 195.5, tbh: 195.5, ask: 195.5, quiz: 195.5, add: 146, profile: 146 };
for (const [kind, rest] of Object.entries(REST)) test(`a ${kind} card is one height in every state`, async ({ page }, info) => {
    const all = await cards(page, kind, { profile: PROFILES, quiz: QUIZZES }[kind] || LINKS);
    const line = await page.evaluate(() => parseFloat(getComputedStyle(document.body).lineHeight) / parseFloat(getComputedStyle(document.body).fontSize) || 1.25);
    const { height } = all[0];
    expect(Math.abs(height - rest - line * (12 + 16 * (kind === "poll" ? 2 : 1) + 13))).toBeLessThanOrEqual(1);
    for (const card of all) {
        expect(card, card.state).toMatchObject({ width: 200, height, fits: true });
        // The button: 12 px in on three sides, 10 or more under the words.
        for (const side of ["left", "right", "bottom"]) expect(Math.abs(card.pill[side] - 12), `${card.state} ${side}`).toBeLessThanOrEqual(1);
        expect(card.pill.height).toBe(34);
        expect(card.above, card.state).toBeGreaterThanOrEqual(9.5);
    }
    // A line that isn't there leaves no line behind, and with one the words fill their room.
    expect(all.find(({ state }) => state === "bare").lines).toBe(2);
    const filled = all.find(({ state }) => state === "long");
    expect(Math.abs(filled.above - 10)).toBeLessThanOrEqual(1.5);
    await page.screenshot({ path: info.outputPath(`${kind}.png`) });
});

test("a post's card is one size, and says who and what, not how many views", async ({ page }, info) => {
    const all = await cards(page, "post", POSTS);
    expect(new Set(all.map(({ width, height }) => `${width} ${Math.round(height)}`)).size).toBe(1);
    const video = page.locator('[data-state="video"] a');
    await expect(video).toContainText("@tidepool");
    await expect(video).not.toContainText("48");
    await expect(page.locator('[data-state="photos"] a')).not.toContainText("910");
    expect(await video.getAttribute("aria-label")).not.toMatch(/48|view/i);
    await expect(video.locator(".ui-icon")).toHaveCount(1); // the big play sign
    // Name and caption sit at the bottom, as far in from the left as from below.
    const [left, below] = await video.locator(".chat-post-words").evaluate((el) => {
        const card = el.closest(".chat-link-card").getBoundingClientRect();
        return [el.firstElementChild.getBoundingClientRect().left - card.left, card.bottom - el.lastElementChild.getBoundingClientRect().bottom];
    });
    expect(Math.abs(left - below)).toBeLessThanOrEqual(1);
    await page.screenshot({ path: info.outputPath("post.png") });
});

test("a main profile and a For You profile are one card with their own words", async ({ page }) => {
    await cards(page, "add", { loaded: preview({ title: "Add Maya on Valid", subtitle: "@maya.l", action: "Add", image_style: "avatar", initial: "M" }), failed: "failed", loading: "loading" });
    await expect(page.locator('[data-state="loaded"] a')).toHaveAttribute("aria-label", "Main profile. Add Maya on Valid. @maya.l");
    await expect(page.locator('[data-state="failed"] a')).toContainText("Add me on my main");
    await expect(page.locator('[data-state="failed"] a')).toContainText("Open in Valid");
    await cards(page, "profile", PROFILES);
    const profile = page.locator('[data-state="loaded"] a');
    await expect(profile).toHaveAttribute("aria-label", "For You profile @nightdrives. late drives, louder songs");
    await expect(profile.locator("small")).toHaveText("For You profile");
    await expect(profile).toContainText("View profile");
    await expect(page.locator('[data-state="bare"] .chat-card-detail')).toHaveCount(0);
    await expect(page.locator('[data-state="private"]')).toContainText("Private For You profile");
    await expect(page.locator('[data-state="gone"]')).toContainText("This profile isn't available");
});

test("a group's scores show an initial until a photo does, and when it can't", async ({ page }) => {
    await page.route("**/faces/*", (route) => route.request().url().includes("zoe") ? route.fulfill({ contentType: "image/svg+xml", body: '<svg xmlns="http://www.w3.org/2000/svg" width="9" height="9"/>' }) : route.fulfill({ status: 404 }));
    await cards(page, "quiz", { rows: challenge({ rows: [{ name: "Eli", score: 576, profile_picture_url: "/faces/eli.jpg" }, { name: "Zoe", score: 459, profile_picture_url: "/faces/zoe.jpg" }, { name: "Ava", score: 452 }, { score: 338 }] }), loading: "loading" });
    const faces = page.locator(".chat-quiz-face");
    await expect(faces).toHaveText(["E", "Z", "A", ""]);
    await expect.poll(() => faces.evaluateAll((all) => all.map((face) => face.querySelector("img")?.getAttribute("src") ?? null).map((src) => src && src.split("/").pop()))).toEqual([null, "zoe.jpg", null, "brain.svg"]);
});
