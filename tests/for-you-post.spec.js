import { expect, test } from "@playwright/test";
import path from "node:path";
import { modulePath } from "./fixtures/app-modules.js";

// Posting to For You from the web (app/for-you/post*.js) on the localhost
// demo: post-demo.js answers the routes; window.__validForYouPost.demo()
// shows what was asked, uploaded and posted.

// Added to the project's own options: the DGX names a browser there that plays MP4.
test.use({ launchOptions: async ({ launchOptions, browserName }, use) => use(browserName === "chromium" ? { ...launchOptions, args: [...(launchOptions.args || []), "--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"] } : launchOptions) });

const FIXTURES = path.resolve("tests/fixtures/for-you");
const photos = (count) => Array.from({ length: count }, (_, index) => path.join(FIXTURES, `photo${(index % 6) + 1}.jpg`));

async function openForYou(page, query = "") {
    await page.goto(`/app/?demo=1&signin=1&recap=off&tab=feed&foryou=1${query}`);
    const dialog = page.locator("#signInDialog[open]");
    await page.waitForTimeout(300);
    await ((await dialog.count()) ? dialog : page).getByRole("button", { name: /^sign in$/i }).first().click();
    await expect(page.locator(".fy-page").first()).toBeVisible({ timeout: 20_000 });
}

async function waitForPostingBridge(page) {
    // The demo bridge is installed after the posting queue connects, independently of the + button.
    await expect.poll(() => page.evaluate(() => typeof window.__validForYouPost?.open)).toBe("function");
}

const demo = (page) => page.evaluate(() => window.__validForYouPost.demo());
const plus = (page) => page.getByRole("button", { name: "Post to For You" });

async function openCarousel(page, count = 3) {
    await plus(page).click();
    await expect(page.getByRole("dialog", { name: "Post to For You" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Upload photos or videos" })).toBeVisible();
    await page.locator("[data-fy-rec-file]").setInputFiles(photos(count));
    await expect(page.locator("[data-fy-car-tile]")).toHaveCount(count, { timeout: 15_000 });
}

async function toPostStep(page, count = 3) {
    await openCarousel(page, count);
    await page.getByRole("button", { name: "Next", exact: true }).click();
    await expect(page.locator("[data-fy-step]")).toBeVisible();
    await expect(page.getByRole("button", { name: /^Posting as, @skatebird/ })).toBeVisible();
}

async function writeCaption(page, text) {
    await page.locator("[data-fy-step-caption]").click();
    await page.locator("[data-fy-cap-text]").fill(text);
    await page.getByRole("button", { name: "Done", exact: true }).click();
}

test("+ opens the recorder with Upload alone: no camera is asked for until recording ships", async ({ page }) => {
    await page.addInitScript(() => {
        window.__cameraAsks = 0;
        const original = navigator.mediaDevices?.getUserMedia?.bind(navigator.mediaDevices);
        if (navigator.mediaDevices) navigator.mediaDevices.getUserMedia = (constraints) => { window.__cameraAsks += 1; return original(constraints); };
    });
    await openForYou(page);
    await plus(page).click();
    const screen = page.getByRole("dialog", { name: "Post to For You" });
    await expect(screen.getByRole("button", { name: "Upload photos or videos" })).toBeVisible();
    await expect(screen.getByRole("button", { name: "Flip" })).toHaveCount(0);
    await expect(screen.getByRole("button", { name: /record/i })).toHaveCount(0);
    await expect(screen.locator("video")).toHaveCount(0);
    await page.waitForTimeout(500);
    expect(await page.evaluate(() => window.__cameraAsks)).toBe(0);
    await screen.getByRole("button", { name: "Close" }).click();
    await expect(screen).toBeHidden();
});

test("watch only: no + at all", async ({ page }) => {
    await page.goto("/app/?demo=1&signin=1&recap=off&tab=feed&foryou=watch");
    const dialog = page.locator("#signInDialog[open]");
    await page.waitForTimeout(300);
    await ((await dialog.count()) ? dialog : page).getByRole("button", { name: /^sign in$/i }).first().click();
    await expect(page.locator(".fy-layer")).toBeVisible({ timeout: 20_000 });
    await page.waitForTimeout(500);
    await expect(plus(page)).toBeHidden();
});

test("a photo's EXIF never leaves the browser: the uploaded JPEG is redrawn without it", async ({ page }) => {
    await openForYou(page);
    await plus(page).click();
    await page.locator("[data-fy-rec-file]").setInputFiles(path.join(FIXTURES, "post", "exif.jpg"));
    await expect(page.locator("[data-fy-car-tile]")).toHaveCount(1, { timeout: 15_000 });
    await page.getByRole("button", { name: "Next", exact: true }).click();
    await writeCaption(page, "x");
    await page.locator("[data-fy-step-post]").click();
    await expect(page.locator(".fy-post-status")).toContainText("Posted to For You", { timeout: 15_000 });
    const { uploads } = await demo(page);
    expect(uploads).toEqual([expect.objectContaining({ jpeg: true, exif: false, contentType: "image/jpeg" })]);
});

test("the carousel: order, cover, the tools and the photo count, as on the iPhone", async ({ page }) => {
    await openForYou(page);
    await openCarousel(page, 3);
    const tiles = page.locator("[data-fy-car-tile]");
    await expect(page.locator("[data-fy-car-count]")).toHaveText("3/15");
    await expect(tiles.first()).toHaveAttribute("aria-label", "Photo 1, cover");
    await expect(tiles.nth(0).getByText("Cover")).toBeVisible();
    // The last photo added is selected; Cover moves it first.
    const lastId = await tiles.nth(2).getAttribute("data-fy-car-tile");
    await expect(tiles.nth(2)).toHaveAttribute("aria-selected", "true");
    await page.getByRole("button", { name: "Cover", exact: true }).click();
    await expect(tiles.first()).toHaveAttribute("data-fy-car-tile", lastId);
    await expect(page.getByRole("button", { name: "Cover", exact: true })).toBeDisabled();
    // Alt + arrow: Move later.
    await tiles.first().focus();
    await page.keyboard.press("Alt+ArrowRight");
    await expect(tiles.nth(1)).toHaveAttribute("data-fy-car-tile", lastId);
    // Crop: Fit / Fill / All photos / Reset, the hint and Zoom.
    await page.getByRole("button", { name: "Crop", exact: true }).click();
    await expect(page.getByText("Drag the photo to move it, pinch to zoom")).toBeVisible();
    await page.getByRole("button", { name: "Fill", exact: true }).click();
    await expect(page.getByRole("button", { name: "Fill", exact: true })).toHaveAttribute("aria-pressed", "true");
    await page.getByRole("button", { name: "All photos" }).click();
    await expect(page.locator("[data-fy-car-message]")).toHaveText(/Fill on all your photos|All your photos are on Fill/);
    await page.getByRole("slider", { name: "Zoom" }).fill("2");
    await expect(page.locator("[data-fy-car-zoom-value]")).toHaveText("2.0×");
    await page.getByRole("button", { name: "Reset" }).click();
    await expect(page.locator("[data-fy-car-zoom-value]")).toHaveText("1.0×");
    // Filter: the review looks.
    await page.getByRole("button", { name: "Filter", exact: true }).click();
    // Each pill has room beside its word: its paint reaches past the letters.
    await expect(page.locator("[data-fy-car-look]").first()).toHaveCSS("background-clip", "padding-box");
    await expect(page.locator("[data-fy-car-look]")).toHaveText(["Original", "Golden Hour", "Frost", "Pop", "Dreamy", "Retro", "Mono"]);
    await page.getByRole("button", { name: "Mono" }).click();
    await expect(page.getByRole("button", { name: "Mono" })).toHaveAttribute("aria-pressed", "true");
    // Delete asks first.
    await page.getByRole("button", { name: "Delete", exact: true }).click();
    const ask = page.getByRole("dialog", { name: "Delete this photo?" });
    await expect(ask).toContainText("This removes the photo and its edits from your carousel.");
    await ask.getByRole("button", { name: "Keep photo" }).click();
    await expect(tiles).toHaveCount(3);
    await page.getByRole("button", { name: "Delete", exact: true }).click();
    await page.getByRole("dialog", { name: "Delete this photo?" }).getByRole("button", { name: "Delete photo" }).click();
    await expect(tiles).toHaveCount(2);
    await expect(page.locator("[data-fy-car-count]")).toHaveText("2/15");
});

test("more than 15 photos: the first 15, and the iPhone's line; an unreadable one is said", async ({ page }) => {
    await openForYou(page);
    await plus(page).click();
    await page.locator("[data-fy-rec-file]").setInputFiles(photos(16));
    await expect(page.locator("[data-fy-car-tile]")).toHaveCount(15, { timeout: 30_000 });
    await expect(page.locator("[data-fy-car-message]")).toHaveText("Up to 15 photos: only your first 15 were added.");
    await expect(page.locator(".fy-car-add-tile")).toHaveCount(0);
    await page.getByRole("button", { name: "Close" }).click();
    const sheet = page.getByRole("dialog", { name: "Save this carousel?" });
    await sheet.getByRole("button", { name: "Discard" }).click();
    await page.locator("[data-fy-rec-file]").setInputFiles({ name: "broken.jpg", mimeType: "image/jpeg", buffer: Buffer.from("not a photo") });
    await expect(page.locator("[data-fy-car-message]")).toHaveText("That photo couldn't be opened.", { timeout: 15_000 });
    await expect(page.getByText("Choose photos")).toBeVisible();
});

test("× with photos asks Discard or Keep editing; Discard goes back to the camera", async ({ page }) => {
    await openForYou(page);
    await openCarousel(page, 1);
    await page.getByRole("button", { name: "Close" }).click();
    const sheet = page.getByRole("dialog", { name: "Save this carousel?" });
    await sheet.getByRole("button", { name: "Keep editing" }).click();
    await expect(page.locator("[data-fy-car-tile]")).toHaveCount(1);
    await page.getByRole("button", { name: "Close" }).click();
    await page.getByRole("dialog", { name: "Save this carousel?" }).getByRole("button", { name: "Discard" }).click();
    await expect(page.getByRole("button", { name: "Upload photos or videos" })).toBeVisible();
});

test("the post step: caption with tags and mentions, comments, Everyone asked once, then Post", async ({ page }) => {
    await openForYou(page);
    await toPostStep(page, 3);
    await expect(page.locator("[data-fy-step-handle]")).toHaveText("@skatebird");
    await expect(page.getByRole("button", { name: "Who can see this, Followers" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Post to followers" })).toBeEnabled();
    await expect(page.getByRole("button", { name: "Who can comment, Everyone" })).toHaveText("Comments: Everyone");
    // Tag chips: trending (never #fyp); a tap adds it.
    await expect(page.locator("[data-fy-step-chips-host] [data-fy-step-chip]")).toHaveText(["#skate", "#sunset"]);
    // An empty caption is asked about once.
    await page.getByRole("button", { name: "Post to followers" }).click();
    await expect(page.getByText("Add a caption first?")).toBeVisible();
    await expect(page.getByText("A caption and #tags help Valid show this to people into it, and put it on tag pages.")).toBeVisible();
    await page.getByRole("button", { name: "Add caption" }).click();
    // The editor: # suggestions and @ mentions where they're typed.
    const field = page.locator("[data-fy-cap-text]");
    await field.pressSequentially("Golden hour #skatep");
    await page.getByRole("button", { name: /^#skatepark, / }).click();
    await expect(field).toHaveValue("Golden hour #skatepark ");
    await field.pressSequentially("with @mi");
    await page.getByRole("button", { name: "Mention @mia_b" }).click();
    await expect(field).toHaveValue("Golden hour #skatepark with @mia_b ");
    await field.pressSequentially("#fyp");
    await expect(page.getByText("#fyp doesn't do anything on Valid")).toBeVisible();
    await page.getByRole("button", { name: "Done", exact: true }).click();
    await expect(page.locator("[data-fy-step-caption]")).toHaveAttribute("aria-label", "Caption, Golden hour #skatepark with @mia_b #fyp");
    // Who can comment, full screen.
    await page.getByRole("button", { name: "Who can comment, Everyone" }).click();
    await expect(page.getByText("Who can comment on this post. Your profile's setting is in Edit profile.")).toBeVisible();
    await page.getByRole("radio", { name: /^Off/ }).click();
    await page.getByRole("button", { name: "Done", exact: true }).click();
    await expect(page.getByRole("button", { name: "Who can comment, Off" })).toBeVisible();
    // Everyone: Privacy's confirmation the first time for this profile.
    await page.getByRole("button", { name: "Who can see this, Followers" }).click();
    const options = page.getByRole("dialog", { name: "Who can see this" });
    await expect(options.getByRole("radio")).toHaveCount(3);
    await expect(options.getByRole("radio", { name: /Followers Only your 42 followers/ })).toHaveAttribute("aria-checked", "true");
    await options.getByRole("radio", { name: /^Everyone/ }).click();
    const confirm = page.getByRole("dialog", { name: "Post to Everyone?" });
    await expect(confirm).toContainText("Anyone on Valid can see your posts and stories");
    await confirm.getByRole("button", { name: "Post to Everyone" }).click();
    await expect(page.getByRole("button", { name: "Who can see this, Everyone" })).toBeVisible();
    await page.getByRole("button", { name: "Post to everyone" }).click();
    // The recorder closes; the pill shows the post going out, then where it went.
    await expect(page.locator("[data-fy-step]")).toHaveCount(0);
    await expect(page.locator(".fy-post-status")).toContainText(/Posting…|Posted to For You/);
    await expect(page.locator(".fy-post-status")).toContainText("Posted to For You", { timeout: 15_000 });
    const state = await demo(page);
    expect(state.posts).toEqual([expect.objectContaining({ kind: "carousel", media: 3, caption: "Golden hour #skatepark with @mia_b #fyp", audience: "everyone", comments_from: "off" })]);
    // JPEG only, from a canvas, one upload per photo, in order.
    expect(state.uploads).toHaveLength(3);
    expect(state.uploads.every((upload) => upload.jpeg && upload.type === "image/jpeg" && upload.contentType === "image/jpeg")).toBe(true);
    const create = state.requests.find((request) => request.method === "POST" && request.path.endsWith("/posts"));
    expect(create.body).toMatchObject({ kind: "carousel", text_overlays: [], audience: "everyone" });
    expect(create.body.media_asset_ids).toHaveLength(3);
    const reserves = state.requests.filter((request) => request.path.endsWith("/media-uploads"));
    expect(reserves.every((request) => request.body.content_type === "image/jpeg" && request.body.client_request_id)).toBe(true);
    // Recent tags come back first next time.
    await expect.poll(() => page.evaluate(() => Object.keys(localStorage).filter((key) => key.startsWith("valid:forYou.recentTags.")).length)).toBe(1);
    // The pill goes after a moment.
    await expect(page.locator(".fy-post-status")).toHaveCount(0, { timeout: 8000 });
});

test("Back from the post step keeps the photos and the caption", async ({ page }) => {
    await openForYou(page);
    await toPostStep(page, 2);
    await writeCaption(page, "hello");
    await page.getByRole("button", { name: "Back", exact: true }).click();
    await expect(page.locator("[data-fy-car-tile]")).toHaveCount(2);
    await page.getByRole("button", { name: "Next", exact: true }).click();
    await expect(page.locator("[data-fy-step-caption]")).toHaveAttribute("aria-label", "Caption, hello");
});

test("the daily limit holds the post with the reset time; Discard behind ×", async ({ page }) => {
    await openForYou(page, "&fypost=limit");
    await toPostStep(page, 1);
    await writeCaption(page, "x");
    await page.getByRole("button", { name: "Post to followers" }).click();
    const pill = page.locator(".fy-post-status");
    await expect(pill).toContainText("You've hit today's post limit", { timeout: 15_000 });
    await expect(pill).toContainText(/Your post is saved\. You can post again (tomorrow )?at /);
    await expect(pill.getByRole("img", { name: "Waiting for the daily limit" })).toBeVisible();
    await expect(pill.getByRole("button", { name: "Retry", exact: true })).toBeVisible();
    await pill.getByRole("button", { name: "Discard or retry" }).click();
    const sheet = page.getByRole("dialog", { name: "You've hit today's post limit" });
    await sheet.getByRole("button", { name: "Discard" }).click();
    await expect(pill).toHaveCount(0);
    expect((await page.evaluate(() => window.__validForYouPost.debug())).jobs).toEqual([]);
});

test("a refusal the server keeps drops the post with the iPhone's note", async ({ page }) => {
    await openForYou(page, "&fypost=refuse");
    await toPostStep(page, 1);
    await writeCaption(page, "x");
    await page.getByRole("button", { name: "Post to followers" }).click();
    await expect(page.locator(".fy-post-status")).toContainText("This profile can't post to that audience, so it wasn't posted.", { timeout: 15_000 });
});

test("a server that narrows the audience says where the post went", async ({ page }) => {
    await openForYou(page, "&fypost=narrow");
    await toPostStep(page, 1);
    await writeCaption(page, "x");
    await page.getByRole("button", { name: "Who can see this, Followers" }).click();
    await page.getByRole("dialog", { name: "Who can see this" }).getByRole("radio", { name: /^Only me/ }).click();
    await page.getByRole("button", { name: "Post to only me" }).click();
    await expect(page.locator(".fy-post-status")).toContainText("Posted to Followers", { timeout: 15_000 });
});

test("a 503 is retried while Posting… stays up; the post goes once", async ({ page }) => {
    await openForYou(page, "&fypost=flaky&fypostfast=1");
    await toPostStep(page, 1);
    await writeCaption(page, "x");
    await page.getByRole("button", { name: "Post to followers" }).click();
    await expect(page.locator(".fy-post-status")).toContainText("Posted to For You", { timeout: 15_000 });
    const state = await demo(page);
    expect(state.posts).toHaveLength(1);
    const creates = state.requests.filter((request) => request.method === "POST" && request.path.endsWith("/posts"));
    expect(creates).toHaveLength(2);
    expect(creates[0].body.post_id).toBe(creates[1].body.post_id);
    // The photo went up once: the retry reused its finished upload.
    expect(state.uploads).toHaveLength(1);
});

test("an upload that can't reach storage: Couldn't post with Retry; a reload resumes it and posts", async ({ page }) => {
    await openForYou(page, "&fypost=putfail&fypostfast=1");
    await toPostStep(page, 2);
    await writeCaption(page, "kept");
    await page.getByRole("button", { name: "Post to followers" }).click();
    const pill = page.locator(".fy-post-status");
    await expect(pill).toContainText("Couldn't post", { timeout: 20_000 });
    await expect(pill.getByRole("button", { name: "Retry", exact: true })).toBeVisible();
    // Kept in this browser: a reload (the network back) posts it.
    await openForYou(page, "&fypostfast=1");
    await expect(page.locator(".fy-post-status")).toContainText("Posted to For You", { timeout: 20_000 });
    const state = await demo(page);
    expect(state.posts).toEqual([expect.objectContaining({ caption: "kept", media: 2 })]);
});

test("no For You profile yet: + opens setup first, as the iPhone's gate; Not now opens nothing", async ({ page }) => {
    await page.goto("/app/?demo=1&signin=1&recap=off&tab=feed&foryou=noprofile");
    const dialog = page.locator("#signInDialog[open]");
    await page.waitForTimeout(300);
    await ((await dialog.count()) ? dialog : page).getByRole("button", { name: /^sign in$/i }).first().click();
    await expect(plus(page)).toBeVisible({ timeout: 20_000 });
    await plus(page).click();
    const setup = page.locator("dialog[data-for-you-setup][open]");
    await expect(setup).toBeVisible();
    await setup.getByRole("button", { name: "Not now" }).click();
    await expect(setup).toHaveCount(0);
    await expect(page.getByRole("dialog", { name: "Post to For You" })).toHaveCount(0);
});

test("a private profile: Everyone asks to make it public first", async ({ page }) => {
    await openForYou(page, "&fypost=private");
    await toPostStep(page, 1);
    await page.getByRole("button", { name: "Who can see this, Followers" }).click();
    await page.getByRole("dialog", { name: "Who can see this" }).getByRole("radio", { name: /^Everyone/ }).click();
    const ask = page.getByRole("dialog", { name: "Make @skatebird public?" });
    await expect(ask).toContainText("Posting to Everyone makes @skatebird public and approves waiting follow requests. Anyone can see it, its posts and who follows it.");
    await ask.getByRole("button", { name: "Make public" }).click();
    await expect(page.getByRole("button", { name: "Who can see this, Everyone" })).toBeVisible();
    const put = (await demo(page)).requests.find((request) => request.method === "PUT" && /posting-identities\/[^/]+$/.test(request.path));
    expect(put.body).toEqual({ is_private: false });
});

test("nobody follows the profile: Followers says so and offers Everyone; a parent lock says why", async ({ page }) => {
    await openForYou(page, "&fypost=nofollowers,lock");
    await toPostStep(page, 1);
    await page.getByRole("button", { name: "Who can see this, Followers" }).click();
    const options = page.getByRole("dialog", { name: "Who can see this" });
    await expect(options.getByRole("radio", { name: /Followers Only you for now/ })).toBeVisible();
    await expect(options).toContainText("No one follows @skatebird yet, so no one will see this yet.");
    await expect(options).toContainText("A parent setting keeps this to followers.");
    await expect(options.getByRole("radio")).toHaveCount(2);
});

test("Posting as: another profile for this post only, with its own comment default", async ({ page }) => {
    await openForYou(page, "&fypost=many");
    await toPostStep(page, 1);
    await page.getByRole("button", { name: /^Posting as, @skatebird/ }).click();
    const picker = page.getByRole("dialog", { name: "Posting as" });
    await expect(picker).toContainText("Choose which For You profile this post goes out as. Your polls and friends stay on your main profile.");
    await picker.getByRole("button", { name: /@nightshots/ }).click();
    await expect(page.locator("[data-fy-step-handle]")).toHaveText("@nightshots");
    await expect(page.getByRole("button", { name: "Who can comment, Friends and followers" })).toBeVisible();
    await writeCaption(page, "night");
    await page.getByRole("button", { name: "Post to followers" }).click();
    await expect(page.locator(".fy-post-status")).toContainText("Posted to For You", { timeout: 15_000 });
    const state = await demo(page);
    expect(state.posts[0].identity).toBe("d4000000-0000-4000-8000-000000000002");
    // Picking a profile here never changes the account's selection.
    expect(state.requests.some((request) => request.method === "PUT" && request.path.endsWith("/for-you-profile-selection"))).toBe(false);
});

test("sign-out discards the account's kept posts, on disk too", async ({ page }) => {
    await openForYou(page, "&fypost=limit");
    await toPostStep(page, 1);
    await writeCaption(page, "x");
    await page.getByRole("button", { name: "Post to followers" }).click();
    await expect(page.locator(".fy-post-status")).toContainText("You've hit today's post limit", { timeout: 15_000 });
    await page.getByRole("button", { name: "Profile", exact: true }).click();
    await page.locator("[data-profile-settings]").click();
    await page.locator("#profileSignOutButton").click();
    const warning = page.getByRole("dialog", { name: "Don't Lose Your Account" });
    const unsent = page.getByRole("dialog", { name: "Sign out?" });
    await expect(warning.or(unsent)).toBeVisible();
    if (await warning.count()) await warning.getByRole("button", { name: "Sign Out Anyway" }).click();
    await expect(unsent.getByRole("listitem").filter({ hasText: "1 post to For You didn't send" })).toBeVisible();
    await unsent.getByRole("button", { name: "Sign out anyway", exact: true }).click();
    await expect(page.locator(".fy-post-status")).toHaveCount(0, { timeout: 10_000 });
    // Sign-out ends on the sign-in page; the database is gone by then.
    await page.waitForURL(/signin=1/, { timeout: 15_000 });
    await page.waitForLoadState("load");
    await expect.poll(() => page.evaluate(() => new Promise((resolve) => {
        const open = indexedDB.open("valid-for-you-posts");
        // A database that sign-out deleted opens again empty, with no store.
        open.onupgradeneeded = () => open.result.createObjectStore("jobs", { keyPath: "id" });
        open.onsuccess = () => {
            const request = open.result.transaction("jobs", "readonly").objectStore("jobs").count();
            request.onsuccess = () => { open.result.close(); resolve(request.result); };
        };
        open.onerror = () => resolve(-1);
    }))).toBe(0);
});

test("another account's waiting post on this browser is never shown or sent, and is removed", async ({ page }) => {
    await openForYou(page);
    await page.evaluate(() => new Promise((resolve) => {
        const open = indexedDB.open("valid-for-you-posts");
        open.onupgradeneeded = () => open.result.createObjectStore("jobs", { keyPath: "id" });
        open.onsuccess = () => {
            const tx = open.result.transaction("jobs", "readwrite");
            tx.objectStore("jobs").put({ id: "11111111-1111-4111-8111-111111111111", userId: "someone-else", identityId: "x", kind: "carousel", media: [], body: {}, state: "failed", createdAt: 1 });
            tx.oncomplete = () => { open.result.close(); resolve(); };
        };
    }));
    await openForYou(page);
    await page.waitForTimeout(800);
    await expect(page.locator(".fy-post-status")).toHaveCount(0);
    await expect.poll(() => page.evaluate(() => new Promise((resolve) => {
        const open = indexedDB.open("valid-for-you-posts");
        open.onsuccess = () => {
            const request = open.result.transaction("jobs", "readonly").objectStore("jobs").count();
            request.onsuccess = () => { open.result.close(); resolve(request.result); };
        };
    }))).toBe(0);
    const state = await demo(page);
    expect(state?.requests.some((request) => request.path.includes("/posts")) ?? false).toBe(false);
});

test("openPostFlow from another feature: an unknown entry opens the recorder, and it resolves when the screen closes", async ({ page }) => {
    await openForYou(page);
    await expect(plus(page)).toBeVisible();
    await waitForPostingBridge(page);
    const cancelled = page.evaluate(() => window.__validForYouPost.open({ kind: "something-new" }));
    await expect(page.getByRole("button", { name: "Upload photos or videos" })).toBeVisible();
    await page.getByRole("dialog", { name: "Post to For You" }).getByRole("button", { name: "Close" }).click();
    expect(await cancelled).toEqual({ posted: false });
    // The app's Back step for the closed screen lands first (as a person's next tap would).
    await expect.poll(() => page.evaluate(() => location.hash.includes("forYouPostScreen"))).toBe(false);
    await page.waitForTimeout(300);
    const posted = page.evaluate(() => window.__validForYouPost.open(null));
    await page.locator("[data-fy-rec-file]").setInputFiles(photos(1));
    await expect(page.locator("[data-fy-car-tile]")).toHaveCount(1, { timeout: 15_000 });
    await page.getByRole("button", { name: "Next", exact: true }).click();
    await writeCaption(page, "x");
    await page.locator("[data-fy-step-post]").click();
    expect(await posted).toEqual({ posted: true });
    // Reply with video waits for the server's conversion.
    expect(await page.evaluate(() => window.__validForYouPost.canReply())).toBe(false);
});

test("log out while Posting…: the post stops, the database is gone and stays gone; the next sign-in sees nothing of it", async ({ page }) => {
    await openForYou(page, "&fypost=slowput");
    await toPostStep(page, 2);
    await writeCaption(page, "mine");
    await page.locator("[data-fy-step-post]").click();
    await expect(page.locator(".fy-post-status")).toContainText("Posting…");
    await page.getByRole("button", { name: "Profile", exact: true }).click();
    await page.locator("[data-profile-settings]").click();
    await page.locator("#profileSignOutButton").click();
    const warning = page.getByRole("dialog", { name: "Don't Lose Your Account" });
    const unsent = page.getByRole("dialog", { name: "Sign out?" });
    await expect(warning.or(unsent)).toBeVisible();
    if (await warning.count()) await warning.getByRole("button", { name: "Sign Out Anyway" }).click();
    // Everything left is still going out: Wait, and no Try again.
    await expect(unsent.getByRole("listitem").filter({ hasText: "1 post to For You still sending" })).toBeVisible();
    await expect(unsent.getByRole("button", { name: "Wait", exact: true })).toBeVisible();
    await expect(unsent.getByRole("button", { name: "Try again" })).toHaveCount(0);
    await unsent.getByRole("button", { name: "Sign out anyway", exact: true }).click();
    await page.waitForURL(/signin=1/, { timeout: 15_000 });
    await page.waitForLoadState("load");
    // Long enough for the slow upload to have finished and tried to write itself back.
    await page.waitForTimeout(5000);
    expect(await page.evaluate(async () => (await indexedDB.databases()).some((database) => database.name === "valid-for-you-posts"))).toBe(false);
    await openForYou(page);
    await page.waitForTimeout(1000);
    await expect(page.locator(".fy-post-status")).toHaveCount(0);
    expect(await page.evaluate(() => window.__validForYouPost.debug().jobs)).toEqual([]);
});

// ---- Slice 2: a video from the library, on the direct path ------------------------------
const POST_FIXTURES = path.join(FIXTURES, "post");

async function pickVideo(page, file, query = "") {
    await openForYou(page, query);
    await plus(page).click();
    await page.locator("[data-fy-rec-file]").setInputFiles(path.join(POST_FIXTURES, file));
}

test("a plain MP4 from the library: the post step plays it, Cover picks the frame, Post sends the video and its poster", async ({ page }) => {
    await pickVideo(page, "portrait.mp4");
    await expect(page.locator("[data-fy-step] video.fy-step-video")).toBeVisible({ timeout: 15_000 });
    await expect(page.getByRole("button", { name: "Cover", exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Cover", exact: true }).click();
    await expect(page.getByText("Drag to pick the frame for your profile grid, tag pages and shares.")).toBeVisible();
    const strip = page.getByRole("slider", { name: "Cover frame" });
    await strip.focus();
    await page.keyboard.press("ArrowRight");
    await page.keyboard.press("ArrowRight");
    await expect.poll(async () => Number(await strip.getAttribute("aria-valuenow"))).toBeGreaterThan(1);
    await page.getByRole("button", { name: "Done", exact: true }).click();
    await writeCaption(page, "clip");
    await page.getByRole("button", { name: "Post to followers" }).click();
    await expect(page.locator(".fy-post-status")).toContainText("Posted to For You", { timeout: 20_000 });
    const state = await demo(page);
    const reserve = state.requests.find((request) => request.path.endsWith("/media-uploads"));
    expect(reserve.body).toMatchObject({ content_type: "video/mp4", duration_ms: expect.any(Number) });
    expect(reserve.body.duration_ms).toBeGreaterThan(2500);
    expect(reserve.body.thumbnail_size_bytes).toBeGreaterThan(0);
    expect(state.uploads.map((upload) => [upload.thumbnail, upload.contentType])).toEqual([[false, "video/mp4"], [true, "image/jpeg"]]);
    expect(state.uploads[1].jpeg).toBe(true);
    expect(state.posts).toEqual([expect.objectContaining({ kind: "video", media: 1, caption: "clip" })]);
});

test("with the server's conversion off, a fragmented MP4 or a WebM is refused before anything is sent", async ({ page }) => {
    for (const file of ["fragmented.mp4", "clip.webm"]) {
        await pickVideo(page, file);
        await expect(page.locator("[data-fy-rec-message]")).toHaveText("This upload couldn't be processed. Choose the media again.", { timeout: 15_000 });
        const state = await demo(page);
        expect((state?.requests || []).some((request) => request.path.includes("/media-uploads"))).toBe(false);
    }
});

test("a plain MP4 over the post length is refused with the iPhone's line", async ({ page }) => {
    await pickVideo(page, "long.mp4");
    await expect(page.locator("[data-fy-rec-message]")).toHaveText("This video is too long to post. Trim it and try again.", { timeout: 15_000 });
});

test("photos and a video picked together: the iPhone's question, and a video post", async ({ page }) => {
    await openForYou(page);
    await plus(page).click();
    await page.locator("[data-fy-rec-file]").setInputFiles([...photos(2), path.join(POST_FIXTURES, "portrait.mp4")]);
    const sheet = page.getByRole("dialog", { name: "Post photos or a video?" });
    await expect(sheet).toContainText("A post is one or the other. The carousel uses only your photos; the video, only your videos.");
    await sheet.getByRole("button", { name: "Post as a video" }).click();
    await expect(page.locator("[data-fy-step] video.fy-step-video")).toBeVisible({ timeout: 15_000 });
    await page.getByRole("button", { name: "Back", exact: true }).click();
    await page.locator("[data-fy-rec-file]").setInputFiles([...photos(2), path.join(POST_FIXTURES, "portrait.mp4")]);
    await page.getByRole("dialog", { name: "Post photos or a video?" }).getByRole("button", { name: "Post as a photo carousel" }).click();
    await expect(page.locator("[data-fy-car-tile]")).toHaveCount(2, { timeout: 15_000 });
});

test("a video's Everyone adds the iPhone's reshare line", async ({ page }) => {
    await pickVideo(page, "portrait.mp4");
    await expect(page.locator("[data-fy-step] video.fy-step-video")).toBeVisible({ timeout: 15_000 });
    await page.getByRole("button", { name: "Who can see this, Followers" }).click();
    await page.getByRole("dialog", { name: "Who can see this" }).getByRole("radio", { name: /^Everyone/ }).click();
    await expect(page.getByRole("dialog", { name: "Post to Everyone?" })).toContainText("People can save and reshare this video, even after you delete it.");
});

test("a post that can't be kept on the device (storage full) isn't started, with the iPhone's line", async ({ page }) => {
    await openForYou(page);
    await toPostStep(page, 1);
    await writeCaption(page, "x");
    await page.evaluate(() => {
        const put = IDBObjectStore.prototype.put;
        IDBObjectStore.prototype.put = function () { throw new DOMException("full", "QuotaExceededError"); };
        window.__restorePut = () => { IDBObjectStore.prototype.put = put; };
    });
    await page.locator("[data-fy-step-post]").click();
    await expect(page.locator("[data-fy-step-message]")).toHaveText("Your post couldn't be saved on this phone. Free up some space and try again.");
    await expect(page.locator(".fy-post-status")).toHaveCount(0);
    expect((await page.evaluate(() => window.__validForYouPost.debug())).jobs).toEqual([]);
});

// ---- Slice 3: recording, and every other video through the server's conversion ----------

/** A library video opens the clip editor first, as on the iPhone; Next goes on to the post step. */
async function nextFromClips(page) {
    await expect(page.locator("[data-fy-ed-clip]")).toHaveCount(1, { timeout: 15_000 });
    await page.locator("[data-fy-ed-next]").click();
    await expect(page.locator("[data-fy-step] video.fy-step-video")).toBeVisible({ timeout: 15_000 });
}

async function openWithIngest(page, query = "&fypost=ingest", { long = false } = {}) {
    await page.goto(`/app/?demo=1&signin=1&recap=off&tab=feed&foryou=1${query}`);
    await page.evaluate(async ({ demoModule, extra }) => {
        const { DemoAPI } = await import(demoModule);
        const getConfig = DemoAPI.prototype.getConfig;
        DemoAPI.prototype.getConfig = async function (...args) { return Object.assign(await getConfig.apply(this, args), extra); };
    }, { demoModule: modulePath("demo-api.js"), extra: { enable_web_media_ingest: true, ...(long ? { for_you_long_video_enabled: true } : {}) } });
    const dialog = page.locator("#signInDialog[open]");
    await page.waitForTimeout(300);
    await ((await dialog.count()) ? dialog : page).getByRole("button", { name: /^sign in$/i }).first().click();
    await expect(page.locator(".fy-page").first()).toBeVisible({ timeout: 20_000 });
}

test("recording: the primer, a take, Next; the recording goes through the server's conversion and posts", async ({ page, browserName }) => {
    test.skip(browserName !== "chromium", "fake camera and microphone are Chromium's");
    await openWithIngest(page);
    await plus(page).click();
    const screen = page.getByRole("dialog", { name: "Post to For You" });
    await expect.poll(() => page.locator("[data-fy-rec-preview]").evaluate((video) => video.readyState >= 2)).toBe(true);
    await expect(screen.getByRole("radio", { name: "60s" })).toHaveAttribute("aria-checked", "true");
    await expect(screen.getByRole("radio", { name: "15s" })).toBeVisible();
    await expect(screen.getByRole("radio", { name: "3m" })).toHaveCount(0);
    const shutter = screen.getByRole("button", { name: "Record" });
    await shutter.click();
    const primer = page.getByRole("dialog", { name: "Sound for your videos" });
    if (await primer.count()) await primer.getByRole("button", { name: "Continue" }).click();
    await expect(screen.getByRole("button", { name: "Stop recording" })).toBeVisible({ timeout: 10_000 });
    await page.waitForTimeout(1600);
    await screen.getByRole("button", { name: "Stop recording" }).click();
    await expect(screen.getByRole("button", { name: "Next" })).toBeVisible();
    await expect(screen.getByRole("button", { name: "Upload photos or videos" })).toBeHidden();
    await screen.getByRole("button", { name: "Next" }).click();
    await expect(page.locator("[data-fy-step] video.fy-step-video")).toBeVisible({ timeout: 15_000 });
    await expect(page.locator("[data-fy-step] video.fy-step-video")).toHaveCSS("object-fit", "contain");
    // The server makes the poster from the converted video: no Cover here.
    await expect(page.locator("[data-fy-step-cover]")).toHaveCount(0);
    await writeCaption(page, "rec");
    await page.locator("[data-fy-step-post]").click();
    await expect(page.locator(".fy-post-status")).toContainText("Posted to For You", { timeout: 20_000 });
    const state = await demo(page);
    const create = state.requests.find((request) => request.path.endsWith("/media-ingests") && request.method === "POST");
    expect(create.body).toMatchObject({ purpose: "profile_post", identity_id: "d4000000-0000-4000-8000-000000000001", content_type: expect.stringMatching(/^video\/(webm|mp4)$/) });
    expect(create.body.duration_ms).toBeGreaterThan(1000);
    expect(state.ingests).toEqual([expect.objectContaining({ state: "ready" })]);
    expect(state.posts).toEqual([expect.objectContaining({ kind: "video", caption: "rec" })]);
});

test("the microphone refused: the iPhone's sheet, Record without sound, and the shutter's badge", async ({ page, browserName }) => {
    test.skip(browserName !== "chromium", "fake camera is Chromium's");
    await page.addInitScript(() => {
        const original = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
        navigator.mediaDevices.getUserMedia = (constraints) => (constraints?.audio ? Promise.reject(Object.assign(new Error("denied"), { name: "NotAllowedError" })) : original(constraints));
    });
    await openWithIngest(page);
    await plus(page).click();
    const screen = page.getByRole("dialog", { name: "Post to For You" });
    await expect.poll(() => page.locator("[data-fy-rec-preview]").evaluate((video) => video.readyState >= 2)).toBe(true);
    await screen.getByRole("button", { name: "Record" }).click();
    const primer = page.getByRole("dialog", { name: "Sound for your videos" });
    if (await primer.count()) await primer.getByRole("button", { name: "Continue" }).click();
    const off = page.getByRole("dialog", { name: "Your microphone is off" });
    await expect(off).toContainText("Videos won't have sound.");
    await off.getByRole("button", { name: "Record without sound" }).click();
    await expect(screen.getByRole("button", { name: "Stop recording" })).toBeVisible({ timeout: 10_000 });
    await expect(page.locator("[data-fy-rec-mic-badge]")).toBeVisible();
});

const micHooks = () => {
    window.__micPerm = "granted";
    window.__audioAsks = 0;
    const original = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
    navigator.mediaDevices.getUserMedia = async (constraints) => {
        const stream = await original(constraints);
        if (constraints?.audio) { window.__audioAsks += 1; window.__micTrack = stream.getAudioTracks()[0]; }
        return stream;
    };
    const query = navigator.permissions.query.bind(navigator.permissions);
    navigator.permissions.query = async (descriptor) => (descriptor?.name === "microphone" ? { state: window.__micPerm } : query(descriptor));
};

async function oneTake(page) {
    const screen = page.getByRole("dialog", { name: "Post to For You" });
    await expect.poll(() => page.locator("[data-fy-rec-preview]").evaluate((video) => video.readyState >= 2)).toBe(true);
    await screen.getByRole("button", { name: "Record" }).click();
    await expect(screen.getByRole("button", { name: "Stop recording" })).toBeVisible({ timeout: 10_000 });
    await page.waitForTimeout(1200);
    return screen;
}

for (const [label, permissionAfter, title, button] of [
    ["access still on", "granted", "Your microphone turned off", "Retry microphone"],
    ["access turned off", "denied", "Your microphone turned off", "Record without sound"],
]) {
    test(`the microphone lost mid-take (${label}): the recording stops unsaved, with the camera's sheet`, async ({ page, browserName }) => {
        test.skip(browserName !== "chromium", "fake camera and microphone are Chromium's");
        await page.addInitScript(micHooks);
        await openWithIngest(page);
        await plus(page).click();
        const screen = await oneTake(page);
        await page.evaluate((state) => { window.__micPerm = state; window.__micTrack.dispatchEvent(new Event("ended")); }, permissionAfter);
        const sheet = page.getByRole("dialog", { name: title });
        await expect(sheet).toContainText("Recording stopped so the video wouldn't be missing sound. It wasn't saved.");
        await expect(sheet.getByRole("button", { name: button })).toBeVisible();
        if (permissionAfter === "denied") await expect(sheet.getByRole("button", { name: "Retry microphone" })).toHaveCount(0);
        await page.keyboard.press("Escape");
        // Nothing kept: no Next, Upload is back, nothing recording.
        await expect(screen.getByRole("button", { name: "Next" })).toBeHidden();
        await expect(screen.getByRole("button", { name: "Upload photos or videos" })).toBeVisible();
        await expect(screen.getByRole("button", { name: "Record" })).toBeVisible();
    });
}

async function readyCamera(page, browserName) {
    test.skip(browserName !== "chromium", "fake camera and microphone are Chromium's");
    await page.addInitScript(micHooks);
    await openWithIngest(page);
    await plus(page).click();
    await expect.poll(() => page.locator("[data-fy-rec-preview]").evaluate(video => video.readyState >= 2)).toBe(true);
}

async function cameraHidden(page, hidden) {
    await page.evaluate(value => {
        Object.defineProperty(document, "hidden", { configurable: true, value });
        document.dispatchEvent(new Event("visibilitychange"));
    }, hidden);
}

for (const exit of ["Close", "background and reopen"]) {
    test("a late microphone grant is released after " + exit, async ({ page, browserName }) => {
        await readyCamera(page, browserName);
        await page.evaluate(() => {
            const getMedia = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
            navigator.mediaDevices.getUserMedia = async constraints => {
                const result = await getMedia(constraints);
                if (constraints.audio) await new Promise(resolve => { window.finishGrant = resolve; });
                return result;
            };
        });
        await page.locator("[data-fy-rec-shutter]").click();
        await page.waitForFunction(() => window.finishGrant !== undefined);
        if (exit === "Close") {
            await page.locator("[data-fy-rec-close]").click();
            await expect(page.locator("[data-fy-rec]")).toHaveCount(0);
        } else {
            await cameraHidden(page, true);
            await cameraHidden(page, false);
            await expect.poll(() => page.locator("[data-fy-rec-preview]").evaluate(video => video.readyState >= 2)).toBe(true);
        }
        await page.evaluate(() => window.finishGrant());
        await expect.poll(() => page.evaluate(() => window.__micTrack.readyState), { timeout: 1500 }).toBe("ended");
        await expect(page.locator(".fy-rec.is-recording")).toHaveCount(0);
        if (exit !== "Close") await expect(page.locator("[data-fy-rec-flip]")).toBeEnabled({ timeout: 1000 });
    });
}

test("background while the audio context starts releases the unfinished capture", async ({ page, browserName }) => {
    await readyCamera(page, browserName);
    await page.evaluate(() => {
        const capture = HTMLCanvasElement.prototype.captureStream;
        HTMLCanvasElement.prototype.captureStream = function (...args) {
            return (window.pendingCapture = capture.apply(this, args));
        };
        AudioContext.prototype.resume = () => new Promise(resolve => { window.resumeAudio = resolve; });
    });
    await page.locator("[data-fy-rec-shutter]").click();
    await page.waitForFunction(() => window.resumeAudio !== undefined);
    await cameraHidden(page, true);
    await page.evaluate(() => window.resumeAudio());
    expect(await page.evaluate(() => [window.__micTrack, ...window.pendingCapture.getTracks()].every(t => t.readyState === "ended"))).toBe(true);
    await expect(page.locator(".fy-rec.is-recording")).toHaveCount(0);
});

test("background cancels a pending For You countdown", async ({ page, browserName }) => {
    await readyCamera(page, browserName);
    await page.locator("[data-fy-rec-timer]").click();
    await page.locator("[data-fy-rec-shutter]").click();
    const countdown = page.locator("[data-fy-rec-countdown]");
    await expect(countdown).toBeVisible();
    await cameraHidden(page, true);
    await expect(countdown).toBeHidden({ timeout: 1000 });
    expect(await page.evaluate(() => window.__audioAsks)).toBe(0);
});

test("recorder setup failure releases both microphone and capture before retry", async ({ page, browserName }) => {
    await readyCamera(page, browserName);
    await page.evaluate(() => {
        const Native = window.MediaRecorder;
        window.MediaRecorder = class extends Native {
            constructor(stream) {
                window.failedCapture = stream;
                window.MediaRecorder = Native;
                throw new Error("Unavailable encoder");
            }
        };
    });
    await page.locator("[data-fy-rec-shutter]").click();
    await expect(page.locator("[data-fy-rec-retry]")).toBeVisible();
    expect(await page.evaluate(() => [window.__micTrack, ...window.failedCapture.getTracks()].every(t => t.readyState === "ended"))).toBe(true);
    await page.locator("[data-fy-rec-retry]").click();
    await oneTake(page);
});

test("Flip between takes keeps both segments in the same recording", async ({ page, browserName }) => {
    await readyCamera(page, browserName);
    const screen = await oneTake(page);
    await screen.getByRole("button", { name: "Stop recording" }).click();
    const flip = page.locator("[data-fy-rec-flip]");
    await expect(flip).toBeEnabled({ timeout: 1200 });
    await page.evaluate(() => {
        const getMedia = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
        navigator.mediaDevices.getUserMedia = async constraints => {
            if (constraints.video) await new Promise(resolve => { window.finishFlip = resolve; });
            return getMedia(constraints);
        };
    });
    await flip.click();
    await page.waitForFunction(() => window.finishFlip !== undefined);
    await expect(page.locator("[data-fy-rec-shutter]")).toBeDisabled({ timeout: 1000 });
    await page.evaluate(() => window.finishFlip());
    await expect(page.locator("[data-fy-rec-preview]")).not.toHaveClass(/is-mirrored/);
    await oneTake(page);
    await screen.getByRole("button", { name: "Stop recording" }).click();
    await expect(page.locator("[data-fy-rec-tick]")).toHaveCount(2);
    await screen.getByRole("button", { name: "Next" }).click();
    await expect(page.locator("[data-fy-step] video.fy-step-video")).toBeVisible({ timeout: 15_000 });
});

test("hidden mid-recording: the microphone is let go, and the next take asks for it again without the primer", async ({ page, browserName }) => {
    test.skip(browserName !== "chromium", "fake camera and microphone are Chromium's");
    await page.addInitScript(micHooks);
    await openWithIngest(page);
    await plus(page).click();
    const screen = await oneTake(page);
    await screen.getByRole("button", { name: "Stop recording" }).click();
    expect(await page.evaluate(() => window.__micTrack.readyState)).toBe("live");
    await page.evaluate(() => {
        Object.defineProperty(document, "hidden", { configurable: true, get: () => true });
        document.dispatchEvent(new Event("visibilitychange"));
    });
    expect(await page.evaluate(() => window.__micTrack.readyState)).toBe("ended");
    await page.evaluate(() => {
        Object.defineProperty(document, "hidden", { configurable: true, get: () => false });
        document.dispatchEvent(new Event("visibilitychange"));
    });
    await expect.poll(() => page.locator("[data-fy-rec-preview]").evaluate((video) => video.readyState >= 2)).toBe(true);
    await screen.getByRole("button", { name: "Record" }).click();
    await expect(screen.getByRole("button", { name: "Stop recording" })).toBeVisible({ timeout: 10_000 });
    await expect(page.getByRole("dialog", { name: "Sound for your videos" })).toHaveCount(0);
    expect(await page.evaluate(() => window.__audioAsks)).toBe(2);
    await page.waitForTimeout(800);
    await screen.getByRole("button", { name: "Stop recording" }).click();
    // Both takes are one recording.
    await screen.getByRole("button", { name: "Next" }).click();
    await expect(page.locator("[data-fy-step] video.fy-step-video")).toBeVisible({ timeout: 15_000 });
});

test("a WebM from the library goes through the conversion when the server offers it", async ({ page }) => {
    await openWithIngest(page, "&fypost=ingest,nosounds");
    await plus(page).click();
    await page.locator("[data-fy-rec-file]").setInputFiles(path.join(POST_FIXTURES, "clip.webm"));
    await nextFromClips(page);
    await writeCaption(page, "webm");
    await page.locator("[data-fy-step-post]").click();
    await expect(page.locator(".fy-post-status")).toContainText("Posted to For You", { timeout: 20_000 });
    const state = await demo(page);
    expect(state.uploads).toEqual([expect.objectContaining({ contentType: "video/webm" })]);
    // The server's caps are kept for this account and the long-video state only.
    const keys = await page.evaluate(() => Object.keys(localStorage).filter((key) => key.startsWith("valid:forYou.postIngestCaps.")));
    expect(keys).toEqual([expect.stringMatching(/^valid:forYou\.postIngestCaps\.[^.]+\.short$/)]);
});

test("a conversion that fails drops the post with the iPhone's line", async ({ page }) => {
    await openWithIngest(page, "&fypost=ingest,ingestfail,nosounds");
    await plus(page).click();
    await page.locator("[data-fy-rec-file]").setInputFiles(path.join(POST_FIXTURES, "fragmented.mp4"));
    await nextFromClips(page);
    await writeCaption(page, "x");
    await page.locator("[data-fy-step-post]").click();
    await expect(page.locator(".fy-post-status")).toContainText("This upload couldn't be processed. Choose the media again.", { timeout: 20_000 });
});

test("a server without the conversion: Couldn't post, then no shutter and the old refusal", async ({ page }) => {
    await openWithIngest(page, "&fypost=ingestoff,nosounds");
    await plus(page).click();
    const dialog = page.getByRole("dialog", { name: "Post to For You" });
    await expect(dialog.getByRole("button", { name: "Upload photos or videos" })).toBeVisible();
    const record = dialog.getByRole("button", { name: "Record" });
    if (await page.evaluate(() => typeof MediaRecorder !== "undefined")) await expect(record).toBeVisible();
    else await expect(record).toHaveCount(0);
    await page.locator("[data-fy-rec-file]").setInputFiles(path.join(POST_FIXTURES, "clip.webm"));
    await nextFromClips(page);
    await writeCaption(page, "x");
    await page.locator("[data-fy-step-post]").click();
    await expect(page.locator(".fy-post-status")).toContainText("Couldn't post", { timeout: 20_000 });
    await plus(page).click();
    await expect(page.getByRole("dialog", { name: "Post to For You" }).getByRole("button", { name: "Record" })).toHaveCount(0);
    await page.locator("[data-fy-rec-file]").setInputFiles(path.join(POST_FIXTURES, "clip.webm"));
    await expect(page.locator("[data-fy-rec-message]")).toHaveText("This upload couldn't be processed. Choose the media again.", { timeout: 15_000 });
});

// ---- Drafts -------------------------------------------------------------------------------------
test("Drafts: × Save draft keeps the carousel with its edits; it opens from the recorder's Drafts and leaves once posted", async ({ page }) => {
    await openForYou(page);
    await openCarousel(page, 2);
    await page.getByRole("button", { name: "Crop", exact: true }).click();
    await page.getByRole("button", { name: "Fill", exact: true }).click();
    await page.getByRole("button", { name: "Close" }).click();
    const sheet = page.getByRole("dialog", { name: "Save this carousel?" });
    await expect(sheet).toContainText("Drafts stay on this phone. Find them on your For You profile and in the camera.");
    await sheet.getByRole("button", { name: "Save draft" }).click();
    const drafts = page.getByRole("button", { name: "Drafts: 1" });
    await expect(drafts).toBeVisible();
    await drafts.click();
    const list = page.getByRole("dialog", { name: "Drafts" });
    await expect(list).toContainText("Only you can see your drafts. They're kept on this phone and removed when you sign out.");
    await list.getByRole("button", { name: /^Photo draft, 2 photos, saved / }).click();
    await expect(page.locator("[data-fy-car-tile]")).toHaveCount(2, { timeout: 15_000 });
    await page.getByRole("button", { name: "Crop", exact: true }).click();
    await expect(page.getByRole("button", { name: "Fill", exact: true })).toHaveAttribute("aria-pressed", "true");
    // From a draft, × offers Delete draft.
    await page.getByRole("button", { name: "Close" }).click();
    await expect(page.getByRole("dialog", { name: "Save this carousel?" }).getByRole("button", { name: "Delete draft" })).toBeVisible();
    await page.getByRole("dialog", { name: "Save this carousel?" }).getByRole("button", { name: "Keep editing" }).click();
    await page.getByRole("button", { name: "Next", exact: true }).click();
    await writeCaption(page, "from a draft");
    await page.locator("[data-fy-step-post]").click();
    await expect(page.locator(".fy-post-status")).toContainText("Posted to For You", { timeout: 15_000 });
    await plus(page).click();
    await expect(page.getByRole("button", { name: "Upload photos or videos" })).toBeVisible();
    await expect(page.getByRole("button", { name: /^Drafts: / })).toHaveCount(0);
});

test("Drafts: the post step's Save keeps caption and audience and closes; Select and Delete remove drafts", async ({ page }) => {
    await openForYou(page);
    await toPostStep(page, 1);
    await writeCaption(page, "kept #skate");
    await page.getByRole("button", { name: "Save draft" }).click();
    await expect(page.getByRole("dialog", { name: "Post to For You" })).toHaveCount(0);
    await plus(page).click();
    await page.getByRole("button", { name: "Drafts: 1" }).click();
    await page.getByRole("dialog", { name: "Drafts" }).getByRole("button", { name: /^Photo draft, 1 photo, / }).click();
    await page.getByRole("button", { name: "Next", exact: true }).click();
    await expect(page.locator("[data-fy-step-caption]")).toHaveAttribute("aria-label", "Caption, kept #skate");
    await page.getByRole("button", { name: "Save draft" }).click();
    await plus(page).click();
    await page.getByRole("button", { name: "Drafts: 1" }).click();
    const list = page.getByRole("dialog", { name: "Drafts" });
    await list.getByRole("button", { name: "Select" }).click();
    await list.getByRole("button", { name: /^Photo draft/ }).click();
    await list.getByRole("button", { name: "Delete (1)" }).click();
    const ask = page.getByRole("dialog", { name: "Delete this draft?" });
    await expect(ask).toContainText("It's deleted from this phone. This can't be undone.");
    // Failed local deletion keeps the draft visible and retryable.
    await page.evaluate(() => {
        const remove = IDBObjectStore.prototype.delete;
        IDBObjectStore.prototype.delete = function () {
            IDBObjectStore.prototype.delete = remove;
            throw new DOMException("refused", "InvalidStateError");
        };
    });
    await ask.getByRole("button", { name: "Delete draft" }).click();
    await expect(list.getByRole("alert")).toBeVisible();
    await expect(list.getByRole("button", { name: /^Photo draft/ })).toBeVisible();
    await list.getByRole("button", { name: "Delete (1)" }).click();
    await ask.getByRole("button", { name: "Delete draft" }).click();
    await expect(list).toContainText("Posts you save as drafts show up here.");
});

test("Drafts: another account's drafts on this browser are never listed", async ({ page }) => {
    await openForYou(page);
    await page.evaluate(() => new Promise((resolve) => {
        const open = indexedDB.open("valid-for-you-posts");
        open.onsuccess = () => {
            const tx = open.result.transaction("drafts", "readwrite");
            tx.objectStore("drafts").put({ id: "dd", userId: "someone-else", kind: "carousel", updatedAt: Date.now(), photos: [], caption: "theirs" });
            tx.oncomplete = () => { open.result.close(); resolve(); };
        };
    }));
    await plus(page).click();
    await expect(page.getByRole("button", { name: "Upload photos or videos" })).toBeVisible();
    await page.waitForTimeout(500);
    await expect(page.getByRole("button", { name: /^Drafts: / })).toHaveCount(0);
});

test("Drafts: a full queue leaves the original draft intact", async ({ page }) => {
    await openForYou(page);
    await toPostStep(page, 1);
    await writeCaption(page, "keep this draft");
    await page.getByRole("button", { name: "Save draft" }).click();
    await plus(page).click();
    await page.getByRole("button", { name: "Drafts: 1" }).click();
    await page.getByRole("button", { name: /^Photo draft/ }).click();
    await page.getByRole("button", { name: "Next", exact: true }).click();
    await page.evaluate(() => {
        const put = IDBObjectStore.prototype.put;
        IDBObjectStore.prototype.put = function (...args) {
            if (this.name === "jobs") throw new DOMException("full", "QuotaExceededError");
            return put.apply(this, args);
        };
    });
    await page.locator("[data-fy-step-post]").click();
    await expect(page.locator("[data-fy-step-message]")).toContainText("Free up some space");
    expect(await page.evaluate(() => new Promise((resolve, reject) => {
        const open = indexedDB.open("valid-for-you-posts");
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
            const read = open.result.transaction("drafts").objectStore("drafts").getAll();
            read.onsuccess = () => { open.result.close(); resolve(read.result.map((row) => row.caption)); };
        };
    }))).toEqual(["keep this draft"]);
});

test("Drafts: opening from the profile preserves a video reply's target", async ({ page }) => {
    await openWithIngest(page, "&fypost=ingest,nosounds");
    await waitForPostingBridge(page);
    const closed = page.evaluate(() => window.__validForYouPost.open({ kind: "reply", target: "comment", post_id: "p-1", comment_id: "c-1" }));
    await page.locator("[data-fy-rec-file]").setInputFiles(path.join(POST_FIXTURES, "portrait.mp4"));
    await nextFromClips(page);
    await writeCaption(page, "reply");
    await page.getByRole("button", { name: "Save draft" }).click();
    expect(await closed).toEqual({ posted: false });
    await page.locator(".fy-layer [data-fy-header-profile]").click();
    const tile = page.getByRole("button", { name: "Drafts: 1" });
    await tile.click({ timeout: 5000 });
    await page.getByRole("button", { name: /^Video draft/ }).click();
    await nextFromClips(page);
    await expect(page.locator("[data-fy-step-caption]")).toHaveAttribute("aria-label", "Caption, reply");
    await page.locator("[data-fy-step-post]").click();
    // Back on the grid it was posted from: its own tile says it, not the pill.
    const own = page.locator(".fy-profile-screen .fy-grid > .fy-tile").first();
    await expect(own).toHaveAccessibleName("Posting…");
    await expect(own.locator("img")).toHaveCount(1);
    await expect(own).toHaveAccessibleName(/^Post by @/, { timeout: 20_000 });
    await expect(page.locator(".fy-post-status")).toHaveCount(0);
    const create = (await demo(page)).requests.find((request) => request.method === "POST" && request.path.endsWith("/posts"));
    expect(create.body).toMatchObject({ kind: "video", reply_to_comment_id: "c-1" });
    await expect(tile).toHaveCount(0);
});
for (const scheme of ["light", "dark"]) {
    test(`Drafts: the profile tile and editor at phone widths (${scheme})`, async ({ page }, testInfo) => {
        await page.emulateMedia({ colorScheme: scheme });
        await openForYou(page);
        await toPostStep(page, 2);
        await writeCaption(page, "Weekend");
        await page.getByRole("button", { name: "Save draft" }).click();
        await page.locator(".fy-layer [data-fy-header-profile]").click();
        const tile = page.getByRole("button", { name: "Drafts: 1" });
        await expect(tile).toBeVisible();
        await expect.poll(() => tile.locator("img").evaluate((image) => image.naturalWidth)).toBeGreaterThan(0);
        const render = async (screen, control) => {
            for (const [width, height] of [[320, 568], [360, 740], [390, 844], [412, 915]]) {
                await page.setViewportSize({ width, height });
                await control.scrollIntoViewIfNeeded();
                await expect(control).toBeInViewport();
                const box = await control.boundingBox();
                expect(box.x).toBeGreaterThanOrEqual(0);
                expect(box.x + box.width).toBeLessThanOrEqual(width + 1);
                if (process.env.FY_RENDER_DIR) {
                    await page.screenshot({ path: path.join(process.env.FY_RENDER_DIR, `${screen}-${width}-${scheme}-${testInfo.project.name}.png`), scale: "css", animations: "disabled" });
                }
            }
        };
        await render("profile", tile);
        await tile.click();
        const photo = page.getByRole("button", { name: /^Photo draft, 2 photos/ });
        await render("drafts", photo);
        await photo.click();
        await expect(page.locator("[data-fy-car-tile]")).toHaveCount(2);
        await page.getByRole("button", { name: "Next", exact: true }).click();
        await expect(page.locator("[data-fy-step-caption]")).toHaveAttribute("aria-label", "Caption, Weekend");
        await render("editor", page.getByRole("button", { name: "Save draft" }));
    });
}

test("Drafts: a failed recording save keeps the video open for retry", async ({ page, browserName }) => {
    test.skip(browserName !== "chromium", "uses the Chromium test camera");
    await openWithIngest(page);
    await plus(page).click();
    const screen = page.getByRole("dialog", { name: "Post to For You" });
    await expect.poll(() => page.locator("[data-fy-rec-preview]").evaluate((video) => video.readyState >= 2)).toBe(true);
    await screen.getByRole("button", { name: "Record" }).click();
    const primer = page.getByRole("dialog", { name: "Sound for your videos" });
    if (await primer.count()) await primer.getByRole("button", { name: "Continue" }).click();
    await expect(screen.getByRole("button", { name: "Stop recording" })).toBeVisible();
    await page.waitForTimeout(1600);
    await screen.getByRole("button", { name: "Stop recording" }).click();
    await page.evaluate(() => {
        const put = IDBObjectStore.prototype.put;
        IDBObjectStore.prototype.put = function (...args) {
            if (this.name !== "drafts") return put.apply(this, args);
            IDBObjectStore.prototype.put = put;
            throw new DOMException("full", "QuotaExceededError");
        };
    });
    await screen.locator("[data-fy-rec-close]").click();
    await page.getByRole("dialog", { name: "Save this video?" }).getByRole("button", { name: "Save draft" }).click();
    await expect(page.locator("[data-fy-rec-message]")).toContainText("Free up space");
    await expect(page.locator("[data-fy-rec-tick]")).toHaveCount(1);
    await screen.locator("[data-fy-rec-close]").click();
    await page.getByRole("dialog", { name: "Save this video?" }).getByRole("button", { name: "Save draft" }).click();
    await expect(screen).toHaveCount(0);
    await plus(page).click();
    await expect(page.getByRole("button", { name: "Drafts: 1" })).toBeVisible();
});

test("Reply with video: a video-only recorder, and the post answers the comment", async ({ page }) => {
    await openWithIngest(page, "&fypost=ingest,nosounds");
    await waitForPostingBridge(page);
    expect(await page.evaluate(() => window.__validForYouPost.canReply())).toBe(true);
    const closed = page.evaluate(() => window.__validForYouPost.open({ kind: "reply", target: "comment", post_id: "p-1", comment_id: "c-1", root_comment_id: null, body: "nice", username: "mia_b" }));
    const screen = page.getByRole("dialog", { name: "Post to For You" });
    await expect(screen.getByRole("button", { name: "Upload video" })).toBeVisible();
    await expect(page.locator("[data-fy-rec-file]")).toHaveAttribute("accept", "video/*");
    await page.locator("[data-fy-rec-file]").setInputFiles(path.join(POST_FIXTURES, "portrait.mp4"));
    await nextFromClips(page);
    await writeCaption(page, "reply");
    await page.locator("[data-fy-step-post]").click();
    expect(await closed).toEqual({ posted: true });
    await expect(page.locator(".fy-post-status")).toContainText("Posted to For You", { timeout: 20_000 });
    const create = (await demo(page)).requests.find((request) => request.method === "POST" && request.path.endsWith("/posts"));
    expect(create.body).toMatchObject({ kind: "video", reply_to_comment_id: "c-1" });
});

// ---- The camera send sheet's "Post to For You" row ---------------------------------------
test("the send sheet's row: toggles, says who it posts as, takes a caption and audience, and posts the captured photo", async ({ page }) => {
    await openForYou(page);
    await waitForPostingBridge(page);
    expect(await page.evaluate(() => window.__validForYouPost.mountSend("photo"))).toBe(true);
    const row = page.locator("#fy-send-test [data-fy-send-toggle]");
    await expect(row).toContainText("Post to For You");
    await expect(row).toContainText("as @skatebird · Change");
    await expect(row).toHaveAttribute("aria-pressed", "false");
    expect(await page.evaluate(() => window.__fySend.ready())).toBe(false);
    // The title, not "· Change" (which opens the picker).
    await row.locator("strong").click();
    await expect(row).toHaveAttribute("aria-pressed", "true");
    await page.locator("#fy-send-test [data-fy-send-caption]").fill("from the camera #skate");
    await page.locator("#fy-send-test").getByRole("radio", { name: /^Everyone/ }).click();
    await page.getByRole("dialog", { name: "Post to Everyone?" }).getByRole("button", { name: "Post to Everyone" }).click();
    await expect(page.locator("#fy-send-test").getByRole("radio", { name: /^Everyone/ })).toHaveAttribute("aria-checked", "true");
    expect(await page.evaluate(() => window.__fySend.ready())).toBe(true);
    const posted = await page.evaluate(async () => {
        const blob = await (await fetch("/tests/fixtures/for-you/post/exif.jpg")).blob();
        return window.__fySend.post({ blob, kind: "photo", textOverlay: { text: "camera words", x: 0.5, y: 0.5 }, cameraFilterId: "f1" });
    });
    expect(posted).toBe(true);
    await expect(page.locator(".fy-post-status")).toContainText("Posted to For You", { timeout: 15_000 });
    const state = await demo(page);
    expect(state.posts).toEqual([expect.objectContaining({ kind: "carousel", media: 1, caption: "from the camera #skate", audience: "everyone" })]);
    expect(state.uploads).toEqual([expect.objectContaining({ jpeg: true, exif: false })]);
    const create = state.requests.find((request) => request.method === "POST" && request.path.endsWith("/posts"));
    expect(create.body.text_overlays).toEqual([]);
    expect(create.body.camera_filter_id).toBe("f1");
    expect(JSON.stringify(create.body)).not.toContain("camera words");
});

test("the send sheet's row: watch only has none; no profile yet sends the tap to setup", async ({ page }) => {
    await page.goto("/app/?demo=1&signin=1&recap=off&tab=feed&foryou=watch");
    let dialog = page.locator("#signInDialog[open]");
    await page.waitForTimeout(300);
    await ((await dialog.count()) ? dialog : page).getByRole("button", { name: /^sign in$/i }).first().click();
    await expect(page.locator(".fy-layer")).toBeVisible({ timeout: 20_000 });
    await waitForPostingBridge(page);
    expect(await page.evaluate(() => window.__validForYouPost.mountSend("photo"))).toBe(false);
    await expect(page.locator("#fy-send-test [data-fy-send-toggle]")).toHaveCount(0);
    await page.goto("/app/?demo=1&signin=1&recap=off&tab=feed&foryou=noprofile");
    dialog = page.locator("#signInDialog[open]");
    await page.waitForTimeout(300);
    await ((await dialog.count()) ? dialog : page).getByRole("button", { name: /^sign in$/i }).first().click();
    await expect(plus(page)).toBeVisible({ timeout: 20_000 });
    await waitForPostingBridge(page);
    await page.evaluate(() => window.__validForYouPost.mountSend("photo"));
    const row = page.locator("#fy-send-test [data-fy-send-toggle]");
    await expect(row).toContainText("Set up your For You profile first");
    await row.click();
    await expect(page.locator("dialog[data-for-you-setup][open]")).toBeVisible();
});

test("the send sheet refuses an unconvertible recording or a failed queue write", async ({ page }) => {
    await openForYou(page);
    await waitForPostingBridge(page);
    await page.evaluate(() => window.__validForYouPost.mountSend("video"));
    expect(await page.evaluate(async () => {
        window.__fySend.setSelected(true);
        const blob = new Blob(["unsupported"], { type: "video/webm" });
        return window.__fySend.post({ blob, kind: "video" });
    })).toBe(false);
    expect(await page.evaluate(async () => {
        const blob = await (await fetch("/tests/fixtures/for-you/post/exif.jpg")).blob();
        IDBObjectStore.prototype.put = () => { throw new DOMException("full", "QuotaExceededError"); };
        return window.__fySend.post({ blob, kind: "photo" });
    })).toBe(false);
    expect((await demo(page)).posts).toEqual([]);
});

test("the send sheet: a challenge's video keeps its game, for the Play button on the post", async ({ page }) => {
    await openForYou(page);
    await waitForPostingBridge(page);
    await page.evaluate(() => window.__validForYouPost.mountSend("video"));
    await page.locator("#fy-send-test [data-fy-send-toggle] strong").click();
    expect(await page.evaluate(async () => {
        const read = async (path) => (await fetch(`/tests/fixtures/for-you/${path}`)).blob();
        return window.__fySend.post({ blob: await read("post/portrait.mp4"), poster: await read("clip1-poster.jpg"), kind: "video", durationMs: 2000, cameraChallenge: { game: "hand-ninja" } });
    })).toBe(true);
    await expect.poll(async () => (await demo(page)).requests.find((request) => request.method === "POST" && request.path.endsWith("/posts"))?.body.camera_challenge, { timeout: 15_000 }).toEqual({ game: "hand-ninja" });
});

test("the send sheet cannot change profiles while making one public", async ({ page }) => {
    await openForYou(page, "&fypost=private,many&foryoudelay=650");
    await waitForPostingBridge(page);
    await page.evaluate(() => window.__validForYouPost.mountSend("photo"));
    const host = page.locator("#fy-send-test");
    await host.locator("[data-fy-send-toggle] strong").click();
    await host.getByRole("radio", { name: /^Everyone/ }).click();
    await page.getByRole("dialog", { name: /Make @.* public/ }).getByRole("button", { name: /Make public/i }).click();
    await expect(host.locator("[data-fy-send-change]")).toBeDisabled();
    expect(await page.evaluate(() => window.__fySend.ready())).toBe(false);
    await expect(host.locator("[data-fy-send-change]")).toBeEnabled();
    await expect(host.getByRole("radio", { name: /^Everyone/ })).toHaveAttribute("aria-checked", "true");
});

test("without MediaRecorder the For You camera still opens the library", async ({ page }) => {
    await page.addInitScript(() => Object.defineProperty(window, "MediaRecorder", { value: undefined }));
    await openWithIngest(page);
    await plus(page).click();
    const upload = page.getByRole("button", { name: "Upload photos or videos" });
    await expect(upload).toBeVisible();
    await expect(page.locator("[data-fy-rec-shutter], [data-fy-rec-preview]")).toHaveCount(0);
    const chooser = page.waitForEvent("filechooser");
    await upload.click();
    await (await chooser).setFiles(path.join(POST_FIXTURES, "clip.webm"));
    await expect(page.locator("[data-fy-step] video.fy-step-video")).toBeVisible({ timeout: 15_000 });
});

async function portraitCamera(page, bright = false, flipFacing = null) {
    test.skip(await page.evaluate(() => typeof MediaRecorder === "undefined"), "This browser only supports library uploads");
    await page.evaluate(({ bright, flipFacing }) => {
        // Retain the mock on Navigator even if WebKit collects a MediaDevices wrapper.
        Object.defineProperty(navigator, "mediaDevices", { configurable: true, value: {
            getUserMedia: async ({ video }) => {
                const canvas = document.createElement("canvas");
                canvas.width = 720;
                canvas.height = video.facingMode === "user" ? 960 : 1280;
                const ctx = canvas.getContext("2d");
                const stream = canvas.captureStream(10);
                if (flipFacing && video.facingMode === "environment") {
                    stream.getVideoTracks()[0].getSettings = () => ({ facingMode: flipFacing });
                }
                const draw = () => {
                    ctx.fillStyle = bright ? "#fff" : "#186269";
                    ctx.fillRect(0, 0, canvas.width, canvas.height);
                    ctx.fillStyle = "#ffae94";
                    for (const x of [0, 600]) ctx.fillRect(x, 0, 120, canvas.height);
                    if (flipFacing) {
                        ctx.fillStyle = "#00ff00";
                        ctx.fillRect(0, 0, 120, canvas.height);
                    }
                    ctx.beginPath();
                    ctx.arc(360, canvas.height / 2, 118, 0, Math.PI * 2);
                    ctx.fill();
                    if (stream.active) requestAnimationFrame(draw);
                };
                draw();
                return stream;
            },
        } });
    }, { bright, flipFacing });
}

for (const [width, height, theme] of [[320, 568, "dark"], [393, 778, "light"]]) {
    test("For You shutter stays centered between takes in " + theme, async ({ page }, info) => {
        await page.setViewportSize({ width, height });
        await page.emulateMedia({ colorScheme: theme });
        await openWithIngest(page);
        await portraitCamera(page, theme === "light");
        await page.evaluate(() => {
            localStorage.setItem("valid.camera.recordWithoutSound", "1");
            Object.defineProperty(navigator, "permissions", { configurable: true, value: { query: async () => ({ state: "denied" }) } });
        });
        await plus(page).click();
        const preview = page.locator("[data-fy-rec-preview]");
        await expect.poll(() => preview.evaluate(v => v.videoHeight)).toBe(960);
        const shutter = page.locator("[data-fy-rec-shutter]");
        const next = page.locator("[data-fy-rec-next]");
        const shot = state => page.screenshot({ path: info.outputPath(`fy-${theme}-${state}.png`), animations: "disabled", scale: "css" });
        await shot("ready");
        const before = await shutter.boundingBox();
        const selected = page.locator("[data-fy-rec-length].is-on");
        await expect(selected).toHaveCSS("color", "rgb(255, 255, 255)");
        expect((await selected.boundingBox()).width).toBeGreaterThanOrEqual(56);
        const shorter = page.getByRole("radio", { name: "15s" });
        await shorter.click();
        await expect(shorter).toHaveAttribute("aria-checked", "true");
        await shutter.click();
        await expect(shutter).toHaveAccessibleName("Stop recording");
        await expect(page.locator("[data-fy-rec-progress]")).toHaveAttribute("aria-label", /^Recorded [1-9]/);
        await shot("recording");
        expect(await shutter.boundingBox()).toEqual(before);
        await shutter.click();
        await expect(next).toBeVisible();
        await shot("paused");
        expect(await shutter.boundingBox()).toEqual(before);
        expect(before.x + before.width / 2).toBeCloseTo(width / 2, 0);
        const done = await next.boundingBox();
        const after = await shutter.boundingBox();
        expect(after.x + after.width).toBeLessThanOrEqual(done.x);
        // A selector-based click would follow a displaced shutter and miss this regression.
        const press = () => page.mouse.click(before.x + before.width / 2, before.y + before.height / 2);
        await press();
        await expect(shutter).toHaveAccessibleName("Stop recording");
        await press();
        await expect(next).toBeVisible();
    });
}

for (const [width, height] of [[390, 844], [412, 915]]) {
    test(`the + camera asks for the whole sensor and fills the phone with it, as on the iPhone, at ${width}x${height}, also after Flip`, async ({ page }, testInfo) => {
        await page.setViewportSize({ width, height });
        await openWithIngest(page);
        await portraitCamera(page);
        await page.evaluate(() => {
            const open = navigator.mediaDevices.getUserMedia;
            window.asked = [];
            navigator.mediaDevices.getUserMedia = (constraints) => { asked.push(constraints.video); return open(constraints); };
        });
        await plus(page).click();
        const video = page.locator("[data-fy-rec-preview]");
        for (const [feed, mirrored] of [[960, true], [1280, false]]) {
            // A double tap on the picture flips, as on the iPhone.
            if (!mirrored) await page.mouse.dblclick(width / 2, 300);
            await expect.poll(() => video.evaluate((v) => v.videoHeight)).toBe(feed);
            await expect(video).toHaveCSS("object-fit", "cover");
            // The screen slides in first.
            await expect.poll(() => page.locator("[data-fy-rec-frame]").boundingBox()).toEqual({ x: 0, y: 0, width: expect.closeTo(width, 0), height: expect.closeTo(height, 0) });
            expect(await video.evaluate((v) => getComputedStyle(v).transform !== "none")).toBe(mirrored);
            await testInfo.attach("camera-" + feed, { body: await page.screenshot(), contentType: "image/png" });
        }
        // Never a tall size: Chrome on Android cuts that out of the sideways sensor.
        for (const video of await page.evaluate(() => asked)) expect(video).toMatchObject({ width: { ideal: 1920 }, height: { ideal: 1440 } });
    });
}

// Safari on an iPhone can hand the picture over on its side (Jason's report:
// a wide strip between black bars). Upright, it still fills and records upright.
test("an upright phone gets an upright picture that fills, from a camera on its side too, and the take is upright", async ({ page, browserName, isMobile }, info) => {
    test.skip(browserName !== "chromium" || !isMobile, "an upright touch phone, with Chromium's recorder");
    await page.setViewportSize({ width: 393, height: 852 });
    await openWithIngest(page, "&fypost=ingest", { long: true });
    await page.evaluate(() => {
        localStorage.setItem("valid.camera.recordWithoutSound", "1");
        Object.defineProperty(navigator, "permissions", { configurable: true, value: { query: async () => ({ state: "denied" }) } });
        Object.defineProperty(navigator, "mediaDevices", { configurable: true, value: { getUserMedia: async () => {
            const canvas = Object.assign(document.createElement("canvas"), { width: 1280, height: 720 });
            const context = canvas.getContext("2d");
            const stream = canvas.captureStream(10);
            const draw = () => {
                const sky = context.createLinearGradient(0, 0, 0, 720);
                sky.addColorStop(0, "#7fb2c9"); sky.addColorStop(1, "#d9a679");
                context.fillStyle = sky; context.fillRect(0, 0, 1280, 720);
                context.fillStyle = "#3f6b52"; context.beginPath(); context.arc(640, 760, 260, 0, 7); context.fill();
                if (stream.active) requestAnimationFrame(draw);
            };
            draw();
            return stream;
        } } });
    });
    await plus(page).click();
    const video = page.locator("[data-fy-rec-preview]");
    await expect.poll(() => video.evaluate((v) => v.videoWidth)).toBe(1280);
    const fills = async () => {
        await expect.poll(() => video.boundingBox()).toEqual({ x: 0, y: 0, width: expect.closeTo(393, 0), height: expect.closeTo(852, 0) });
        await expect(video).toHaveCSS("object-fit", "cover");
        await expect(page.locator(".is-whole")).toHaveCount(0);
    };
    await fills();
    // 60s is chosen first, as on the iPhone; 3m is a choice.
    const lengths = page.locator("[data-fy-rec-length]");
    await expect(lengths).toHaveText(["3m", "60s", "15s"]);
    await expect(page.getByRole("radio", { name: "60s" })).toHaveAttribute("aria-checked", "true");
    for (const chip of await lengths.all()) {
        await expect(chip).toHaveCSS("box-shadow", "none");
        await expect(chip).toHaveCSS("outline-style", "none");
    }
    await page.screenshot({ path: info.outputPath("recorder-393x852.png"), animations: "disabled" });
    const shutter = page.locator("[data-fy-rec-shutter]");
    await shutter.click();
    await expect(page.locator("[data-fy-rec-progress]")).toHaveAttribute("aria-label", /^Recorded [1-9] of 60/);
    await fills();
    await page.screenshot({ path: info.outputPath("recording-393x852.png"), animations: "disabled" });
    await shutter.click();
    await fills();
    await page.locator("[data-fy-rec-next]").click();
    const review = page.locator("[data-fy-step] video.fy-step-video");
    await expect.poll(() => review.evaluate((v) => [v.videoWidth, v.videoHeight])).toEqual([332, 720]);
});

test("a video from the library longer than 60 seconds still gets the 3m room", async ({ page }) => {
    await page.goto("/app/?demo=1");
    const lengths = await page.evaluate(async (path) => {
        const { createProject } = await import(path);
        const project = createProject({ for_you_long_video_enabled: true });
        const before = project.model.length;
        const clip = project.model.addLibrary({ source: "a", seconds: 100 });
        return [before, project.model.length, clip.trimEnd];
    }, modulePath("for-you/post-project.js"));
    expect(lengths).toEqual([60, 180, 100]);
});

test("WebKit Blob storage errors still allow a draft to reopen and post once", async ({ page }) => {
    await openForYou(page);
    await page.evaluate(() => {
        const put = IDBObjectStore.prototype.put;
        window.rejectedBlobs = [];
        IDBObjectStore.prototype.put = function (record, ...args) {
            if ((this.name === "drafts" && record.cover instanceof Blob) ||
                (this.name === "jobs" && record.media[0].blob instanceof Blob)) {
                window.rejectedBlobs.push(this.name);
                throw new DOMException("Error preparing Blob/File data to be stored in object store", "UnknownError");
            }
            return put.call(this, record, ...args);
        };
    });
    await toPostStep(page, 1);
    await writeCaption(page, "saved before posting");
    await page.getByRole("button", { name: "Save draft" }).click();
    await plus(page).click();
    await page.getByRole("button", { name: "Drafts: 1" }).click();
    await page.getByRole("button", { name: /^Photo draft/ }).click();
    await page.getByRole("button", { name: "Next", exact: true }).click();
    await page.locator("[data-fy-step-post]").click();
    await expect(page.locator(".fy-post-status")).toContainText("Posted to For You", { timeout: 15_000 });
    expect(await page.evaluate(() => window.rejectedBlobs)).toEqual(["drafts","jobs"]);
    expect((await demo(page)).uploads).toHaveLength(1);
});

for (const [theme, actualFacing] of [["dark", "user"], ["light", "environment"]]) {
    test("recorded framing and actual lens after Flip in " + theme, async ({ page, browserName }, info) => {
        test.skip(browserName !== "chromium", "Uses the Chromium recording fixture");
        await page.setViewportSize({ width: 390, height: 844 });
        await page.emulateMedia({ colorScheme: theme });
        await openWithIngest(page);
        await portraitCamera(page, false, actualFacing);
        await page.evaluate(() => {
            localStorage.setItem("valid.camera.recordWithoutSound", "1");
            Object.defineProperty(navigator, "permissions", { configurable: true, value: { query: async () => ({ state: "denied" }) } });
        });
        await plus(page).click();
        const video = page.locator("[data-fy-rec-preview]");
        const shutter = page.locator("[data-fy-rec-shutter]");
        const progress = page.locator("[data-fy-rec-progress]");
        await shutter.click();
        await expect(progress).toHaveAttribute("aria-label", /^Recorded [1-9]/);
        await shutter.click();
        await page.locator("[data-fy-rec-flip]").click();
        await expect.poll(() => video.evaluate(v => v.videoHeight)).toBe(1280);
        const mirrored = actualFacing === "user";
        expect(await video.evaluate(v => getComputedStyle(v).transform !== "none")).toBe(mirrored);
        // The picture keeps the recording's shape, the upright screen's, even when the screen turns.
        for (const [width, height] of [[844, 390], [390, 844]]) {
            await page.setViewportSize({ width, height });
            const shown = width > height ? height * 444 / 960 : width;
            await expect.poll(() => video.boundingBox()).toEqual({
                width: expect.closeTo(shown, 0),
                height: expect.closeTo(height, 0),
                x: expect.closeTo((width - shown) / 2, 0),
                y: expect.closeTo(0, 0),
            });
        }
        await shutter.click();
        await expect(shutter).toHaveAccessibleName("Stop recording");
        await page.screenshot({ path: info.outputPath("lens-" + theme + ".png"), scale: "css", animations: "disabled" });
        await expect(progress).toHaveAttribute("aria-label", /^Recorded [3-9]/);
        await shutter.click();
        await page.locator("[data-fy-rec-next]").click();
        // Decode the actual recording: both takes are the middle of the
        // camera's picture in the screen's shape, edge to edge, with the
        // second's green stripe on the left, or the right for the selfie lens.
        const review = page.locator("[data-fy-step] video.fy-step-video");
        await expect(review).toBeVisible();
        await expect.poll(() => review.evaluate((v) => [v.videoWidth, v.videoHeight])).toEqual([444, 960]);
        await expect.poll(() => review.evaluate((v, mirrored) => {
            const canvas = document.createElement("canvas");
            canvas.width = 444;
            canvas.height = 1;
            const ctx = canvas.getContext("2d");
            ctx.drawImage(v, 0, 480, 444, 1, 0, 0, 444, 1);
            const pixel = x => ctx.getImageData(x, 0, 1, 1).data;
            const [green, peach] = mirrored ? [435, 8] : [8, 435];
            return pixel(green)[1] > 200 && pixel(green)[0] < 80 && pixel(peach)[0] > 200;
        }, mirrored), { timeout: 8000 }).toBe(true);
    });
}
