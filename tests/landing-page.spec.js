import { expect, test } from "@playwright/test";

async function emulateDesktopVisitor(page) {
    await page.addInitScript(() => {
        Object.defineProperty(navigator, "userAgent", {
            configurable: true,
            get: () => "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/138.0 Safari/537.36",
        });
        Object.defineProperty(navigator, "userAgentData", {
            configurable: true,
            get: () => ({ platform: "macOS", mobile: false, brands: [] }),
        });
    });
}

for (const [device, userAgent] of [
    ["desktop", "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/138.0 Safari/537.36"],
    ["iOS", "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Version/18.0 Mobile/15E148 Safari/604.1"],
    ["Android", "Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 Chrome/138.0 Mobile Safari/537.36"],
]) {
    test(`${device} visitors see the classmate message and both download options`, async ({ page }) => {
        await page.addInitScript((ua) => {
            Object.defineProperty(navigator, "userAgent", { configurable: true, get: () => ua });
        }, userAgent);
        await page.goto("/");
        await expect(page.getByRole("heading", { name: "Connect with classmates", level: 1 })).toBeVisible();
        await expect(page.locator(".vs-intro")).toContainText("Give classmates compliments and make memories");
        await expect(page.locator(".vs-intro")).toContainText("through Mementos and chats.");
        await page.getByText("How does Valid handle bullying?", { exact: true }).click();
        await expect(page.getByText("Every poll is reviewed by a human moderator before it is published.", { exact: true })).toBeVisible();
        await expect(page.locator(".vs-actions .vs-button")).toHaveCount(2);
        const apple = page.getByRole("link", { name: "Download on the App Store" });
        const android = page.getByRole("link", { name: "Use on Android" });
        await expect(apple).toBeVisible();
        await expect(apple).toHaveAttribute("href", "https://apps.apple.com/us/app/valid-compliment-classmates/id6755367062");
        await expect(android).toBeVisible();
        await expect(android).toHaveAttribute("href", "https://validapp.lol/app/?install=1&signup=1");
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    });
}

test("landing page uses the app palette and prominent wordmark", async ({ page }) => {
    await emulateDesktopVisitor(page);
    await page.goto("/");
    await expect(page.locator("#valid-simple")).toHaveCSS("background-color", "rgb(242, 255, 253)");
    const wordmarkWidth = await page.locator(".vs-logo").evaluate((image) => image.getBoundingClientRect().width);
    expect(wordmarkWidth).toBeGreaterThanOrEqual(124);
    await expect(page.locator(".site-header")).toHaveCount(0);
});

test("the homepage has doors for parents and brands", async ({ page }) => {
    await emulateDesktopVisitor(page);
    await page.goto("/");
    const doors = page.locator(".vs-door");
    await expect(doors).toHaveCount(2);
    for (const [index, href] of ["/parents.html", "/brands.html"].entries()) {
        await expect(doors.nth(index)).toHaveAttribute("href", href);
        expect((await page.request.get(href)).status()).toBe(200);
    }
    await expect(doors.first()).toHaveAttribute("data-analytics-event", "parent_faq_click");
});

test("questions start folded and a link to one opens it", async ({ page }) => {
    await emulateDesktopVisitor(page);
    await page.goto("/");
    await expect(page.locator(".vs-info > details")).toHaveCount(7);
    await expect(page.locator(".vs-more > details")).toHaveCount(7);
    await expect(page.locator("details[open]")).toHaveCount(0);
    await page.goto("/#data-privacy");
    await expect(page.locator("details[open]")).toHaveCount(1);
    await expect(page.getByText("We do not buy or sell data, nor will we ever.", { exact: false })).toBeVisible();
    await page.evaluate(() => { location.hash = "cancel-god-mode"; });
    await expect(page.getByText("Unsubscribe anyway", { exact: true })).toBeVisible();
    // One under "More questions" opens both folds.
    await page.goto("/#android");
    await expect(page.locator("#android")).toHaveAttribute("open", "");
    await expect(page.getByText("No Google Play download or APK file is needed.", { exact: false })).toBeInViewport();
});

test("the phone plays the app's screens, and pauses", async ({ page }) => {
    await emulateDesktopVisitor(page);
    await page.goto("/");
    const front = () => page.locator(".vs-phone img").evaluateAll(images => images.filter(image => image.style.visibility !== "hidden").sort((a, b) => a.style.zIndex - b.style.zIndex).at(-1).src);
    await expect.poll(front).toContain("demo-2-voted");
    await page.getByRole("button", { name: "Pause the animation" }).click();
    const paused = await front();
    await page.waitForTimeout(3200);
    expect(await front()).toBe(paused);
});

test("visitors who ask for less motion get a still phone and still examples", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    for (const path of ["/", "/brands.html"]) {
        await page.goto(path);
        await expect(page.getByRole("button", { name: "Pause the animation" })).toHaveAttribute("aria-pressed", "true");
    }
});

test("the Brands page explains a challenge without selling one", async ({ page }) => {
    const errors = [];
    page.on("pageerror", error => errors.push(error.message));
    await page.goto("/brands.html");
    await expect(page.getByRole("heading", { name: "Make a challenge people want to film", level: 1 })).toBeVisible();
    await expect(page.locator("main").getByText("Coming soon", { exact: true })).toBeVisible();
    await expect(page.locator("canvas[data-challenge]")).toHaveCount(3);
    await expect(page.getByText("We made these up.", { exact: false })).toBeVisible();
    await expect(page.getByText("never their names, messages or videos", { exact: false })).toBeVisible();
    const ask = page.getByRole("link", { name: "Email us your idea" });
    await expect(ask).toHaveCount(1);
    await expect(ask).toHaveAttribute("href", /^mailto:support@validapp\.lol\?/);
    // Every example draws something: more than one color once it is on screen.
    for (const canvas of await page.locator("canvas[data-challenge]").all()) {
        await canvas.scrollIntoViewIfNeeded();
        await expect.poll(() => canvas.evaluate(node => new Set(node.getContext("2d").getImageData(0, 0, node.width, node.height).data.filter((_, i) => i % 4096 === 0)).size)).toBeGreaterThan(3);
    }
    expect(errors).toEqual([]);
});

for (const width of [320, 390, 1280]) {
    test(`the homepage and Brands page fit ${width} px without sideways scrolling`, async ({ page }) => {
        await page.setViewportSize({ width, height: 800 });
        for (const path of ["/", "/brands.html"]) {
            await page.goto(path);
            expect(await page.evaluate(() => document.documentElement.scrollWidth), path).toBeLessThanOrEqual(width);
        }
    });
}

test("community guidelines publish the safety and moderation standards", async ({ page }) => {
    await emulateDesktopVisitor(page);
    await page.goto("/community-guidelines.html");
    await expect(page.getByRole("heading", { name: "Community Guidelines", level: 1 })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Bullying And Harassment" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Ask Permission Before Posting" })).toBeVisible();
    await expect(page.getByText("You must have permission from everyone featured in the content.", { exact: false })).toBeVisible();
    await expect(page.getByText("Our team reviews user reports within 15 minutes.")).toBeVisible();
    await expect(page.getByRole("link", { name: "support@validapp.lol" })).toHaveAttribute("href", "mailto:support@validapp.lol");
});

test("the PWA supports the signup flow", async ({ page }) => {
    await emulateDesktopVisitor(page);
    await page.goto("/app/?demo=1&signup=1");
    await expect(page.getByRole("dialog", { name: "Create your Valid account" })).toBeVisible();
    await expect(page.getByRole("listbox", { name: "Age" })).toBeVisible();
    await expect(page.getByText("GET STARTED", { exact: true })).toHaveCount(0);
    await expect(page.getByRole("dialog").getByRole("button", { name: "Get Started!" })).toBeVisible();
});
