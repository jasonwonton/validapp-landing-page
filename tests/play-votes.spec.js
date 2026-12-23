import { expect, test } from "@playwright/test";
import { modulePath } from "./fixtures/app-modules.js";

// Play votes that can't be sent wait on the device (app/play-votes/), as the
// iPhone's PendingVoteStore and PendingVoteSender keep them.

// Every page of the context answers votes from here, so sends are counted
// across reloads and tabs.
async function server(context) {
    const box = { sent: [], reply: "offline" };
    await context.exposeBinding("__vote", async (_source, body) => {
        box.sent.push(body);
        return box.reply;
    });
    return box;
}

async function openApp(page, { userId = null, query = "" } = {}) {
    await page.goto(`/app/?demo=1&signin=1${query}`);
    await page.evaluate(async ([path, person]) => {
        const { DemoAPI } = await import(path);
        if (person) {
            const login = DemoAPI.prototype.demoLogin;
            DemoAPI.prototype.demoLogin = async function () { const session = await login.call(this); return { ...session, user: { ...session.user, id: person } }; };
        }
        const answer = DemoAPI.prototype.answerQuestion;
        DemoAPI.prototype.answerQuestion = async function (userId, body) {
            window.__api = this;
            const reply = await window.__vote(body);
            if (reply === "offline") throw Object.assign(new Error("Could not reach Valid."), { name: "APIError", status: 0 });
            if (reply === "closed") throw Object.assign(new Error("Question is no longer active"), { name: "APIError", status: 410, detail: "Question is no longer active" });
            return answer.call(this, userId, body);
        };
    }, [modulePath("demo-api.js"), userId]);
    await page.getByRole("button", { name: /^sign in$/i }).click();
    await expect(page.locator("body")).toHaveClass(/authenticated/);
}

const openPlay = (page) => page.getByRole("button", { name: "Play", exact: true }).click();
const choices = (page) => page.locator("#playCard .play-card:not(.play-card-leaving) [data-choice]");
const keys = (box) => new Set(box.sent.map((body) => body.client_request_id)).size;
const waiting = (page) => page.evaluate(() => new Promise((resolve) => {
    const request = indexedDB.open("valid-play-votes", 1);
    request.onupgradeneeded = () => request.result.createObjectStore("votes", { keyPath: "id" });
    request.onsuccess = () => {
        const all = request.result.transaction("votes").objectStore("votes").getAll();
        all.onsuccess = () => { request.result.close(); resolve(all.result.length); };
    };
}));

async function voteOffline(page, box) {
    await openPlay(page);
    await choices(page).first().click();
    await expect(page.locator("#voteFailureBanner")).toContainText("Your vote didn't go through");
    // Three tries at once, all the same vote.
    expect(box.sent.length).toBe(3);
    expect(await waiting(page)).toBe(1);
}

test("a vote cast offline survives leaving, and is sent once on return", async ({ page, context }) => {
    const box = await server(context);
    await openApp(page);
    await voteOffline(page, box);
    // It counts here while it waits: the card moved on and the aura stays.
    await expect(page.locator("#auraCount")).toHaveText("1,287");
    await expect(page.locator("#playProgress")).toHaveText("Question 2 of 4");

    await page.reload();
    // Still offline: the card it answered isn't dealt again.
    await openApp(page);
    await openPlay(page);
    await expect(page.locator("#playProgress")).toHaveText("Question 1 of 3");

    box.reply = "ok";
    box.sent = box.sent.slice(0, 1);
    await page.evaluate(() => dispatchEvent(new Event("online")));
    await expect.poll(() => waiting(page)).toBe(0);
    await page.evaluate(() => dispatchEvent(new Event("online")));
    await page.waitForTimeout(300);
    expect(box.sent.length).toBe(2);
    expect(box.sent[1]).toEqual(box.sent[0]);
});

test("a closed poll ends the vote, with its reason and nothing left to send", async ({ page, context }) => {
    const box = await server(context);
    box.reply = "closed";
    await openApp(page);
    await openPlay(page);
    await choices(page).first().click();
    const banner = page.locator("#voteFailureBanner");
    await expect(banner).toContainText("Question is no longer active");
    await expect(banner.getByRole("button", { name: "Try again" })).toHaveCount(0);
    await expect(page.locator("#auraCount")).toHaveText("1,280");
    expect(await waiting(page)).toBe(0);
    await page.evaluate(() => dispatchEvent(new Event("online")));
    await page.waitForTimeout(300);
    expect(box.sent.length).toBe(1);
});

test("the Sign out button warns, then deletes the waiting vote", async ({ page, context }) => {
    const box = await server(context);
    await openApp(page);
    await voteOffline(page, box);
    await page.getByRole("button", { name: "Profile", exact: true }).click();
    await page.locator("#profileSignOutButton").click();
    const passkey = page.getByRole("button", { name: "Sign Out Anyway" });
    const unsent = page.getByText("You have 1 unsent item that will be discarded.");
    await expect(passkey.or(unsent).first()).toBeVisible();
    if (await passkey.isVisible()) await passkey.click();
    await expect(unsent).toBeVisible();
    await Promise.all([page.waitForEvent("load"), page.getByRole("button", { name: "Sign Out", exact: true }).click()]);
    await expect(page.locator("body")).not.toHaveClass(/authenticated/);
    await expect.poll(() => waiting(page)).toBe(0);
    expect(await page.evaluate(() => localStorage.getItem("valid:playVotesWaiting"))).toBe(null);
});

for (const next of ["the same person", "someone else"]) test(`after an expired session, ${next} signing in ${next === "someone else" ? "deletes" : "sends"} the waiting vote`, async ({ page, context }) => {
    const box = await server(context);
    await openApp(page);
    await voteOffline(page, box);
    const [cast] = box.sent;
    box.reply = "ok";
    box.sent = [];
    // As api.js ends a session the server refused.
    await page.evaluate(() => { window.__api.clearSession(); dispatchEvent(new Event("valid:session-expired")); });
    await expect(page.locator("body")).not.toHaveClass(/authenticated/);
    // Nothing is sent while signed out, and the vote is still here.
    await page.evaluate(() => dispatchEvent(new Event("online")));
    await page.waitForTimeout(300);
    expect(await waiting(page)).toBe(1);
    expect(box.sent).toEqual([]);
    await openApp(page, { userId: next === "someone else" ? "demo-other" : null });
    await expect.poll(() => waiting(page)).toBe(0);
    await page.waitForTimeout(300);
    expect(box.sent).toEqual(next === "someone else" ? [] : [cast]);
});

test("a signed-out start deletes a vote older than a day", async ({ page, context }) => {
    const box = await server(context);
    await openApp(page);
    await voteOffline(page, box);
    await page.evaluate(() => new Promise((resolve) => {
        const request = indexedDB.open("valid-play-votes", 1);
        request.onsuccess = () => {
            const change = request.result.transaction("votes", "readwrite");
            const votes = change.objectStore("votes");
            votes.getAll().onsuccess = (event) => { for (const vote of event.target.result) votes.put({ ...vote, createdAt: vote.createdAt - 86_400_000 }); };
            change.oncomplete = () => { request.result.close(); resolve(); };
        };
    }));
    await page.goto("/app/?demo=1&signin=1");
    await expect.poll(() => waiting(page)).toBe(0);
    await expect.poll(() => page.evaluate(() => localStorage.getItem("valid:playVotesWaiting"))).toBe(null);
});

test("aura spent on a reveal stays spent while a vote waits", async ({ page, context }) => {
    const box = await server(context);
    await openApp(page, { query: "&godmode=1" });
    await voteOffline(page, box);
    await page.evaluate(async (path) => {
        const { DemoAPI } = await import(path);
        DemoAPI.prototype.revealSender = async function () {
            this.profile.aura_points -= 1000;
            return { full_name: "Maya Chen", remaining_reveals: 0, total_aura_points: this.profile.aura_points };
        };
    }, modulePath("demo-api.js"));
    await page.getByRole("button", { name: "Feed", exact: true }).click();
    await page.locator("[data-feed-detail='9001']").click();
    await page.locator("#feedDetailDialog").getByRole("button", { name: /^Reveal who sent this/ }).click();
    await page.getByRole("button", { name: "Use 1 Reveal" }).click();
    await expect(page.locator("#auraCount")).toHaveText("280");
    // The vote lands and the profile is read again: only its own aura is added.
    box.reply = "ok";
    await page.evaluate(() => dispatchEvent(new Event("online")));
    await expect.poll(() => waiting(page)).toBe(0);
    await page.waitForTimeout(300);
    await expect(page.locator("#auraCount")).toHaveText("285");
});

test("with two tabs open, a waiting vote is sent by one of them", async ({ page, context }) => {
    const box = await server(context);
    await openApp(page);
    await voteOffline(page, box);
    const second = await context.newPage();
    await openApp(second);
    await expect.poll(() => box.sent.length).toBe(6);
    await second.waitForTimeout(300);
    box.reply = "ok";
    box.sent = [];
    await Promise.all([page, second].map((tab) => tab.evaluate(() => dispatchEvent(new Event("online")))));
    await expect.poll(() => waiting(page)).toBe(0);
    await page.waitForTimeout(500);
    expect(box.sent.length).toBe(1);
    expect(keys(box)).toBe(1);
    // The tab that cast it stops saying it failed.
    await expect(page.locator("#voteFailureBanner")).toHaveCount(0);
});

test("a nomination that can't be sent gives its cost back until it lands", async ({ page, context }) => {
    const box = await server(context);
    await openApp(page);
    await openPlay(page);
    await page.getByRole("button", { name: /Nominate/ }).click();
    await page.locator("#nominationDialog [data-nomination]").first().click();
    await page.locator("#confirmAuraSpend").click();
    await expect(page.locator("#voteFailureBanner")).toContainText("Your vote didn't go through");
    await expect(page.locator("#nominationDialog")).toBeHidden();
    await expect(page.locator("#playProgress")).toHaveText("Question 2 of 4");
    await expect(page.locator("#auraCount")).toHaveText("1,280");
    box.reply = "ok";
    await page.locator("#voteFailureBanner").getByRole("button", { name: "Try again" }).click();
    await expect.poll(() => waiting(page)).toBe(0);
    await expect(page.locator("#voteFailureBanner")).toHaveCount(0);
    expect(box.sent.every((body) => body.is_nomination)).toBe(true);
    expect(keys(box)).toBe(1);
});
