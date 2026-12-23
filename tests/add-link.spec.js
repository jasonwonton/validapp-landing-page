import { expect, test } from "@playwright/test";

// Add me links (app/add-link/) on the demo, as the iPhone's current release
// has them: an opened link (/app/?add=<username>[&s=qr], where the server's
// /add/ page sends browsers) opens the person's profile with Add, labelled
// link or qr, or says why not; the own profile's round Share sends the link
// alone. My code, QR and Scan are hidden on the iPhone, so absent here.
// States: ?addlink= (app/friends/demo.js).

const PENDING_KEY = "valid:addLink.pending.v1";
const profile = (page) => page.locator("#classmateProfileDialog");
const sheet = (page) => page.locator("dialog.add-link-sheet[open]");
const requests = (page) => page.evaluate(() => window.__validFriendsDemo?.requests || []);
/** The body of the last Add (POST /people/requests), or null. */
const sentAdd = async (page) => (await requests(page)).filter((item) => item.method === "POST" && /\/people\/requests$/.test(item.path)).at(-1)?.body || null;

async function signIn(page, query = "") {
    await page.goto(`/app/?demo=1&signin=1&recap=off${query}`);
    await page.getByRole("button", { name: /^sign in$/i }).click();
    await expect(page.locator("body.authenticated")).toBeAttached();
}

async function openOwnProfile(page) {
    await page.locator("#bottomNav").getByRole("button", { name: "Profile", exact: true }).click();
    await expect(page.locator("#profileCard .full-profile-card")).toBeVisible();
}

test("an opened link waits for sign-in, then opens their profile; Add is sent labelled link", async ({ page }) => {
    await page.goto("/app/?demo=1&signin=1&recap=off&add=Lena.O");
    // Kept at once, and gone from the address.
    await expect.poll(() => page.evaluate((key) => JSON.parse(localStorage.getItem(key) || "null")?.username, PENDING_KEY)).toBe("lena.o");
    expect(new URL(page.url()).searchParams.has("add")).toBe(false);
    expect(new URL(page.url()).searchParams.get("demo")).toBe("1");
    await page.getByRole("button", { name: /^sign in$/i }).click();
    await expect(profile(page)).toBeVisible({ timeout: 10_000 });
    await expect(profile(page).locator("#classmateProfileCard h3")).toHaveText("Lena Ortiz");
    // Dropped once shown.
    expect(await page.evaluate((key) => localStorage.getItem(key), PENDING_KEY)).toBeNull();
    const resolve = (await requests(page)).find((item) => item.path.includes("/add-link/resolve"));
    expect(resolve.path).toContain("username=lena.o");
    await profile(page).locator("[data-friend-profile-act=add]").click();
    await expect(profile(page).locator("[data-friend-profile-act=cancel]")).toBeVisible();
    await expect.poll(() => sentAdd(page)).toMatchObject({ user_id: "person-lena", source: "link" });
});

test("a scanned code (s=qr) sends Add labelled qr", async ({ page }) => {
    await signIn(page, "&add=priya_n&s=qr");
    await expect(profile(page)).toBeVisible({ timeout: 10_000 });
    await expect(profile(page).locator("#classmateProfileCard h3")).toHaveText("Priya Nair");
    await profile(page).locator("[data-friend-profile-act=add]").click();
    await expect(profile(page).locator("[data-friend-profile-act=cancel]")).toBeVisible();
    await expect.poll(() => sentAdd(page)).toMatchObject({ user_id: "person-priya", source: "qr" });
});

test("a link to nobody (or someone blocked) says the link isn't active", async ({ page }) => {
    await signIn(page, "&add=nobody_here");
    await expect(sheet(page).locator("h2")).toHaveText("This link isn't active", { timeout: 10_000 });
    await expect(sheet(page)).toContainText("They may have turned their link off, or it was mistyped.");
    await expect(sheet(page).getByRole("button")).toHaveCount(0);
    await expect(profile(page)).toBeHidden();
    await page.keyboard.press("Escape");
    await expect(sheet(page)).toHaveCount(0);
});

test("an account that can't add people: Can't add from links", async ({ page }) => {
    await signIn(page, "&add=lena.o&addlink=unavailable");
    await expect(sheet(page).locator("h2")).toHaveText("Can't add from links", { timeout: 10_000 });
    await expect(sheet(page)).toContainText("Adding people by link isn't available on your account.");
});

test("a failed read says so, and Try again opens the profile", async ({ page }) => {
    await signIn(page, "&add=lena.o&addlink=fail");
    await expect(sheet(page).locator("h2")).toHaveText("Couldn't open that link", { timeout: 10_000 });
    await expect(sheet(page)).toContainText("Couldn't open that link. Try again.");
    await sheet(page).getByRole("button", { name: "Try again" }).click();
    await expect(sheet(page)).toHaveCount(0);
    await expect(profile(page).locator("#classmateProfileCard h3")).toHaveText("Lena Ortiz");
});

test("too many tries: the rate-limit line", async ({ page }) => {
    await signIn(page, "&add=lena.o&addlink=ratelimited");
    await expect(sheet(page)).toContainText("Too many tries. Wait a moment and try again.", { timeout: 10_000 });
});

test("a malformed username is never kept or opened", async ({ page }) => {
    await page.goto("/app/?demo=1&signin=1&recap=off&add=%3Cb%3Ex");
    expect(await page.evaluate((key) => localStorage.getItem(key), PENDING_KEY)).toBeNull();
    expect(new URL(page.url()).searchParams.has("add")).toBe(false);
    await page.getByRole("button", { name: /^sign in$/i }).click();
    await expect(page.locator("body.authenticated")).toBeAttached();
    await page.waitForTimeout(1_200);
    await expect(sheet(page)).toHaveCount(0);
    expect((await requests(page)).some((item) => item.path.includes("/add-link/resolve"))).toBe(false);
});

test("a link older than a day is dropped", async ({ page }) => {
    await page.addInitScript((key) => {
        if (sessionStorage.getItem("seeded")) return;
        sessionStorage.setItem("seeded", "1");
        localStorage.setItem(key, JSON.stringify({ username: "lena.o", origin: "link", savedAt: Date.now() - 25 * 3_600_000 }));
    }, PENDING_KEY);
    await signIn(page);
    await page.waitForTimeout(1_200);
    await expect(profile(page)).toBeHidden();
    expect(await page.evaluate((key) => localStorage.getItem(key), PENDING_KEY)).toBeNull();
});

test("add links off: the link waits and nothing opens; no Share on the profile", async ({ page }) => {
    await signIn(page, "&add=lena.o&addlinks=off");
    await page.waitForTimeout(1_200);
    await expect(profile(page)).toBeHidden();
    await expect(sheet(page)).toHaveCount(0);
    await openOwnProfile(page);
    await expect(page.locator("[data-add-link-share]")).toHaveCount(0);
});

test("a link waiting from an earlier visit never opens for the next account after a sign-out", async ({ page }) => {
    await signIn(page, "&addlinks=off");
    await page.evaluate((key) => localStorage.setItem(key, JSON.stringify({ username: "lena.o", origin: "link", savedAt: Date.now() })), PENDING_KEY);
    // In-place sign-out (session expiry).
    await page.evaluate(() => window.dispatchEvent(new Event("valid:session-expired")));
    await expect(page.locator("body.authenticated")).toHaveCount(0);
    await expect.poll(() => page.evaluate((key) => localStorage.getItem(key), PENDING_KEY)).toBeNull();
});

test("Sign out clears a waiting link", async ({ page }) => {
    await signIn(page, "&addlinks=off");
    await page.evaluate((key) => localStorage.setItem(key, JSON.stringify({ username: "lena.o", origin: "link", savedAt: Date.now() })), PENDING_KEY);
    await openOwnProfile(page);
    await page.locator("#profileSignOutButton").click();
    await page.waitForURL(/signin=1/);
    expect(await page.evaluate((key) => localStorage.getItem(key), PENDING_KEY)).toBeNull();
});

test("the profile's round Share sends the link alone", async ({ page }) => {
    await page.addInitScript(() => {
        window.__shared = [];
        navigator.share = async (data) => { window.__shared.push(data); };
    });
    await signIn(page);
    await openOwnProfile(page);
    const button = page.locator("#profileCard [data-add-link-share]");
    await expect(button).toBeVisible();
    await expect(button).toHaveAttribute("aria-label", "Share");
    const box = await button.boundingBox();
    expect(box.width).toBeGreaterThanOrEqual(44);
    await button.click();
    await expect.poll(() => page.evaluate(() => window.__shared)).toEqual([{ url: "https://validapp.lol/add/jules" }]);
    // The link was on: nothing switched.
    expect((await requests(page)).some((item) => item.method === "PUT")).toBe(false);
});

test("a completed share turns an off link on; a cancelled one changes nothing", async ({ page }) => {
    await page.addInitScript(() => {
        window.__shareMode = "cancel";
        navigator.share = async () => {
            if (window.__shareMode === "cancel") throw new DOMException("Share canceled", "AbortError");
        };
    });
    await signIn(page, "&addlink=off");
    await openOwnProfile(page);
    const button = page.locator("#profileCard [data-add-link-share]");
    await button.click();
    await expect.poll(async () => (await requests(page)).filter((item) => item.path.endsWith("/add-link")).length).toBe(1);
    await page.waitForTimeout(300);
    expect((await requests(page)).some((item) => item.method === "PUT")).toBe(false);
    await page.evaluate(() => { window.__shareMode = "send"; });
    await button.click();
    await expect.poll(async () => (await requests(page)).find((item) => item.method === "PUT")?.body).toEqual({ enabled: true });
});

test("no system share sheet: the link is copied", async ({ page, context, browserName }) => {
    test.skip(browserName !== "chromium");
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    await page.addInitScript(() => { delete Navigator.prototype.share; });
    await signIn(page);
    await openOwnProfile(page);
    await page.locator("#profileCard [data-add-link-share]").click();
    await expect(page.locator("#toast")).toHaveText("Copied");
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe("https://validapp.lol/add/jules");
});

test("an account with no link: the alert", async ({ page }) => {
    await signIn(page, "&addlink=unavailable");
    await openOwnProfile(page);
    await page.locator("#profileCard [data-add-link-share]").click();
    const alert = page.locator("dialog.ui-sheet[open]");
    await expect(alert.locator("h2")).toHaveText("Add me link");
    await expect(alert).toContainText("Add me links aren't available on your account.");
});

test("no My code, QR or Scan anywhere (hidden on the iPhone)", async ({ page }) => {
    await signIn(page);
    await openOwnProfile(page);
    await expect(page.getByText("My code")).toHaveCount(0);
    await expect(page.getByText("Scan", { exact: true })).toHaveCount(0);
});

test("only the profile the link opened sends Add labelled; a later Add elsewhere does not", async ({ page }) => {
    await signIn(page, "&add=lena.o");
    await expect(profile(page).locator("#classmateProfileCard h3")).toHaveText("Lena Ortiz", { timeout: 10_000 });
    await page.locator("#backToClassmatesButton").click();
    await page.getByRole("button", { name: "Chats", exact: true }).click();
    await page.locator("[data-open-friends]").click();
    const screen = page.locator("#friendsScreen");
    const suggestions = screen.locator(".friends-suggestions");
    await expect(suggestions.locator(".friends-suggestion")).toHaveCount(3);
    await suggestions.getByRole("button", { name: "Add Priya Nair", exact: true }).click();
    await expect.poll(() => sentAdd(page)).toMatchObject({ user_id: "person-priya" });
    expect((await sentAdd(page)).source).toBeUndefined();
    // Lena's own profile, reached again from Find friends, is no longer the link's.
    await suggestions.locator("[data-friends-row='person-lena'] [data-friends-person]").click();
    await profile(page).locator("[data-friend-profile-act=add]").click();
    await expect.poll(() => sentAdd(page)).toMatchObject({ user_id: "person-lena" });
    expect((await sentAdd(page)).source).toBeUndefined();
});

test("a link waits under another sheet for as long as it stays open, then opens", async ({ page }) => {
    test.setTimeout(60_000);
    await page.goto("/app/?demo=1&signin=1&recap=off&add=lena.o");
    await page.getByRole("button", { name: /^sign in$/i }).click();
    await page.evaluate(() => {
        const cover = Object.assign(document.createElement("dialog"), { id: "testCover", textContent: "cover" });
        document.body.append(cover);
        cover.showModal();
    });
    await page.waitForTimeout(16_000);
    await expect(profile(page)).toBeHidden();
    expect(JSON.parse(await page.evaluate((key) => localStorage.getItem(key), PENDING_KEY)).username).toBe("lena.o");
    await page.evaluate(() => document.getElementById("testCover").close());
    await expect(profile(page).locator("#classmateProfileCard h3")).toHaveText("Lena Ortiz", { timeout: 5_000 });
});

test("a newer link replaces the waiting one while a sheet is open", async ({ page }) => {
    await page.goto("/app/?demo=1&signin=1&recap=off&add=lena.o");
    await page.getByRole("button", { name: /^sign in$/i }).click();
    await page.evaluate(() => {
        const cover = Object.assign(document.createElement("dialog"), { id: "testCover", textContent: "cover" });
        document.body.append(cover);
        cover.showModal();
    });
    await page.waitForTimeout(1_500);
    // Another tab opened a newer link.
    await page.evaluate((key) => localStorage.setItem(key, JSON.stringify({ username: "priya_n", origin: "qr", savedAt: Date.now() })), PENDING_KEY);
    await page.evaluate(() => document.getElementById("testCover").close());
    await expect(profile(page).locator("#classmateProfileCard h3")).toHaveText("Priya Nair", { timeout: 5_000 });
    await profile(page).locator("[data-friend-profile-act=add]").click();
    await expect.poll(() => sentAdd(page)).toMatchObject({ user_id: "person-priya", source: "qr" });
});

test("Share: the first tap reads the link; after that the share runs straight from the tap", async ({ page }) => {
    await page.addInitScript(() => {
        window.__shared = [];
        navigator.share = async (data) => { window.__shared.push(data); };
    });
    await signIn(page);
    await openOwnProfile(page);
    const linkReads = async () => (await requests(page)).filter((item) => item.method === "GET" && item.path.endsWith("/add-link")).length;
    expect(await linkReads()).toBe(0);
    await page.locator("#profileCard [data-add-link-share]").click();
    await expect.poll(() => page.evaluate(() => window.__shared.length)).toBe(1);
    expect(await linkReads()).toBe(1);
    await page.locator("#profileCard [data-add-link-share]").click();
    await expect.poll(() => page.evaluate(() => window.__shared.length)).toBe(2);
    expect(await linkReads()).toBe(1);
    // A later page: read ahead when the card shows (this account opened its link here before).
    await page.reload();
    await page.getByRole("button", { name: /^sign in$/i }).click();
    await openOwnProfile(page);
    await expect.poll(linkReads).toBe(1);
});

test("Share refused by both the share sheet and the clipboard: the alert with the link", async ({ page }) => {
    await page.addInitScript(() => {
        navigator.share = async () => { throw new DOMException("Must be handling a user gesture", "NotAllowedError"); };
        Object.defineProperty(Navigator.prototype, "clipboard", { configurable: true, get: () => ({ writeText: async () => { throw new DOMException("Denied", "NotAllowedError"); } }) });
    });
    await signIn(page);
    await openOwnProfile(page);
    await page.locator("#profileCard [data-add-link-share]").click();
    const alert = page.locator("dialog.ui-sheet[open]");
    await expect(alert.locator("h2")).toHaveText("Add me link");
    await expect(alert).toContainText("https://validapp.lol/add/jules");
});
