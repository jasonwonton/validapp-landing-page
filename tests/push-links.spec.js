import { createHash } from "node:crypto";
import { expect, test } from "@playwright/test";
import { modulePath } from "./fixtures/app-modules.js";

// A tapped push's link (six7 app/services/web_push.py; app.js routeToAppURL,
// routes/push-links.js): each `open=` lands on the iPhone's screen from a
// closed app, an open one and a signed-out one, and a push for another
// account (`r`) only opens the app. The worker's side is node-tested
// (service-worker-notifications.test.mjs).

const hint = (id) => createHash("sha256").update(id).digest("hex").slice(0, 12);
const MINE = hint("demo-user"), OTHER = hint("someone-else");
const SELECTED = "d4000000-0000-4000-8000-000000000001", SECOND = "d4000000-0000-4000-8000-000000000021";
const POST = "c3000000-0000-4000-8000-000000000003", LEO = "a1000000-0000-4000-8000-000000000002";
const DEMO = "demo=1&recap=off&hangouts=1&fychat=1&fysetup=two";

const tab = (page, name) => page.getByRole("button", { name, exact: true });
const plans = (page) => page.locator("#plansScreen");
const messages = (page) => page.locator(".fy-dm:not(.hidden)");
const forYou = (page) => page.evaluate(() => window.__validForYou.debug().requests);
const covered = (page) => page.locator(".detail-screen:not(.hidden), dialog[open]");

async function signIn(page, query, demo = DEMO) {
    await page.goto(`/app/?${demo}&signin=1&${query}`);
    await page.getByRole("button", { name: /^sign in$/i }).first().click();
}
/** The app is open on a tab; the worker hands it the tapped link. */
async function openApp(page, on = "Profile", demo = DEMO) {
    await signIn(page, "tab=feed", demo);
    await expect(page.locator(".fy-page").first()).toBeVisible({ timeout: 20_000 });
    await tab(page, on).click();
    await expect(tab(page, on)).toHaveAttribute("aria-current", "page");
}
const tap = (page, query) => page.evaluate((url) => navigator.serviceWorker.dispatchEvent(new MessageEvent("message", {
    data: { type: "VALID_NOTIFICATION_CLICK", url },
})), `/app/?signin=1&${query}`);

const expectCleanURL = (page) => expect.poll(() => [...new URL(page.url()).searchParams.keys()]
    .filter((name) => ["open", "r", "bell", "notification", "identity_id", "post_id", "plan_id", "for_you_chat_id", "comment_id"].includes(name))).toEqual([]);

const LINKS = {
    for_you_post: [`tab=feed&open=for_you_post&post_id=${POST}&bell=1`, (page) => page.locator(`.fy-post-route:not(.hidden) [data-fy-page="${POST}"]`)],
    for_you_profile: [`tab=feed&open=for_you_profile&identity_id=${LEO}`, (page) => page.locator(".fy-profile-screen:not(.hidden) .fy-profile-handle").getByText("@leo_on_keys")],
    for_you_follow_requests: [`tab=feed&open=for_you_follow_requests&identity_id=${SELECTED}`, (page) => page.locator(".fy-requests-screen:not(.hidden)").getByRole("heading", { name: "Follow requests" })],
    for_you_chat: [`tab=feed&open=for_you_chat&for_you_chat_id=room-1&identity_id=${SECOND}`, (page) => messages(page).getByText("As @jules.plays")],
    for_you_chat_requests: [`tab=feed&open=for_you_chat_requests&identity_id=${SECOND}`, (page) => messages(page).locator("[data-title]").getByText("Requests")],
    hangout: ["tab=chats&open=hangout&plan_id=invite", (page) => plans(page).getByText("Get boba")],
    hangouts: ["tab=chats&open=hangouts", (page) => plans(page).getByText("Get boba")],
    votes_are_in: ["notification=feed&tab=feed&open=votes_are_in", (page) => page.locator("#votesAreInScreen:not(.hidden)")],
    ask_me_prompt: ["notification=inbox&open=ask_me_prompt", (page) => page.locator("#askMePromptScreen:not(.hidden)")],
    inbox: ["notification=inbox&open=inbox", (page) => page.locator('[data-inbox-filter="all"][aria-pressed="true"]')],
    "inbox (an older server's)": ["tab=feed&open=inbox", (page) => page.locator('[data-inbox-filter="all"][aria-pressed="true"]')],
    submit_question: ["tab=profile&open=submit_question", (page) => page.locator("#questionDialog:not(.hidden)")],
    friend_requests: ["tab=chats&open=friend_requests", (page) => page.locator(".detail-screen:not(.hidden)").filter({ hasText: "Friends" })],
    // A made filter that is ready (service-worker.js).
    activity: ["tab=feed&open=activity", (page) => page.locator("#activityScreen:not(.hidden)").getByText("Disco ball is ready")],
};

for (const [name, [query, screen]] of Object.entries(LINKS)) {
    test(`open=${name} survives sign-in and opens its screen`, async ({ page }) => {
        await signIn(page, `${query}&r=${MINE}`);
        await expect(screen(page).first()).toBeVisible({ timeout: 15_000 });
        await expectCleanURL(page);
    });
    test(`open=${name} opens its screen in the running app`, async ({ page }) => {
        await openApp(page);
        await tap(page, `${query}&r=${MINE}`);
        await expect(screen(page).first()).toBeVisible({ timeout: 15_000 });
        await expectCleanURL(page);
    });
}

test("another account's tap leaves the running app exactly where it is", async ({ page }) => {
    await openApp(page);
    const before = { url: page.url(), entries: await page.evaluate(() => history.length) };
    for (const [query] of Object.values(LINKS)) await tap(page, `${query}&r=${OTHER}`);
    for (const query of ["tab=chats&chat=chat-noah", "tab=feed&story=someone-elses"]) await tap(page, `${query}&r=${OTHER}`);
    await page.waitForTimeout(1200);
    await expect(covered(page)).toHaveCount(0);
    await expect(tab(page, "Profile")).toHaveAttribute("aria-current", "page");
    expect({ url: page.url(), entries: await page.evaluate(() => history.length) }).toEqual(before);
});

for (const [name, query] of Object.entries({ hangout: LINKS.hangout[0], "a chat": "tab=chats&chat=chat-noah", votes_are_in: LINKS.votes_are_in[0] })) {
    test(`signing in to another account than ${name}'s push was for only opens the app`, async ({ page }) => {
        await signIn(page, `${query}&r=${OTHER}`);
        await expect(tab(page, "Feed")).toHaveAttribute("aria-current", "page");
        await expect(page.locator(".fy-page").first()).toBeVisible({ timeout: 20_000 });
        await page.waitForTimeout(800);
        await expect(covered(page)).toHaveCount(0);
        await expectCleanURL(page);
        expect(new URL(page.url()).searchParams.has("chat")).toBe(false);
    });
}

test("an unknown open=, and a For You or Hangout link without r, land on the link's tab with nothing over it", async ({ page }) => {
    await openApp(page);
    for (const query of [`tab=chats&open=something_new&r=${MINE}`, "tab=chats&open=toString", "tab=chats&open=constructor"]) {
        await tap(page, query);
        await expect(tab(page, "Chats")).toHaveAttribute("aria-current", "page");
        await expectCleanURL(page);
        await tab(page, "Profile").click();
    }
    await tap(page, "tab=chats&open=hangout&plan_id=invite");
    await tap(page, `tab=feed&open=for_you_chat&for_you_chat_id=room-1&identity_id=${SECOND}`);
    await page.waitForTimeout(800);
    await expect(covered(page)).toHaveCount(0);
});

test("a chat push for this account opens the chat and drops r", async ({ page }) => {
    await openApp(page);
    await tap(page, `tab=chats&chat=chat-noah&r=${MINE}`);
    await expect(page.locator(".chat-room-title strong")).toContainText("Noah");
    await expectCleanURL(page);
    await signIn(page, `tab=chats&chat=chat-noah&r=${MINE}`);
    await expect(page.locator(".chat-room-title strong")).toContainText("Noah");
    await expectCleanURL(page);
});

test("a bell push's tap is reported once, with the post only", async ({ page }) => {
    await openApp(page);
    await page.evaluate(async (path) => {
        const { DemoAPI } = await import(path);
        const request = DemoAPI.prototype.request;
        window.openedReports = [];
        DemoAPI.prototype.request = function (route, options) {
            if (!route.endsWith("/post-notifications/opened")) return request.call(this, route, options);
            window.openedReports.push([route, options.method, options.body]);
            return Promise.resolve({ counted: true });
        };
    }, modulePath("demo-api.js"));
    await tap(page, `${LINKS.for_you_post[0]}&r=${MINE}`);
    await expect(LINKS.for_you_post[1](page)).toBeVisible();
    await tap(page, `tab=feed&open=for_you_post&post_id=${POST}&r=${MINE}`);
    await expect(LINKS.for_you_post[1](page)).toBeVisible();
    expect(await page.evaluate(() => window.openedReports)).toEqual([["/users/demo-user/post-notifications/opened", "POST", JSON.stringify({ post_id: POST })]]);
});

// ForYouInboxPushOpener / ForYouChatPushRoomScreen.
test("a message for another of my For You profiles opens over the tab as that profile, with Done, and selects nothing", async ({ page }, info) => {
    await openApp(page);
    await tap(page, `${LINKS.for_you_chat[0]}&r=${MINE}`);
    await expect(messages(page).getByText("Loved your latest sketch!")).toBeVisible();
    await expect(tab(page, "Profile")).toHaveAttribute("aria-current", "page");
    await expect(messages(page).getByRole("button", { name: "Back" })).toHaveCount(0);
    const calls = (await forYou(page)).filter((call) => call.path.includes("/for-you-chats/room-1"));
    expect(calls.length).toBeGreaterThan(0);
    for (const call of calls) expect(call.body?.identity_id ?? new URL(call.path, "https://x").searchParams.get("identity_id")).toBe(SECOND);
    for (const colorScheme of ["light", "dark"]) for (const [width, height] of [[412, 915], [320, 568]]) {
        await page.emulateMedia({ colorScheme });
        await page.setViewportSize({ width, height });
        await page.screenshot({ path: info.outputPath(`room-done-${width}-${colorScheme}.png`), animations: "disabled", scale: "css" });
    }
    await messages(page).getByRole("button", { name: "Done" }).click();
    await expect(messages(page)).toHaveCount(0);
    await expect(tab(page, "Profile")).toHaveAttribute("aria-current", "page");
    expect((await forYou(page)).filter((call) => call.method === "PUT" && call.path.endsWith("/for-you-profile-selection"))).toEqual([]);
});

test("requests for another of my For You profiles: Done, no way into its chats, and Back from a request returns to them", async ({ page }, info) => {
    await openApp(page);
    await tap(page, `${LINKS.for_you_chat_requests[0]}&r=${MINE}`);
    const screen = messages(page);
    await expect(screen.locator(".dm-entry")).toHaveCount(1);
    await expect(screen.locator("[data-folder=inbox]")).toHaveCount(0);
    for (const colorScheme of ["light", "dark"]) for (const [width, height] of [[412, 915], [320, 568]]) {
        await page.emulateMedia({ colorScheme });
        await page.setViewportSize({ width, height });
        await page.screenshot({ path: info.outputPath(`requests-done-${width}-${colorScheme}.png`), animations: "disabled", scale: "css" });
    }
    await screen.locator(".dm-row").click();
    await expect(screen.getByText("Loved your latest sketch!")).toBeVisible();
    await screen.getByRole("button", { name: "Back" }).click();
    await expect(screen.getByRole("button", { name: "Done" })).toBeVisible();
    await screen.getByRole("button", { name: "Done" }).click();
    await expect(messages(page)).toHaveCount(0);
});

for (const how of ["cold", "warm"]) test(`a message for the profile Chats shows opens in Chats, its inbox under the room (${how})`, async ({ page }) => {
    await openApp(page);
    await page.evaluate((id) => localStorage.setItem("valid:pwa:v1:demo-user:chat-account", JSON.stringify({ savedAt: Date.now(), data: id })), SELECTED);
    const query = `tab=feed&open=for_you_chat&for_you_chat_id=room-1&identity_id=${SELECTED}&r=${MINE}`;
    if (how === "warm") await tap(page, query);
    else await signIn(page, query);
    await expect(messages(page).getByText("Loved your latest sketch!")).toBeVisible({ timeout: 15_000 });
    await expect(tab(page, "Chats")).toHaveAttribute("aria-current", "page");
    await messages(page).getByRole("button", { name: "Back" }).click();
    await expect(messages(page).locator("[data-dm-accounts]")).toContainText("@jules.fy");
    await expect(messages(page).locator(".dm-entry").first()).toBeVisible();
    await messages(page).getByRole("button", { name: "Back" }).click();
    await expect(messages(page)).toHaveCount(0);
    await expect(page.locator("[data-chat-accounts]")).toBeVisible();
    await expectCleanURL(page);
});

test("a profile that isn't mine opens no chat", async ({ page }) => {
    await openApp(page);
    await tap(page, `tab=feed&open=for_you_chat&for_you_chat_id=room-1&identity_id=${LEO}&r=${MINE}`);
    await expect(page.locator("#toast")).toContainText("Couldn't open this chat.");
    await expect(messages(page)).toHaveCount(0);
    expect((await forYou(page)).filter((call) => call.path.includes("/for-you-chats/"))).toEqual([]);
});

test("no banner for the For You room on screen; another room's banner opens it", async ({ page }) => {
    await openApp(page);
    const link = (room) => `/app/?signin=1&tab=feed&open=for_you_chat&for_you_chat_id=${room}&identity_id=${SECOND}&r=${MINE}`;
    const push = (room) => page.evaluate(([url, id]) => navigator.serviceWorker.dispatchEvent(new MessageEvent("message", {
        data: { type: "VALID_PUSH_FOREGROUND", payload: { title: "@leo_on_keys", body: "New message", type: "profile_chat_message", url, forYouChatId: id } },
    })), [link(room), room]);
    await tap(page, link("room-1").split("signin=1&")[1]);
    await expect(messages(page).getByText("Loved your latest sketch!")).toBeVisible();
    const banner = page.locator("#inAppPushBanner.visible");
    await push("room-1");
    await page.waitForTimeout(300);
    await expect(banner).toHaveCount(0);
    await push("room-3");
    await expect(banner).toBeVisible();
    await banner.click();
    await expect.poll(() => page.locator(".fy-dm:not(.hidden)").getAttribute("data-for-you-chat")).toBe("room-3");
});

test("a push for another account never shows its words here", async ({ page }) => {
    await openApp(page);
    const push = (hint, title) => page.evaluate(([url, title]) => navigator.serviceWorker.dispatchEvent(new MessageEvent("message", {
        data: { type: "VALID_PUSH_FOREGROUND", payload: { title, body: "New message", url } },
    })), [`/app/?signin=1&tab=chats${hint}`, title]);
    const banner = page.locator("#inAppPushBanner.visible");
    await push("&r=000000000000", "Someone else's");
    await page.waitForTimeout(500);
    await expect(page.locator("#inAppPushBanner")).toHaveCount(0);
    await push(`&r=${MINE}`, "Mine");
    await expect(banner).toContainText("Mine");
    // Today's server sends some links without the hint.
    await push("", "Older link");
    await expect(banner).toContainText("Older link");
});

test("a Hangout opened over a chat goes Back to that chat", async ({ page }) => {
    await openApp(page, "Chats");
    await page.locator('[data-open-chat="chat-noah"]').first().click();
    await expect(page.locator(".chat-room-title strong")).toContainText("Noah");
    await tap(page, `${LINKS.hangout[0]}&r=${MINE}`);
    await expect(plans(page).getByText("Get boba")).toBeVisible();
    await page.goBack();
    await expect(plans(page)).toHaveCount(0);
    await expect(page.locator(".chat-room-title strong")).toContainText("Noah");
});

test("with Hangouts and For You off, their links open the tab and ask the server nothing", async ({ page }) => {
    await signIn(page, "tab=feed", "demo=1&recap=off");
    await expect(tab(page, "Feed")).toHaveAttribute("aria-current", "page");
    for (const name of ["hangout", "hangouts", "for_you_chat", "for_you_chat_requests", "for_you_post"]) await tap(page, `${LINKS[name][0]}&r=${MINE}`);
    await page.waitForTimeout(800);
    await expect(covered(page)).toHaveCount(0);
});

// A closed app with a live session: the account comes from the cookie.
test.describe("a closed app that is still signed in", () => {
    const A = "3f2b6c1e-8d4a-4b7e-9c2f-1a2b3c4d5e6f";
    async function serve(page) {
        const asked = [];
        await page.route("**/api/v1/**", (route) => {
            const path = new URL(route.request().url()).pathname.replace(/^\/api\/v1/, "");
            asked.push(path);
            const json = (body, status = 200) => route.fulfill({ status, json: body });
            if (path === "/auth/session") return json({ user: { id: A } });
            if (path === "/config") return json({ enable_chats: true, enable_web_chats: true, votes_are_in_enabled: false });
            if (path === `/users/${A}`) return json({ id: A, first_name: "Fixture" });
            if (path === `/users/${A}/profile`) return json({ user_id: A, first_name: "Fixture", last_name: "One", username: "fixture_one", aura_points: 10 });
            if (path === `/users/${A}/classmates/status`) return json({ is_unlocked: true, lock_reasons: [], votes_cast: 0, required_votes: 0 });
            if (path === `/users/${A}/feed`) return json([]);
            if (path === `/users/${A}/chats`) return json({ items: [] });
            return json({ detail: "not mocked" }, 404);
        });
        return asked;
    }
    const link = (r) => `/app/?signin=1&tab=chats&chat=5b1f0000-0000-4000-8000-000000000001&r=${r}`;

    test("opens its own push's chat", async ({ page }) => {
        const asked = await serve(page);
        await page.goto(link(hint(A)));
        await expect(tab(page, "Chats")).toHaveAttribute("aria-current", "page");
        await expect.poll(() => asked.some((path) => path.includes("/chats/5b1f0000"))).toBe(true);
        await expectCleanURL(page);
    });

    test("opens on the Feed for another account's push and never asks for its chat", async ({ page }) => {
        const asked = await serve(page);
        await page.goto(link(OTHER));
        await expect(tab(page, "Feed")).toHaveAttribute("aria-current", "page");
        await page.waitForTimeout(800);
        expect(asked.filter((path) => path.includes("5b1f0000"))).toEqual([]);
        expect(new URL(page.url()).searchParams.has("chat")).toBe(false);
        await expectCleanURL(page);
    });
});
