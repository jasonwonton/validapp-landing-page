import { expect, test } from "@playwright/test";
import { modulePath } from "./fixtures/app-modules.js";

async function setup(page, mode = "", theme = "light") {
    await page.setViewportSize({ width: theme === "dark" ? 320 : 390, height: theme === "dark" ? 640 : 844 });
    await page.emulateMedia({ colorScheme: theme });
    await page.goto("/app/?demo=1&signin=1&recap=off&tab=chats&fychat=1");
    await page.evaluate(async ({ demo, mode }) => {
        const { DemoAPI } = await import(demo);
        const config = DemoAPI.prototype.getConfig;
        DemoAPI.prototype.getConfig = async function () {
            return { ...await config.call(this), activity_log_enabled: mode !== "flag-off" };
        };
    }, { demo: modulePath("demo-api.js"), mode });
    await page.getByRole("button", { name: /^sign in$/i }).first().click();
    await expect(page.locator("[data-fy-inbox]")).toBeVisible();
    await page.evaluate(async ({ gate, mode }) => {
        const host = (await import(gate)).forYouScreens();
        host.activityEnabled ??= () => mode !== "flag-off";
        const original = host.api.request;
        window.fixture = { mode, summary: [], pages: [], writes: [], opened: [] };
        const f = window.fixture;
        host.openDestination = async (target, valid) => { if (valid()) f.opened.push(target); };
        const kinds = { follows: "profile_follow_requested", likes: "profile_post_liked", comments: "profile_comment_replied", reposts: "profile_post_reposted" };
        host.api.request = async (path, options) => {
            const { pathname, searchParams } = new URL(path, location.origin);
            const actor = searchParams.get("identity_id");
            const item = (id, group, recipient = actor) => ({
                id, kind: kinds[group], profile: { id: recipient, username: "school" },
                actors: [{ identity_kind: "alt", username: "river" + id }], actor_count: 1, unread: id !== 5,
                post_kind: "video", text: "river" + id + " liked your video.", latest_at: new Date().toISOString(),
                destination: group === "follows" ? { route: "for_you_follow_requests", identity_id: recipient }
                    : { route: "post", post_id: "video", root_comment_id: "reply", identity_id: recipient },
            });
            if (pathname.endsWith("/activity/for-you") && actor) {
                f.summary.push(actor);
                if (mode === "old") throw { status: 404 };
                return { enabled: mode !== "disabled", groups: Object.keys(kinds).map((group, i) => ({
                    group, unread: i === 1 && !f.writes.length ? 2 : 0,
                    latest: i === 1 ? item(1, group) : i === 2 ? item(44, group, "another") : null,
                })) };
            }
            if (pathname.endsWith("/activity/read")) {
                f.writes.push(options.body);
                return {};
            }
            if (!pathname.endsWith("/activity")) return original(path, options);
            const group = searchParams.get("group");
            f.pages.push(Object.fromEntries(searchParams));
            if (f.mode === "delay") await new Promise(resolve => { f.release = resolve; });
            if (f.mode === "error") throw { status: 503 };
            if (f.mode === "empty") return { enabled: true, items: [] };
            if (searchParams.has("cursor")) return { enabled: true, items: [item(1, group), item(6, group)] };
            return { enabled: true, items: [item(1, group), item(2, group, "another"),
                item(3, group === "likes" ? "comments" : "likes"),
                { ...item(4, group), destination: { route: "for_you_follow_requests", identity_id: "another" } },
                item(5, group)], next_cursor: "next+/" };
        };
    }, { gate: modulePath("for-you/profile-gate.js"), mode });
    await page.locator("[data-fy-inbox]").click();
    const dm = page.locator(".fy-dm");
    await expect(dm.locator(".dm-row").first()).toBeVisible();
    return dm;
}

for (const theme of ["light", "dark"]) test("profile activity uses scoped pages and reads in " + theme, async ({ page }, info) => {
    const dm = await setup(page, "", theme);
    await expect(dm.locator("[data-group]")).toHaveCount(4, { timeout: 1500 });
    await expect(dm.locator('[data-group="likes"]')).toContainText("river1 liked your video.");
    await expect(dm.locator('[data-group="comments"]')).toContainText("Comments and mentions show up here");
    await expect(dm).not.toContainText("river44");
    await page.screenshot({ path: info.outputPath("groups-" + theme + ".png"), animations: "disabled", scale: "css" });
    await dm.locator('[data-group="likes"]').click();
    const rows = dm.locator("[data-activity-row]");
    await expect(rows).toHaveCount(2);
    await expect.poll(() => page.evaluate(() => fixture.writes)).toEqual([{ ids: [1] }]);
    await expect(dm.locator(".activity-unread-dot")).toHaveCount(1);
    await expect(dm.locator(".activity-profile-line")).toHaveCount(0);
    await page.screenshot({ path: info.outputPath("list-" + theme + ".png"), animations: "disabled", scale: "css" });
    await dm.getByRole("button", { name: "Show more" }).click();
    await expect(rows).toHaveCount(3);
    await expect.poll(() => page.evaluate(() => fixture.writes)).toEqual([{ ids: [1] }, { ids: [6] }]);
    const { summary, pages } = await page.evaluate(() => fixture);
    expect(summary).toHaveLength(1);
    const query = { identity_id: summary[0], limit: "30", group: "likes" };
    expect(pages).toEqual([query, { ...query, cursor: "next+/" }]);
    await rows.first().click();
    await expect.poll(() => page.evaluate(() => fixture.opened)).toEqual([
        { route: "post", post_id: "video", identity_id: summary[0], root_comment_id: "reply" },
    ]);
    await dm.getByRole("button", { name: "Back", exact: true }).click();
    await expect(dm.locator("[data-group]")).toHaveCount(4);
    await expect(dm.locator('[data-group="likes"] .fy-unread-count')).toHaveCount(0);
    expect(await page.evaluate(() => fixture.summary)).toEqual([summary[0], summary[0]]);
});

for (const mode of ["disabled", "old", "flag-off"]) test("no profile activity on " + mode, async ({ page }) => {
    const dm = await setup(page, mode);
    expect(await page.evaluate(() => fixture.summary.length)).toBe(mode === "flag-off" ? 0 : 1);
    await expect(dm.locator("[data-group]")).toHaveCount(0);
    await dm.getByRole("button", { name: /Requests/ }).click();
    await expect(dm.locator("[data-group]")).toHaveCount(0);
    expect(await page.evaluate(() => fixture.pages)).toEqual([]);
});

for (const exit of ["back", "account"]) test("a late list is never read after " + exit, async ({ page }) => {
    const dm = await setup(page, "delay");
    await dm.locator('[data-group="reposts"]').click();
    await page.waitForFunction(() => Boolean(fixture.release));
    if (exit === "back") await dm.getByRole("button", { name: "Back", exact: true }).click();
    else await page.evaluate(() => dispatchEvent(new Event("valid:for-you-profiles")));
    await page.evaluate(() => fixture.release());
    await expect(dm.locator("[data-group]")).toHaveCount(exit === "back" ? 4 : 0);
    expect(await page.evaluate(() => fixture.writes)).toEqual([]);
});

test("group retry, empty state and private follow requests", async ({ page }) => {
    const dm = await setup(page, "error");
    await dm.locator('[data-group="comments"]').click();
    await expect(dm).toContainText("Couldn’t load this. Try again.");
    await page.evaluate(() => { fixture.mode = "empty"; });
    await dm.getByRole("button", { name: "Try again" }).click();
    await expect(dm).toContainText("Comments and mentions show up here");
    await dm.getByRole("button", { name: "Back", exact: true }).click();
    await page.evaluate(() => { fixture.mode = ""; });
    await dm.locator('[data-group="follows"]').click();
    await dm.locator("[data-activity-row]").first().click();
    expect(await page.evaluate(() => fixture.opened)).toEqual([
        { route: "for_you_follow_requests", identity_id: await page.evaluate(() => fixture.summary[0]) },
    ]);
});

test("a covered list waits until the dialog closes to read its matching rows", async ({ page }) => {
    const dm = await setup(page, "delay");
    await dm.locator('[data-group="likes"]').click();
    await page.waitForFunction(() => Boolean(fixture.release));
    await page.evaluate(() => {
        window.overlay = document.createElement("dialog");
        document.body.append(overlay);
        overlay.showModal();
        fixture.mode = "";
        fixture.release();
    });
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
    expect(await page.evaluate(() => fixture.writes)).toEqual([]);
    await page.evaluate(() => overlay.close());
    await expect(dm.locator("[data-activity-row]")).toHaveCount(2);
    await expect.poll(() => page.evaluate(() => fixture.writes)).toEqual([{ ids: [1] }]);
});
