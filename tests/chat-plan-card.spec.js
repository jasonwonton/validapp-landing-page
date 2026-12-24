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
                if (mode === "moved") Object.assign(latest, { chat_id: "chat-friends", kind: "group" });
                if (["expired", "cancelled"].includes(mode)) latest.status = mode;
                if (mode === "stranger") latest.participants = people.slice(1);
                add("notice", "notice", latest, "Time updated");
                add("delayed", "notice", plan, "Earlier update");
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
    // The place carries the iPhone's pin symbol, never an emoji.
    const place = card(page).locator(":scope > span").filter({ hasText: "Secret cafe" });
    await expect(place).toHaveText("Secret cafe");
    await expect(place.locator('[data-ui-icon="map-pin"]')).toBeVisible();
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
