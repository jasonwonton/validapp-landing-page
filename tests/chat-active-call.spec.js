import { expect, test } from "@playwright/test";
import { modulePath } from "./fixtures/app-modules.js";

const banner = page => page.locator("[data-active-chat-call]");
const join = page => banner(page).getByRole("button");
async function open(page, mode = "embedded", patch = {}) {
    await page.goto("/app/?demo=1&signin=1&tab=chats&chat=chat-friends&calls=" + (mode === "off" ? "0" : "1"));
    await page.evaluate(async ({ demo, service, mode, patch }) => {
        const { DemoAPI } = await import(demo);
        const { callService } = await import(service);
        window.info = { reads: [], joins: [], starts: 0 };
        const detail = DemoAPI.prototype.getChat;
        const record = { id: "live", chat_id: "chat-friends", state: "active", media_type: "video", viewer_can_join: true,
            viewer_invitation_state: "left", max_ends_at: new Date(Date.now() + 60000).toISOString(), ...patch };
        DemoAPI.prototype.getChat = async function (...args) {
            const value = await detail.apply(this, args);
            if (args[1] !== record.chat_id && args[1] !== "chat-friends") return value;
            const { calls } = callService({ api: this });
            calls.current = () => mode === "return" ? record : mode === "other" ? { id: "other", chat_id: "another" } : null;
            calls.isActive = () => Boolean(calls.current() || info.waiting);
            calls.joinActive = async (call, chat, current) => {
                info.waiting = true;
                info.joins.push([call.id, chat.id, current()]);
                await new Promise(resolve => { window.finishJoin = resolve; });
                info.waiting = false;
                info.stillCurrent = current();
                return false;
            };
            info.embedded ||= args[2]?.activeCall;
            if (mode === "left") value.chat.membership_status = "left";
            if (mode === "embedded" || mode === "off" || mode === "left" || mode === "other" || mode === "return") {
                value.included = ["active_call"];
                value.active_call = mode === "return" ? null : record;
            }
            return value;
        };
        DemoAPI.prototype.startCall = () => { info.starts++; throw Error(); };
        DemoAPI.prototype.getActiveChatCall = async function (...args) {
            info.reads.push(args.slice(0, 2));
            if (mode === "late") await new Promise(resolve => { window.release = resolve; });
            return record;
        };
    }, { demo: modulePath("demo-api.js"), service: modulePath("calls/service.js"), mode, patch });
    await page.getByRole("button", { name: /^sign in$/i }).click();
    await expect(page.locator(".chat-room-title strong")).toHaveText("Weekend Crew");
}

for (const [theme,width] of [["light",320],["dark",390]]) test("join an ongoing group call in " + theme, async ({ page }, info) => {
    await page.setViewportSize({ width, height: width === 320 ? 640 : 844 });
    await page.emulateMedia({ colorScheme: theme });
    await open(page);
    await expect(join(page)).toBeVisible({ timeout: 2000 });
    await expect(join(page)).toHaveText("Join call");
    await expect(banner(page)).toContainText("Call in progress");
    expect(await page.evaluate(() => window.info)).toMatchObject({ embedded: true, reads: [], joins: [], starts: 0 });
    await expect(join(page)).toBeInViewport({ ratio: 1 });
    await page.screenshot({ path: info.outputPath("rejoin-" + theme + ".png"), scale: "css" });
    await join(page).click();
    await expect(join(page)).toHaveText("Joining…");
    await expect(join(page)).toBeDisabled();
    expect(await page.evaluate(() => window.info.joins)).toEqual([["live", "chat-friends", true]]);
    await page.locator(".chat-room-screen [data-chat-list]").click();
    await page.evaluate(() => window.finishJoin());
    expect(await page.evaluate(() => window.info.stillCurrent)).toBe(false);
    await expect(banner(page)).not.toBeVisible();
});

test("an older server falls back to the active call endpoint and never automatically joins", async ({ page }) => {
    await open(page, "fallback");
    await expect(join(page)).toBeVisible({ timeout: 2000 });
    await expect(join(page)).toHaveText("Join call");
    expect(await page.evaluate(() => window.info)).toMatchObject({ reads: [["demo-user", "chat-friends"]], joins: [], starts: 0 });
});

test("a previous room's delayed call cannot cover the next screen", async ({ page }) => {
    await open(page, "late");
    await page.waitForFunction(() => !!window.release);
    await page.locator(".chat-room-screen [data-chat-list]").click();
    await page.evaluate(() => window.release());
    await expect(banner(page)).not.toBeVisible();
    expect(await page.evaluate(() => window.info.joins)).toEqual([]);
});

for (const mode of ["return", "other"]) test("current session wins over lookup · " + mode, async ({ page }) => {
    await open(page, mode);
    if (mode === "return") await expect(join(page)).toHaveText("Return to call");
    else {
        await expect(banner(page)).toContainText("Leave your other call to join");
        await expect(join(page)).toBeDisabled();
    }
});

for (const [name, patch] of Object.entries({
    disabled: {}, unavailable: { viewer_can_join: false, viewer_invitation_state: "accepted" },
    pending: { setup_pending: true }, ended: { state: "ended" }, wrong: { chat_id: "different" },
    expired: { state: "ringing", ringing_expires_at: "2020-01-01T00:00:00Z" },
    removed: { viewer_can_join: null, viewer_invitation_state: "left" },
})) test("no group join for " + name, async ({ page }) => {
    await open(page, name === "disabled" ? "off" : "embedded", patch);
    await expect(page.locator('[data-message-id="msg-3"]')).toBeAttached();
    await expect(banner(page)).not.toBeVisible();
    expect(await page.evaluate(() => window.info.reads)).toEqual([]);
});

test("the banner expires while the room stays open", async ({ page }) => {
    await open(page, "embedded", { max_ends_at: new Date(Date.now() + 3600).toISOString() });
    await expect(join(page)).toBeVisible();
    await expect(banner(page)).toBeHidden({ timeout: 4900 });
    expect(await page.evaluate(() => info.joins)).toHaveLength(0);
});

test("leaving membership cannot expose the embedded call", async ({ page }) => {
    await open(page, "left");
    await expect(page.locator('[data-message-id="msg-3"]')).toBeAttached();
    await expect(banner(page)).toBeHidden();
    expect(await page.evaluate(() => info.reads)).toHaveLength(0);
});

for (const interruption of ["background", "config refresh"]) test("pending join recovers after " + interruption, async ({ page }) => {
    await open(page);
    await join(page).click();
    await expect(join(page)).toBeDisabled();
    if (interruption === "background") {
        await page.evaluate(() => {
            for (const value of [true, false]) {
                Object.defineProperty(document, "hidden", { value, configurable: true });
                document.dispatchEvent(new Event("visibilitychange"));
            }
        });
        await expect.poll(() => page.evaluate(() => info.reads.length)).toBeGreaterThan(0);
    } else {
        await page.evaluate(() => window.dispatchEvent(new Event("valid:config-refreshed")));
        await page.waitForTimeout(150);
        await expect.soft(join(page)).toHaveText("Joining…", { timeout: 500 });
    }
    await page.evaluate(() => finishJoin());
    await expect(join(page)).toBeEnabled({ timeout: 1000 });
    expect(await page.evaluate(() => info.stillCurrent)).toBe(interruption !== "background");
    await expect(join(page)).toHaveText("Join call");
});
