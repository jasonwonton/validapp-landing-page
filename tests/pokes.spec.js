import { test, expect } from "@playwright/test";

// Pokes (app/pokes/, six7 docs/pokes.md) on the localhost demo, as the iPhone
// app does them: Poke, Poke back and the grey tick on a profile, the Pokes
// list from the bell, a poke push, and sign-out. app/pokes/demo.js
// documents the ?pokes= states and who is in which state.

async function signIn(page, query = "") {
    await page.goto(`/app/?demo=1&signin=1&recap=off&nominations=1${query}`);
    await page.getByRole("button", { name: /^sign in$/i }).click();
    await expect(page.getByRole("button", { name: "Feed", exact: true })).toBeVisible();
}

const profile = (page) => page.locator("#classmateProfileDialog");
const pokesScreen = (page) => page.getByRole("dialog", { name: "Pokes" });
const requests = (page) => page.evaluate(() => window.__validPokesDemo?.requests || []);
const sends = async (page) => (await requests(page)).filter((request) => request.method === "POST");

const IDS = { "Maya Chen": "classmate-1", "Noah Williams": "classmate-2", "Ava Patel": "classmate-3", "Eli Brooks": "classmate-4", "Sofia Kim": "classmate-5" };

/** Profile → Classmates → their row (reaches every demo classmate). */
async function openProfile(page, name) {
    if (!await page.locator("#classmateDirectoryDialog").evaluate((dialog) => dialog.open)) {
        await page.getByRole("button", { name: "Profile", exact: true }).click();
        await page.locator("#viewClassmatesButton").click();
    }
    await page.locator(`[data-directory-classmate='${IDS[name]}']`).click();
    await expect(profile(page)).toBeVisible();
}

async function openPokesFromBell(page) {
    await page.getByRole("button", { name: "Chats", exact: true }).click();
    await page.locator("[data-open-notifications]").click();
    await page.getByRole("dialog", { name: "Notifications" }).locator("[data-activity-row]").filter({ hasText: "poked you" }).click();
    await expect(pokesScreen(page)).toBeVisible();
}

test("Poke sits at the end of the last button row and turns into the grey tick", async ({ page }) => {
    await signIn(page);
    await openProfile(page, "Maya Chen");
    const poke = profile(page).getByRole("button", { name: "Poke Maya Chen" });
    await expect(poke).toBeVisible();
    // Beside Ask anonymously, in one row with it; no full-width row.
    await expect(profile(page).locator("[data-poke-row] .classmate-ask-button")).toBeVisible();
    await expect(profile(page).locator("[data-poke-act=back]")).toHaveCount(0);
    await poke.click();
    const tick = profile(page).locator("[data-poke-waiting]");
    await expect(tick).toBeDisabled();
    await expect(tick).toHaveAttribute("aria-label", "Poked");
    await expect(tick).toHaveAttribute("aria-description", "You can poke again after they poke you back.");
    expect(await sends(page)).toEqual([{ method: "POST", path: "/users/demo-user/pokes", body: { recipient_user_id: "classmate-1" } }]);
    // Reopened: the server still says it waits.
    await page.locator("#backToClassmatesButton").click();
    await openProfile(page, "Maya Chen");
    await expect(profile(page).locator("[data-poke-waiting]")).toBeVisible();
});

test("a double tap sends one poke", async ({ page }) => {
    await signIn(page, "&pokehold=1");
    await openProfile(page, "Maya Chen");
    const poke = profile(page).getByRole("button", { name: "Poke Maya Chen" });
    await expect(poke).toBeVisible();
    await poke.dblclick({ force: true });
    await profile(page).locator("[data-poke-round] button").click({ force: true }).catch(() => null);
    await expect(profile(page).locator("[data-poke-waiting]")).toBeVisible();
    await page.evaluate(() => window.__validPokesDemo.release());
    await page.waitForTimeout(300);
    expect((await sends(page)).length).toBe(1);
});

test("a refused poke puts the button back and says the server's words", async ({ page }) => {
    await signIn(page, "&pokes=limit");
    await openProfile(page, "Maya Chen");
    await profile(page).getByRole("button", { name: "Poke Maya Chen" }).click();
    const banner = profile(page).locator("[data-poke-dismiss]");
    await expect(banner).toContainText("That's all your pokes for today.");
    await expect(profile(page).getByRole("button", { name: "Poke Maya Chen" })).toBeEnabled();
    await banner.click();
    await expect(banner).toHaveCount(0);
});

test("refusals: not allowed, rate limited, and already poked (which waits)", async ({ page }) => {
    await signIn(page, "&pokes=refused");
    await openProfile(page, "Maya Chen");
    await profile(page).getByRole("button", { name: "Poke Maya Chen" }).click();
    await expect(profile(page).locator("[data-poke-dismiss]")).toContainText("You can't poke this person.");

    await signIn(page, "&pokes=rate");
    await openProfile(page, "Maya Chen");
    await profile(page).getByRole("button", { name: "Poke Maya Chen" }).click();
    await expect(profile(page).locator("[data-poke-dismiss]")).toContainText("Too many tries. Wait a moment and try again.");

    await signIn(page, "&pokes=taken");
    await openProfile(page, "Maya Chen");
    await profile(page).getByRole("button", { name: "Poke Maya Chen" }).click();
    await expect(profile(page).locator("[data-poke-waiting]")).toBeVisible();
    await expect(profile(page).locator("[data-poke-dismiss]")).toHaveCount(0);
});

test("Poke back: a full row only while they poked you, then the tick says Poked back", async ({ page }) => {
    await signIn(page);
    await openProfile(page, "Noah Williams");
    const back = profile(page).getByRole("button", { name: "Poke back Noah Williams" });
    await expect(back).toHaveText("Poke back");
    await expect(profile(page).locator("[data-poke-round]")).toHaveCount(0);
    await back.click();
    await expect(back).toHaveCount(0);
    await expect(profile(page).locator("[data-poke-waiting]")).toHaveAttribute("aria-label", "Poked back");
    // From a profile the poke names the person; the server answers their open poke.
    expect((await sends(page)).at(-1).body).toEqual({ recipient_user_id: "classmate-2" });
});

test("nothing shows where the server says no, and nothing with pokes off", async ({ page }) => {
    await signIn(page);
    // Eli: no Ask link, so the tick ends the friend button's row.
    await openProfile(page, "Eli Brooks");
    await expect(profile(page).locator("[data-poke-row] [data-friend-profile-slot]")).toHaveCount(1);
    await expect(profile(page).locator("[data-poke-waiting]")).toBeVisible();
    await page.locator("#backToClassmatesButton").click();
    // Sofia: a block or an under-13's reach (can_poke false).
    await openProfile(page, "Sofia Kim");
    await expect.poll(async () => (await requests(page)).some((request) => request.path.endsWith("/state/classmate-5"))).toBe(true);
    await page.waitForTimeout(300);
    await expect(profile(page).locator("[data-poke-row], [data-poke-act], [data-poke-waiting]")).toHaveCount(0);
    await expect(profile(page).locator("[data-poke-profile-slot]")).toBeHidden();

    await signIn(page, "&pokes=off");
    await openProfile(page, "Maya Chen");
    await page.waitForTimeout(500);
    await expect(profile(page).locator("[data-poke-row], [data-poke-act]")).toHaveCount(0);
    expect(await requests(page)).toEqual([]);
    // The bell's poke row stays put.
    await page.locator("#backToClassmatesButton").click();
    await page.keyboard.press("Escape");
    await page.getByRole("button", { name: "Chats", exact: true }).click();
    await page.locator("[data-open-notifications]").click();
    await page.getByRole("dialog", { name: "Notifications" }).locator("[data-activity-row]").filter({ hasText: "poked you" }).click();
    await page.waitForTimeout(400);
    await expect(page.locator("#pokesScreen:not(.hidden)")).toHaveCount(0);
});

test("the bell's poke row opens Pokes; Poke back becomes Poked back", async ({ page }) => {
    await signIn(page);
    await openPokesFromBell(page);
    await expect(pokesScreen(page).getByRole("heading", { name: "Pokes" })).toBeVisible();
    const rows = pokesScreen(page).locator("[data-poke-row]");
    await expect(rows).toHaveCount(2);
    await expect(rows.locator(".pokes-text")).toHaveText(["Noah poked you", "Ava poked you"]);
    await expect(rows.first().locator("[data-poke-person]")).toHaveAttribute("aria-description", "Opens their profile");
    await rows.first().getByRole("button", { name: "Poke back Noah Williams" }).click();
    await expect(rows.first().locator("[data-poke-answered]")).toHaveText("Poked back");
    await expect(rows).toHaveCount(2);
    expect((await sends(page)).at(-1)).toEqual({ method: "POST", path: "/users/demo-user/pokes", body: { poke_id: "poke-noah" } });
    // Back: closed; open again: the answered poke is gone (a new list each time).
    await pokesScreen(page).getByRole("button", { name: "Back", exact: true }).click();
    await expect(pokesScreen(page)).toBeHidden();
    await page.getByRole("dialog", { name: "Notifications" }).locator("[data-activity-row]").filter({ hasText: "poked you" }).click();
    await expect(rows).toHaveCount(1);
    await expect(rows.locator(".pokes-text")).toHaveText(["Ava poked you"]);
});

test("a failed poke back shows the server's words in a banner that dismisses", async ({ page }) => {
    await signIn(page, "&pokes=gone");
    await openPokesFromBell(page);
    await pokesScreen(page).getByRole("button", { name: "Poke back Noah Williams" }).click();
    const banner = pokesScreen(page).locator(".pokes-error");
    await expect(banner).toContainText("That poke is gone.");
    await expect(pokesScreen(page).getByRole("button", { name: "Poke back Noah Williams" })).toBeEnabled();
    await banner.click();
    await expect(banner).toHaveCount(0);
});

test("empty and failed lists, with Try again", async ({ page }) => {
    await signIn(page, "&pokes=empty");
    await openPokesFromBell(page);
    await expect(pokesScreen(page)).toContainText("No pokes yet");
    await expect(pokesScreen(page)).toContainText("Poke someone from their profile. They’ll get to poke you back.");

    await signIn(page, "&pokes=fail");
    await openPokesFromBell(page);
    await expect(pokesScreen(page)).toContainText("Couldn’t load your pokes.");
    const before = (await requests(page)).length;
    await pokesScreen(page).getByRole("button", { name: "Try again" }).click();
    await expect.poll(async () => (await requests(page)).length).toBe(before + 1);
    await expect(pokesScreen(page)).toContainText("Couldn’t load your pokes.");
});

test("a row opens the person over the list; a block there takes the row away", async ({ page }) => {
    await signIn(page);
    await openPokesFromBell(page);
    await pokesScreen(page).locator("[data-poke-person='classmate-3']").click();
    await expect(profile(page)).toBeVisible();
    await expect(profile(page).locator(".classmate-profile-card h3")).toHaveText("Ava Patel");
    // Drawn on top: its buttons take the tap.
    await profile(page).getByRole("button", { name: "More profile actions" }).click();
    await profile(page).getByRole("menuitem", { name: "Block" }).click();
    await page.getByRole("dialog", { name: "Block Ava?" }).getByRole("button", { name: "Block" }).click();
    await expect(profile(page)).toBeHidden();
    await expect(pokesScreen(page)).toBeVisible();
    await expect(pokesScreen(page).locator("[data-poke-row]")).toHaveCount(1);
    await expect(pokesScreen(page).locator(".pokes-text")).toHaveText(["Noah poked you"]);
});

test("a name with markup is shown as text, never run", async ({ page }) => {
    await signIn(page, "&pokes=markup");
    await openPokesFromBell(page);
    const first = pokesScreen(page).locator("[data-poke-row]").first();
    await expect(first.locator(".pokes-text")).toHaveText("<img src=x onerror=\"window.__pokeXSS=1\"> poked you");
    await expect(first.locator("img")).toHaveCount(0);
    expect(await page.evaluate(() => window.__pokeXSS)).toBeUndefined();
});

test("a poke push opens the Pokes list", async ({ page }) => {
    await signIn(page);
    await page.evaluate(() => navigator.serviceWorker?.dispatchEvent?.(new MessageEvent("message", {
        data: { type: "VALID_NOTIFICATION_CLICK", url: "/app/?signin=1&notification=pokes" },
    })));
    await expect(pokesScreen(page)).toBeVisible();
    await expect(pokesScreen(page).locator("[data-poke-row]")).toHaveCount(2);
    await expect(page).not.toHaveURL(/notification=/);
});

test("signing out in place closes Pokes and leaves nothing of the account", async ({ page }) => {
    await signIn(page);
    await openProfile(page, "Noah Williams");
    await expect(profile(page).locator("[data-poke-act=back]")).toBeVisible();
    await page.locator("#backToClassmatesButton").click();
    await page.keyboard.press("Escape");
    await openPokesFromBell(page);
    await expect(pokesScreen(page).locator("[data-poke-row]")).toHaveCount(2);
    await page.evaluate(() => window.dispatchEvent(new Event("valid:session-expired")));
    await expect(pokesScreen(page)).toBeHidden();
    expect(await page.locator("#pokesScreen [data-pokes-list]").innerHTML()).toBe("");
    expect(await page.locator("#classmateProfileDialog [data-poke-row], #classmateProfileDialog [data-poke-act]").count()).toBe(0);
    expect(await page.locator("#classmateProfileDialog [data-poke-profile-slot]").evaluateAll((slots) => slots.every((slot) => slot.hidden && !slot.innerHTML))).toBe(true);
    // Signed in again: the list reads afresh, never the last account's rows first.
    await page.getByRole("button", { name: /^sign in$/i }).click();
    await expect(page.getByRole("button", { name: "Feed", exact: true })).toBeVisible();
    await expect(page.locator("#pokesScreen:not(.hidden)")).toHaveCount(0);
});
