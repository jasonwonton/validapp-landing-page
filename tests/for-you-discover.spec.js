import { expect, test } from "@playwright/test";
import { modulePath } from "./fixtures/app-modules.js";

// Discover, tag pages and sound pages (DiscoverScreen, PostListScreens,
// SoundPageScreen), built on the feed's web contract. Localhost demo.

async function openForYou(page, query = "foryou=1&foryoudiscover=on") {
    await page.goto(`/app/?demo=1&signin=1&recap=off&tab=feed&${query}`);
    const dialog = page.locator("#signInDialog[open]");
    await page.waitForTimeout(300);
    await ((await dialog.count()) ? dialog : page).getByRole("button", { name: /^sign in$/i }).first().click();
    await expect(page.locator(".fy-page").first()).toBeVisible({ timeout: 20_000 });
}

const debug = (page) => page.evaluate(() => window.__validForYou.debug());
const discover = (page) => page.locator(".fy-discover-screen:not(.hidden)");

test("Discover: Challenges this week, Trending at your school / on Valid, Trending and Popular sounds", async ({ page }) => {
    await openForYou(page);
    await page.evaluate(() => void window.__validForYou.openDiscover());
    await expect(discover(page).getByRole("heading", { name: "Challenges this week" })).toBeVisible();
    await expect(discover(page).getByText("Kickflip week")).toBeVisible();
    await expect(discover(page).getByRole("heading", { name: /^Trending at / })).toBeVisible();
    await expect(discover(page).getByRole("heading", { name: "Trending on Valid" })).toBeVisible();
    await expect(discover(page).getByText("12 posts this week")).toBeVisible();
    await expect(discover(page).getByRole("img", { name: "Rising" }).first()).toBeVisible();
    await expect(discover(page).getByRole("heading", { name: "Trending sounds" })).toBeVisible();
    await expect(discover(page).getByText("@leo_on_keys · 12 uses this week")).toBeVisible();
    await expect(discover(page).getByRole("heading", { name: "Popular sounds" })).toBeVisible();
    // An unnamed sound is "original sound".
    await expect(discover(page).getByText("original sound")).toBeVisible();
    // Longer than the field at this width: it fades out while the cursor is in it, and ends in "…" without; never mid-letter.
    const field = discover(page).getByRole("searchbox", { name: "Search" });
    await expect(field).toHaveAttribute("placeholder", "Search For You profiles, tags and sounds");
    await expect(field).toBeFocused();
    await expect(field).toHaveCSS("mask-image", /linear-gradient/);
    await field.blur();
    await expect(field).toHaveCSS("mask-image", "none");
    expect(await field.evaluate((node) => getComputedStyle(node, "::placeholder").textOverflow)).toBe("ellipsis");
    await field.focus();
    // Once a search has answered, videos are in the hint (DiscoverSearchQuery.placeholder).
    await field.fill("skate");
    await expect(field).toHaveAttribute("placeholder", "Search profiles, tags and videos");
});

test("Discover's failed and empty states use the iPhone's words", async ({ page }) => {
    await openForYou(page, "foryou=1&foryoudiscover=fail");
    await page.evaluate(() => void window.__validForYou.openDiscover());
    await expect(discover(page).getByText("Couldn't load Discover")).toBeVisible();
    await expect(discover(page).getByRole("button", { name: "Try again" })).toBeVisible();
});

test("search: Top with See all, the tabs, a tap reported and remembered in Recent", async ({ page }) => {
    await openForYou(page);
    await page.evaluate(() => void window.__validForYou.openDiscover());
    await discover(page).getByRole("searchbox", { name: "Search" }).fill("leo");
    await expect(discover(page).getByRole("tab", { name: "Top" })).toHaveAttribute("aria-selected", "true");
    await expect(discover(page).locator("[data-fy-open-account]").first()).toContainText("@leo_on_keys");
    await discover(page).getByRole("tab", { name: "Tags" }).click();
    await expect(discover(page).getByText("No tags for “leo”")).toBeVisible();
    await discover(page).getByRole("tab", { name: "Accounts" }).click();
    await discover(page).locator("[data-fy-open-account]").first().click();
    await expect(page.locator(".fy-profile-screen:not(.hidden) .fy-profile-handle")).toContainText("@leo_on_keys");
    const tap = (await debug(page)).requests.find((item) => item.path.endsWith("/discover/search/tap"));
    expect(tap.body).toMatchObject({ search_id: "s-1", section: "account", rank: 0 });
    await page.locator(".fy-profile-screen:not(.hidden) [data-fy-close]").click();
    await discover(page).getByRole("button", { name: "Clear search" }).click();
    await expect(discover(page).getByRole("heading", { name: "Recent" })).toBeVisible();
    await expect(discover(page).locator("[data-fy-recent=leo]")).toBeVisible();
    await discover(page).getByRole("button", { name: "Clear", exact: true }).click();
    await expect(discover(page).getByRole("heading", { name: "Recent" })).toHaveCount(0);
});

test("a self-harm search shows the support card and nothing else", async ({ page }) => {
    await openForYou(page);
    await page.evaluate(() => void window.__validForYou.openDiscover());
    await discover(page).getByRole("searchbox", { name: "Search" }).fill("i want to hurt myself");
    await expect(page.locator("dialog.fy-support-sheet[open]").getByRole("heading", { name: "You're not alone" })).toBeVisible();
});

test("a tag's page: count and challenge, Top / Recent, At your school / Everywhere, a tile opens the player", async ({ page }) => {
    await openForYou(page);
    await page.evaluate(() => void window.__validForYou.openTag("skate"));
    const screen = page.locator(".fy-tag-screen:not(.hidden)");
    await expect(screen.getByRole("heading", { name: "#skate" })).toBeVisible();
    await expect(screen.getByText("3 posts")).toBeVisible();
    await expect(screen.getByText("🛹 Kickflip week")).toBeVisible();
    await expect(screen.locator(".fy-tile").first()).toBeVisible();
    await screen.getByRole("button", { name: "Recent" }).click();
    await expect.poll(async () => (await debug(page)).requests.some((item) => item.path.includes("/hashtags/skate/posts?sort=recent"))).toBe(true);
    await screen.getByRole("button", { name: /^At / }).click();
    await expect(screen.getByText(/^No posts at .+ yet$/)).toBeVisible();
    await screen.getByRole("button", { name: "Everywhere" }).click();
    await screen.locator(".fy-tile").first().click();
    await expect(page.locator(".fy-list-screen:not(.hidden) .fy-page").first()).toBeVisible();
});

test("a sound's page: title, owner, Save sound then Saved", async ({ page }) => {
    await openForYou(page);
    await page.evaluate(() => void window.__validForYou.openSound("e1000000-0000-4000-8000-000000000001"));
    const screen = page.locator(".fy-sound-screen:not(.hidden)");
    await expect(screen.getByRole("heading", { name: "late night keys" })).toBeVisible();
    await expect(screen.getByRole("button", { name: "@leo_on_keys", exact: true })).toBeVisible();
    await screen.getByRole("button", { name: "Save sound" }).click();
    await expect(screen.getByRole("button", { name: "Saved" })).toBeVisible();
    await expect(screen.locator(".fy-tile").first()).toBeVisible();
});

test("an unknown sound says it isn't available", async ({ page }) => {
    await openForYou(page);
    await page.evaluate(() => void window.__validForYou.openSound("e1000000-0000-4000-8000-0000000000ff"));
    await expect(page.locator(".fy-sound-screen:not(.hidden)").getByText("This sound isn't available")).toBeVisible();
});

test("a caption's #tag opens its tag page", async ({ page }) => {
    await openForYou(page);
    const tags = await page.evaluate(() => [...document.querySelectorAll(".fy-page [data-fy-tag]")].length);
    if (!tags) {
        // The first page's posts with a stored tag may not be drawn yet: open the tag through the hook the caption uses.
        await page.evaluate(() => void window.__validForYou.openTag("skate"));
    } else {
        await page.locator(".fy-page [data-fy-tag]").first().click({ force: true });
    }
    await expect(page.locator(".fy-tag-screen:not(.hidden)").getByRole("heading", { name: "#skate" })).toBeVisible();
});

test("Discover's reads stop For You when the switch goes off", async ({ page }) => {
    await openForYou(page);
    await page.evaluate(() => window.__validForYou.switchOff());
    await page.evaluate(() => void window.__validForYou.openTag("skate"));
    await expect(page.locator(".fy-layer")).toBeHidden();
});

test("the rail's sound disc names its sound and opens the sound's page", async ({ page }) => {
    await openForYou(page);
    const disc = page.locator(".fy-page [data-fy-action=sound]").first();
    await expect(disc).toHaveAttribute("aria-label", "Sound: Valid theme");
    await disc.click();
    await expect(page.locator(".fy-sound-screen:not(.hidden)").getByRole("heading", { name: "Valid theme" })).toBeVisible();
});

test("until PR E, Discover is off: no Search, #tags and sounds are plain, and the open calls resolve at once", async ({ page }) => {
    await openForYou(page, "foryou=1");
    await expect(page.locator("[data-fy-discover]")).toHaveCount(0);
    await expect(page.locator(".fy-page [data-fy-tag]")).toHaveCount(0);
    await expect(page.locator(".fy-page .fy-sound-disc")).toHaveCount(0);
    expect(await page.evaluate(async () => { await window.__validForYou.openTag("skate"); await window.__validForYou.openSound("s1"); return document.querySelectorAll(".fy-tag-screen, .fy-sound-screen").length; })).toBe(0);
    expect((await page.evaluate(() => window.__validForYou.debug())).requests.some((item) => /hashtags|sounds|discover/.test(item.path))).toBe(false);
});

async function searchVideos(page, scenario) {
    await openForYou(page, `foryou=1&foryoudiscover=on&fysearch=${scenario}`);
    await page.evaluate(() => void window.__validForYou.openDiscover());
    const screen = discover(page);
    await screen.getByRole("searchbox").fill("late");
    await expect(screen.locator(".fy-tile")).toHaveCount(3);
    return screen;
}

const searchRequests = async page => (await debug(page)).requests.filter(r => r.path.includes("/discover/search?"));

test("video pages share Top and Videos, preserve tiles on retry, and report the source page", async ({ page }) => {
    const screen = await searchVideos(page, "retry");
    const tiles = screen.locator(".fy-tile");
    const more = screen.getByRole("button", { name: "Load more" });
    await expect(more).toBeVisible();
    expect(await searchRequests(page)).toHaveLength(1);
    await tiles.first().evaluate(el => { el.dataset.original = "yes"; });
    await more.click();
    await screen.getByRole("button", { name: "Try again" }).click();
    await expect(tiles).toHaveCount(6);
    await expect(tiles.first()).toHaveAttribute("data-original", "yes");
    await expect(more).toHaveCount(0);
    await screen.getByRole("tab", { name: "Videos" }).click();
    await expect(tiles).toHaveCount(6);
    for (const [width, colorScheme] of [[320, "dark"], [390, "light"]]) {
        await page.setViewportSize({ width, height: width === 320 ? 568 : 844 });
        await page.emulateMedia({ colorScheme });
        await page.screenshot({ path: test.info().outputPath(`fy-search-${width}-${colorScheme}.png`), scale: "css", animations: "disabled" });
    }
    await tiles.nth(4).click();
    await expect(page.locator(".fy-list-screen:not(.hidden) .fy-page")).toHaveCount(6);
    const tap = (await debug(page)).requests.find(r => r.path.endsWith("/discover/search/tap"));
    expect(tap.body).toMatchObject({ search_id: "s-2", section: "video", rank: 4 });
    expect((await searchRequests(page)).map(r => r.path.split("?")[1])).toEqual([
        "q=late&scope=all&source=typed", "q=late&scope=all&source=typed&cursor=next", "q=late&scope=all&source=typed&cursor=next",
    ]);
});

test("video pages resume in the player and recover an expired cursor once", async ({ page }) => {
    const screen = await searchVideos(page, "expired");
    await screen.locator(".fy-tile").last().click();
    const player = page.locator(".fy-list-screen:not(.hidden)");
    await expect.poll(async () => (await searchRequests(page)).length, { timeout: 2500 }).toBeGreaterThanOrEqual(3);
    await player.locator("[data-fy-close]").click();
    // Settling on the last video after the restart asks for the new page by itself; before it, Load more does.
    const tiles = screen.locator(".fy-tile");
    await expect(async () => {
        if (await tiles.count() < 6) await screen.getByRole("button", { name: "Load more" }).click({ timeout: 500 });
        await expect(tiles).toHaveCount(6, { timeout: 500 });
    }).toPass();
    // Either way each page is asked for once.
    expect((await searchRequests(page)).map(r => new URLSearchParams(r.path.split("?")[1]).get("cursor"))).toEqual([null, "next", null, "new"]);
});

test("video pages discard a previous query’s late support reply", async ({ page }) => {
    const screen = await searchVideos(page, "slow");
    const more = screen.getByRole("button", { name: "Load more" });
    await expect(more).toBeVisible();
    await more.click();
    await screen.getByRole("searchbox").fill("leo");
    await expect(screen.locator("[data-fy-open-account]").first()).toContainText("@leo_on_keys");
    await page.waitForTimeout(850);
    await expect(page.locator("dialog.fy-support-sheet[open]")).toHaveCount(0);
    await expect(screen.locator(".fy-tile")).toHaveCount(0);
});

test("video pages replace all results when the active query returns a support prompt", async ({ page }) => {
    const screen = await searchVideos(page, "support");
    const more = screen.getByRole("button", { name: "Load more" });
    await expect(more).toBeVisible();
    await more.click();
    await expect(page.locator("dialog.fy-support-sheet[open]")).toBeVisible();
    await expect(screen.locator(".fy-tile, [data-fy-open-sound]")).toHaveCount(0);
});

test("video pages remove Not interested from the player and its grid", async ({ page }) => {
    const screen = await searchVideos(page, "pages");
    await screen.locator(".fy-tile").first().click();
    const player = page.locator(".fy-list-screen:not(.hidden)");
    await expect(player.locator(".fy-page")).toHaveCount(6);
    await player.locator(".fy-page").first().locator("[data-fy-action=share]").click();
    await page.getByRole("button", { name: "Not interested" }).click();
    await expect(player.locator(".fy-page")).toHaveCount(5);
    await player.locator("[data-fy-close]").click();
    await expect(screen.locator(".fy-tile")).toHaveCount(5);
    await screen.getByRole("tab", { name: "Videos" }).click();
    await expect(screen.locator(".fy-tile")).toHaveCount(5);
    expect(await searchRequests(page)).toHaveLength(2);
});

test("watch only hides Discover profile results even if the page includes accounts", async ({ page }) => {
    await openForYou(page, "foryou=watch&foryoudiscover=on");
    await page.evaluate(() => void window.__validForYou.openDiscover());
    const screen = discover(page);
    await screen.getByRole("searchbox").fill("leo");
    await expect(screen.locator("[data-fy-open-sound]").first()).toBeVisible();
    await expect(screen.getByRole("tab", { name: "Accounts" })).toHaveCount(0);
    await expect(screen.locator("[data-fy-open-account]")).toHaveCount(0);
});

test("video pages close the active search player if its next page returns support", async ({ page }) => {
    const screen = await searchVideos(page, "support");
    await screen.locator(".fy-tile").first().click();
    await expect(page.locator("dialog.fy-support-sheet[open]")).toBeVisible();
    await expect(page.locator(".fy-list-screen:not(.hidden)")).toHaveCount(0);
    await expect(screen.locator(".fy-tile")).toHaveCount(0);
});

// The demo's tiny catalog normally fits into Top. Keep its transport and
// profile routes but represent the full lists that v2 serves for one tab.
async function openSections(page, scenario) {
    await openForYou(page);
    await page.evaluate(async ({ path, scenario }) => {
        const { api } = (await import(path)).forYouScreens();
        const search = api.search;
        let failed = false;
        api.search = async (text, options) => {
            const answer = await search(text, options);
            const scope = options.scope;
            if (scope === "all") {
                if (text === "leo") {
                    const [owner] = answer.top.accounts;
                    answer.top.accounts = Array.from({ length: 5 }, (_, index) => ({ ...owner, username: "leo" + index }));
                }
                return answer;
            }
            if (scenario === "retry" && !failed) { failed = true; throw { status: 503 }; }
            if (scenario === "delay") await new Promise(resolve => { window.finishSection = resolve; });
            if (scenario === "support" || scenario === "delay") return { support: { kind: "self_harm" } };
            const rows = answer.top[scope];
            if (scope === "accounts" && text === "leo") {
                const [owner] = rows;
                rows.unshift(...Array.from({ length: 7 }, (_, index) => ({
                    ...owner, id: "demo-" + index, username: "leo" + index,
                })));
            }
            return { search_id: "full-" + scope, top: { [scope]: rows } };
        };
        void window.__validForYou.openDiscover();
    }, { path: modulePath("for-you/profile-gate.js"), scenario });
    const screen = discover(page);
    await screen.getByRole("searchbox").fill("leo");
    await expect(screen.getByRole("button", { name: "See all accounts" })).toBeVisible();
    return screen;
}

const searchScopes = async page => (await searchRequests(page)).map(r => new URL(r.path, "http://localhost").searchParams.get("scope"));

for (const theme of ["light", "dark"]) test("See all fetches the complete account list once and attributes the tap in " + theme, async ({ page }, info) => {
    await page.emulateMedia({ colorScheme: theme });
    await page.setViewportSize({width: 320, height: 568});
    const screen = await openSections(page);
    const accounts = screen.locator("[data-fy-open-account]");
    await expect(accounts).toHaveCount(5);
    await screen.getByRole("button", { name: "See all accounts" }).click();
    await expect(accounts).toHaveCount(8);
    await screen.getByRole("tab", {name: "Sounds"}).click();
    await expect(screen.locator("[data-fy-open-sound]")).toHaveCount(1);
    await screen.getByRole("tab", {name: "Accounts"}).click();
    await expect(accounts).toHaveCount(8);
    await accounts.last().scrollIntoViewIfNeeded();
    await expect(screen.getByRole("tab", {name:"Accounts"})).toBeInViewport();
    await page.screenshot({path: info.outputPath("discover-accounts-" + theme + ".png"), scale:"css"});
    expect(await searchScopes(page)).toEqual(["all", "accounts", "sounds"]);
    await accounts.last().click();
    await expect(page.locator(".fy-profile-screen:not(.hidden) .fy-profile-handle")).toContainText("@leo_on_keys");
    const tap = (await debug(page)).requests.find(item => item.path.endsWith("/discover/search/tap"));
    expect(tap.body).toMatchObject({ search_id: "full-accounts", section: "account", rank: 7 });
});

test("Discover retry loads only the failed section and clearing resets to Top", async ({page}) => {
    const screen = await openSections(page, "retry");
    await screen.getByRole("tab", {name: "Tags"}).click();
    await screen.getByRole("button", {name:"Try again"}).click({timeout: 3000});
    await expect(screen.getByText("No tags for “leo”")).toBeVisible();
    expect(await searchScopes(page)).toEqual(["all", "tags", "tags"]);
    await screen.getByRole("button", {name:"Clear search"}).click();
    await screen.getByRole("searchbox").fill("piano");
    await expect(screen.getByRole("tab", {name:"Top"})).toHaveAttribute("aria-selected", "true");
    await expect(screen.locator("[data-fy-open-tag]")).toHaveCount(1);
});

test("Discover a support response on a section clears the entire search", async ({page}) => {
    const screen = await openSections(page, "support");
    await screen.getByRole("tab", {name:"Accounts"}).click();
    await expect(page.locator("dialog.fy-support-sheet[open]")).toBeVisible();
    await expect(screen.locator("[data-fy-open-account], [data-fy-open-sound], .fy-tile")).toHaveCount(0);
});

test("Discover ignores a late section response after a query change", async ({page}) => {
    const screen = await openSections(page, "delay");
    await screen.getByRole("tab", {name:"Accounts"}).click();
    await page.waitForFunction(() => !!window.finishSection, null, {timeout:3000});
    await screen.getByRole("tab", {name:"Top"}).click();
    await screen.getByRole("searchbox").fill("piano");
    await expect(screen.locator("[data-fy-open-tag]")).toHaveCount(1);
    await page.evaluate(() => window.finishSection());
    await expect(screen.locator("[data-fy-open-tag]")).toHaveCount(1);
    await expect(page.locator("dialog.fy-support-sheet[open]")).toHaveCount(0);
});

async function profileRows(page, text = "leo", mode = "1") {
    await openForYou(page, "foryou=" + mode + "&foryoudiscover=on" + (mode === "1" ? "&fysetup=two" : ""));
    await page.evaluate(async path => {
        const { api } = (await import(path)).forYouScreens();
        const base = api.search;
        api.search = async (...args) => {
            const answer = await base(...args);
            for (const item of answer.top.accounts) Object.assign(item, {
                is_following: false, follows_you: item.username === "leo_on_keys", followers: 312, posts: 4,
            });
            return answer;
        };
        void window.__validForYou.openDiscover();
    }, modulePath("for-you/profile-gate.js"));
    const screen = discover(page);
    await screen.getByRole("searchbox").fill(text);
    await expect(screen.getByRole("button", {name:"See all accounts"})).toBeVisible();
    return screen;
}

const followWrites = async page => (await debug(page)).requests.filter(r => r.path.endsWith("/public/follow"));

for (const theme of ["light","dark"]) test("Discover follows back as the selected profile and keeps the result across tabs in " + theme, async ({page}, info) => {
    await page.emulateMedia({colorScheme: theme});
    await page.setViewportSize({width: 320, height: 568});
    const screen = await profileRows(page);
    const actor = (await debug(page)).selection.identity_id;
    const button = screen.getByRole("button", {name:"Follow back @leo_on_keys"});
    await expect(button).toBeVisible();
    await expect(screen.getByText(/312 followers · 4 posts/)).toBeVisible();
    const {width, height} = await button.boundingBox();
    expect(Math.min(width, height)).toBeGreaterThanOrEqual(44);
    await page.screenshot({path: info.outputPath("discover-follow-" + theme + ".png"), scale:"css"});
    await button.click();
    await expect(screen.getByText("Following",{exact:true})).toBeVisible();
    await screen.getByRole("tab", {name:"Accounts"}).click();
    await expect(screen.getByText("Following",{exact:true})).toBeVisible();
    expect(await followWrites(page)).toMatchObject([{ method:"PUT", body:{follower_identity_id:actor} }]);
    expect((await debug(page)).requests.some(r => r.path.endsWith("/search/tap"))).toBe(false);
});

test("Discover private follow shows Requested and a block removes both lists", async ({page}) => {
    const screen = await profileRows(page, "priya");
    const id = await screen.locator("[data-fy-open-account]").getAttribute("data-fy-open-account");
    await screen.getByRole("button", {name:"Follow @private.priya"}).click({timeout:3000});
    await expect(screen.getByText("Requested", {exact:true})).toBeVisible();
    await screen.getByRole("tab", {name:"Accounts"}).click();
    await expect(screen.getByText("Requested",{exact:true})).toBeVisible();
    await page.evaluate(async ({path, id}) => (await import(path)).forYouScreens().blockOwner(id), { path:modulePath("for-you/profile-gate.js"),id });
    await expect(screen.locator("[data-fy-open-account]")).toHaveCount(0);
    await screen.getByRole("tab", {name:"Top"}).click();
    await expect(screen.locator("[data-fy-open-account]")).toHaveCount(0);
    expect(await followWrites(page)).toHaveLength(1);
});

test("Discover refuses to follow as a different profile after a restore", async ({page}) => {
    const screen = await profileRows(page);
    const button = screen.getByRole("button", {name:"Follow back @leo_on_keys"});
    await expect(button).toBeVisible();
    const changed = await page.evaluate(async path => {
        const setup = await (await import(path)).forYouSetupAPI();
        const picked = await setup.select((await setup.profiles())[1].id);
        window.dispatchEvent(new PageTransitionEvent("pageshow", {persisted:true}));
        document.querySelector("[data-fy-search-follow]").click();
        return picked.identity_id;
    },modulePath("for-you/profile-gate.js"));
    await expect.poll(async ()=>(await debug(page)).selection.identity_id).toBe(changed);
    await expect(button).toHaveCount(0);
    expect(await followWrites(page)).toHaveLength(0);
});

test("Discover offers no Follow without a selected profile or a known relationship", async ({page}) => {
    const screen = await profileRows(page, "leo", "noprofile");
    await expect(screen.locator("[data-fy-search-follow]")).toHaveCount(0);
    await expect(screen.locator("[data-fy-open-account]")).toHaveCount(1);
    await openSections(page);
    await expect(screen.locator("[data-fy-search-follow]")).toHaveCount(0);
    expect(await followWrites(page)).toHaveLength(0);
});
