import { expect, test } from "@playwright/test";
import { modulePath } from "./fixtures/app-modules.js";

async function signIn(page, setup) {
    await page.goto(`/app/?demo=1&signin=1&recap=off&tab=feed&foryou=1&fysetup=${setup}`);
    await page.getByRole("button", { name: /^sign in$/i }).first().click();
    await expect(page.locator(".fy-page").first()).toBeVisible({ timeout: 20_000 });
}

const debug = page => page.evaluate(() => window.__validForYou.debug());
const writes = async page => (await debug(page)).requests.filter(r => r.method !== "GET" && r.path.includes("/posts/"));
const options = page => page.getByRole("button", { name: "Post options", exact: true }).first();
const menu = page => page.locator("dialog[data-fy-owner][open]");

test("another creator has reporting, never owner actions", async ({ page }) => {
    await signIn(page, "two");
    const post = page.locator(".fy-page").first();
    await expect(post.getByRole("button", { name: "Post options" })).toHaveCount(0);
    await post.getByRole("button", { name: "Share", exact: true }).click();
    await expect(page.getByRole("button", { name: "Report", exact: true })).toBeVisible();
});

for (const [width, colorScheme] of [[320, "dark"], [390, "light"]]) {
    test.describe(`${width} ${colorScheme}`, () => {
        test.use({ viewport: { width, height: width === 320 ? 568 : 844 }, colorScheme });
        test("owner rail separates share count from options and never counts a self-share", async ({ page }, info) => {
            await signIn(page, "mine");
            const { current } = await debug(page);
            const post = page.locator(`[data-fy-page="${current}"]`);
            const share = post.getByRole("button", { name: "Share", exact: true });
            await expect(share).toHaveText("1");
            await expect(share).toHaveAccessibleDescription("1 share");
            await expect(post.locator(".fy-relation")).toHaveCount(0, { timeout: 750 });
            await expect(options(page)).toBeInViewport({ ratio: 1 });
            await expect(share).toBeInViewport({ ratio: 1 });
            await page.screenshot({ path: info.outputPath(`share-count-${colorScheme}.png`), animations: "disabled", scale: "css" });
            await page.evaluate(() => { navigator.clipboard.writeText = async url => { window.copiedLink = url; }; });
            await share.click();
            const sheet = page.locator("dialog.fy-share-sheet[open]");
            await expect(sheet).toBeVisible();
            await expect(sheet.getByText("Report")).toHaveCount(0);
            await expect(sheet.getByText("Delete")).toHaveCount(0);
            await sheet.locator("[data-fy-copy]").click();
            expect(await page.evaluate(() => window.copiedLink)).toContain(current);
            await sheet.locator('[data-fy-choice=""]').click();
            await expect(share).toHaveText("1");
            await options(page).click();
            await expect(menu(page).getByText("Delete")).toBeVisible();
            expect(await writes(page)).toEqual([]);
        });

        test("private post choices, pin and Only me update without sharing or changing profile privacy", async ({ page }, info) => {
            await signIn(page, "private");
            const sheet = menu(page);
            await expect(options(page)).toBeVisible({ timeout: 2500 });
            await options(page).click();
            await expect(sheet.getByText("Post options")).toBeVisible();
            await expect(sheet.getByText("Report")).toHaveCount(0);
            expect((await debug(page)).requests.filter(r => r.path.includes("/comments?"))).toHaveLength(0);
            await page.screenshot({ path: info.outputPath(`owner-${width}-${colorScheme}.png`), animations: "disabled" });
            await sheet.getByText("Pin to profile").click();
            await expect(sheet).toHaveCount(0);
            await options(page).click();
            await expect(sheet.getByText("Unpin")).toBeVisible();
            await sheet.getByText("Who can see this").click();
            await expect(sheet.getByText("Everyone")).toHaveCount(0);
            await expect(sheet.getByText("Only me")).toBeVisible();
            await page.screenshot({ path: info.outputPath(`owner-audience-${width}-${colorScheme}.png`), animations: "disabled" });
            await sheet.getByText("Only me").click();
            await expect(sheet).toHaveCount(0);
            await options(page).click();
            for (const name of ["Unpin", "Pin to profile", "Comments"]) await expect(sheet.getByText(name)).toHaveCount(0);
            const { current, identities } = await debug(page);
            expect(identities[0].is_private).toBe(true);
            expect((await writes(page)).map(r => [r.method, r.path, r.body])).toEqual([
                ["PUT", `/users/demo-user/posts/${current}/pin`, null],
                ["PUT", `/users/demo-user/posts/${current}/audience`, { audience: "only_me" }],
            ]);
        });
    });
}

test("confirm public video audience, cancel a widening, and change comments on demand", async ({ page }) => {
    await signIn(page, "mine");
    const sheet = menu(page);
    await options(page).click();
    await sheet.getByText("Who can see this").click();
    await expect(sheet.getByText(/People can save and reshare/)).toBeVisible();
    await sheet.getByText("Followers", { exact: true }).click();
    await expect(sheet).toHaveCount(0);
    await options(page).click();
    await sheet.getByText("Who can see this").click();
    await sheet.getByText("Everyone", { exact: true }).click();
    const confirm = page.getByRole("dialog", { name: "Share with Everyone?" });
    await confirm.getByText("Cancel").click();
    expect(await writes(page)).toHaveLength(1);
    await sheet.getByText("Everyone", { exact: true }).click();
    await confirm.getByRole("button", { name: "Share" }).click();
    await expect(sheet).toHaveCount(0);
    for (const label of ["Off", "On"]) {
        await options(page).click();
        await sheet.getByText("Comments", { exact: true }).click();
        const choice = sheet.getByRole("button", { name: new RegExp("^" + label) });
        await expect(choice).toHaveAttribute("aria-pressed", "false");
        await choice.click();
        await expect(sheet).toHaveCount(0);
    }
    expect((await writes(page)).map(r => [r.method, r.path.split("/").pop(), r.body])).toEqual([
        ["PUT", "audience", { audience: "followers" }], ["PUT", "audience", { audience: "everyone" }],
        ["PUT", "comments-setting", { off: true }], ["PUT", "comments-setting", { off: false }],
    ]);
});

test("pin limit rolls back, a retry only writes once and the profile grid reorders on return", async ({ page }) => {
    await signIn(page, "two&fypins=full");
    await page.locator(".fy-layer [data-fy-header-profile]").click();
    const grid = page.locator(".fy-profile-screen:not(.hidden) [data-fy-tile]");
    await expect(grid).toHaveCount(5);
    const label = await grid.nth(1).getAttribute("aria-label");
    await grid.nth(1).click();
    const player = page.locator(".fy-list-screen:not(.hidden)");
    const open = player.locator('[data-fy-page="p-0001-1"]').getByRole("button", { name: "Post options" });
    await expect(player.locator('[data-fy-page="p-0001-1"] [data-fy-action="share"]')).toHaveText("Share");
    await open.click();
    const sheet = menu(page);
    await sheet.getByText("Pin to profile").click();
    await expect(sheet.getByRole("alert")).toHaveText("You can pin up to 3 posts. Unpin one first.");
    await sheet.getByText("Pin to profile").evaluate(node => { node.click(); node.click(); });
    await expect(sheet).toHaveCount(0);
    await player.locator("[data-fy-close]").click();
    await expect(grid.first()).toHaveAttribute("aria-label", label + ", pinned");
    await grid.first().click();
    await open.click();
    await sheet.getByText("Unpin").click();
    await expect(sheet).toHaveCount(0);
    await player.locator("[data-fy-close]").click();
    await expect(grid.nth(1)).toHaveAttribute("aria-label", label);
    expect((await writes(page)).map(r => r.method)).toEqual(["PUT", "PUT", "DELETE"]);
});

test("Mute this post sits above Delete, saves, and says so when it can't", async ({ page }, info) => {
    await page.setViewportSize({ width: 393, height: 852 });
    await signIn(page, "mine&fymute=fail");
    const sheet = menu(page);
    await options(page).click();
    const mute = sheet.getByRole("button", { name: "Mute this post" });
    await expect(mute).toBeVisible();
    await expect(sheet.locator("[data-owner-choice]")).toHaveText([/^\s*Who can see this/, "Comments", "Pin to profile", "Mute this post", "Delete"]);
    for (const colorScheme of ["light", "dark"]) {
        await page.emulateMedia({ colorScheme });
        await page.screenshot({ path: info.outputPath(`mute-${colorScheme}.png`), animations: "disabled", scale: "css" });
    }
    await mute.click();
    await expect(sheet.getByRole("alert")).toHaveText("Couldn't save that. Please try again.");
    await mute.click();
    await expect(sheet).toHaveCount(0);
    await options(page).click();
    // Another page of the sheet keeps the row for Back.
    await expect(sheet.getByRole("button", { name: "Unmute this post" })).toBeVisible();
    await sheet.getByText("Comments", { exact: true }).click();
    await sheet.getByRole("button", { name: "Back" }).click();
    await sheet.getByRole("button", { name: "Unmute this post" }).click();
    await expect(sheet).toHaveCount(0);
    const { requests, current } = await debug(page);
    expect(requests.filter(r => r.path.startsWith("/notification-preferences") && r.method === "PUT").map(r => [r.path, r.body])).toEqual(
        [true, true, false].map(muted => [`/notification-preferences/posts/${current}`, { muted }]));
});

test("a server without post alerts leaves the other options as they were", async ({ page }) => {
    await signIn(page, "mine&fymute=off");
    await options(page).click();
    await expect.poll(async () => (await debug(page)).requests.some(r => r.path.startsWith("/notification-preferences/posts/"))).toBe(true);
    await page.waitForTimeout(300);
    await expect(menu(page).locator("[data-owner-choice]")).toHaveText([/^\s*Who can see this/, "Comments", "Pin to profile", "Delete"]);
});

test("delete requires confirmation and removes exactly the selected post", async ({ page }) => {
    await signIn(page, "mine");
    const { current } = await debug(page);
    await options(page).click();
    const sheet = menu(page);
    await sheet.getByText("Delete").click();
    const confirm = page.getByRole("dialog", { name: "Delete this post?" });
    await confirm.getByText("Cancel").click();
    expect(await writes(page)).toEqual([]);
    await sheet.getByText("Delete").click();
    await confirm.getByRole("button", { name: "Delete" }).click();
    await expect(page.locator(`[data-fy-page="${current}"]`)).toHaveCount(0);
    expect((await writes(page)).map(r => [r.method, r.path])).toEqual([["DELETE", `/users/demo-user/posts/${current}`]]);
});

test("closing Share during a slow page stops further chat reads", async ({ page }) => {
    await signIn(page, "two");
    await page.evaluate(async path => {
        const { DemoAPI } = await import(path);
        window.chatReads = [];
        const held = new Promise(resolve => { window.releasePage = resolve; });
        const original = DemoAPI.prototype.getChats;
        DemoAPI.prototype.getChats = async function (...args) {
            if (args[1] !== 50) return original.apply(this, args);
            window.chatReads.push(args[2]);
            if (args[2] === 0) await held;
            return { items: Array.from({ length: 50 }, (_, i) => ({ id: "unavailable-" + i })) };
        };
    }, modulePath("demo-api.js"));
    await page.locator(".fy-page").first().locator("[data-fy-action=share]").click();
    await expect.poll(() => page.evaluate(() => window.chatReads)).toEqual([0]);
    await page.locator("dialog.fy-share-sheet [data-fy-choice='']").first().click();
    await expect(page.locator("dialog.fy-share-sheet")).toHaveCount(0);
    const reads = await page.evaluate(async () => {
        window.releasePage();
        await new Promise(resolve => setTimeout(resolve, 0));
        return window.chatReads;
    });
    expect(reads).toEqual([0]);
});

test("a native share finishing after sign-out cannot report as the next account", async ({ page }) => {
    await signIn(page, "two");
    await page.evaluate(async path => {
        const { DemoAPI } = await import(path);
        const login = DemoAPI.prototype.demoLogin;
        DemoAPI.prototype.demoLogin = async function (...args) {
            const answer = await login.apply(this, args);
            return { ...answer, user: { ...answer.user, id: "demo-user-b" } };
        };
        navigator.share = () => new Promise(resolve => { window.releaseShare = resolve; });
    }, modulePath("demo-api.js"));
    await page.locator(".fy-page").first().locator("[data-fy-action=share]").click();
    await page.locator("dialog.fy-share-sheet [data-fy-app=more]").click();
    await page.waitForFunction(() => !!window.releaseShare);
    await page.evaluate(() => window.dispatchEvent(new Event("valid:session-expired")));
    await page.getByRole("button", { name: /^sign in$/i }).first().click();
    await expect(page.locator(".fy-page").first()).toBeVisible();
    await page.evaluate(() => window.releaseShare());
    expect((await debug(page)).requests.filter(r => r.path.endsWith("/post-shares"))).toEqual([]);
});

test("a legacy main post uses the viewer ID and offers no unsupported audience widening", async ({ page }) => {
    await signIn(page, "mainowner");
    await expect(page.locator(".fy-page").first().getByRole("button", { name: "Share", exact: true })).toHaveText("1");
    await expect(options(page)).toBeVisible({ timeout: 2500 });
    await options(page).click();
    const sheet = menu(page);
    await expect(sheet.getByText("Delete")).toBeVisible();
    await expect(sheet.getByText("Who can see this")).toHaveCount(0);
    await expect(sheet.getByText("Report")).toHaveCount(0);
    await sheet.getByText("Comments").click();
    await expect(sheet.getByRole("button", { name: /^On/ })).toHaveAttribute("aria-pressed", "true");
    expect(await writes(page)).toEqual([]);
});
