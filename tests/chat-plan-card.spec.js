import { expect, test } from "@playwright/test";
import { modulePath } from "./fixtures/app-modules.js";

const card = page => page.locator(".chat-plan-live");
const requests = page => page.evaluate(() => window.planRequests);
async function openRoom(page, mode = "ok") {
    await page.goto("/app/?demo=1&signin=1&recap=off&social=1");
    await page.evaluate(async ({ path, mode }) => {
        const { DemoAPI } = await import(path);
        const api = DemoAPI.prototype, messages = api.getChatMessages, request = api.request, config = api.getConfig;
        window.planRequests = [];
        api.getConfig = async function (...args) {
            const result = await config.apply(this, args);
            if (mode === "off") result.plans_enabled = false;
            if (mode === "no-pics") result.plans_memento_enabled = false;
            return result;
        };
        api.getBlockedUsers = async () => mode === "blocked" ? [{ user_id: "classmate-2" }] : [];
        api.getChatMessages = async function (user, chat, options) {
            if (chat === "chat-noah" && !this.inserted) {
                this.inserted = true;
                const items = this.chatMessages[chat];
                const people = [{ user_id: user, first_name: "Jules" }, { user_id: "classmate-2", first_name: "Noah" }];
                const organizer = people[mode === "member" ? 1 : 0];
                const suggestion = { id: "proposal", ...people[1], when: { kind: "after_school", timezone: "UTC" } };
                const plan = { id: "boba", chat_id: chat, kind: "one_on_one", status: "active", organizer_user_id: organizer.user_id,
                    activity: { key: "boba", label: "Get boba", emoji: "🧋" }, participant_count: 2,
                    participants: people, updated_at: "2026-12-01T01:00:00Z", when: { kind: "next_week", confirmed: false } };
                const add = (id, role, value, body) => items.push({ ...items.at(-1), id, kind: "system",
                    room_sequence: items.at(-1).room_sequence + 1, body, status: "active", plan_message_role: role,
                    plan_id: "boba", plan: value });
                add("old-card", "card", plan, "Made a plan");
                add("boba-card", "card", plan, "Plan updated");
                const latest = { ...plan, updated_at: "2026-12-01T02:00:00Z", where: "Secret cafe",
                    when: { kind: "this_weekend", confirmed: mode === "member" }, time_suggestion: mode === "member" ? null : suggestion };
                // Starts 30 minutes before the plan: now, or three seconds from now.
                if (["soon", "soon-added", "starting"].includes(mode)) Object.assign(latest, { time_suggestion: null,
                    when: { kind: "exact", confirmed: true, at: new Date(Date.now() + (mode === "starting" ? 1_803_000 : 600_000)).toISOString() } });
                if (mode === "moved") Object.assign(latest, { chat_id: "chat-friends", kind: "group" });
                if (["expired", "cancelled"].includes(mode)) latest.status = mode;
                if (mode === "stranger") latest.participants = people.slice(1);
                add("notice", "notice", latest, "Time updated");
                add("delayed", "notice", plan, "Earlier update");
                const pics = { "added": 1, "soon-added": 1, "full": 20 }[mode] || 0;
                for (let i = 0; i < pics; i++) items.push({ ...items.at(-1), id: "pic-" + i, client_request_id: "pic-" + i, kind: "photo", body: null,
                    room_sequence: items.at(-1).room_sequence + 1, plan: null, plan_id: null, plan_message_role: null, sender_user_id: user,
                    viewer_is_sender: true, photo_image_url: "../assets/AppIconV2.png", plan_memento: { plan_id: "boba" } });
                window.plan = { ...latest, organizer, spots_left: 4, viewer_role: mode === "member" ? "member" : "organizer",
                    viewer_invite_state: "accepted", time_suggestions: mode === "stale" ? [] : [suggestion] };
                if (mode === "revoked") window.plan.viewer_role = "invitee";
                if (mode === "relocated") window.plan.chat_id = "chat-friends";
                if (mode === "removed") window.plan.participants = people.slice(1);
                if (mode === "ended") window.plan.status = "expired";
                if (mode === "changed") window.plan.updated_at = "2026-12-01T04:00:00Z";
                if (mode === "newer") window.plan.time_suggestions.push({ ...suggestion, id: "second" });
            }
            return messages.call(this, user, chat, options);
        };
        api.request = async function (url, options) {
            if (url.endsWith("/plans/eligibility")) {
                window.eligible = JSON.parse(options.body);
                return { people: [], spots_left: 4, daily_invites_left: 3, max_recipients: 50 };
            }
            if (!url.includes("/plans/boba")) return request.call(this, url, options);
            window.planRequests.push([url, options?.method, options?.body ? JSON.parse(options.body) : null]);
            if (mode === "late") await new Promise(resolve => { window.resumePlan = resolve; });
            if (mode === "fresh") {
                const row = this.chatMessages["chat-noah"].find(m => m.id === "notice");
                row.plan = { ...row.plan, updated_at: "2026-12-01T05:00:00Z", where: "Fresh location" };
                throw { status: 403 };
            }
            if (mode === "forbidden") throw { status: 403 };
            if (mode === "missing") throw { status: 404 };
            if (url.endsWith("/hangout")) return { plan_id: "boba", view: "member", role: "organizer", title: "Boba", people: [], pics: [], videos: [],
                chat_id: "chat-noah", can_add: true, can_add_from_library: true, pics_left: 20 };
            if (options?.method === "PUT") {
                if (mode === "wrong-write") return { ...window.plan, chat_id: "chat-friends", where: "Other room" };
                if (mode.startsWith("retry")) {
                    window.plan = mode === "retry" ? { ...window.plan, chat_id: "chat-friends", where: "Other room" }
                        : { ...window.plan, viewer_role: "invitee", viewer_invite_state: "pending" };
                    throw { status: 503 };
                }
                if (mode === "block") await new Promise(resolve => { window.resumePlan = resolve; });
                return { ...window.plan, updated_at: "2026-12-01T04:00:00Z", where: "New location",
                    participants: window.plan.participants.slice(0,1), time_suggestions: [], when: { kind: "after_school", confirmed: true } };
            }
            return window.plan;
        };
    }, { path: modulePath("demo-api.js"), mode });
    await page.getByRole("button", { name: /^sign in$/i }).first().click();
    await page.getByRole("button", { name: "Chats", exact: true }).click();
    await page.getByRole("button", { name: /Noah Williams/ }).first().click();
    await expect(page.locator('[data-list-key="boba-card"]')).toBeVisible();
}

for (const colorScheme of ["light", "dark"]) test("newest card reflects the freshest notice without a request in " + colorScheme, async ({ page }, info) => {
    await page.emulateMedia({ colorScheme, reducedMotion: "reduce" });
    await page.setViewportSize({ width: 340, height: 720 });
    await openRoom(page);
    await expect(card(page)).toHaveCount(1);
    await expect(page.locator('[data-list-key="old-card"] button')).toHaveCount(0);
    await expect(card(page)).toContainText("This weekend");
    await expect(card(page)).toContainText("Secret cafe");
    await expect(card(page)).toContainText("Noah suggested After school?");
    await expect(card(page).getByRole("button", { name: "Invite friends" })).toBeVisible();
    expect(await requests(page)).toEqual([]);
    await page.screenshot({ path: info.outputPath("chat-plan-card-" + colorScheme + ".png"), scale: "css", animations: "disabled" });
    await card(page).getByRole("button", { name: "Sounds good" }).evaluate(b => { b.click(); b.click(); });
    await expect.poll(async () => (await requests(page)).length).toBe(2);
    await expect(card(page)).toContainText("After school · set");
    await expect(card(page)).toContainText("New location", { timeout: 1200 });
    await expect(card(page)).not.toContainText("Noah");
    await expect(card(page)).not.toContainText("Sounds good");
    expect((await requests(page))[1]).toEqual([expect.stringMatching(/\/plans\/boba\/time$/), "PUT", { suggestion_id: "proposal" }]);
});

test("participant edits a confirmed time without an automatic save", async ({ page }) => {
    await openRoom(page, "member");
    await card(page).getByRole("button", { name: "Change time" }).click();
    await expect(page.locator('#plansScreen [data-plan="save"]')).toBeVisible();
    expect(await requests(page)).toHaveLength(1);
});

for (const mode of ["blocked","stranger","expired","cancelled","moved","off"]) test("protects private plan details for " + mode, async ({ page }) => {
    await openRoom(page, mode);
    await expect(page.getByText("Secret cafe")).toHaveCount(0);
    await expect(page.getByText("Sounds good")).toHaveCount(0);
    expect(await requests(page)).toEqual([]);
    if (mode === "moved") {
        await expect(card(page)).toContainText("Moved to the 🧋 Get boba chat");
        await card(page).getByRole("button", { name: "Open", exact: true }).click();
        await expect.poll(() => page.url()).toContain("chat-friends");
    } else if (["expired","cancelled"].includes(mode)) {
        await expect(card(page)).toContainText(mode === "expired" ? "This plan has ended" : "This plan was cancelled");
    } else await expect(card(page)).toHaveCount(0);
});

for (const mode of ["stale", "changed", "newer", "revoked", "late"]) test("does not confirm a suggestion when " + mode, async ({ page }) => {
    await openRoom(page, mode);
    await card(page).getByRole("button", { name: "Sounds good" }).click();
    if (mode === "late") {
        await page.waitForFunction(() => !!window.resumePlan);
        await page.locator('#plansScreen [data-plan="back"]').click();
        await page.evaluate(() => window.resumePlan());
        await expect(page.locator("#plansScreen")).toHaveCount(0);
    } else {
        await expect(page.locator("#plansScreen")).toBeVisible();
        await expect(page.locator("#plansScreen")).not.toContainText("Loading…");
        if (mode === "revoked") await expect(page.locator("#plansScreen")).not.toContainText("Secret cafe");
    }
    expect(await requests(page)).toHaveLength(1);
});

test("the plus opens the current plan picker without sending an invitation", async ({ page }) => {
    await openRoom(page);
    await card(page).getByRole("button", { name: "Invite friends" }).click();
    await expect(page.locator('#plansScreen [data-plan="send-invite"]')).toBeDisabled();
    expect(await page.evaluate(() => window.eligible.plan_id)).toBe("boba");
    expect(await requests(page)).toHaveLength(1);
});

for (const mode of ["revoked", "removed", "relocated", "ended", "forbidden", "missing", "retry", "retry-demoted", "wrong-write", "block"]) test("redacts invalidated plan after " + mode, async ({ page }) => {
    await openRoom(page, mode);
    await card(page).getByRole("button", { name: "Sounds good" }).click();
    const sheet = page.locator("#plansScreen");
    if (mode.startsWith("retry")) await sheet.getByRole("button", { name: "Try again" }).click();
    if (mode === "block") {
        await page.waitForFunction(() => !!window.resumePlan);
        await page.evaluate(() => {
            window.dispatchEvent(new CustomEvent("valid:block-change", { detail: { viewerId: "demo-user", personId: "classmate-2", blocked: true } }));
            window.resumePlan();
        });
    }
    await expect(sheet).toBeVisible();
    await expect(sheet).not.toHaveAttribute("aria-busy", "true");
    expect(await sheet.innerText()).not.toMatch(/Secret cafe|New location|Other room/);
    await sheet.locator('[data-plan="back"]').click();
    await expect(sheet).toHaveCount(0);
    expect(await card(page).count()).toBe(0);
    expect((await requests(page)).map(row => row[1])).toEqual(mode.startsWith("retry") ? ["GET", "PUT", "GET"] :
        ["block", "wrong-write"].includes(mode) ? ["GET", "PUT"] : ["GET"]);
});

test("a fresher authorized notice can replace the rejected version on return", async ({ page }) => {
    await openRoom(page, "fresh");
    await card(page).getByRole("button", { name: "Sounds good" }).click();
    await expect(page.locator("#plansScreen")).toContainText("This plan isn't available");
    await expect(card(page)).toHaveCount(0);
    await page.locator('#plansScreen [data-plan="back"]').click();
    await expect(card(page)).toContainText("Fresh location");
    expect(await requests(page)).toHaveLength(1);
});

test("the card says what a Hangout is once, then opens it to add a pic and comes back", async ({ page }) => {
    await openRoom(page, "member");
    await expect(card(page)).toContainText("Everyone's pics from the plan go into one Hangout.");
    await card(page).getByRole("button", { name: "Got it" }).click();
    await expect(card(page)).toContainText("📸 Add your pic to the Hangout when you're there");
    await card(page).getByRole("button", { name: "Add to the Hangout" }).click();
    const sheet = page.locator("#plansScreen");
    await expect(sheet.getByRole("button", { name: "Add a pic" })).toBeVisible();
    await expect(sheet.getByRole("button", { name: "Add from camera roll" })).toBeVisible();
    expect(await requests(page)).toEqual([[expect.stringMatching(/\/plans\/boba\/hangout$/), "GET", null]]);
    await sheet.locator('[data-plan="back"]').click();
    await expect(sheet).toHaveCount(0);
    await expect(card(page)).toBeVisible();
});

for (const [mode, words] of [["added", "Add another"], ["full", "In the Hangout"], ["no-pics", null]]) test("the card's Hangout button when " + mode, async ({ page }) => {
    await openRoom(page, mode);
    await expect(card(page).getByRole("button", { name: "Sounds good" })).toBeVisible();
    await expect(card(page).getByRole("button", { name: /Add/ })).toHaveCount(mode === "added" ? 1 : 0);
    if (words) await expect(card(page)).toContainText(words);
    else await expect(card(page)).not.toContainText("Hangout");
});

const prompt = page => page.getByRole("region", { name: "It's time. Add to the Hangout for Get boba" });
test("at the plan's time the chat asks for a pic, until Not now", async ({ page }) => {
    await openRoom(page, "soon");
    await expect(prompt(page)).toContainText("It's time — add to the Hangout");
    await prompt(page).getByRole("button", { name: "Not now" }).click();
    await expect(prompt(page)).toHaveCount(0);
    // Closed for this plan and time, not only until the next draw.
    await page.locator(".chat-room-screen [data-chat-list]").click();
    await page.getByRole("button", { name: /Noah Williams/ }).first().click();
    await expect(card(page)).toBeVisible();
    await expect(prompt(page)).toHaveCount(0);
});

test("Take it now opens the Hangout, and the card comes by itself when it is time", async ({ page }) => {
    await openRoom(page, "starting");
    await expect(prompt(page)).toHaveCount(0);
    await expect(prompt(page)).toBeVisible({ timeout: 6000 });
    await prompt(page).getByRole("button", { name: "Take it now" }).click();
    await expect(page.locator("#plansScreen").getByRole("button", { name: "Add a pic" })).toBeVisible();
    await page.locator('#plansScreen [data-plan="back"]').click();
    await expect(page.locator("#plansScreen")).toHaveCount(0);
    await expect(prompt(page)).toHaveCount(0);
});

for (const mode of ["soon-added", "member"]) test("nobody is asked for a pic when " + mode, async ({ page }) => {
    await openRoom(page, mode);
    await expect(card(page).getByRole("button", { name: mode === "member" ? "Add to the Hangout" : "Add another" })).toBeVisible();
    await expect(prompt(page)).toHaveCount(0);
});
