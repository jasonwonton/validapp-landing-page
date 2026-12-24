import { expect, test } from "@playwright/test";
import { modulePath } from "./fixtures/app-modules.js";
import { captureMemento, syntheticCamera } from "./fixtures/synthetic-camera.js";
const TINY_VP9_MP4 = "AAAAHGZ0eXBpc29tAAACAGlzb21pc28ybXA0MQAAAyZtb292AAAAbG12aGQAAAAAAAAAAAAAAAAAAAPoAAAAyAABAAABAAAAAAAAAAAAAAAAAQAAAAAAAAAAAAAAAAAAAAEAAAAAAAAAAAAAAAAAAEAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAACAAACUXRyYWsAAABcdGtoZAAAAAMAAAAAAAAAAAAAAAEAAAAAAAAAyAAAAAAAAAAAAAAAAAAAAAAAAQAAAAAAAAAAAAAAAAAAAAEAAAAAAAAAAAAAAAAAAEAAAAAAEAAAABAAAAAAACRlZHRzAAAAHGVsc3QAAAAAAAAAAQAAAMgAAAAAAAEAAAAAAcltZGlhAAAAIG1kaGQAAAAAAAAAAAAAAAAAADIAAAAKAFXEAAAAAAAtaGRscgAAAAAAAAAAdmlkZQAAAAAAAAAAAAAAAFZpZGVvSGFuZGxlcgAAAAF0bWluZgAAABR2bWhkAAAAAQAAAAAAAAAAAAAAJGRpbmYAAAAcZHJlZgAAAAAAAAABAAAADHVybCAAAAABAAABNHN0YmwAAACoc3RzZAAAAAAAAAABAAAAmHZwMDkAAAAAAAAAAQAAAAAAAAAAAAAAAAAAAAAAEAAQAEgAAABIAAAAAAAAAAEYTGF2YzYyLjExLjEwMCBsaWJ2cHgtdnA5AAAAAAAAAAAY//8AAAAUdnBjQwEAAAAACoICAgIAAAAAAApmaWVsAQAAAAAQcGFzcAAAAAEAAAABAAAAFGJ0cnQAAAAAAAAPeAAAAAAAAAAYc3R0cwAAAAAAAAABAAAABQAAAgAAAAAUc3RzcwAAAAAAAAABAAAAAQAAABxzdHNjAAAAAAAAAAEAAAABAAAABQAAAAEAAAAoc3RzegAAAAAAAAAAAAAABQAAACcAAAAPAAAADwAAAA8AAAAPAAAAFHN0Y28AAAAAAAAAAQAAA1IAAABhdWR0YQAAAFltZXRhAAAAAAAAACFoZGxyAAAAAAAAAABtZGlyYXBwbAAAAAAAAAAAAAAAACxpbHN0AAAAJKl0b28AAAAcZGF0YQAAAAEAAAAATGF2ZjYyLjMuMTAwAAAACGZyZWUAAABrbWRhdIJJg0IAAPAA9gA4JBwYSgAAMGAAABC///cdr////1/f////8irAAIYAQJKcAFAAAAMgAABCQIYAQJKcAE7gAAMgAABCQIYAQJKcAFAAAAMgAABCQIYAQJKcAE1AAAMgAABCQIYAQJKcAFAAAAMgAABCQIYAQJKcAE=";

const TINY_MP4 = "AAAAIGZ0eXBpc29tAAACAGlzb21pc28yYXZjMW1wNDEAAAN0bW9vdgAAAGxtdmhkAAAAAAAAAAAAAAAAAAAD6AAAAMgAAQAAAQAAAAAAAAAAAAAAAAEAAAAAAAAAAAAAAAAAAAABAAAAAAAAAAAAAAAAAABAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAgAAAp90cmFrAAAAXHRraGQAAAADAAAAAAAAAAAAAAABAAAAAAAAAMgAAAAAAAAAAAAAAAAAAAAAAAEAAAAAAAAAAAAAAAAAAAABAAAAAAAAAAAAAAAAAABAAAAAABAAAAAQAAAAAAAkZWR0cwAAABxlbHN0AAAAAAAAAAEAAADIAAAEAAABAAAAAAIXbWRpYQAAACBtZGhkAAAAAAAAAAAAAAAAAAAyAAAACgBVxAAAAAAALWhkbHIAAAAAAAAAAHZpZGUAAAAAAAAAAAAAAABWaWRlb0hhbmRsZXIAAAABwm1pbmYAAAAUdm1oZAAAAAEAAAAAAAAAAAAAACRkaW5mAAAAHGRyZWYAAAAAAAAAAQAAAAx1cmwgAAAAAQAAAYJzdGJsAAAAvnN0c2QAAAAAAAAAAQAAAK5hdmMxAAAAAAAAAAEAAAAAAAAAAAAAAAAAAAAAABAAEABIAAAASAAAAAAAAAABFUxhdmM2Mi4xMS4xMDAgbGlieDI2NAAAAAAAAAAAAAAAGP//AAAANGF2Y0MBZAAK/+EAF2dkAAqs2V7ARAAAAwAEAAADAMg8SJZYAQAGaOvjyyLA/fj4AAAAABBwYXNwAAAAAQAAAAEAAAAUYnRydAAAAAAAAHcQAAAAAAAAABhzdHRzAAAAAAAAAAEAAAAFAAACAAAAABRzdHNzAAAAAAAAAAEAAAABAAAAOGN0dHMAAAAAAAAABQAAAAEAAAQAAAAAAQAACgAAAAABAAAEAAAAAAEAAAAAAAAAAQAAAgAAAAAcc3RzYwAAAAAAAAABAAAAAQAAAAUAAAABAAAAKHN0c3oAAAAAAAAAAAAAAAUAAALKAAAADAAAAAwAAAAMAAAADAAAABRzdGNvAAAAAAAAAAEAAAOkAAAAYXVkdGEAAABZbWV0YQAAAAAAAAAhaGRscgAAAAAAAAAAbWRpcmFwcGwAAAAAAAAAAAAAAAAsaWxzdAAAACSpdG9vAAAAHGRhdGEAAAABAAAAAExhdmY2Mi4zLjEwMAAAAAhmcmVlAAADAm1kYXQAAAKuBgX//6rcRem95tlIt5Ys2CDZI+7veDI2NCAtIGNvcmUgMTY1IHIzMjIyIGIzNTYwNWEgLSBILjI2NC9NUEVHLTQgQVZDIGNvZGVjIC0gQ29weWxlZnQgMjAwMy0yMDI1IC0gaHR0cDovL3d3dy52aWRlb2xhbi5vcmcveDI2NC5odG1sIC0gb3B0aW9uczogY2FiYWM9MSByZWY9MyBkZWJsb2NrPTE6MDowIGFuYWx5c2U9MHgzOjB4MTEzIG1lPWhleCBzdWJtZT03IHBzeT0xIHBzeV9yZD0xLjAwOjAuMDAgbWl4ZWRfcmVmPTEgbWVfcmFuZ2U9MTYgY2hyb21hX21lPTEgdHJlbGxpcz0xIDh4OGRjdD0xIGNxbT0wIGRlYWR6b25lPTIxLDExIGZhc3RfcHNraXA9MSBjaHJvbWFfcXBfb2Zmc2V0PS0yIHRocmVhZHM9MSBsb29rYWhlYWRfdGhyZWFkcz0xIHNsaWNlZF90aHJlYWRzPTAgbnI9MCBkZWNpbWF0ZT0xIGludGVybGFjZWQ9MCBibHVyYXlfY29tcGF0PTAgY29uc3RyYWluZWRfaW50cmE9MCBiZnJhbWVzPTMgYl9weXJhbWlkPTIgYl9hZGFwdD0xIGJfYmlhcz0wIGRpcmVjdD0xIHdlaWdodGI9MSBvcGVuX2dvcD0wIHdlaWdodHA9MiBrZXlpbnQ9MjUwIGtleWludF9taW49MjUgc2NlbmVjdXQ9NDAgaW50cmFfcmVmcmVzaD0wIHJjX2xvb2thaGVhZD00MCByYz1jcmYgbWJ0cmVlPTEgY3JmPTIzLjAgcWNvbXA9MC42MCBxcG1pbj0wIHFwbWF4PTY5IHFwc3RlcD00IGlwX3JhdGlvPTEuNDAgYXE9MToxLjAwAIAAAAAUZYiEADP//t8y+BTNxYnOzIBcnpcAAAAIQZokbEK//sAAAAAIQZ5CeIX/wYEAAAAIAZ5hdEK/xIAAAAAIAZ5jakK/xIE=";

async function signInToDemo(page, suffix = "") {
    await page.goto(`/app/?demo=1&signin=1${suffix}`);
    await page.getByRole("button", { name: /^sign in$/i }).click();
    await expect(page.getByRole("button", { name: "Chats", exact: true })).toBeVisible();
}

test.describe("Memento calendar boundaries", () => {
    test.use({ timezoneId: "America/New_York" });

    test("the demo ledger follows the device calendar across UTC midnight", async ({ page }) => {
        await page.addInitScript((fixedNow) => {
            const NativeDate = Date;
            class FixedDate extends NativeDate {
                constructor(...args) {
                    super(...(args.length ? args : [fixedNow]));
                }

                static now() {
                    return fixedNow;
                }
            }
            Object.defineProperty(globalThis, "Date", { value: FixedDate, configurable: true });
        }, Date.parse("2030-01-02T02:30:00Z"));
        await signInToDemo(page);
        await page.getByRole("button", { name: "Chats", exact: true }).click();
        await page.getByRole("button", { name: /Weekend Crew/ }).click();
        await page.getByRole("button", { name: "Take a Memento" }).click();
        await expect(page.getByRole("dialog", { name: "Today's Memento" })).toBeVisible();
        const createdLedgerDate = await page.evaluate(async () => {
            const { DemoAPI } = await import("/app/demo-api.js");
            const demo = new DemoAPI();
            const chat = await demo.createChat("demo-user", ["classmate-1"], null);
            return (await demo.getChatDailyRow("demo-user", chat.id)).ledger_date;
        });
        expect(createdLedgerDate).toBe("2030-01-01");
    });
});

// In the release bundle these modules live in the Chats chunks (tests/fixtures/app-modules.js).
const CHAT_MODULES = ["routes/chats.js", "chat/index.js", "chat/appearance.js", "chat/sticker-maker.js", "chat/message-window.js",
    "chat/history.js", "chat/store.js", "chat/models.js", "chat/media.js"].map(modulePath);

test("Chats lazy-loads its feature bundle and shows unread conversations and invitations", async ({ page }) => {
    await page.goto("/app/?demo=1&signin=1");
    const chatResources = () => page.evaluate((modules) => performance.getEntriesByType("resource")
        .map((entry) => new URL(entry.name).pathname)
        .filter((path) => modules.includes(path)), CHAT_MODULES);
    expect(await chatResources()).toEqual([]);
    await page.getByRole("button", { name: /^sign in$/i }).click();
    await page.getByRole("button", { name: "Chats", exact: true }).click();
    await expect(page.locator(".chat-list").getByText("Weekend Crew", { exact: true })).toBeVisible();
    // Invitations wait in Requests (ChatRequestsInboxRow); their buttons live on the Friends page.
    await expect(page.locator("[data-open-requests]")).toContainText("Requests");
    await expect(page.locator(".chat-list").getByText("Maya Chen invited you · 6 people")).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Accept" })).toHaveCount(0);
    // Two unread messages and the two invitations.
    await expect(page.locator("#chatsTabBadge")).toHaveText("4");
    for (const source of ["routes/chats.js", "chat/index.js", "chat/appearance.js", "chat/sticker-maker.js", "chat/message-window.js"]) {
        await expect.poll(chatResources).toContain(modulePath(source));
    }
});

test("declining an invitation removes it from the authoritative chat list", async ({ page }) => {
    await signInToDemo(page);
    await page.getByRole("button", { name: "Chats", exact: true }).click();
    await page.locator("[data-open-requests]").click();
    await page.locator('#friendsScreen article.friends-request').filter({ hasText: "Art Club" }).locator(".friends-request-person").click();
    // Decline is immediate on iOS: no confirmation, straight back to Chats.
    await page.getByRole("button", { name: "Decline" }).click();
    await expect(page.locator("#friendsScreen")).toBeVisible();
    await expect(page.locator("#friendsScreen").getByText("Art Club", { exact: true })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Accept" })).toHaveCount(0);
});

test("a room never locks: friends' Mementos stay blurred until the viewer posts, then reveal", async ({ page }) => {
    await syntheticCamera(page);
    await signInToDemo(page);
    await page.getByRole("button", { name: "Chats", exact: true }).click();
    await page.getByRole("button", { name: /Weekend Crew/ }).click();
    // Every message and the composer are there; nothing says "locked" or offers a skip.
    await expect(page.locator(".chat-message")).toHaveCount(4);
    await expect(page.locator(".chat-composer")).toBeVisible();
    await expect(page.locator(".chat-timeline")).not.toContainText(/Chat locked/);
    await expect(page.getByRole("button", { name: "Skip for today" })).toHaveCount(0);
    // Ava's Memento from today waits, blurred, with the iOS words.
    const hidden = page.getByRole("button", { name: "Post yours to see Ava\u2019s Memento" });
    await expect(hidden).toBeVisible();
    await expect(page.locator('.chat-timeline img[src*="anonymous.webp"]')).toHaveCount(0);
    await expect(page.locator(".chat-timeline")).not.toContainText("Bus ride energy");
    // The card sits above the composer and hides while typing.
    const card = page.getByRole("button", { name: "Take a Memento" });
    await expect(card).toBeVisible();
    await page.getByRole("textbox", { name: "Message" }).focus();
    await expect(card).toBeHidden();
    await page.getByRole("textbox", { name: "Message" }).blur();

    const composer = await captureMemento(page);
    await composer.getByRole("button", { name: "Send to Weekend Crew", exact: true }).click();
    await expect(composer).toBeHidden();
    await expect(card).toBeHidden();
    await expect(hidden).toHaveCount(0);
    await expect(page.locator(".chat-timeline")).toContainText("Bus ride energy");
    await expect(page.locator('[data-open-memento-gallery]')).toBeVisible();
    await expect(page.locator('[data-open-memento-gallery] .chat-moment-streak')).toHaveText('6');
    await expect(page.locator(".chat-message")).toHaveCount(5);
    await expect(page.getByText(/Memento shared/)).toHaveCount(0);
    await page.locator('[data-open-memento-gallery]').click();
    await expect(page.getByRole('dialog', { name: 'Mementos', exact: true })).toBeVisible();
    await expect(page.locator('.memento-days-strip button')).toHaveCount(7);
    await expect(page.locator('.memento-days-strip button.selected')).toHaveCount(1);
});

test("a Memento stays scoped to the active chat like the released iOS contract", async ({ page }) => {
    await syntheticCamera(page);
    await signInToDemo(page);
    await page.getByRole("button", { name: "Chats", exact: true }).click();
    await page.getByRole("button", { name: /Weekend Crew/ }).click();
    const composer = await captureMemento(page);
    await expect(composer.locator(".memento-publish")).toHaveText("Send to Weekend Crew");
    await expect(composer.getByRole("checkbox")).toHaveCount(0);
    await composer.getByRole("button", { name: "Send to Weekend Crew", exact: true }).click();
    await expect(composer).toBeHidden();
    await expect(page.locator(".chat-message.mine .memento-label")).toHaveCount(1);
    await page.getByRole("button", { name: "Back to chats" }).click();
    await page.getByRole("button", { name: /Mateo Lee/ }).click();
    await expect(page.locator(".chat-message.mine .memento-label")).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Take a Memento" })).toBeVisible();
});

test("a Memento in the chat can reply, react, and safely reshare its authoritative entry", async ({ page }) => {
    await signInToDemo(page);
    await page.getByRole("button", { name: "Chats", exact: true }).click();
    await page.getByRole("button", { name: /Noah Williams/ }).click();
    await page.locator('[data-message-id="msg-n2"] [data-view-memento]').click();
    const viewer = page.getByRole("dialog", { name: "Chat media" });
    const image = viewer.getByRole("img", { name: /Jules.*preserved in this chat/ });
    await expect(image).toHaveAttribute("src", /pencil-clipboard\.webp$/);
    await viewer.getByRole("button", { name: "Show alternate Memento view" }).click();
    await expect(image).toHaveAttribute("src", /anonymous\.webp$/);
    await expect(viewer.getByRole("button", { name: "Show primary Memento view" })).toBeVisible();
    await viewer.getByRole("button", { name: "Reply" }).click();
    await expect(page.locator(".chat-reply-draft")).toContainText("Memento");
    await page.locator('[data-message-id="msg-n2"] [data-view-memento]').click();
    await viewer.getByRole("button", { name: /React/ }).click();
    await expect(page.locator('[data-message-id="msg-n2"] .chat-reaction-cluster [data-mark="love"]')).toBeVisible();
    await expect(page.locator('[data-message-id="msg-n2"] .chat-reaction-count')).toHaveText("2");
    const before = await page.locator(".memento-label").count();
    await page.locator('[data-message-id="msg-n2"] [data-view-memento]').click();
    await viewer.getByRole("button", { name: "Send", exact: true }).click();
    const draft = page.locator(".chat-memento-draft");
    await expect(page.getByText("Memento added to message", { exact: true })).toBeVisible();
    await expect(draft).toContainText("Sharing Jules's Memento");
    await expect(draft).toContainText("Add an optional message");
    await expect(draft.getByRole("img", { name: "Jules's Memento" })).toHaveAttribute("src", /pencil-clipboard\.webp$/);
    await page.getByRole("button", { name: "Send message" }).click();
    await expect(draft).toBeHidden();
    await expect(page.locator(".memento-label")).toHaveCount(before + 1);
    const sharedAsReply = page.locator(".chat-message.mine").filter({ has: page.locator(".memento-label") }).last();
    await expect(sharedAsReply).toHaveClass(/sent/);
    await expect(sharedAsReply.locator(".chat-reply-preview")).toContainText("Memento");

    await page.locator('[data-message-id="msg-n2"] [data-view-memento]').click();
    await viewer.getByRole("button", { name: "Send", exact: true }).click();
    await page.getByRole("textbox", { name: "Message" }).fill("Still thinking about this");
    await page.getByRole("button", { name: "Send message" }).click();
    await expect(draft).toBeHidden();
    await expect(page.locator(".memento-label")).toHaveCount(before + 2);
    const shared = page.locator(".chat-message.mine").filter({ hasText: "Still thinking about this" });
    await expect(shared).toHaveCount(1);
    await expect(shared).toHaveClass(/sent/);
});

test("chat sends reconcile optimistic identity and support replies and reactions", async ({ page }) => {
    await signInToDemo(page);
    await page.getByRole("button", { name: "Chats", exact: true }).click();
    await page.getByRole("button", { name: /Noah Williams/ }).click();

    await page.getByRole("textbox", { name: "Message" }).fill("One responsive bubble");
    await page.getByRole("button", { name: "Send message" }).click();
    const message = page.locator(".chat-message").filter({ hasText: "One responsive bubble" });
    await expect(message).toHaveCount(1);
    await expect(message).toHaveClass(/sent/);
    await expect(message).not.toContainText("Sending…");

    await expect(message.locator(".chat-message-actions")).toBeHidden();
    await message.getByRole("button", { name: "Message actions" }).click();
    await expect(message.locator(".chat-message-actions")).toBeVisible();
    await message.getByRole("button", { name: "React love" }).click();
    await expect(message.locator('.chat-reaction-summary [data-mark="love"]')).toBeVisible();
    await expect(message.locator(".chat-reaction-count")).toHaveText("1");
    await message.getByRole("button", { name: "View reactions" }).click();
    const reactors = page.getByRole("dialog", { name: "Message reactions" });
    await expect(reactors).toContainText("Maya Chen");
    await reactors.getByRole("button", { name: "Done" }).click();
    await message.getByRole("button", { name: "Message actions" }).click();
    await message.getByRole("button", { name: "Reply" }).click();
    await expect(page.locator(".chat-reply-draft")).toContainText("One responsive bubble");
    await page.getByRole("textbox", { name: "Message" }).fill("A threaded reply");
    await page.getByRole("button", { name: "Send message" }).click();
    await expect(page.locator(".chat-message").filter({ hasText: "A threaded reply" })).toContainText("One responsive bubble");
});

test("users can create a named group and return to the list from the active Chats tab", async ({ page }) => {
    await signInToDemo(page);
    await page.getByRole("button", { name: "Chats", exact: true }).click();
    await page.getByRole("button", { name: "New chat" }).click();
    await page.getByRole("button", { name: /New Group/ }).click();
    await expect(page.locator(".chat-create-header strong")).toHaveText("New Group");
    await page.getByRole("button", { name: /Maya Chen/ }).click();
    await expect(page.getByRole("button", { name: "Add 1 more" })).toBeDisabled();
    await page.getByRole("button", { name: /Eli Brooks/ }).click();
    await page.getByRole("button", { name: "Next" }).click();
    await expect(page.getByText("Finish your group")).toBeVisible();
    await expect(page.getByText("You and 2 friends")).toBeVisible();
    await page.getByPlaceholder("Group name (optional)").fill("Project Crew");
    await page.getByRole("button", { name: "Create Group" }).click();
    // Contacts couldn't verify these classmates: iOS asks before creating.
    const safety = page.getByRole("dialog", { name: "Do you know everyone here?" });
    await expect(safety).toContainText("Only continue if you know everyone.");
    await safety.getByRole("button", { name: "Create anyway" }).click();
    await expect(page.locator(".chat-room-title")).toContainText("Project Crew");
    await expect(page).toHaveURL(/tab=chats&chat=chat-/);

    await page.getByRole("button", { name: "Chats", exact: true }).click();
    await expect(page.locator('[data-chat-screen="list"] .chat-row').filter({ hasText: "Project Crew" })).toBeVisible();
    await expect(page).toHaveURL(/tab=chats(?!.*chat=)/);
});

test("group owners can rename a chat and invite another classmate", async ({ page }) => {
    await signInToDemo(page);
    await page.getByRole("button", { name: "Chats", exact: true }).click();
    await page.getByRole("button", { name: /Weekend Crew/ }).click();
    await page.getByRole("button", { name: "Chat details" }).click();
    const settings = page.getByRole("dialog", { name: "Chat settings" });
    await settings.locator(".chat-name-setting input").fill("Friday Crew");
    await settings.getByRole("button", { name: "Save", exact: true }).click();
    await expect(page.locator(".chat-room-title")).toContainText("Friday Crew");

    await settings.getByRole("button", { name: "Add people" }).click();
    await page.locator("[data-pick-person]").first().click();
    await page.getByRole("button", { name: "Add 1" }).click();
    // No verified contacts in the default demo. ChatAddPeopleView reviews strangers before inviting.
    const warning = page.getByRole("dialog", { name: "Do you know everyone here?" });
    await warning.getByRole("button", { name: "Send anyway" }).click();
    // ChatRoomView+Chrome.pendingHeaderText: one invitee reads "Waiting on …".
    await expect(page.locator(".chat-room-title")).toContainText("Waiting on");
});

test("group owners can remove a member and refresh the authoritative roster", async ({ page }) => {
    await signInToDemo(page);
    await page.getByRole("button", { name: "Chats", exact: true }).click();
    await page.getByRole("button", { name: /Weekend Crew/ }).click();
    await page.getByRole("button", { name: "Chat details" }).click();
    const settings = page.getByRole("dialog", { name: "Chat settings" });
    await settings.getByRole("button", { name: "Actions for Maya Chen" }).click();
    await page.getByRole("dialog", { name: "Maya Chen", exact: true }).getByRole("button", { name: "Remove from group" }).click();
    await page.getByRole("dialog", { name: "Remove Maya Chen?" }).getByRole("button", { name: "Remove" }).click();
    await expect(settings.getByText("Maya Chen", { exact: true })).toHaveCount(0);
    await expect(page.locator(".chat-room-title")).toContainText("3 members");
});

test("leaving a chat reloads the list without the ended membership", async ({ page }) => {
    await signInToDemo(page);
    await page.getByRole("button", { name: "Chats", exact: true }).click();
    await page.getByRole("button", { name: /Noah Williams/ }).click();
    await page.getByRole("button", { name: "Chat details" }).click();
    await page.getByRole("dialog", { name: "Chat settings" }).getByRole("button", { name: "Leave and delete chat" }).click();
    await page.getByRole("dialog", { name: "Leave & delete this chat?" }).getByRole("button", { name: "Leave & Delete" }).click();
    await expect(page.locator('[data-chat-screen="list"]')).toBeVisible();
    await expect(page.getByRole("button", { name: /Noah Williams/ })).toHaveCount(0);
});

test("notification levels remain editable after each authoritative update", async ({ page }) => {
    await signInToDemo(page);
    await page.getByRole("button", { name: "Chats", exact: true }).click();
    await page.getByRole("button", { name: /Noah Williams/ }).click();
    await page.getByRole("button", { name: "Chat details" }).click();
    // ChatSettingsChoice rows (ChatDetailsView+Settings.swift), one checked at a time.
    const setting = page.getByRole("dialog", { name: "Chat settings" }).getByRole("radiogroup", { name: "Notifications" });
    await setting.getByRole("radio", { name: /Muted/ }).click();
    await expect(setting.getByRole("radio", { name: /Muted/ })).toHaveAttribute("aria-checked", "true");
    await setting.getByRole("radio", { name: /Mementos only/ }).click();
    await expect(setting.getByRole("radio", { name: /Mementos only/ })).toHaveAttribute("aria-checked", "true");
    await expect(setting.getByRole("radio", { name: /Muted/ })).toHaveAttribute("aria-checked", "false");
});

test("group owners can prepare and replace the authoritative group photo", async ({ page }) => {
    await signInToDemo(page);
    await page.getByRole("button", { name: "Chats", exact: true }).click();
    await page.getByRole("button", { name: /Weekend Crew/ }).click();
    await page.getByRole("button", { name: "Chat details" }).click();
    await page.evaluate(async module => {
        const { DemoAPI } = await import(module);
        const upload = DemoAPI.prototype.uploadChatPhoto;
        window.photoUploads = 0;
        DemoAPI.prototype.uploadChatPhoto = function (...args) { window.photoUploads++; return upload.apply(this, args); };
    }, modulePath("demo-api.js"));
    await page.getByLabel("Choose group photo").setInputFiles("assets/AppIconV2.png");
    // ChatDetailsView.savePhoto: "Saving…" while it uploads, then the new photo; no toast.
    await expect.poll(() => page.evaluate(() => window.photoUploads)).toBe(1);
    await expect(page.locator(".chat-details-profile")).not.toContainText("Saving…");
});

test("chat appearance matches iOS and stays private to the user and conversation", async ({ page }) => {
    await signInToDemo(page);
    await page.getByRole("button", { name: "Chats", exact: true }).click();
    await page.getByRole("button", { name: /Noah Williams/ }).click();
    await page.getByRole("button", { name: "Chat details" }).click();

    const settings = page.getByRole("dialog", { name: "Chat settings" });
    const font = settings.getByRole("combobox", { name: "Chat font" });
    const writes = [];
    page.on("request", (request) => {
        if (["POST", "PUT", "PATCH", "DELETE"].includes(request.method())) writes.push(request.url());
    });
    await expect(font.locator("option")).toHaveText(["Valid", "System", "Rounded", "Serif", "Mono"]);
    await expect(settings.getByRole("group", { name: "Chat color" }).getByRole("button")).toHaveCount(6);
    await font.selectOption("serif");
    await settings.getByRole("button", { name: "Purple chat color" }).click();
    await expect(settings.getByRole("button", { name: "Purple chat color" })).toHaveAttribute("aria-pressed", "true");
    await expect(settings.getByText("Only you see these choices.")).toBeVisible();

    const appearance = await page.evaluate(() => {
        const room = document.querySelector(".chat-room-screen");
        const bubble = document.querySelector(".chat-message.mine .chat-bubble");
        const preview = document.querySelector(".chat-appearance-preview");
        const persisted = JSON.parse(localStorage.getItem("valid:chat-appearance:v1"));
        return {
            font: room.dataset.chatFont,
            color: room.dataset.chatColor,
            bubbleColor: getComputedStyle(bubble).backgroundColor,
            bubbleFont: getComputedStyle(bubble).fontFamily,
            previewColor: getComputedStyle(preview).backgroundColor,
            persisted,
        };
    });
    expect(appearance.font).toBe("serif");
    expect(appearance.color).toBe("purple");
    expect(appearance.bubbleColor).toBe("rgb(122, 61, 184)");
    expect(appearance.previewColor).toBe(appearance.bubbleColor);
    expect(appearance.bubbleFont).toContain("Georgia");
    expect(appearance.persisted.entries).toEqual([expect.objectContaining({
        user_id: "demo-user",
        chat_id: "chat-noah",
        font: "serif",
        color: "purple",
    })]);
    expect(JSON.stringify(appearance.persisted)).not.toContain("That was hilarious");
    expect(writes).toEqual([]);

    await settings.getByRole("button", { name: "Done" }).click();
    await page.reload();
    await page.getByRole("button", { name: /^sign in$/i }).click();
    await expect(page.locator(".chat-room-title")).toContainText("Noah Williams");
    await expect(page.locator(".chat-room-screen")).toHaveAttribute("data-chat-font", "serif");
    await expect(page.locator(".chat-room-screen")).toHaveAttribute("data-chat-color", "purple");

    await page.getByRole("button", { name: "Back to chats" }).click();
    await page.getByRole("button", { name: /Weekend Crew/ }).click();
    await expect(page.locator(".chat-room-screen")).toHaveAttribute("data-chat-font", "six7");
    await expect(page.locator(".chat-room-screen")).toHaveAttribute("data-chat-color", "teal");
});

test("chat appearance storage rejects invalid values and remains globally bounded", async ({ page }) => {
    await page.goto("/app/");
    const result = await page.evaluate(async () => {
        const appearance = await import("/app/chat/appearance.js");
        localStorage.removeItem(appearance.CHAT_APPEARANCE_STORAGE_KEY);
        for (let index = 0; index < 105; index += 1) {
            appearance.saveChatAppearance("user-a", `chat-a-${index}`, { font: "rounded", color: "blue" });
        }
        for (let index = 0; index < 105; index += 1) {
            appearance.saveChatAppearance("user-b", `chat-b-${index}`, { font: "monospaced", color: "green" });
        }
        const stored = JSON.parse(localStorage.getItem(appearance.CHAT_APPEARANCE_STORAGE_KEY));
        const deniedStorage = {
            getItem() { throw new Error("denied"); },
            setItem() { throw new Error("denied"); },
        };
        return {
            total: stored.entries.length,
            userA: stored.entries.filter((entry) => entry.user_id === "user-a").length,
            userB: stored.entries.filter((entry) => entry.user_id === "user-b").length,
            newestA: appearance.loadChatAppearance("user-a", "chat-a-104"),
            evictedA: appearance.loadChatAppearance("user-a", "chat-a-0"),
            otherUser: appearance.loadChatAppearance("user-c", "chat-a-104"),
            invalid: appearance.saveChatAppearance("user-c", "chat-c", { font: "invalid", color: "invalid" }),
            denied: appearance.saveChatAppearance("user-d", "chat-d", { font: "serif", color: "pink" }, deniedStorage),
        };
    });

    expect(result).toEqual({
        total: 200,
        userA: 100,
        userB: 100,
        newestA: { font: "rounded", color: "blue" },
        evictedA: { font: "six7", color: "teal" },
        otherUser: { font: "six7", color: "teal" },
        invalid: { font: "six7", color: "teal" },
        denied: { font: "serif", color: "pink" },
    });
});

test("chat settings expose the authoritative account-wide block action", async ({ page }) => {
    await signInToDemo(page);
    await page.getByRole("button", { name: "Chats", exact: true }).click();
    await page.getByRole("button", { name: /Weekend Crew/ }).click();
    await page.getByRole("button", { name: "Chat details" }).click();
    await page.getByRole("button", { name: "Actions for Maya Chen" }).click();
    await page.getByRole("dialog", { name: "Maya Chen", exact: true }).getByRole("button", { name: "Block" }).click();
    await page.getByRole("dialog", { name: "Block Maya?" }).getByRole("button", { name: "Block" }).click();
    await expect(page.getByText("Person blocked", { exact: true })).toBeVisible();
});

test("an exact message deep link restores the requested conversation and target", async ({ page }) => {
    await signInToDemo(page, "&tab=chats&chat=chat-noah&message=msg-n3");
    await expect(page.locator(".chat-room-title")).toContainText("Noah Williams");
    const target = page.locator('[data-message-id="msg-n3"]');
    await expect(target).toContainText("That was hilarious 😂");
    await expect(target).toHaveClass(/deep-linked/);
    await target.getByRole("button", { name: "Message actions" }).click();
    await target.getByRole("button", { name: "Read receipts", exact: true }).click();
    const receipts = page.getByRole("dialog", { name: "Read receipts" });
    await expect(receipts).toContainText("Noah Williams");
    await receipts.getByRole("button", { name: "Done" }).click();
});

test("hide-for-me removes only the local row while unsend renders a tombstone", async ({ page }) => {
    await signInToDemo(page);
    await page.getByRole("button", { name: "Chats", exact: true }).click();
    await page.getByRole("button", { name: /Noah Williams/ }).click();

    const incoming = page.locator('[data-message-id="msg-n1"]');
    await incoming.getByRole("button", { name: "Message actions" }).click();
    await incoming.getByRole("button", { name: "Delete for me" }).click();
    await page.getByRole("dialog", { name: "Delete for you?" }).getByRole("button", { name: "Delete" }).click();
    await expect(incoming).toHaveCount(0);

    const mine = page.locator('[data-message-id="msg-n3"]');
    await mine.getByRole("button", { name: "Message actions" }).click();
    await mine.getByRole("button", { name: "Unsend for everyone" }).click();
    await page.getByRole("dialog", { name: "Unsend this message?" }).getByRole("button", { name: "Unsend" }).click();
    await expect(mine).toHaveCount(0);
    await expect(page.getByText("Message removed", { exact: true })).toBeVisible();
});

test("Chats and Mementos honor the system dark color scheme", async ({ page }) => {
    await page.emulateMedia({ colorScheme: "dark", reducedMotion: "reduce" });
    await signInToDemo(page);
    await page.getByRole("button", { name: "Chats", exact: true }).click();
    await page.getByRole("button", { name: /Noah Williams/ }).click();
    await expect(page.locator(".chat-bubble").first()).toBeVisible();
    const colors = await page.evaluate(() => ({
        scheme: getComputedStyle(document.documentElement).colorScheme,
        page: getComputedStyle(document.body).backgroundColor,
        card: getComputedStyle(document.querySelector(".chat-bubble")).backgroundColor,
        composer: getComputedStyle(document.querySelector(".chat-composer")).backgroundColor,
    }));
    expect(colors.scheme).toBe("dark");
    expect(colors.page).toBe("rgb(7, 24, 26)");
    expect(colors.card).not.toBe("rgb(255, 255, 255)");
    expect(colors.composer).not.toBe("rgb(255, 255, 255)");

    await page.getByRole("button", { name: "Chat details" }).click();
    const settings = page.getByRole("dialog", { name: "Chat settings" });
    await settings.getByRole("button", { name: "Pink chat color" }).click();
    const selected = await page.locator(".chat-message.mine .chat-bubble").first().evaluate((bubble) => ({
        background: getComputedStyle(bubble).backgroundColor,
        color: getComputedStyle(bubble).color,
    }));
    expect(selected).toEqual({ background: "rgb(158, 40, 95)", color: "rgb(237, 243, 243)" });
});

test("explicit chat search opens the exact authoritative message", async ({ page }) => {
    await signInToDemo(page);
    await page.getByRole("button", { name: "Chats", exact: true }).click();
    await page.getByRole("button", { name: "Search chats", exact: true }).click();
    await page.getByRole("searchbox", { name: "Search chats & messages" }).fill("hilarious");
    await page.getByRole("button", { name: /Search all chats & messages/ }).click();
    const result = page.getByRole("button", { name: /Noah Williams.*That was hilarious/ });
    await expect(result).toBeVisible();
    await result.click();
    await expect(page).toHaveURL(/chat=chat-noah.*message=msg-n3/);
    await expect(page.locator('[data-message-id="msg-n3"]')).toHaveClass(/deep-linked/);
});

test("chat media sends a prepared photo through upload, finalize, and message creation", async ({ page, browserName }) => {
    await signInToDemo(page);
    await page.getByRole("button", { name: "Chats", exact: true }).click();
    await page.getByRole("button", { name: /Noah Williams/ }).click();
    await page.getByRole("button", { name: "Open camera" }).click();
    const dialog = page.getByRole("dialog", { name: "Send media" });
    await dialog.locator(".chat-media-file-input").setInputFiles("assets/AppIconV2.png");
    await expect(dialog.locator('.chat-media-publish')).toBeEnabled();
    // iOS caption bars: tap to place one at that height, drag it vertically.
    const stage = dialog.locator(".review-stage");
    const stageBox = await stage.boundingBox();
    await page.mouse.click(stageBox.x + stageBox.width / 2, stageBox.y + stageBox.height * 0.6);
    await dialog.getByRole("textbox", { name: "Caption" }).fill("After practice");
    await dialog.getByRole("textbox", { name: "Caption" }).press("Enter");
    const caption = dialog.getByRole("button", { name: /Media text: After practice/ });
    await expect(caption).toBeVisible();
    await caption.press("ArrowUp");
    for (let step = 0; step < 14; step++) await caption.press("ArrowUp");
    // A photo from the library stays in the chat.
    const delivery = dialog.getByRole("switch", { name: "View once" });
    await expect(delivery).toHaveAttribute("aria-checked", "false");
    await expect(dialog.locator(".send-pill-subtitle")).toHaveText("Keep in chat");
    await dialog.getByRole("button", { name: "Send", exact: true }).click();
    await expect(dialog).toBeHidden();
    const sent = page.locator(".chat-message.mine").last();
    await expect(sent.getByRole("img", { name: "Photo" })).toBeVisible();
    await expect(sent).toContainText("After practice");
    // Native mouse coordinates round to CSS pixels on WebKit. Preserve the
    // dragged location to within one percent rather than requiring subpixels.
    expect(Number(await sent.locator('.chat-media-text').getAttribute('data-overlay-x'))).toBeCloseTo(0.5, 2);
    expect(Number(await sent.locator('.chat-media-text').getAttribute('data-overlay-y'))).toBeCloseTo(0.3, 1);
    await expect(page.getByText("Photo sent", { exact: true })).toHaveCount(0);
});

test("chat media rejects an undecodable MP4 before upload", async ({ page }) => {
    await signInToDemo(page);
    await page.getByRole("button", { name: "Chats", exact: true }).click();
    await page.getByRole("button", { name: /Noah Williams/ }).click();
    await page.getByRole("button", { name: "Open camera" }).click();
    const dialog = page.getByRole("dialog", { name: "Send media" });
    await dialog.locator(".chat-media-file-input").setInputFiles({ name: "broken.mp4", mimeType: "video/mp4", buffer: Buffer.from("not an mp4") });
    await expect(dialog.getByText("That video could not be read.")).toBeVisible();
    await expect(dialog.getByRole("button", { name: "Send", exact: true })).toBeDisabled();
});

for (const [label, script, query, visible] of [
    ["no MediaRecorder", () => Object.defineProperty(window, "MediaRecorder", { configurable: true, value: undefined }), "", false],
    ["Opus only without the ingest", () => Object.defineProperty(window, "MediaRecorder", { configurable: true, value: class { static isTypeSupported(type) { return type.includes("opus"); } } }), "", false],
    ["Opus only with the ingest", () => Object.defineProperty(window, "MediaRecorder", { configurable: true, value: class { static isTypeSupported(type) { return type.includes("opus"); } } }), "&ingest=1", true],
]) {
    test(`voice notes are recorded in the app only; the mic ${visible ? "shows" : "hides"} with ${label}`, async ({ page }) => {
        await page.addInitScript(script);
        await page.addInitScript(() => {
            if (!navigator.mediaDevices) Object.defineProperty(navigator, "mediaDevices", { configurable: true, value: { getUserMedia: async () => ({ getTracks: () => [] }) } });
        });
        await signInToDemo(page, query);
        await page.getByRole("button", { name: "Chats", exact: true }).click();
        await page.getByRole("button", { name: /Noah Williams/ }).click();
        await expect(page.locator('[data-message-id="msg-n4"]')).toBeVisible();
        await expect(page.getByRole("button", { name: "Record voice message", exact: true })).toBeVisible({ visible });
        // Never a voice-file picker, whatever the browser can record.
        await expect(page.locator('input[type="file"][accept*="audio"]')).toHaveCount(0);
        await expect(page.locator(".chat-voice-inline")).toBeHidden();
    });
}

test("the photo/video library turns away audio files instead of sending them as voice notes", async ({ page }) => {
    await signInToDemo(page);
    await page.getByRole("button", { name: "Chats", exact: true }).click();
    await page.getByRole("button", { name: /Noah Williams/ }).click();
    await page.getByRole("button", { name: "Open camera" }).click();
    const dialog = page.getByRole("dialog", { name: "Send media" });
    await dialog.locator(".chat-media-file-input").setInputFiles({ name: "memo.m4a", mimeType: "audio/mp4", buffer: Buffer.from("voice") });
    await expect(dialog.locator(".chat-media-status")).toHaveText("Choose a photo or video.");
    await expect(dialog.getByRole("button", { name: "Send", exact: true })).toBeDisabled();
});

test("compatible browsers can record an MP4 voice message locally before upload", async ({ page }) => {
    await page.addInitScript(() => {
        const stream = { getTracks: () => [{ stop() {} }] };
        Object.defineProperty(navigator, "mediaDevices", {
            configurable: true,
            value: { getUserMedia: async () => stream },
        });
        class FakeMediaRecorder extends EventTarget {
            static isTypeSupported(type) { return type.startsWith("audio/mp4"); }
            constructor(inputStream, options) {
                super();
                this.stream = inputStream;
                this.mimeType = options.mimeType;
                this.state = "inactive";
            }
            start() { this.state = "recording"; }
            stop() {
                this.state = "inactive";
                this.dispatchEvent(new MessageEvent("dataavailable", { data: new Blob(["voice"], { type: "audio/mp4" }) }));
                this.dispatchEvent(new Event("stop"));
            }
        }
        Object.defineProperty(window, "MediaRecorder", { configurable: true, value: FakeMediaRecorder });
    });
    await signInToDemo(page);
    await page.getByRole("button", { name: "Chats", exact: true }).click();
    await page.getByRole("button", { name: /Noah Williams/ }).click();
    const record = page.getByRole("button", { name: "Record voice message", exact: true });
    await expect(record).toBeVisible();
    await record.click();
    await expect(page.locator('.chat-voice-status')).toHaveText('0:00');
    await page.getByRole('button', { name: 'Stop recording and preview' }).click();
    await expect(page.locator('.chat-voice-player')).toBeVisible();
    await expect(page.locator('[data-chat-media-dialog]')).toBeHidden();
    await expect(page.getByRole('button', { name: 'Send voice message' })).toBeEnabled();
    await page.getByRole('button', { name: 'Record again', exact: true }).click();
    await expect(page.locator('.chat-inline-audio')).toBeHidden();
    await expect(page.locator('[data-send-voice]')).toBeDisabled();
    await expect(page.getByRole('button', { name: 'Send voice message' })).toBeHidden();
    await page.getByRole('button', { name: 'Stop recording and preview' }).click();
    await expect(page.getByRole('button', { name: 'Send voice message' })).toBeEnabled();
    const before = await page.locator('.chat-message.mine audio').count();
    await page.getByRole('button', { name: 'Send voice message' }).click();
    await expect(page.locator('.chat-voice-inline')).toBeHidden();
    await expect(page.locator('.chat-message.mine audio')).toHaveCount(before + 1);
});

test("view-once media starts each server session only after reveal and stops after two views", async ({ page }) => {
    await signInToDemo(page);
    await page.getByRole("button", { name: "Chats", exact: true }).click();
    await page.getByRole("button", { name: /Noah Williams/ }).click();
    const message = page.locator('[data-message-id="msg-n4"]');
    await expect(message.getByRole("button", { name: /Photo · Tap to view/ })).toBeVisible();
    await message.getByRole("button", { name: /Photo · Tap to view/ }).click();
    const viewer = page.getByRole("dialog", { name: "Chat media" });
    await expect(viewer).toBeVisible();
    await expect(viewer).toContainText("View once");
    await expect(viewer).toContainText("Game night");
    await viewer.getByRole("button", { name: "Close" }).click();
    await expect(message.getByRole("button", { name: /Photo · Hold to replay/ })).toBeVisible();
    await message.getByRole("button", { name: /Photo · Hold to replay/ }).focus();
    await page.keyboard.press("Enter");
    await expect(viewer).toBeVisible();
    await viewer.getByRole("button", { name: "Close" }).click();
    await expect(message.getByRole("button", { name: /Photo · Opened/ })).toBeDisabled();
});

test("view-once senders see who opened it and when", async ({ page }) => {
    await signInToDemo(page);
    await page.getByRole("button", { name: "Chats", exact: true }).click();
    await page.getByRole("button", { name: /Noah Williams/ }).click();
    const status = page.locator('[data-message-id="msg-n5"]').getByRole("group", { name: "Opened by Noah Williams" });
    await expect(status).toContainText("Opened 5 min. ago");
    await expect(page.getByRole("button", { name: "View receipts" })).toHaveCount(0);
});

test("saved stickers send through the authoritative chat message contract", async ({ page }) => {
    await signInToDemo(page);
    await page.getByRole("button", { name: "Chats", exact: true }).click();
    await page.getByRole("button", { name: /Noah Williams/ }).click();
    await page.getByRole("button", { name: "Send a sticker" }).click();
    const dialog = page.getByRole("dialog", { name: "Send a sticker" });
    await dialog.getByRole("button", { name: "Send saved sticker" }).click();
    await expect(dialog).toBeHidden();
    await expect(page.locator(".chat-message.mine").last().getByRole("img", { name: "Sticker" })).toBeVisible();
});
