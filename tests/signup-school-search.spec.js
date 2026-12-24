import { expect, test } from "@playwright/test";

// SchoolSelectionViewModel: a school's name, its city or a ZIP in one box.

const box = (dialog) => dialog.getByPlaceholder("School, city, or ZIP");
const rows = (dialog) => dialog.locator("[data-signup-school]");

async function openSchoolStep(page, path = "/app/?demo=1&signup=1") {
    await page.goto(path);
    if (!path.includes("demo=1")) await page.getByRole("dialog", { name: "Welcome Back" }).getByRole("button", { name: "Cancel" }).click();
    const dialog = page.locator("#signupDialog");
    await dialog.locator('[data-signup-age="16"]').click();
    await dialog.getByRole("button", { name: "Get Started!" }).click();
    await dialog.getByRole("button", { name: /^(Choose Friends|Continue)$/ }).first().click();
    await expect(dialog.getByRole("heading", { name: "Pick your school" })).toBeVisible();
    return dialog;
}

// The real client against a faked server. `answer(query, times)` is a list of
// schools, a status, or a promise of either.
async function openWithServer(page, answer, { zipDelay = 0 } = {}) {
    const asked = [];
    await page.route("**/api/v1/**", async (route) => {
        const url = new URL(route.request().url());
        const path = url.pathname.replace(/^.*\/api\/v1/, "");
        const json = (payload, status = 200, headers = {}) => route.fulfill({ status, headers, contentType: "application/json", body: JSON.stringify(payload) }).catch(() => {});
        if (path === "/auth/session") return route.fulfill({ status: 401, headers: { "WWW-Authenticate": "Bearer", "Access-Control-Expose-Headers": "WWW-Authenticate" }, contentType: "application/json", body: '{"detail":"Authentication required"}' });
        if (path === "/config") return json({});
        if (path === "/highschools/nearby" && zipDelay) await new Promise((resolve) => setTimeout(resolve, zipDelay));
        if (path === "/highschools/nearby" && url.searchParams.get("zip_code") === "00000") return json({ detail: "We couldn't find that ZIP code." }, 404);
        if (path === "/highschools/nearby") return json({ schools: [{ id: 5, name: "Westview High School", city: "Denver", state: "CO", member_count: 3, min_grade: 9, max_grade: 12, distance_miles: 1.2 }] });
        if (path === "/highschools/search") {
            const query = url.searchParams.get("q");
            asked.push(url.search);
            const result = await answer(query, asked.length);
            if (result === "no connection") return route.abort("internetdisconnected");
            if (typeof result !== "number") return json({ query, schools: result });
            return json({ detail: "School search is temporarily unavailable. Please try again shortly." }, result, result === 429 ? { "Retry-After": "20" } : {});
        }
        return json({ detail: "not mocked" }, 404);
    });
    return { asked, dialog: await openSchoolStep(page, "/app/?signin=1") };
}
const named = (id, name) => ({ id, name, logo_url: "", city: "Austin", state: "TX", member_count: 12, min_grade: 9, max_grade: 12 });

test("a school's name finds it before any ZIP, and it can be picked", async ({ page }) => {
    const dialog = await openSchoolStep(page);
    await expect(dialog.getByText("Find schools nearby")).toBeVisible();
    await dialog.getByRole("button", { name: "Search by school instead" }).click();
    await expect(box(dialog)).toBeFocused();
    await box(dialog).fill("west");
    await expect(rows(dialog)).toHaveCount(4);
    await expect(dialog.getByText("Find schools nearby")).toBeHidden();
    // Names that start with it, then more members; a name in capitals reads normally.
    await expect(rows(dialog).nth(0)).toHaveAccessibleName("Westbrook High School, Portland, OR, 1240 on Valid");
    await expect(rows(dialog).nth(0)).toContainText("1.2k");
    await expect(rows(dialog).nth(1)).toHaveAccessibleName("Westfield Middle School, Austin, TX, 38 on Valid");
    await expect(rows(dialog).nth(3)).toHaveAccessibleName("North Westview Academy, Denver, CO");
    await expect(dialog.getByRole("button", { name: /Can't find your school\?.*Search by ZIP before adding a new school\./ })).toBeVisible();

    const westfield = dialog.getByRole("option", { name: /Westfield/ });
    await westfield.click();
    await expect(westfield).toHaveAttribute("aria-selected", "true");
    // iOS: a second tap takes it back.
    await westfield.click();
    await expect(westfield).toHaveAttribute("aria-selected", "false");
    await expect(dialog.locator("#signupSchoolContinue")).toBeHidden();
    await westfield.click();
    await dialog.locator("#signupSchoolContinue").click();
    await expect(dialog.getByRole("radio")).toHaveCount(3);
    await expect(dialog.getByRole("radio", { name: /8th Grade/ })).toBeVisible();
});

test("clearing the words brings the ZIP card back, and one letter never searches", async ({ page }) => {
    const dialog = await openSchoolStep(page);
    await box(dialog).fill("west");
    await expect(rows(dialog)).toHaveCount(4);
    await box(dialog).fill("w");
    await expect(dialog.getByText("Find schools nearby")).toBeVisible();
    await box(dialog).press("Enter");
    await expect(dialog.getByText("Enter at least 2 characters or a 5-digit ZIP.")).toBeVisible();
    await box(dialog).fill("");
    await expect(dialog.getByText("Enter at least 2 characters or a 5-digit ZIP.")).toBeHidden();
    await expect(dialog.getByText("Find schools nearby")).toBeVisible();
});

test("no results, then a ZIP, then adding the school with its name kept", async ({ page }) => {
    const dialog = await openSchoolStep(page);
    await box(dialog).fill("Ridgeview Academy");
    await expect(dialog.getByText('No results for "Ridgeview Academy"')).toBeVisible();
    await expect(dialog.getByText("Your school may be listed under a different name. Try your ZIP code before adding a new school.")).toBeVisible();
    await dialog.getByRole("button", { name: "Search by ZIP code" }).click();
    await expect(dialog.getByText("One more way to find it")).toBeVisible();
    await dialog.getByLabel("ZIP code").fill("90210");
    await expect(rows(dialog)).toHaveCount(50);
    await dialog.getByRole("button", { name: /Can't find your school\?.*Add it\. It takes a minute\./ }).click();
    const sheet = page.getByRole("dialog", { name: "Add Your School" });
    await expect(sheet.getByLabel("School Name")).toHaveValue("Ridgeview Academy");
    await expect(sheet.getByLabel("School's ZIP Code")).toHaveValue("90210");
    await sheet.getByRole("button", { name: "Cancel" }).click();
    await box(dialog).fill("Ridgeview Acad");
    await expect(dialog.getByText("Check the spelling, or add your school. It takes a minute.")).toBeVisible();
    await dialog.getByRole("button", { name: "Add your school" }).click();
    await expect(sheet.getByLabel("School Name")).toHaveValue("Ridgeview Acad");
});

test("the ZIP can be skipped on the way to adding a school", async ({ page }) => {
    const dialog = await openSchoolStep(page);
    await box(dialog).fill("Ridgeview Academy");
    await dialog.getByRole("button", { name: "Search by ZIP code" }).click();
    await dialog.getByRole("button", { name: "Skip for now" }).click();
    const sheet = page.getByRole("dialog", { name: "Add Your School" });
    await expect(sheet.getByLabel("School Name")).toHaveValue("Ridgeview Academy");
    await sheet.getByRole("button", { name: "Cancel" }).click();
    await expect(dialog.getByRole("button", { name: "Add your school" })).toBeVisible();
});

test("the arrow keys go from the box through the list and back", async ({ page }) => {
    test.skip(test.info().project.name !== "desktop", "a keyboard needs a computer");
    const dialog = await openSchoolStep(page);
    await box(dialog).fill("west");
    await expect(rows(dialog)).toHaveCount(4);
    await box(dialog).press("ArrowDown");
    await expect(rows(dialog).nth(0)).toBeFocused();
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("Enter");
    // Picking a row leaves the focus on it.
    await expect(rows(dialog).nth(1)).toBeFocused();
    await expect(rows(dialog).nth(1)).toHaveAttribute("aria-selected", "true");
    await page.keyboard.press("ArrowUp");
    await page.keyboard.press("ArrowUp");
    await expect(box(dialog)).toBeFocused();
});

test("typing asks once it stops, late answers are dropped and answers are kept", async ({ page }) => {
    let answerSlow;
    const slow = new Promise((resolve) => { answerSlow = resolve; });
    const { asked, dialog } = await openWithServer(page, (query) => (query === "linc" ? slow : [named(1, "Westbrook High School")]));
    await box(dialog).pressSequentially("linc", { delay: 30 });
    await expect.poll(() => asked).toEqual(["?q=linc&limit=20"]);
    await expect(dialog.locator("#signupSchoolSpinner")).toBeVisible();
    // Enter while it is on its way doesn't ask twice.
    await box(dialog).press("Enter");
    // The ZIP card stays until there is an answer.
    await expect(dialog.getByText("Find schools nearby")).toBeVisible();
    await box(dialog).fill("West");
    await expect(rows(dialog)).toHaveText(/Westbrook High School/);
    answerSlow([named(2, "Lincoln High School")]);
    await page.waitForTimeout(300);
    await expect(rows(dialog)).toHaveText(/Westbrook High School/);
    // Both answers are kept: neither is asked for again.
    await box(dialog).fill("linc");
    await expect(rows(dialog)).toHaveText(/Lincoln High School/);
    await box(dialog).fill("west");
    await expect(rows(dialog)).toHaveText(/Westbrook High School/);
    await page.waitForTimeout(400);
    expect(asked).toEqual(["?q=linc&limit=20", "?q=west&limit=20"]);
});

test("typed slowly, quickly, deleted, then a ZIP: an old answer never replaces a newer one", async ({ page }) => {
    // The first letters answer last, each with a school named after what was asked.
    const waits = { we: 2_400, wes: 1_900, west: 1_400, westv: 1_600, "west v": 1_600, wests: 1_600, lincoln: 0 };
    let id = 100;
    const { asked, dialog } = await openWithServer(page, async (query) => {
        await new Promise((resolve) => setTimeout(resolve, waits[query] ?? 50));
        return [named(id += 1, `Asked ${query}`)];
    }, { zipDelay: 900 });
    // Everything the list ever shows, with what the box said at that moment.
    await page.evaluate(() => {
        window.shown = [];
        new MutationObserver(() => {
            const rows = [...document.querySelectorAll("[data-signup-school] strong:first-child")].map((row) => row.textContent);
            if (rows.length) window.shown.push({ typed: document.querySelector("#signupSchoolSearch").value, first: rows[0] });
        }).observe(document.querySelector("#signupSchoolResults"), { childList: true });
    });
    const name = dialog.locator("[data-signup-school] > span:nth-child(2) strong");

    // Slowly: every pause asks, and the answers come back in the wrong order.
    await box(dialog).pressSequentially("westvi", { delay: 330 });
    await expect(name).toHaveText("Asked westvi");
    await page.waitForTimeout(2_600);
    await expect(name).toHaveText("Asked westvi");
    expect(asked.length).toBeGreaterThanOrEqual(4);

    // Quickly: one question for the lot.
    const before = asked.length;
    await box(dialog).fill("");
    await box(dialog).pressSequentially("lincoln", { delay: 20 });
    await expect(name).toHaveText("Asked lincoln");
    expect(asked.slice(before)).toEqual(["?q=lincoln&limit=20"]);

    // Deleted while an answer is on its way: the ZIP card, and it stays.
    await box(dialog).fill("wests");
    await expect.poll(() => asked.at(-1)).toBe("?q=wests&limit=20");
    for (let left = 5; left; left -= 1) await box(dialog).press("Backspace");
    await expect(dialog.getByText("Find schools nearby")).toBeVisible();
    await page.waitForTimeout(1_900);
    await expect(dialog.getByText("Find schools nearby")).toBeVisible();
    await expect(dialog.locator("#signupSchoolPicker")).toBeHidden();

    // A ZIP while words are still being answered: the schools around it stay.
    await box(dialog).fill("west v");
    await expect.poll(() => asked.at(-1)).toBe("?q=west+v&limit=20");
    await box(dialog).fill("80202");
    await expect(name).toHaveText("Westview High School");
    await page.waitForTimeout(1_900);
    await expect(name).toHaveText("Westview High School");

    // Words while a ZIP is still being looked up: the words stay.
    await box(dialog).fill("80203");
    await box(dialog).fill("lincoln");
    await expect(name).toHaveText("Asked lincoln");
    await page.waitForTimeout(1_200);
    await expect(name).toHaveText("Asked lincoln");

    // And nothing else flashed by in between.
    const shown = await page.evaluate(() => window.shown);
    expect(shown.length).toBeGreaterThan(3);
    for (const { typed, first } of shown) {
        expect(first.toLowerCase()).toBe(/^\d{5}$/.test(typed) ? "westview high school" : `asked ${typed}`);
    }
});

test("a busy, broken or missing connection says so and tries again", async ({ page, context }) => {
    let status = 429;
    const { dialog } = await openWithServer(page, () => status || [named(1, "Westbrook High School")]);
    await box(dialog).fill("west");
    await expect(dialog.getByText("Too many requests. Try again in 20 seconds.")).toBeVisible();
    status = 503;
    await dialog.getByRole("button", { name: "Try Again" }).click();
    await expect(dialog.getByText("Valid is having trouble right now. Please try again in a moment.")).toBeVisible({ timeout: 15_000 });
    status = "no connection";
    await context.setOffline(true);
    await dialog.getByRole("button", { name: "Try Again" }).click();
    await expect(dialog.getByText("You’re offline. Reconnect, then try again.")).toBeVisible({ timeout: 15_000 });
    await context.setOffline(false);
    status = 0;
    await dialog.getByRole("button", { name: "Try Again" }).click();
    await expect(rows(dialog)).toHaveText(/Westbrook High School/);
});

test("schools near the ZIP still filter while the search is down", async ({ page }) => {
    const { dialog } = await openWithServer(page, () => 503);
    await box(dialog).fill("80202");
    await expect(rows(dialog)).toHaveCount(1);
    await box(dialog).fill("westview");
    await expect(dialog.locator("#signupSchoolMessage")).toHaveText("Valid is having trouble right now. Please try again in a moment.", { timeout: 15_000 });
    await expect(rows(dialog)).toHaveText(/Westview High School\s*Denver, CO · 1\.2 mi/);
});

test("a ZIP nobody knows says what to try next", async ({ page }) => {
    const { asked, dialog } = await openWithServer(page, () => []);
    await dialog.getByLabel("ZIP code", { exact: true }).fill("00000");
    await expect(dialog.locator("#signupStatus")).toHaveText("Couldn't find that ZIP. Try another ZIP or search by school.");
    await box(dialog).fill("00000");
    await expect(dialog.locator("#signupStatus")).toHaveText("Couldn't find that ZIP. Try a school or city.");
    expect(asked).toEqual([]);
});
