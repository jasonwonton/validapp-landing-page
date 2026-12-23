import { openForYouInbox } from "./fixtures/chat-accounts.js";
import { expect, test } from "@playwright/test";
import { modulePath } from "./fixtures/app-modules.js";

const actor = "d4000000-0000-4000-8000-000000000001";
const peer = "a1000000-0000-4000-8000-000000000002";
const dm = page => page.locator(".fy-dm");
const button = (page, name) => dm(page).getByRole("button", { name, exact: true });
const calls = page => page.evaluate(() => window.__validForYou.debug().requests.filter(r => /for-you-(profiles\/search|chats)/.test(r.path)));

async function start(page) {
    await page.setViewportSize({ width: 320, height: 568 });
    await page.goto("/app/?demo=1&signin=1&recap=off&tab=chats&fychat=1");
    await page.getByRole("button", { name: /^sign in$/i }).first().click();
    await openForYouInbox(page);
    await button(page, "New message").click({ timeout: 3500 });
    const field = dm(page).getByRole("searchbox", { name: "Search For You profiles" });
    await expect(field).toBeFocused();
    return field;
}

test("New message looks up handles as the selected profile, and Back restores search", async ({ page }, info) => {
    const field = await start(page);
    await expect(dm(page)).toContainText("As @jules.fy you can message");
    await field.fill("  @leo ");
    const result = button(page, "Message @leo_on_keys");
    await expect(result).toBeVisible();
    const searches = (await calls(page)).filter(r => r.path.includes("profiles/search"));
    expect(searches).toHaveLength(1);
    expect(searches[0].path).toMatch(/\/for-you-profiles\/search\?q=leo&limit=20$/);
    for (const theme of ["light", "dark"]) {
        await page.evaluate(theme => document.documentElement.dataset.theme = theme, theme);
        expect(await dm(page).evaluate(n => n.scrollWidth <= n.clientWidth && n.scrollHeight <= n.clientHeight)).toBe(true);
        expect((await result.boundingBox()).height).toBeGreaterThanOrEqual(44);
        await page.screenshot({ path: info.outputPath("new-message-" + theme + ".png"), animations: "disabled" });
    }
    await result.click();
    await expect(button(page, "Show")).toBeVisible();
    await expect(dm(page)).not.toContainText("Hidden fixture");
    const writes = (await calls(page)).filter(r => r.method === "POST" && r.path.endsWith("/for-you-chats"));
    expect(writes).toHaveLength(1);
    expect(writes[0].body).toMatchObject({ identity_id: actor, peer_identity_id: peer, client_request_id: expect.any(String) });
    await button(page, "Back").click();
    await expect(field).toHaveValue("  @leo ");
    await expect(result).toBeVisible();
    await button(page, "Back").click();
    await expect(button(page, "New message")).toBeVisible();
});

test("newest search wins, filters self, escapes bios, retries offline and clears empty prefixes", async ({ page }) => {
    const field = await start(page);
    await page.evaluate(async ({ path, actor }) => {
        const { api } = (await import(path)).forYouScreens();
        const original = api.request;
        window.queries = [];
        api.request = (url, options) => {
            if (!url.includes("for-you-profiles/search")) return original(url, options);
            const q = new URL(url, location.origin).searchParams.get("q");
            window.queries.push(q);
            if (q === "old") return new Promise(resolve => {
                window.pending = options.signal;
                window.finish = () => resolve({ profiles: [{ id: "z", username: "old" }] });
            });
            if (q === "retry" && window.queries.filter(key => key === q).length === 1) return Promise.reject(new Error());
            return { profiles: q === "empty" ? [] : [{ id: actor, username: "self" },
                { id: "a", username: "retry", bio: "<img src=x>", school_email_verified: true }] };
        };
    }, { path: modulePath("for-you/profile-gate.js"), actor });
    await field.fill("first");
    await field.fill("old");
    await expect.poll(() => page.evaluate(() => window.queries)).toEqual(["old"]);
    await field.fill("retry");
    await expect(dm(page)).toContainText("Couldn’t search right now.");
    await button(page, "Try again").click();
    await expect(button(page, "Message @retry")).toBeVisible();
    expect(await page.evaluate(() => { window.finish(); return window.pending.aborted; })).toBe(true);
    await expect(dm(page).locator(".dm-row")).toHaveCount(1);
    await expect(dm(page).locator(".dm-row")).toContainText("<img src=x>");
    await expect(dm(page).locator(".dm-row img")).toHaveCount(0);
    await expect(dm(page).locator('[aria-label="School email verified"]')).toBeVisible();
    await field.fill("empty");
    await expect(dm(page)).toContainText("No For You profiles start with @empty.");
    await field.fill("@");
    await expect(dm(page).getByRole("status")).toBeEmpty();
    await expect(dm(page).locator(".dm-row")).toHaveCount(0);
    expect(await page.evaluate(() => window.queries)).toEqual(["old", "retry", "retry", "empty"]);
});

test("an unavailable room, a pause and a lost open stay in search and never expose or duplicate a room", async ({ page }) => {
    const field = await start(page);
    await page.evaluate(async path => {
        const { api } = (await import(path)).forYouScreens();
        const original = api.request;
        window.openAttempts = [];
        api.request = async (url, options) => {
            if (!url.endsWith("/for-you-chats") || options.method !== "POST") return original(url, options);
            window.openAttempts.push(options.body);
            switch (window.openAttempts.length) {
                case 1: throw { status: 404, detail: { code: "chat_unavailable", message: "Hidden reason" } };
                case 2: throw { status: 404, detail: { code: "for_you_messaging_paused", message: "Account paused" } };
                case 3: throw { status: 429, detail: { code: "new_people_limit", message: "New chats limited" } };
                case 4: return { ...await original(url, options), identity_id: "other" };
                case 5: await original(url, options); throw new Error("lost");
                default: return original(url, options);
            }
        };
    }, modulePath("for-you/profile-gate.js"));
    await field.fill("leo");
    const result = button(page, "Message @leo_on_keys");
    for (const msg of ["You can’t message @leo_on_keys right now.", "Account paused", "New chats limited", "Couldn't open this chat.", "Couldn't open this chat."]) {
        await result.click();
        await expect(dm(page).getByRole("status")).toHaveText(msg);
        await expect(dm(page).locator("textarea")).toHaveCount(0);
    }
    expect((await calls(page)).filter(r => /\/(read|messages)(\?|$)/.test(r.path))).toHaveLength(0);
    await result.click();
    await expect(button(page, "Show")).toBeVisible();
    const attempts = await page.evaluate(() => window.openAttempts);
    expect(attempts).toHaveLength(6);
    expect(attempts[4].client_request_id).toBeTruthy();
    expect(attempts[4]).toEqual(attempts[5]);
});

test("switching profiles aborts opening, ignores the late response and never reads", async ({ page }) => {
    const field = await start(page);
    await page.evaluate(async path => {
        const { api } = (await import(path)).forYouScreens();
        const original = api.request;
        api.request = (url, options) => {
            if (!url.endsWith("/for-you-chats") || options.method !== "POST") return original(url, options);
            window.pending = options.signal;
            return new Promise(resolve => {
                window.finish = async () => resolve(await original(url, options));
            });
        };
    }, modulePath("for-you/profile-gate.js"));
    await field.fill("leo");
    const result = button(page, "Message @leo_on_keys");
    await result.click();
    await expect(result).toBeDisabled();
    expect(await page.evaluate(async () => {
        window.dispatchEvent(new CustomEvent("valid:for-you-profiles"));
        await window.finish();
        return window.pending.aborted;
    })).toBe(true);
    await expect(dm(page)).toHaveCount(0);
    expect((await calls(page)).filter(r => /\/(read|messages)(\?|$)/.test(r.path))).toHaveLength(0);
});

test("browser Back unwinds room, search, then inbox without leaving the app", async ({ page }) => {
    const field = await start(page);
    await field.fill("leo");
    await button(page, "Message @leo_on_keys").click();
    await expect(button(page, "Show")).toBeVisible();
    await page.goBack();
    await expect(field).toHaveValue("leo", { timeout: 2000 });
    await expect(button(page, "Message @leo_on_keys")).toBeVisible();
    await page.goBack();
    await expect(button(page, "New message")).toBeVisible();
    await page.goBack();
    await expect(dm(page)).toHaveCount(0);
    await expect(page.locator("[data-chat-accounts]")).toBeVisible();
});

test("a parent turning off profile interactions closes stale search before room access", async ({ page }) => {
    const field = await start(page);
    await field.fill("leo");
    const result = button(page, "Message @leo_on_keys");
    await expect(result).toBeVisible();
    await page.evaluate(async path => {
        const { api } = (await import(path)).forYouScreens();
        const original = api.request;
        api.request = async (url, options) => {
            if (url.endsWith("/for-you-chats") && options.method === "POST") {
                throw { status: 403, detail: { code: "for_you_profile_parent_off" } };
            }
            return original(url, options);
        };
    }, modulePath("for-you/profile-gate.js"));
    await result.click();
    await expect(dm(page)).toHaveCount(0, { timeout: 2000 });
    await expect(field).toHaveCount(0);
    expect((await calls(page)).filter(r => /\/(read|messages)(\?|$)/.test(r.path))).toHaveLength(0);
});
