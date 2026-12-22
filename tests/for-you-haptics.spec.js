import { expect, test } from "@playwright/test";
import { modulePath } from "./fixtures/app-modules.js";

// Use the app's real delegate and throttle. Both light and selection feel
// like one tick, so also record the kind delivered to the delegate.
async function openFeed(page, { delay = 60, enabled = true } = {}) {
    await page.addInitScript(({ apple, enabled }) => {
        if (!enabled) localStorage.setItem("valid:haptics", "off");
        window.pulses = [];
        Object.defineProperty(navigator, "userAgent", { configurable: true, value: apple ? "iPhone" : "Android" });
        if (apple) {
            // WebKit records native switch requests. A desktop browser cannot
            // reproduce how those feel through an iPhone's Taptic Engine.
            Object.defineProperty(HTMLInputElement.prototype, "switch", { configurable: true, get() { return this.hasAttribute("switch"); } });
            const click = HTMLLabelElement.prototype.click;
            HTMLLabelElement.prototype.click = function () {
                if (this.querySelector("input[switch]")) window.pulses.push("tick");
                return click.call(this);
            };
        } else {
            Object.defineProperty(navigator, "vibrate", { configurable: true, value: (pattern) => {
                window.pulses.push(pattern.length === 1 ? "tick" : pattern);
                return true;
            } });
        }
        window.addEventListener("click", (event) => {
            const button = event.target.closest?.("button");
            if (event.isTrusted && button) window.tapKind = button.dataset.haptic || "light";
        });
    }, { apple: page.context().browser().browserType().name() === "webkit", enabled });
    await page.goto(`/app/?demo=1&signin=1&recap=off&tab=feed&foryou=1&foryoudelay=${delay}`);
    await page.evaluate(async (demoModule) => {
        const { DemoAPI } = await import(demoModule);
        const getConfig = DemoAPI.prototype.getConfig;
        DemoAPI.prototype.getConfig = async function (...args) {
            return { ...await getConfig.apply(this, args), enable_web_for_you: true, for_you_enabled: true,
                for_you_saves_enabled: true, for_you_follow_lists_enabled: true, for_you_giphy_gifs_enabled: true };
        };
    }, modulePath("demo-api.js"));
    await page.locator("#signInDialog[open]").getByRole("button", { name: /^sign in$/i }).first().click();
    await expect(page.locator(".fy-page").first()).toBeVisible({ timeout: 10_000 });
    const id = await page.evaluate(() => window.__validForYou.debug().current);
    return page.locator(`[data-fy-page="${id}"]`);
}

async function tick(page, button, kind = "selection") {
    await page.waitForTimeout(100); // The shared haptic throttle covers the first 80 ms.
    await page.evaluate(() => { window.pulses.length = 0; window.tapKind = null; });
    await button.click();
    const actual = await page.evaluate(() => ({ kind: window.tapKind, pulses: window.pulses }));
    expect.soft(actual, String(button)).toEqual({ kind, pulses: kind === "manual" ? [] : ["tick"] });
}

test("Discover gives one tick for a change, none for the selected segment or result loading", async ({ page }) => {
    await openFeed(page);
    await page.evaluate(() => void window.__validForYou.openDiscover());
    const discover = page.locator(".fy-discover-screen:not(.hidden)");
    await discover.getByRole("searchbox").fill("leo");
    await expect(discover.locator("[data-fy-open-account]").first()).toBeVisible();
    await tick(page, discover.getByRole("tab", { name: "Top" }), "manual");
    await tick(page, discover.getByRole("tab", { name: "Accounts" }));
    await tick(page, discover.getByRole("tab", { name: "Accounts" }), "manual");
    await discover.locator("[data-fy-close]").click();
    await page.evaluate(() => void window.__validForYou.openTag("skate"));
    const tag = page.locator(".fy-tag-screen:not(.hidden)");
    await tick(page, tag.getByRole("button", { name: "Recent" }));
    await tick(page, tag.getByRole("button", { name: "Recent" }), "manual");
    await tick(page, tag.getByRole("button", { name: /^At / }));
    await expect(tag.getByText(/^No posts at .+ yet$/)).toBeVisible();
    expect(await page.evaluate(() => window.pulses.length)).toBe(1);
});

test("Profile tabs, follower counts and rows use selection without a second tap on load", async ({ page }) => {
    await openFeed(page);
    await page.locator(".fy-layer [data-fy-header-profile]").click();
    const profile = page.locator(".fy-profile-screen:not(.hidden)");
    await tick(page, profile.getByRole("tab", { name: "Posts", exact: true }), "manual");
    await tick(page, profile.getByRole("tab", { name: "Reposts" }));
    await tick(page, profile.locator("[data-fy-follow-list=followers]"));
    const list = page.locator(".fy-follows-screen:not(.hidden)");
    await tick(page, list.getByRole("tab", { name: "Following" }));
    await tick(page, list.locator("[data-follows-open]").first());
});

test("Comment reactions, mention suggestions and GIF search chips each give one selection tick", async ({ page }) => {
    const first = await openFeed(page);
    await first.locator("[data-fy-action=comments]").click();
    const sheet = page.locator("dialog.fy-comments-sheet[open]");
    const field = sheet.locator("[data-c-draft]");
    await expect(field).toHaveAttribute("placeholder", /^Comment as @/);
    await tick(page, sheet.locator("[data-c-emoji]").first());
    await field.fill("nice @ma");
    await tick(page, sheet.getByRole("button", { name: "Mention @maya.makes" }));
    await field.fill("");
    await sheet.getByRole("button", { name: "Add a GIF" }).click();
    await tick(page, sheet.getByRole("button", { name: "Suggested search: dance" }));
});

test("Moving through posts stays silent, then tapping a caption link gives one selection tick", async ({ page }) => {
    await openFeed(page);
    await page.evaluate(() => { window.pulses.length = 0; });
    await page.locator("[data-fy-pager]").evaluate((pager) => pager.scrollTo({ top: pager.clientHeight, behavior: "instant" }));
    await expect.poll(() => page.evaluate(() => {
        const { posts, current } = window.__validForYou.debug();
        return posts.indexOf(current);
    })).toBe(1);
    expect(await page.evaluate(() => window.pulses)).toEqual([]);
    await tick(page, page.locator("[data-fy-caption-mention]").first());
});

test("A request to follow a private creator ticks once and never announces a successful follow", async ({ page }) => {
    await openFeed(page);
    await page.locator("[data-fy-pager]").evaluate((pager) => pager.scrollTo({ top: pager.clientHeight * 2, behavior: "instant" }));
    const id = await page.evaluate(() => window.__validForYou.debug().posts[2]);
    await expect.poll(() => page.evaluate(() => window.__validForYou.debug().current)).toBe(id);
    const follow = page.locator(`[data-fy-page="${id}"] [data-fy-action=follow]`);
    await tick(page, follow);
    await expect(follow).toHaveClass(/is-requested/);
    await page.waitForTimeout(120); // A success pattern would send a second iPhone tick.
    expect(await page.evaluate(() => window.pulses)).toEqual(["tick"]);
});

test("A confirmed follow has a separate success pattern after the server replies", async ({ page, browserName }) => {
    const post = await openFeed(page, { delay: 250 });
    const follow = post.locator("[data-fy-action=follow]");
    await tick(page, follow);
    await expect(follow).toHaveCount(0);
    const expected = browserName === "webkit" ? ["tick", "tick", "tick"] : ["tick", [16, 40, 24]];
    await expect.poll(() => page.evaluate(() => window.pulses)).toEqual(expected);
});

test("Opting out silences both taps and confirmed follow patterns", async ({ page }) => {
    const post = await openFeed(page, { delay: 150, enabled: false });
    const follow = post.locator("[data-fy-action=follow]");
    await follow.click();
    await expect(follow).toHaveCount(0);
    await page.waitForTimeout(120);
    expect(await page.evaluate(() => window.pulses)).toEqual([]);
});
