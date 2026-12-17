import { expect, test } from "@playwright/test";

// SnapAuraRewardLayer: a snap that paid aura updates the total at once and
// floats "+N" the first time each day, per account; never with reduced motion.

async function signIn(page) {
    await page.goto("/app/?demo=1&signin=1");
    await page.getByRole("button", { name: /^sign in$/i }).click();
    await expect(page.getByRole("button", { name: "Feed", exact: true })).toHaveAttribute("aria-current", "page");
}

const award = (page, detail) => page.evaluate((detail) => dispatchEvent(new CustomEvent("valid:snap-aura-awarded", { detail })), detail);

test("the first snap award of the day floats +N; the next ones only update the total", async ({ page }) => {
    await signIn(page);
    await page.getByRole("button", { name: "Play", exact: true }).click();
    await award(page, { userId: "demo-user", amount: 10, total: 1290 });
    const float = page.locator(".snap-aura-float");
    await expect(float).toBeVisible();
    await expect(float).toHaveAttribute("aria-label", "Earned 10 aura");
    await expect(float).toContainText("+10");
    await expect(page.locator("#auraCount")).toHaveText("1,290");
    await expect(float).toHaveCount(0, { timeout: 4_000 });
    await award(page, { userId: "demo-user", amount: 10, total: 1300 });
    await expect(page.locator("#auraCount")).toHaveText("1,300");
    await page.waitForTimeout(200);
    await expect(float).toHaveCount(0);
});

test("another account's award does nothing here, and reduced motion never floats", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await signIn(page);
    await page.getByRole("button", { name: "Play", exact: true }).click();
    await award(page, { userId: "someone-else", amount: 10, total: 9999 });
    await expect(page.locator("#auraCount")).toHaveText("1,280");
    await award(page, { userId: "demo-user", amount: 5, total: null });
    await expect(page.locator("#auraCount")).toHaveText("1,285");
    await page.waitForTimeout(200);
    await expect(page.locator(".snap-aura-float")).toHaveCount(0);
});

test("api.js tells the app when a chat response paid snap aura, for the account in its path", async ({ page }) => {
    await page.goto("/app/?demo=1");
    const events = await page.evaluate(async () => {
        const { ValidAPI } = await import("/app/api.js");
        const seen = [];
        addEventListener("valid:snap-aura-awarded", (event) => seen.push(event.detail));
        const api = new ValidAPI();
        const originalFetch = window.fetch;
        window.fetch = async () => new Response(JSON.stringify({ id: "m1", aura_awarded: 3, total_aura_points: 42 }), { status: 200, headers: { "Content-Type": "application/json" } });
        try {
            await api.request("/users/user-a/chats/chat-1/messages", { method: "POST", body: "{}" }).catch(() => null);
            window.fetch = async () => new Response(JSON.stringify({ id: "m2" }), { status: 200, headers: { "Content-Type": "application/json" } });
            await api.request("/users/user-a/chats/chat-1/messages", { method: "POST", body: "{}" }).catch(() => null);
        } finally {
            window.fetch = originalFetch;
        }
        return seen;
    });
    expect(events).toEqual([{ userId: "user-a", amount: 3, total: 42 }]);
});

test("a float earned under an open media viewer waits until the viewer closes", async ({ page }) => {
    await signIn(page);
    await page.evaluate(() => {
        const viewer = document.createElement("dialog");
        viewer.dataset.chatMediaViewer = "";
        viewer.id = "testViewer";
        document.body.append(viewer);
        viewer.showModal();
    });
    await award(page, { userId: "demo-user", amount: 10, total: 1290 });
    await page.waitForTimeout(300);
    await expect(page.locator(".snap-aura-float")).toHaveCount(0);
    await page.evaluate(() => document.querySelector("#testViewer").close());
    await expect(page.locator(".snap-aura-float")).toBeVisible();
});
