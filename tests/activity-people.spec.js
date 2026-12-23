import { test, expect } from "@playwright/test";
import { moduleRoute, moduleText } from "./fixtures/app-modules.js";

const maya = { user_id: "a1000000-0000-4000-8000-000000000001", identity_kind: "alt", username: "maya.makes" };
const leo = { user_id: "a1000000-0000-4000-8000-000000000002", identity_kind: "alt", username: "leo_on_keys" };
const bell = page => page.locator("#activityScreen");
const people = page => page.locator("#activityPeople");
const profile = page => page.locator(".fy-profile-screen:not(.hidden) .fy-profile-handle").last();

async function open(page, { theme = "light", enabled = true } = {}) {
    const rows = [
        { actors:[maya, leo], actor_count:3 },
        { actors:[leo], actor_count:1 },
        { actors:[{ ...maya, username:"user1234567890" }, { first_name:"Alex", identity_kind:"main", user_id:"main" }], actor_count:15 },
        { actors:[{ ...maya, username:"hidden_actor" }, leo], actor_count:2, anonymous:true },
    ];
    const fixture = moduleText("activity/demo.js").replace("const pageOne = [", `const pageOne = [
        ...${JSON.stringify(rows)}.map((row, i) => item("profile_post_liked", (i+1)*1000, {
            unread:true, text:"New likes", destination:{ route:"post", post_id:"c3000000-0000-4000-8000-000000000004" },
            extra:{ profile:{ id:"9c000000-0000-4000-8000-000000000001",username:"jules" }, ...row },
        })),`);
    await page.route(moduleRoute("activity/demo.js"), route => route.fulfill({ contentType:"text/javascript", body:fixture }));
    await page.setViewportSize({ width:theme === "dark" ? 320 : 390, height:755 });
    await page.emulateMedia({ colorScheme:theme });
    await page.goto("/app/?demo=1&signin=1&recap=off&tab=chats&activityfriends=0&foryou=" + Number(enabled));
    await page.getByRole("button", { name:/^sign in$/i }).first().click();
    await page.locator("[data-chat-header-actions] [data-open-notifications]").click();
    await expect(bell(page).locator("[data-activity-row]").first()).toBeVisible();
}

for (const theme of ["light","dark"]) test("group photos open people and Back returns to the same list · " + theme, async ({ page }, info) => {
    await open(page, { theme });
    const row = bell(page).locator("[data-activity-row]").first();
    await row.getByRole("button", { name:"See who" }).click({ timeout:3000 });
    const panel = people(page);
    await expect(panel.getByRole("heading")).toHaveText("Likes");
    await expect(panel).toContainText("and 1 other");
    await page.screenshot({ path:info.outputPath("activity-people-" + theme + ".png") });
    await panel.getByRole("button", { name:"maya.makes" }).click();
    await expect(profile(page)).toContainText("maya.makes");
    await page.goBack();
    await expect(profile(page)).toHaveCount(0);
    await expect(panel).toBeVisible();
    await panel.getByRole("button", { name:"Back" }).click();
    await expect(panel).toHaveCount(0);
    await expect(row.locator(".activity-unread-dot")).toBeVisible();
    await bell(page).getByRole("button", { name:"Open profile" }).first().click();
    await expect(profile(page)).toContainText("leo_on_keys");
    await expect(page.locator(".fy-post-route:not(.hidden)")).toHaveCount(0);
});

test("anonymous, random and main-account actors do not expose private names or open another identity", async ({ page }) => {
    await open(page);
    const list = bell(page);
    const anonymous = list.locator("[data-activity-row]").nth(3);
    await expect(anonymous).not.toContainText("hidden_actor");
    await expect(anonymous.locator("[data-activity-faces]")).toHaveCount(0);
    await list.locator("[data-activity-row]").nth(2).getByRole("button", { name:"See who" }).click();
    const panel = people(page);
    await expect(panel).not.toContainText("user1234567890");
    await expect(panel).toContainText("Someone");
    await expect(panel).toContainText("and 13 others");
    await expect(panel.getByRole("button", {name:"Alex"})).toHaveCount(0);
    await page.goBack();
    await expect(panel).toHaveCount(0);
    await list.locator("[data-activity-row]").filter({ hasText:"commented on a poll" }).first().getByRole("button", { name:"See who" }).click();
    await expect(panel.getByRole("heading")).toHaveText("People");
    await expect(panel).toContainText("and 2 others");
    await expect(panel.getByRole("button")).toHaveCount(1);
});

test("without For You the bell keeps faces but no profile links", async ({ page }) => {
    await open(page, {enabled:false});
    await expect(bell(page).getByRole("button", {name:"Open profile"})).toHaveCount(0);
    await bell(page).getByRole("button", {name:"See who"}).first().click({timeout:3000});
    await expect(people(page).getByRole("button")).toHaveCount(1);
});
