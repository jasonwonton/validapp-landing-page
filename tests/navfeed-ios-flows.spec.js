import { test, expect } from "@playwright/test";

// Feed and navigation flows matched to iOS 1.6034 (docs/pwa-ios-flow-audit-2026-10-15.md §4, §7).

async function signIn(page, query = "") {
    await page.goto(`/app/?demo=1&signin=1${query}`);
    await page.getByRole("button", { name: /^sign in$/i }).click();
    await expect(page.getByRole("button", { name: "Feed", exact: true })).toBeVisible();
}

async function openFirstInboxPoll(page) {
    await page.locator("[data-feed-detail]").first().locator(".feed-question").click();
    const detail = page.getByRole("dialog", { name: "Poll details" });
    await expect(detail).toBeVisible();
    return detail;
}

test.describe("tab bar", () => {
    test("is icons only, one ink, with the selected tab filled and iOS badges", async ({ page }) => {
        // Play first: an Inbox that has been on screen leaves no count.
        await signIn(page, "&tab=play");
        const nav = page.locator("#bottomNav");
        for (const name of ["Feed", "Play", "Chats", "Profile"]) {
            const tab = nav.getByRole("button", { name, exact: true });
            await expect(tab).toBeVisible();
            // No visible label: only the icon and, at most, a badge.
            await expect(tab.locator("span:not(.nav-icon-wrap):not(.tab-badge)")).toHaveCount(0);
        }
        const feed = nav.getByRole("button", { name: "Feed", exact: true });
        const play = nav.getByRole("button", { name: "Play", exact: true });
        const badge = page.locator("#feedTabBadge");
        await expect(badge).toBeVisible();
        await expect(badge).toHaveCSS("background-color", "rgb(255, 59, 48)");
        await expect(badge).toHaveCSS("border-top-width", "0px");
        expect(await badge.evaluate((el) => getComputedStyle(el).fontFamily)).toContain("Jua");

        await feed.click();
        await expect(badge).toBeHidden();
        await expect(feed.locator('[data-ui-icon="tab-feed-filled"]')).toBeVisible();
        await expect(feed.locator('[data-ui-icon="tab-feed"]')).toBeHidden();
        await expect(play.locator('[data-ui-icon="tab-play"]')).toBeVisible();
        expect(await feed.evaluate((el) => getComputedStyle(el).color)).toBe(await play.evaluate((el) => getComputedStyle(el).color));

        await play.click();
        await expect(play.locator('[data-ui-icon="tab-play-filled"]')).toBeVisible();
        await expect(feed.locator('[data-ui-icon="tab-feed"]')).toBeVisible();

        // The demo profile has a photo, so Profile shows no "!".
        await expect(page.locator("#profileTabBadge")).toBeHidden();
    });
});

test.describe("Feed", () => {
    test("the unlocked Feed has no notification card", async ({ page }) => {
        await signIn(page);
        await expect(page.locator("#feedList [data-feed-detail]").first()).toBeVisible();
        await expect(page.getByText("Don’t miss your next vote")).toHaveCount(0);
        await expect(page.locator("#feedSearch")).toHaveAttribute("placeholder", "Search your inbox...");
        await page.getByRole("button", { name: "School", exact: true }).click();
        await expect(page.locator("#feedSearch")).toHaveAttribute("placeholder", "Search your school...");
    });

    test("a search that only matches classmates shows them without a No results line", async ({ page }) => {
        await signIn(page);
        await page.locator("#feedSearch").fill("maya");
        // Not even while the search is still loading.
        await expect(page.getByText("No results found")).toHaveCount(0);
        await expect(page.locator("#feedClassmateResults [data-feed-classmate]").first()).toBeVisible();
        await page.waitForTimeout(1500);
        await expect(page.getByText("No results found")).toHaveCount(0);
        await page.locator("#feedSearch").fill("zzzz");
        await expect(page.getByText("No results found")).toBeVisible();
    });

    test("School's filters leave while you search, and come back for a classmate you pick", async ({ page }) => {
        await signIn(page);
        await page.getByRole("button", { name: "School", exact: true }).click();
        const filters = page.locator("#schoolFeedControls");
        await expect(filters).toBeVisible();
        await page.locator("#feedSearch").fill("maya");
        await expect(filters).toBeHidden();
        // Changing sides mid-search brings back neither side's filters.
        await page.getByRole("button", { name: "Inbox", exact: true }).click();
        await expect(page.locator("#personalInboxControls")).toBeHidden();
        await page.getByRole("button", { name: "School", exact: true }).click();
        await expect(filters).toBeHidden();
        await page.locator("#feedSearch").fill("");
        await expect(filters).toBeVisible();
        await page.locator("#feedSearch").fill("maya");
        await page.locator("#feedClassmateResults [data-feed-classmate]").first().click();
        await expect(page.locator("#feedSearch")).toHaveValue("Maya Chen");
        await expect(page.locator("[data-feed-detail='9003']")).toBeVisible();
        await expect(filters).toBeVisible();
    });

    test("the vote lock counts unread votes like iOS", async ({ page }) => {
        await signIn(page, "&locked=1");
        const lock = page.locator("#feedGateLock");
        await expect(lock.getByText("2 NEW VOTES")).toBeVisible();
        await expect(lock.getByRole("heading", { name: "You got voted for" })).toBeVisible();
        await expect(lock).toContainText("See what people are saying.");
        await expect(lock).toContainText("1 / 3 votes cast");
        // Shown until vote alerts are on (the demo browser may already have them).
        await expect(lock.locator(".feed-lock-alerts")).toContainText("Vote alertsKnow right away when someone picks you.");
        await lock.getByRole("button", { name: "Vote now to unlock Feed" }).click();
        await expect(page.locator("#playPanel")).toBeVisible();
    });

    test("the Inbox has a Give a TBH card, New/Earlier sections and pages by itself", async ({ page }) => {
        await signIn(page, "&feedpages=1");
        const list = page.locator("#feedList");
        await expect(list.locator(".inbox-section-header").first()).toHaveText("New");
        // On a first visit the first page is all New: "Earlier" starts with the
        // second page, which loads as the end of the list comes near.
        await expect.poll(async () => {
            await page.mouse.wheel(0, 2000);
            return list.getByRole("heading", { name: "Earlier" }).isVisible();
        }).toBe(true);
        await expect(page.locator("#loadMoreFeed")).not.toHaveText("Load more");

        const card = list.getByRole("button", { name: "Give a TBH. 1 requests waiting." });
        await expect(card).toContainText("1 classmate is waiting for your honest take");
        await card.click();
        const sheet = page.getByRole("dialog", { name: "Give a TBH" });
        await expect(sheet).toBeVisible();
        await expect(sheet).toContainText("TBH for Maya");
        await sheet.getByRole("button", { name: "Close" }).click();
        await expect(sheet).toBeHidden();

        // 45 polls, 20 per page: scrolling to the end loads the rest without a button.
        await expect.poll(async () => {
            await page.mouse.wheel(0, 4000);
            return list.locator("[data-feed-detail]").count();
        }, { timeout: 15_000 }).toBe(45);
    });

    test("School nominations say got nominated and names open profiles", async ({ page }) => {
        await signIn(page, "&nominations=1");
        await page.getByRole("button", { name: "School", exact: true }).click();
        const row = page.locator("[data-feed-detail='9010']");
        await expect(row).toContainText("Ava Patel got nominated");
        await expect(row.locator(".inbox-content-badge")).toHaveCount(0);
        await page.getByRole("button", { name: "Open Maya Chen’s profile." }).click();
        await expect(page.locator("#classmateProfileDialog")).toBeVisible();
    });
});

// Large text as Android scales it: every font 1.5x (line heights in px follow).
async function scaleText(page, factor = 1.5) {
    await page.evaluate((f) => {
        const els = [...document.querySelectorAll("body, body *")];
        const sizes = els.map((el) => { const s = getComputedStyle(el); return [parseFloat(s.fontSize), s.lineHeight]; });
        els.forEach((el, i) => {
            el.style.setProperty("font-size", `${sizes[i][0] * f}px`, "important");
            if (sizes[i][1].endsWith("px")) el.style.setProperty("line-height", `${parseFloat(sizes[i][1]) * f}px`, "important");
        });
    }, factor);
}

test.describe("large text on a narrow phone", () => {
    test.use({ viewport: { width: 320, height: 568 } });

    test("a feed row's question uses the card's width and the reaction stays inside the card", async ({ page }) => {
        await signIn(page);
        await page.getByRole("button", { name: "School", exact: true }).click();
        const row = page.locator("#feedList [data-feed-detail='9003']");
        await expect(row).toBeVisible();
        const before = await row.locator(".feed-question").evaluate((el) => el.getBoundingClientRect().width);
        await scaleText(page);
        await expect.poll(() => row.locator(".feed-question").evaluate((el) => el.getBoundingClientRect().width)).toBeGreaterThan(before + 40);
        const fits = await row.evaluate((card) => {
            const c = card.getBoundingClientRect(), r = card.querySelector(".reaction-control").getBoundingClientRect(), t = card.querySelector(".feed-detail-row time").getBoundingClientRect();
            return r.right <= c.right && t.bottom <= c.bottom && t.right <= c.right;
        });
        expect(fits).toBe(true);
    });

    test("Chats puts whole conversations first: the Say hi card gives way, Recent stays", async ({ page }) => {
        await signIn(page);
        await page.getByRole("button", { name: "Chats", exact: true }).click();
        const rows = page.locator(".chat-list .chat-row");
        await expect(rows.first()).toBeVisible();
        // At 100% text the Say hi card is there.
        await expect(page.locator(".chat-say-hi")).toBeVisible();
        await scaleText(page);
        await expect(page.locator(".chat-say-hi")).toBeHidden();
        await expect(page.locator(".chat-recent")).toBeVisible();
        const tabTop = await page.locator("#bottomNav").evaluate((el) => el.getBoundingClientRect().top);
        await expect.poll(() => rows.nth(1).evaluate((el) => el.getBoundingClientRect().bottom)).toBeLessThanOrEqual(tabTop);
        // The first row can show a plain line or a delivery state such as "2 new".
        const status = rows.first().locator(".chat-status-visual :is(.chat-status-text, .chat-status-word)");
        expect(await status.evaluate((el) => el.scrollHeight <= el.clientHeight + 1)).toBe(true);
    });
});

test.describe("poll detail", () => {
    test("shows share row, then Reveal, then reactions, comments and Send", async ({ page }) => {
        await signIn(page);
        const detail = await openFirstInboxPoll(page);
        const top = async (locator) => (await locator.boundingBox()).y;
        const share = await top(detail.getByRole("button", { name: "Share poll to Snapchat" }));
        const reveal = await top(detail.getByRole("button", { name: "Get God Mode to Reveal who sent this" }));
        const send = await top(detail.getByRole("button", { name: "Send poll" }));
        expect(share).toBeLessThan(reveal);
        expect(reveal).toBeLessThan(send);
        await expect(detail.getByRole("button", { name: "Back" })).toBeVisible();
        await expect(detail.locator(".feed-detail-first-letter-hint")).toHaveCount(0);
    });

    test("asks before spending a free reveal", async ({ page }) => {
        await signIn(page, "&godmode=1");
        const detail = await openFirstInboxPoll(page);
        await detail.getByRole("button", { name: "Reveal who sent this (2 remaining)" }).click();
        const confirm = page.getByRole("dialog", { name: "Reveal who sent this?" });
        await expect(confirm).toContainText("This uses 1 of your weekly reveals. You will have 1 reveal left.");
        const cancel = confirm.getByRole("button", { name: "Cancel" });
        const use = confirm.getByRole("button", { name: "Use 1 Reveal" });
        expect((await cancel.boundingBox()).x).toBeLessThan((await use.boundingBox()).x);
        await cancel.click();
        await expect(detail.getByRole("button", { name: "Reveal who sent this (2 remaining)" })).toBeVisible();

        await detail.getByRole("button", { name: "Reveal who sent this (2 remaining)" }).click();
        await page.getByRole("dialog", { name: "Reveal who sent this?" }).getByRole("button", { name: "Use 1 Reveal" }).click();
        await expect(detail.locator("#feedDetailRevealedSender")).toContainText("Sent by");
        await expect(detail.locator("#revealFeedSenderButton")).toBeHidden();
    });

    test("uses the iOS moderation menu and report confirm with a reason", async ({ page }) => {
        await signIn(page);
        const detail = await openFirstInboxPoll(page);
        await detail.getByRole("button", { name: "More poll actions" }).click();
        await expect(detail.getByRole("menuitem", { name: "Delete This Question" })).toBeVisible();
        await detail.getByRole("menuitem", { name: "Report a Safety Issue" }).click();
        await expect(page.getByRole("dialog", { name: "Report this question" })).toBeVisible();
        const confirm = page.locator("dialog.report-flow");
        await confirm.getByRole("button", { name: "Bullying or harassment" }).click();
        await expect(confirm).toContainText("It's hidden across your feeds and sent for review.");
        await confirm.getByPlaceholder("Add details (optional)").fill("Mean to a classmate");
        await confirm.getByRole("button", { name: "Send Report" }).click();
        await expect(detail).toBeHidden();
    });

    test("comments open as a sheet with Done on the right", async ({ page }) => {
        await signIn(page);
        await page.getByRole("button", { name: "School", exact: true }).click();
        await page.locator("[data-feed-detail='9003'] .feed-question").click();
        await page.getByRole("dialog", { name: "Poll details" }).getByRole("button", { name: "Open 4 comments" }).click();
        const comments = page.getByRole("dialog", { name: "Comments" });
        await expect(comments).toBeVisible();
        const sheet = comments.locator(".comments-sheet");
        const viewport = page.viewportSize();
        const box = await sheet.boundingBox();
        expect(box.y).toBeGreaterThan(viewport.height * 0.2);
        const done = comments.getByRole("button", { name: "Done" });
        const title = comments.getByText("Comments", { exact: true });
        expect((await done.boundingBox()).x).toBeGreaterThan((await title.boundingBox()).x);
        await expect(comments.locator("#commentCharacterCount")).toHaveCount(0);
        await done.click();
        await expect(comments).toBeHidden();
    });

    test("the God Mode paywall is a sheet with the iOS benefits and renewal terms", async ({ page }) => {
        await signIn(page);
        const detail = await openFirstInboxPoll(page);
        await detail.getByRole("button", { name: "Get God Mode to Reveal who sent this" }).click();
        const pitch = page.locator("#godModePitchDialog");
        await expect(pitch).toBeVisible();
        await expect(pitch.locator(".god-mode-pitch-grabber")).toBeVisible();
        await expect(pitch.getByRole("button", { name: "Close God Mode" })).toHaveCount(0);
        await expect(pitch).toContainText("Reveal 2 voters or anonymous question authors every week.");
        // Yearly is offered first (#56); its terms name the yearly renewal.
        await expect(pitch).toContainText("renews every year until you cancel");
        await pitch.getByRole("button", { name: "Maybe later" }).click();
        await expect(pitch).toBeHidden();
    });
});

test.describe("on iPhone", () => {
    test.use({ viewport: { width: 390, height: 844 }, userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.6 Mobile/15E148 Safari/604.1", hasTouch: true });

    test("modals are bottom sheets, not centred cards", async ({ page }) => {
        await signIn(page);
        await page.locator("#feedList [data-reactors]").first().click();
        const sheet = page.locator("#reactorListDialog");
        await expect(sheet).toBeVisible();
        // Measured once the sheet has finished rising.
        await expect.poll(async () => {
            const box = await sheet.boundingBox();
            return Math.round(box.y + box.height) >= 843 && box.width >= 389;
        }).toBe(true);
    });
});

test("another person's profile reads again while the server is busy (retryable 503)", async ({ page }) => {
    await signIn(page, "&nominations=1");
    await page.evaluate(async () => {
        window.__profileBusyReads = 0;
        const { DemoAPI } = await import("/app/demo-api.js");
        const { APIError } = await import("/app/api.js");
        const getProfile = DemoAPI.prototype.getProfile;
        DemoAPI.prototype.getProfile = async function (userId) {
            if (userId !== this.user?.id && window.__profileBusyReads < 2) {
                window.__profileBusyReads++;
                throw new APIError("Profile statistics are temporarily unavailable", 503, "Profile statistics are temporarily unavailable", 1);
            }
            return getProfile.call(this, userId);
        };
    });
    await page.getByRole("button", { name: "School", exact: true }).click();
    await page.getByRole("button", { name: "Open Maya Chen’s profile." }).click();
    const dialog = page.locator("#classmateProfileDialog");
    await expect(dialog).toBeVisible();
    await expect(page.locator("#classmateProfileStatus")).toHaveText("", { timeout: 10_000 });
    expect(await page.evaluate(() => window.__profileBusyReads)).toBe(2);
});

async function profileFailsWith(page, detail) {
    await signIn(page, "&nominations=1");
    await page.evaluate(async (detail) => {
        window.__profileBusyReads = 0;
        const { DemoAPI } = await import("/app/demo-api.js");
        const { APIError } = await import("/app/api.js");
        const getProfile = DemoAPI.prototype.getProfile;
        DemoAPI.prototype.getProfile = async function (userId) {
            if (userId !== this.user?.id) {
                window.__profileBusyReads++;
                throw new APIError(detail, 503, detail, 1);
            }
            return getProfile.call(this, userId);
        };
    }, detail);
    await page.getByRole("button", { name: "School", exact: true }).click();
    await page.getByRole("button", { name: "Open Maya Chen’s profile." }).click();
    await expect(page.locator("#classmateProfileDialog")).toBeVisible();
}

test("another 503 (load shedding) is not retried by the profile", async ({ page }) => {
    await profileFailsWith(page, "Service temporarily overloaded");
    await expect(page.locator("#classmateProfileStatus")).not.toHaveText("");
    await page.waitForTimeout(1500);
    expect(await page.evaluate(() => window.__profileBusyReads)).toBe(1);
});

test("closing the profile stops its busy retries", async ({ page }) => {
    await profileFailsWith(page, "Profile statistics are temporarily unavailable");
    await expect.poll(() => page.evaluate(() => window.__profileBusyReads)).toBe(1);
    await page.locator("#backToClassmatesButton").click();
    await expect(page.locator("#classmateProfileDialog")).toBeHidden();
    await page.waitForTimeout(3500);
    expect(await page.evaluate(() => window.__profileBusyReads)).toBe(1);
});
