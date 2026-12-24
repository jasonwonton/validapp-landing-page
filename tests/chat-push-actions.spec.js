import { expect, test } from "@playwright/test";

// Reply and Mark as Read on a chat notification, in the real browser: what the
// worker hands Chromium, and what the page tells the worker about the badge.
// What each button then does is node-tested
// (scripts/tests/service-worker-notification-actions.test.mjs).
test.skip(({ browserName }) => browserName !== "chromium", "CDP push delivery is Chromium-only");

const ME = "00000000-0000-4000-8000-000000000001", CHAT = "10000000-0000-4000-8000-000000000001";
const message = {
    title: "Weekend Crew", body: "Maya: where are you?", type: "chat_message", tag: `valid-chat-${CHAT}`,
    url: `/app/?signin=1&tab=chats&chat=${CHAT}&r=11e594f48195`,
    data: { type: "chat_message", chat_id: CHAT, message_id: "20000000-0000-4000-8000-000000000001", room_sequence: 41, recipient_user_id: ME },
};

test("with Valid closed, a chat message can be answered or read from its notification", async ({ context, page }) => {
    // Not an /app/ window: the worker sees no open Valid page.
    await page.goto("/terms.html");
    const origin = new URL(page.url()).origin;
    await context.grantPermissions(["notifications"], { origin });
    const cdp = await context.newCDPSession(page);
    let registrationId = null;
    cdp.on("ServiceWorker.workerRegistrationUpdated", ({ registrations }) => {
        registrationId = registrations.find((registration) => registration.scopeURL === `${origin}/app/`)?.registrationId || registrationId;
    });
    await cdp.send("ServiceWorker.enable");
    const started = context.waitForEvent("serviceworker");
    await page.evaluate(async () => {
        const registration = await navigator.serviceWorker.register("/app/service-worker.js", { scope: "/app/" });
        const worker = registration.installing || registration.waiting || registration.active;
        if (worker.state !== "activated") await new Promise((resolve) => worker.addEventListener("statechange", () => worker.state === "activated" && resolve()));
    });
    const worker = context.serviceWorkers()[0] || await started;
    // Headless Chromium does not reliably keep displayed notifications, so
    // record what the browser accepted.
    await worker.evaluate(() => {
        self.__shown = [];
        const show = self.registration.showNotification.bind(self.registration);
        self.registration.showNotification = async (title, options = {}) => {
            await show(title, options);
            self.__shown.push({ title, tag: options.tag, actions: options.actions || [] });
        };
    });
    await expect.poll(() => registrationId).toBeTruthy();
    await cdp.send("ServiceWorker.deliverPushMessage", { origin, registrationId, data: JSON.stringify(message) });
    await expect.poll(() => worker.evaluate(() => self.__shown)).toEqual([{ title: "Weekend Crew", tag: message.tag, actions: [
        { action: "reply", type: "text", title: "Reply", placeholder: "Message" },
        { action: "mark_read", title: "Mark as Read" },
    ] }]);
});

test("the page tells the worker how much of the badge is chats", async ({ page }) => {
    await page.addInitScript(() => {
        window.__badgeSyncs = [];
        const controller = { state: "activated", postMessage: (data) => { if (data.type === "VALID_BADGE_SYNC") window.__badgeSyncs.push(data); } };
        Object.defineProperty(ServiceWorkerContainer.prototype, "controller", { configurable: true, get: () => controller });
        Object.defineProperty(Navigator.prototype, "setAppBadge", { configurable: true, value: async () => undefined });
        Object.defineProperty(Navigator.prototype, "clearAppBadge", { configurable: true, value: async () => undefined });
    });
    await page.goto("/app/?demo=1&recap=off");
    await page.getByRole("button", { name: /^sign in$/i }).first().click();
    await expect(page.locator("#chatsTabBadge")).not.toBeEmpty({ timeout: 15_000 });
    const chats = Number(await page.locator("#chatsTabBadge").textContent());
    await expect.poll(() => page.evaluate(() => window.__badgeSyncs.at(-1)?.chats)).toBe(chats);
    expect(await page.evaluate(() => window.__badgeSyncs.at(-1).count)).toBeGreaterThanOrEqual(chats);
});
