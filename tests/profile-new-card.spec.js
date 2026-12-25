import { test, expect } from "@playwright/test";
import { modulePath } from "./fixtures/app-modules.js";

// The own profile's New card (iOS ProfileNewCard, ProfileNewSummary) and the
// quicker sign-up steps that came with it. `setup` shapes the Inbox's answers.
async function openApp(page, setup = {}, panel = "Profile") {
    await page.goto("/app/?demo=1&signin=1&recap=off&tab=feed&foryou=1");
    await page.evaluate(async ({ module, setup }) => {
        const { DemoAPI } = await import(module);
        const p = DemoAPI.prototype;
        const { getConfig, getPersonalFeed, getTbhOverview } = p;
        window.inbox = { ...setup, asked: [] };
        const read = (name, real, empty) => async function (...args) {
            window.inbox.asked.push(name);
            if (window.inbox.fail) throw new Error("Offline");
            if (window.inbox.empty) return empty;
            return real.apply(this, args);
        };
        p.getConfig = async function () { return { ...await getConfig.call(this), profile_redesign_enabled: true }; };
        const picks = read("picks", getPersonalFeed, []);
        p.getPersonalFeed = async function (...args) {
            const items = structuredClone(await picks.apply(this, args));
            if (window.inbox.revealed) Object.assign(items[0], { voter_name: "Sam Demo", current_user_voted: false });
            return items;
        };
        const none = { items: [] };
        p.getTbhOverview = read("tbhs", getTbhOverview, { pending: none, inbox: none, sent: none, school_feed: none });
        // God Mode's plans: held until window.plans(), or the weekly one only.
        const { getGodModeBilling, demoWebCheckout } = p;
        if (setup.weeklyOnly) p.demoWebCheckout = function () { const { plans, ...rest } = demoWebCheckout.call(this); return rest; };
        const held = new Promise((resolve) => { window.plans = resolve; });
        if (setup.holdPlans) p.getGodModeBilling = async function () { await held; return getGodModeBilling.call(this); };
        const { getInviteStatus } = p;
        if (setup.invited !== undefined) p.getInviteStatus = async function (...args) {
            return { ...await getInviteStatus.apply(this, args), god_mode_invite_progress: setup.invited, god_mode_invite_goal_reached: setup.invited >= 5 };
        };
        // The Ask Me inbox answers from its own demo (app/asks/demo.js).
        if (setup.empty) window.__asksDemoNextAccount = {};
    }, { module: modulePath("demo-api.js"), setup });
    await page.getByRole("button", { name: /^sign in$/i }).first().click();
    await expect(page.locator(".fy-page").first()).toBeVisible({ timeout: 20_000 });
    if (setup.fail) await page.locator("dialog[open] button:visible").first().click();
    if (panel) await page.getByRole("button", { name: panel, exact: true }).click();
}

const asked = (page) => page.evaluate(() => [...window.inbox.asked,
    ...(window.__asksDemoRequests || []).filter((call) => /GET .*anonymous-inbox\?/.test(call)).map(() => "asks")].sort());

test("New shows one order, reuses the Inbox's reads, and asks again only a minute later", async ({ page }) => {
    await openApp(page, {}, null);
    await expect.poll(() => asked(page)).toEqual(["asks", "picks", "tbhs"]);
    await page.getByRole("button", { name: "Profile", exact: true }).click();
    const card = page.locator("#profileNew");
    await expect(card.locator("[data-profile-pick] small")).toHaveText(/^from /);
    await expect(card.locator(".profile-see-who")).toBeVisible();
    // One TBH: the one written to you, before the one asked of you.
    await expect(card.locator("[data-profile-tbh]")).toHaveCount(1);
    const tops = await card.evaluate((host) => [...host.children].map((row) => row.getBoundingClientRect().top));
    expect(tops).toEqual([...tops].sort((a, b) => a - b));
    expect(await asked(page)).toHaveLength(3);

    await page.evaluate(() => { const now = Date.now; Date.now = () => now() + 61_000; });
    await page.getByRole("button", { name: "Play", exact: true }).click();
    await page.getByRole("button", { name: "Profile", exact: true }).click();
    await expect.poll(() => asked(page)).toEqual(["asks", "asks", "picks", "picks", "tbhs", "tbhs"]);

    await card.locator("[data-profile-tbh]").click();
    await expect(page.locator("#tbhDetailDialog, #tbhComposerDialog").locator("visible=true").first()).toBeVisible();
});

test("a revealed pick is named and God Mode is not offered for it", async ({ page }) => {
    await openApp(page, { revealed: true });
    const card = page.locator("#profileNew");
    await expect(card.locator("[data-profile-pick] small")).toHaveText("by Sam Demo");
    await expect(card.locator(".profile-see-who")).toHaveCount(0);
});

// The words of the See who strip, one entry for each line on screen.
const stripLines = (page) => page.locator(".profile-see-who p").evaluate((text) => {
    const lines = new Map(), walk = document.createTreeWalker(text, NodeFilter.SHOW_TEXT);
    while (walk.nextNode()) for (const { 0: word, index } of walk.currentNode.data.matchAll(/\S+/g)) {
        const range = document.createRange();
        range.setStart(walk.currentNode, index);
        range.setEnd(walk.currentNode, index + word.length);
        const top = Math.round(range.getBoundingClientRect().top);
        lines.set(top, [...lines.get(top) || [], word]);
    }
    return [...lines].sort(([a], [b]) => a - b).map(([, words]) => words.join(" "));
});

for (const [name, setup, lines] of [
    ["both plans", {}, ["God Mode shows who", "$9.99/week or $79.99/year", "or invite 4 more friends"]],
    ["both plans, nobody invited yet", { invited: 0 }, ["God Mode shows who", "$9.99/week or $79.99/year", "or invite 5 friends"]],
    ["both plans, 1 friend left", { invited: 4 }, ["God Mode shows who", "$9.99/week or $79.99/year", "or invite 1 more friend"]],
    ["both plans, invites done", { invited: 5 }, ["God Mode shows who", "$9.99/week or $79.99/year"]],
    ["the weekly plan only", { weeklyOnly: true, invited: 5 }, ["God Mode shows who", "$9.99/week"]],
    ["plans not loaded", { holdPlans: true }, ["God Mode shows who", "Invite 4 more friends"]],
]) test(`the See who strip says ${name}`, async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await openApp(page, setup);
    await expect.poll(() => stripLines(page)).toEqual(lines);
});

test("with one price, the See who strip keeps it and the invites in one sentence", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await openApp(page, { weeklyOnly: true });
    await expect(page.locator(".profile-see-who-offer")).toHaveText("$9.99/week or invite 4 more friends");
    await expect(page.locator(".profile-see-who-invite")).toHaveCount(0);
});

for (const width of [320, 360, 390]) for (const scale of [1, 1.3, 1.5]) for (const invited of [2, 5]) test(`See who stays put and whole when the prices arrive: ${width} wide, text x${scale}, ${invited} invited`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    await openApp(page, { holdPlans: true, invited });
    const strip = page.locator(".profile-see-who");
    await expect(strip.locator("p")).toHaveText(invited === 5 ? /shows who\s*$/ : /Invite 3 more friends/);
    // Android's text size: every font grows, widths don't.
    const grow = () => strip.evaluate((node, scale) => { node.style.fontSize = `${13 * scale}px`; node.querySelector("button").style.fontSize = `${16 * scale}px`; }, scale);
    await grow();
    // Inside the strip: while the tab slides in, offsetTop counts from another parent.
    const place = () => strip.evaluate((node) => { const button = node.querySelector("button"), box = button.getBoundingClientRect(), around = node.getBoundingClientRect(); return [node.offsetHeight, Math.round(box.top - around.top), Math.round(box.left - around.left), button.offsetWidth, button.offsetHeight]; });
    const before = await place();
    await page.evaluate(() => window.plans());
    await expect(strip).toContainText("$9.99/week or $79.99/year");
    await grow();
    expect(await place()).toEqual(before);
    const lines = await stripLines(page);
    expect(lines.join(" ")).toBe(`God Mode shows who $9.99/week or $79.99/year${invited === 5 ? "" : " or invite 3 more friends"}`);
    // No word alone on a line, but for the yearly price when nothing follows it and it has no room beside the weekly one.
    expect(lines.filter((line) => !line.includes(" ") && !(invited === 5 && line === "$79.99/year"))).toEqual([]);
    const cut = await strip.evaluate((node) => [node, ...node.querySelectorAll("*")].filter((one) => one.scrollWidth > one.clientWidth + 1 && getComputedStyle(one).display !== "inline").map((one) => one.className || one.tagName));
    expect(cut).toEqual([]);
});

test("nothing yet says what will show here, at the pick's height, and opens Play", async ({ page }) => {
    await openApp(page, { empty: true });
    const card = page.locator("#profileNew");
    await expect(card.locator(".is-empty .profile-new-copy")).toHaveText("Votes and nominations you receive will show up here.");
    await expect(card.locator(".profile-see-who")).toHaveCount(0);
    const empty = await card.locator(".profile-new-pick").evaluate((row) => row.offsetHeight);
    await page.evaluate(() => {
        window.inbox.empty = false;
        const now = Date.now;
        Date.now = () => now() + 61_000;
        document.dispatchEvent(new Event("visibilitychange"));
    });
    await expect(card.locator("[data-profile-pick]")).toBeVisible();
    expect(await card.locator(".profile-new-pick").evaluate((row) => row.offsetHeight)).toBe(empty);
});

test("a first load that fails holds the pick's place and tries again by itself", async ({ page }) => {
    await openApp(page, { fail: true });
    const card = page.locator("#profileNew");
    await expect(card.locator(".is-loading")).toBeVisible();
    await expect(card).not.toContainText("will show up here");
    await page.evaluate(() => { window.inbox.fail = false; });
    await expect(card.locator("[data-profile-pick]")).toBeVisible({ timeout: 15_000 });
});

test("sign-up: a pasted +1 number keeps every digit, and return goes from name to name with the keyboard up", async ({ page }) => {
    await page.goto("/app/?demo=1&signup=1");
    const dialog = page.locator("#signupDialog");
    await dialog.locator('[data-signup-age="16"]').click();
    await dialog.getByRole("button", { name: "Get Started!" }).click();
    await dialog.getByRole("button", { name: "Choose Friends" }).click();
    // No page to continue from: the picks take the step on to the school.
    await expect(dialog.getByRole("heading", { name: "Pick your school" })).toBeVisible();
    await dialog.getByPlaceholder("School, city, or ZIP").fill("90210");
    await dialog.getByRole("option", { name: /Westview High School/ }).click();
    await dialog.locator("#signupSchoolContinue").click();
    await dialog.getByRole("radio", { name: /Senior/ }).click();
    await dialog.locator("#signupGradeContinue").click();
    const phone = dialog.locator("#signupPhone");
    await phone.focus();
    await page.keyboard.insertText("+1 (415) 555-0123");
    await expect(phone).toHaveValue("(415) 555-0123");
    await dialog.locator("[data-signup-step='4'] [data-signup-next]").click();
    const first = dialog.locator("#signupFirstName");
    await expect(first).toBeFocused();
    await expect(first).toHaveAttribute("enterkeyhint", "next");
    await page.keyboard.type("Taylor");
    await page.keyboard.press("Enter");
    await expect(dialog.locator("#signupLastName")).toBeFocused();
    await page.keyboard.type("Jordan");
    await page.keyboard.press("Enter");
    await expect(dialog.locator("#signupUsername")).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(dialog.getByRole("heading", { name: "What's your gender?" })).toBeVisible();
});

test("sign-in: a pasted +1 number is asked whole, then as older fields kept it", async ({ page }) => {
    await page.goto("/app/?demo=1&signin=1");
    await page.evaluate(async (module) => {
        const { DemoAPI } = await import(module);
        window.askedFor = [];
        DemoAPI.prototype.requestLoginVerification = async (number) => {
            window.askedFor.push(number);
            if (number === "4155550123") throw Object.assign(new Error("Not found"), { status: 404 });
            return {};
        };
    }, modulePath("demo-api.js"));
    await page.getByRole("button", { name: "Sign in with phone number" }).click();
    const phone = page.locator("#signInPhone");
    await phone.focus();
    await page.keyboard.insertText("+1 (415) 555-0123");
    await expect(phone).toHaveValue("(415) 555-0123");
    await page.locator("#signInSendCode").click();
    await expect(page.locator("#signInCodeSection")).toBeVisible();
    expect(await page.evaluate(() => window.askedFor)).toEqual(["4155550123", "1415555012"]);
});
