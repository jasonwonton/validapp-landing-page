import { expect, test } from "@playwright/test";
import { modulePath } from "./fixtures/app-modules.js";

const gate = modulePath("for-you/profile-gate.js");
const key = "valid:pwa:v1:demo-user:chat-account";
const mine = "d4000000-0000-4000-8000-000000000001";
const other = "d4000000-0000-4000-8000-000000000021";
const main = page => page.locator("[data-chat-accounts]");
const inbox = page => page.locator(".fy-dm:not(.hidden) [data-dm-accounts]");
const picker = page => page.locator("dialog[data-for-you-switcher][open]");
const tab = (page, panel) => page.locator('.nav-item[data-panel="' + panel + '"]').click();
const remembered = page => page.evaluate(key => JSON.parse(localStorage.getItem(key))?.data ?? null, key);
const writes = page => page.evaluate(() => window.__validForYou.debug().requests.filter(r =>
    r.method === "PUT" && r.path.endsWith("/for-you-profile-selection")).length);

async function start(page, panel = "chats") {
    await page.goto("/app/?demo=1&signin=1&recap=off&social=1&foryou=1&fysetup=two&tab=" + panel);
    await page.getByRole("button", { name: /^sign in$/i }).first().click();
    if (panel === "chats") await expect(main(page)).toBeVisible();
    if (panel === "feed") await expect(page.locator(".fy-layer [data-fy-header-profile]")).toBeVisible();
}
async function choose(page, id) {
    await picker(page).locator('[data-switcher-use="' + id + '"]').click();
    await expect(picker(page)).toHaveCount(0);
}
async function backToChats(page) {
    await page.goBack();
    await expect(inbox(page)).toHaveCount(0);
    await expect(main(page)).toBeVisible();
    await expect.poll(() => page.evaluate(() => history.state?.detail)).toBeFalsy();
}

for (const [width, theme] of [[320, "light"], [390, "dark"]]) test("only a new Chats tap restores the saved inbox in " + theme, async ({ page }, info) => {
    await page.setViewportSize({ width, height: width === 320 ? 568 : 844 });
    await page.emulateMedia({ colorScheme: theme });
    await start(page);
    await main(page).click();
    await choose(page, other);
    await expect(inbox(page)).toContainText("@jules.plays");
    await backToChats(page);
    await tab(page, "profile");
    await tab(page, "chats");
    await expect(inbox(page)).toContainText("@jules.plays", { timeout: 2500 });
    expect(await writes(page)).toBe(1);
    await expect(page.locator(".fy-dm .dm-row").first()).toBeVisible();
    await page.screenshot({ path: info.outputPath("restored-" + theme + ".png"), animations: "disabled", scale: "css" });
    await backToChats(page);
    await main(page).click();
    await picker(page).locator("[data-switcher-main]").click();
    await expect.poll(() => remembered(page)).toBeNull();
    await tab(page, "profile");
    await tab(page, "chats");
    await expect(main(page)).toBeVisible();
    await expect(inbox(page)).toHaveCount(0);
    expect(await writes(page)).toBe(1);
});

for (const panel of ["profile", "feed"]) test("explicitly picking a For You profile in " + panel + " carries over to Chats", async ({ page }) => {
    await start(page, panel);
    if (panel === "profile") await page.locator(".profile-type button").first().click();
    else {
        await page.locator(".fy-layer [data-fy-header-profile]").click();
        await page.locator(".fy-profile-screen:not(.hidden) [data-fy-switcher]").click();
    }
    const selected = panel === "feed" ? mine : other;
    await choose(page, selected);
    await expect.poll(() => remembered(page)).toBe(selected);
    await expect(page.locator(".fy-profile-screen:not(.hidden)")).toBeVisible();
    await page.goBack();
    await expect(page.locator(".fy-profile-screen:not(.hidden)")).toHaveCount(0);
    await tab(page, "chats");
    await expect(inbox(page)).toContainText(panel === "feed" ? "@jules.fy" : "@jules.plays");
    expect(await writes(page)).toBe(panel === "feed" ? 0 : 1);
});

async function seed(page, id = mine) {
    await page.evaluate(({ key, id }) => localStorage.setItem(key, JSON.stringify({ savedAt: Date.now(), data: id })), { key, id });
}

test("a saved choice does not open over launch, a re-tap or a requests link", async ({ page }) => {
    await start(page);
    await seed(page);
    await page.reload();
    const signIn = page.getByRole("button", { name: /^sign in$/i }).first();
    if (await signIn.isVisible()) await signIn.click();
    await expect(main(page)).toBeVisible();
    await expect(inbox(page)).toHaveCount(0);
    expect(await remembered(page)).toBe(mine);
    await tab(page, "chats");
    await tab(page, "profile");
    await page.evaluate(() => history.replaceState(history.state, "", location.href + "&requests=1"));
    await tab(page, "chats");
    await expect(page.locator('[data-chat-screen="requests"]')).toBeVisible();
    await expect(inbox(page)).toHaveCount(0);
    expect(await writes(page)).toBe(0);
});

test("the server’s current selection wins over a stale device preference without another PUT", async ({ page }) => {
    await start(page, "feed");
    await seed(page, other);
    await tab(page, "chats");
    await expect.poll(() => remembered(page), { timeout: 2200 }).toBeNull();
    await expect(main(page)).toBeVisible();
    await expect(inbox(page)).toHaveCount(0);
    expect(await writes(page)).toBe(0);
});

for (const action of ["change tab", "open picker", "expire session"]) test("a delayed account check yields to " + action, async ({ page }) => {
    await start(page, "feed");
    await seed(page);
    await page.evaluate(async path => {
        const { api } = (await import(path)).forYouScreens();
        const get = api.profileSelection;
        api.profileSelection = async () => {
            const result = await get();
            await new Promise(resolve => { window.releaseAccount = resolve; });
            return result;
        };
    }, gate);
    await tab(page, "chats");
    await page.waitForFunction(() => !!window.releaseAccount, null, { timeout: 2400 });
    if (action === "change tab") await tab(page, "profile");
    if (action === "open picker") await main(page).click();
    if (action === "expire session") {
        await page.evaluate(() => dispatchEvent(new Event("valid:session-expired")));
        await expect.poll(() => remembered(page)).toBeNull();
    }
    await page.evaluate(async () => { window.releaseAccount(); await new Promise(requestAnimationFrame); });
    await expect(inbox(page)).toHaveCount(0);
    if (action === "change tab") await expect(page.locator("#profilePanel")).toBeVisible();
    if (action === "open picker") await expect(picker(page)).toBeVisible();
});

test("a confirmed deletion drops the choice while a failed profiles read keeps it", async ({ page }) => {
    await start(page, "feed");
    await seed(page);
    await page.evaluate(async ({ path, gate }) => {
        const api = await (await import(gate)).forYouSetupAPI();
        const store = (await import(path)).switcherStore();
        api.profiles = async () => { throw new Error("Offline"); };
        await store.load();
        window.removeProfile = async () => {
            api.profiles = async () => ({ identities: [] });
            await store.load();
        };
    }, { path: modulePath("for-you/profile-switcher.js"), gate });
    expect(await remembered(page)).toBe(mine);
    await page.evaluate(() => window.removeProfile());
    expect(await remembered(page)).toBeNull();
});

test("a saved choice survives a relaunch, but only a deliberate visit opens it", async ({ page }) => {
    await start(page);
    await main(page).click();
    await choose(page, mine);
    await expect(inbox(page)).toBeVisible();
    await backToChats(page);
    await page.reload();
    const signIn = page.getByRole("button", { name: /^sign in$/i }).first();
    if (await signIn.isVisible()) await signIn.click();
    await expect(main(page)).toBeVisible();
    await expect(inbox(page)).toHaveCount(0);
    await tab(page, "profile");
    await tab(page, "chats");
    await expect(inbox(page)).toContainText("@jules.fy");
    expect(await writes(page)).toBe(0);
});

test("a room link and Back into the list never restore over the destination", async ({ page }) => {
    await start(page, "feed");
    await seed(page);
    await page.evaluate(() => history.replaceState(history.state, "", location.href + "&chat=chat-noah&message=msg-n3"));
    await tab(page, "chats");
    await expect(page.locator('[data-chat-screen="room"]')).toBeVisible();
    await expect(inbox(page)).toHaveCount(0);
    await page.locator(".nav-item[data-panel=chats]").click();
    await expect(page.locator('[data-chat-screen="list"]')).toBeVisible();
    await expect(inbox(page)).toHaveCount(0);
    expect(await writes(page)).toBe(0);
});

test("a failed confirmation neither sends nor destroys the saved choice", async ({ page }) => {
    await start(page, "feed");
    await seed(page);
    await page.evaluate(async path => {
        const { api } = (await import(path)).forYouScreens();
        const read = api.profileSelection;
        api.profileSelection = async () => {
            window.failedSelection = true;
            api.profileSelection = read;
            throw new Error("Offline");
        };
    }, gate);
    await tab(page, "chats");
    await page.waitForFunction(() => window.failedSelection, null, { timeout: 2000 });
    await expect(main(page)).toBeVisible();
    await expect(inbox(page)).toHaveCount(0);
    expect(await remembered(page)).toBe(mine);
    await tab(page, "profile");
    await tab(page, "chats");
    await expect(inbox(page)).toContainText("@jules.fy");
    expect(await writes(page)).toBe(0);
});

test("a push replacing the URL during verification takes precedence", async ({ page }) => {
    await start(page, "feed");
    await seed(page);
    await page.evaluate(async path => {
        const { api } = (await import(path)).forYouScreens();
        const get = api.profileSelection;
        const setup = await (await import(path)).forYouSetupAPI();
        const list = setup.profiles;
        api.profileSelection = async () => {
            const current = await get();
            history.replaceState(history.state, "", location.href + "&notification=chat_request");
            window.replacedRoute = true;
            return current;
        };
        setup.profiles = (...args) => { window.listedAfterPush = true; return list(...args); };
    }, gate);
    await tab(page, "chats");
    await page.waitForFunction(() => window.replacedRoute, null, { timeout: 2500 });
    await expect(main(page)).toBeVisible();
    await page.evaluate(async () => { await new Promise(requestAnimationFrame); });
    expect(await page.evaluate(() => !!window.listedAfterPush)).toBeFalsy();
    await expect(inbox(page)).toHaveCount(0);
});

test("a delayed profiles list cannot erase a newer choice made in another tab", async ({ page }) => {
    await start(page, "feed");
    await seed(page);
    await page.evaluate(async ({ gate, path, key, other }) => {
        const api = await (await import(gate)).forYouSetupAPI();
        const store = (await import(path)).switcherStore();
        api.profiles = async () => {
            localStorage.setItem(key, JSON.stringify({ savedAt: Date.now(), data: other }));
            return { identities: [] };
        };
        await store.load();
    }, { path: modulePath("for-you/profile-switcher.js"), gate, key, other });
    expect(await remembered(page)).toBe(other);
});

test("an inert signup parameter allows a later deliberate Chats visit", async ({ page }) => {
    await start(page, "feed");
    await seed(page);
    await page.evaluate(() => history.replaceState(history.state, "", location.href + "&signup=1"));
    await tab(page, "chats");
    await expect(inbox(page)).toContainText("@jules.fy", { timeout: 1800 });
});

test("a fresh server selection repairs a stale local choice before opening", async ({ page }) => {
    await start(page, "feed");
    await page.evaluate(async ({ path, other, switcher }) => {
        const gate = await import(path);
        gate.profilesChanged({ selection: { identity_id: other, for_you_mode: "profile" } });
        await (await import(switcher)).switcherStore().loading;
    }, { path: gate, other, switcher: modulePath("for-you/profile-switcher.js") });
    await seed(page);
    await tab(page, "chats");
    await expect(inbox(page)).toContainText("@jules.fy", { timeout: 1800 });
    expect(await page.evaluate(async path => (await (await import(path)).currentForYouSelection()).identity_id, gate)).toBe(mine);
    expect(await writes(page)).toBe(0);
});

test("invalid, expired and foreign account hints cannot trigger a server read", async ({ page }) => {
    await start(page, "feed");
    await page.evaluate(async path => {
        const { api } = (await import(path)).forYouScreens();
        const get = api.profileSelection;
        window.checks = 0;
        api.profileSelection = () => { window.checks++; return get(); };
    }, gate);
    for (const [data, age] of [[mine, 7 * 86400000], [mine, -60000], ["not-an-id", 0], [mine, null]]) {
        await page.evaluate(({ key, data, age }) => {
            const value = JSON.stringify({ data, savedAt: Date.now() - age });
            localStorage.setItem(key.replace("demo-user", "other-user"), value);
            if (age === null) localStorage.removeItem(key);
            else localStorage.setItem(key, value);
        }, { key, data, age });
        await tab(page, "chats");
        await expect(main(page)).toBeVisible();
        await page.evaluate(async () => { await new Promise(requestAnimationFrame); });
        await expect(inbox(page)).toHaveCount(0);
        expect(await page.evaluate(() => checks)).toBe(0);
        await tab(page, "profile");
    }
});

test("a newer explicit choice wins over an older server confirmation", async ({ page }) => {
    await start(page, "feed");
    await seed(page);
    await page.evaluate(async ({ path, other }) => {
        const gate = await import(path);
        const { api } = gate.forYouScreens();
        const get = api.profileSelection;
        api.profileSelection = async () => {
            const response = await get();
            api.profileSelection = get;
            await new Promise(resolve => { window.selectNewer = () => {
                gate.profilesChanged({ selection: { identity_id: other, for_you_mode: "profile" } });
                resolve();
            }; });
            return response;
        };
    }, { path: gate, other });
    await tab(page, "chats");
    await page.waitForFunction(() => !!window.selectNewer, null, { timeout: 2000 });
    await page.evaluate(() => window.selectNewer());
    await expect.poll(() => remembered(page)).toBeNull();
    expect(await page.evaluate(async path => (await (await import(path)).currentForYouSelection()).identity_id, gate)).toBe(other);
    await expect(inbox(page)).toHaveCount(0);
    expect(await writes(page)).toBe(0);
});

test("a picker reply after navigation cannot schedule a later automatic open", async ({ page }) => {
    await start(page);
    await main(page).click();
    await expect(picker(page)).toBeVisible();
    await page.evaluate(async path => {
        const setup = await (await import(path)).forYouSetupAPI();
        const select = setup.select;
        setup.select = async id => {
            const response = await select(id);
            await new Promise(resolve => { window.finishPick = resolve; });
            return response;
        };
    }, gate);
    await picker(page).locator('[data-switcher-use="' + other + '"]').click();
    await page.waitForFunction(() => !!window.finishPick, null, { timeout: 2000 });
    await page.evaluate(() => {
        history.replaceState(history.state, "", location.href + "&notification=chat_request");
        window.finishPick();
    });
    await expect(picker(page)).toHaveCount(0);
    expect(await remembered(page)).toBeNull();
    await expect(inbox(page)).toHaveCount(0);
});

test("a saved visit shares one fresh selection read and opens no conversation", async ({ page }) => {
    await start(page, "feed");
    await seed(page);
    await page.evaluate(async path => {
        const { api } = (await import(path)).forYouScreens();
        const get = api.profileSelection;
        window.checks = 0;
        api.profileSelection = () => { window.checks++; return get(); };
    }, gate);
    await tab(page, "chats");
    await expect(inbox(page)).toBeVisible();
    await expect(page.locator(".fy-dm .dm-row").first()).toBeVisible();
    await expect(page.locator(".fy-dm textarea")).toHaveCount(0);
    expect(await page.evaluate(() => checks)).toBe(1);
    expect(await writes(page)).toBe(0);
    await backToChats(page);
    expect(await page.evaluate(() => checks)).toBe(1);
});
