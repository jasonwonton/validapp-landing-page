import { expect, test } from "@playwright/test";

// Boosting your own post (for-you/boosts.js, boost-sheet.js) against the
// localhost demo's server (boosts-demo.js). Stripe is never called: the tab
// is a stand-in, and `window.__validBoostPayment` is what Stripe would say.

const POST = "c3000000-0000-4000-8000-000000000001"; // The viewer's own (?fysetup=mine).
const SOON = "Your payment went through. Your boost will start soon.";

async function open(page, state, extra = "") {
    await page.addInitScript(() => {
        window.__tabs = [];
        window.__blockTabs = false;
        window.open = (url, target) => {
            if (window.__blockTabs) return null;
            const tab = { url, target, went: null, closed: false, close() { tab.closed = true; }, location: { replace(next) { tab.went = next; } } };
            window.__tabs.push(tab);
            return tab;
        };
    });
    await page.goto(`/app/?demo=1&signin=1&recap=off&tab=feed&foryou=1&fysetup=mine${state ? `&fyboost=${state}` : ""}${extra}`);
    await signIn(page);
}

async function signIn(page) {
    const dialog = page.locator("#signInDialog[open]");
    await page.waitForTimeout(300);
    await ((await dialog.count()) ? dialog : page).getByRole("button", { name: /^sign in$/i }).first().click();
    await expect(page.locator(".fy-page").first()).toBeVisible({ timeout: 20_000 });
}

const button = (page) => page.getByRole("button", { name: "Boost", exact: true });
const sheet = (page) => page.locator("dialog.fy-boost-sheet[open]");
const title = (page, name) => sheet(page).getByRole("heading", { name });
const tabs = (page) => page.evaluate(() => window.__tabs.map(({ url, target, went, closed }) => ({ url, target, went, closed })));
const calls = async (page, method, path = "") => (await page.evaluate(() => window.__validForYou.debug().requests))
    .filter((request) => request.method === method && request.path.includes(`/post-boosts${path}`));
const says = (page, payment) => page.evaluate((value) => { window.__validBoostPayment = value; }, payment);
const comeBack = (page) => page.evaluate(() => window.dispatchEvent(new Event("focus")));

test("only the owner's post asks about boosts, once, and one that can't be boosted has no button", async ({ page }) => {
    await open(page, "");
    await expect.poll(async () => (await calls(page, "GET")).map((item) => item.path)).toEqual([`/users/demo-user/post-boosts/options?post_id=${POST}`]);
    await expect(page.locator(".fy-insight")).toBeVisible();
    await expect(button(page)).toHaveCount(0);
    await page.locator("[data-fy-pager]").first().press("ArrowDown");
    await expect.poll(() => page.evaluate(() => window.__validForYou.debug().current)).not.toBe(POST);
    await page.waitForTimeout(400);
    expect(await calls(page, "GET")).toHaveLength(1);
});

test("pick, pay in a tab opened at the tap, and see it running without a refresh", async ({ page }) => {
    await open(page, "pick");
    await button(page).click();
    await expect(title(page, "Boost this video")).toBeVisible();
    await expect(sheet(page).getByText("Pick how many people see it on For You.")).toBeVisible();
    await expect(sheet(page).getByRole("radio")).toHaveCount(3);
    await expect(sheet(page).getByRole("radio", { name: "1,000 views $9.29" })).toBeChecked();
    await expect(sheet(page).getByText("You’ll pay with Stripe. Runs up to 7 days, with a “Boosted” label.")).toBeVisible();
    await expect(sheet(page).getByText(/Safari|App Store/)).toHaveCount(0);
    // The keyboard picks a size and stays on it.
    await sheet(page).getByRole("radio", { name: "1,000 views $9.29" }).focus();
    await page.keyboard.press("ArrowDown");
    await expect(sheet(page).getByRole("radio", { name: "3,000 views $22.99" })).toBeFocused();
    await expect(sheet(page).getByRole("button", { name: "Boost for $22.99" })).toBeVisible();
    await sheet(page).getByRole("radio", { name: "400 views $4.69" }).click();
    await says(page, "unpaid");
    await sheet(page).getByRole("button", { name: "Boost for $4.69" }).click();
    await expect.poll(() => tabs(page)).toEqual([{ url: "./opening-payment.html", target: "_blank", went: "https://checkout.stripe.com/demo/1", closed: false }]);
    expect((await calls(page, "POST")).map((item) => item.body)).toEqual([{ post_id: POST, from_web: true, pay: "stripe", views: 400 }]);
    // Back without paying: the sheet is as it was.
    await comeBack(page);
    await expect.poll(async () => (await calls(page, "POST", "/web-purchase")).length).toBeGreaterThan(0);
    await expect(sheet(page).getByRole("radio", { name: "400 views $4.69" })).toBeChecked();
    await expect(sheet(page).locator(".fy-boost-message")).toBeEmpty();
    // Paid: the open sheet finds out by itself.
    await says(page, "paid");
    await expect(title(page, "Your boost is running")).toBeVisible({ timeout: 8000 });
    await expect(title(page, "Your boost is running")).toBeFocused();
    await expect(sheet(page).getByText("of 400 views")).toBeVisible();
    expect(await tabs(page)).toHaveLength(1);
    await page.keyboard.press("Escape");
    await expect(sheet(page)).toHaveCount(0);
    await expect(button(page)).toBeFocused();
});

test("two quick taps open one tab and one order", async ({ page }) => {
    await open(page, "pick", "&foryoudelay=400");
    await button(page).click();
    await sheet(page).getByRole("button", { name: "Boost for $9.29" }).evaluate((pay) => { pay.click(); document.querySelector("[data-boost=start]").click(); });
    await expect(sheet(page).locator("[data-boost=start]")).toHaveAttribute("aria-busy", "true");
    await expect.poll(async () => (await tabs(page))[0]?.went).toBe("https://checkout.stripe.com/demo/1");
    await expect(sheet(page).locator("[data-boost=start]")).not.toHaveAttribute("aria-busy");
    expect(await tabs(page)).toHaveLength(1);
    expect(await calls(page, "POST")).toHaveLength(1);
});

const back = (extra) => `&post=${POST}&boost=${POST}&${extra}`;

test("back from Stripe in a new page: the post, its boost running, and a clean address", async ({ page }) => {
    await open(page, "pick", back("boost_paid=cs_test_demo1"));
    await expect(title(page, "Your boost is running")).toBeVisible();
    await expect(page.locator(".fy-post-route:not(.hidden)")).toBeVisible();
    expect((await calls(page, "POST")).map((item) => item.body)).toEqual([{ checkout_session_id: "cs_test_demo1" }]);
    expect(new URL(page.url()).search).not.toMatch(/[?&](boost|boost_paid|post)=/);
    await page.keyboard.press("Escape");
    await expect(sheet(page)).toHaveCount(0);
    await expect(page.locator(".fy-post-route").getByRole("button", { name: "Boost", exact: true })).toBeVisible();
});

test("cancelled on Stripe's page: the sizes again, with the same one picked", async ({ page }) => {
    await open(page, "pick", back("boost_views=3000"));
    await expect(sheet(page).getByRole("radio", { name: "3,000 views $22.99" })).toBeChecked();
    await expect(sheet(page).locator(".fy-boost-message")).toBeEmpty();
    expect(await calls(page, "POST")).toEqual([]);
    expect(page.url()).not.toContain("boost_views");
});

test("paid, but the answer is slow: it says so, sells nothing more, then shows the boost", async ({ page }) => {
    await page.addInitScript(() => { window.__validBoostPayment = "down"; });
    await open(page, "pick", back("boost_paid=cs_test_demo1"));
    await expect(sheet(page).getByRole("status").filter({ hasText: SOON })).toBeVisible();
    await expect(sheet(page).getByRole("button")).toHaveCount(0);
    await expect(sheet(page).getByRole("radio")).toHaveCount(0);
    await says(page, "paid");
    await expect(title(page, "Your boost is running")).toBeVisible({ timeout: 8000 });
    await expect(sheet(page).getByText(SOON)).toHaveCount(0);
});

test("an address that only claims a payment gets the sizes, never the thank-you", async ({ page }) => {
    await page.addInitScript(() => { window.__validBoostPayment = "unpaid"; });
    await open(page, "pick", back("boost_paid=cs_test_demo1"));
    await expect(sheet(page).getByRole("button", { name: "Boost for $9.29" })).toBeVisible();
    await expect(sheet(page).getByText(SOON)).toHaveCount(0);
});

test("a blocked pop-up pays in this tab", async ({ page }) => {
    await page.route("https://checkout.stripe.com/**", (route) => route.fulfill({ contentType: "text/html", body: "<title>Stand-in</title>" }));
    await open(page, "pick");
    await page.evaluate(() => { window.__blockTabs = true; });
    await button(page).click();
    await sheet(page).getByRole("button", { name: "Boost for $9.29" }).click();
    await expect(page).toHaveURL("https://checkout.stripe.com/demo/1");
});

test("refused: the tab closes and the server's words say why", async ({ page }) => {
    await open(page, "refused");
    await button(page).click();
    await sheet(page).getByRole("button", { name: "Boost for $9.29" }).click();
    await expect(sheet(page).getByRole("status").filter({ hasText: "Boosts aren't available right now." })).toBeVisible();
    await expect(sheet(page).getByRole("radio", { name: "1,000 views $9.29" })).toBeChecked();
    expect((await tabs(page)).map(({ went, closed }) => ({ went, closed }))).toEqual([{ went: null, closed: true }]);
});

test("offline: no tab opens, it says so, and the next tap works", async ({ page, context }) => {
    await open(page, "pick");
    await button(page).click();
    const pay = sheet(page).getByRole("button", { name: "Boost for $9.29" });
    await expect(pay).toBeVisible();
    await context.setOffline(true);
    await pay.click();
    await expect(sheet(page).locator(".fy-boost-message")).toContainText(/offline|connection/i);
    expect(await tabs(page)).toEqual([]);
    await context.setOffline(false);
    await pay.click();
    await expect.poll(async () => (await tabs(page))[0]?.went).toBe("https://checkout.stripe.com/demo/1");
    await expect(sheet(page).locator(".fy-boost-message")).toBeEmpty();
});

test("saved views start at once, with nothing to pay", async ({ page }) => {
    await open(page, "saved");
    await button(page).click();
    await expect(sheet(page).getByText("You have 360 saved views.")).toBeVisible();
    await expect(sheet(page).getByRole("radio", { name: "360 saved views Already paid" })).toBeChecked();
    await expect(sheet(page).getByText(/Stripe/)).toHaveCount(0);
    await sheet(page).getByRole("button", { name: "Use 360 saved views" }).click();
    await expect(title(page, "Your boost is running")).toBeVisible();
    await expect(sheet(page).getByText("of 360 views")).toBeVisible();
    expect(await tabs(page)).toEqual([]);
    expect((await calls(page, "POST"))[0].body).toEqual({ post_id: POST, from_web: true, pay: "balance" });
});

test("aura: one more row, only where the server offers it, and nothing about Stripe", async ({ page }) => {
    await open(page, "pick", "&fyaura=ready");
    await button(page).click();
    const row = sheet(page).getByRole("radio", { name: "100 views You have 3,240 aura 2,000 aura" });
    await expect(sheet(page).getByRole("radio")).toHaveCount(4);
    await expect(sheet(page).getByRole("radio").first()).toHaveAccessibleName(/2,000 aura/);
    await expect(sheet(page).getByRole("radio", { name: "1,000 views $9.29" })).toBeChecked();
    await row.click();
    await expect(sheet(page).locator(".fy-boost-note")).toHaveText("Runs up to 7 days, with a “Boosted” label.");
    await page.evaluate(async () => {
        const { DemoAPI } = await import("/app/demo-api.js");
        const read = DemoAPI.prototype.getProfile;
        DemoAPI.prototype.getProfile = async function getProfile(id) { return { ...(await read.call(this, id)), aura_points: 1240 }; };
    });
    await expect(page.locator("#auraCount")).toHaveText("1,280");
    // Tapped twice: one boost.
    await sheet(page).getByRole("button", { name: "Boost for 2,000 aura" }).evaluate((tapped) => { tapped.click(); tapped.click(); });
    await expect(sheet(page).getByText("of 100 views")).toBeVisible();
    expect(await tabs(page)).toEqual([]);
    await expect(page.locator("#auraCount"), "Play's balance is read again").toHaveText("1,240");
    expect((await calls(page, "POST")).map((item) => item.body)).toEqual([{ post_id: POST, from_web: true, pay: "aura", aura: 2000 }]);
});

test("aura: stopping saves the views, and it is back in a week", async ({ page }) => {
    await open(page, "pick", "&fyaura=ready");
    await button(page).click();
    await sheet(page).getByRole("radio", { name: /2,000 aura/ }).click();
    await sheet(page).getByRole("button", { name: "Boost for 2,000 aura" }).click();
    await sheet(page).getByRole("button", { name: "Stop boost" }).click();
    await sheet(page).getByRole("button", { name: "Stop and save 100 views" }).click();
    await sheet(page).getByRole("button", { name: "Boost again" }).click();
    await expect(sheet(page).getByRole("radio", { name: "100 saved views Already paid" })).toBeChecked();
    await expect(sheet(page).getByText(/Once a week\. Back [A-Z][a-z]{2} \d+\./)).toBeVisible();
    await expect(sheet(page).getByRole("radio", { name: /2,000 aura/ })).toBeDisabled();
});

test("aura: still for sale while the packs are sold out", async ({ page }) => {
    await open(page, "soldout", "&fyaura=ready");
    await button(page).click();
    await expect(sheet(page).getByRole("radio")).toHaveCount(1);
    await expect(sheet(page).getByText(/sold out/i)).toHaveCount(0);
    await sheet(page).getByRole("button", { name: "Boost for 2,000 aura" }).click();
    await expect(title(page, "Your boost is running")).toBeVisible();
});

test("aura: nothing left to buy at all has no button", async ({ page }) => {
    await open(page, "soldout", "&fyaura=short");
    await expect.poll(async () => (await calls(page, "GET")).length).toBe(1);
    await expect(button(page)).toHaveCount(0);
});

for (const [state, words] of [["short", "You need 760 more aura"], ["used", /Once a week\. Back [A-Z][a-z]{2} \d+\./], ["sold_out", "Sold out today. Try again tomorrow."]]) {
    test(`aura, ${state}: the row stays and says why, and can't be picked`, async ({ page }) => {
        await open(page, "pick", `&fyaura=${state}`);
        await button(page).click();
        await expect(sheet(page).getByText(words)).toBeVisible();
        await expect(sheet(page).getByRole("radio", { name: /2,000 aura/ })).toBeDisabled();
        await sheet(page).getByRole("radio", { name: /2,000 aura/ }).click({ force: true });
        await expect(sheet(page).getByRole("button", { name: "Boost for $9.29" })).toBeVisible();
    });
}

test("running: the views come in while it is watched, and stopping saves the rest", async ({ page }) => {
    await page.clock.install();
    await open(page, "running");
    await button(page).click();
    await expect(sheet(page).getByText("640")).toBeVisible();
    await expect(sheet(page).getByText("of 1,000 views")).toBeVisible();
    await expect(sheet(page).getByText("Likes from the boost")).toBeVisible();
    await expect(sheet(page).getByText("Ends by")).toBeVisible();
    await expect.poll(async () => (await calls(page, "GET")).length).toBe(2);
    await page.clock.runFor(12_000);
    expect(await calls(page, "GET")).toHaveLength(2);
    await page.clock.runFor(8_000);
    await expect.poll(async () => (await calls(page, "GET")).length).toBe(3);
    await sheet(page).getByRole("button", { name: "Stop boost" }).click();
    await expect(sheet(page).getByText("360 views are left. We’ll save them for your next boost, and they never expire.")).toBeVisible();
    await sheet(page).getByRole("button", { name: "Keep going" }).click();
    await sheet(page).getByRole("button", { name: "Stop boost" }).click();
    await sheet(page).getByRole("button", { name: "Stop and save 360 views" }).click();
    await page.clock.runFor(1_000);
    await expect(title(page, "Boost finished")).toBeVisible();
    expect(await calls(page, "POST")).toHaveLength(1);
    await sheet(page).getByRole("button", { name: "Boost again" }).click();
    await expect(sheet(page).getByRole("button", { name: "Use 360 saved views" })).toBeVisible();
});

test("finished: what it did, and the sizes again", async ({ page }) => {
    await open(page, "finished");
    await button(page).click();
    await expect(title(page, "Boost finished")).toBeVisible();
    await expect(sheet(page).getByText("people saw your video")).toBeVisible();
    await sheet(page).getByRole("button", { name: "Boost again" }).click();
    await expect(title(page, "Boost this video")).toBeFocused();
    await expect(sheet(page).getByRole("radio", { name: "1,000 views $9.29" })).toBeChecked();
});

test("signed out while the page is being made: the tab closes and nothing carries over", async ({ page }) => {
    await open(page, "pick", "&foryoudelay=900");
    await button(page).click();
    await sheet(page).getByRole("button", { name: "Boost for $9.29" }).click();
    await page.evaluate(() => window.dispatchEvent(new Event("valid:session-expired")));
    await expect(sheet(page)).toHaveCount(0);
    await expect.poll(() => tabs(page)).toEqual([{ url: "./opening-payment.html", target: "_blank", went: null, closed: true }]);
    await signIn(page);
    await comeBack(page);
    await page.waitForTimeout(500);
    expect(await calls(page, "POST", "/web-purchase")).toEqual([]);
});

for (const [width, height, colorScheme] of [[320, 568, "dark"], [390, 844, "light"], [768, 1024, "light"], [1024, 768, "dark"]]) {
    test.describe(`${width} ${colorScheme}`, () => {
        test.use({ viewport: { width, height }, colorScheme });
        test("the button and every state fit, with full-size targets", async ({ page }, info) => {
            for (const [state, extra] of [["pick"], ["saved", "&fyaura=short"], ["running"], ["finished"]]) {
                await open(page, state, extra);
                const box = await button(page).boundingBox();
                expect(box.height).toBeGreaterThanOrEqual(44);
                // Its whole target is its own: the name under it takes none of it.
                const own = await button(page).evaluate((element) => {
                    const { left, top, width: wide, height: tall } = element.getBoundingClientRect();
                    return [1, tall / 2, tall - 1].every((y) => element.contains(document.elementFromPoint(left + wide / 2, top + y)));
                });
                expect(own).toBe(true);
                const name = await page.locator(`[data-fy-page="${POST}"] .fy-owner-row`).boundingBox();
                expect(name.y + name.height / 2).toBeGreaterThan(box.y + box.height);
                await button(page).click();
                await expect(sheet(page).getByRole("heading")).toBeVisible();
                await sheet(page).evaluate((dialog) => Promise.all(dialog.getAnimations().map((animation) => animation.finished)));
                const fit = await sheet(page).evaluate((dialog) => ({
                    wide: dialog.scrollWidth - dialog.clientWidth, tall: dialog.scrollHeight - dialog.clientHeight,
                    short: [...dialog.querySelectorAll("button, label")].filter((item) => item.getBoundingClientRect().height < 44).length,
                    bottom: dialog.getBoundingClientRect().bottom - innerHeight, top: dialog.getBoundingClientRect().top,
                }));
                expect(fit.wide).toBeLessThanOrEqual(0);
                expect(fit.tall).toBeLessThanOrEqual(0);
                expect(fit.short).toBe(0);
                expect(fit.bottom).toBeLessThanOrEqual(1);
                expect(fit.top).toBeGreaterThanOrEqual(0);
                await page.screenshot({ path: info.outputPath(`${state}.png`), animations: "disabled", scale: "css" });
            }
        });
    });
}
