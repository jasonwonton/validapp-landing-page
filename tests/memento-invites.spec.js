import { expect, test } from "@playwright/test";
import { syntheticCamera } from "./fixtures/synthetic-camera.js";
import { modulePath } from "./fixtures/app-modules.js";

// Contacts not on Valid in a Memento's Send To (SendToRecipientList
// invitation rows, MementoInviteConfirmation). The server gives hashed
// numbers; like the iPhone, which fills in each number from the address book
// and lists nobody without one, the web lists only contacts whose number this
// tab holds: those picked in sign-up's contact picker.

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

async function spyInvites(page) {
    await page.evaluate(async () => {
        const { DemoAPI } = await import("/app/demo-api.js");
        window.inviteCalls = { list: 0, posts: [] };
        const list = DemoAPI.prototype.getMementoInviteContacts;
        DemoAPI.prototype.getMementoInviteContacts = async function (...args) { window.inviteCalls.list += 1; return list.apply(this, args); };
        const post = DemoAPI.prototype.prepareMementoContactInvites;
        DemoAPI.prototype.prepareMementoContactInvites = async function (...args) { window.inviteCalls.posts.push(structuredClone(args[1])); return post.apply(this, args); };
    });
}

async function capture(page) {
    const camera = page.getByRole("dialog", { name: "Today's Memento" });
    await camera.getByRole("button", { name: "Take the back photo", exact: true }).click();
    await camera.getByRole("button", { name: "Take the front photo", exact: true }).click();
    await expect(camera.locator(".memento-publish")).toBeEnabled();
    await camera.locator(".memento-publish").click();
    return page.getByRole("dialog", { name: "Send to" });
}

test("day one with no picks: contacts picked at sign-up are offered as Not on Valid yet, confirmed, then texted", async ({ page }) => {
    await syntheticCamera(page);
    await signUp(page, "day1=empty");
    await spyInvites(page);
    await page.getByRole("dialog", { name: "Send it to a friend who isn’t on Valid yet" }).getByRole("button", { name: "Open camera" }).click();
    const sendTo = await capture(page);
    const section = sendTo.getByRole("region", { name: "Not on Valid yet" });
    await expect(section).toBeVisible();
    await expect(section.getByText("Valid texts them a link to your Memento. It shows for 3 days.")).toBeVisible();
    await expect(section.getByRole("button", { name: "Riley Demo" })).toContainText("friends on Valid");
    await section.getByRole("button", { name: "Riley Demo" }).click();
    await expect(sendTo.locator("[data-send-to-confirm]")).toHaveText(/Send to 1/);
    await sendTo.locator("[data-send-to-confirm]").click();
    const confirm = page.getByRole("dialog", { name: "Do you want to invite them to Valid to see your Memento?" });
    await expect(confirm.getByText("Valid will text them an invitation with your name.")).toBeVisible();
    // Cancel sends nothing.
    await confirm.getByRole("button", { name: "Cancel" }).click();
    expect(await page.evaluate(() => window.inviteCalls.posts.length)).toBe(0);
    await sendTo.locator("[data-send-to-confirm]").click();
    await page.getByRole("button", { name: "Invite & send" }).click();
    await expect(page.getByRole("dialog", { name: "Sent to 1 friend" })).toBeVisible();
    await expect(page.getByText("They’ll get it today. Send one every day to keep your streaks going.")).toBeVisible();
    const posts = await page.evaluate(() => window.inviteCalls.posts);
    expect(posts).toHaveLength(1);
    expect(posts[0].recipient_phone_numbers).toEqual(["4155550111"]);
    expect(posts[0].timezone).toBeTruthy();
    const sent = (await events(page)).find(([name]) => name === "day1_memento.sent");
    expect(sent[2]).toEqual({ picked: 0, picked_unticked: 0, added: 0, chats: 1, invites: 1 });
});

test("without numbers picked in this tab there is no invite section and nothing is asked", async ({ page }) => {
    await syntheticCamera(page);
    await page.goto("/app/?demo=1&signin=1");
    await spyInvites(page);
    await page.getByRole("button", { name: /^sign in$/i }).click();
    await page.getByRole("button", { name: "Camera", exact: true }).click();
    const sendTo = await capture(page);
    await expect(sendTo.getByRole("region", { name: "Recent chats" })).toBeVisible();
    await expect(sendTo.getByRole("region", { name: "Invite to Valid" })).toHaveCount(0);
    await expect(sendTo.getByRole("region", { name: "Not on Valid yet" })).toHaveCount(0);
    expect(await page.evaluate(() => window.inviteCalls.list)).toBe(0);
});

test("rank and copy follow MementoInviteAudience and SendToInviteCopy", async ({ page }) => {
    await page.goto("/app/?demo=1");
    const result = await page.evaluate(async (path) => {
        const { rankInviteContacts, INVITE_COPY, mementoSendTitle } = await import(path);
        const numbers = new Map([["a", "1"], ["b", "2"], ["c", "3"], ["d", "4"], ["e", "5"], ["f", "6"], ["g", "7"]]);
        const rows = [
            { phone_number: "A", name: "Zed", recommendation_strength: 2 },
            { phone_number: "b", name: "amy", recommendation_strength: 2 },
            { phone_number: "c", name: "On Valid", is_six7_user: true, recommendation_strength: 9 },
            { phone_number: "d", name: "Dee", recommendation_strength: 5 },
            { phone_number: "x", name: "No number", recommendation_strength: 9 },
            { phone_number: "e", name: "Eve", recommendation_strength: 1 },
            { phone_number: "f", name: "Fay", recommendation_strength: 1 },
            { phone_number: "g", name: "Gus", recommendation_strength: 1 },
            { phone_number: "b", name: "amy again", recommendation_strength: 2 },
        ];
        return {
            ranked: rankInviteContacts(rows, numbers).map((row) => row.name),
            copy: INVITE_COPY,
            titles: [
                mementoSendTitle({ chats: [{ display_name: "Crew" }], people: [], invites: [] }),
                mementoSendTitle({ chats: [{ display_name: "Crew" }], people: [], invites: [{}] }),
                mementoSendTitle({ chats: [], people: [], invites: [{}] }),
            ],
        };
    }, modulePath("camera/send-to.js"));
    expect(result.ranked).toEqual(["Dee", "amy", "Zed", "Eve", "Fay"]);
    expect(result.copy.standard).toEqual({ title: "Invite to Valid", note: "Send them their first Memento.", mutualsLabel: "mutuals" });
    expect(result.copy.day1.title).toBe("Not on Valid yet");
    expect(result.titles).toEqual(["Send to Crew", "Send to 2", "Send to 1"]);
});
