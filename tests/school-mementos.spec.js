import { expect, test } from "@playwright/test";
import { ids, school, card, reads } from "./fixtures/school-feed.js";

test("School Recent interleaves Hangouts, votes and Mementos without treating them as polls", async ({ page }, info) => {
    await school(page);
    expect((await reads(page))[0]).toMatchObject({ include_memento_posts: "true", moved: "none" });
    const album = card(page, ids.album), single = card(page, ids.single);
    await expect(album).toBeVisible();
    await expect(page.locator(`[data-school-hangout="${ids.plan}"]`).first()).toBeVisible();
    await expect(single).toContainText("Sunset walk");
    await expect(page.locator("[data-feed-detail='9003']")).toBeVisible();
    await expect(page.locator("[data-feed-detail='0']")).toHaveCount(0);
    await expect(single.getByRole("button", { name: "Comments", exact: true })).toBeVisible();
    await expect(single.getByRole("button", { name: "Open post", exact: true })).toBeVisible();
    expect(await page.locator("#feedList [data-school-post], #feedList [data-feed-detail='9003']")
        .evaluateAll(rows => rows.map(row => row.dataset.schoolPost || row.dataset.feedDetail)))
        .toEqual([ids.album, "9003", ids.single]);
    for (const colorScheme of ["light", "dark"]) {
        await page.emulateMedia({ colorScheme });
        await expect(page.locator("html")).toHaveAttribute("data-theme", colorScheme);
        for (const [name, target] of [["hangout", album], ["memento", single]]) {
            await target.evaluate(el => el.scrollIntoView({ block: "center" }));
            await expect.poll(() => target.locator("img").evaluateAll(images => images.some(img => img.naturalWidth > 0))).toBe(true);
            await target.screenshot({ path: info.outputPath(name + "-" + colorScheme + ".png"), scale: "css", animations: "disabled" });
        }
    }
    await page.locator('[data-school-sort="hottest"]').click();
    await expect.poll(() => reads(page)).toHaveLength(2);
    expect((await reads(page))[1]).not.toHaveProperty("include_memento_posts");
    await expect(page.locator("[data-school-post]")).toHaveCount(0);
});

test("School Memento on a poll-free page rolls back a refused like", async ({ page }) => {
    await school(page, { onlyPosts: true });
    const single = card(page, ids.single);
    const like = single.getByRole("button", { name: "Like", exact: true });
    await expect(like).toContainText("7");
    await like.click();
    await expect(single.getByRole("button", { name: "Unlike", exact: true })).toContainText("8");
    await expect.poll(() => page.evaluate(() => window.__validForYou.debug().requests
        .filter(r => r.path.endsWith("/like")).map(r => [r.method, r.path]))).toEqual([["PUT", "/users/demo-user/posts/" + ids.single + "/like"]]);
    await expect(like).toContainText("7");
    await expect(card(page, ids.album).getByRole("button", { name: "Like", exact: true })).toContainText("7");
});

test("School feed with posting disabled requests only the original polls", async ({ page }) => {
    await school(page, { enabled: false });
    await expect(page.locator("[data-feed-detail='9003']")).toBeVisible();
    expect((await reads(page))[0]).not.toHaveProperty("include_memento_posts");
    expect((await reads(page))[0].moved).toBeNull();
    await expect(page.locator("[data-school-post]")).toHaveCount(0);
});

test("School paging uses the last vote and the first page's moved Hangout receipt", async ({ page }) => {
    await school(page, { paging: true });
    await expect(page.locator("[data-feed-detail='9022']")).toBeVisible();
    await page.locator("#loadMoreFeed").scrollIntoViewIfNeeded();
    await expect.poll(() => reads(page)).toHaveLength(2);
    const last = await page.evaluate(() => window.lastPoll);
    expect((await reads(page))[1]).toMatchObject({ include_memento_posts: "true", moved: ids.plan,
        before_id: String(last.question_answer_id), before_ts: last.timestamp });
    await expect(card(page, ids.next)).toContainText("After practice");
    await expect(card(page, ids.album)).toHaveCount(1);
    await expect(card(page, ids.single)).toHaveCount(1);
    await expect(page.locator("#loadMoreFeed")).toBeHidden();
});

test("opening the Hangout from School uses the restricted page even with stale chat fields", async ({ page }) => {
    await school(page);
    const album = card(page, ids.album);
    await expect(album).toContainText("Maya + 3");
    await album.locator("[data-school-hangout]").click();
    const screen = page.locator("#plansScreen");
    await expect(screen.locator(".pl-album")).toBeVisible();
    await expect(screen.locator("input,[role=switch],[data-plan=chat],[data-plan=remove]")).toHaveCount(0);
});

test("only a confirmed removal of the viewer's post deletes its School copy", async ({ page }) => {
    await school(page, { mine: true });
    const single = card(page, ids.single);
    for (const action of ["Cancel", "Remove"]) {
        await single.getByRole("button", { name: "More" }).click();
        await single.getByRole("button", { name: "Remove from School" }).click();
        const dialog = page.locator("dialog[open]").filter({ hasText: "Your Memento stays in the chat." });
        await dialog.getByRole("button", { name: action, exact: true }).click();
        if (action === "Cancel") expect(await page.evaluate(() => window.schoolDeletes)).toEqual([]);
    }
    await expect(single).toHaveCount(0);
    expect(await page.evaluate(() => window.schoolDeletes)).toEqual(["/users/demo-user/memento-school-posts/" + ids.single]);
    await expect(card(page, ids.album)).toBeVisible();
});

test("the unliked heart is outlined and a Hangout offers sharing from More", async ({ page }) => {
    await school(page);
    const album = card(page, ids.album);
    await expect(album.locator("[data-ui-icon=heart]")).toHaveCSS("fill", "none");
    await album.getByRole("button", { name: "More" }).click();
    await expect(album.getByRole("button", { name: "Share", exact: true })).toBeVisible();
    await expect(album.getByRole("button", { name: "Remove from School" })).toHaveCount(0);
    await album.getByRole("button", { name: "Share", exact: true }).click();
    await expect(page.locator("dialog.fy-share-sheet[open]")).toBeVisible();
});

test("Comments opens the School post and its discussion", async ({ page }) => {
    await school(page);
    await card(page, ids.single).getByRole("button", { name: "Comments", exact: true }).click();
    await expect(page.locator(".fy-post-route:not(.hidden) [data-fy-page='" + ids.single + "']")).toBeVisible();
    await expect(page.locator("dialog.fy-comments-sheet[open]")).toBeVisible();
});

test("switching the For You profile refreshes School hearts without replaying a like", async ({ page }) => {
    await school(page);
    await expect(card(page, ids.single)).toBeVisible();
    await page.locator(".fy-switch-host [data-fy-mode=for-you]").click();
    await page.locator(".fy-layer [data-fy-header-profile]").click();
    await page.locator(".fy-profile-screen:not(.hidden) [data-fy-switcher]").click();
    await page.locator('dialog[data-for-you-switcher][open] [data-switcher-use][aria-pressed=false]').click();
    await expect.poll(() => reads(page)).toHaveLength(2);
    expect(await page.evaluate(() => window.__validForYou.debug().requests.filter(r => r.path.endsWith("/like")))).toEqual([]);
});

for (const theme of ["light", "dark"]) test("Plan one copies only the activity, never the Hangout people in " + theme, async ({ page }, info) => {
    await page.setViewportSize({ width: 320, height: 676 });
    await page.emulateMedia({ colorScheme: theme });
    await school(page, { hangout: { activity: { key: "movie", label: "Movie" } } });
    const album = card(page, ids.album);
    const shortcut = album.getByRole("button", { name: "Plan one" });
    await expect(shortcut).toBeVisible({ timeout: 1800 });
    await album.screenshot({ path: info.outputPath("school-plan-" + theme + ".png"), scale: "css", animations: "disabled" });
    await shortcut.click();
    const dialog = page.locator("#plansScreen");
    const pick = dialog.locator('[data-plan="pick"]:enabled').first();
    await expect(pick).toBeVisible({ timeout: 3000 });
    await expect(dialog.locator('[data-plan="pick"][aria-pressed="true"]')).toHaveCount(0);
    await pick.click();
    await dialog.locator('[data-plan="edit"]').click();
    // A seeded activity goes straight to When.
    await expect(dialog).toContainText("🎬 Movie");
    await expect(dialog.locator('[name="where"]')).toHaveValue("");
    await expect(dialog.locator('[name="note"]')).toHaveValue("");
});

for (const flag of ["viewer_in", "me"]) test("Plan one stays hidden for participants by " + flag, async ({ page }) => {
    await school(page, { hangout: flag === "viewer_in" ? { viewer_in: true } : { people: [{ me: true, user_id: "demo-user" }] } });
    const album = card(page, ids.album);
    await expect(album).toBeVisible();
    await expect(album.getByRole("button", { name: "Plan one" })).toHaveCount(0);
});

for (const [key, label] of [["football_game", "Football game"], ["constructor", "What do you want to do?"]]) {
    test("legacy Hangout offers a fresh plan with a safe activity for " + key, async ({ page }) => {
        await school(page, { hangout: { card: false, activity: { key, label: "Private details" } } });
        await card(page, ids.album).getByRole("button", { name: "Make plans with your friends" }).click();
        const dialog = page.locator("#plansScreen");
        await dialog.locator('[data-plan="pick"]:enabled').first().click();
        await dialog.locator('[data-plan="edit"]').click();
        await expect(dialog).toContainText(label);
        if (key === "constructor") await expect(dialog.locator('[data-plan="activity"][aria-pressed="true"]')).toHaveCount(0);
        await expect(dialog).not.toContainText("Private details");
    });
}
