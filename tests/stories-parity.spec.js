// Story viewer states as the iPhone has them (StoryViewerView, StorySharePeopleView,
// StoryViewersSheet, StorySequenceViewer, StoryTagChips).
import { expect, test } from "@playwright/test";
import { modulePath } from "./fixtures/app-modules.js";

// Changes the demo API before sign-in. `patch` runs in the page (it imports DemoAPI itself).
async function signIn(page, query = "", patch = null, arg = null) {
    await page.goto(`/app/?demo=1&signin=1&stories=1${query}`);
    if (patch) await page.evaluate(patch, arg);
    await page.getByRole("button", { name: /^sign in$/i }).click();
    await expect(page.getByRole("region", { name: "Stories" })).toBeVisible({ timeout: 20_000 });
}

const CONTACTS = async () => { const { DemoAPI } = await import("/app/demo-api.js");
    DemoAPI.prototype.getAllContacts = async () => [
        { id: "c1", phone_number: "h1", name: "Zed Contact", is_six7_user: true, user_id: "contact-9", profile_picture_url: null, school_name: "Elsewhere High" },
        { id: "c2", phone_number: "h2", name: "", is_six7_user: true, user_id: "contact-10", profile_picture_url: null, school_name: null },
        { id: "c3", phone_number: "h3", name: "Not On Valid", is_six7_user: false, user_id: null },
        { id: "c4", phone_number: "h4", name: "Maya From Contacts", is_six7_user: true, user_id: "classmate-1" },
    ];
    DemoAPI.prototype.request = async (path) => {
        if (path.endsWith("/contacts/saved-you")) return { user_ids: ["contact-10"] };
        throw Object.assign(new Error("not found"), { status: 404 });
    };
};

test("your own Story goes to classmates and registered contacts, contacts first", async ({ page }) => {
    await signIn(page, "", CONTACTS);
    await page.getByRole("button", { name: "Open Your Story", exact: true }).click();
    const viewer = page.getByRole("dialog", { name: "Story viewer" });
    await viewer.locator(".story-owner-bar").getByRole("button", { name: "Send Story" }).click();
    const share = page.getByRole("dialog", { name: "Share Story" });
    await expect(share).toContainText("Send your Story to classmates or registered contacts.");
    await expect(share.getByRole("searchbox")).toHaveAttribute("placeholder", "Search people");
    const names = await share.locator(".story-share-name strong").allTextContents();
    // Both saved (a classmate in contacts... none), you saved, then by name: contacts first.
    expect(names.slice(0, 3)).toEqual(["Contact", "Maya Chen", "Zed Contact"]);
    expect(names).not.toContain("Not On Valid");
    // A contact with no name reads "Contact"; no username or school reads "In your contacts".
    const nameless = share.locator("label", { has: page.locator("input[value='contact-10']") });
    await expect(nameless).toContainText("In your contacts");
    await expect(share.locator("label", { has: page.locator("input[value='contact-9']") })).toContainText("Elsewhere High");
    await expect(share.locator("label", { has: page.locator("input[value='classmate-1']") }).locator(".story-share-contact")).toHaveText("Contact");
    await expect(share.getByRole("button", { name: "Choose people" })).toBeDisabled();
    await share.getByRole("checkbox", { name: /Zed Contact/ }).check();
    await expect(share.getByRole("button", { name: "Send to Zed Contact" })).toBeEnabled();
    await share.getByRole("checkbox", { name: /Maya Chen/ }).check();
    await expect(share.getByRole("button", { name: "Send to 2" })).toBeEnabled();
    await expect(share.locator(".story-share-summary strong")).toHaveText("Maya Chen, Zed Contact");
    await share.getByRole("searchbox").fill("zed");
    await expect(share.locator(".story-share-name strong")).toHaveText(["Zed Contact"]);
});

test("someone else's Story stays inside the school and says so when no one can get it", async ({ page }) => {
    await signIn(page, "", async () => { const { DemoAPI } = await import("/app/demo-api.js"); DemoAPI.prototype.getClassmatesWithMetadata = async () => ({ classmates: [] }); DemoAPI.prototype.getAllContacts = async () => [{ id: "c1", name: "Zed Contact", is_six7_user: true, user_id: "contact-9" }]; });
    await page.getByRole("button", { name: "Noah Williams's Story, new" }).click();
    const viewer = page.getByRole("dialog", { name: "Story viewer" });
    await viewer.locator(".story-reply").getByRole("button", { name: "Send Story" }).click();
    const share = page.getByRole("dialog", { name: "Share Story" });
    await expect(share).toContainText("No classmates to send to");
    await expect(share).toContainText("Someone else's Story stays inside their school.");
    await expect(share).not.toContainText("Zed Contact");
});

test("your own Story with no one to send to shows the iPhone's empty state", async ({ page }) => {
    await signIn(page, "", async () => { const { DemoAPI } = await import("/app/demo-api.js"); DemoAPI.prototype.getClassmatesWithMetadata = async () => ({ classmates: [] }); DemoAPI.prototype.getAllContacts = async () => []; });
    await page.getByRole("button", { name: "Open Your Story", exact: true }).click();
    await page.getByRole("dialog", { name: "Story viewer" }).locator(".story-owner-bar").getByRole("button", { name: "Send Story" }).click();
    const share = page.getByRole("dialog", { name: "Share Story" });
    await expect(share).toContainText("No contacts to send to");
    await expect(share).toContainText("Registered contacts and classmates will appear here.");
});

test("a partial send keeps the failed people marked for a retry with the iPhone's alert", async ({ page }) => {
    await signIn(page, "", async () => { const { DemoAPI } = await import("/app/demo-api.js");
        const original = DemoAPI.prototype.createChat;
        DemoAPI.prototype.createChat = async function (userId, members, ...rest) {
            if (members.includes("classmate-3") && !window.retried) throw new Error("Network down");
            return original.call(this, userId, members, ...rest);
        };});
    await page.getByRole("button", { name: "Noah Williams's Story, new" }).click();
    const viewer = page.getByRole("dialog", { name: "Story viewer" });
    await viewer.locator(".story-reply").getByRole("button", { name: "Send Story" }).click();
    const share = page.getByRole("dialog", { name: "Share Story" });
    const people = share.locator(".story-share-people label");
    await expect(people.first()).toBeVisible();
    const ids = await share.locator(".story-share-people input").evaluateAll((inputs) => inputs.map((input) => input.value));
    expect(ids).toContain("classmate-3");
    await share.locator("input[value='classmate-1']").check();
    await share.locator("input[value='classmate-3']").check();
    await share.getByRole("button", { name: "Send to 2" }).click();
    const alert = page.getByRole("dialog", { name: "Couldn't send Story" });
    await expect(alert).toContainText("Sent to 1. Tap the red people to retry.");
    await alert.getByRole("button", { name: "OK" }).click();
    await expect(share.locator("label:has(input[value='classmate-3'])")).toHaveClass(/failed/);
    await expect(share.locator("input[value='classmate-1']")).toBeDisabled();
    await page.evaluate(() => { window.retried = true; });
    await share.getByRole("button", { name: /Send to/ }).click();
    await expect(share).toBeHidden();
    await expect(viewer.getByRole("status").filter({ hasText: "Story sent" })).toBeVisible();
});

test("nothing sent says so in the iPhone's words", async ({ page }) => {
    await signIn(page, "", async () => { const { DemoAPI } = await import("/app/demo-api.js");DemoAPI.prototype.createChat = async () => { throw new Error("Network down"); };});
    await page.getByRole("button", { name: "Noah Williams's Story, new" }).click();
    const viewer = page.getByRole("dialog", { name: "Story viewer" });
    await viewer.locator(".story-reply").getByRole("button", { name: "Send Story" }).click();
    const share = page.getByRole("dialog", { name: "Share Story" });
    await share.locator("input[value='classmate-1']").check();
    await share.getByRole("button", { name: "Send to Maya Chen" }).click();
    await expect(page.getByRole("dialog", { name: "Couldn't send Story" })).toContainText("The Story wasn't sent. Check your connection and try again.");
});

test("a failed reply keeps the text and says what went wrong", async ({ page }) => {
    await signIn(page, "", async () => { const { DemoAPI } = await import("/app/demo-api.js");DemoAPI.prototype.sendChatMessage = async () => { throw new Error("Chats are busy"); };});
    await page.getByRole("button", { name: "Noah Williams's Story, new" }).click();
    const viewer = page.getByRole("dialog", { name: "Story viewer" });
    await viewer.getByLabel("Reply to Story").fill("so good");
    await viewer.getByRole("button", { name: "Send reply" }).click();
    const alert = page.getByRole("dialog", { name: "Couldn't complete that" });
    await expect(alert).toContainText("Chats are busy");
    await alert.getByRole("button", { name: "OK" }).click();
    await expect(viewer.getByLabel("Reply to Story")).toHaveValue("so good");
});

const TAGGED = async () => { const { DemoAPI } = await import("/app/demo-api.js");
    const original = DemoAPI.prototype.getStories;
    DemoAPI.prototype.getStories = async function (...args) {
        const result = await original.apply(this, args);
        const noah = result.authors.find((author) => author.user_id === "classmate-2");
        Object.assign(noah.items[0], {
            text_overlay: "with @Maya Chen tonight", text_overlay_x: 0.5, text_overlay_y: 0.3,
            tags: [{ user_id: "classmate-1", first_name: "Maya", last_name: "Chen", username: "maya_c" }],
        });
        return result;
    };
};

test("tags show under the Story, mentions are marked, and a tag opens the profile over the paused Story", async ({ page }) => {
    await page.clock.install();
    await signIn(page, "", TAGGED);
    await page.getByRole("button", { name: "Noah Williams's Story, new" }).click();
    const viewer = page.getByRole("dialog", { name: "Story viewer" });
    const mention = viewer.locator(".story-text-overlay .caption-mention");
    await expect(mention).toHaveText("@Maya Chen");
    await expect(viewer.locator(".story-text-overlay")).toHaveAttribute("aria-label", "with mention, Maya Chen tonight");
    const tag = viewer.getByRole("button", { name: "Tagged Maya Chen. Open profile" });
    await expect(tag).toHaveText("Maya");
    await tag.click();
    const profile = page.locator("#classmateProfileDialog");
    await expect(profile).toBeVisible();
    await expect(viewer).toBeHidden();
    // Held where it was while the profile shows.
    await page.clock.runFor(8_000);
    await page.locator("#backToClassmatesButton").click();
    await expect(viewer).toBeVisible();
    await expect(viewer.locator(".story-author-link strong")).toHaveText("Noah");
});

test("the author's name opens their profile; your own name does not", async ({ page }) => {
    await signIn(page);
    await page.getByRole("button", { name: "Noah Williams's Story, new" }).click();
    const viewer = page.getByRole("dialog", { name: "Story viewer" });
    await viewer.locator("[data-story-author-profile]").click();
    await expect(page.locator("#classmateProfileDialog")).toBeVisible();
    await page.locator("#backToClassmatesButton").click();
    await expect(viewer).toBeVisible();
    await viewer.getByRole("button", { name: "Close Story" }).click();
    await page.getByRole("button", { name: "Open Your Story", exact: true }).click();
    await expect(viewer.locator("[data-story-author-profile]")).toBeDisabled();
});

test("a viewer's … offers Report and Block", async ({ page }) => {
    await signIn(page, "&story=story-jules&viewers=1");
    const viewers = page.getByRole("dialog", { name: "Story viewers" });
    await viewers.getByRole("button", { name: "More for Noah Williams" }).click();
    const sheet = page.locator("dialog.safety-action-sheet");
    await expect(sheet.getByRole("button", { name: "Report" })).toBeVisible();
    await expect(sheet.getByRole("button", { name: "Block" })).toBeVisible();
    await sheet.getByRole("button", { name: "Cancel" }).click();
});

test("a recording posted in segments plays as one Story and is viewed and reported whole", async ({ page }) => {
    await page.route("**/assets/demo.mp4", (route) => route.fulfill({ path: "tests/fixtures/view-once.mp4", contentType: "video/mp4" }));
    await signIn(page, "", async module => {
        const { DemoAPI } = await import(module);
        window.storyCalls = [];
        const original = DemoAPI.prototype.getStories;
        DemoAPI.prototype.getStories = async function (...args) {
            const result = await original.apply(this, args);
            const noah = result.authors.find((author) => author.user_id === "classmate-2");
            const base = { ...noah.items[0], media_type: "video", media_url: "../assets/demo.mp4", thumbnail_url: "../assets/app/aura.webp", clip_group_id: "rec-1", clip_count: 2, video_duration_ms: 2000 };
            noah.items = [{ ...base, id: "seg-2", clip_index: 1 }, { ...base, id: "seg-1", clip_index: 0 }];
            return result;
        };
        DemoAPI.prototype.recordStoryViews = async (_u, ids) => {
            window.storyCalls.push(["batch", ids]);
            return { views: ids.map(story_id => ({ story_id, created: true })) };
        };
        DemoAPI.prototype.recordStoryView = async (_u, id) => { window.storyCalls.push(["view", id]); return { story_id: id, created: true }; };
        DemoAPI.prototype.reportStory = async (_u, id, reason) => { window.storyCalls.push(["report", id, reason]); return { story_id: id, reported: true }; };
    }, modulePath("demo-api.js"));
    await page.getByRole("button", { name: "Noah Williams's Story, new" }).click();
    const viewer = page.getByRole("dialog", { name: "Story viewer" });
    await expect(viewer.locator(".story-progress i")).toHaveCount(1);
    await expect.poll(() => page.evaluate(() => window.storyCalls)).toEqual([["batch", ["seg-1", "seg-2"]]]);
    await expect(viewer.locator(".story-video")).toHaveAttribute("src", /demo\.mp4/);
    await viewer.getByRole("button", { name: "Story options" }).click();
    await page.locator("dialog.story-options-sheet").getByRole("button", { name: "Report this Story" }).click();
    await expect(viewer).toBeHidden();
    expect(await page.evaluate(() => window.storyCalls.filter((call) => call[0] === "report").map((call) => call[1]))).toEqual(["seg-1", "seg-2"]);
});

test("a Story and a sheet over it closing at the same moment go back once each, never out of the app", async ({ page }) => {
    // Registered before the app's own popstate handler, so it runs first.
    await page.addInitScript(() => addEventListener("popstate", () => window.beforeBack?.(), true));
    await signIn(page);
    const open = page.getByRole("button", { name: /^Noah Williams's Story/ });
    const viewer = page.getByRole("dialog", { name: "Story viewer" });
    await open.click();
    await viewer.getByRole("button", { name: "Story options" }).click();
    await expect(page.locator("dialog.story-options-sheet")).toBeVisible();
    // The Story closes just before the app hears the sheet's step back; its close event comes after.
    await page.evaluate(() => {
        window.stayed = true;
        window.steps = 0;
        const back = history.back.bind(history);
        // As on a busy phone: a step back lands after the events already waiting.
        history.back = () => { window.steps += 1; setTimeout(back, 80); };
        const story = document.querySelector("dialog.story-viewer");
        window.beforeBack = () => { window.beforeBack = null; story.close(); };
        document.querySelector("dialog.story-options-sheet").close();
    });
    await expect(viewer).toBeHidden();
    await page.waitForTimeout(600);
    // One step for the sheet, one for the Story. A third could leave the app.
    expect(await page.evaluate(() => ({ stayed: window.stayed, steps: window.steps, sheet: history.state?.sheet ?? null }))).toEqual({ stayed: true, steps: 2, sheet: null });
    // And the next Story still owns its own step back.
    await open.click();
    await expect(viewer).toBeVisible();
    await page.goBack();
    await expect(viewer).toBeHidden();
    expect(await page.evaluate(() => ({ stayed: window.stayed, sheet: history.state?.sheet ?? null }))).toEqual({ stayed: true, sheet: null });
});

const MESSAGE = (extra = {}) => ({
    id: "msg-story", kind: "story", story_id: "story-noah", story_owner_user_id: "classmate-2", story_owner_first_name: "Noah",
    story_owner_username: "noah", story_is_available: true, story_media_type: "photo", story_media_url: "../assets/app/lock.webp",
    story_published_at: new Date(Date.now() - 60_000).toISOString(), story_expires_at: new Date(Date.now() + 3_600_000).toISOString(), ...extra,
});

test("a Story message from a chat opens in its person's run", async ({ page }) => {
    await signIn(page);
    const handled = await page.evaluate((message) => !window.dispatchEvent(new CustomEvent("valid:open-story-message", { cancelable: true, detail: { message } })), MESSAGE());
    expect(handled).toBe(true);
    const viewer = page.getByRole("dialog", { name: "Story viewer" });
    await expect(viewer.getByRole("img", { name: /Story/ })).toBeVisible();
    await expect(viewer.locator(".story-author-link strong")).toHaveText("Noah");
});

test("a chat's Story that is gone, with nothing else of theirs, says Story unavailable", async ({ page }) => {
    await signIn(page);
    await page.evaluate((message) => window.dispatchEvent(new CustomEvent("valid:open-story-message", { cancelable: true, detail: { message } })),
        MESSAGE({ story_id: "story-gone", story_owner_user_id: "classmate-77", story_is_available: false }));
    const placeholder = page.locator("dialog.story-sequence-placeholder");
    await expect(placeholder).toContainText("Story unavailable");
    await expect(placeholder).toContainText("It may have expired or been removed.");
    await placeholder.getByRole("button", { name: "Close" }).click();
    await expect(placeholder).toBeHidden();
});

test("a chat's Story that is gone opens the person's other Stories", async ({ page }) => {
    await signIn(page);
    await page.evaluate((message) => window.dispatchEvent(new CustomEvent("valid:open-story-message", { cancelable: true, detail: { message } })),
        MESSAGE({ story_id: "story-old", story_is_available: false }));
    const viewer = page.getByRole("dialog", { name: "Story viewer" });
    await expect(viewer.locator(".story-author-link strong")).toHaveText("Noah");
    await expect(page.locator("dialog.story-sequence-placeholder")).toBeHidden();
});

test("a failed block-list read never shows the send list (no blocked person can be offered)", async ({ page }) => {
    await signIn(page, "", async () => { const { DemoAPI } = await import("/app/demo-api.js"); DemoAPI.prototype.getBlockedUsers = async () => { throw new Error("Blocks unavailable"); }; });
    await page.getByRole("button", { name: "Noah Williams's Story, new" }).click();
    const viewer = page.getByRole("dialog", { name: "Story viewer" });
    await viewer.locator(".story-reply").getByRole("button", { name: "Send Story" }).click();
    await expect(page.getByRole("dialog", { name: "Couldn't send Story" })).toContainText("Blocks unavailable");
    await expect(page.getByRole("dialog", { name: "Share Story" }).locator(".story-share-people input")).toHaveCount(0);
});

test("more viewers load from an unlabelled sentinel, with no web-only button", async ({ page }) => {
    await signIn(page, "&story=story-jules&viewers=1", async () => {
        const { DemoAPI } = await import("/app/demo-api.js");
        const row = (n) => ({ user_id: `v-${n}`, first_name: "Viewer", last_name: String(n), username: `v${n}`, profile_picture_url: null, viewed_at: new Date().toISOString(), screenshot_count: 0, screen_capture_count: 0 });
        DemoAPI.prototype.getStoryViewers = async (_u, storyId, { cursor } = {}) => cursor
            ? { story_id: storyId, viewers: [row(99)], next_cursor: null }
            : { story_id: storyId, viewers: Array.from({ length: 20 }, (_, n) => row(n)), next_cursor: "page-2" };
    });
    const viewers = page.getByRole("dialog", { name: "Story viewers" });
    await expect(viewers).toContainText("Viewer 0");
    await expect(viewers.getByText("Load more viewers")).toHaveCount(0);
    await viewers.locator(".story-viewer-row").last().scrollIntoViewIfNeeded();
    await expect(viewers).toContainText("Viewer 99");
});

test("a chat's Story by someone you blocked plays alone, never their other Stories", async ({ page }) => {
    await signIn(page, "", async () => { const { DemoAPI } = await import("/app/demo-api.js"); DemoAPI.prototype.getBlockedUsers = async () => [{ user_id: "classmate-2" }]; });
    await page.evaluate((message) => window.dispatchEvent(new CustomEvent("valid:open-story-message", { cancelable: true, detail: { message } })),
        MESSAGE({ story_id: "story-old", story_is_available: false }));
    await expect(page.locator("dialog.story-sequence-placeholder")).toContainText("Story unavailable");
    await expect(page.getByRole("dialog", { name: "Story viewer", exact: true })).toBeHidden();
});

test("a failed block check never expands a chat's expired Story into other Stories", async ({ page }) => {
    await signIn(page, "", async module => {
        const { DemoAPI } = await import(module);
        DemoAPI.prototype.getBlockedUsers = async () => { throw new Error("offline"); };
    }, modulePath("demo-api.js"));
    await page.evaluate(message => window.dispatchEvent(new CustomEvent("valid:open-story-message", { cancelable: true, detail: { message } })),
        MESSAGE({ story_id: "story-old", story_is_available: false }));
    await expect(page.locator("dialog.story-sequence-placeholder")).toContainText("Story unavailable", { timeout: 2000 });
    await expect(page.getByRole("dialog", { name: "Story viewer", exact: true })).toBeHidden();
});

for (const colorScheme of ["light", "dark"]) test("Story forwarding searches beyond 500 without listing blocked classmates in " + colorScheme, async ({ page }, info) => {
    await page.emulateMedia({ colorScheme });
    await signIn(page, "", async (path) => {
        const { DemoAPI } = await import(path);
        const read = DemoAPI.prototype.getClassmatesWithMetadata;
        DemoAPI.prototype.getClassmatesWithMetadata = async function (...args) {
            if (args[2] !== null) return read.apply(this, args);
            const classmates = Array.from({ length: 602 }, (_, i) => ({
                user_id: "student-" + i, username: "classmate" + i, first_name: i < 600 ? "Alex" : "Zoe", last_name: i < 600 ? "Hill " + i : "Reed",
            }));
            return { classmates, headers: new Headers({ "X-Classmates-Unlocked": "true" }) };
        };
        DemoAPI.prototype.getBlockedUsers = async () => [{ user_id: "student-600" }];
    }, modulePath("demo-api.js"));
    await page.getByRole("button", { name: "Noah Williams's Story, new" }).click();
    await page.locator(".story-reply").getByRole("button", { name: "Send Story" }).click();
    const share = page.getByRole("dialog", { name: "Share Story" });
    const people = share.getByRole("checkbox");
    await expect(people).toHaveCount(50, { timeout: 2500 });
    const more = share.getByRole("button", { name: "Load more" });
    await more.scrollIntoViewIfNeeded();
    await page.screenshot({ path: info.outputPath("story-directory-" + colorScheme + ".png"), scale: "css", animations: "disabled" });
    await more.click();
    await expect(people).toHaveCount(100);
    await share.getByRole("searchbox").fill("zoe");
    await expect(people).toHaveCount(1);
    await expect(people).toHaveValue("student-601");
    await people.check();
    await share.getByRole("searchbox").clear();
    await expect(people).toHaveCount(50);
    await expect(share.getByRole("button", { name: "Send to Zoe Reed" })).toBeEnabled();
});

test("Story forwarding stops before delivery if the signed-in session changes while opening a chat", async ({ page }) => {
    await signIn(page, "", async (path) => {
        const { DemoAPI } = await import(path);
        window.shareActions = [];
        DemoAPI.prototype.createChat = async function () {
            window.shareActions.push("create");
            this.sessionRevision = (this.sessionRevision || 0) + 1;
            return { id: "test-chat" };
        };
        DemoAPI.prototype.sendChatMessage = async () => { window.shareActions.push("send"); };
    }, modulePath("demo-api.js"));
    await page.getByRole("button", { name: "Noah Williams's Story, new" }).click();
    await page.locator(".story-reply").getByRole("button", { name: "Send Story" }).click();
    const share = page.getByRole("dialog", { name: "Share Story" });
    await share.locator("input[value='classmate-1']").check();
    await share.locator("input[value='classmate-3']").check();
    await share.getByRole("button", { name: "Send to 2" }).click();
    await expect(share).toBeHidden();
    expect(await page.evaluate(() => window.shareActions)).toEqual(["create"]);
});

test("a 9:16 Story and its caption sit in the camera's window; a wide photo is whole over a blurred copy", async ({ page }) => {
    await page.setViewportSize({ width: 412, height: 915 });
    const picture = (width, height) => ({ contentType: "image/svg+xml", body: `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><rect width="100%" height="100%" fill="teal"/></svg>` });
    await page.route("**/tall.svg", (route) => route.fulfill(picture(900, 1600)));
    await page.route("**/wide.svg", (route) => route.fulfill(picture(1200, 900)));
    await signIn(page, "", async module => {
        const { DemoAPI } = await import(module);
        const original = DemoAPI.prototype.getStories;
        DemoAPI.prototype.getStories = async function (...args) {
            const result = await original.apply(this, args);
            const noah = result.authors.find((author) => author.user_id === "classmate-2");
            noah.items = [{ ...noah.items[0], media_url: "/tall.svg", text_overlays: [{ text: "game night", x: 0.5, y: 0.75 }] }, { ...noah.items[0], id: "story-noah-wide", media_url: "/wide.svg" }];
            return result;
        };
    }, modulePath("demo-api.js"));
    await page.getByRole("button", { name: "Noah Williams's Story, new" }).click();
    const viewer = page.getByRole("dialog", { name: "Story viewer" });
    await expect(viewer.locator(".story-photo")).toBeVisible();
    const box = await viewer.locator(".story-window").boundingBox();
    expect(box.y).toBe(0);
    expect(box.height).toBeCloseTo(412 * 16 / 9, 0);
    const caption = await viewer.locator(".story-text-overlay").boundingBox();
    expect(caption.y + caption.height / 2).toBeCloseTo(box.height * 0.75, 0);
    await expect(viewer.locator(".story-backdrop")).toBeHidden();
    // The keyboard takes room from the reply bar, not from the picture.
    await viewer.locator(".story-reply input").focus();
    await page.setViewportSize({ width: 412, height: 560 });
    expect((await viewer.locator(".story-window").boundingBox()).height).toBeCloseTo(box.height, 0);
    await page.setViewportSize({ width: 412, height: 915 });
    await viewer.locator(".story-reply input").blur();
    await page.mouse.click(300, 400);
    await expect(viewer.locator(".story-backdrop")).toBeVisible({ timeout: 3000 });
    expect((await viewer.locator(".story-window").boundingBox()).height).toBeCloseTo(915, 1);
});

test("Back closes a Story and the sheets over it, one at a time, and ?story= goes with it", async ({ page }) => {
    await signIn(page);
    const viewer = page.getByRole("dialog", { name: "Story viewer" });
    const viewers = page.getByRole("dialog", { name: "Story viewers" });
    const share = page.getByRole("dialog", { name: "Share Story" });
    const noStory = () => expect.poll(() => page.evaluate(() => [new URLSearchParams(location.search).has("story"), Boolean(history.state?.sheet)])).toEqual([false, false]);
    await page.getByRole("button", { name: "Open Your Story", exact: true }).click();
    await expect(page).toHaveURL(/story=story-jules/);
    await viewer.locator("[data-story-viewers]").click();
    await expect(viewers).toBeVisible();
    await page.goBack();
    await expect(viewers).toBeHidden();
    await expect(viewer).toBeVisible();
    await viewer.locator(".story-owner-bar [data-share-story]").click();
    await expect(share).toBeVisible();
    await page.goBack();
    await expect(share).toBeHidden();
    await expect(viewer).toBeVisible();
    await page.goBack();
    await expect(viewer).toBeHidden();
    await noStory();
    // The close button takes its own entry along.
    await page.getByRole("button", { name: "Open Your Story", exact: true }).click();
    await viewer.getByRole("button", { name: "Close Story" }).click();
    await expect(viewer).toBeHidden();
    await noStory();
    // A link's own ?story= goes too.
    await page.evaluate(() => history.replaceState(history.state, "", `${location.pathname}?demo=1&stories=1&story=story-noah`));
    await page.getByRole("button", { name: "Open Your Story", exact: true }).click();
    await page.goBack();
    await expect(viewer).toBeHidden();
    await noStory();
});

test("a profile over a Story, then a chat from its viewers, leave no Story entry behind", async ({ page }) => {
    await signIn(page);
    const viewer = page.getByRole("dialog", { name: "Story viewer" });
    await page.getByRole("button", { name: "Noah Williams's Story, new" }).click();
    await viewer.locator("[data-story-author-profile]").click();
    await expect(page.locator("#classmateProfileDialog")).toBeVisible();
    await expect(viewer).toBeHidden();
    await page.goBack();
    await expect(viewer).toBeVisible();
    await page.goBack();
    await expect(viewer).toBeHidden();
    await expect(page.locator("#classmateProfileDialog")).toBeHidden();
    await expect(page).not.toHaveURL(/story=/);
    await page.getByRole("button", { name: "Open Your Story", exact: true }).click();
    await viewer.locator("[data-story-viewers]").click();
    await page.getByRole("button", { name: "Chat with Noah Williams" }).click();
    await expect(page.locator(".chat-room-screen")).toBeVisible();
    await page.waitForTimeout(300);
    await expect(page.locator(".chat-room-screen")).toBeVisible();
    expect(await page.evaluate(() => [location.search.includes("story="), Boolean(history.state?.sheet)])).toEqual([false, false]);
});
