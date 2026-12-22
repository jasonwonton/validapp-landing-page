import { readFileSync } from "node:fs";
import { expect, test } from "@playwright/test";
import { captureMemento, syntheticCamera } from "./fixtures/synthetic-camera.js";

// The response policy the edge sends (`_headers`), applied to the app document
// on top of the meta policy, so violations are judged by production's rules.
const PRODUCTION_CSP = readFileSync(new URL("../_headers", import.meta.url), "utf8")
    .match(/Content-Security-Policy:\s*(.+)/)[1].trim();

async function applyProductionCSP(page) {
    await page.route(/\/app\/(\?.*)?$/, async (route) => {
        const response = await route.fetch();
        await route.fulfill({ response, headers: { ...response.headers(), "content-security-policy": PRODUCTION_CSP } });
    });
    await page.addInitScript(() => {
        window.__cspViolations = [];
        document.addEventListener("securitypolicyviolation", (event) => {
            window.__cspViolations.push(`${event.violatedDirective} ${event.blockedURI} ${event.sourceFile}:${event.lineNumber}`);
        });
    });
}

// Runtime values must never be written into a stylesheet: each rule edit in
// the large app sheet costs a frame budget's worth of style work.
// Counted per sheet that was loaded at the start, so route stylesheets that load
// later (Profile, chat) do not count as edits.
const countStylesheetRules = (page) => page.evaluate(() => Object.fromEntries([...document.styleSheets]
    .map((sheet) => [sheet.href || "inline", sheet.cssRules.length])));
const sameSheets = (after, before) => Object.fromEntries(Object.keys(before).map((href) => [href, after[href]]));

test.use({ serviceWorkers: "block" });

async function stubTurnstileScript(page) {
    await page.route("https://challenges.cloudflare.com/turnstile/v0/api.js?*", (route) => (
        route.fulfill({ status: 200, contentType: "application/javascript", body: "" })
    ));
}

test("strict production CSP keeps dynamic app layout functional without inline styles", async ({ page }) => {
    const styleViolations = [];
    const pageErrors = [];
    page.on("console", (message) => {
        if (message.text().includes("Content Security Policy") && message.text().includes("style-src")) {
            styleViolations.push(message.text());
        }
    });
    page.on("pageerror", (error) => pageErrors.push(error.message));
    await stubTurnstileScript(page);
    await applyProductionCSP(page);
    await syntheticCamera(page);
    await page.goto("/app/?demo=1&signin=1");
    await page.evaluate(async () => {
        const { DemoAPI } = await import('/app/demo-api.js');
        DemoAPI.prototype.putDirectUpload = async (_file, _session, { onProgress } = {}) => {
            onProgress?.(0.5);
            await new Promise(resolve => { window.finishCSPUpload = resolve; });
        };
    });

    await expect.poll(() => page.evaluate(() => (
        getComputedStyle(document.documentElement).getPropertyValue("--visual-viewport-width").trim()
    ))).toMatch(/px$/);
    // The age screen (sign-up) is the signed-out root, with sign-in over it.
    await expect(page.locator("#signupDialog")).toBeVisible();
    await page.getByRole("button", { name: /^sign in$/i }).click();
    await page.getByRole("button", { name: "Chats", exact: true }).click();
    await page.getByRole("button", { name: /Weekend Crew/ }).click();

    // Capture through the Memento camera and send under the same strict CSP:
    // the review closes once the send is queued, and the pending bubble waits
    // on the held upload.
    const capture = await captureMemento(page);
    await capture.getByRole('button', { name: 'Send to Weekend Crew', exact: true }).click();
    await expect(capture).toBeHidden();
    await expect.poll(() => page.evaluate(() => typeof window.finishCSPUpload)).toBe('function');
    await expect(page.locator('.chat-message.mine.sending .memento-label')).toHaveCount(1);
    // Upload progress is a runtime value; nothing parsed out of markup carries a style.
    const rules = await countStylesheetRules(page);
    await page.evaluate(async () => {
        const { setRuntimeStyles } = await import("/app/runtime-style.js");
        const bar = document.querySelector(".chat-media-progress span, .memento-progress span");
        for (let step = 1; step <= 20; step++) setRuntimeStyles(bar, { transform: `scaleX(${step / 20})` });
        setRuntimeStyles(bar, { transform: "scaleX(0)" });
    });
    expect(sameSheets(await countStylesheetRules(page), rules)).toEqual(rules);
    expect(await page.locator("[style]:not([data-valid-runtime-style])").count()).toBe(0);
    await page.evaluate(() => window.finishCSPUpload());
    await expect(page.locator('.chat-message.mine.sending')).toHaveCount(0);
    await page.locator('[data-open-memento-gallery]').click();
    await expect(page.getByRole('dialog', { name: 'Mementos', exact: true })).toBeVisible();
    expect(await page.locator("[style]:not([data-valid-runtime-style])").count()).toBe(0);
    expect(await page.evaluate(() => window.__cspViolations)).toEqual([]);
    expect(styleViolations).toEqual([]);
    expect(pageErrors).toEqual([]);
});

test("runtime styles are element values that add no stylesheet rules and clear completely", async ({ page }) => {
    await stubTurnstileScript(page);
    await page.goto("/app/?demo=1&signin=1");

    const result = await page.evaluate(async () => {
        const { clearRuntimeStyles, setRuntimeStyles } = await import("/app/runtime-style.js");
        const countRules = () => [...document.styleSheets].reduce((total, sheet) => total + sheet.cssRules.length, 0);
        const before = countRules();
        const nodes = Array.from({ length: 40 }, (_, index) => {
            const node = document.createElement("div");
            document.body.append(node);
            setRuntimeStyles(node, { width: `${index + 1}px`, "--drag": "4px" });
            return node;
        });
        const appliedWidth = getComputedStyle(nodes[36]).width;
        const node = nodes[0];
        setRuntimeStyles(node, { width: "" });
        const emptyRemoves = node.style.getPropertyValue("width") === "" && node.style.getPropertyValue("--drag") === "4px";
        clearRuntimeStyles(node, "--drag");
        const cleared = !node.hasAttribute("style") && !node.hasAttribute("data-valid-runtime-style");
        nodes.forEach((each) => each.remove());
        return { added: countRules() - before, appliedWidth, emptyRemoves, cleared };
    });

    expect(result).toEqual({ added: 0, appliedWidth: "37px", emptyRemoves: true, cleared: true });
});

test("swipe-back and a sheet drag raise no CSP reports under the production policy", async ({ page, context }, testInfo) => {
    test.skip(testInfo.project.name !== "android", "Touch gestures");
    await stubTurnstileScript(page);
    await applyProductionCSP(page);
    await page.goto("/app/?demo=1&signin=1");
    await page.getByRole("button", { name: /^sign in$/i }).click();
    await expect(page.getByRole("button", { name: "Feed", exact: true })).toBeVisible();
    const rules = await countStylesheetRules(page);

    // Edge swipe-back on a detail screen: the offset follows the finger.
    const detail = page.locator("#feedDetailDialog");
    await page.locator("[data-feed-detail='9001']").click();
    await expect(detail).toBeVisible();
    // The push-in animation shifts the screen 28px right; an edge touch during it misses.
    await detail.evaluate((screen) => Promise.all(screen.getAnimations().map((animation) => animation.finished)));
    const cdp = await context.newCDPSession(page);
    const touch = (type, x) => cdp.send("Input.dispatchTouchEvent", { type, touchPoints: type === "touchEnd" ? [] : [{ x, y: 400 }] });
    await touch("touchStart", 6);
    for (let x = 16; x <= 90; x += 10) { await touch("touchMove", x); await page.waitForTimeout(30); }
    expect(await detail.evaluate((screen) => new DOMMatrix(getComputedStyle(screen).transform).m41)).toBeGreaterThan(60);
    await touch("touchEnd", 90);
    await page.waitForTimeout(400);
    await expect(detail).toBeVisible();
    // Past a third of the width it completes and pops the screen.
    await touch("touchStart", 6);
    for (let x = 30; x <= 300; x += 30) { await touch("touchMove", x); await page.waitForTimeout(16); }
    await touch("touchEnd", 300);
    await expect(detail).toBeHidden();

    // Dragging a bottom sheet down by its top edge.
    await page.getByRole("button", { name: "Profile", exact: true }).click();
    await page.getByRole("button", { name: /Target a classmate/ }).click();
    const sheet = page.locator("#targetedBoostDialog");
    await expect(sheet).toBeVisible();
    const box = await sheet.boundingBox();
    const x = box.x + box.width / 2;
    await page.mouse.move(x, box.y + 12);
    await page.mouse.down();
    for (let y = 30; y <= 60; y += 10) { await page.mouse.move(x, box.y + y); await page.waitForTimeout(30); }
    await expect.poll(() => sheet.evaluate((element) => element.style.getPropertyValue("--sheet-drag"))).toMatch(/px$/);
    await page.mouse.up();
    expect(await sheet.evaluate((element) => element.style.getPropertyValue("--sheet-drag"))).toBe("");

    expect(sameSheets(await countStylesheetRules(page), rules)).toEqual(rules);
    expect(await page.locator("[style]:not([data-valid-runtime-style])").count()).toBe(0);
    expect(await page.evaluate(() => window.__cspViolations)).toEqual([]);

    // Control: the production policy is in force and reported here, so a parsed
    // inline style is blocked and counted.
    const control = await page.evaluate(async () => {
        const probe = document.createElement("div");
        document.body.append(probe);
        probe.setAttribute("style", "width: 37px");
        await new Promise((resolve) => setTimeout(resolve, 50));
        const width = getComputedStyle(probe).width;
        probe.remove();
        return { width, reports: window.__cspViolations.filter((line) => line.startsWith("style-src")).length };
    });
    expect(control.width).not.toBe("37px");
    expect(control.reports).toBeGreaterThan(0);
});
