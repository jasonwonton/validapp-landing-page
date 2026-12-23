import { expect, test } from "@playwright/test";

// Shared links (iOS DeepLinkRouter + RootModel.openPendingSharedContent): the
// server's share pages send browsers to /app/?poll= ?tbh= ?profile= ?post=[&s=] ?filter=.

const PENDING_KEY = "valid:sharedLink.pending.v1";

async function signIn(page) {
    await page.getByRole("button", { name: /^sign in$/i }).click();
    await expect(page.getByRole("button", { name: "Feed", exact: true })).toHaveAttribute("aria-current", "page");
}

test("a poll link waits through sign-in, then opens the poll; the URL loses it at once", async ({ page }) => {
    await page.goto("/app/?demo=1&signin=1&poll=demo-poll-9001");
    await expect(page).not.toHaveURL(/poll=/);
    await expect.poll(() => page.evaluate((key) => localStorage.getItem(key), PENDING_KEY)).toContain("demo-poll-9001");
    await signIn(page);
    await expect(page.locator("#feedDetailDialog")).toBeVisible();
    expect(await page.evaluate((key) => localStorage.getItem(key), PENDING_KEY)).toBeNull();
});

test("a TBH link opens the TBH as this viewer sees it", async ({ page }) => {
    await page.goto("/app/?demo=1&signin=1&tbh=demo-tbh-tbh-response-1");
    await expect(page).not.toHaveURL(/tbh=/);
    await signIn(page);
    await expect(page.locator("#tbhDetailDialog")).toBeVisible();
});

test("a link that no longer resolves is dropped quietly", async ({ page }) => {
    await page.goto("/app/?demo=1&signin=1&poll=unknown-token-123");
    await signIn(page);
    await expect(page.locator("#feedDetailDialog")).toBeHidden();
    await expect(page.locator(".ui-sheet-alert")).toHaveCount(0);
    expect(await page.evaluate((key) => localStorage.getItem(key), PENDING_KEY)).toBeNull();
});

test("a malformed link is taken out of the URL and never kept", async ({ page }) => {
    await page.goto("/app/?demo=1&signin=1&post=not-a-uuid&s=abc");
    await expect(page).not.toHaveURL(/post=|[?&]s=/);
    await signIn(page);
    expect(await page.evaluate((key) => localStorage.getItem(key), PENDING_KEY)).toBeNull();
});

test("a post link credits its share once signed in (ForYouShareOpens) and hands the post to For You", async ({ page }) => {
    const postId = "6f1c2a52-8a0e-4b8e-9d3b-2f6a1c0d9e11";
    await page.goto(`/app/?demo=1&signin=1&post=${postId}&s=Abc123_-xy`);
    await expect(page).not.toHaveURL(/post=|[?&]s=/);
    await page.evaluate(async () => {
        const { DemoAPI } = await import("/app/demo-api.js");
        window.__shareOpens = [];
        DemoAPI.prototype.reportPostShareOpen = async (shareToken, postId) => { window.__shareOpens.push({ shareToken, postId }); return { ok: true }; };
    });
    await signIn(page);
    await expect.poll(() => page.evaluate(() => window.__shareOpens)).toEqual([{ shareToken: "Abc123_-xy", postId }]);
});

test("a filter link is kept in this account's camera filter list", async ({ page }) => {
    await page.goto("/app/?demo=1&signin=1&filter=abcdefghijkl_01");
    await signIn(page);
    await expect.poll(() => page.evaluate(() => localStorage.getItem("valid:camera-filter-shares-v2-demo-user"))).toBe(JSON.stringify(["abcdefghijkl_01"]));
});

test("a held link expires after a day and an account leaving forgets it", async ({ page }) => {
    await page.goto("/app/?demo=1");
    const result = await page.evaluate(async () => {
        const links = await import("/app/routes/deep-links.js");
        const memory = new Map();
        const storage = { getItem: (key) => memory.get(key) ?? null, setItem: (key, value) => memory.set(key, value), removeItem: (key) => memory.delete(key) };
        const link = links.linkFromSearch("?poll=demo-poll-9001");
        links.savePending(storage, link, 1_000);
        const fresh = links.readPending(storage, 1_000 + links.PENDING_LIFETIME_MS - 1);
        const stale = links.readPending(storage, 1_000 + links.PENDING_LIFETIME_MS);
        return {
            fresh, stale, kept: memory.size,
            withoutLink: links.searchWithoutLink("?demo=1&post=x&s=y&tab=feed"),
            profile: links.linkFromSearch("?profile=6F1C2A52-8A0E-4B8E-9D3B-2F6A1C0D9E11"),
            badPoll: links.linkFromSearch("?poll=a/b"),
        };
    });
    expect(result.fresh).toEqual({ kind: "poll", value: "demo-poll-9001" });
    expect(result.stale).toBeNull();
    expect(result.kept).toBe(0);
    expect(result.withoutLink).toBe("?demo=1&tab=feed");
    expect(result.profile).toEqual({ kind: "profile", value: "6f1c2a52-8a0e-4b8e-9d3b-2f6a1c0d9e11" });
    expect(result.badPoll).toBeNull();
});

test("signing out forgets a link that was waiting", async ({ page }) => {
    await page.goto("/app/?demo=1&signin=1");
    await signIn(page);
    // A link that arrived for this account and has not opened yet.
    await page.evaluate((key) => localStorage.setItem(key, JSON.stringify({ kind: "poll", value: "demo-poll-9001", savedAt: Date.now() })), PENDING_KEY);
    await page.getByRole("button", { name: "Profile", exact: true }).click();
    await page.getByRole("button", { name: "Sign out", exact: true }).click();
    const confirm = page.locator(".ui-sheet").getByRole("button", { name: /Sign out|Log out/ });
    if (await confirm.count()) await confirm.click();
    // logoutAndReset replaces the demo page. Check the next document's
    // storage after navigation instead of racing the outgoing document.
    await page.waitForURL(url => url.pathname === "/app/" && url.searchParams.has("signin") && !url.searchParams.has("demo"));
    expect(await page.evaluate((key) => localStorage.getItem(key), PENDING_KEY)).toBeNull();
});

test("a link whose read failed stays for the next start, then opens (RootModel keeps it until it resolves)", async ({ page }) => {
    await page.goto("/app/?demo=1&signin=1&poll=demo-poll-9001");
    await page.evaluate(async () => {
        const { DemoAPI } = await import("/app/demo-api.js");
        window.__resolves = 0;
        DemoAPI.prototype.resolveSharedPoll = async () => { window.__resolves += 1; throw new TypeError("Failed to fetch"); };
    });
    await page.getByRole("button", { name: /^sign in$/i }).click();
    await expect.poll(() => page.evaluate(() => window.__resolves)).toBe(1);
    await page.waitForTimeout(500);
    expect(await page.evaluate(() => window.__resolves)).toBe(1);
    expect(await page.evaluate((key) => localStorage.getItem(key), PENDING_KEY)).toContain("demo-poll-9001");
    await expect(page.locator("#feedDetailDialog")).toBeHidden();
    // The next start reads it again, and it opens.
    await page.goto("/app/?demo=1&signin=1");
    await page.getByRole("button", { name: /^sign in$/i }).click();
    await expect(page.locator("#feedDetailDialog")).toBeVisible();
    expect(await page.evaluate((key) => localStorage.getItem(key), PENDING_KEY)).toBeNull();
});

test("a TBH route with an id that isn't a UUID never reaches the API path", async ({ page }) => {
    await page.goto("/app/?demo=1&signin=1&notification=tbh_response&tbh_response_id=..%2F..%2Fprofile");
    await page.evaluate(async () => {
        const { DemoAPI } = await import("/app/demo-api.js");
        window.__detailReads = 0;
        DemoAPI.prototype.getSharedTbhDetail = async () => { window.__detailReads += 1; throw new Error("no"); };
    });
    await page.getByRole("button", { name: /^sign in$/i }).click();
    await expect(page.getByRole("button", { name: "Feed", exact: true })).toBeVisible();
    await page.waitForTimeout(500);
    expect(await page.evaluate(() => window.__detailReads)).toBe(0);
});
