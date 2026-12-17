import { expect, test } from "@playwright/test";
import { BUNDLED } from "./fixtures/app-modules.js";

// The Memento share card (ViewerMementoShareBar, MementoShareFlow): the
// recap's share tray under a full-screen Memento. "share" hands the card and
// its invite link to the share sheet (destination "system"); "save" saves the
// photo with its badge (destination "save"). Chrome here has no FaceDetector,
// so, as on the iPhone when face detection fails, it always asks first.

async function stubShareSheet(page) {
    await page.addInitScript(() => {
        window.sharedCards = [];
        navigator.canShare = (data) => Boolean(data?.files?.length);
        navigator.share = async (data) => {
            const bitmap = await createImageBitmap(data.files[0]);
            window.sharedCards.push({ text: data.text || null, name: data.files[0].name, type: data.files[0].type, width: bitmap.width, height: bitmap.height });
        };
    });
}

async function recordShares(page) {
    await page.evaluate(async () => {
        const { DemoAPI } = await import("/app/demo-api.js");
        window.shareCalls = { created: [], sent: [] };
        const create = DemoAPI.prototype.createMementoShare;
        DemoAPI.prototype.createMementoShare = async function (...args) { window.shareCalls.created.push(structuredClone(args[1])); return create.apply(this, args); };
        const sent = DemoAPI.prototype.markMementoShareSent;
        DemoAPI.prototype.markMementoShareSent = async function (...args) { window.shareCalls.sent.push(args[1]); return sent.apply(this, args); };
    });
}

async function openPageViewer(page, query = "", name = "Noah Williams") {
    await page.goto(`/app/?demo=1&signin=1${query}`);
    await recordShares(page);
    await page.getByRole("button", { name: /^sign in$/i }).click();
    await page.getByRole("button", { name: "Chats", exact: true }).click();
    await page.getByRole("button", { name: /Noah Williams/ }).click();
    await page.locator("[data-open-memento-gallery]").click();
    await page.getByRole("dialog", { name: "Mementos", exact: true }).getByRole("button", { name: `Open ${name}'s Memento full screen` }).click();
    const viewer = page.getByRole("dialog", { name: "Memento", exact: true });
    await expect(viewer.getByRole("group", { name: "share" })).toBeVisible();
    return viewer;
}

test("share: a friend's Memento goes to the share sheet as the card with its link, after the face choice", async ({ page }) => {
    await stubShareSheet(page);
    const viewer = await openPageViewer(page);
    const tray = viewer.getByRole("group", { name: "share" });
    await expect(tray.getByRole("button", { name: "share" })).toBeVisible();
    await expect(tray.getByRole("button", { name: "save" })).toBeVisible();
    await tray.getByRole("button", { name: "share" }).click();
    const faces = page.getByRole("dialog", { name: "There are other faces in this Memento" });
    await expect(faces.getByRole("button", { name: "Selfie only" })).toBeVisible();
    await expect(faces.getByRole("button", { name: "Cancel" })).toBeVisible();
    await faces.getByRole("button", { name: "Blur faces" }).click();
    await expect(viewer.getByText("shared", { exact: true })).toBeVisible();
    const cards = await page.evaluate(() => window.sharedCards);
    expect(cards).toEqual([{ text: "Memento on Valid 📸 https://validapp.lol/m/share-1", name: "memento.jpg", type: "image/jpeg", width: 1080, height: 1920 }]);
    const calls = await page.evaluate(() => window.shareCalls);
    expect(calls.created).toHaveLength(1);
    expect(calls.created[0]).toMatchObject({ destination: "system", owner_user_id: "classmate-2" });
    expect(calls.created[0].ledger_date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(calls.sent).toEqual(["share-1"]);
});

test("save: your own Memento downloads with your badge; Cancel on the face choice shares nothing", async ({ page }) => {
    const viewer = await openPageViewer(page, "", "Jules Rivera");
    const tray = viewer.getByRole("group", { name: "share" });
    await tray.getByRole("button", { name: "save" }).click();
    await page.getByRole("dialog", { name: "There are other faces in this Memento" }).getByRole("button", { name: "Cancel" }).click();
    expect((await page.evaluate(() => window.shareCalls)).sent).toEqual([]);
    const download = page.waitForEvent("download");
    await tray.getByRole("button", { name: "save" }).click();
    await page.getByRole("dialog", { name: "There are other faces in this Memento" }).getByRole("button", { name: "Selfie only" }).click();
    expect((await download).suggestedFilename()).toBe("memento.jpg");
    await expect(viewer.getByText("saved", { exact: true })).toBeVisible();
    const calls = await page.evaluate(() => window.shareCalls);
    expect(calls.created.at(-1).destination).toBe("save");
    expect(calls.created.at(-1).owner_user_id).toBeUndefined();
    expect(calls.sent).toEqual(["share-2"]);
});

for (const [mode, words] of [["limit", "You’ve reached your share limit. Try again later."], ["held", "This Memento can't be shared outside Valid."]]) {
    test(`the server's ${mode} refusal is said above the row, which stays`, async ({ page }) => {
        const viewer = await openPageViewer(page, `&mementoshare=${mode}`);
        await viewer.getByRole("group", { name: "share" }).getByRole("button", { name: "save" }).click();
        await expect(viewer.getByText(words)).toBeVisible();
        await expect(viewer.getByRole("group", { name: "share" }).getByRole("button", { name: "save" })).toBeEnabled();
        expect((await page.evaluate(() => window.shareCalls)).sent).toEqual([]);
    });
}

test("while the card is screened it says so and tries again", async ({ page }) => {
    const viewer = await openPageViewer(page, "&mementoshare=screening");
    await viewer.getByRole("group", { name: "share" }).getByRole("button", { name: "save" }).click();
    await expect(viewer.getByText("Getting your card ready…")).toBeVisible();
    await expect(page.getByRole("dialog", { name: "There are other faces in this Memento" })).toBeVisible({ timeout: 8_000 });
});

test("off with the flag: no share row", async ({ page }) => {
    await page.goto("/app/?demo=1&signin=1&mementoshare=off");
    await page.getByRole("button", { name: /^sign in$/i }).click();
    await page.getByRole("button", { name: "Chats", exact: true }).click();
    await page.getByRole("button", { name: /Noah Williams/ }).click();
    await page.locator("[data-open-memento-gallery]").click();
    await page.getByRole("dialog", { name: "Mementos", exact: true }).getByRole("button", { name: "Open Noah Williams's Memento full screen" }).click();
    const viewer = page.getByRole("dialog", { name: "Memento", exact: true });
    await expect(viewer.getByText("Noah Williams · ", { exact: false })).toBeVisible();
    await expect(viewer.getByRole("group", { name: "share" })).toHaveCount(0);
});

test("a Memento opened from its chat bubble has the row, and its add-to-message button says Send", async ({ page }) => {
    await page.goto("/app/?demo=1&signin=1");
    await page.getByRole("button", { name: /^sign in$/i }).click();
    await page.getByRole("button", { name: "Chats", exact: true }).click();
    await page.getByRole("button", { name: /Noah Williams/ }).click();
    await page.locator('[data-message-id="msg-n2"] [data-view-memento]').click();
    const viewer = page.getByRole("dialog", { name: "Chat media" });
    await expect(viewer.getByRole("group", { name: "share" })).toBeVisible();
    await expect(viewer.getByRole("button", { name: "Send", exact: true })).toBeVisible();
    await expect(viewer.getByRole("button", { name: "Share", exact: true })).toHaveCount(0);
    await viewer.getByRole("button", { name: "Close" }).click();
    await expect(page.locator("[data-viewer-memento-share] *")).toHaveCount(0);
});

test.describe("the rules", () => {
    test.skip(BUNDLED, "The release bundle folds this module into its chunk.");
    test("refusal words, the card's time line, the badge handle and the face decision", async ({ page }) => {
        await page.goto("/app/?demo=1");
        const result = await page.evaluate(async () => {
            const { shareErrorText, cardDetail, badgeHandle, faceDecision } = await import("/app/memento/share.js");
            const refusal = (code) => shareErrorText({ detail: { code, message: "server words" } });
            return {
                refusals: ["memento_share_screening", "memento_share_not_visible", "memento_share_no_memento", "memento_share_held", "memento_share_limit", "other"].map(refusal),
                details: [cardDetail({ ledgerDate: "2026-12-17", tag: { status: "on_time" } }), cardDetail({ ledgerDate: "2026-12-17", tag: { status: "late" } }), cardDetail({})],
                handles: [badgeHandle("jules"), badgeHandle("@jules"), badgeHandle("  "), badgeHandle(null)],
                faces: [faceDecision({ frontIsPrimary: false, backFaces: [] }), faceDecision({ frontIsPrimary: false, backFaces: [{}] }), faceDecision({ frontIsPrimary: null, backFaces: null })],
            };
        });
        expect(result.refusals).toEqual([
            "Your card is still getting ready. Try again in a minute.",
            "This Memento is no longer available to share.",
            "This Memento is no longer available to share.",
            "This Memento can't be shared outside Valid.",
            "You’ve reached your share limit. Try again later.",
            "server words",
        ]);
        expect(result.details[0]).toMatch(/ · On time$/);
        expect(result.details[1]).toMatch(/ · Late$/);
        expect(result.details[2]).toBeNull();
        expect(result.handles).toEqual(["@jules", "@jules", null, null]);
        expect(result.faces).toEqual([{ ask: false }, { ask: true, options: ["selfie", "blur"] }, { ask: true, options: ["blur"] }]);
    });
});
