import { expect, test } from "@playwright/test";

// Your For You profiles on the localhost demo: the header button, the
// switcher, Manage profiles, Delete and Blocked For You profiles. Words are
// the iPhone's, word for word.

async function signIn(page, query) {
    await page.goto(`/app/?demo=1&signin=1&recap=off&tab=feed&${query}`);
    const dialog = page.locator("#signInDialog[open]");
    await page.waitForTimeout(300);
    await ((await dialog.count()) ? dialog : page).getByRole("button", { name: /^sign in$/i }).first().click();
    await expect(page.locator(".fy-page").first()).toBeVisible({ timeout: 20_000 });
}

const debug = (page) => page.evaluate(() => window.__validForYou.debug());
const requestsTo = async (page, test) => (await debug(page)).requests.filter(test);
const header = (page) => page.locator(".fy-layer .fy-header");
const myProfile = (page) => page.locator(".fy-profile-screen:not(.hidden)");
const switcher = (page) => page.locator("dialog[data-for-you-switcher][open]");
const manage = (page) => page.locator(".fy-manage-screen:not(.hidden)");

async function openSwitcher(page) {
    await header(page).getByRole("button", { name: /^Your For You profile @/ }).click();
    await myProfile(page).getByRole("button", { name: /^For You, @/ }).click();
    await expect(switcher(page)).toBeVisible();
}

test("the header shows your profile's photo first in its end slot; a tap opens your profile, whose title switches profiles", async ({ page }) => {
    await signIn(page, "foryou=1");
    const button = header(page).getByRole("button", { name: "Your For You profile @jules.fy" });
    await expect(button).toBeVisible();
    expect(await page.locator(".fy-layer [data-fy-header-end] > *").first().getAttribute("aria-label")).toBe("Your For You profile @jules.fy");
    await expect(button.locator("img")).toHaveAttribute("src", /photo2\.jpg$/);
    await button.click();
    await expect(myProfile(page).getByRole("button", { name: "Edit profile" })).toBeVisible();
    await expect(myProfile(page).getByRole("button", { name: "For You, @jules.fy" })).toHaveAttribute("aria-description", "Switches accounts");
});

test("no For You profile: Create profile opens setup; watch only shows no button at all", async ({ page }) => {
    await signIn(page, "foryou=noprofile");
    await header(page).getByRole("button", { name: "Create profile" }).click();
    await expect(page.locator("dialog[data-for-you-setup][open]")).toBeVisible();
    await page.getByRole("button", { name: "Not now" }).click();
    await page.goto("about:blank");
    await signIn(page, "foryou=watch");
    await page.waitForTimeout(500);
    await expect(header(page).locator("[data-fy-header-profile]")).toBeHidden();
});

test("the switcher: each profile, the active one checked; a tap makes another active and your page follows", async ({ page }) => {
    await signIn(page, "foryou=1&fysetup=two");
    await openSwitcher(page);
    const sheet = switcher(page);
    await expect(sheet.getByRole("heading", { name: "For You profiles" })).toBeVisible();
    await expect(sheet.getByRole("button", { name: "@jules.fy", exact: true })).toHaveAttribute("aria-pressed", "true");
    await expect(sheet.getByRole("button", { name: "Edit @jules.plays" })).toBeVisible();
    await expect(sheet.getByRole("button", { name: "Create profile" })).toBeVisible();
    await expect(sheet.getByRole("button", { name: "Manage profiles" })).toBeVisible();
    await sheet.getByRole("button", { name: "@jules.plays", exact: true }).click();
    await expect(sheet).toHaveCount(0);
    const put = (await requestsTo(page, (request) => request.method === "PUT" && request.path.endsWith("/for-you-profile-selection")))[0];
    expect(put.body).toEqual({ identity_id: "d4000000-0000-4000-8000-000000000021" });
    await expect(header(page).getByRole("button", { name: "Your For You profile @jules.plays" })).toBeAttached();
    await expect(myProfile(page).getByRole("button", { name: "For You, @jules.plays" })).toBeVisible();
});

test("a switch the server refuses says so in the sheet and changes nothing", async ({ page }) => {
    await signIn(page, "foryou=1&fysetup=two&fyswitch=fail");
    await openSwitcher(page);
    await switcher(page).getByRole("button", { name: "@jules.plays", exact: true }).click();
    await expect(switcher(page).getByRole("alert")).toHaveText("Couldn’t switch profiles. Try again.");
    await expect(switcher(page).getByRole("button", { name: "@jules.fy", exact: true })).toHaveAttribute("aria-pressed", "true");
});

test("Manage profiles: cards with counts, which one For You uses, Make active, and Delete twice with what goes", async ({ page }) => {
    await signIn(page, "foryou=1&fysetup=two");
    await openSwitcher(page);
    await switcher(page).getByRole("button", { name: "Manage profiles" }).click();
    const screen = manage(page);
    await expect(screen.getByRole("heading", { name: "For You profiles" })).toBeVisible();
    await expect(screen.getByText("Post to For You without showing your name, school or friends.")).toBeVisible();
    await expect(screen.getByText("Active in For You")).toHaveCount(1);
    await expect(screen.locator(".fy-manage-card").first()).toContainText("12 posts");
    await expect(screen.locator(".fy-manage-card").first()).toContainText("40 followers");
    await expect(screen.locator(".fy-manage-card").first()).toContainText("1.2K likes");
    await screen.getByRole("button", { name: "Options for @jules.plays" }).click();
    await page.getByRole("button", { name: "Delete", exact: true }).click();
    const sheet = page.locator("dialog.fy-delete-sheet[open]");
    await expect(sheet.getByRole("heading", { name: "Delete @jules.plays?" })).toBeVisible();
    await expect(sheet.locator("[data-delete-message]")).toHaveText("@jules.plays and its 12 posts will be deleted. 40 followers will lose it. This can't be undone.");
    await sheet.getByRole("button", { name: "Delete @jules.plays" }).click();
    await expect(sheet.getByRole("button", { name: "Tap again to delete" })).toBeVisible();
    expect(await requestsTo(page, (request) => request.method === "DELETE")).toEqual([]);
    await sheet.getByRole("button", { name: "Tap again to delete" }).click();
    await expect(sheet).toHaveCount(0);
    await expect(screen.locator(".fy-manage-card")).toHaveCount(1);
    expect((await requestsTo(page, (request) => request.method === "DELETE"))[0].path).toMatch(/posting-identities\/d4000000-0000-4000-8000-000000000021$/);
});

test("deleting the profile For You uses says For You will ask again, then the header offers Create profile", async ({ page }) => {
    await signIn(page, "foryou=1&fysetup=two");
    await openSwitcher(page);
    await switcher(page).getByRole("button", { name: "Manage profiles" }).click();
    await manage(page).getByRole("button", { name: "Options for @jules.fy" }).click();
    await page.getByRole("button", { name: "Delete", exact: true }).click();
    const sheet = page.locator("dialog.fy-delete-sheet[open]");
    await expect(sheet.locator("[data-delete-message]")).toContainText("For You will ask you to choose a profile again.");
    await sheet.getByRole("button", { name: "Delete @jules.fy" }).click();
    await sheet.getByRole("button", { name: "Tap again to delete" }).click();
    await expect(manage(page).getByText("Choose which profile For You uses.")).toBeVisible();
    await expect(header(page).getByRole("button", { name: "Create profile" })).toBeAttached();
});

test("counts that can't be read still say what goes; a refused delete says so", async ({ page }) => {
    await signIn(page, "foryou=1&fysetup=nocounts");
    await openSwitcher(page);
    await switcher(page).getByRole("button", { name: "Manage profiles" }).click();
    await manage(page).getByRole("button", { name: "Options for @jules.fy" }).click();
    await page.getByRole("button", { name: "Delete", exact: true }).click();
    const sheet = page.locator("dialog.fy-delete-sheet[open]");
    await expect(sheet.locator("[data-delete-message]")).toHaveText("@jules.fy and all of its posts will be deleted. Its followers will lose it. This can't be undone. For You will ask you to choose a profile again.");
    await expect(sheet.getByText("Couldn't load the counts.")).toBeVisible();
    await sheet.getByRole("button", { name: "Cancel" }).click();
    await page.goto("about:blank");
    await signIn(page, "foryou=1&fysetup=nodelete");
    await openSwitcher(page);
    await switcher(page).getByRole("button", { name: "Manage profiles" }).click();
    await manage(page).getByRole("button", { name: "Options for @jules.fy" }).click();
    await page.getByRole("button", { name: "Delete", exact: true }).click();
    const refused = page.locator("dialog.fy-delete-sheet[open]");
    await refused.getByRole("button", { name: "Delete @jules.fy" }).click();
    await refused.getByRole("button", { name: "Tap again to delete" }).click();
    await expect(refused.getByRole("alert")).toHaveText("A parent turned off For You profiles.");
});

test("Create another: nothing copied from the main profile, Cancel, then the new card; five profiles: no more Create", async ({ page }) => {
    await signIn(page, "foryou=1");
    await openSwitcher(page);
    await switcher(page).getByRole("button", { name: "Create profile" }).click();
    const sheet = page.locator("dialog[data-for-you-setup][open]");
    await expect(sheet.getByRole("heading", { name: "New For You profile" })).toBeVisible();
    await expect(sheet.getByRole("button", { name: "Cancel" })).toBeVisible();
    await expect(sheet.getByText("Main profile")).toBeHidden();
    await expect(sheet.locator("[data-setup-input=handle]")).toHaveValue("");
    await expect(sheet.getByText("Photo", { exact: true })).toBeVisible();
    await expect(sheet.getByRole("button", { name: "Choose a photo" })).toBeVisible();
    await sheet.locator("[data-setup-input=handle]").fill("jules.two");
    await sheet.getByRole("button", { name: "Create @jules.two" }).click();
    await expect(sheet).toHaveCount(0);
    await expect(manage(page).getByText("@jules.two")).toBeVisible();
    expect(await requestsTo(page, (request) => request.method === "PUT" && request.path.endsWith("/for-you-profile-selection"))).toEqual([]);
    await page.goto("about:blank");
    await signIn(page, "foryou=1&fysetup=five");
    await openSwitcher(page);
    await expect(switcher(page).getByRole("button", { name: "Create profile" })).toHaveCount(0);
    await switcher(page).getByRole("button", { name: "Manage profiles" }).click();
    await expect(manage(page).getByText("You have all 5 For You profiles")).toBeVisible();
});

test("Blocked For You profiles: Unblock asks first, then the row goes", async ({ page }) => {
    await signIn(page, "foryou=1");
    await openSwitcher(page);
    await switcher(page).getByRole("button", { name: "Manage profiles" }).click();
    await manage(page).getByRole("button", { name: /Blocked For You profiles/ }).click();
    const blocks = page.locator(".fy-blocks-screen:not(.hidden)");
    await expect(blocks.getByText("These blocks hide For You profiles between you and remove For You follows.", { exact: false })).toBeVisible();
    await blocks.locator(".fy-blocks-row").filter({ hasText: "@not.nice" }).getByRole("button", { name: "Unblock" }).click();
    await expect(page.getByText("Unblock @not.nice?")).toBeVisible();
    await page.getByRole("button", { name: "Unblock", exact: true }).last().click();
    await expect(blocks.locator(".fy-blocks-row")).toHaveCount(1);
    expect((await requestsTo(page, (request) => request.method === "DELETE"))[0].path).toMatch(/posting-identity-blocks\/b1$/);
});

test("320 px at 150% text: the header's buttons and the switch never overlap or leave the screen", async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 568 });
    await signIn(page, "foryou=1");
    await expect(header(page).getByRole("button", { name: /^Your For You profile/ })).toBeVisible();
    await page.evaluate(() => {
        document.documentElement.style.zoom = "1.5";
        const button = (label) => Object.assign(document.createElement("button"), { type: "button", ariaLabel: label });
        document.querySelector(".fy-layer [data-fy-header-start]").append(button("Post to For You"));
        document.querySelector(".fy-layer [data-fy-header-end]").append(button("Search"));
    });
    const boxes = await page.evaluate(() => {
        const box = (el) => { const r = el.getBoundingClientRect(); return { left: r.left, right: r.right, top: r.top, bottom: r.bottom, width: r.width, height: r.height }; };
        const layer = document.querySelector(".fy-layer");
        return {
            width: document.documentElement.clientWidth,
            switch: box(layer.querySelector(".fy-mode-switch")),
            buttons: [...layer.querySelectorAll(".fy-header-start > *, .fy-header-end > *")].map(box),
        };
    });
    for (const button of boxes.buttons) {
        expect(button.width).toBeGreaterThanOrEqual(43.5);
        expect(button.left).toBeGreaterThanOrEqual(-0.5);
        expect(button.right).toBeLessThanOrEqual(boxes.width + 0.5);
        const overlaps = button.left < boxes.switch.right && button.right > boxes.switch.left && button.top < boxes.switch.bottom && button.bottom > boxes.switch.top;
        expect(overlaps).toBe(false);
    }
    expect(Math.abs((boxes.switch.left + boxes.switch.right) / 2 - boxes.width / 2)).toBeLessThan(2);
});

test("an in-place sign-out closes the switcher and Manage profiles", async ({ page }) => {
    await signIn(page, "foryou=1&fysetup=two");
    await openSwitcher(page);
    await page.evaluate(() => window.dispatchEvent(new Event("valid:session-expired")));
    await expect(switcher(page)).toHaveCount(0);
    await expect(page.locator(".fy-manage-screen:not(.hidden), .fy-profile-screen:not(.hidden)")).toHaveCount(0);
});
