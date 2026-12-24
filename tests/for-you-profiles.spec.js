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

test("no For You profile: Create profile opens setup", async ({ page }) => {
    await signIn(page, "foryou=noprofile");
    await header(page).getByRole("button", { name: "Create profile" }).click();
    await expect(page.locator("dialog[data-for-you-setup][open]")).toBeVisible();
    await page.getByRole("button", { name: "Not now" }).click();
});

test("watch only shows no profile button at all", async ({ page }) => {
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
    // For You (comments, the rail's Follow and like) now acts as the new profile; posting reads the server's choice.
    expect((await debug(page)).selection.identity_id).toBe("d4000000-0000-4000-8000-000000000021");
    // The layer is inert under your page: read the button itself.
    await expect(page.locator('.fy-layer [data-fy-header-profile]')).toHaveAttribute("aria-label", "Your For You profile @jules.plays");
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
    await expect(page.locator('.fy-layer [data-fy-header-profile]')).toHaveAttribute("aria-label", "Create profile");
});

test("counts that can't be read still say what goes", async ({ page }) => {
    await signIn(page, "foryou=1&fysetup=nocounts");
    await openSwitcher(page);
    await switcher(page).getByRole("button", { name: "Manage profiles" }).click();
    await manage(page).getByRole("button", { name: "Options for @jules.fy" }).click();
    await page.getByRole("button", { name: "Delete", exact: true }).click();
    const sheet = page.locator("dialog.fy-delete-sheet[open]");
    await expect(sheet.locator("[data-delete-message]")).toHaveText("@jules.fy and all of its posts will be deleted. Its followers will lose it. This can't be undone. For You will ask you to choose a profile again.");
    await expect(sheet.getByText("Couldn't load the counts.")).toBeVisible();
    await sheet.getByRole("button", { name: "Cancel" }).click();
});

test("a refused delete says so", async ({ page }) => {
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

test("Create another: nothing copied from the main profile, Cancel, then the new card", async ({ page }) => {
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
});

test("five profiles: no more Create", async ({ page }) => {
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

for (const scheme of ["light", "dark"]) {
    test(`320 px at 150% text (${scheme}): the switch takes its own line under the 44 px buttons; nothing overlaps, leaves the screen or covers a post`, async ({ page }, testInfo) => {
        // 150% is CSS zoom here; on an emulated phone (isMobile) zoom widens the
        // layout viewport instead, so this is measured on the desktop project.
        test.skip(testInfo.project.name === "android", "CSS zoom widens a mobile layout viewport");
        await page.emulateMedia({ colorScheme: scheme });
        await page.setViewportSize({ width: 320, height: 568 });
        await signIn(page, "foryou=1");
        await expect(header(page).getByRole("button", { name: /^Your For You profile/ })).toBeVisible();
        await page.evaluate(() => {
            document.documentElement.style.zoom = "1.5";
            // The real + (post.js) when it is mounted; a stand-in only where it isn't.
            const start = document.querySelector(".fy-layer [data-fy-header-start]");
            const plus = start.querySelector(".fy-post-plus");
            if (plus) plus.hidden = false;
            else start.append(Object.assign(document.createElement("button"), { type: "button", ariaLabel: "Post to For You" }));
            document.querySelector(".fy-layer [data-fy-header-end]").append(Object.assign(document.createElement("button"), { type: "button", ariaLabel: "Search" }));
        });
        // Wrapping takes two ResizeObserver deliveries and an animation frame.
        // Measure once the wrapped height has reached the post and its controls.
        await expect(page.locator(".fy-layer .fy-header-row")).toHaveClass(/\bis-compact\b/);
        await expect(page.locator(".fy-layer")).toHaveCSS("--fy-header-extra", /[1-9]\d*px/);
        const boxes = await page.evaluate(() => {
            const box = (el) => { const r = el.getBoundingClientRect(); return { left: r.left, right: r.right, top: r.top, bottom: r.bottom, width: r.width, height: r.height }; };
            const layer = document.querySelector(".fy-layer");
            const page = [...layer.querySelectorAll(".fy-page")].find((item) => { const r = item.getBoundingClientRect(); return r.top >= -1 && r.top < 10; });
            const info = page?.querySelector(".fy-info");
            const firstText = info ? [...info.querySelectorAll("*")].map(box).filter((item) => item.height > 0).sort((a, b) => a.top - b.top)[0] : null;
            return {
                width: document.documentElement.clientWidth,
                header: box(layer.querySelector(".fy-header-row")),
                switch: box(layer.querySelector(".fy-mode-switch")),
                buttons: [...layer.querySelectorAll(".fy-header-start > :not([hidden]), .fy-header-end > :not([hidden])")].map(box),
                firstText,
                rail: page?.querySelector(".fy-rail") ? box(page.querySelector(".fy-rail")) : null,
                extra: getComputedStyle(layer).getPropertyValue("--fy-header-extra").trim(),
            };
        });
        expect(boxes.buttons).toHaveLength(3);
        expect(boxes.extra).not.toBe("");
        for (const button of boxes.buttons) {
            expect(button.width).toBeGreaterThanOrEqual(43.5);
            expect(button.height).toBeGreaterThanOrEqual(43.5);
            expect(button.left).toBeGreaterThanOrEqual(-0.5);
            expect(button.right).toBeLessThanOrEqual(boxes.width + 0.5);
            const overlaps = button.left < boxes.switch.right && button.right > boxes.switch.left && button.top < boxes.switch.bottom && button.bottom > boxes.switch.top;
            expect(overlaps).toBe(false);
        }
        expect(boxes.switch.top).toBeGreaterThanOrEqual(Math.max(...boxes.buttons.map((button) => button.bottom)) - 0.5);
        expect(Math.abs((boxes.switch.left + boxes.switch.right) / 2 - boxes.width / 2)).toBeLessThan(2);
        // The post's caption block starts below the taller header.
        if (boxes.firstText) expect(boxes.firstText.top).toBeGreaterThanOrEqual(boxes.header.bottom - 0.5);
        // The rail stays under the header too: nothing of it sits under your profile button.
        if (boxes.rail) expect(boxes.rail.top).toBeGreaterThanOrEqual(boxes.header.bottom - 0.5);
    });
}

for (const width of [360, 390, 412]) {
    test(`${width} px at 100% text: the header row and the post under it are exactly as without the wrap rules`, async ({ page }) => {
        await page.setViewportSize({ width, height: 800 });
        await signIn(page, "foryou=1");
        await expect(header(page).getByRole("button", { name: /^Your For You profile/ })).toBeVisible();
        await page.waitForTimeout(500);
        const read = () => page.evaluate(() => {
            const box = (el) => { const r = el?.getBoundingClientRect(); return r ? [r.left, r.top, r.width, r.height].map((n) => Math.round(n * 100) / 100) : null; };
            const layer = document.querySelector(".fy-layer");
            const info = [...layer.querySelectorAll(".fy-page .fy-info")].find((item) => item.getBoundingClientRect().height > 0);
            return { row: box(layer.querySelector(".fy-header-row")), switch: box(layer.querySelector(".fy-mode-switch")), plus: box(layer.querySelector(".fy-post-plus:not([hidden])")), info: box(info), extra: getComputedStyle(layer).getPropertyValue("--fy-header-extra").trim() };
        });
        const withRules = await read();
        const shotWith = await page.locator(".fy-layer").screenshot({ animations: "disabled", mask: [page.locator("video, .fy-poster, .fy-photo")] });
        await page.evaluate(() => { for (const link of document.querySelectorAll("link[data-for-you-switcher-styles]")) link.disabled = true; document.querySelector(".fy-layer .fy-header-profile").style.display = "none"; });
        await page.waitForTimeout(200);
        const without = await read();
        expect(withRules.extra).toBe("");
        expect(withRules.row).toEqual(without.row);
        expect(withRules.switch).toEqual(without.switch);
        expect(withRules.plus).toEqual(without.plus);
        expect(withRules.info).toEqual(without.info);
        // Below the header the pixels are the same.
        await page.evaluate(() => { for (const link of document.querySelectorAll("link[data-for-you-switcher-styles]")) link.disabled = false; });
        await page.waitForTimeout(200);
        const clip = { x: 0, y: withRules.row[1] + withRules.row[3] + 8, width, height: 300 };
        const a = await page.screenshot({ clip, animations: "disabled", mask: [page.locator("video, .fy-poster, .fy-photo")] });
        await page.evaluate(() => { for (const link of document.querySelectorAll("link[data-for-you-switcher-styles]")) link.disabled = true; });
        await page.waitForTimeout(200);
        const b = await page.screenshot({ clip, animations: "disabled", mask: [page.locator("video, .fy-poster, .fy-photo")] });
        // Drawn twice, a few edge pixels can round to the next shade; anything that moves differs by far more.
        const mostShades = await page.evaluate(async (shots) => {
            const [first, second] = await Promise.all(shots.map(async (shot) => {
                const image = await createImageBitmap(new Blob([Uint8Array.from(atob(shot), (c) => c.charCodeAt(0))]));
                const context = new OffscreenCanvas(image.width, image.height).getContext("2d");
                context.drawImage(image, 0, 0);
                return context.getImageData(0, 0, image.width, image.height).data;
            }));
            return first.length === second.length ? first.reduce((most, value, at) => Math.max(most, Math.abs(value - second[at])), 0) : Infinity;
        }, [a, b].map((shot) => shot.toString("base64")));
        expect(mostShades).toBeLessThanOrEqual(2);
        expect(shotWith.length).toBeGreaterThan(0);
    });
}

test("an in-place sign-out closes the switcher and Manage profiles", async ({ page }) => {
    await signIn(page, "foryou=1&fysetup=two");
    await openSwitcher(page);
    await page.evaluate(() => window.dispatchEvent(new Event("valid:session-expired")));
    await expect(switcher(page)).toHaveCount(0);
    await expect(page.locator(".fy-manage-screen:not(.hidden), .fy-profile-screen:not(.hidden)")).toHaveCount(0);
});

test("Find friends uses only opted-in suggestions for the selected profile, including private requests", async ({page}) => {
    await page.setViewportSize({width:320,height:640});
    await signIn(page, "foryou=1&fysetup=two");
    await openSwitcher(page);
    await switcher(page).getByRole("button", {name:"Manage profiles"}).click();
    const screen = manage(page);
    await screen.getByRole("button", {name:/Make @jules.plays active/}).click();
    const find = screen.getByRole("button", {name:/Find friends/});
    await expect(find).toContainText("@jules.plays", {timeout:2500});
    await expect.poll(() => page.evaluate(() => history.state.detail)).toBe(await screen.getAttribute("id"));
    await find.click();
    const friends = page.getByRole("dialog", {name:"Find friends"});
    await expect(friends).toContainText("Only friends who chose to be suggested");
    await expect(friends).toContainText("Your friend Maya");
    await expect(friends.getByRole("switch")).not.toBeChecked();
    const first = friends.locator(".fy-blocks-row").first();
    await expect(first).toHaveCSS("display","flex");
    await expect.poll(() => first.evaluate(el => el.scrollWidth <= el.clientWidth && el.clientHeight < 100)).toBe(true);
    const writes = () => requestsTo(page, r => r.method !== "GET" && !r.path.includes("profile-selection") && /posting-identities/.test(r.path));
    expect(await writes()).toEqual([]);
    await friends.getByRole("button", {name:"Follow @maya.makes",exact:true}).click();
    await expect(friends.getByRole("button",{name:"Following @maya.makes"})).toBeVisible();
    expect((await writes())[0].body).toEqual({follower_identity_id:"d4000000-0000-4000-8000-000000000021"});
    await friends.getByRole("button",{name:"Follow @private.priya", exact:true}).click();
    await friends.getByRole("button",{name:"Requested @private.priya"}).click();
    await page.getByRole("button",{name:"Cancel request", exact:true}).click();
    await expect(friends.getByRole("button",{name:"Follow @private.priya",exact:true})).toBeVisible();
    expect(await friends.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
    await friends.getByRole("button",{name:"Done"}).click();
    await expect.poll(() => page.evaluate(() => history.state.detail)).toBe(await screen.getAttribute("id"));
    await expect(screen).toBeVisible();
    await page.goBack();
    await expect(screen).toHaveCount(0);
    await expect(myProfile(page).getByRole("button",{name:"For You, @jules.plays"})).toBeVisible();
});

test("Settings offers Manage profiles directly, without exposing it to watch-only accounts", async ({page}) => {
    for (const mode of ["1","watch"]) {
        await signIn(page, "foryou=" + mode);
        await page.getByRole("button",{name:"Profile",exact:true}).click();
        await page.locator("[data-profile-settings]").click();
        await expect(page.locator("[data-fy-feed-switch]")).toBeVisible();
        const button = page.locator("#forYouSettings [data-fy-manage-profiles]");
        if (mode === "watch") { await expect(button).toHaveCount(0); continue; }
        await expect(button).toBeVisible({timeout:2500});
        await button.click();
        await expect(manage(page)).toContainText("@jules.fy");
        await manage(page).getByRole("button",{name:"Back"}).click();
        await expect(page.locator("#profileSettingsScreen")).toBeVisible();
    }
});

test("Follow on a previously loaded post uses the new active profile after a switch", async ({page}) => {
    await signIn(page, "foryou=1&fysetup=two");
    await openSwitcher(page);
    await switcher(page).getByRole("button", { name: "@jules.plays", exact:true }).click();
    await expect(myProfile(page).getByRole("button", { name: "For You, @jules.plays" })).toBeVisible();
    await myProfile(page).locator("[data-fy-close]").click();
    await page.locator(".fy-page").first().locator("[data-fy-action=follow]").click();
    const follows = () => requestsTo(page, request => request.method === "PUT" && request.path.endsWith("/follow"));
    await expect.poll(async () => (await follows()).length).toBe(1);
    expect((await follows())[0].body.follower_identity_id).toBe("d4000000-0000-4000-8000-000000000021");
});

test("a lost switch response reconciles the active profile and refreshes hearts without replaying a write", async ({ page }) => {
    await signIn(page, "foryou=1&fysetup=two&fyswitch=lost");
    const heart = page.locator(".fy-page").first().locator("[data-fy-action=like]");
    await heart.click();
    await expect.poll(async () => (await debug(page)).sent.filter(e => e.type === "like").length).toBe(1);
    await openSwitcher(page);
    await switcher(page).getByRole("button", { name: "@jules.plays", exact: true }).click();
    await expect(myProfile(page).getByRole("button", { name: "For You, @jules.plays" })).toBeVisible({timeout: 3500});
    await myProfile(page).locator("[data-fy-close]").click();
    await expect(heart).toHaveAttribute("aria-pressed", "false", {timeout: 3500});
    await heart.click();
    await expect.poll(async () => (await debug(page)).sent.filter(e => e.type === "like").length).toBe(2);
    expect((await requestsTo(page, r => r.path.endsWith("/like"))).map(r => r.method)).toEqual(["PUT", "PUT"]);
    expect(await requestsTo(page, r => r.method === "PUT" && r.path.endsWith("/for-you-profile-selection"))).toHaveLength(1);
    expect(await requestsTo(page, r => r.path.endsWith("/for-you-profile-posts/refresh"))).toHaveLength(1);
});

for (const theme of ["light", "dark"]) test("failed feed avatars keep both profile actions in " + theme, async ({ page }, info) => {
    await page.emulateMedia({ colorScheme: theme });
    const photo = "**/tests/fixtures/for-you/photo2.jpg";
    let release;
    const pending = new Promise(resolve => { release = resolve; });
    await page.route(photo, async route => {
        await pending;
        await route.fulfill({ status: 404 });
    });
    await signIn(page, "foryou=1");
    const own = header(page).getByRole("button", { name: "Your For You profile @jules.fy" });
    const creator = page.locator(".fy-layer .fy-page").first().locator(".fy-avatar-button");
    try {
        for (const button of [own, creator]) await expect(button.locator("img")).toHaveAttribute("src", /photo2\.jpg$/);
    } finally {
        release();
    }
    for (const button of [own, creator]) {
        await expect(button.locator("img")).toHaveCount(0);
        await expect(button.locator("svg.fy-icon")).toBeVisible();
    }
    await page.screenshot({ path: info.outputPath("profile-fallback-" + theme + ".png"), scale: "css" });
    await page.unroute(photo);
    if (theme === "light") {
        await own.click();
        await expect(myProfile(page).getByRole("button", { name: "Edit profile" })).toBeVisible();
    } else {
        await creator.click();
        await expect(myProfile(page).locator("[data-fy-profile-menu]")).toBeVisible();
    }
    const loaded = myProfile(page).locator(".fy-avatar-profile img");
    await expect.poll(() => loaded.evaluateAll(images => images.some(img => img.naturalWidth > 0))).toBe(true);
});
