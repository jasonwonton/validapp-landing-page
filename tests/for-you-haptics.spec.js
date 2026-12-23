import { serveVideoRanges } from "./fixtures/for-you-video.js";
import { expect, test } from "@playwright/test";
import { modulePath } from "./fixtures/app-modules.js";

// Use the app's real delegate and throttle. Both light and selection feel
// like one tick, so also record the kind delivered to the delegate.
async function openFeed(page, { delay = 60, enabled = true, supported = true, setup = "", chat = false } = {}) {
    await page.addInitScript(({ apple, enabled, supported }) => {
        if (!enabled) localStorage.setItem("valid:haptics", "off");
        window.pulses = [];
        Object.defineProperty(navigator, "userAgent", { configurable: true, value: !supported ? "Linux" : apple ? "iPhone" : "Android" });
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
                window.pulses.push(pattern.length !== 1 ? pattern : pattern[0] === 22 ? "medium" : "tick");
                return true;
            } });
        }
        window.addEventListener("click", (event) => {
            const button = event.target.closest?.("button");
            if (event.isTrusted && button) window.tapKind = button.dataset.haptic || "light";
        });
    }, { apple: page.context().browser().browserType().name() === "webkit", enabled, supported });
    await page.goto(`/app/?demo=1&signin=1&recap=off&tab=feed&foryou=1&foryoudelay=${delay}&fysetup=${setup}`);
    await page.evaluate(async ({ demoModule, chat }) => {
        const { DemoAPI } = await import(demoModule);
        const getConfig = DemoAPI.prototype.getConfig;
        DemoAPI.prototype.getConfig = async function (...args) {
            return { ...await getConfig.apply(this, args), enable_web_for_you: true, for_you_enabled: true,
                for_you_chat_enabled: chat, for_you_saves_enabled: true, for_you_follow_lists_enabled: true, for_you_giphy_gifs_enabled: true };
        };
    }, { demoModule: modulePath("demo-api.js"), chat });
    await page.locator("#signInDialog[open]").getByRole("button", { name: /^sign in$/i }).first().click();
    await expect(page.locator(".fy-page").first()).toBeVisible({ timeout: 10_000 });
    const id = await page.evaluate(() => window.__validForYou.debug().current);
    return page.locator(`[data-fy-page="${id}"]`);
}

async function tick(page, button, kind = "selection") {
    await clearTicks(page);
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

async function clearTicks(page) {
    await page.waitForTimeout(100); // Let the shared 80 ms throttle and any second iPhone tick settle.
    await page.evaluate(() => { window.pulses.length = 0; window.tapKind = null; });
}

const pulses = page => page.evaluate(() => window.pulses);

async function pendingRepost(page, mode) {
    const first = await openFeed(page, { enabled: mode !== "disabled" });
    await page.evaluate(async path => {
        const { api } = (await import(path)).forYouScreens();
        const save = api.setRepost;
        api.setRepost = () => new Promise((_, reject) => {
            window.failRepost = () => {
                api.setRepost = save;
                reject({ status: 400 });
            };
        });
    }, modulePath("for-you/profile-gate.js"));
    const button = first.locator("[data-fy-action=repost]");
    await clearTicks(page);
    if (mode === "synthetic") await button.evaluate(el => el.click());
    else await button.click();
    await page.waitForFunction(() => Boolean(window.failRepost));
    expect(await pulses(page)).toEqual(["disabled", "synthetic"].includes(mode) ? [] : ["tick"]);
    await clearTicks(page);
    return first.locator("[data-fy-action=retry-repost]");
}

for (const theme of ["light", "dark"]) test("A new repost failure gives one light tick before Retry in " + theme, async ({ page }, info) => {
    await page.emulateMedia({ colorScheme: theme });
    const retry = await pendingRepost(page);
    await page.evaluate(() => window.failRepost());
    await expect(retry).toBeVisible();
    expect(await pulses(page)).toEqual(["tick"]);
    await page.screenshot({ path: info.outputPath("repost-failed-" + theme + ".png"), scale: "css", animations: "disabled" });
    await tick(page, retry);
    await expect(retry).toBeHidden();
});

for (const mode of ["disabled", "synthetic", "offscreen", "covered"]) test("A repost failure stays silent when " + mode, async ({ page }) => {
    const retry = await pendingRepost(page, mode);
    if (mode === "covered") await page.evaluate(() => document.body.appendChild(document.createElement("dialog")).showModal());
    if (mode === "offscreen") {
        await page.locator("[data-fy-pager]").evaluate(pager => pager.scrollTo({ top: pager.clientHeight, behavior: "instant" }));
        await page.waitForFunction(() => {
            const { posts, current } = window.__validForYou.debug();
            return current === posts[1];
        });
    }
    await page.evaluate(() => window.failRepost());
    await expect(retry).toHaveJSProperty("hidden", false);
    expect(await pulses(page)).toEqual([]);
});

test("A repost failure stays silent when double speed hides Retry", async ({ page }) => {
    await serveVideoRanges(page);
    const retry = await pendingRepost(page);
    const post = page.locator(".fy-layer .fy-page").first();
    await expect.poll(() => post.locator("video").evaluate(v => !v.paused && v.readyState >= 2 && Number.isFinite(v.duration) && v.duration > 0)).toBe(true);
    await post.getByRole("button", { name: "Play at double speed" }).press("Enter");
    await expect(post.locator(".fy-info[inert]")).toHaveCSS("opacity", "0");
    await clearTicks(page);
    await page.evaluate(() => window.failRepost());
    await expect(retry).toHaveJSProperty("hidden", false);
    expect(await pulses(page)).toEqual([]);
    await page.keyboard.press("Escape");
    await expect(retry).toBeVisible();
    await tick(page, retry);
    await expect(retry).toBeHidden();
});

async function ownProfile(page) {
    await page.locator(".fy-layer [data-fy-header-profile]").click();
    return page.locator(".fy-profile-screen:not(.hidden)");
}

test("Message gives one light tap without another tick when the room opens", async ({ page }) => {
    const first = await openFeed(page, { chat: true, delay: 150 });
    await first.locator(".fy-owner").click();
    await tick(page, page.locator("[data-fy-message]"), "light");
    await expect(page.locator(".fy-dm textarea")).toBeVisible();
    expect(await pulses(page)).toEqual(["tick"]);
});

test("Message and comment choices use selection and ignore synthetic clicks", async ({ page }) => {
    await openFeed(page, { chat: true, delay: 150 });
    await (await ownProfile(page)).locator("[data-fy-edit-profile]").click();
    const editor = page.locator("[data-for-you-edit]");
    const nobody = editor.locator('[data-pick="nobody"]');
    await tick(page, nobody);
    await expect(nobody).toBeEnabled();
    expect(await pulses(page)).toEqual(["tick"]);
    await clearTicks(page);
    await nobody.evaluate(button => button.click());
    expect(await pulses(page)).toEqual([]);
    await editor.locator("[data-comments]").click();
    const choice = page.getByRole("dialog", { name: "Who can comment" }).locator('[data-pick="friends"]');
    await tick(page, choice);
    await expect(choice).toHaveAttribute("aria-pressed", "true");
    expect(await pulses(page)).toEqual(["tick"]);
});

test("Switching profiles ticks once and picking the already active profile stays silent", async ({ page }) => {
    await openFeed(page, { setup: "two" });
    const profile = await ownProfile(page);
    await profile.locator("[data-fy-switcher]").click();
    const sheet = page.locator("dialog[data-for-you-switcher][open]");
    await tick(page, sheet.locator('[data-switcher-use][aria-pressed="false"]'));
    const active = profile.getByRole("button", { name: "For You, @jules.plays" });
    await expect(active).toBeVisible();
    expect(await pulses(page)).toEqual(["tick"]);
    await active.click();
    await tick(page, sheet.locator('[data-switcher-use][aria-pressed="true"]'), "manual");
});

test("Opening a follow request profile gives one selection tick", async ({ page }) => {
    await openFeed(page, { setup: "private" });
    await (await ownProfile(page)).locator("[data-fy-follow-list=followers]").click();
    await page.getByRole("button", { name: /^Follow requests/ }).click();
    await tick(page, page.locator("[data-requests-open]").first());
});

test("Opening a profile from view history gives one selection tick", async ({ page }) => {
    await openFeed(page, { setup: "tools" });
    await (await ownProfile(page)).locator("[data-fy-views]").click();
    const views = page.getByRole("dialog", { name: "Profile views" });
    await views.locator("[data-toggle]").click();
    await tick(page, views.locator("[data-viewer]").first());
});

test("Opening a viewer from Edit profile gives one selection tick", async ({ page }) => {
    await openFeed(page, { setup: "tools" });
    await (await ownProfile(page)).locator("[data-fy-edit-profile]").click();
    await page.locator("[data-for-you-edit] [data-history]").click();
    const views = page.getByRole("dialog", { name: "Profile views" });
    await views.locator("[data-toggle]").click();
    const viewer = views.locator("[data-viewer]").first();
    await expect(viewer).toBeVisible({ timeout: 1500 });
    await tick(page, viewer);
});

test("A slow change to view history does not buzz again on completion", async ({ page }) => {
    await openFeed(page, { setup: "tools", delay: 200 });
    await (await ownProfile(page)).locator("[data-fy-views]").click();
    const views = page.getByRole("dialog", { name: "Profile views" });
    await views.locator("[data-toggle]").click();
    await tick(page, views.getByRole("button", { name: "Turn off profile views" }), "light");
    await expect(views.getByRole("button", { name: "Turn on profile views" })).toBeEnabled();
    expect(await pulses(page)).toEqual(["tick"]);
});

async function deleteSheet(page, options = {}) {
    await openFeed(page, { delay: 150, ...options });
    await (await ownProfile(page)).locator("[data-fy-switcher]").click();
    await page.locator("[data-for-you-switcher]").getByRole("button", { name: "Manage profiles" }).click();
    await page.getByRole("button", { name: "Options for @jules.fy" }).click();
    await page.getByRole("button", { name: "Delete", exact: true }).click();
    const sheet = page.locator("dialog.fy-delete-sheet[open]");
    await expect(sheet.locator("[data-delete=confirm]")).toBeEnabled();
    return sheet;
}

test("Delete gives medium feedback when armed and success only once confirmed", async ({ page, browserName }) => {
    const sheet = await deleteSheet(page);
    const confirm = sheet.locator("[data-delete=confirm]");
    await clearTicks(page);
    await confirm.press("Enter");
    await expect(confirm).toHaveText("Tap again to delete");
    expect(await pulses(page)).toEqual([browserName === "webkit" ? "tick" : "medium"]);
    await tick(page, confirm, "manual");
    await expect(sheet).toHaveCount(0);
    await expect.poll(() => pulses(page)).toEqual(browserName === "webkit" ? ["tick", "tick"] : [[16, 40, 24]]);
});

test("A refused deletion never plays the success pattern", async ({ page }) => {
    const sheet = await deleteSheet(page, { setup: "nodelete" });
    const confirm = sheet.locator("[data-delete=confirm]");
    await confirm.click();
    await tick(page, confirm, "manual");
    await expect(sheet.getByRole("alert")).toContainText("A parent turned off For You profiles.");
    expect(await pulses(page)).toEqual([]);
});

for (const mode of ["disabled", "unsupported"]) test(`Delete stays silent with haptics ${mode}`, async ({ page }) => {
    const sheet = await deleteSheet(page, { enabled: mode !== "disabled", supported: mode !== "unsupported" });
    await sheet.locator("[data-delete=confirm]").click();
    await sheet.locator("[data-delete=confirm]").click();
    await expect(sheet).toHaveCount(0);
    expect(await pulses(page)).toEqual([]);
});

async function holdComment(page, options) {
    const first = await openFeed(page, options);
    await first.locator("[data-fy-action=comments]").click();
    const sheet = page.locator("dialog.fy-comments-sheet[open]");
    const words = sheet.locator("[data-c-press]").first();
    await expect(words).toBeVisible();
    await sheet.evaluate(el => Promise.all(el.getAnimations().map(animation => animation.finished)));
    await clearTicks(page);
    // Opening the menu also suppresses a trailing click. It must not
    // suppress the iPhone switch click that actually supplies feedback.
    await page.evaluate(() => { window.beforeHold = document.querySelector("input[switch]")?.checked; });
    await words.hover();
    await page.mouse.down();
    return words;
}

test("A native context menu during a comment hold gives one medium pulse", async ({ page, browserName }) => {
    const words = await holdComment(page);
    // On Android the browser can announce a hold before the JS timer.
    await words.dispatchEvent("contextmenu");
    await page.mouse.up();
    await expect(page.locator("dialog.safety-action-sheet[open]")).toHaveCount(1);
    await page.waitForTimeout(550);
    expect(await pulses(page)).toEqual([browserName === "webkit" ? "tick" : "medium"]);
});

for (const theme of ["light", "dark"]) test("A deliberate comment hold gives one pattern and keeps the next tap in " + theme, async ({ page, browserName }, info) => {
    await page.emulateMedia({ colorScheme: theme });
    await holdComment(page, { enabled: theme === "light" });
    const menu = page.locator("dialog.safety-action-sheet[open]");
    await expect(menu).toBeVisible();
    await page.mouse.up();
    expect(await pulses(page)).toEqual(theme === "dark" ? [] : [browserName === "webkit" ? "tick" : "medium"]);
    if (browserName === "webkit" && theme === "light") {
        expect(await page.evaluate(() => document.querySelector("input[switch]")?.checked !== window.beforeHold)).toBe(true);
    }
    await page.screenshot({ path: info.outputPath("comment-hold-" + theme + ".png"), scale: "css", animations: "disabled" });
    await menu.getByRole("button", { name: "Cancel", exact: true }).click();
    await expect(menu).toHaveCount(0, { timeout: 1500 });
});

for (const reason of ["close", "scroll", "drag outside", "second finger"]) test("A comment hold cancelled by " + reason + " stays silent", async ({ page }) => {
    const words = await holdComment(page);
    if (reason === "close") await page.keyboard.press("Escape");
    if (reason === "scroll") await page.locator("dialog.fy-comments-sheet[open] [data-c-scroll]").dispatchEvent("scroll");
    if (reason === "drag outside") await page.mouse.move(10, 10);
    if (reason === "second finger") await words.dispatchEvent("pointerdown", { pointerType: "touch", isPrimary: false });
    await page.waitForTimeout(650);
    await page.mouse.up();
    expect(await pulses(page)).toEqual([]);
    await expect(page.locator("dialog.safety-action-sheet[open]")).toHaveCount(0);
});

for (const result of ["success", "limited", "disabled", "sign-out"]) test("For You refresh gives one result pattern on " + result, async ({ page, browserName }, info) => {
    const theme = result === "limited" ? "dark" : "light";
    await page.emulateMedia({ colorScheme: theme });
    await openFeed(page, { enabled: result !== "disabled" });
    await page.getByRole("button", { name: "Profile", exact: true }).click();
    await page.locator("[data-profile-settings]").click();
    const row = page.locator("#forYouSettings [data-fy-refresh]");
    await expect(row).toBeVisible();
    await page.evaluate(async path => {
        const { api } = (await import(path)).forYouScreens();
        api.refresh = () => new Promise((resolve, reject) => {
            window.finishRefresh = limited => limited ? reject({ status: 429, detail: { code: "for_you_refresh_limited" } }) : resolve();
        });
    }, modulePath("for-you/profile-gate.js"));
    if (result === "disabled") await row.click();
    else await tick(page, row);
    await clearTicks(page);
    await page.getByRole("button", { name: "Start fresh", exact: true }).last().click();
    await page.waitForFunction(() => Boolean(window.finishRefresh));
    expect.soft(await pulses(page)).toEqual([]);
    if (result === "sign-out") {
        await page.evaluate(() => dispatchEvent(new Event("valid:session-expired")));
        await expect(row).toHaveCount(0);
    }
    await page.evaluate(limited => window.finishRefresh(limited), result === "limited");
    await page.waitForTimeout(150);
    if (result === "limited" || result === "success") {
        await page.screenshot({ path: info.outputPath("refresh-" + theme + ".png"), scale: "css", animations: "disabled" });
    }
    const success = browserName === "webkit" ? ["tick", "tick"] : [[16, 40, 24]];
    expect(await pulses(page)).toEqual(result === "limited" ? ["tick"] : result === "success" ? success : []);
});

test("a late acting handle cannot consume a Message press or lose its haptic", async ({ page }) => {
    const first = await openFeed(page, { chat: true });
    await page.evaluate(async path => {
        const api = await (await import(path)).forYouSetupAPI();
        const read = api.profiles;
        const gate = new Promise(resolve => { window.finishActing = resolve; });
        api.profiles = async (...args) => {
            const result = await read(...args);
            await gate;
            window.actingReturned = true;
            return result;
        };
    }, modulePath("for-you/profile-gate.js"));
    await first.locator(".fy-owner").click();
    const message = page.locator("[data-fy-message]");
    await expect(message).toBeVisible();
    await clearTicks(page);
    await message.hover();
    await page.mouse.down();
    await message.evaluate(async original => {
        window.finishActing();
        window.pressedMessage = original;
    });
    await page.waitForFunction(() => window.actingReturned, null, { timeout: 3000 });
    await page.mouse.up();
    expect(await message.evaluate(current => current === window.pressedMessage)).toBe(true);
    await expect(page.locator(".fy-dm textarea")).toBeVisible();
    expect(await pulses(page)).toEqual(["tick"]);
});
