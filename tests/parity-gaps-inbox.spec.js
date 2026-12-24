import { expect, test } from "@playwright/test";

// The Inbox, a poll's page and the God Mode paywall, held to the iPhone's layout and words.

async function signIn(page, query = "") {
    await page.goto(`/app/?demo=1&signin=1${query}`);
    await page.getByRole("button", { name: /^sign in$/i }).first().click();
    await expect(page.locator("#feedList [data-feed-detail]").first()).toBeVisible();
}

test.describe("poll page", () => {
    test.use({ viewport: { width: 390, height: 664 }, reducedMotion: "reduce" });

    const open = async (page, id) => {
        await signIn(page, "&nominations=1");
        if (id === "9010") await page.locator('.segment[data-feed="school"]').click();
        await page.locator(`[data-feed-detail="${id}"] .feed-question`).click();
        await page.evaluate(() => document.fonts.ready);
        return page.locator("#feedDetailDialog");
    };
    const top = async (locator) => (await locator.boundingBox()).y;

    // QuestionDetailView.pollPage: the question sits above the scroll.
    test("the question and who asked it stay put while the poll scrolls", async ({ page }) => {
        const detail = await open(page, "9001");
        const question = detail.locator(".feed-detail-prompt");
        const art = detail.locator(".feed-detail-art");
        await expect(question).toBeInViewport({ ratio: 1 });
        const [questionTop, artTop] = [await top(question), await top(art)];
        await detail.getByRole("button", { name: "Send poll" }).scrollIntoViewIfNeeded();
        await expect(detail.getByRole("button", { name: "Send poll" })).toBeInViewport({ ratio: 1 });
        expect(await top(art)).toBeLessThan(artTop - 40);
        expect(await top(question)).toBeCloseTo(questionTop, 0);
        await expect(question).toBeInViewport({ ratio: 1 });
        // The next poll opens at its top.
        await detail.getByRole("button", { name: "Back" }).click();
        await page.locator('[data-feed-detail="9001"] .feed-question').click();
        await expect.poll(() => top(art)).toBeCloseTo(artTop, 0);
    });

    test("a nomination's question scrolls with its card", async ({ page }) => {
        const detail = await open(page, "9010");
        const question = detail.locator(".feed-detail-prompt");
        const questionTop = await top(question);
        await detail.getByRole("button", { name: "Send poll" }).scrollIntoViewIfNeeded();
        expect(await top(question)).toBeLessThan(questionTop - 40);
    });

    test("very large text leaves half the page to the poll", async ({ page }) => {
        const detail = await open(page, "9001");
        await detail.locator(".feed-detail-prompt > h3").evaluate((node) => { node.style.fontSize = "120px"; });
        const share = detail.getByRole("button", { name: "Share poll to Snapchat" });
        await share.scrollIntoViewIfNeeded();
        await expect(share).toBeInViewport({ ratio: 1 });
    });
});

test.describe("Inbox rows", () => {
    test.use({ viewport: { width: 390, height: 844 } });
    const boxes = (row, selectors) => row.evaluate((node, list) => list.map((selector) => node.querySelector(selector).getBoundingClientRect().toJSON()), selectors);

    // AnonymousQuestionFeedRow: the message, then a red dot while it is new, who it is from and when.
    test("an Ask Me message comes before who sent it", async ({ page }) => {
        await signIn(page);
        const row = page.locator('[data-anonymous-question="ask-demo-1"]');
        await expect(row.locator(".anonymous-row-copy > *")).toHaveText(["What is something you are genuinely proud of this year?", "From Instagram · 18m ago"]);
        await expect(row.getByRole("img", { name: "New" })).toHaveCSS("background-color", "rgb(255, 59, 48)");
        await expect(row.locator(".inbox-content-badge")).toHaveText("ASK ME");
        const opened = page.locator('[data-anonymous-question="ask-demo-2"]');
        await expect(opened.locator(".anonymous-row-meta")).toHaveText("From a Valid member · 2h ago");
        await expect(opened.getByRole("img", { name: "New" })).toHaveCount(0);
        // The Ask Me list doesn't tag its own rows.
        await page.locator('[data-inbox-filter="ask_me"]').click();
        await expect(row).toBeVisible();
        await expect(row.locator(".inbox-content-badge")).toHaveCount(0);
    });

    // FeedItemRow.detailRow and tbhDetailRow: 22pt from the row's end, on the last line.
    for (const [name, selector, line, time] of [
        ["poll", '[data-feed-detail="9001"]', ".feed-answer", /^\dm ago$/],
        ["TBH", '[data-tbh-detail="received:tbh-response-1"]', ".tbh-feed-meta > span", /^2\dm ago$/],
    ]) test(`a ${name} row says when at its bottom right`, async ({ page }) => {
        await signIn(page);
        const row = page.locator(selector);
        await expect(row.locator("time")).toHaveText(time);
        await page.evaluate(() => document.fonts.ready);
        const [when, from, reaction] = await boxes(row, ["time", line, ".reaction-control"]);
        expect(when.top).toBeGreaterThanOrEqual(reaction.bottom);
        expect(when.left).toBeGreaterThanOrEqual(from.right);
        expect(Math.abs(when.top - from.top)).toBeLessThanOrEqual(3);
        expect(reaction.right - when.right).toBeCloseTo(22, 0);
    });

    for (const width of [320, 390]) test(`a long TBH stops at two lines at ${width}`, async ({ page }) => {
        await page.setViewportSize({ width, height: 844 });
        await signIn(page);
        const body = page.locator('[data-tbh-detail="received:tbh-response-1"] .tbh-feed-body');
        await expect(body).toContainText("You make every group project more fun");
        const { lines, cut } = await body.evaluate((node) => ({
            lines: node.clientHeight / Number.parseFloat(getComputedStyle(node).lineHeight), cut: node.scrollHeight > node.clientHeight,
        }));
        expect(Math.round(lines)).toBe(2);
        expect(cut).toBe(true);
        expect(await page.locator("#feedList").evaluate((list) => list.scrollWidth <= list.clientWidth)).toBe(true);
    });
});

test.describe("God Mode paywall", () => {
    test.use({ viewport: { width: 390, height: 844 }, reducedMotion: "reduce" });

    const openPaywall = async (page, query = "") => {
        await signIn(page, query);
        await page.locator('[data-feed-detail="9001"] .feed-question').click();
        await page.getByRole("button", { name: "Get God Mode to Reveal who sent this" }).click();
        const pitch = page.locator("#godModePitchDialog");
        await expect(pitch.locator("[data-start-god-mode]")).toBeVisible();
        await page.evaluate(() => document.fonts.ready);
        return pitch;
    };

    for (const height of [844, 740]) test(`the renewal terms are on screen without scrolling at ${height} tall`, async ({ page }) => {
        await page.setViewportSize({ width: 390, height });
        const pitch = await openPaywall(page);
        await expect(pitch.locator(".god-mode-terms")).toContainText("renews every year until you cancel");
        await expect(pitch.locator(".god-mode-terms")).toBeInViewport({ ratio: 1 });
        await expect(pitch.locator("[data-start-god-mode]")).toBeInViewport({ ratio: 1 });
        expect(await pitch.evaluate((node) => node.scrollHeight - node.clientHeight)).toBeLessThanOrEqual(1);
        // GodModeBenefitCard: the heading is in the card, and only a short screen loses its picture.
        await expect(pitch.locator(".god-mode-benefit-card").first()).toContainText(/See who likes you with\s*God Mode/);
        await expect(pitch.locator(".god-mode-reveal-preview")).toBeVisible({ visible: height === 844 });
    });

    for (const theme of ["light", "dark"]) test(`the plan, Start and Maybe later look as on iPhone, ${theme}`, async ({ page }) => {
        await page.emulateMedia({ colorScheme: theme });
        const pitch = await openPaywall(page);
        const outline = await pitch.evaluate((node) => {
            const probe = node.appendChild(document.createElement("i"));
            probe.style.color = "var(--outline)";
            const { color } = getComputedStyle(probe);
            probe.remove();
            return color;
        });
        const [yearly, weekly] = [pitch.getByRole("radio", { name: /^Yearly/ }), pitch.getByRole("radio", { name: "Weekly" })];
        await expect(yearly).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
        await expect(yearly).toHaveCSS("border-top-color", outline);
        await expect(weekly).toHaveCSS("border-top-color", "rgba(0, 0, 0, 0)");
        const start = pitch.locator("[data-start-god-mode]");
        const peach = await start.evaluate((node) => getComputedStyle(node).backgroundColor);
        await expect(pitch.locator(".god-mode-plan-save")).toHaveCSS("background-color", peach);
        await expect(start).toHaveCSS("border-top-width", "3px");
        await expect(start).toHaveCSS("border-top-color", "rgb(0, 0, 0)");
        await expect(start).toHaveCSS("box-shadow", "rgb(0, 0, 0) 3px 4px 0px 0px");
        await expect(pitch.getByRole("button", { name: "Maybe later" })).toHaveCSS("text-decoration-line", "none");
        await expect(pitch.locator('[data-earn-god-mode] [data-ui-icon="person-2-fill"]')).toBeVisible();
        // The saving stays in view when Weekly is picked.
        await weekly.click();
        await expect(weekly).toHaveCSS("border-top-color", outline);
        await expect(yearly).toHaveCSS("border-top-color", "rgba(0, 0, 0, 0)");
        await expect(pitch.locator(".god-mode-plan-save")).toHaveCSS("background-color", peach);
    });
});

// TbhRequestInboxRow: "…" is the shared person sheet, with the request's own rows on top.
test.describe("a TBH request's menu", () => {
    test.use({ viewport: { width: 390, height: 844 }, reducedMotion: "reduce" });

    const calls = (page) => page.evaluate(() => window.__calls);
    const openMenu = async (page) => {
        await signIn(page);
        await page.evaluate(async () => {
            const { DemoAPI } = await import("/app/demo-api.js");
            window.__calls = [];
            for (const name of ["dismissTbhRequest", "suppressTbhRequester", "reportUser", "blockUser"]) {
                const original = DemoAPI.prototype[name];
                DemoAPI.prototype[name] = function (...args) { window.__calls.push([name, args[1]]); return original.apply(this, args); };
            }
        });
        const row = page.locator('[data-tbh-request="tbh-request-1"]');
        await expect(row).toBeVisible();
        await page.getByRole("button", { name: "More options for Maya's TBH request" }).click();
        const sheet = page.getByRole("dialog", { name: "Maya Chen" });
        await expect(sheet).toBeVisible();
        return { row, sheet };
    };

    test("its rows are the iPhone's, in order, with a line before Report and Block", async ({ page }) => {
        const { row, sheet } = await openMenu(page);
        await expect(sheet.locator(".safety-action-label")).toHaveText(["Dismiss request", "Stop requests from Maya", "Report", "Block"]);
        await expect(sheet.locator(".is-destructive")).toHaveText([/^\s*Stop requests from Maya\s*$/, /^\s*Block\s*$/]);
        await expect(sheet.locator(".safety-action-divided")).toHaveText(/^\s*Report\s*$/);
        await sheet.getByRole("button", { name: "Cancel" }).click();
        await expect(row).toBeVisible();
        expect(await calls(page)).toEqual([]);
    });

    test("Block asks first, then takes the request away", async ({ page }) => {
        const { row, sheet } = await openMenu(page);
        await sheet.getByRole("button", { name: "Block" }).click();
        const confirm = page.getByRole("dialog", { name: "Block Maya?" });
        await expect(confirm).toContainText("They won't be told.");
        expect(await calls(page)).toEqual([]);
        await confirm.getByRole("button", { name: "Block" }).click();
        await expect(row).toHaveCount(0);
        expect(await calls(page)).toEqual([["blockUser", "classmate-1"], ["dismissTbhRequest", "tbh-request-1"]]);
    });

    test("Report & Block takes the request away; backing out keeps it", async ({ page }) => {
        const { row, sheet } = await openMenu(page);
        await sheet.getByRole("button", { name: "Report" }).click();
        const report = page.locator("dialog.report-flow");
        await expect(report.locator("[data-report-category]").first()).toBeVisible();
        await page.keyboard.press("Escape");
        await expect(report).toHaveCount(0);
        await expect(row).toBeVisible();
        await page.getByRole("button", { name: "More options for Maya's TBH request" }).click();
        await sheet.getByRole("button", { name: "Report" }).click();
        await report.locator("[data-report-category]").first().click();
        await expect(report).toContainText("A human will review your report, and this account will be blocked for you.");
        await report.getByRole("button", { name: "Report & Block" }).click();
        await expect(row).toHaveCount(0);
        expect(await calls(page)).toEqual([["reportUser", "classmate-1"], ["dismissTbhRequest", "tbh-request-1"]]);
    });
});
