import { openForYouInbox } from "./fixtures/chat-accounts.js";
import { expect, test } from "@playwright/test";
import { modulePath } from "./fixtures/app-modules.js";

const gate = modulePath("for-you/profile-gate.js");
const quote = "Loved your latest sketch!";
const button = (page, name) => page.locator(".fy-dm").getByRole("button", { name, exact: true });
const attempts = page => page.evaluate(() => window.attempts);

async function openReply(page, width = 320, theme = "light") {
    await page.setViewportSize({ width, height: width === 320 ? 568 : 844 });
    await page.emulateMedia({ colorScheme: theme });
    await page.addInitScript(() => {
        window.EventSource = class extends EventTarget {
            constructor() { super(); window.chatStream = this; }
            close() {}
        };
    });
    await page.goto("/app/?demo=1&signin=1&recap=off&tab=chats&fychat=1");
    await page.evaluate(async path => {
        const { DemoAPI } = await import(path);
        DemoAPI.prototype.chatEventsURL = () => "/fixture";
    }, modulePath("demo-api.js"));
    await page.getByRole("button", { name: /^sign in$/i }).first().click();
    await openForYouInbox(page);
    const dm = page.locator(".fy-dm");
    await dm.locator(".dm-row").first().click();
    await button(page, quote).click();
    await button(page, "Reply").click();
    await expect(dm.locator("[data-reply]")).toContainText(quote);
    await page.evaluate(async path => {
        const { api } = (await import(path)).forYouScreens();
        const request = api.request;
        window.attempts = [];
        api.request = async (url, options) => {
            if (url.endsWith("/messages") && options?.method === "POST") {
                attempts.push(structuredClone(options.body));
                if (window.refuseReply && options.body.reply_to_message_id) {
                    window.omit = true;
                    throw { status:400, detail:{ code:"reply_unavailable", message:"private server detail" } };
                }
                if (window.holdNudge && attempts.length === 1) await new Promise(resolve => { window.release = resolve; });
                const result = await request(url, options);
                if (window.loseReply && attempts.length === 1) throw {status:503};
                return result;
            }
            if (url.includes("/messages?")) {
                const result = await request(url, options);
                if (window.omit) result.messages = result.messages.filter(m => m.id !== "3");
                if (window.hold) {
                    window.hold = false;
                    await new Promise(resolve => { window.release = resolve; });
                }
                return result;
            }
            return request(url, options);
        };
    }, gate);
    return dm;
}

for (const width of [320,390]) for (const theme of ["light","dark"]) {
    test("an unavailable quote offers explicit unquoted retry at " + width + " in " + theme, async ({page}, info) => {
        const dm = await openReply(page, width, theme);
        const text = dm.locator("textarea");
        await page.evaluate(() => { window.refuseReply = true; });
        await text.fill("where do you live");
        await button(page, "Send").click();
        await button(page, "Edit").click();
        await text.fill("great work!");
        await button(page, "Send").click();
        await expect(dm.locator("[data-reply]")).toBeHidden({timeout:1400});
        await expect(text).toHaveValue("great work!");
        await expect(dm).not.toContainText("private server detail");
        await expect(dm).toContainText("That message can’t be replied to. Tap to send without the reply.");
        expect(await dm.textContent()).not.toContain(quote);
        const retry = button(page,"Try again");
        await expect(retry).toBeVisible();
        expect(await attempts(page)).toHaveLength(1);
        expect(await dm.evaluate(node => node.scrollWidth <= node.clientWidth)).toBe(true);
        await page.screenshot({ path:info.outputPath(`reply-${width}-${theme}.png`), scale:"css", animations:"disabled" });
        await retry.click();
        await expect(text).toHaveValue("");
        const [first,second] = await attempts(page);
        expect(first).toMatchObject({ reply_to_message_id:"3", warning_kind:"opener", solicitation_warning:"edited", nudge:true, shows_refusal:true });
        const { reply_to_message_id, ...unquoted } = first;
        expect(second).toEqual(unquoted);
        await expect(dm.locator(".dm-line.mine")).toHaveCount(1);
    });
}

test("the newest page drops a withdrawn quote but keeps the unsent text", async ({page}) => {
    const dm = await openReply(page);
    await dm.locator("textarea").fill("looks great!");
    await page.evaluate(() => { window.omit = true; document.dispatchEvent(new Event("visibilitychange")); });
    await expect(dm.locator("[data-messages]")).not.toContainText(quote);
    await expect(dm.locator("[data-reply]")).toBeHidden({timeout:1400});
    await expect(dm.locator("textarea")).toHaveValue("looks great!");
    await button(page,"Send").click();
    await expect(dm.locator("textarea")).toHaveValue("");
    expect((await attempts(page))[0]).not.toHaveProperty("reply_to_message_id");
});

async function withdraw(page) {
    await page.evaluate(() => {
        window.omit = true;
        const detail = { type:"for_you_chat_message_deleted", identity_id:window.__validForYou.debug().selection.identity_id,
            for_you_chat_id:"room-1", message_id:"3" };
        window.chatStream.dispatchEvent(new MessageEvent("chat", {data:JSON.stringify(detail)}));
    });
}

test("a live deletion cannot be undone by an older read", async ({page}) => {
    const dm = await openReply(page);
    await page.evaluate(() => { window.hold = true; document.dispatchEvent(new Event("visibilitychange")); });
    await page.waitForFunction(() => typeof window.release === "function");
    await withdraw(page);
    await expect(dm).not.toContainText(quote);
    await page.evaluate(() => window.release());
    expect(await dm.textContent()).not.toContain(quote);
});

test("a lost send and then a deleted original still retries the identical request", async ({page}) => {
    const dm = await openReply(page);
    await page.evaluate(() => { window.loseReply = true; });
    await dm.locator("textarea").fill("looks great!");
    await button(page,"Send").click();
    await expect(button(page,"Try again")).toBeVisible();
    await withdraw(page);
    await expect(dm).not.toContainText(quote);
    await button(page,"Send").click();
    await expect(dm.locator("textarea")).toHaveValue("");
    const [first,second] = await attempts(page);
    expect(second).toEqual(first);
    await expect(dm.locator(".dm-line.mine")).toHaveCount(1);
});

test("a deleted reply target leaves the safety warning in place until an explicit choice", async ({page}) => {
    const dm = await openReply(page);
    await dm.locator("textarea").fill("where do you live");
    await button(page,"Send").click();
    const anyway = button(page,"Send anyway");
    await expect(anyway).toBeVisible();
    await withdraw(page);
    await expect(dm).not.toContainText(quote);
    await expect(anyway).toBeVisible();
    await expect(button(page,"Send")).toBeDisabled();
    expect(await attempts(page)).toEqual([]);
    await anyway.click();
    await expect(dm.locator("textarea")).toHaveValue("");
    const [sent] = await attempts(page);
    expect(sent).not.toHaveProperty("reply_to_message_id");
    expect(sent).toMatchObject({solicitation_warning:"sent_anyway", warning_kind:"opener"});
});

test("withdrawal before a delayed nudge keeps Send anyway unquoted with the same key", async ({page}) => {
    const dm = await openReply(page);
    await page.evaluate(() => { window.holdNudge = true; });
    await dm.locator("textarea").fill("nudge fixture");
    await button(page,"Send").click();
    await page.waitForFunction(() => typeof window.release === "function");
    await withdraw(page);
    await expect(dm).not.toContainText(quote);
    await page.evaluate(() => window.release());
    await expect(dm).toContainText("This might be hurtful.");
    await expect(button(page,"Send")).toBeDisabled();
    expect(await attempts(page)).toHaveLength(1);
    await button(page,"Send anyway").click();
    await expect(dm.locator("textarea")).toHaveValue("");
    const [first,second] = await attempts(page);
    const { reply_to_message_id, ...unquoted } = first;
    expect(reply_to_message_id).toBe("3");
    expect(second).toEqual({...unquoted, nudge_response:"sent_anyway"});
    await expect(dm.locator(".dm-line.mine")).toHaveCount(1);
});

test("an unquoted retry expires with the acting profile", async ({page}) => {
    const dm = await openReply(page);
    await page.evaluate(() => { window.refuseReply = true; });
    await dm.locator("textarea").fill("looks great!");
    await button(page, "Send").click();
    const retry = await button(page, "Try again").elementHandle();
    await page.evaluate(() => window.dispatchEvent(new CustomEvent("valid:for-you-profiles")));
    await expect(dm).toHaveCount(0);
    await retry.evaluate(button => button.click());
    expect(await attempts(page)).toHaveLength(1);
});

test("a late reaction cannot restore a live-deleted message", async ({page}) => {
    const dm = await openReply(page);
    await page.evaluate(async path => {
        const { api } = (await import(path)).forYouScreens();
        const request = api.request;
        api.request = async (url, options) => {
            const response = await request(url, options);
            if (url.endsWith("/reaction")) await new Promise(resolve => { window.release = resolve; });
            return response;
        };
    }, gate);
    await button(page, quote).click();
    await button(page, "🔥").click();
    await page.waitForFunction(() => typeof window.release === "function");
    await withdraw(page);
    await expect(dm).not.toContainText(quote);
    await page.evaluate(() => window.release());
    expect(await dm.textContent()).not.toContain(quote);
});
