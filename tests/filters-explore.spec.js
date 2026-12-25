import { expect, test } from "@playwright/test";

// Explore, a filter's page, Yours, Share filter and a filter's link, over a
// pretend camera (the drawing itself is tests/filters-*.spec.js of render.js).
test.use({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, serviceWorkers: "block", permissions: ["clipboard-read", "clipboard-write"] });

const shot = (page, name) => page.screenshot({ path: `artifacts/filters-explore/${name}.png`, animations: "disabled" });

/** The app signed in, with a stand-in for the camera's sheet and everything Explore is given. */
async function start(page, { query = "", dark = false, chats = true } = {}) {
    await page.route("https://validappcdn.com/**", (route) => route.abort());
    if (dark) await page.emulateMedia({ colorScheme: "dark" });
    await page.goto(`/app/?demo=1&signin=1&filters=1${query}`);
    await page.getByRole("button", { name: /^sign in$/i }).click();
    await expect(page.getByRole("button", { name: "Feed", exact: true })).toHaveAttribute("aria-current", "page");
    await page.evaluate(async ({ dark, chats }) => {
        if (dark) document.documentElement.dataset.theme = "dark";
        const { filtersAPI } = await import("/app/filters/api.js");
        const { DemoAPI } = await import("/app/demo-api.js");
        const stage = document.createElement("dialog"), host = document.createElement("div");
        stage.className = "chat-sheet chat-camera-sheet"; stage.append(host); document.body.append(stage); stage.showModal();
        const t = window.t = { worn: [], told: [], opened: [], toasts: [], events: [], wearing: true, user: "demo-user" };
        const filters = { worn: null, wear: async (filter) => { t.worn.push(filter?.name ?? null); if (t.wearing === true) filters.worn = filter; return t.wearing; }, preview() {}, subscribe: () => () => {} };
        const chatAPI = chats ? new DemoAPI() : null;
        if (chatAPI) { chatAPI.user ||= { id: "demo-user" }; t.chatAPI = chatAPI; }
        t.context = {
            host, camera: { filters }, api: await filtersAPI({ demoMode: true }), userId: () => t.user, demoMode: true, chatAPI,
            getConfig: () => ({ camera_filter_directory_search_enabled: true, camera_filter_yours_enabled: true, ...t.config }),
            toast: (text) => t.toasts.push(text), haptic() {}, openProfile: (id) => t.opened.push(id),
        };
        t.explore = async (options = {}) => {
            const { openExplore } = await import("/app/filters/explore.js");
            t.sheet = openExplore(t.context, { onWear: (filter) => t.told.push(`wear ${filter.name}`), onMake: () => t.told.push("make"), ...options });
        };
        t.tokens = async () => { const { sharedTokens } = await import("/app/filters/link.js"); return sharedTokens(localStorage, "demo-user"); };
    }, { dark, chats });
}
const explore = async (page, options) => { await page.evaluate((given) => t.explore(given), options); return page.getByRole("dialog", { name: "Explore filters" }); };
const calls = (page, name) => page.evaluate((wanted) => window.__demoFilters.calls.filter((call) => call.name === wanted).map((call) => call.detail), name);
const names = (sheet) => sheet.locator(".filter-grid:visible .filter-tile-name");
const rows = (page) => page.locator(".filter-rows");

test("Explore lists the filters, Popular first, by kind, New and by name", async ({ page }) => {
    await start(page);
    const sheet = await explore(page);
    await expect(names(sheet)).toHaveText(["Paper hearts", "Butterfly blush", "Space cat", "Frosty", "Star rain", "Old movie"]);
    await expect(sheet.locator(".filter-tile").first()).toContainText("1,204 wears");
    await expect(sheet.locator(".filter-tile").last()).toContainText("1 wear");
    await expect(sheet.locator(".filter-tabs button")).toHaveText(["Popular", "New", "Yours"]);
    await expect(sheet.locator(".filter-kinds button")).toHaveText(["All", "Crowns & hats", "Glasses", "Characters", "Spooky", "Makeup", "Stickers"]);
    await shot(page, "01-explore");
    // A name a little too long is drawn smaller, not cut.
    const fits = (node) => { const line = document.createRange(); line.selectNodeContents(node); return line.getBoundingClientRect().width <= node.getBoundingClientRect().width + 0.05; };
    await expect.poll(() => sheet.locator(".filter-tile-name", { hasText: "Butterfly blush" }).evaluate(fits)).toBe(true);
    // Every plate is as wide as its tile allows, whatever the name; then the iPhone's sizes.
    const plates = await sheet.locator(".filter-plate").evaluateAll((all) => all.map((plate) => Math.round(plate.getBoundingClientRect().width)));
    expect(Math.max(...plates) - Math.min(...plates)).toBeLessThanOrEqual(1);
    const size = (selector) => sheet.locator(selector).first().evaluate((node) => { const box = node.getBoundingClientRect(), style = getComputedStyle(node); return [Math.round(box.height), parseFloat(style.fontSize)]; });
    expect(await size(".filter-chip")).toEqual([44, 15]);
    expect((await size(".filter-search"))[0]).toBe(42);
    expect((await size(".filter-tile-name"))[1]).toBe(14);
    expect((await size(".filter-count"))[1]).toBe(12);
    const [one, two] = await sheet.locator(".filter-tile").evaluateAll((tiles) => tiles.slice(0, 2).map((tile) => tile.getBoundingClientRect()).map(({ left, right }) => ({ left, right })));
    expect([Math.round(one.left), Math.round(two.left - one.right)]).toEqual([20, 12]);

    await sheet.getByRole("button", { name: "Stickers" }).click();
    await expect(names(sheet)).toHaveText(["Paper hearts", "Star rain"]);
    await expect(sheet.getByRole("button", { name: "Stickers" })).toHaveAttribute("aria-pressed", "true");
    await sheet.getByRole("button", { name: "Glasses" }).click();
    await expect(sheet.getByText("No filters here yet.")).toBeVisible();
    await shot(page, "02-none-of-a-kind");
    await sheet.getByRole("button", { name: "All", exact: true }).click();
    await sheet.getByRole("button", { name: "New", exact: true }).click();
    await expect(names(sheet).first()).toHaveText("Butterfly blush");
    expect((await calls(page, "browse")).at(-1)).toMatchObject({ tab: "new", offset: 0 });

    // A search is by name, over the tabs: they rest while it runs.
    const before = (await calls(page, "browse")).length;
    await sheet.getByRole("textbox", { name: "Search filters" }).pressSequentially("star", { delay: 20 });
    await expect(names(sheet)).toHaveText(["Star rain"]);
    expect((await calls(page, "browse")).slice(before).map(({ search }) => search)).toEqual(["star"]);
    await expect(sheet.getByRole("button", { name: "Popular" })).toBeDisabled();
    await shot(page, "03-search");
    await sheet.getByRole("textbox").fill("zzz");
    await expect(sheet.getByText("No filters with that name.")).toBeVisible();
    await sheet.getByRole("button", { name: "Clear search" }).click();
    await expect(names(sheet)).toHaveCount(6);
    await expect(sheet.getByRole("textbox")).toBeFocused();
    await sheet.getByRole("button", { name: "Close" }).click();
    await expect(sheet).toHaveCount(0);
});

test("more filters come as the list is scrolled, each once, past pages with none to show", async ({ page }) => {
    await start(page, { query: "&filtermany=60&filterpage=20" });
    const sheet = await explore(page);
    await expect(names(sheet).first()).toHaveText("Paper hearts");
    const scroll = sheet.locator(".filter-scroll:visible");
    await expect.poll(async () => { await scroll.evaluate((node) => node.scrollTo(0, node.scrollHeight)); return names(sheet).count(); }).toBe(66);
    const all = await names(sheet).allTextContents();
    expect(new Set(all).size).toBe(all.length);
    expect((await calls(page, "browse")).map(({ offset }) => offset)).toEqual([0, 20, 40, 60]);
    await sheet.getByRole("button", { name: "Close" }).click();
    // One undrawable filter a page: the first pages are empty, and the sheet reads on.
    await page.evaluate(() => { const [blue] = window.__demoFilters.rows.filter(({ filter }) => filter.name === "Blue hair"); Object.assign(window.__demoFilters, { pageSize: 1, rows: [blue, blue, ...window.__demoFilters.rows.filter(({ filter }) => filter.name === "Old movie")] }); });
    const again = await explore(page);
    await expect(names(again)).toHaveText(["Old movie"]);
});

test("a list that can't be read says so, and tries again", async ({ page }) => {
    await start(page, { query: "&filterfail=browse" });
    const sheet = await explore(page);
    await expect(sheet.getByText("Couldn't load filters. Try again.")).toBeVisible();
    await shot(page, "04-failed");
    await page.evaluate(() => { delete window.__demoFilters.fail.browse; });
    await sheet.getByRole("button", { name: "Try again" }).click();
    await expect(names(sheet)).toHaveCount(6);
});

test("the challenges are a row above the filters, and alone under their chip", async ({ page }) => {
    await start(page);
    await page.evaluate(async () => {
        const { challengeShelf } = await import("/app/filters/explore.js");
        await t.explore({ challenges: await challengeShelf({ lend: () => t.told.push("lend"), giveBack: () => t.told.push("back") }) });
    });
    const sheet = page.getByRole("dialog", { name: "Explore filters" });
    await expect(sheet.getByRole("heading", { name: "Challenges" })).toBeVisible();
    await expect(sheet.getByRole("heading", { name: "Filters", exact: true })).toBeVisible();
    await expect(sheet.locator(".filter-kinds button").nth(1)).toHaveText("Challenges");
    await expect(names(sheet)).toHaveCount(6);
    const published = await page.evaluate(async () => (await import("/app/weekly-game/challenges.js")).playableChallenges().map(({ release }) => release.game_id));
    const drawn = () => sheet.locator("[data-challenge]").evaluateAll((tiles) => tiles.map((tile) => tile.dataset.challenge));
    expect(await drawn()).toEqual(published);
    expect(Math.round((await sheet.locator("[data-challenge]").first().boundingBox()).width)).toBe(140);
    await shot(page, "05-challenges-row");
    await sheet.getByRole("button", { name: "See all" }).click();
    await expect(sheet.locator(".filter-kinds").getByRole("button", { name: "Challenges" })).toHaveAttribute("aria-pressed", "true");
    await expect(names(sheet)).toHaveCount(0);
    expect(await drawn()).toEqual(published);
    await shot(page, "06-challenges-all");
    // A search looks through the dares too; a kind lists filters only.
    const dare = await sheet.locator("[data-challenge]").first().locator(".weekly-game-challenge-words").innerText();
    await sheet.getByRole("textbox").fill(dare.split("\n")[0]);
    await expect(sheet.locator("[data-challenge]")).toHaveCount(1);
    await sheet.getByRole("textbox").fill("zzzz");
    await expect(sheet.getByText("No filters with that name.")).toBeVisible();
    await sheet.getByRole("button", { name: "Clear search" }).click();
    await sheet.getByRole("button", { name: "Spooky" }).click();
    await expect(sheet.locator("[data-challenge]")).toHaveCount(0);
    await expect(names(sheet)).toHaveText(["Frosty"]);
    // The game has the camera until it closes.
    await sheet.getByRole("button", { name: "All", exact: true }).click();
    await sheet.locator("[data-challenge]").first().click();
    const game = page.locator("dialog.weekly-game-dialog");
    await expect(game).toBeVisible();
    expect(await page.evaluate(() => t.told)).toEqual(["lend"]);
    await game.locator("[data-close]").click();
    await expect.poll(() => page.evaluate(() => t.told)).toEqual(["lend", "back"]);
    await expect(sheet).toBeVisible();
});

test("a filter's page: its art, counts and maker, and Wear it counts and keeps its link", async ({ page }) => {
    await start(page);
    const sheet = await explore(page);
    await sheet.getByRole("button", { name: /Butterfly blush/ }).click();
    await expect(sheet.getByRole("heading", { name: "Butterfly blush" })).toBeVisible();
    await expect(sheet.locator(".filter-page-counts")).toHaveText("412 wears · 9 posts");
    await expect(sheet.getByRole("button", { name: "Report" })).toBeVisible();
    await expect(sheet.getByRole("button", { name: "Back" })).toBeFocused();
    await shot(page, "07-page");
    await sheet.getByRole("button", { name: "Made by @leo_on_keys" }).click();
    expect(await page.evaluate(() => t.opened)).toEqual(["f1000000-0000-4000-8000-000000000901"]);
    // Back goes to the list, where it was left; Back again closes Explore.
    await page.goBack();
    await expect(sheet.getByRole("button", { name: /Butterfly blush/ })).toBeFocused();
    await sheet.getByRole("button", { name: /Star rain/ }).click();
    await expect(sheet.getByText("Made on Valid")).toBeVisible();
    await expect(sheet.getByRole("button", { name: "Wear it" })).toBeEnabled();
    await sheet.getByRole("button", { name: "Wear it" }).click();
    await expect(sheet).toHaveCount(0);
    await expect.poll(() => page.evaluate(() => [t.worn, t.told])).toEqual([["Star rain"], ["wear Star rain"]]);
    expect(await calls(page, "countWear")).toEqual(["f1000000-0000-4000-8000-000000000005"]);
    expect(await page.evaluate(() => t.tokens())).toEqual(["demo-filter-5"]);
});

test("a filter that can't go on says so and stays; Report sends the reason", async ({ page }) => {
    await start(page);
    await page.evaluate(() => { t.wearing = false; });
    const sheet = await explore(page);
    await sheet.getByRole("button", { name: /Space cat/ }).click();
    await sheet.getByRole("button", { name: "Wear it" }).click();
    await expect(sheet.getByText("That filter isn't available.")).toBeVisible();
    expect(await page.evaluate(() => [t.told, localStorage.getItem("valid:camera-filter-shares-v2-demo-user")])).toEqual([[], null]);
    await sheet.getByRole("button", { name: "Report" }).click();
    await expect(rows(page).getByRole("heading")).toHaveText("Report this filter");
    await expect(rows(page).locator(".safety-action-row")).toHaveText(["Nudity or sexual content", "Bullying or harassment", "Violence or dangerous acts", "Hate", "Spam or scam", "Pretending to be me or someone else", "Someone under 13 / a child's safety", "Something else"]);
    await shot(page, "08-report");
    await rows(page).getByRole("button", { name: "Hate" }).click();
    await expect(sheet.getByText("Thanks for telling us.")).toBeVisible();
    expect(await calls(page, "report")).toEqual([{ filterId: "f1000000-0000-4000-8000-000000000002", reason: "hate" }]);
    await shot(page, "09-reported");
    // One that is no longer there.
    await sheet.getByRole("button", { name: "Back" }).click();
    await page.evaluate(() => { window.__demoFilters.fail.filterPage = { status: 404, message: "That filter isn't available." }; });
    await sheet.getByRole("button", { name: /Frosty/ }).click();
    await expect(sheet.getByRole("button", { name: "Wear it" })).toBeDisabled();
    await expect(sheet.getByText("That filter isn't available.")).toBeVisible();
    await expect(sheet.getByRole("button", { name: "Report" })).toHaveCount(0);
});

test("Escape closes the top sheet only, and a page goes back to the list first", async ({ page }) => {
    await start(page);
    const sheet = await explore(page);
    await sheet.getByRole("button", { name: /Space cat/ }).click();
    await sheet.getByRole("button", { name: "Report" }).click();
    await expect(rows(page)).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(rows(page)).toHaveCount(0);
    await expect(sheet.getByRole("heading", { name: "Space cat" })).toBeVisible();
    await page.keyboard.press("Tab");
    await page.keyboard.press("Escape");
    await expect(names(sheet)).toHaveCount(6);
    await page.keyboard.press("Tab");
    await page.keyboard.press("Escape");
    await expect(sheet).toHaveCount(0);
    // Back, all the way: the sheets close one by one and the app is still there.
    const again = await explore(page);
    await again.getByRole("button", { name: /Space cat/ }).click();
    await again.getByRole("button", { name: "Report" }).click();
    await expect(rows(page)).toBeVisible();
    await page.goBack(); await expect(rows(page)).toHaveCount(0);
    await page.goBack(); await expect(names(again)).toHaveCount(6);
    await page.goBack(); await expect(again).toHaveCount(0);
    await expect(page).toHaveURL(/demo=1/);
});

test("Yours: what each filter can do, and the server's refusal in its own words", async ({ page }) => {
    await start(page);
    const sheet = await explore(page, { tab: "yours" });
    await expect(names(sheet)).toHaveText(["Candy horns", "Golden hour"]);
    await expect(sheet.getByRole("textbox")).toHaveCount(0);
    await expect(sheet.locator(".filter-tile").first()).toContainText("Not in Explore");
    await sheet.getByRole("button", { name: /Candy horns/ }).click();
    await expect(rows(page).locator("li")).toHaveText(["Wear it", "Share filter", "Rename", "Show in Explore", "Delete filter"]);
    await shot(page, "10-yours-actions");
    await page.evaluate(() => { window.__demoFilters.fail.shareToExplore = { status: 422, message: "That name can't be shared. Try different words." }; });
    await rows(page).getByRole("button", { name: "Show in Explore" }).click();
    await expect(rows(page).getByRole("heading")).toHaveText("Something went wrong");
    await expect(rows(page)).toContainText("That name can't be shared. Try different words.");
    await shot(page, "11-refused");
    await rows(page).getByRole("button", { name: "Cancel" }).click();
    await expect(sheet.locator(".filter-tile").first()).toContainText("Not in Explore");
    await page.evaluate(() => { delete window.__demoFilters.fail.shareToExplore; });
    await sheet.getByRole("button", { name: /Candy horns/ }).click();
    await rows(page).getByRole("button", { name: "Show in Explore" }).click();
    await expect(sheet.locator(".filter-tile").first()).toContainText("77 wears · 1 post");
    await shot(page, "12-yours-listed");
    await sheet.getByRole("button", { name: /Candy horns/ }).click();
    await expect(rows(page).locator(".safety-action-message")).toHaveText("77 wears · 1 post");
    await rows(page).getByRole("button", { name: "Hide from Explore" }).click();
    await expect(sheet.locator(".filter-tile").first()).toContainText("Not in Explore");

    // Rename: a refusal stays in the sheet.
    await sheet.getByRole("button", { name: /Golden hour/ }).click();
    await rows(page).getByRole("button", { name: "Rename" }).click();
    const rename = page.getByRole("dialog", { name: "Rename filter" });
    await expect(rename.getByLabel("Filter name")).toBeFocused();
    await rename.getByLabel("Filter name").fill("   ");
    await expect(rename.getByRole("button", { name: "Save name" })).toBeDisabled();
    await page.evaluate(() => { window.__demoFilters.fail.rename = { status: 422, message: "That name isn't available. Try different words." }; });
    await rename.getByLabel("Filter name").fill("Late sun");
    await rename.getByRole("button", { name: "Save name" }).click();
    await expect(rename.getByText("That name isn't available. Try different words.")).toBeVisible();
    await shot(page, "13-rename");
    await page.evaluate(() => { delete window.__demoFilters.fail.rename; });
    await page.keyboard.press("Tab");
    await rename.getByLabel("Filter name").press("Enter");
    await expect(rename).toHaveCount(0);
    await expect(names(sheet)).toHaveText(["Candy horns", "Late sun"]);

    // Wear it, from Yours: on, and nothing kept as added.
    await sheet.getByRole("button", { name: /Late sun/ }).click();
    await rows(page).getByRole("button", { name: "Wear it" }).click();
    await expect(sheet).toHaveCount(0);
    await expect.poll(() => page.evaluate(async () => [t.worn, t.told, await t.tokens()])).toEqual([["Late sun"], ["wear Late sun"], []]);

    // Delete asks first, says when it didn't work, and takes the worn one off.
    const again = await explore(page, { tab: "yours" });
    await again.getByRole("button", { name: /Late sun/ }).click();
    await rows(page).getByRole("button", { name: "Delete filter" }).click();
    await expect(rows(page).getByRole("heading")).toHaveText("Delete this filter?");
    await expect(rows(page)).toContainText("It will be removed from your camera.");
    await shot(page, "14-delete");
    await rows(page).getByRole("button", { name: "Keep filter" }).click();
    await expect(rows(page)).toHaveCount(0);
    expect(await calls(page, "remove")).toEqual([]);
    const remove = async () => { await again.getByRole("button", { name: /Late sun/ }).click(); await rows(page).getByRole("button", { name: "Delete filter" }).click(); await rows(page).getByRole("button", { name: "Delete filter" }).click(); };
    await page.evaluate(() => { window.__demoFilters.fail.remove = {}; });
    await remove();
    await expect(rows(page)).toContainText("Couldn't delete the filter. Try again.");
    await rows(page).getByRole("button", { name: "Cancel" }).click();
    await page.evaluate(() => { window.__demoFilters.fail.remove = { status: 404 }; });
    await remove();
    await expect(names(again)).toHaveText(["Candy horns"]);
    expect(await page.evaluate(() => t.worn)).toEqual(["Late sun", null]);
});

test("Yours: filters from links, and nothing made yet", async ({ page }) => {
    await start(page);
    await page.evaluate(async () => {
        const { rememberFilterShare } = await import("/app/routes/deep-links.js");
        // Someone's, one that is gone, one a browser can't draw, and the person's own.
        for (const token of ["demo-filter-3", "demo-filter-6", "no-such-filter", "demo-filter-1"]) rememberFilterShare(localStorage, "demo-user", token);
    });
    const sheet = await explore(page, { tab: "yours" });
    await expect(sheet.locator(".filter-section")).toHaveText(["Added", "Made by you"]);
    await expect(names(sheet)).toHaveText(["Butterfly blush", "Candy horns", "Golden hour"]);
    await shot(page, "15-yours-added");
    await page.evaluate(() => { for (const row of window.__demoFilters.rows) row.mine = false; });
    await sheet.getByRole("button", { name: "Popular" }).click();
    await sheet.getByRole("button", { name: "Yours" }).click();
    await expect(sheet.getByText("Filters you make show up here.")).toBeVisible();
    await shot(page, "16-yours-only-added");
    await sheet.getByRole("button", { name: /Butterfly blush/ }).click();
    await expect(rows(page).locator("li")).toHaveText(["Wear it", "Share filter", "Remove from camera"]);
    await shot(page, "17-added-actions");
    await rows(page).getByRole("button", { name: "Remove from camera" }).click();
    await expect(names(sheet).filter({ hasText: "Butterfly blush" })).toHaveCount(0);
    expect(await page.evaluate(() => t.tokens())).not.toContain("demo-filter-1");
    await page.evaluate(() => localStorage.removeItem("valid:camera-filter-shares-v2-demo-user"));
    await sheet.getByRole("button", { name: "Popular" }).click();
    await sheet.getByRole("button", { name: "Yours" }).click();
    await expect(sheet.getByRole("heading", { name: "No filters yet" })).toBeVisible();
    await shot(page, "18-yours-empty");
    await sheet.getByRole("button", { name: "Make a Filter" }).click();
    await expect(sheet).toHaveCount(0);
    await expect.poll(() => page.evaluate(() => t.told)).toEqual(["make"]);
});

test("Share filter sends its link to a chat, copies it, and counts it", async ({ page }) => {
    await start(page);
    await page.evaluate(() => { t.sent = []; const send = t.chatAPI.sendChatMessage.bind(t.chatAPI); t.chatAPI.sendChatMessage = async (user, chat, message) => { t.sent.push([chat, message.client_request_id, message.body]); if (t.offline) throw Object.assign(new Error("Valid is having trouble right now."), { status: 503, name: "APIError" }); return send(user, chat, message); }; });
    const sheet = await explore(page);
    await sheet.getByRole("button", { name: /Space cat/ }).click();
    await sheet.getByRole("button", { name: "Share filter" }).click();
    const share = page.locator(".filter-share");
    await expect(share.getByRole("heading", { level: 2 })).toHaveText("Send to friends");
    await expect(share.locator(".filter-share-row").first()).toBeVisible();
    await expect(share.locator(".filter-share-send button")).toHaveText("Send");
    await expect(share.locator(".filter-share-send button")).toBeDisabled();
    await shot(page, "19-share");
    await share.getByRole("button", { name: "Copy link" }).click();
    await expect(share.getByText("Link copied.")).toBeVisible();
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe("https://validapp.lol/f/demo-filter-2");
    await expect.poll(() => calls(page, "event")).toEqual([{ filterId: "f1000000-0000-4000-8000-000000000002", kind: "shared", where: undefined }]);
    await share.locator(".filter-share-strip button").first().click();
    const name = await share.locator(".filter-share-strip button").first().innerText();
    await expect(share.locator(".filter-share-send button")).toHaveText(`Send to ${name}`);
    await shot(page, "20-share-chosen");
    await page.evaluate(() => { t.offline = true; });
    await share.locator(".filter-share-send button").click();
    await expect(share.locator(".filter-share-message")).not.toBeEmpty();
    await page.evaluate(() => { t.offline = false; });
    await share.locator(".filter-share-send button").click();
    await expect(share.getByRole("heading", { level: 2 })).toHaveText("Sent");
    await expect(share).toContainText(`Sent to ${name}.`);
    await shot(page, "21-sent");
    const sent = await page.evaluate(() => t.sent);
    expect(sent.length).toBe(2);
    expect(sent[0]).toEqual(sent[1]);
    expect(sent[0][2]).toBe("https://validapp.lol/f/demo-filter-2");
    await expect.poll(async () => (await calls(page, "event")).length).toBe(2);
    await share.getByRole("button", { name: "More sharing options" }).click();
    await expect(share.getByRole("heading", { level: 2 })).toHaveText("Share filter");
    await shot(page, "22-share-options");
    expect((await share.boundingBox()).height).toBeLessThan(300);
    await share.getByRole("button", { name: "Go back" }).click();
    await share.getByRole("button", { name: "Done" }).click();
    await expect(share).toHaveCount(0);
    await expect(sheet.getByRole("heading", { name: "Space cat" })).toBeVisible();
});

test("the phone's own share sheet counts only when it went out", async ({ page }) => {
    await page.addInitScript(() => { window.shares = []; navigator.share = async (what) => { window.shares.push(what); if (window.shares.length === 1) throw new DOMException("closed", "AbortError"); }; });
    await start(page, { chats: false });
    const sheet = await explore(page);
    await sheet.getByRole("button", { name: /Space cat/ }).click();
    await sheet.getByRole("button", { name: "Share filter" }).click();
    const share = page.locator(".filter-share");
    await expect(share).toContainText("Choose an app for this filter link.");
    await shot(page, "23-share-without-chats");
    await share.getByRole("button", { name: "Open share sheet" }).click();
    await expect.poll(() => page.evaluate(() => shares.length)).toBe(1);
    expect(await calls(page, "event")).toEqual([]);
    await share.getByRole("button", { name: "Open share sheet" }).click();
    await expect.poll(async () => (await calls(page, "event")).length).toBe(1);
    expect(await page.evaluate(() => shares[1])).toEqual({ url: "https://validapp.lol/f/demo-filter-2" });
});

test("a filter's link goes on in the camera; one that can't opens as a page with no Wear it", async ({ page }) => {
    await start(page);
    const open = (token) => page.evaluate(async (token) => { const { openFilterLink } = await import("/app/filters/link.js"); return openFilterLink(t.context, token, { onWear: (filter) => t.told.push(filter.name) }); }, token);
    expect(await open("demo-filter-5")).toBe("worn");
    expect(await page.evaluate(async () => [t.worn, t.told, await t.tokens()])).toEqual([["Star rain"], ["Star rain"], ["demo-filter-5"]]);
    for (const [token, name] of [["demo-filter-6", "24-link-not-drawn"], ["no-such-filter", null]]) {
        expect(await open(token)).toBe("page");
        const gone = page.getByRole("dialog", { name: "Filter" });
        await expect(gone.getByText("That filter isn't available.")).toBeVisible();
        await expect(gone.getByRole("button", { name: "Wear it" })).toHaveCount(0);
        if (name) await shot(page, name);
        await gone.getByRole("button", { name: "Close" }).click();
        await expect(gone).toHaveCount(0);
    }
    // One the camera can't put on is still a page with the way to try again.
    await page.evaluate(() => { t.wearing = false; });
    expect(await open("demo-filter-1")).toBe("page");
    const card = page.getByRole("dialog", { name: "Filter" });
    await expect(card.getByRole("heading", { name: "Butterfly blush" })).toBeVisible();
    await page.evaluate(() => { t.wearing = true; });
    await card.getByRole("button", { name: "Wear it" }).click();
    await expect(card).toHaveCount(0);
    expect(await page.evaluate(() => t.told)).toEqual(["Star rain", "Butterfly blush"]);
});

test("a filter's icon and drawing replace its colors once they load", async ({ page }) => {
    await start(page);
    await page.evaluate(async () => {
        // A small drawing in the corner of an empty sheet.
        const canvas = document.createElement("canvas"); canvas.width = canvas.height = 400;
        const brush = canvas.getContext("2d"); brush.fillStyle = "#C1468C"; brush.fillRect(20, 40, 100, 50);
        const address = canvas.toDataURL("image/png"), { drawings } = await import("/app/filters/page.js");
        drawings.address = (url) => (url === "demo:butterflies" ? address : null);
    });
    const sheet = await explore(page);
    const tile = sheet.getByRole("button", { name: /Butterfly blush/ });
    await expect(tile.locator("img")).toHaveCount(1);
    await expect(sheet.getByRole("button", { name: /Space cat/ }).locator(".filter-colors")).toHaveCount(1);
    await tile.click();
    const art = sheet.locator(".filter-page canvas");
    await expect(art).toHaveCount(1);
    expect(await art.evaluate(({ width, height }) => [width, height])).toEqual([112, 62]);
});

test("dark, and small", async ({ page }) => {
    await start(page, { dark: true });
    const sheet = await explore(page);
    await expect(names(sheet)).toHaveCount(6);
    await shot(page, "30-dark-explore");
    await sheet.getByRole("button", { name: /Butterfly blush/ }).click();
    await expect(sheet.getByRole("button", { name: "Report" })).toBeVisible();
    await shot(page, "31-dark-page");
    await sheet.getByRole("button", { name: "Share filter" }).click();
    await expect(page.locator(".filter-share-row").first()).toBeVisible();
    await page.locator(".filter-share-strip button").first().click();
    await shot(page, "32-dark-share");
    await page.locator(".filter-share").getByRole("button", { name: "Close" }).click();
    await sheet.getByRole("button", { name: "Back" }).click();
    await sheet.getByRole("button", { name: "Yours" }).click();
    await expect(names(sheet)).toHaveCount(2);
    await sheet.getByRole("button", { name: /Candy horns/ }).click();
    await shot(page, "33-dark-actions");
    await rows(page).getByRole("button", { name: "Cancel" }).click();
    await page.setViewportSize({ width: 320, height: 568 });
    await shot(page, "34-small-yours");
    await sheet.getByRole("button", { name: "Popular" }).click();
    await expect(names(sheet)).toHaveCount(6);
    // Words too wide for a tile are drawn smaller before they are cut (minimumScaleFactor).
    const butterfly = sheet.getByRole("button", { name: /Butterfly blush/ }), sizes = (selector) => butterfly.locator(selector).evaluate((node) => parseFloat(getComputedStyle(node).fontSize));
    await expect.poll(() => sizes(".filter-tile-name")).toBeCloseTo(14 * .85, 1);
    expect(await sizes(".filter-count")).toBeLessThan(12);
    await shot(page, "35-small-explore");
    expect(await sheet.evaluate((dialog) => dialog.scrollWidth <= dialog.clientWidth)).toBe(true);
});

test("on a computer the sheet is a card in the middle, and a click outside closes it", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 860 });
    await start(page);
    const sheet = await explore(page);
    await expect(names(sheet)).toHaveCount(6);
    const box = await sheet.boundingBox();
    expect(Math.round(box.width)).toBe(520);
    expect(Math.abs(box.x - (1280 - box.x - box.width))).toBeLessThanOrEqual(16);
    await shot(page, "36-desktop-explore");
    await sheet.getByRole("button", { name: /Space cat/ }).click();
    await sheet.getByRole("button", { name: "Report" }).click();
    await expect(rows(page)).toBeVisible();
    await shot(page, "37-desktop-report");
    await page.mouse.click(40, 400);
    await expect(rows(page)).toHaveCount(0);
    await page.mouse.click(40, 400);
    await expect(sheet).toHaveCount(0);
});
