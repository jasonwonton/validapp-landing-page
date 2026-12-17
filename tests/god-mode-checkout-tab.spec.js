import { expect, test } from "@playwright/test";
import { readFile } from "node:fs/promises";

// The tab checkout opens at the tap of Start God Mode (12-17: it read
// "about:blank" for about a second). It is now a small page of ours, under
// /app/ so it carries the app's Cross-Origin-Opener-Policy and the app can
// still send the tab on to Stripe, and it is replaced (not pushed) so Back
// from Stripe never lands on it.

async function openPitch(page) {
    await page.goto("/app/?demo=1&signin=1");
    await page.getByRole("button", { name: /^sign in$/i }).click();
    await page.getByRole("button", { name: "Profile", exact: true }).click();
    await page.locator("#godModeCard").getByRole("button", { name: "Start God Mode" }).click();
    return page.getByRole("dialog", { name: "God Mode", exact: true });
}

test("Start God Mode opens the waiting page, never about:blank, and replaces it with checkout", async ({ page }) => {
    await page.addInitScript(() => {
        window.__opened = [];
        window.open = (url, target) => {
            const tab = { opened: url, target, replaced: null, assigned: null, closed: false, close() { this.closed = true; } };
            tab.location = { replace(next) { tab.replaced = next; } };
            Object.defineProperty(tab.location, "href", { set(next) { tab.assigned = next; } });
            window.__opened.push(tab);
            return tab;
        };
    });
    const pitch = await openPitch(page);
    await pitch.getByRole("button", { name: /Start God Mode/ }).click();
    await expect.poll(() => page.evaluate(() => window.__opened.map((tab) => tab.replaced))).not.toEqual([null]);
    const [tab] = await page.evaluate(() => window.__opened.map(({ opened, target, replaced, assigned, closed }) => ({ opened, target, replaced, assigned, closed })));
    expect(tab.opened).toBe("./opening-payment.html");
    expect(tab.target).toBe("_blank");
    expect(tab.replaced).toMatch(/^https?:\/\//);
    expect(tab.assigned, "replace, so Back from Stripe skips the waiting page").toBeNull();
    expect(tab.closed).toBe(false);
});

test("the waiting page is a real page under /app/ with no script and no words", async ({ page }) => {
    const response = await page.goto("/app/opening-payment.html");
    expect(response.status()).toBe(200);
    expect(new URL(page.url()).pathname).toBe("/app/opening-payment.html");
    await expect(page).toHaveTitle("Valid");
    await expect(page.locator("script")).toHaveCount(0);
    await expect(page.locator("#app, #authPanel, nav")).toHaveCount(0);
    expect((await page.locator("body").innerText()).trim()).toBe("");
    await expect(page.getByRole("img", { name: "Valid" })).toBeVisible();
    const box = await page.locator(".wait").boundingBox();
    const view = page.viewportSize();
    expect(Math.abs(box.x + box.width / 2 - view.width / 2)).toBeLessThan(2);
    // The app's policy allows only its own stylesheets: nothing inline.
    const html = await readFile(new URL("../app/opening-payment.html", import.meta.url), "utf8");
    expect(html).not.toMatch(/<style|\sstyle=|<script/);
});

test("the service worker leaves the waiting page to the network", async () => {
    const worker = await readFile(new URL("../app/service-worker.js", import.meta.url), "utf8");
    expect(worker).toContain('if (url.pathname === "/app/opening-payment.html") return;');
});
