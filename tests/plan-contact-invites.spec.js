import { expect, test } from "@playwright/test";
import { modulePath } from "./fixtures/app-modules.js";
import { openPlans } from "./fixtures/plans.js";

// "Invite from contacts" on a Hangout's Invite friends (app/plans/contact-invites.js):
// contacts not on Valid, each with Text. The person's own Messages opens with
// the server's words; nothing is ever sent from here, and a number is only in
// the invite's request and the Messages link. Demo people and 555-01xx numbers.

const IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1";
const COMPUTER = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
const NUMBER = /555-?01/;

const device = (page, userAgent, platform) => page.addInitScript(([userAgent, platform]) => {
    Object.defineProperty(Navigator.prototype, "userAgent", { configurable: true, get: () => userAgent });
    Object.defineProperty(Navigator.prototype, "userAgentData", { configurable: true, get: () => platform && { platform, brands: [], mobile: false } });
}, [userAgent, platform]);

async function inviteFriends(page, webcontacts = "web") {
    await page.goto(`/app/?demo=1&signin=1&recap=off&social=1&webcontacts=${webcontacts}`);
    await page.evaluate(async (path) => {
        const { DemoAPI } = await import(path);
        const request = DemoAPI.prototype.request;
        window.asked = [];
        window.refuse = {};
        DemoAPI.prototype.request = async function (url, options) {
            const invite = url.match(/\/contact-invites(\/[^/]+\/sent)?$/);
            if (invite) {
                asked.push({ url, body: options.body ? JSON.parse(options.body) : null, keepalive: options.keepalive === true });
                const refusal = window.refuse[invite[1] ? "sent" : "create"]?.shift();
                if (refusal) throw Object.assign(new Error(refusal.message || ""), refusal);
            }
            const answer = await request.call(this, url, options);
            // A plan with a chat opens the chat from the list; this is about its page.
            return url.endsWith("/plans") && answer.plans ? { plans: answer.plans.map(({ chat_id, ...plan }) => plan) } : answer;
        };
    }, modulePath("demo-api.js"));
    await page.getByRole("button", { name: /^sign in$/i }).first().click();
    await page.getByRole("button", { name: "Chats", exact: true }).click();
    const screen = await openPlans(page);
    await screen.locator("[data-plan=plan][data-id=movie]").click();
    await screen.locator("[data-plan=invite]").click();
    await expect(screen.getByRole("heading", { name: "Invite from contacts" })).toBeVisible();
    return screen;
}

async function choose(page, screen) {
    await screen.getByRole("button", { name: "Show contacts not on Valid" }).click();
    const sheet = page.locator("#contactsSheet");
    await sheet.getByRole("button", { name: "Choose Friends" }).click();
    await expect(sheet.getByRole("heading", { name: "Invite Friends" })).toBeVisible();
    await sheet.getByRole("button", { name: "Done" }).click();
    await expect(sheet).toHaveCount(0);
}

const contacts = (screen) => screen.locator(".pl-contacts [data-plan=contact-text]");
const opened = (page) => page.evaluate(() => window.__validOpenedMessages || []);
const asked = (page) => page.evaluate(() => window.asked);

test("Text opens Messages to that contact with the server's words and the Hangout's link", async ({ page }) => {
    const screen = await inviteFriends(page);
    await expect(screen.getByText("Not on Valid yet? Text them an invite from your phone.")).toBeVisible();
    await expect(contacts(screen)).toHaveCount(0);
    await choose(page, screen);

    // By name, and only the ones who aren't on Valid.
    await expect(contacts(screen).locator(".pl-summary")).toHaveText(["Mila FontaineNot on Valid", "Theo LindqvistNot on Valid", "Zara NovakNot on Valid"]);
    await screen.getByRole("button", { name: "Text Zara Novak an invite" }).click();
    await expect(screen.getByRole("button", { name: "Zara Novak, invited" })).toContainText("Invited · waiting");
    const [link, ...others] = await opened(page);
    expect(others).toEqual([]);
    const [to, body] = link.split("?&body=");
    expect(to).toBe("sms:+14155550123");
    expect(decodeURIComponent(body)).toMatch(/^You got invited to a plan: 🎬 Movie · this weekend — join on Valid: https:\/\/validapp\.lol\/hangout\/pi\.\w{22}$/);

    // The number went to the server once, for its link; then only that a text went.
    const requests = await asked(page);
    expect(requests).toHaveLength(2);
    expect(requests[0]).toMatchObject({ url: "/users/demo-user/plans/movie/contact-invites", body: { phone_number: "4155550123" } });
    expect(requests[1]).toMatchObject({ body: null, keepalive: true });
    expect(requests[1].url).toMatch(/^\/users\/demo-user\/plans\/movie\/contact-invites\/[\w-]{36}\/sent$/);
    // It isn't in the page, an address or anything the browser keeps.
    expect(await page.evaluate(() => [document.documentElement.outerHTML, location.href, JSON.stringify({ ...localStorage }), JSON.stringify({ ...sessionStorage })].join())).not.toMatch(NUMBER);

    // Invited once: another tap does nothing. A friend can still be picked.
    await screen.getByRole("button", { name: "Zara Novak, invited" }).click({ force: true });
    expect(await opened(page)).toHaveLength(1);
    await screen.locator("[data-plan=pick]").first().click();
    await expect(screen.locator("[data-plan=send-invite]")).toBeEnabled();
    await expect(screen.getByRole("button", { name: "Zara Novak, invited" })).toBeVisible();
});

// Android's Messages decodes the whole address before it looks for the text.
const onAndroid = (link) => decodeURIComponent(decodeURIComponent(link).split("&").find((part) => part.startsWith("body=")).slice(5).replaceAll("+", " "));
const onIPhone = (link) => decodeURIComponent(link.split("&").find((part) => part.startsWith("body=")).slice(5));

for (const [phone, read, name] of [["Android", onAndroid, "Bowling ＆ pizza, 50％ off ＋ prizes"], ["iPhone", onIPhone, "Bowling & pizza, 50% off + prizes"]]) {
    test(`on ${phone}, a plan's name with & in it arrives whole, and so does the link`, async ({ page }) => {
        if (phone === "iPhone") await device(page, IPHONE, null);
        else await device(page, "Mozilla/5.0 (Linux; Android 15; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36", "Android");
        const screen = await inviteFriends(page);
        await page.evaluate(async (path) => {
            const { DemoAPI } = await import(path);
            const request = DemoAPI.prototype.request;
            DemoAPI.prototype.request = async function (url, options) {
                const answer = await request.call(this, url, options);
                if (!url.endsWith("/contact-invites")) return answer;
                window.planLink = answer.url;
                return { ...answer, message: answer.message.replace("🎬 Movie", "🎳 Bowling & pizza, 50% off + prizes") };
            };
        }, modulePath("demo-api.js"));
        await choose(page, screen);
        await screen.getByRole("button", { name: "Text Zara Novak an invite" }).click();
        await expect(screen.getByRole("button", { name: "Zara Novak, invited" })).toBeVisible();
        const [text] = await opened(page);
        expect(read(text)).toBe(`You got invited to a plan: 🎳 ${name} · this weekend — join on Valid: ${await page.evaluate(() => window.planLink)}`);
    });
}

for (const theme of ["light", "dark"]) test(`one search finds friends and contacts in ${theme}`, async ({ page }, info) => {
    await page.setViewportSize({ width: 393, height: 852 });
    await page.emulateMedia({ colorScheme: theme });
    const screen = await inviteFriends(page);
    await page.screenshot({ path: info.outputPath(`contacts-ask-${theme}.png`), scale: "css" });
    await choose(page, screen);
    await screen.getByRole("button", { name: "Text Theo Lindqvist an invite" }).click();
    await expect(screen.getByRole("button", { name: "Theo Lindqvist, invited" })).toBeVisible();
    await screen.evaluate((el) => el.scrollTo(0, el.scrollHeight));
    await expect(screen.getByRole("button", { name: "Choose More Friends" })).toBeInViewport({ ratio: 1 });
    expect(await screen.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
    await page.screenshot({ path: info.outputPath(`contacts-${theme}.png`), scale: "css" });

    const search = screen.getByRole("searchbox", { name: "Search friends and contacts" });
    await search.fill("zara");
    await expect(contacts(screen)).toHaveCount(1);
    await expect(screen.getByText("No friends match.")).toBeVisible();
    // The row found is the one that is texted.
    await contacts(screen).click();
    await expect.poll(async () => (await opened(page)).at(-1)).toContain("sms:+14155550123?");
    await search.fill("maya");
    await expect(screen.getByText("No contacts match.")).toBeVisible();
    await expect(screen.locator("[data-plan=pick]:visible")).toHaveCount(1);
});

test("a browser that can't open contacts says so, and the Hangout's link is right below", async ({ page }) => {
    await device(page, IPHONE, null);
    const screen = await inviteFriends(page, "nopicker");
    await expect(screen.getByText("This browser can't open your contacts. Share your invite so friends can join you.")).toBeVisible();
    await expect(screen.locator("[data-choose-friends], [data-plan=contact-text]")).toHaveCount(0);
    await screen.getByRole("button", { name: /^Share invite link/ }).click();
    await expect(screen.getByRole("textbox", { name: "Invite link" })).toHaveValue(/^https:\/\/validapp\.lol\/hangout\/pl\./);
    // Back returns to Invite friends, where it was opened.
    await screen.locator("[data-plan=back]").click();
    await expect(screen.getByRole("heading", { name: "Invite from contacts" })).toBeVisible();
    expect(await asked(page)).toEqual([]);
});

test("another Android browser gets the sheet the web shows for that: Open in Chrome", async ({ page }) => {
    const screen = await inviteFriends(page, "otherbrowser");
    await screen.getByRole("button", { name: "Show contacts not on Valid" }).click();
    const sheet = page.locator("#contactsSheet");
    await expect(sheet).toContainText("Open Valid in Chrome to add friends from your contacts, or share your invite.");
    await expect(sheet.getByRole("link", { name: "Open in Chrome" })).toBeVisible();
    await sheet.getByRole("button", { name: "Not now" }).click();
    await expect(contacts(screen)).toHaveCount(0);
});

test("a refused invite opens nothing and says why; a lost report goes again", async ({ page }) => {
    const screen = await inviteFriends(page);
    await choose(page, screen);
    const zara = screen.getByRole("button", { name: "Text Zara Novak an invite" });
    await page.evaluate(() => { window.refuse.create = [{ status: 409, detail: { code: "plan_contact_on_valid" } }]; });
    await zara.click();
    await expect(screen.getByRole("alert")).toHaveText("Zara Novak is already on Valid — invite them from your friends.");
    expect(await opened(page)).toEqual([]);

    // The server refused the report: the row stays, to try again.
    await page.evaluate(() => { window.refuse.sent = [{ status: 404 }]; });
    await zara.click();
    await expect(screen.getByRole("alert")).toHaveText("Your text went, but Valid didn't hear back. Try inviting them again.");
    await expect(zara).toBeVisible();

    // Lost while Messages was in front: it goes again by itself.
    await page.evaluate(() => { window.refuse.sent = [{ status: 0 }]; window.asked = []; });
    await zara.click();
    await expect(screen.getByRole("button", { name: "Zara Novak, invited" })).toBeVisible();
    await expect(screen.getByRole("alert")).toHaveCount(0);
    const reports = (await asked(page)).filter(({ url }) => url.endsWith("/sent"));
    expect(reports).toHaveLength(2);
    expect(reports[0].url).toBe(reports[1].url);
});

test("with no Messages the share sheet carries the words, and closing it invites nobody", async ({ page }) => {
    await device(page, COMPUTER, "Windows");
    await page.addInitScript(() => {
        window.shares = [];
        navigator.share = async (data) => {
            shares.push(data);
            if (shares.length === 1) throw new DOMException("Closed", "AbortError");
        };
    });
    const screen = await inviteFriends(page);
    await choose(page, screen);
    await screen.getByRole("button", { name: "Text Mila Fontaine an invite" }).click();
    await expect.poll(() => page.evaluate(() => shares.length)).toBe(1);
    const mila = screen.getByRole("button", { name: "Text Mila Fontaine an invite" });
    await expect(mila).not.toHaveAttribute("aria-disabled");
    expect(await asked(page)).toHaveLength(1);
    await mila.click();
    await expect(screen.getByRole("button", { name: "Mila Fontaine, invited" })).toBeVisible();
    const [, share] = await page.evaluate(() => shares);
    expect(Object.keys(share)).toEqual(["text"]);
    expect(share.text).toMatch(/^You got invited to a plan: 🎬 Movie · this weekend — join on Valid: https:\/\/validapp\.lol\/hangout\/pi\./);
    expect(await opened(page)).toEqual([]);
});
