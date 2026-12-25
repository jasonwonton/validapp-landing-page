import { test, expect } from "@playwright/test";
import { modulePath } from "./fixtures/app-modules.js";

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
    await expect(tick).toHaveAttribute("aria-disabled", "true");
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
    await page.locator("dialog.safety-action-sheet[open]").getByRole("button", { name: "Block", exact: true }).click();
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

// MARK: - Follow-ups from the review of #67

const release = (page) => page.evaluate(() => window.__validPokesDemo?.release());
/** Releases the held requests once `count` of them are waiting. */
async function releaseHeld(page, count) {
    await expect.poll(() => page.evaluate(() => window.__validPokesDemo?.held.length || 0)).toBe(count);
    await release(page);
}

test("a state answer that lands after the profile closed is dropped; reopening reads again", async ({ page }) => {
    await signIn(page, "&pokehold=state");
    await openProfile(page, "Maya Chen");
    await expect.poll(() => page.evaluate(() => window.__validPokesDemo?.held.length || 0)).toBe(1);
    // Closed before the answer (can_poke: true) lands; meanwhile Maya blocks the viewer from her phone.
    await page.locator("#backToClassmatesButton").click();
    await expect(profile(page)).toBeHidden();
    await page.evaluate(async () => {
        const { DemoAPI } = await import("/app/demo-api.js");
        Object.defineProperty(DemoAPI.prototype, "blockedUsers", { configurable: true, get: () => [{ user_id: "classmate-1" }], set() {} });
    });
    await releaseHeld(page, 1);
    await page.waitForTimeout(300);
    await openProfile(page, "Maya Chen");
    // Read again, and nothing shows while that read is out.
    await expect.poll(async () => (await requests(page)).filter((request) => request.path.endsWith("/state/classmate-1")).length).toBe(2);
    await expect(profile(page).locator("[data-poke-act], [data-poke-waiting], [data-poke-row]")).toHaveCount(0);
    await releaseHeld(page, 1);
    await page.waitForTimeout(400);
    await expect(profile(page).locator("[data-poke-act], [data-poke-waiting], [data-poke-row]")).toHaveCount(0);
});

test("a slow answer for the last profile never shows on the next one", async ({ page }) => {
    await signIn(page, "&pokehold=state");
    await openProfile(page, "Maya Chen");
    await page.locator("#backToClassmatesButton").click();
    await openProfile(page, "Noah Williams");
    await releaseHeld(page, 2);
    await expect(profile(page).getByRole("button", { name: "Poke back Noah Williams" })).toBeVisible();
    await page.waitForTimeout(300);
    await expect(profile(page).locator("[data-poke-round]")).toHaveCount(0);
});

test("slow reads from the last account never show after signing in as another", async ({ page }) => {
    await signIn(page, "&pokehold=state,list");
    await openProfile(page, "Maya Chen");
    await page.locator("#backToClassmatesButton").click();
    await page.keyboard.press("Escape");
    await openPokesFromBell(page);
    await expect.poll(() => page.evaluate(() => window.__validPokesDemo.held.length)).toBe(2);
    await page.evaluate(async () => {
        const { DemoAPI } = await import("/app/demo-api.js");
        const save = DemoAPI.prototype.saveSession;
        DemoAPI.prototype.saveSession = function (response) { save.call(this, { ...response, user: { ...response.user, id: "demo-user-2" } }); };
        window.dispatchEvent(new Event("valid:session-expired"));
    });
    await expect(pokesScreen(page)).toBeHidden();
    await page.getByRole("button", { name: /^sign in$/i }).click();
    await expect(page.getByRole("button", { name: "Feed", exact: true })).toBeVisible();
    await release(page);
    await page.waitForTimeout(500);
    await expect(page.locator("[data-poke-row], [data-poke-person], [data-poke-act], [data-poke-waiting]")).toHaveCount(0);
    expect(await page.locator("#pokesScreen [data-pokes-list]").innerHTML()).toBe("");
});

test("a double tap on a row's Poke back sends one", async ({ page }) => {
    await signIn(page, "&pokehold=send");
    await openPokesFromBell(page);
    const back = pokesScreen(page).getByRole("button", { name: "Poke back Noah Williams" });
    await back.dblclick({ force: true });
    await releaseHeld(page, 1);
    await expect(pokesScreen(page).locator("[data-poke-row='poke-noah'] [data-poke-answered]")).toHaveText("Poked back");
    expect((await sends(page)).length).toBe(1);
});

test("a row poked back elsewhere (409) reads Poked back with no error", async ({ page }) => {
    await signIn(page, "&pokes=taken");
    await openPokesFromBell(page);
    await pokesScreen(page).getByRole("button", { name: "Poke back Ava Patel" }).click();
    await expect(pokesScreen(page).locator("[data-poke-row='poke-ava'] [data-poke-answered]")).toHaveText("Poked back");
    await expect(pokesScreen(page).locator(".pokes-error")).toHaveCount(0);
});

test("the viewer's own profile shows no Poke and asks nothing for it", async ({ page }) => {
    await signIn(page);
    await page.evaluate(async () => {
        const { DemoAPI } = await import("/app/demo-api.js");
        const get = DemoAPI.prototype.getProfile;
        DemoAPI.prototype.getProfile = async function (userId) { return userId === "classmate-1" ? { ...await get.call(this), user_id: "demo-user" } : get.call(this, userId); };
    });
    await openProfile(page, "Maya Chen");
    await expect(profile(page).locator(".classmate-profile-card h3")).toHaveText("Jules Rivera");
    await page.waitForTimeout(400);
    await expect(profile(page).locator("[data-poke-act], [data-poke-waiting], [data-poke-row]")).toHaveCount(0);
    expect((await requests(page)).some((request) => request.path.endsWith("/state/demo-user"))).toBe(false);
});

test("Back from Pokes opened by a push returns to the tab the person was on", async ({ page }) => {
    await signIn(page);
    await page.getByRole("button", { name: "Chats", exact: true }).click();
    await page.evaluate(() => navigator.serviceWorker?.dispatchEvent?.(new MessageEvent("message", {
        data: { type: "VALID_NOTIFICATION_CLICK", url: "/app/?signin=1&notification=pokes" },
    })));
    await expect(pokesScreen(page)).toBeVisible();
    await pokesScreen(page).getByRole("button", { name: "Back", exact: true }).click();
    await expect(pokesScreen(page)).toBeHidden();
    await expect(page.locator('.nav-item[data-panel="chats"]')).toHaveAttribute("aria-current", "page");
});

test("signing out in place closes someone's profile and empties it", async ({ page }) => {
    await signIn(page);
    await openProfile(page, "Maya Chen");
    await page.evaluate(() => window.dispatchEvent(new Event("valid:session-expired")));
    await expect(profile(page)).toBeHidden();
    expect(await page.locator("#classmateProfileCard").innerHTML()).toBe("");
});

test("focus stays on the poke control as it changes", async ({ page }) => {
    await signIn(page);
    await openProfile(page, "Maya Chen");
    await profile(page).getByRole("button", { name: "Poke Maya Chen" }).focus();
    await page.keyboard.press("Enter");
    const waiting = profile(page).locator("[data-poke-waiting]");
    // Drawn on the tap, and again when the server answers (120 ms here).
    await expect(waiting).toBeVisible();
    await page.waitForTimeout(500);
    await expect(waiting).toBeFocused();
    await page.locator("#backToClassmatesButton").click();
    await openProfile(page, "Noah Williams");
    await profile(page).getByRole("button", { name: "Poke back Noah Williams" }).focus();
    await page.keyboard.press("Enter");
    await expect(waiting).toBeVisible();
    await page.waitForTimeout(500);
    await expect(waiting).toBeFocused();
});

for (const redesigned of [false, true]) {
    test(`focus stays on a profile's buttons when the whole profile arrives (${redesigned ? "redesigned" : "older"} card)`, async ({ page }) => {
        // The row's name and photo show first; the profile itself answers when the test says so.
        await page.goto("/app/?demo=1&signin=1&recap=off&nominations=1");
        await page.evaluate(async ({ module, enabled }) => {
            const { DemoAPI } = await import(module);
            const config = DemoAPI.prototype.getConfig, read = DemoAPI.prototype.getProfile;
            DemoAPI.prototype.getConfig = async function () { return { ...await config.call(this), profile_redesign_enabled: enabled }; };
            DemoAPI.prototype.getProfile = async function (userId) {
                if (!userId?.startsWith("classmate-")) return read.call(this, userId);
                await new Promise((resolve) => { window.releaseProfile = resolve; });
                return { ...await read.call(this, userId), bio: "Here now" };
            };
        }, { module: modulePath("demo-api.js"), enabled: redesigned });
        await page.getByRole("button", { name: /^sign in$/i }).click();
        await expect(page.getByRole("button", { name: "Feed", exact: true })).toBeVisible();
        const back = page.locator("#backToClassmatesButton");
        const button = (name) => profile(page).getByRole("button", { name });
        const controls = [
            ["Maya Chen", button("Poke Maya Chen")],
            ["Maya Chen", button("Chat with Maya Chen")],
            // Beside Remove: focus must not move over to that one.
            ["Ava Patel", profile(page).locator("[data-friend-profile-act='accept']")],
            ...redesigned ? [["Maya Chen", button(/profile photo/)]] : [],
            // Not on the card: focus is left where it is.
            ["Maya Chen", back],
        ];
        const start = Date.now();
        for (const [at, [person, control]] of controls.entries()) {
            await openProfile(page, person);
            await expect(profile(page).locator("[data-friend-profile-act]").first()).toBeVisible();
            await control.focus();
            // Back in the app two minutes later: the friend requests are read again, and the friend button is drawn again.
            await page.clock.setFixedTime(start + (at + 1) * 120_000);
            await page.evaluate(() => {
                document.querySelector("#classmateProfileCard .friend-profile-actions").dataset.before = "";
                document.dispatchEvent(new Event("visibilitychange"));
            });
            await expect(profile(page).locator("[data-before]")).toHaveCount(0);
            await expect(control).toBeFocused();
            await page.waitForFunction(() => window.releaseProfile);
            await expect(profile(page).getByText("Here now")).toHaveCount(0);
            await page.evaluate(() => { window.releaseProfile(); window.releaseProfile = null; });
            await expect(profile(page).getByText("Here now")).toBeVisible();
            await expect(control).toBeFocused();
            await back.click();
            await expect(profile(page)).toBeHidden();
        }
    });
}

test("the profile opened over Pokes goes back to its place when it closes", async ({ page }) => {
    await signIn(page);
    const place = () => page.evaluate(() => {
        const dialog = document.querySelector("#classmateProfileDialog");
        return [dialog.parentElement.tagName, dialog.previousElementSibling?.id || dialog.previousElementSibling?.tagName];
    });
    const before = await place();
    await openPokesFromBell(page);
    await pokesScreen(page).locator("[data-poke-person='classmate-3']").click();
    await expect(profile(page)).toBeVisible();
    expect(await page.evaluate(() => document.body.lastElementChild.id)).toBe("classmateProfileDialog");
    await page.locator("#backToClassmatesButton").click();
    await expect(profile(page)).toBeHidden();
    expect(await place()).toEqual(before);
});

test.describe("on a 320-wide phone", () => {
    test.use({ viewport: { width: 320, height: 568 } });
    for (const textSize of [100, 125, 150]) {
        test(`Ask's label is never cut beside Poke with browser text at ${textSize}%`, async ({ page }) => {
            await page.goto("/app/?demo=1&signin=1&recap=off");
            // The browser's text size setting is the root font size.
            await page.evaluate((size) => { document.documentElement.style.fontSize = `${size}%`; }, textSize);
            await page.getByRole("button", { name: /^sign in$/i }).click();
            await openProfile(page, "Maya Chen");
            await expect(profile(page).locator("[data-poke-round] button")).toBeVisible();
            const fits = await profile(page).locator("[data-poke-row] .classmate-ask-button").evaluate((link) => {
                const label = link.querySelector("span");
                const round = link.parentElement.querySelector("[data-poke-round]").getBoundingClientRect();
                return {
                    label: label.scrollWidth <= label.clientWidth,
                    link: link.scrollWidth <= link.clientWidth,
                    clear: link.getBoundingClientRect().right <= round.left,
                    whole: label.getClientRects().length > 0 && !/anonymou$/.test(label.innerText.split("\n").at(-1)),
                };
            });
            expect(fits).toEqual({ label: true, link: true, clear: true, whole: true });
        });
    }
    test("Poke stays in the row beside Ask and beside the friend button", async ({ page }) => {
        await signIn(page);
        await openProfile(page, "Maya Chen");
        // Both in the same frame: the row settles by a few pixels as the whole profile arrives.
        await expect(profile(page).locator("[data-poke-round] button")).toBeVisible();
        const [ask, round] = await profile(page).evaluate((page) => ["[data-poke-row] .classmate-ask-button", "[data-poke-round] button"].map((one) => page.querySelector(one).getBoundingClientRect().toJSON()));
        expect(round.x).toBeGreaterThan(ask.x + ask.width);
        expect(Math.abs((round.y + round.height / 2) - (ask.y + ask.height / 2))).toBeLessThan(4);
        expect(await profile(page).locator(".classmate-ask-button").evaluate((link) => link.scrollWidth <= link.clientWidth)).toBe(true);
        await page.locator("#backToClassmatesButton").click();
        await openProfile(page, "Eli Brooks");
        const friend = await profile(page).locator("[data-poke-row] [data-friend-profile-slot]").boundingBox();
        const tick = await profile(page).locator("[data-poke-waiting]").boundingBox();
        expect(tick.x).toBeGreaterThan(friend.x + friend.width);
    });
});
