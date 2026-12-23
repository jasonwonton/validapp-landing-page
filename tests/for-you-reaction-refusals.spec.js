import { expect, test } from "@playwright/test";
import { modulePath } from "./fixtures/app-modules.js";

const first = page => page.locator(".fy-layer .fy-page").first();
const heart = page => first(page).locator("[data-fy-action=like]");
const sheet = page => page.getByRole("dialog", { name: "Followers only" });
const picker = page => page.locator("dialog[data-for-you-switcher][open]");
const otherProfile = page => picker(page).locator("[data-switcher-use][aria-pressed=false]");
const read = page => page.evaluate(() => window.__validForYou.debug());
const writes = async page => (await read(page)).requests.filter(r => r.method !== "GET" && /\/(like|save|follow|for-you-profile-selection)(\?|$)/.test(r.path));

async function open(page, query = "fylike=selected&fysetup=two") {
    await page.goto("/app/?demo=1&signin=1&recap=off&tab=feed&foryou=1&" + query);
    await page.evaluate(async path => {
        const { DemoAPI } = await import(path);
        const base = DemoAPI.prototype.getConfig;
        DemoAPI.prototype.getConfig = async function (...args) {
            return { ...await base.apply(this, args), for_you_saves_enabled: true, for_you_reposts_public: true };
        };
    }, modulePath("demo-api.js"));
    await page.getByRole("button", { name: /^sign in$/i }).first().click();
    await expect(first(page)).toBeVisible();
}

for (const colorScheme of ["light", "dark"]) test("a refused heart lets me choose a profile without retrying in " + colorScheme, async ({ page }, info) => {
    await page.setViewportSize({ width: 320, height: 568 });
    await page.emulateMedia({ colorScheme });
    await open(page);
    const actor = (await read(page)).selection.identity_id;
    await heart(page).click();
    const refusal = sheet(page);
    await expect(refusal).toBeVisible();
    await expect(refusal).not.toContainText("@");
    expect(await refusal.evaluate(el => el.scrollWidth <= el.clientWidth && el.scrollHeight <= el.clientHeight)).toBe(true);
    await expect(heart(page)).toHaveAttribute("aria-pressed", "false");
    expect(await writes(page)).toHaveLength(1);
    await page.screenshot({ path: info.outputPath("fy-recovery-" + colorScheme + ".png"), scale: "css", animations: "disabled" });
    await refusal.getByRole("button", { name: "Switch profile" }).click();
    const other = otherProfile(page);
    await expect(other).toHaveCount(1);
    await page.screenshot({ path: info.outputPath("fy-picker-" + colorScheme + ".png"), scale: "css", animations: "disabled" });
    expect((await read(page)).selection.identity_id).toBe(actor);
    expect(await writes(page)).toHaveLength(1);
    const selected = await other.getAttribute("data-switcher-use");
    await other.click();
    await expect.poll(async () => (await read(page)).selection.identity_id).toBe(selected);
    await expect(picker(page)).toHaveCount(0);
    expect((await writes(page)).filter(r => r.path.endsWith("/like"))).toHaveLength(1);
    await heart(page).click();
    await expect.poll(async () => (await read(page)).sent.filter(e => e.type === "like").length).toBe(1);
    expect((await writes(page)).filter(r => r.path.endsWith("/like"))).toHaveLength(2);
});

async function openRecovery(page) {
    await open(page);
    await heart(page).click();
    await sheet(page).getByRole("button", { name: "Switch profile" }).click();
    await expect(otherProfile(page)).toBeVisible();
}

test("a failed profile choice keeps the recovery picker open for an explicit retry", async ({ page }) => {
    await openRecovery(page);
    const selected = await otherProfile(page).getAttribute("data-switcher-use");
    await page.evaluate(async path => {
        const setup = await (await import(path)).forYouSetupAPI();
        const select = setup.select;
        setup.select = async () => { setup.select = select; throw new Error(); };
    }, modulePath("for-you/profile-gate.js"));
    await otherProfile(page).click();
    await expect(picker(page)).toContainText("Couldn’t switch profiles.");
    expect(await writes(page)).toHaveLength(1);
    await otherProfile(page).click();
    await expect.poll(async () => (await read(page)).selection.identity_id).toBe(selected);
    expect((await writes(page)).filter(r => r.path.endsWith("/like"))).toHaveLength(1);
});

test("a second dialog opening during a profile choice prevents the switch", async ({ page }) => {
    await openRecovery(page);
    const actor = (await read(page)).selection.identity_id;
    await otherProfile(page).evaluate(button => {
        button.click();
        const dialog = document.createElement("dialog");
        document.body.append(dialog);
        dialog.showModal();
    });
    await expect(picker(page)).toHaveCount(0);
    await expect(page.locator("dialog[open]")).toHaveCount(1);
    expect((await read(page)).selection.identity_id).toBe(actor);
    expect(await writes(page)).toHaveLength(1);
});

test("View creator requires an explicit follow with this profile", async ({ page }) => {
    await open(page);
    const actor = (await read(page)).selection.identity_id;
    await heart(page).click();
    await sheet(page).getByRole("button", { name: "View creator" }).click();
    const follow = page.locator(".fy-profile-screen:not(.hidden) [data-fy-follow-action=follow]");
    await expect(follow).toBeVisible();
    expect(await writes(page)).toHaveLength(1);
    await follow.click();
    await expect.poll(async () => (await writes(page)).find(r => r.path.endsWith("/follow"))?.body?.follower_identity_id).toBe(actor);
    expect((await writes(page)).filter(r => r.path.endsWith("/like"))).toHaveLength(1);
});

for (const [query, action, message] of [
    ["fylike=removed", "like", "This post isn't available."],
    ["fylike=parent", "like", "A parent turned off For You profiles."],
    ["fylike=fail", "like", "Couldn't update your like. Try again."],
    ["fylike=followers&fysetup=mainowner", "like", "Couldn't update your like. Try again."],
    ["fysave=removed", "repost", "This post isn't available."],
    ["fysave=limited", "repost", "Too many tries. Wait a moment and try again."],
]) test(query + " rolls back without offering a different profile", async ({ page }) => {
    await open(page, query);
    const button = first(page).locator(`[data-fy-action=${action}]`);
    const count = await button.textContent();
    await button.click();
    await expect(page.locator("#toast")).toContainText(message);
    await expect(button).toHaveAttribute("aria-pressed", "false");
    await expect(button).toHaveText(count);
    await expect(sheet(page)).toHaveCount(0);
    await expect(first(page).locator("[data-fy-action=retry-repost]")).toBeHidden();
    expect(await writes(page)).toHaveLength(1);
});

test("a late refusal cannot interrupt a different post", async ({ page }) => {
    await open(page, "fylike=followers&foryoudelay=500");
    await heart(page).click();
    await expect.poll(async () => (await writes(page)).length).toBe(1);
    await page.locator("[data-fy-pager]").evaluate(el => el.scrollTo({ top: el.clientHeight, behavior: "instant" }));
    await expect.poll(async () => (await read(page)).posts.indexOf((await read(page)).current)).toBe(1);
    await expect(heart(page)).toHaveAttribute("aria-pressed", "false");
    await expect(sheet(page)).toHaveCount(0);
});

test("a switch elsewhere clears the old profile’s refusal", async ({ page }) => {
    await open(page);
    await heart(page).click();
    await expect(sheet(page)).toBeVisible();
    await page.evaluate(async path => {
        const { forYouSetupAPI, profilesChanged } = await import(path);
        const setup = await forYouSetupAPI();
        profilesChanged({ selection: await setup.select((await setup.profiles())[1].id) });
    }, modulePath("for-you/profile-gate.js"));
    await expect(sheet(page)).toHaveCount(0);
    expect((await writes(page)).filter(r => r.path.endsWith("/like"))).toHaveLength(1);
});

test("a slow accepted video heart stays pink until I undo it", async ({ page }) => {
    await open(page, "fysetup=two");
    await page.evaluate(async path => {
        const { api } = (await import(path)).forYouScreens();
        const like = api.like;
        api.like = async post => {
            const reply = await like(post);
            await new Promise(resolve => setTimeout(resolve, 2100));
            window.videoLikeAccepted = true;
            return reply;
        };
    }, modulePath("for-you/profile-gate.js"));
    const button = heart(page);
    await expect(button).toHaveAttribute("aria-pressed", "false");
    await button.click();
    await expect(button).toHaveAttribute("aria-pressed", "true");
    await page.waitForFunction(() => window.videoLikeAccepted);
    await expect.poll(async () => (await read(page)).sent.filter(e => e.type === "like").length).toBe(1);
    await expect(button).toHaveAttribute("aria-pressed", "true");
    const [put] = await writes(page);
    expect(put.method).toBe("PUT");
    expect(put.path).toMatch(/\/posting-identities\/[^/]+\/posts\/[^/]+\/like$/);
    await button.click();
    await expect.poll(async () => (await writes(page)).map(r => [r.method, r.path]))
        .toEqual([["PUT", put.path], ["DELETE", put.path]]);
    await expect(button).toHaveAttribute("aria-pressed", "false");
});

test("a stored repost with a lost response stays removable with no second PUT", async ({ page }, info) => {
    await open(page, "fysetup=two");
    const button = first(page).locator("[data-fy-action=repost]");
    await expect(button).toHaveAccessibleName("Repost");
    const id = await first(page).getAttribute("data-fy-page");
    await page.evaluate(async path => {
        const { api } = (await import(path)).forYouScreens();
        const send = api.setRepost;
        api.setRepost = async (...args) => {
            await send(...args);
            if (args[1]) throw { status: 408 };
        };
        for (const name of ["refreshPosts", "post"]) {
            const load = api[name];
            api[name] = async (...args) => {
                const result = await load(...args);
                if ((result.posts || [result]).some(post => post.saved_by_me)) window.confirmedRepostRead = true;
                return result;
            };
        }
    }, modulePath("for-you/profile-gate.js"));
    await button.click();
    await page.waitForFunction(() => window.confirmedRepostRead, null, { timeout: 3000 });
    await expect(button).toHaveAccessibleName("Remove repost");
    await expect(button).toHaveText("1");
    await expect(first(page).locator("[data-fy-action=retry-repost]")).toBeHidden();
    expect((await writes(page)).filter(r => r.path.includes("/save")).map(r => r.method)).toEqual(["PUT"]);
    for (const colorScheme of ["light", "dark"]) {
        await page.emulateMedia({ colorScheme });
        await expect(page.locator("html")).toHaveAttribute("data-theme", colorScheme);
        await page.screenshot({ path: info.outputPath("readback-" + colorScheme + ".png"), animations: "disabled", scale: "css" });
    }
    await button.click();
    await expect.poll(async () => (await writes(page)).filter(r => r.path.includes("/save")).map(r => r.method)).toEqual(["PUT", "DELETE"]);
    await expect(button).toHaveAccessibleName("Repost");
    await expect(button).toHaveText("0");
    expect((await writes(page)).filter(r => r.path.includes("/save")).every(r => r.path.includes("/posts/" + id + "/save"))).toBe(true);
});

for (const boundary of ["profile switch", "sign-out"]) test("a committed public repost loses its reply after " + boundary, async ({ page }) => {
    await open(page, "fysetup=two");
    const button = first(page).locator("[data-fy-action=repost]");
    const id = await first(page).getAttribute("data-fy-page");
    const actor = (await read(page)).selection.identity_id;
    const saves = async () => (await writes(page)).filter(r => r.path.includes("/save"));
    const gate = modulePath("for-you/profile-gate.js");
    await page.evaluate(async path => {
        const { api } = (await import(path)).forYouScreens();
        const send = api.setRepost;
        api.setRepost = async (...args) => {
            await send(...args);
            if (!args[1]) return;
            await new Promise(resolve => { window.loseRepostReply = resolve; });
            throw { status: 408 };
        };
    }, gate);
    await button.click();
    await page.waitForFunction(() => !!window.loseRepostReply);
    expect((await saves()).map(r => r.method)).toEqual(["PUT"]);
    expect((await saves())[0].path).toContain("/posts/" + id + "/save?public=true");
    if (boundary === "profile switch") {
        await page.evaluate(async path => {
            const { forYouSetupAPI, profilesChanged } = await import(path);
            const setup = await forYouSetupAPI();
            profilesChanged({ selection: await setup.select((await setup.profiles())[1].id) });
        }, gate);
        expect((await read(page)).selection.identity_id).not.toBe(actor);
    }

    await page.evaluate(async ({ path, id, logout }) => {
        const { api } = (await import(path)).forYouScreens();
        if (logout) window.__validForYou.reset();
        // Only count reconciliation after the timeout, not the new profile's heart read.
        window.saveReads = 0;
        for (const name of ["refreshPosts", "post"]) {
            const load = api[name];
            api[name] = async (...args) => {
                window.saveReads++;
                const result = await load(...args);
                if ((result.posts || [result]).some(post => post.id === id && post.saved_by_me)) window.saveConfirmed = true;
                return result;
            };
        }
        window.loseRepostReply();
        await new Promise(requestAnimationFrame);
    }, { path: gate, id, logout: boundary === "sign-out" });
    if (boundary === "sign-out") {
        expect(await page.evaluate(() => window.saveReads)).toBe(0);
        expect((await saves()).map(r => r.method)).toEqual(["PUT"]);
        return;
    }
    await expect.poll(() => page.evaluate(() => window.saveConfirmed), { timeout: 2000 }).toBe(true);
    await expect(button).toHaveAccessibleName("Remove repost");
    await expect(button).toHaveText("1");
    await expect(first(page).locator("[data-fy-action=retry-repost]")).toBeHidden();
    expect((await saves()).map(r => r.method)).toEqual(["PUT"]);
    await button.click();
    await expect.poll(async () => (await saves()).map(r => r.method)).toEqual(["PUT", "DELETE"]);
    await expect(button).toHaveAccessibleName("Repost");
});
