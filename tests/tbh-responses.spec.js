import { expect, test } from "@playwright/test";
import { modulePath } from "./fixtures/app-modules.js";

const request = (page, n) => page.locator('[data-tbh-request="tbh-request-' + n + '"]');
const composer = page => page.locator("#tbhComposerDialog");
const text = page => page.locator("#tbhResponseText");
const send = page => page.locator("#sendTbhResponse");
const response = "You always look out for people at practice.";

async function inbox(page, theme = "light") {
    await page.setViewportSize(theme === "light" ? { width: 320, height: 568 } : { width: 390, height: 844 });
    await page.emulateMedia({ colorScheme: theme, reducedMotion: "reduce" });
    await page.goto("/app/?demo=1&signin=1&recap=off&tab=feed");
    await page.evaluate(async path => {
        const { DemoAPI } = await import(path);
        const api = DemoAPI.prototype;
        const pending = api.getPendingTbhRequests;
        api.getPendingTbhRequests = function (...args) {
            if (!window.fixture) {
                window.fixture = this;
                this.tbhPending.push({ ...this.tbhPending[0], id: "tbh-request-2", requester_user_id: "classmate-2", requester_first_name: "Noah" });
            }
            return pending.apply(this, args);
        };
        window.sends = [];
        window.reads = 0;
        const overview = api.getTbhOverview;
        api.getTbhOverview = function (...args) { window.reads++; return overview.apply(this, args); };
        const respond = api.respondToTbhRequest;
        api.respondToTbhRequest = async function (...args) {
            window.sends.push(args);
            if (window.sends.length === 1) await new Promise((resolve, reject) => {
                window.finish = ok => ok ? resolve() : reject(new Error("Offline"));
            });
            return respond.apply(this, args);
        };
    }, modulePath("demo-api.js"));
    await page.getByRole("button", { name: /^sign in$/i }).click();
    await expect(request(page, 2)).toBeVisible();
}

async function sendFirst(page) {
    await request(page, 1).click();
    await text(page).fill(response);
    await send(page).click();
    await page.waitForFunction(() => !!window.finish);
}
async function finish(page, ok) {
    await page.evaluate(async ok => {
        window.finish(ok);
        await new Promise(requestAnimationFrame);
    }, ok);
}

test("a pending reply cannot be submitted twice and a failed retry keeps its original key", async ({ page }) => {
    await inbox(page);
    await sendFirst(page);
    await expect(text(page)).not.toBeEditable();
    await expect(composer(page).getByRole("button", { name: "Your vibe is…" })).toBeDisabled();
    await text(page).evaluate(field => field.dispatchEvent(new Event("input")));
    await expect(send(page)).toBeDisabled({ timeout: 650 });
    await page.locator("#tbhComposerForm").evaluate(form => form.requestSubmit());
    expect(await page.evaluate(() => window.sends.length)).toBe(1);
    await finish(page, false);
    await expect(send(page)).toHaveText("Send TBH");
    await expect(text(page)).toHaveValue(response);
    await send(page).click();
    await expect(composer(page)).toBeHidden();
    const sends = await page.evaluate(() => window.sends);
    expect(sends).toHaveLength(2);
    expect(sends[0][3]).toBeTruthy();
    expect(sends[1]).toEqual(sends[0]);
});

for (const [theme, ok] of [["light", true], ["dark", false]]) test("a late reply cannot change a newer composer in " + theme, async ({ page }, info) => {
    await inbox(page, theme);
    await sendFirst(page);
    await page.goBack();
    await request(page, 2).click();
    await text(page).fill("You're always there for your teammates.");
    await finish(page, ok);
    await expect(composer(page)).toBeVisible({ timeout: 700 });
    await expect(composer(page)).toContainText("TBH for Noah");
    await expect(text(page)).toHaveValue("You're always there for your teammates.");
    await expect(page.locator("#tbhComposerStatus")).toBeEmpty({ timeout: 700 });
    await expect(send(page)).toHaveText("Send TBH");
    await expect(send(page)).toBeEnabled();
    await page.screenshot({ path: info.outputPath("tbh-responses-" + theme + ".png"), scale: "css", animations: "disabled" });
    await composer(page).getByRole("button", { name: "Close" }).click();
    await expect(request(page, 1)).toHaveCount(ok ? 0 : 1);
});

test("the next request starts with a clean send button after success", async ({ page }) => {
    await inbox(page);
    await sendFirst(page);
    await finish(page, true);
    await expect(composer(page)).toBeHidden();
    await request(page, 2).click();
    await expect(send(page)).toHaveText("Send TBH", { timeout: 650 });
    await expect(send(page)).toBeDisabled();
});

async function remove(page, n, suppress = false) {
    const row = request(page, n).locator("..");
    await row.locator("summary").click();
    if (n === 1) {
        await row.evaluate(node => node.scrollIntoView({ block: "center" }));
        await page.screenshot({ path: test.info().outputPath("tbh-responses-menu-" + (suppress ? "dark" : "light") + ".png"), scale: "css", animations: "disabled" });
    }
    await row.locator(suppress ? "[data-tbh-suppress]" : "[data-tbh-dismiss]").click();
    await expect(request(page, n)).toHaveCount(0);
}
for (const method of ["dismissTbhRequest", "suppressTbhRequester"]) test(method + " failure cannot restore another dismissed request", async ({ page }) => {
    await inbox(page, method === "suppressTbhRequester" ? "dark" : "light");
    await page.evaluate(name => {
        const api = window.fixture, original = api[name];
        api[name] = () => new Promise((_, reject) => {
            api[name] = original;
            window.finish = () => reject(new Error("Offline"));
        });
    }, method);
    await remove(page, 1, method === "suppressTbhRequester");
    await remove(page, 2);
    await finish(page, false);
    await expect(request(page, 1)).toHaveCount(1);
    await expect(request(page, 2)).toHaveCount(0, { timeout: 650 });
});

test("reopening the same request while sending keeps a single pending reply", async ({ page }) => {
    await inbox(page);
    await sendFirst(page);
    await page.goBack();
    await request(page, 1).click();
    await expect(text(page)).toHaveValue(response, { timeout: 650 });
    await expect(send(page)).toBeDisabled();
    await expect(send(page)).toHaveText("Sending…");
    await finish(page, false);
    await expect(send(page)).toBeEnabled();
    await send(page).click();
    await expect(composer(page)).toBeHidden();
    const sends = await page.evaluate(() => window.sends);
    expect(sends[1]).toEqual(sends[0]);
});

for (const ok of [true, false]) test("session expiry clears a pending reply and ignores a late " + (ok ? "send" : "error"), async ({ page }) => {
    await inbox(page);
    await sendFirst(page);
    const before = await page.evaluate(() => window.reads);
    await page.evaluate(() => window.dispatchEvent(new Event("valid:session-expired")));
    await finish(page, ok);
    await expect(composer(page)).toHaveClass(/hidden/, { timeout: 700 });
    await expect(page.locator("#tbhComposerHeading")).toBeEmpty({ timeout: 700 });
    await expect(text(page)).toHaveValue("");
    await expect(page.locator("#tbhComposerStatus")).toBeEmpty();
    await expect(page.locator("#toast")).not.toContainText("TBH sent");
    expect(await page.evaluate(() => window.reads)).toBe(before);
});

for (const ok of [true, false]) test("browser Forward after a background " + (ok ? "success skips the sent reply" : "failure keeps retry available"), async ({ page }) => {
    await inbox(page);
    await sendFirst(page);
    await page.goBack();
    await expect(composer(page)).toBeHidden();
    await finish(page, ok);
    await page.goForward();
    if (ok) {
        await expect(composer(page)).toBeHidden({ timeout: 750 });
        await expect(request(page, 1)).toHaveCount(0);
    } else {
        await expect(composer(page)).toBeVisible();
        await expect(send(page)).toHaveText("Send TBH", { timeout: 750 });
        await expect(send(page)).toBeEnabled();
        await expect(text(page)).toHaveValue(response);
    }
});

test("a late failed dismissal does not touch the next session", async ({ page }) => {
    await inbox(page);
    await page.evaluate(() => {
        window.fixture.dismissTbhRequest = () => new Promise((_, reject) => {
            window.finish = () => reject(new Error("Offline"));
        });
    });
    await remove(page, 2);
    const before = await page.evaluate(() => window.reads);
    await page.evaluate(() => window.dispatchEvent(new Event("valid:session-expired")));
    await finish(page, false);
    await expect(request(page, 2)).toHaveCount(0);
    await expect(page.locator("#toast")).not.toContainText("dismiss");
    expect(await page.evaluate(() => window.reads)).toBe(before);
});

test("a delayed recovery cannot fall back to reads from another session", async ({ page }) => {
    await inbox(page);
    await page.evaluate(() => {
        const api = window.fixture;
        window.fallbacks = 0;
        api.dismissTbhRequest = () => new Promise((_, reject) => {
            window.rejectDismiss = () => reject(new Error("Lost response"));
        });
        api.getTbhOverview = () => new Promise((_, reject) => {
            window.finish = () => reject(new Error("Offline"));
        });
        api.getPendingTbhRequests = async () => { window.fallbacks++; return { items: [] }; };
    });
    await remove(page, 2);
    await page.evaluate(() => window.rejectDismiss());
    await page.waitForFunction(() => !!window.finish);
    await page.evaluate(() => window.dispatchEvent(new Event("valid:session-expired")));
    await finish(page, false);
    expect(await page.evaluate(() => window.fallbacks)).toBe(0);
});

test("a lost dismissal acknowledgement reconciles with the latest server list", async ({ page }) => {
    await inbox(page);
    await page.evaluate(() => {
        const api = window.fixture, dismiss = api.dismissTbhRequest;
        api.dismissTbhRequest = async (...args) => {
            await dismiss.apply(api, args);
            await new Promise((_, reject) => { window.finish = () => reject(new Error("Lost response")); });
        };
    });
    await remove(page, 2);
    const before = await page.evaluate(() => window.reads);
    await finish(page, false);
    await expect.poll(() => page.evaluate(() => window.reads)).toBeGreaterThan(before);
    await expect(request(page, 2)).toHaveCount(0);
    await expect(request(page, 1)).toHaveCount(1);
});
