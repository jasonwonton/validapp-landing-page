import { test, expect } from "@playwright/test";
import { modulePath, moduleRoute, moduleText } from "./fixtures/app-modules.js";

const target = "a1000000-0000-4000-8000-000000000001";
const mine = "d4000000-0000-4000-8000-000000000021";
const actor = { identity_kind: "alt", username: "maya.makes", user_id:target, has_avatar:true,
    avatar_url:"/tests/fixtures/for-you/photo1.jpg", avatar_version:"v1" };
const inbox = page => page.locator("#activityScreen");

async function setup(page, theme, mode = "1") {
    const post = { kind:"profile_post_liked", actors:[actor], actor_count:1, post_kind:"video",
        thumbnail:{url:"/tests/fixtures/for-you/photo2.jpg"} };
    const rows = [
        { ...post, kind:"profile_followed", follow_back:"follow" },
        { ...post, actors:[actor, { ...actor,username:"leo_on_keys",user_id:target.slice(0,-1)+"2", avatar_url:"/tests/fixtures/for-you/photo3.jpg" }], actor_count:8 },
        { ...post, kind:"profile_followed", follow_back:"requested", actors:[{...actor, username:"studio.river", user_id:target.slice(0,-1)+"3",has_avatar:false}] },
        { ...post, anonymous:true, actors:[{...actor,username:"hidden_actor"}], kind:"profile_followed", follow_back:"follow" },
    ];
    const fixture = moduleText("activity/demo.js")
        .replace("return { pages: [pageOne", "window.demoActivityItems = pageOne; return { pages: [pageOne")
        .replace("const pageOne = [", `const pageOne = [
        ...${JSON.stringify(rows)}.map((row, i) => item(row.kind, (i+1)*1000, {
            unread:true, text:"New activity", destination:{route:"post",post_id:"c3000000-0000-4000-8000-000000000004"},
            extra:{ profile:{id:"${mine}",username:"jules.plays"}, ...row },
        })),`);
    await page.route(moduleRoute("activity/demo.js"), route => route.fulfill({ contentType:"text/javascript", body:fixture }));
    await page.setViewportSize({ width:theme === "dark" ? 320 : 390, height:782 });
    await page.emulateMedia({colorScheme:theme});
    await page.goto("/app/?demo=1&signin=1&recap=off&activityfriends=0&tab=chats&fysetup=two&foryou="+mode);
    await page.getByRole("button", {name:/^sign in$/i}).first().click();
    await page.locator("[data-chat-header-actions] [data-open-notifications]").click();
    await expect(inbox(page).locator("[data-activity-row]").first()).toBeVisible();
}

for (const theme of ["light", "dark"]) test("the bell shows photos and follows from the recipient without opening the post · " + theme, async ({page}, info) => {
    await setup(page, theme);
    const root = inbox(page);
    const rows = root.locator("[data-activity-row]");
    const follow = rows.first().locator("[data-activity-follow]");
    await expect(follow).toHaveText("Follow back", {timeout:2500});
    await expect(rows.first().locator("[data-activity-thumbnail]")).toHaveCount(0);
    await expect(rows.first().locator("[data-activity-avatar] img")).toBeVisible();
    await expect(rows.nth(1).locator("[data-activity-thumbnail] img")).toBeVisible();
    await expect(rows.nth(3).locator("[data-activity-follow],[data-activity-avatar]")).toHaveCount(0);
    expect(await root.evaluate(el => el.scrollWidth === el.clientWidth)).toBe(true);
    await page.screenshot({path:info.outputPath("activity-list-" + theme + ".png"), animations:"disabled",scale:"css"});
    await rows.nth(1).locator("[data-activity-faces]").click();
    const panel = page.locator("#activityPeople");
    await expect(panel.locator("[data-activity-avatar] img").first()).toBeVisible();
    await panel.getByRole("button", {name:"Back"}).click();
    await expect(panel).toHaveCount(0);
    const selected = await page.evaluate(async path => {
        const gate = await import(path);
        const api = await gate.forYouSetupAPI();
        window.follows = [];
        window.identities = (await api.profiles()).map(identity => identity.id);
        const call = api.follow;
        api.follow = (...args) => { window.follows.push(args); return call(...args); };
        return (await gate.currentForYouSelection()).identity_id;
    },modulePath("for-you/profile-gate.js"));
    expect(selected).not.toBe(mine);
    expect(await page.evaluate(() => window.identities)).toContain(mine);
    await follow.click();
    await expect(follow).toHaveText("Following");
    expect(await page.evaluate(() => window.follows)).toEqual([[target, mine]]);
    await expect(rows.first().locator(".activity-unread-dot")).toBeVisible();
    await follow.click();
    const sheet = page.locator("dialog[open]");
    await expect(sheet).toContainText("Unfollow @maya.makes?");
    await sheet.getByRole("button", { name:"Cancel",exact:true }).click();
    await expect(follow).toHaveText("Following");
    await expect(follow).toBeEnabled();
    await follow.click();
    await sheet.getByRole("button", { name:"Unfollow",exact:true }).click();
    await expect(follow).toHaveText("Follow back");
    const requested = rows.nth(2).locator("[data-activity-follow]");
    await requested.click();
    await sheet.getByRole("button", { name:"Cancel request",exact:true }).click();
    await expect(requested).toHaveText("Follow back");
});

test("off means no profile interactions, avatars or media grants", async ({page}) => {
    await setup(page, "light", "0");
    const root = inbox(page);
    await expect(root.locator("[data-activity-follow]")).toHaveCount(0);
    for (let i = 0; i < 4; i++) {
        await expect(root.locator("[data-activity-row]").nth(i).locator("[data-activity-avatar] img, [data-activity-thumbnail]")).toHaveCount(0);
    }
});

test("blocking removes stale profile actions and thumbnails, even after the list reloads", async ({ page }) => {
    await setup(page, "light");
    const list = inbox(page);
    const first = list.getByRole("button", { name:"Follow back", exact:true });
    await expect(first).toBeVisible();
    await page.evaluate(async ({ path, target }) => {
        (await import(path)).forYouScreens().blockOwner(target, {alt:true});
    }, { path:modulePath("for-you/profile-gate.js"), target });
    await expect(first).toHaveCount(0);
    await expect(list).not.toContainText("maya.makes");
    await page.goBack();
    await page.locator("[data-chat-header-actions] [data-open-notifications]").click();
    await expect(list).toContainText("studio.river");
    await expect(list).not.toContainText("maya.makes");
});

test("a pending cancellation cannot unfollow a request approved during confirmation", async ({page}) => {
    await setup(page, "light");
    const button = inbox(page).locator("[data-activity-row]").nth(2).locator("[data-activity-follow]");
    await button.click();
    const sheet = page.locator("dialog[open]");
    await expect(sheet).toContainText("Cancel your request");
    await page.evaluate(async path => {
        const api = await (await import(path)).forYouSetupAPI();
        window.unfollows = 0;
        api.unfollow = async () => { window.unfollows++; return {following:false, requested:false}; };
        window.demoActivityItems[2].follow_back = "following";
        window.dispatchEvent(new Event("valid:profile-activity-read"));
    }, modulePath("for-you/profile-gate.js"));
    await expect(button).toHaveText("Following", {timeout:6500});
    await sheet.getByRole("button", {name:"Cancel request", exact:true}).click();
    await expect(button).toBeEnabled();
    expect(await page.evaluate(() => window.unfollows)).toBe(0);
    await expect(button).toHaveText("Following");
});

test("an open people list closes when the source becomes anonymous", async ({page}) => {
    await setup(page, "light");
    await inbox(page).getByRole("button", { name:"See who" }).first().click();
    const panel = page.locator("#activityPeople");
    await expect(panel).toContainText("leo_on_keys");
    await page.evaluate(() => {
        window.demoActivityItems[1].anonymous = true;
        dispatchEvent(new Event("valid:profile-activity-read"));
    });
    await expect(panel).toHaveCount(0, {timeout:5500});
    await expect(inbox(page).locator("[data-activity-row]").nth(1)).not.toContainText("leo_on_keys");
});

test("a feed reset cannot resurrect an actor hidden during a block", async ({page}) => {
    await setup(page, "light");
    await expect(inbox(page)).toContainText("maya.makes");
    await page.evaluate(() => {
        window.dispatchEvent(new CustomEvent("valid:for-you-owner-blocked", {
            detail:{profileId:"a1000000-0000-4000-8000-000000000001"}
        }));
    });
    await expect(inbox(page)).not.toContainText("maya.makes", {timeout:1500});
    await page.goBack();
    await page.locator("[data-chat-header-actions] [data-open-notifications]").click();
    await expect(inbox(page)).toContainText("studio.river");
    await expect(inbox(page)).not.toContainText("maya.makes");
});
