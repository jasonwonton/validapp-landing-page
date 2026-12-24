import { expect, test } from "@playwright/test";
import { modulePath } from "./fixtures/app-modules.js";

// iOS OpensPersonProfile: someone shown by name opens their profile. A voter
// or author who isn't revealed is never a button, and leaves no id in the page.
const SECRET = "secret-person";

async function signIn(page, { feed = null, play = null, query = "" } = {}) {
    await page.goto(`/app/?demo=1&signin=1&recap=off${query}`);
    await page.evaluate(async ({ feed, play, path }) => {
        const { DemoAPI } = await import(path);
        if (feed) {
            const read = DemoAPI.prototype.getPersonalFeed;
            DemoAPI.prototype.getPersonalFeed = function (...args) {
                Object.assign(this.personalFeed[0], feed);
                return read.apply(this, args);
            };
        }
        if (play) {
            DemoAPI.prototype.getPlayQuestions = async () => ({ questions: [{ id: 990042, question_text: "Who gives the best advice?", image_url: "../assets/app/pencil-clipboard.webp", ...play }] });
        }
    }, { feed, play, path: modulePath("demo-api.js") });
    await page.getByRole("button", { name: /^sign in$/i }).click();
    await expect(page.locator("[data-feed-detail='9001']")).toBeVisible();
}

const profile = (page) => page.locator("#classmateProfileDialog");
const poll = (page) => page.locator("#feedDetailDialog");
const revealed = { voter_id: "classmate-1", voter_name: "Maya Chen", voter_profile_picture_url: "../assets/app/anonymous.webp" };

test("a revealed voter's name in the Inbox opens their profile, not the poll", async ({ page }) => {
    await signIn(page, { feed: revealed });
    const row = page.locator("[data-feed-detail='9001']");
    await row.getByRole("button", { name: "by Maya Chen", exact: true }).click();
    await expect(profile(page)).toBeVisible();
    await expect(profile(page)).toContainText("Maya Chen");
    await expect(poll(page)).toBeHidden();
});

test("'Sent by' on the poll page opens the profile, and Back returns to the poll", async ({ page }) => {
    await signIn(page, { feed: revealed });
    await page.getByRole("button", { name: /^Open poll details: Who always knows/ }).focus();
    await page.keyboard.press("Enter");
    await poll(page).getByRole("button", { name: /Sent by Maya Chen/ }).click();
    await expect(profile(page)).toContainText("Maya Chen");
    await page.goBack();
    await expect(profile(page)).toBeHidden();
    await expect(poll(page)).toContainText("Sent by Maya Chen");
});

test("a voter just revealed can be opened at once", async ({ page }) => {
    await signIn(page, { query: "&godmode=1" });
    await page.locator("[data-feed-detail='9001'] .feed-question").click();
    await expect(poll(page).locator("[data-opens-person]")).toHaveCount(0);
    await page.locator("#revealFeedSenderButton").click();
    await page.getByRole("button", { name: "Use 1 Reveal" }).click();
    await poll(page).getByRole("button", { name: /Sent by Maya Chen/ }).click();
    await expect(profile(page)).toContainText("Maya Chen");
});

for (const [who, name] of [["hidden", null], ["blank", ""]]) {
    test(`a ${who} voter is no button and leaves no id in the page`, async ({ page }) => {
        // The server sends no id either; an older response that did must not show it.
        await signIn(page, { feed: { voter_id: SECRET, voter_name: name }, query: "&godmode=1" });
        const row = page.locator("[data-feed-detail='9001']");
        await expect(row.locator(".feed-answer")).toHaveText("from a 👧💗 Sophomore (M)");
        await expect(row.locator("[data-opens-person]")).toHaveCount(0);
        await row.locator(".feed-answer").click();
        await expect(poll(page)).toBeVisible();
        await expect(profile(page)).toBeHidden();
        await expect(poll(page).locator("[data-opens-person]")).toHaveCount(0);
        expect(await page.evaluate((id) => document.documentElement.outerHTML.includes(id), SECRET)).toBe(false);
    });
}

test("a name without an account, and your own, stay plain text", async ({ page }) => {
    await signIn(page, { feed: { ...revealed, voter_id: null } });
    const row = page.locator("[data-feed-detail='9001']");
    await expect(row.locator(".feed-answer")).toHaveText("by Maya Chen");
    await expect(row.locator("[data-opens-person]")).toHaveCount(0);
    await signIn(page, { feed: { ...revealed, voter_id: "demo-user" } });
    await expect(row.locator(".feed-answer")).toHaveText("by Maya Chen");
    await expect(row.locator("[data-opens-person]")).toHaveCount(0);
});

test("School names a voter without a way to open them, as on iPhone", async ({ page }) => {
    await signIn(page);
    await page.evaluate(async (path) => {
        const { DemoAPI } = await import(path);
        const read = DemoAPI.prototype.getSchoolFeed;
        DemoAPI.prototype.getSchoolFeed = async function (...args) {
            return (await read.apply(this, args)).map((item) => ({ ...item, voter_id: "classmate-4", voter_name: "Eli Brooks" }));
        };
    }, modulePath("demo-api.js"));
    await page.getByRole("button", { name: "School", exact: true }).click();
    const row = page.locator("[data-feed-detail='9003']");
    await expect(row.locator(".feed-answer")).toHaveText("from Eli Brooks");
    await expect(row.locator("[data-opens-person]")).toHaveCount(0);
});

test("a revealed voter whose account is gone says so, with nothing of theirs left", async ({ page }) => {
    await signIn(page, { feed: revealed });
    await page.evaluate(async (paths) => {
        const [{ DemoAPI }, { APIError }] = await Promise.all(paths.map((path) => import(path)));
        DemoAPI.prototype.getProfile = async () => { throw new APIError("User not found", 404, "User not found"); };
    }, [modulePath("demo-api.js"), modulePath("api.js")]);
    await page.locator("[data-feed-detail='9001']").getByRole("button", { name: "by Maya Chen" }).click();
    await expect(profile(page).getByRole("heading", { name: "This account isn't available" })).toBeVisible();
    await expect(profile(page).getByText("Maya")).toHaveCount(0);
});

// Who asked: the poll page and Play read the same fields under different names.
const pollAuthor = ({ id, name, anonymous = false, revealed = false }) => ({
    question_school_id: 1, question_is_user_submitted: true, question_is_anonymous: anonymous,
    question_submitted_by_user_id: id, question_submitted_by_display_name: name, question_submitter_revealed: revealed,
});
const playAuthor = ({ id, name, anonymous = false, revealed = false }) => ({
    is_school_question: true, is_user_submitted: true, is_anonymous: anonymous,
    submitted_by_user_id: id, submitted_by_name: name, question_submitter_revealed: revealed,
});
const asked = [
    ["the poll page", async (page, author) => {
        await signIn(page, { feed: pollAuthor(author) });
        await page.locator("[data-feed-detail='9001'] .feed-question").click();
        return poll(page).locator(".poll-submitter-row");
    }],
    ["Play", async (page, author) => {
        await signIn(page, { play: playAuthor(author) });
        await page.getByRole("button", { name: "Play", exact: true }).click();
        return page.locator("#playCard .question-attribution");
    }],
];
for (const [where, open] of asked) {
    test(`${where}: a question's author opens their profile`, async ({ page }) => {
        const row = await open(page, { id: "classmate-3", name: "Ava Patel" });
        await row.getByRole("button", { name: /Question submitted by\s*Ava Patel/ }).click();
        await expect(profile(page)).toContainText("Ava Patel");
        await page.goBack();
        await expect(row).toContainText("Ava Patel");
    });

    test(`${where}: an anonymous author you revealed opens their profile`, async ({ page }) => {
        const row = await open(page, { id: "classmate-3", name: "Ava Patel", anonymous: true, revealed: true });
        await row.locator("[data-opens-person]").click();
        await expect(profile(page)).toContainText("Ava Patel");
    });

    test(`${where}: an anonymous author is no button and leaves no id in the page`, async ({ page }) => {
        // The server sends neither; an older response that did must not show them.
        const row = await open(page, { id: SECRET, name: "Jamie Rivera", anonymous: true });
        await expect(row).toContainText("Someone at your school");
        await expect(row.locator("[data-opens-person]")).toHaveCount(0);
        await row.getByText("Someone at your school").click();
        await expect(profile(page)).toBeHidden();
        const html = await page.evaluate(() => document.documentElement.outerHTML);
        expect(html).not.toContain(SECRET);
        expect(html).not.toContain("Jamie Rivera");
    });

    test(`${where}: your own named question stays plain text`, async ({ page }) => {
        const row = await open(page, { id: "demo-user", name: "Jules Rivera" });
        await expect(row).toContainText("Jules Rivera");
        await expect(row.locator("[data-opens-person]")).toHaveCount(0);
    });
}
