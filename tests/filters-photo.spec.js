import { expect, test } from "@playwright/test";

// A photo taken with a filter somebody made: the review's own controls
// (photo-actions.js) and the sheet its Send photo opens (share.js's photo
// mode, with story-card.js).
test.use({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, serviceWorkers: "block" });

const shot = (page, name) => page.screenshot({ path: `artifacts/filters-photo/${name}.png`, animations: "disabled" });
const events = (page) => page.evaluate(() => window.__demoFilters.calls.filter(({ name }) => name === "event").map(({ detail }) => detail));

/** A camera of plain colour, so the app's own review can be reached. */
async function pretendCamera(page) {
    await page.addInitScript(() => {
        const camera = () => {
            const canvas = document.createElement("canvas"), brush = canvas.getContext("2d");
            canvas.width = 720; canvas.height = 1280;
            const paint = () => { brush.fillStyle = "#4facfe"; brush.fillRect(0, 0, 720, 1280); brush.fillStyle = "#ffd86f"; brush.fillRect(200, 300, 320, 420); };
            paint();
            const timer = setInterval(paint, 40), stream = canvas.captureStream(25), [track] = stream.getVideoTracks(), stop = track.stop.bind(track);
            track.getSettings = () => ({ facingMode: "user", width: 720, height: 1280 });
            track.getCapabilities = () => ({});
            track.applyConstraints = async () => {};
            track.stop = () => { clearInterval(timer); stop(); };
            return stream;
        };
        Object.defineProperty(navigator, "mediaDevices", { configurable: true, value: { getUserMedia: async ({ video }) => (video ? camera() : new MediaStream()), enumerateDevices: async () => [], addEventListener() {}, removeEventListener() {} } });
    });
}
async function signIn(page, { dark = false } = {}) {
    await page.route("https://validappcdn.com/**", (route) => route.abort());
    if (dark) await page.emulateMedia({ colorScheme: "dark" });
    await page.goto("/app/?demo=1&signin=1&stories=1&filters=1");
    await page.getByRole("button", { name: /^sign in$/i }).click();
    await expect(page.getByRole("button", { name: "Camera", exact: true })).toBeVisible({ timeout: 20_000 });
    if (dark) await page.evaluate(() => { document.documentElement.dataset.theme = "dark"; });
}
/** The camera's real review of a photo just taken, with the controls put in it as the camera does. */
async function review(page, options = {}) {
    await pretendCamera(page);
    await signIn(page, options);
    // Today's Memento is posted, so the Camera button is the everyday camera.
    await page.evaluate(() => { const now = new Date(); localStorage.setItem("valid.mementoPosted.demo-user", JSON.stringify({ date: `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`, chatIds: ["chat-friends", "chat-mateo"] })); });
    await page.reload();
    await page.getByRole("button", { name: /^sign in$/i }).click().catch(() => null);
    await page.getByRole("button", { name: "Camera", exact: true }).click();
    const camera = page.getByRole("dialog", { name: "Send media" }), shutter = camera.locator("[data-camera-shutter]");
    await expect(shutter).toBeEnabled({ timeout: 20_000 });
    await shutter.click();
    await expect(camera.locator(".chat-media-publish")).toBeEnabled();
    await page.evaluate(async (dark) => {
        if (dark) document.documentElement.dataset.theme = "dark";
        const { photoActions } = await import("/app/filters/photo-actions.js");
        const did = window.did = [];
        window.actions = photoActions({ saved: false, retake: () => did.push("retake"), save: () => did.push("save"), send: () => did.push("send"), post: () => did.push("post") });
        document.querySelector("[data-chat-media-dialog] .chat-media-editor").append(window.actions.element);
    }, options.dark === true);
    const panel = camera.getByRole("region", { name: "Photo preview" });
    await expect(panel).toBeVisible();
    return { camera, panel };
}

test("the review's controls: two big buttons, Save and Back, in place of the usual tools", async ({ page }) => {
    const { camera, panel } = await review(page);
    await expect(panel.getByRole("heading")).toHaveText("Photo preview");
    await expect(panel.getByRole("button")).toHaveText(["Send photo", "Post it", "Save photo", "Back to camera"]);
    for (const usual of [".chat-photo-tools", ".chat-review-tools", ".chat-media-review-actions"]) await expect(camera.locator(usual)).toBeHidden();
    await shot(page, "01-review");
    // It ends at the bottom of the screen, edge to edge, and the photo shows above it.
    const box = await panel.boundingBox(), height = page.viewportSize().height;
    expect([Math.round(box.x), Math.round(box.width), Math.round(box.y + box.height)]).toEqual([0, 390, height]);
    expect(box.height).toBeLessThan(200);
    const [send, post] = await Promise.all(["Send photo", "Post it"].map((name) => panel.getByRole("button", { name }).boundingBox()));
    expect(Math.abs(send.width - post.width)).toBeLessThan(1);
    expect([Math.round(send.y), Math.round(send.height)]).toEqual([Math.round(post.y), 52]);
    const size = (name) => panel.getByRole("button", { name }).evaluate((node) => parseFloat(getComputedStyle(node).fontSize));
    expect(await Promise.all(["Send photo", "Post it", "Save photo", "Back to camera"].map(size))).toEqual([18, 18, 14, 14]);
    expect(await panel.getByRole("heading").evaluate((node) => parseFloat(getComputedStyle(node).fontSize))).toBe(24);
    for (const name of ["Save photo", "Back to camera"]) expect((await panel.getByRole("button", { name }).boundingBox()).height).toBeGreaterThanOrEqual(44);

    // By keyboard, and none of them sends the review's form.
    for (const name of ["Send photo", "Post it", "Save photo", "Back to camera"]) { await panel.getByRole("button", { name }).focus(); await page.keyboard.press("Enter"); }
    expect(await page.evaluate(() => did)).toEqual(["send", "post", "save", "retake"]);
    await expect(page.locator("dialog[open]")).toHaveCount(1);

    await panel.getByRole("button", { name: "Send photo" }).click();
    await page.evaluate(() => actions.setWorking(true));
    for (const button of await panel.getByRole("button").all()) await expect(button).toBeDisabled();
    await expect(panel.getByRole("button", { name: "Send photo" })).toHaveAttribute("aria-busy", "true");
    await expect(panel.getByRole("button", { name: "Post it" })).toHaveAttribute("aria-busy", "false");
    await shot(page, "02-review-working");
    await page.evaluate(() => { actions.setWorking(false); actions.setSaved(true); });
    await expect(panel.getByRole("button", { name: "Photo saved." })).toBeDisabled();
    await expect(panel.getByRole("button", { name: "Send photo" })).toBeEnabled();
    await shot(page, "03-review-saved");
    await page.evaluate(() => actions.setSaved(false));
    await expect(panel.getByRole("button", { name: "Save photo" })).toBeEnabled();
    // Gone, the usual tools are back.
    await page.evaluate(() => actions.destroy());
    await expect(camera.locator(".chat-photo-tools")).toBeVisible();
    await expect(camera.locator(".chat-media-review-actions")).toBeVisible();
});

test("the review's controls with no Post it, dark, on a small phone", async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 568 });
    const { panel } = await review(page, { dark: true });
    await shot(page, "04-review-dark-small");
    const cut = () => panel.getByRole("button").evaluateAll((all) => all.filter((node) => node.scrollWidth > node.clientWidth || node.getBoundingClientRect().right > innerWidth).map((node) => node.textContent));
    expect(await cut()).toEqual([]);
    await page.evaluate(async () => {
        const { photoActions } = await import("/app/filters/photo-actions.js");
        actions.destroy();
        window.actions = photoActions({ saved: true, retake() {}, save() {}, send() {}, receipt: Object.assign(document.createElement("p"), { textContent: "receipt" }) });
        document.querySelector("[data-chat-media-dialog] .chat-media-editor").append(window.actions.element);
    });
    await expect(panel.getByRole("button")).toHaveText(["Send photo", "Photo saved.", "Back to camera"]);
    await expect(panel.locator("h2 + p")).toHaveText("receipt");
    expect((await panel.getByRole("button", { name: "Send photo" }).boundingBox()).width).toBeGreaterThan(270);
});

/** The sheet Send photo opens, over a stand-in for the review. `own`: with a filter of the account's own. */
async function photoSheet(page, { dark = false, own = false, story = true, share = "sent", broken = false } = {}) {
    await page.addInitScript((share) => {
        window.shares = [];
        if (share === "none") { Object.defineProperty(navigator, "canShare", { configurable: true, value: undefined }); return; }
        navigator.canShare = () => true;
        navigator.share = async (what) => { window.shares.push(what); if (window.shareFails) throw new DOMException("no", window.shareFails); if (window.holdShare) await new Promise((resolve) => { window.letGo = resolve; }); };
    }, share);
    await signIn(page, { dark });
    await page.evaluate(async ({ own, story, broken }) => {
        const [{ filtersAPI }, { DemoAPI }, { openPhotoShare }] = await Promise.all([import("/app/filters/api.js"), import("/app/demo-api.js"), import("/app/filters/share.js")]);
        const stage = document.createElement("dialog"), host = document.createElement("div");
        stage.className = "chat-sheet chat-camera-sheet"; stage.append(host); document.body.append(stage); stage.showModal();
        const canvas = document.createElement("canvas"), brush = canvas.getContext("2d");
        canvas.width = 720; canvas.height = 1280;
        brush.fillStyle = "#4facfe"; brush.fillRect(0, 0, 720, 1280); brush.fillStyle = "#ffd86f"; brush.fillRect(200, 300, 320, 420);
        const blob = broken ? new Blob(["not a picture"], { type: "image/jpeg" }) : await new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.9));
        const api = await filtersAPI({ demoMode: true }), chatAPI = new DemoAPI();
        chatAPI.user = { id: "demo-user", username: "demo_sam" };
        const t = window.t = { sent: [], started: [], chatAPI, api, user: "demo-user" };
        const createChat = chatAPI.createChat.bind(chatAPI);
        chatAPI.createChat = async (user, people, name, requestId) => { t.started.push([people[0], requestId]); if (t.offline) throw new Error("offline"); return createChat(user, people, name, requestId); };
        t.filter = own ? (await api.mine())[0] : (await api.browse()).filters.map(({ filter }) => filter).find(({ name }) => name === "Space cat");
        window.__demoFilters.calls.length = 0;
        // The camera's own part is hidden by now: the sheet goes in the review.
        t.context = { host: Object.assign(document.createElement("div"), { hidden: true }), camera: null, api, chatAPI, demoMode: true, getConfig: () => ({}), userId: () => t.user, toast() {}, haptic() {} };
        document.body.append(t.context.host);
        t.sheet = openPhotoShare(t.context, { host, photo: { blob, thumbnail: blob }, filter: t.filter, story, send: (to) => t.sent.push({ ...to, sheets: document.querySelectorAll(".filter-share[open]").length }) });
    }, { own, story, broken });
    const sheet = page.locator(".filter-share");
    await expect(sheet.locator(".filter-share-row").first()).toBeVisible();
    return sheet;
}
const title = (sheet) => sheet.getByRole("heading", { level: 2 });
const send = (sheet) => sheet.locator(".filter-share-send button");

test("Send photo: friends' chats, and people whose chats are started, then the camera sends it", async ({ page }) => {
    const sheet = await photoSheet(page);
    await expect(title(sheet)).toHaveText("Send to friends");
    await expect(sheet.locator(".filter-story-card img")).toBeVisible();
    await expect(sheet.locator(".filter-share-card")).toHaveText("PhotoYour photo");
    await expect(sheet.locator(".filter-share-chips button")).toHaveText(["More sharing options"]);
    await expect(sheet.getByText("Copy link")).toHaveCount(0);
    await expect(send(sheet)).toBeDisabled();
    const plate = await sheet.locator(".filter-plate.is-photo").boundingBox();
    expect([Math.round(plate.width), Math.round(plate.height)]).toEqual([72, 72]);
    const order = await sheet.locator(".filter-scroll > *").evaluateAll((all) => all.map((node) => node.className));
    expect(order.slice(0, 3)).toEqual(["filter-story", "filter-share-card", "filter-share-chips"]);
    await shot(page, "05-send-photo");

    await sheet.locator(".filter-share-strip button").first().click();
    // Someone with no chat yet.
    await sheet.getByRole("button", { name: /^Ava Patel/ }).click();
    await expect(send(sheet)).toHaveText("Send to 2 chats");
    await shot(page, "06-send-photo-chosen");

    // A chat that can't start keeps the sheet and the choice; the camera isn't told.
    await page.evaluate(() => { t.offline = true; });
    await send(sheet).click();
    await expect(sheet.getByText("Couldn't start a chat. Try again.")).toBeVisible();
    await expect(send(sheet)).toHaveText("Send to 2 chats");
    expect(await page.evaluate(() => t.sent)).toEqual([]);
    await page.evaluate(() => { t.offline = false; });
    await send(sheet).click();
    // As on the iPhone, there is no Sent step: the sheet goes and the camera does the rest.
    await expect(sheet).toHaveCount(0);
    await expect.poll(() => page.evaluate(() => t.sent.length)).toBe(1);
    const [sent] = await page.evaluate(() => t.sent), started = await page.evaluate(() => t.started);
    expect(sent).toMatchObject({ people: [], story: false, sheets: 0 });
    expect(new Set(sent.chatIds).size).toBe(2);
    expect(sent.chatIds.every((id) => typeof id === "string" && id)).toBe(true);
    expect(started.length).toBe(2);
    expect(started[0]).toEqual(started[1]);
    // Sending a photo isn't sharing its filter.
    expect(await events(page)).toEqual([]);
});

test("More sharing options hands the photo alone to the phone's share sheet", async ({ page }) => {
    const sheet = await photoSheet(page);
    await sheet.getByRole("button", { name: "More sharing options" }).click();
    await expect(title(sheet)).toHaveText("Share photo");
    await expect(sheet).toContainText("Choose an app for this photo.");
    await expect(sheet.getByText("Copy link")).toHaveCount(0);
    await shot(page, "07-share-photo");
    await page.evaluate(() => { window.shareFails = "AbortError"; });
    await sheet.getByRole("button", { name: "Open share sheet" }).click();
    await expect.poll(() => page.evaluate(() => shares.length)).toBe(1);
    await expect(sheet.locator(".filter-share-message")).toBeEmpty();
    await page.evaluate(() => { window.shareFails = null; });
    await sheet.getByRole("button", { name: "Open share sheet" }).click();
    await expect.poll(() => page.evaluate(() => shares.length)).toBe(2);
    expect(await page.evaluate(() => { const { files, ...rest } = shares[1]; return [Object.keys(rest), files.length, files[0].type, files[0].name.endsWith(".jpg")]; })).toEqual([[], 1, "image/jpeg", true]);
    expect(await events(page)).toEqual([]);
    // Back is one step, then out.
    await page.keyboard.press("Escape");
    await expect(title(sheet)).toHaveText("Send to friends");
    await page.goBack();
    await expect(sheet).toHaveCount(0);
    expect(await page.evaluate(() => t.sent)).toEqual([]);
});

test("the story card: the photo with the filter's name, to each app, counted as the filter's", async ({ page }) => {
    const sheet = await photoSheet(page), story = sheet.getByRole("region", { name: "Share to your story" });
    await expect(story).toContainText("Try this filter on Valid");
    await expect(story.locator(".filter-story-apps button")).toHaveText(["Snapchat", "Instagram", "TikTok", "Messages", "More"]);
    expect(await story.locator(".filter-story-apps button").evaluateAll((all) => all.map((node) => node.getAttribute("aria-label")))).toEqual(["Share, Snapchat", "Share to Instagram Stories", "Share, TikTok", "Share, Messages", "Share, More"]);
    const card = story.getByRole("img", { name: "Story card preview" });
    await expect(card).toBeVisible();
    const plate = await story.locator(".filter-story-card").boundingBox();
    expect([Math.round(plate.width), Math.round(plate.height)]).toEqual([72, 128]);
    // The card is 9:16 and really has the photo on it.
    const drawn = await card.evaluate(async (image) => {
        await image.decode();
        const canvas = document.createElement("canvas"), brush = canvas.getContext("2d");
        canvas.width = image.naturalWidth; canvas.height = image.naturalHeight; brush.drawImage(image, 0, 0);
        const { data } = brush.getImageData(0, 0, canvas.width, canvas.height);
        let blue = 0, yellow = 0;
        for (let i = 0; i < data.length; i += 4) {
            if (Math.abs(data[i] - 79) < 12 && Math.abs(data[i + 1] - 172) < 12 && data[i + 2] > 240) blue++;
            if (data[i] > 240 && Math.abs(data[i + 1] - 216) < 12 && Math.abs(data[i + 2] - 111) < 16) yellow++;
        }
        return { ratio: canvas.width / canvas.height, blue: blue / (data.length / 4), yellow: yellow / (data.length / 4) };
    });
    expect(drawn.ratio).toBeCloseTo(9 / 16, 2);
    expect(drawn.blue).toBeGreaterThan(0.05);
    expect(drawn.yellow).toBeGreaterThan(0.02);
    const faces = await story.locator(".filter-story-app").evaluateAll((all) => all.map((node) => { const box = node.getBoundingClientRect(); return [Math.round(box.width), Math.round(box.height)]; }));
    expect(faces).toEqual(Array(5).fill([46, 46]));

    // One at a time; the one under way says so.
    await page.evaluate(() => { window.holdShare = true; });
    await story.getByRole("button", { name: "Share, Snapchat" }).click();
    await expect(story.getByRole("button", { name: "Share, Snapchat" })).toHaveAttribute("aria-busy", "true");
    await expect(story.getByRole("button", { name: "Share, More" })).toBeDisabled();
    await shot(page, "08-story-card-busy");
    await page.evaluate(() => { window.holdShare = false; window.letGo(); });
    await expect(story.getByRole("button", { name: "Share, Snapchat" })).toBeEnabled();
    await expect.poll(async () => (await events(page)).length).toBe(1);
    expect((await events(page))[0]).toMatchObject({ kind: "shared" });
    for (const name of ["Share, Messages", "Share, More"]) { await story.getByRole("button", { name }).click(); await expect(story.getByRole("button", { name })).toBeEnabled(); }
    const link = await page.evaluate(() => t.filter.shareURL);
    expect(link).toBe("https://validapp.lol/f/demo-filter-2");
    expect(await page.evaluate(() => shares.map(({ text = null, files }) => [text, files[0].name]))).toEqual([[null, "filter.jpg"], [`Try this filter on Valid \u2728 ${link}`, "filter.jpg"], [link, "filter.jpg"]]);
    // Closed without sharing: nothing said, nothing counted.
    const counted = (await events(page)).length;
    await page.evaluate(() => { window.shareFails = "AbortError"; });
    await story.getByRole("button", { name: "Share, TikTok" }).click();
    await expect.poll(() => page.evaluate(() => shares.length)).toBe(4);
    await expect(story.locator(".filter-story-note")).toBeEmpty();
    await page.evaluate(() => { window.shareFails = "InvalidStateError"; });
    await story.getByRole("button", { name: "Share, TikTok" }).click();
    await expect(story.getByText("The share sheet couldn't open. Try again.")).toBeVisible();
    await shot(page, "09-story-card-failed");
    expect((await events(page)).length).toBe(counted);
});

test("your own filter's card says so; with no share sheet the card downloads and the photo has no sharing options", async ({ page }) => {
    const sheet = await photoSheet(page, { own: true, share: "none" }), story = sheet.getByRole("region", { name: "Share to your story" });
    await expect(story).toContainText("Try my filter on Valid");
    await expect(sheet.locator(".filter-share-chips")).toHaveCount(0);
    const saved = page.waitForEvent("download");
    await story.getByRole("button", { name: "Share to Instagram Stories" }).click();
    expect((await saved).suggestedFilename()).toBe("filter.jpg");
    await expect(story).toContainText("Download started.");
    expect(await events(page)).toEqual([]);
});

test("a card that can't be drawn says so, and the photo can still be sent; it can be left out", async ({ page }) => {
    const sheet = await photoSheet(page, { broken: true });
    await expect(sheet.getByText("Your card couldn't be prepared. Try again.")).toBeVisible();
    for (const button of await sheet.locator(".filter-story-apps button").all()) await expect(button).toBeDisabled();
    await sheet.locator(".filter-share-strip button").first().click();
    await send(sheet).click();
    await expect(sheet).toHaveCount(0);
    await expect.poll(() => page.evaluate(() => t.sent.length)).toBe(1);
    await page.evaluate(async () => { const { openPhotoShare } = await import("/app/filters/share.js"); openPhotoShare(t.context, { host: document.querySelector(".chat-camera-sheet[open] > div"), photo: { blob: new Blob([]) }, filter: t.filter, story: false, send() {} }); });
    await expect(sheet.locator(".filter-share-row").first()).toBeVisible();
    await expect(sheet.locator(".filter-story")).toHaveCount(0);
});

test("dark, and small", async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 568 });
    const sheet = await photoSheet(page, { dark: true });
    await expect(sheet.locator(".filter-story-card img")).toBeVisible();
    await shot(page, "10-send-photo-dark-small");
    expect(await sheet.evaluate((node) => node.querySelector(".filter-scroll").scrollWidth <= node.querySelector(".filter-scroll").clientWidth)).toBe(true);
    // The apps' names don't run into each other.
    const labels = await sheet.locator(".filter-story-apps button > span:last-child").evaluateAll((all) => all.map((node) => { const line = document.createRange(); line.selectNodeContents(node); const { left, right } = line.getBoundingClientRect(); return { left, right }; }));
    for (let i = 1; i < labels.length; i++) expect(labels[i].left).toBeGreaterThan(labels[i - 1].right);
});
