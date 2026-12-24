import { expect, test } from "@playwright/test";
import { syntheticCamera } from "./fixtures/synthetic-camera.js";
import { modulePath } from "./fixtures/app-modules.js";

// The day-one Memento step (Day1WalkthroughView, Day1MementoFlow,
// Day1SaySomethingView): once per account after sign-up's sheets.

async function signUp(page, query) {
    await page.goto(`/app/?demo=1&signup=1&${query}`);
    // Every onboarding event the step sends, as the server would receive it.
    await page.evaluate(async () => {
        const { DemoAPI } = await import("/app/demo-api.js");
        window.onboardingEvents = [];
        DemoAPI.prototype.sendOnboardingEvents = async (body) => { window.onboardingEvents.push(...body.events.map((event) => [event.event, event.step || null, event.properties || null])); };
    });
    const dialog = page.locator("#signupDialog");
    await dialog.locator('[data-signup-age="16"]').click();
    await dialog.getByRole("button", { name: "Get Started!" }).click();
    await dialog.getByRole("button", { name: "Choose Friends" }).click();
    await dialog.getByLabel("ZIP code").fill("90210");
    await dialog.getByRole("option", { name: /Westview High School/ }).click();
    await dialog.getByRole("button", { name: "Continue" }).click();
    await dialog.getByRole("radio", { name: /Senior/ }).click();
    await dialog.getByRole("button", { name: "Continue" }).click();
    await dialog.getByLabel("Phone number").fill("4155550123");
    await dialog.getByRole("button", { name: "Continue" }).click();
    await dialog.getByLabel("First name").fill("Taylor");
    await dialog.getByRole("button", { name: "Continue" }).click();
    await dialog.getByLabel("Last name").fill("Jordan");
    await dialog.getByRole("button", { name: "Continue" }).click();
    await dialog.getByLabel("Username").fill("taylor_j");
    await dialog.getByRole("button", { name: "Continue" }).click();
    await dialog.getByRole("radio", { name: "Non-binary" }).click();
    await dialog.getByRole("button", { name: "Continue" }).click();
    await dialog.getByLabel(/Profile photo/).setInputFiles("assets/valid_logo.png");
    await page.locator(".avatar-crop-dialog").getByRole("button", { name: "Use photo" }).click();
    await dialog.getByRole("button", { name: "Continue" }).click();
    await dialog.getByRole("button", { name: "Create passkey" }).click();
    await dialog.getByRole("button", { name: "Let's Go!" }).click();
    const friends = page.locator("#friendsClassmatesDialog");
    await friends.getByRole("button", { name: "Continue" }).click();
    await friends.getByRole("button", { name: "Get Started!" }).click();
    // Contacts were picked, so inviting them comes next, as on iOS.
    await page.getByRole("dialog", { name: "Invite Friends" }).getByRole("button", { name: "Done" }).click();
}

const events = (page) => page.evaluate(() => window.onboardingEvents);

test("after sign-up: Start a streak, the camera, the picks ticked, then say something", async ({ page }) => {
    await syntheticCamera(page);
    await signUp(page, "day1=1");
    const walkthrough = page.getByRole("dialog", { name: "Start a streak with friends" });
    await expect(walkthrough).toBeVisible();
    await expect(walkthrough.getByText("Picked for you · friends who post Mementos")).toBeVisible();
    for (const name of ["Maya", "Ava", "Eli"]) await expect(walkthrough.getByRole("img", { name: `${name}, picked` })).toBeVisible();
    await expect(walkthrough.getByText("One pic a day: you + what you’re doing (both cameras, one tap)")).toBeVisible();
    await expect(walkthrough.getByText("Lands in your friends’ chats and on their home screen")).toBeVisible();
    await expect(walkthrough.getByText("Send one every day to keep your streak")).toBeVisible();
    await expect(walkthrough.getByText("Only the friends you pick see it.")).toBeVisible();
    await expect(walkthrough.getByRole("button", { name: "Not now" })).toBeVisible();
    expect(await page.evaluate(() => localStorage.getItem("valid.day1MementoStepDecided.demo-user"))).toBe("1");

    await walkthrough.getByRole("button", { name: "Open camera" }).click();
    const camera = page.getByRole("dialog", { name: "Today's Memento" });
    await expect(camera).toBeVisible();
    await expect(camera.locator(".day1-shutter-hint")).toHaveText("Back camera first, then you");
    // One line, above the shutter and never over it.
    const [hint, shutter] = await Promise.all([camera.locator(".day1-shutter-hint").boundingBox(), camera.locator("[data-camera-shutter]").boundingBox()]);
    expect(hint.height).toBeLessThan(40);
    expect(hint.y + hint.height).toBeLessThan(shutter.y);
    await camera.getByRole("button", { name: "Take the back photo", exact: true }).click();
    await expect(camera.locator(".day1-shutter-hint")).toBeHidden();
    await camera.getByRole("button", { name: "Take the front photo", exact: true }).click();
    await expect(camera.locator(".day1-shutter-hint")).toHaveCount(0);
    await expect(camera.getByText("Next: Maya, Ava and 1 more are picked")).toBeVisible();
    await expect(camera.locator(".memento-publish")).toBeEnabled();
    await camera.locator(".memento-publish").click();

    const sendTo = page.getByRole("dialog", { name: "Send to" });
    await expect(sendTo.getByRole("heading", { name: "Friends on Valid" })).toBeVisible();
    await expect(sendTo.getByText("Picked for you: friends in your contacts who are on Valid.")).toBeVisible();
    const picks = sendTo.getByRole("region", { name: "Friends on Valid" });
    await expect(picks.getByRole("button", { name: "Maya Chen" })).toHaveAttribute("aria-pressed", "true");
    await expect(picks.getByRole("button", { name: "Maya Chen" })).toContainText("Mutual contacts · posts Mementos");
    await expect(picks.getByRole("button", { name: "Ava Patel" })).toContainText("Mutual contacts · on Valid lately");
    await expect(picks.getByRole("button", { name: "Eli Brooks" })).toContainText("In your contacts · posts Mementos");
    // Unticking one pick is counted on Send.
    await picks.getByRole("button", { name: "Eli Brooks" }).click();
    await expect(sendTo.locator("[data-send-to-confirm]")).toHaveText(/Send to 2/);
    await sendTo.locator("[data-send-to-confirm]").click();

    const say = page.getByRole("dialog", { name: "Sent to 2 friends" });
    await expect(say).toBeVisible();
    await expect(say.getByText("They’ll get it today. Say something so they write back.")).toBeVisible();
    await say.getByRole("button", { name: "Send “hiii 👋” to Maya" }).click();
    const maya = say.locator(".day1-say-card").filter({ hasText: "Maya" });
    await expect(maya.getByText("Sent", { exact: true })).toBeVisible();
    await expect(say.getByRole("button", { name: "Send “omg hi” to Maya" })).toBeDisabled();
    await expect(say.getByRole("button", { name: "Send “omg hi” to Ava" })).toBeEnabled();
    await say.getByRole("button", { name: "Back to polls" }).click();
    await expect(say).toHaveCount(0);
    await expect(page.locator("#playPanel")).toBeVisible();

    const sent = await events(page);
    const names = sent.map(([name]) => name);
    for (const name of ["day1_memento.shown", "day1_memento.walkthrough_completed", "day1_memento.camera_opened", "day1_memento.coach_shown",
        "day1_memento.review_shown", "day1_memento.send_to_shown", "day1_memento.sent", "day1_memento.say_something_sent"]) expect(names).toContain(name);
    expect(sent.find(([name]) => name === "day1_memento.shown")[1]).toBe("after_invite");
    expect(sent.find(([name]) => name === "day1_memento.coach_shown")[1]).toBe("coach_shutter");
    expect(sent.find(([name]) => name === "day1_memento.sent")[2]).toEqual({ picked: 2, picked_unticked: 1, added: 0, chats: 2, invites: 0 });
});

test("Not now ends the step on Play, and it never comes back for the account", async ({ page }) => {
    await signUp(page, "day1=1");
    const walkthrough = page.getByRole("dialog", { name: "Start a streak with friends" });
    await walkthrough.getByRole("button", { name: "Not now" }).click();
    await expect(walkthrough).toHaveCount(0);
    await expect(page.locator("#playPanel")).toBeVisible();
    // Events are fire and forget: wait for the second to land.
    await expect.poll(async () => (await events(page)).map(([name, step]) => [name, step])).toEqual([["day1_memento.shown", "after_invite"], ["day1_memento.skipped", "after_invite"]]);
    // Asked again for the same account: nothing is fetched or shown.
    const shown = await page.evaluate(async (path) => {
        const { offerDayOne } = await import(path);
        let asked = false;
        await offerDayOne({ api: { getFirstMementoFriends: async () => { asked = true; return { enabled: true, friends: [] }; } }, userId: "demo-user", isCurrent: () => true, openCamera: () => true });
        return asked || Boolean(document.querySelector(".day1-walkthrough"));
    }, modulePath("memento/day-one.js"));
    expect(shown).toBe(false);
});

test("with no picks it asks for a friend who isn't on Valid yet, and closing the camera ends it", async ({ page }) => {
    await syntheticCamera(page);
    await signUp(page, "day1=empty");
    const walkthrough = page.getByRole("dialog", { name: "Send it to a friend who isn’t on Valid yet" });
    await expect(walkthrough).toBeVisible();
    await expect(walkthrough.getByText("Not on Valid yet")).toBeVisible();
    await expect(walkthrough.getByText("A friend from your contacts")).toBeVisible();
    await expect(walkthrough.getByText("Valid texts them a link to your Memento. It shows for 3 days.")).toBeVisible();
    await walkthrough.getByRole("button", { name: "Open camera" }).click();
    const camera = page.getByRole("dialog", { name: "Today's Memento" });
    await camera.getByRole("button", { name: "Take the back photo", exact: true }).click();
    await camera.getByRole("button", { name: "Take the front photo", exact: true }).click();
    await expect(camera.locator(".memento-publish")).toBeEnabled();
    await expect(camera.locator(".day1-next-line")).toHaveCount(0);
    await camera.getByRole("button", { name: "Close" }).click();
    await expect(camera).toBeHidden();
    await expect.poll(async () => (await events(page)).map(([name]) => name)).toContain("day1_memento.closed");
});

test("the step stays off when the server says so or the account already sent a Memento", async ({ page }) => {
    await signUp(page, "day1=0");
    await expect(page.locator("#playPanel")).toBeVisible();
    await expect(page.locator(".day1-walkthrough")).toHaveCount(0);
    const shown = await page.evaluate(async (path) => {
        localStorage.removeItem("valid.day1MementoStepDecided.someone");
        const { offerDayOne } = await import(path);
        await offerDayOne({ api: { getFirstMementoFriends: async () => ({ enabled: true, friends: [{ user_id: "x", first_name: "Maya", reason: "each_other_posted" }], has_sent_memento: true }) }, userId: "someone", isCurrent: () => true, openCamera: () => true });
        return Boolean(document.querySelector(".day1-walkthrough"));
    }, modulePath("memento/day-one.js"));
    expect(shown).toBe(false);
});

test("copy rules match Day1MementoStepPolicy", async ({ page }) => {
    await page.goto("/app/?demo=1");
    const result = await page.evaluate(async (path) => {
        const { pickNames, reviewLine, saySomethingCopy } = await import(path);
        return [pickNames([]), pickNames(["Maya"]), pickNames(["Maya", "Jay"]), pickNames(["Maya", "Jay", "Ava", "Eli", "Rosa"]),
            reviewLine(["Maya"]), reviewLine(["Maya", "Jay"]), reviewLine([]),
            saySomethingCopy({ chatCount: 1, newChats: 0 }), saySomethingCopy({ chatCount: 3, newChats: 2 })];
    }, modulePath("memento/day-one.js"));
    expect(result).toEqual([
        "your friends", "Maya", "Maya and Jay", "Maya, Jay and 3 more",
        "Next: Maya is picked", "Next: Maya and Jay are picked", "Next: send it to a friend who isn’t on Valid yet",
        { title: "Sent to 1 friend", line: "They’ll get it today. Send one every day to keep your streaks going." },
        { title: "Sent to 3 friends", line: "They’ll get it today. Say something so they write back." },
    ]);
});

for (const [width, height] of [[320, 568], [412, 915]]) {
    test(`the walkthrough fits ${width}x${height} without scrolling`, async ({ page }) => {
        await page.setViewportSize({ width, height });
        await signUp(page, "day1=1");
        const walkthrough = page.locator(".day1-walkthrough");
        await expect(walkthrough).toBeVisible();
        const open = await walkthrough.getByRole("button", { name: "Open camera" }).boundingBox();
        expect(open.y + open.height).toBeLessThanOrEqual(height);
        expect(open.height).toBeGreaterThanOrEqual(44);
        expect(await walkthrough.evaluate((node) => node.querySelector(".day1-body").scrollHeight <= node.querySelector(".day1-body").clientHeight + 1)).toBe(true);
    });
}
