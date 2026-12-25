import { expect, test } from "@playwright/test";
import { modulePath } from "./fixtures/app-modules.js";

const pollToken = "demo-poll-9001";
const pollURL = `https://validapp.lol/p/${pollToken}`;
const postId = "c3000000-0000-4000-8000-000000000003";
const shareToken = "Abc123_-xy";

test.beforeEach(async ({ page, baseURL }) => {
    const origin = new URL(baseURL).origin;
    await page.context().route("**/*", route =>
        new URL(route.request().url()).origin === origin ? route.continue() : route.abort());
    await page.goto("/app/?demo=1&signin=1&recap=off&foryou=1");
    await page.evaluate(async path => {
        const { DemoAPI } = await import(path);
        const resolvePoll = DemoAPI.prototype.resolveSharedPoll;
        window.linkOpens = [];
        DemoAPI.prototype.resolveSharedPoll = async function(token) {
            window.linkOpens.push(["poll", token]);
            if (window.delayedPoll) await window.delayedPoll;
            return resolvePoll.call(this, token);
        };
        DemoAPI.prototype.reportPostShareOpen = async (token, post) => {
            window.linkOpens.push(["post", token, post]);
            return { ok: true };
        };
    }, modulePath("demo-api.js"));
    await page.getByRole("button", { name: /^sign in$/i }).first().click();
    await page.getByRole("button", { name: "Chats", exact: true }).click();
    await page.getByRole("button", { name: /Noah Williams/ }).first().click();
});

async function sendLink(page, url) {
    await page.locator(".chat-composer textarea").fill(url);
    await page.getByRole("button", { name: "Send message", exact: true }).click();
    const link = page.locator(`.chat-bubble a[href="${url}"]`).first();
    await expect(link).toBeVisible();
    return link;
}

test("a poll shared in chat opens its detail in this window", async ({ page }) => {
    const link = await sendLink(page, pollURL);
    await link.click();
    await expect(page.locator("#feedDetailDialog")).toBeVisible();
    expect(await page.evaluate(() => window.linkOpens)).toEqual([["poll", pollToken]]);
    expect(page.context().pages()).toHaveLength(1);
    await page.locator("[data-close-feed-detail]").click();
    await expect(page.locator(".chat-composer textarea")).toBeEditable();
    await expect(link).toBeVisible();
});

test("a For You link in chat opens that post and credits its share once", async ({ page }) => {
    const link = await sendLink(page, `https://validapp.lol/v/${postId}?s=${shareToken}`);
    await link.click();
    await expect(page.locator(`.fy-post-route:not(.hidden) [data-fy-page="${postId}"]`)).toBeVisible();
    expect(await page.evaluate(() => window.linkOpens)).toEqual([["post", shareToken, postId]]);
    expect(page.context().pages()).toHaveLength(1);
});

test("a TBH in chat opens the viewer's copy in this window", async ({ page }) => {
    const link = await sendLink(page, "https://validapp.lol/tbh/demo-tbh-tbh-response-1");
    await link.click();
    await expect(page.locator("#tbhDetailDialog")).toBeVisible();
    expect(page.context().pages()).toHaveLength(1);
});

test("a For You profile link opens the linked identity", async ({ page }) => {
    const link = await sendLink(page, "https://validapp.lol/u/a1000000-0000-4000-8000-000000000001");
    await link.click();
    await expect(page.locator(".fy-profile-screen:not(.hidden) .fy-profile-handle")).toContainText("@maya.makes");
    expect(page.context().pages()).toHaveLength(1);
});

test("an Ask Me link opens the recipient's composer with the share token without sending", async ({ page }) => {
    const link = await sendLink(page, `https://validapp.lol/a/demo-theog?s=${shareToken}`);
    await link.click();
    const composer = page.locator("#askComposerScreen");
    await expect(composer.getByRole("heading", { name: "Message Theo" })).toBeVisible();
    await expect(composer.getByRole("button", { name: "Send" })).toBeDisabled();
    expect(await page.evaluate(() => window.__askClassmatesRequests.filter(call => call.includes(" /a/"))))
        .toEqual([`GET /a/demo-theog/context?s=${shareToken}`]);
    expect(page.context().pages()).toHaveLength(1);
});

test("an Add link opens that classmate's profile without sending a request", async ({ page }) => {
    const link = await sendLink(page, "https://validapp.lol/add/lena.o");
    await link.click();
    const profile = page.locator("#classmateProfileDialog");
    await expect(profile).toBeVisible();
    await expect(profile.locator("#classmateProfileCard h3")).toHaveText("Lena Ortiz");
    await expect(profile.locator("[data-friend-profile-act=add]")).toBeVisible();
    expect(await page.evaluate(() => window.__validFriendsDemo.requests.filter(item =>
        item.method === "POST" && item.path.endsWith("/people/requests")))).toEqual([]);
    expect(await page.evaluate(() => localStorage.getItem("valid:addLink.pending.v1"))).toBeNull();
    expect(page.context().pages()).toHaveLength(1);
});

async function expectStillInChats(page) {
    await expect(page.locator("#chatsPanel")).toBeVisible();
    await expect(page.locator("#feedPanel")).toBeHidden();
    await expect(page.locator("#feedDetailDialog")).toBeHidden();
    await expect(page).not.toHaveURL(/notification=|question_answer_id=|poll=/);
    expect(await page.evaluate(() => localStorage.getItem("valid:sharedLink.pending.v1"))).toBeNull();
    expect(page.context().pages()).toHaveLength(1);
}

test("a poll resolving after leaving the room cannot open the inbox or queue a later link", async ({ page }) => {
    const link = await sendLink(page, pollURL);
    await page.evaluate(() => {
        window.delayedPoll = new Promise(resolve => { window.releasePoll = resolve; });
    });
    await link.click();
    await expect.poll(() => page.evaluate(() => window.linkOpens)).toEqual([["poll", pollToken]]);
    expect(await page.evaluate(() => localStorage.getItem("valid:sharedLink.pending.v1"))).toBeNull();
    await page.locator('[data-chat-screen="room"] [data-chat-list]').click();
    const room = page.getByRole("button", { name: /Noah Williams/ }).first();
    await expect(room).toBeVisible();
    await page.evaluate(() => {
        window.releasePoll();
        return new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    });
    await expectStillInChats(page);
    await expect(room).toBeVisible();
    await expect(page.locator("#toast")).not.toHaveText("Couldn't open that link");
});

test("a missing poll explains the failure and leaves the room usable", async ({ page }) => {
    const link = await sendLink(page, "https://validapp.lol/p/unknown-token-123");
    await link.click();
    await expect(page.locator("#toast")).toHaveText("Couldn't open that link");
    await expectStillInChats(page);
    await expect(page.locator(".chat-composer textarea")).toBeEditable();
});

// Observe the bubble handler's decision, then cancel the browser's default
// action so the test never follows an external link or launches another tab.
async function watchDefaultAction(page) {
    await page.evaluate(() => {
        window.chatLinkClicks = [];
        window.addEventListener("click", event => {
            if (!event.target.closest(".chat-bubble a[href]")) return;
            window.chatLinkClicks.push(event.defaultPrevented);
            event.preventDefault();
        });
    });
}

for (const url of [
    `https://validapp.lol.example.org/p/${pollToken}`,
    `https://validapp.lol/v/not-a-uuid?s=${shareToken}`,
]) {
    test(`chat leaves ${url} to the browser`, async ({ page }) => {
        const link = await sendLink(page, url);
        await watchDefaultAction(page);
        await link.click();
        expect(await page.evaluate(() => window.chatLinkClicks)).toEqual([false]);
        expect(await page.evaluate(() => window.linkOpens)).toEqual([]);
        await expect(page.locator(".chat-composer textarea")).toBeVisible();
    });
}

test("a modifier or non-primary click on a poll keeps native link behavior", async ({ page }) => {
    const link = await sendLink(page, pollURL);
    await watchDefaultAction(page);
    await link.click({ modifiers: ["Shift"] });
    // Some engines emit only auxclick for middle clicks. Exercise the button
    // check on click itself so this also catches a missing button guard.
    await link.dispatchEvent("click", { button: 1 });
    expect(await page.evaluate(() => window.chatLinkClicks)).toEqual([false, false]);
    expect(await page.evaluate(() => window.linkOpens)).toEqual([]);
    await expect(page.locator(".chat-composer textarea")).toBeVisible();
});

test("an in-app link shows its card in both themes without crediting a tap", async ({ page }, info) => {
    const link = await sendLink(page, pollURL);
    await expect(link).toContainText("Most likely to win a dance battle");
    await expect(link).toContainText("See poll");
    await expect(link).not.toContainText(pollToken);
    expect((await link.boundingBox()).height).toBeGreaterThanOrEqual(44);
    for (const colorScheme of ["light", "dark"]) {
        await page.emulateMedia({ colorScheme });
        await expect(page.locator("html")).toHaveAttribute("data-theme", colorScheme);
        await page.screenshot({ path: info.outputPath("chat-share-" + colorScheme + ".png"), scale: "css", animations: "disabled" });
    }
    expect(await page.evaluate(() => window.linkOpens)).toEqual([]);
});

test("a card keeps its size from loading to loaded, and says when the link opens nothing", async ({ page }) => {
    await page.evaluate(async path => {
        const { DemoAPI } = await import(path);
        const request = DemoAPI.prototype.request;
        const wait = new Promise(done => { window.answerPreviews = done; });
        DemoAPI.prototype.request = async function(route, ...rest) {
            if (route.includes("/link-previews")) await wait;
            return request.call(this, route, ...rest);
        };
    }, modulePath("demo-api.js"));
    const link = await sendLink(page, "https://validapp.lol/p/demo-gone-1");
    await expect(link.locator(".is-loading")).toBeVisible();
    const before = await link.boundingBox();
    await page.evaluate(() => window.answerPreviews());
    await expect(link).toContainText("This link isn't available");
    await expect(link).toContainText("Not available");
    const after = await link.boundingBox();
    expect([after.width, after.height]).toEqual([before.width, before.height]);
    await expect(link).toHaveCSS("pointer-events", "none");
});

test("a card whose details can't load still opens its link", async ({ page }) => {
    await page.evaluate(async path => {
        const { DemoAPI } = await import(path);
        const request = DemoAPI.prototype.request;
        DemoAPI.prototype.request = async function(route, ...rest) {
            if (route.includes("/link-previews")) throw new Error("offline");
            return request.call(this, route, ...rest);
        };
    }, modulePath("demo-api.js"));
    const link = await sendLink(page, pollURL);
    await expect(link).toContainText("A poll on Valid");
    await expect(link).toContainText("Open in Valid");
    await link.click();
    await expect(page.locator("#feedDetailDialog")).toBeVisible();
});

for (const [kind, url, screen, body] of [
    ["poll", pollURL, "#feedDetailDialog", "#feedDetailBody"],
    ["TBH", "https://validapp.lol/tbh/demo-tbh-tbh-response-1", "#tbhDetailDialog", "#tbhDetailBody"],
]) {
    test("session expiry clears a chat " + kind + " and its details", async ({ page }) => {
        await (await sendLink(page, url)).click();
        await expect(page.locator(screen)).toBeVisible();
        await expect(page.locator(body)).not.toBeEmpty();
        await page.evaluate(() => window.dispatchEvent(new Event("valid:session-expired")));
        await expect(page.locator(screen)).toBeHidden({ timeout: 800 });
        await expect(page.locator(body)).toBeEmpty({ timeout: 800 });
    });
}

const challengeCode = "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee";

async function quizFixture(page) {
    await page.evaluate(async path => {
        const { DemoAPI } = await import(path);
        const request = DemoAPI.prototype.request;
        DemoAPI.prototype.request = async function(path, options) {
            if (path !== "/school-quiz/play") return request.call(this, path, options);
            const action = JSON.parse(options.body);
            window.linkOpens.push(action);
            if (action.op === "rating") {
                if (window.legacy && action.challenge) throw { status: 422 };
                return { rating: 1288, challenger: { name: "Maya", profile_picture_url: "/quiz/brain.svg", rating: 1364 } };
            }
            if (window.legacy && action.challenge) throw { status: 404 };
            return { phase: "result", mode: "friend", match: "ticket", score: 410, rival_score: 320, correct: 4 };
        };
    }, modulePath("demo-api.js"));
    return page.getByRole("dialog", { name: "Smartest School" });
}

test("Smartest School opens the permitted challenge preview and returns to chat", async ({ page }, info) => {
    const game = await quizFixture(page);
    const link = await sendLink(page, "https://validapp.lol/quiz/?c=" + challengeCode);
    await link.click();
    await expect(game.getByText("Can you beat Maya?")).toBeVisible();
    // An older server sends no score to beat. The rating never takes its place.
    await expect(game).not.toContainText("Elo");
    await expect(game.locator(".sq-hero .sq-avatar img")).toHaveAttribute("src", /brain.svg/);
    for (const colorScheme of ["light", "dark"]) {
        await page.emulateMedia({ colorScheme });
        await page.screenshot({ path: info.outputPath("member-quiz-" + colorScheme + ".png"), scale: "css", animations: "disabled" });
    }
    expect(await page.evaluate(() => window.linkOpens)).toEqual([{ op: "rating", challenge: challengeCode }]);
    await game.getByRole("button", { name: "Play", exact: true }).click();
    await expect.poll(() => page.evaluate(() => window.linkOpens.at(-1))).toEqual({ op: "join", challenge: challengeCode });
    await game.getByRole("button", { name: "Close" }).click();
    await expect(page.locator(".chat-room-title strong")).toHaveText("Noah Williams");
    // The picture page's address opens the same challenge.
    await (await sendLink(page, "https://validapp.lol/quiz/c/" + challengeCode)).click();
    await expect(game.getByText("Can you beat Maya?")).toBeVisible();
    expect(await page.evaluate(() => window.linkOpens.at(-1))).toEqual({ op: "rating", challenge: challengeCode });
    await game.getByRole("button", { name: "Close" }).click();
    await page.locator(".chat-composer textarea").fill("validapp.lol/quiz");
    await page.getByRole("button", { name: "Send message", exact: true }).click();
    await page.locator('.chat-bubble a[href="https://validapp.lol/quiz"]').click();
    await expect(game.getByText("Which school is the smartest?")).toBeVisible();
    expect(page.context().pages()).toHaveLength(1);
    await page.evaluate(() => window.dispatchEvent(new Event("valid:session-expired")));
    await expect(game).toBeHidden();
});

test("a challenge's card opens it with this chat, and asks again once it has been played", async ({ page }, info) => {
    const game = await quizFixture(page);
    await page.evaluate(async path => {
        const { DemoAPI } = await import(path);
        const request = DemoAPI.prototype.request;
        window.reads = [];
        DemoAPI.prototype.request = async function(path, options) {
            if (path.includes("/link-previews?")) {
                window.reads.push(new URL(path, location.origin).searchParams.get("room"));
                return { kind: "quiz", available: true, title: "Can you beat me?", action: window.reads.length > 1 ? "See scores" : "Play now", image_style: "tiles", emoji: "🧠" };
            }
            if (path.startsWith("/school-quiz/scores?")) {
                window.linkOpens.push(path);
                return { score: 459, seen: true, plays: 1, entries: [], challenger: { name: "Zoe" } };
            }
            return request.call(this, path, options);
        };
    }, modulePath("demo-api.js"));
    const link = await sendLink(page, "https://validapp.lol/quiz/c/" + challengeCode);
    const card = link.locator(".chat-link-card");
    await expect(card.locator("small")).toHaveText("Trivia");
    await expect(card.locator(".chat-card-words b")).toHaveText("Can you beat me?");
    await expect(card.locator(".chat-card-pill")).toHaveText("Play now");
    await expect(card.locator(".chat-card-picture")).toHaveText("Smartest School");
    await page.screenshot({ path: info.outputPath("card.png"), scale: "css" });
    await link.scrollIntoViewIfNeeded();
    const before = await link.boundingBox();
    await link.click();
    await expect(game.getByText("Can you beat Zoe?")).toBeVisible();
    expect(await page.evaluate(() => window.linkOpens)).toEqual([`/school-quiz/scores?challenge=${challengeCode}&room=chat-noah`]);
    await game.getByRole("button", { name: "Close" }).click();
    await expect(card.locator(".chat-card-pill")).toHaveText("See scores");
    expect(await page.evaluate(() => window.reads)).toEqual(["chat-noah", "chat-noah"]);
    expect(await link.boundingBox()).toEqual(before);
});

test("Smartest School still plays on legacy servers and leaves an expired challenge inside Valid", async ({ page }) => {
    const game = await quizFixture(page);
    await page.evaluate(() => { window.legacy = true; });
    await (await sendLink(page, "https://validapp.lol/quiz/?c=" + challengeCode)).click();
    await expect(game.getByText("Can you beat me?")).toBeVisible();
    await game.getByRole("button", { name: "Play", exact: true }).click();
    await game.getByRole("button", { name: "New match" }).click();
    await expect.poll(() => page.evaluate(() => window.linkOpens.at(-1))).toEqual({ op: "join" });
    expect(page.context().pages()).toHaveLength(1);
});
