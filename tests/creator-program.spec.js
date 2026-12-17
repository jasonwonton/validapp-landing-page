import { expect, test } from "@playwright/test";

// CreatorProgramView inside the app: the offer, the content pack, a submission
// bound to the signed-in account, "Got it" and "My submissions".

async function openCreator(page) {
    await page.goto("/app/?demo=1&signin=1&locked=1");
    await page.getByRole("button", { name: /^sign in$/i }).click();
    await page.getByRole("button", { name: "Profile", exact: true }).click();
    const popup = page.waitForEvent("popup", { timeout: 1_000 }).then(() => true).catch(() => false);
    await page.locator("#profileInviteCard").getByRole("button", { name: /Or earn God Mode through our Creator program/ }).click();
    expect(await popup, "the Creator program opens in the app, not a new tab").toBe(false);
    const sheet = page.locator("dialog.creator-sheet");
    await expect(sheet).toBeVisible();
    return sheet;
}

test("the offer, the content pack and its tabs use the iPhone's words", async ({ page }) => {
    const sheet = await openCreator(page);
    await expect(sheet.getByRole("heading", { name: "Creator program" })).toBeVisible();
    await expect(sheet).toContainText("Post a reel about Valid.Hit 10k views, get a week of God Mode.");
    await expect(sheet).toContainText("Every reel that hits 10k adds another week.");
    await expect(sheet.getByRole("button", { name: /My submissions/ })).toHaveCount(0);
    await sheet.getByRole("button", { name: "Get the content pack" }).click();
    await expect(sheet.getByRole("heading", { name: "Content pack" })).toBeVisible();
    await expect(sheet.getByRole("heading", { name: "Hooks that work" })).toBeVisible();
    await expect(sheet.getByRole("link", { name: /Watch example reels/ })).toHaveAttribute("target", "_blank");
    await sheet.getByRole("radio", { name: "Edits only" }).click();
    await expect(sheet.getByRole("heading", { name: "Content library" })).toBeVisible();
    await expect(sheet).toContainText("Tag @play_valid and use #validapp in the caption.");
    await sheet.getByRole("button", { name: "I posted it" }).click();
    await expect(sheet.getByRole("heading", { name: "Submit your post" })).toBeVisible();
    // Seeded from the pack's tab.
    await expect(sheet.getByRole("radio", { name: "Edits only" })).toHaveAttribute("aria-checked", "true");
    await sheet.getByRole("button", { name: "Back" }).click();
    await sheet.getByRole("button", { name: "Back" }).click();
    await expect(sheet.getByRole("heading", { name: "Creator program" })).toBeVisible();
    await sheet.getByRole("button", { name: "Done" }).click();
    await expect(sheet).toHaveCount(0);
});

test("a submission goes to the account's own route, then Got it and My submissions", async ({ page }) => {
    await page.goto("/app/?demo=1&signin=1&locked=1");
    await page.evaluate(async () => {
        const { DemoAPI } = await import("/app/demo-api.js");
        const submit = DemoAPI.prototype.submitCreatorPost;
        window.__creatorPosts = [];
        DemoAPI.prototype.submitCreatorPost = function (userId, body) { window.__creatorPosts.push({ userId, body }); return submit.call(this, userId, body); };
    });
    await page.getByRole("button", { name: /^sign in$/i }).click();
    await page.getByRole("button", { name: "Profile", exact: true }).click();
    await page.locator("#profileInviteCard").getByRole("button", { name: /Or earn God Mode through our Creator program/ }).click();
    const sheet = page.locator("dialog.creator-sheet");
    await sheet.getByRole("button", { name: "Submit a post" }).click();
    await expect(sheet).toContainText("Locked to your Valid account so one handle earns once.");
    await sheet.getByRole("button", { name: "Submit", exact: true }).click();
    await expect(sheet.getByRole("alert")).toHaveText("Add your handle and the link to your post.");
    await sheet.getByRole("radio", { name: "TikTok" }).click();
    await expect(sheet.getByPlaceholder("tiktok.com/@you/video/...")).toBeVisible();
    await sheet.getByLabel("Your TikTok handle").fill("@jules.makes");
    await sheet.getByPlaceholder("tiktok.com/@you/video/...").fill("not a link");
    await sheet.getByRole("button", { name: "Submit", exact: true }).click();
    await expect(sheet.getByRole("alert")).toHaveText("That link doesn't look like a post on that platform.");
    await sheet.getByPlaceholder("tiktok.com/@you/video/...").fill("tiktok.com/@jules.makes/video/123");
    await sheet.getByRole("button", { name: "Submit", exact: true }).click();
    await expect(sheet.getByRole("heading", { name: "Got it" })).toBeVisible();
    await expect(sheet.getByRole("button", { name: "Back" })).toHaveCount(0);
    const posts = await page.evaluate(() => window.__creatorPosts);
    expect(posts.at(-1)).toEqual({ userId: "demo-user", body: { platform: "tiktok", handle: "jules.makes", post_url: "tiktok.com/@jules.makes/video/123", track: "face" } });
    await sheet.getByRole("button", { name: "See my submissions" }).click();
    await expect(sheet.getByRole("heading", { name: "My submissions" })).toBeVisible();
    await expect(sheet).toContainText("@jules.makes");
    await expect(sheet.getByRole("link", { name: /tiktok.com\/@jules.makes\/video\/123/ })).toHaveAttribute("href", "https://tiktok.com/@jules.makes/video/123");
    await sheet.getByRole("button", { name: "Back" }).click();
    await expect(sheet.getByRole("button", { name: "My submissions (1)" })).toBeVisible();
    // The handle used last on TikTok is kept, locked, with Change.
    await sheet.getByRole("button", { name: "Submit a post" }).click();
    await sheet.getByRole("radio", { name: "TikTok" }).click();
    await expect(sheet.locator(".creator-locked-handle")).toContainText("@jules.makes");
    await sheet.getByRole("button", { name: "Change" }).click();
    await expect(sheet.getByLabel("Your TikTok handle")).toHaveValue("jules.makes");
});
