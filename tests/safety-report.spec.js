import { test, expect } from "@playwright/test";
import { modulePath } from "./fixtures/app-modules.js";

// Reporting with the iPhone app's categories (iOS ReportFlowView,
// Models/ReportCategory.swift): pick what's going on, then optionally say
// more and add a photo, and send from the sheet. The demo API records what
// each request would carry (window.__demoSafetyCalls).

const USER_CATEGORIES = [
    "Bullying or harassment", "Threats or feeling unsafe", "Self-harm or suicide", "Nudity or sexual content",
    "Hate speech or slurs", "Pretending to be someone", "Spam or scam", "Something else",
];

async function openMayaProfile(page, query = "") {
    await page.goto(`/app/?demo=1&signin=1&nominations=1${query}`);
    await page.getByRole("button", { name: /^sign in$/i }).click();
    await page.getByRole("button", { name: "School", exact: true }).click();
    await page.getByRole("button", { name: "Open Maya Chen’s profile." }).click();
    const profile = page.locator("#classmateProfileDialog");
    await expect(profile).toBeVisible();
    await profile.getByRole("button", { name: "More profile actions" }).click();
    await page.locator("dialog.safety-action-sheet[open]").getByRole("button", { name: "Report", exact: true }).click();
    await expect(page.getByRole("dialog", { name: "Report Maya" })).toBeVisible();
    // The details step is titled with the chosen category, so follow the sheet itself.
    return page.locator("dialog.report-flow");
}

const calls = (page) => page.evaluate(() => window.__demoSafetyCalls || []);

test("a profile report offers iOS's eight categories, then details, and reports and blocks", async ({ page }) => {
    const sheet = await openMayaProfile(page);
    await expect(sheet.getByText("What's going on?")).toBeVisible();
    await expect(sheet.locator("[data-report-category]")).toHaveText(USER_CATEGORIES);
    await sheet.getByRole("button", { name: "Pretending to be someone" }).click();
    await expect(sheet).toContainText("A human will review your report, and this account will be blocked for you.");
    await sheet.getByPlaceholder("Add details (optional)").fill("Using my photos");
    // Back keeps what was typed.
    await sheet.getByRole("button", { name: "Back to categories" }).click();
    await sheet.getByRole("button", { name: "Pretending to be someone" }).click();
    await expect(sheet.getByPlaceholder("Add details (optional)")).toHaveValue("Using my photos");
    await sheet.getByRole("button", { name: "Report & Block" }).click();
    await expect(sheet).toBeHidden();
    await expect(page.locator("#classmateProfileDialog")).toBeHidden();
    expect(await calls(page)).toEqual([{ kind: "reportUser", reportedUserId: expect.any(String), reason: "Using my photos", category: "impersonation" }]);
});

test("self-harm shows where to get help now, with 988 call and text links", async ({ page }) => {
    const sheet = await openMayaProfile(page);
    await sheet.getByRole("button", { name: "Self-harm or suicide" }).click();
    await expect(sheet).toContainText("If someone might be in danger right now, call 911. You can call or text 988 any time to talk to someone.");
    await expect(sheet.getByRole("link", { name: "Call 988" })).toHaveAttribute("href", "tel:988");
    await expect(sheet.getByRole("link", { name: "Text 988" })).toHaveAttribute("href", "sms:988");
    await sheet.getByRole("button", { name: "Report & Block" }).click();
    await expect(sheet).toBeHidden();
    const [report] = await calls(page);
    expect(report).toMatchObject({ kind: "reportUser", category: "self_harm" });
    expect(report.reason ?? null).toBeNull();
});

test("nudity never offers a photo, and says not to screenshot", async ({ page }) => {
    const sheet = await openMayaProfile(page);
    await sheet.getByRole("button", { name: "Nudity or sexual content" }).click();
    await expect(sheet).toContainText("Don't screenshot or forward nude images, even as proof.");
    await expect(sheet.getByText("Add a photo (optional)")).toHaveCount(0);
    await sheet.getByRole("button", { name: "Back to categories" }).click();
    await sheet.getByRole("button", { name: "Bullying or harassment" }).click();
    await expect(sheet.getByText("Add a photo (optional)")).toBeVisible();
    await expect(sheet).toContainText("Only Valid's safety team sees it, and it's deleted when your report is closed.");
});

async function attachProof(sheet) {
    const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");
    await sheet.locator("[data-report-photo-input]").setInputFiles({ name: "proof.png", mimeType: "image/png", buffer: png });
    await expect(sheet.getByText("Photo added")).toBeVisible();
}

test("an added photo is uploaded first and named by the report", async ({ page }) => {
    const sheet = await openMayaProfile(page);
    await sheet.getByRole("button", { name: "Threats or feeling unsafe" }).click();
    await expect(sheet).toContainText("If you're in danger right now, call 911 and tell an adult you trust.");
    await attachProof(sheet);
    await sheet.getByRole("button", { name: "Report & Block" }).click();
    await expect(sheet).toBeHidden();
    const [upload, report] = await calls(page);
    expect(upload).toMatchObject({ kind: "uploadReportPhoto", type: "image/jpeg" });
    expect(report).toMatchObject({ kind: "reportUser", category: "threat", photoId: "00000000-0000-4000-8000-0000000000aa" });
});

test("a report photo finishing after session expiry cannot submit a report", async ({ page }) => {
    const sheet = await openMayaProfile(page);
    await sheet.getByRole("button", { name: "Threats or feeling unsafe" }).click();
    await attachProof(sheet);
    await page.evaluate(async path => {
        const { DemoAPI } = await import(path);
        const upload = DemoAPI.prototype.uploadReportPhoto;
        DemoAPI.prototype.uploadReportPhoto = async function (...args) {
            const result = await upload.apply(this, args);
            await new Promise(resolve => {
                window.expireAndFinishPhoto = () => {
                    this.clearSession();
                    this.sessionRevision = (this.sessionRevision || 0) + 1;
                    window.dispatchEvent(new Event("valid:session-expired"));
                    resolve();
                };
            });
            return result;
        };
    }, modulePath("demo-api.js"));
    await sheet.getByRole("button", { name: "Report & Block" }).click();
    await page.waitForFunction(() => !!window.expireAndFinishPhoto);
    await page.evaluate(() => window.expireAndFinishPhoto());
    await expect(sheet).toHaveCount(0);
    expect((await calls(page)).map(call => call.kind)).toEqual(["uploadReportPhoto"]);
});

test("no photo row when the server's report photos are off", async ({ page }) => {
    const sheet = await openMayaProfile(page, "&reportphotos=0");
    await sheet.getByRole("button", { name: "Bullying or harassment" }).click();
    await expect(sheet.getByText("Add a photo (optional)")).toHaveCount(0);
});

test("a failed send stays open with the error and what was typed", async ({ page }) => {
    const sheet = await openMayaProfile(page);
    await page.evaluate(() => { window.__demoSafetyFailure = { reportUser: { status: 500 } }; });
    await sheet.getByRole("button", { name: "Spam or scam" }).click();
    await sheet.getByPlaceholder("Add details (optional)").fill("Selling stuff");
    await sheet.getByRole("button", { name: "Report & Block" }).click();
    await expect(sheet.getByRole("alert")).toHaveText("The user could not be reported. Please try again.");
    await expect(sheet.getByPlaceholder("Add details (optional)")).toHaveValue("Selling stuff");
    await page.evaluate(() => { window.__demoSafetyFailure = null; });
    await sheet.getByRole("button", { name: "Report & Block" }).click();
    await expect(sheet).toBeHidden();
});

test("a question report sends its category and only the question's seven", async ({ page }) => {
    await page.goto("/app/?demo=1&signin=1");
    await page.getByRole("button", { name: /^sign in$/i }).click();
    await page.locator("[data-feed-detail='9001']").click();
    const detail = page.locator("#feedDetailDialog");
    await detail.getByRole("button", { name: "More poll actions" }).click();
    await detail.getByRole("menuitem", { name: "Report a Safety Issue" }).click();
    await expect(page.getByRole("dialog", { name: "Report this question" })).toBeVisible();
    const sheet = page.locator("dialog.report-flow");
    await expect(sheet.locator("[data-report-category]")).toHaveText([
        "Bullying or harassment", "Nudity or sexual content", "Hate speech or slurs", "Threats or feeling unsafe",
        "Self-harm or suicide", "Spam or scam", "Something else",
    ]);
    await sheet.getByRole("button", { name: "Hate speech or slurs" }).click();
    await expect(sheet).toContainText("It's hidden across your feeds and sent for review.");
    await expect(sheet.getByText("Add a photo (optional)")).toHaveCount(0);
    await sheet.getByRole("button", { name: "Send Report" }).click();
    await expect(page.locator("#toast")).toContainText("Question reported");
    expect(await calls(page)).toEqual([{ kind: "reportQuestion", questionId: expect.any(Number), reason: null, category: "hate" }]);
});

test("a report waiting for its stylesheet cannot open over the next session", async ({ page }) => {
    await page.goto("/app/?demo=1&signin=1");
    const opened = await page.evaluate(async path => {
        const { reportPerson, ensureSafetyStylesheet } = await import(path);
        const api = { sessionRevision: 1 };
        const pending = reportPerson({ api, viewerId: "a", reportedUserId: "b", firstName: "Demo" });
        api.sessionRevision++;
        await ensureSafetyStylesheet();
        const dialog = document.querySelector("dialog.report-flow[open]");
        dialog?.close();
        await pending;
        return Boolean(dialog);
    }, modulePath("safety/index.js"));
    expect(opened).toBe(false);
});
