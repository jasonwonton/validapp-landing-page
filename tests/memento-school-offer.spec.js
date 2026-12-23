import { expect, test } from "@playwright/test";
import { modulePath } from "./fixtures/app-modules.js";

const path = "/users/demo-user/memento-school-posts";
const sheet = page => page.locator("dialog.school-offer[open]");
const requests = page => page.evaluate(() => window.school.requests);
const post = page => sheet(page).getByRole("button", { name: "Post to School", exact: true });

async function openRoom(page, mode = "ready") {
    await page.goto(`/app/?demo=1&signin=1&recap=off&hangouts=1&plancard=${mode === "no-plan" ? 0 : 1}`);
    await page.evaluate(async ({ module, mode }) => {
        const { DemoAPI } = await import(module);
        const f = window.school = { posted: mode === "already", requests: [] };
        const { getConfig, getChatDailyRow, request } = DemoAPI.prototype;
        DemoAPI.prototype.getConfig = async function () {
            return { ...await getConfig.call(this), plans_school_post_enabled: mode !== "off" };
        };
        window.EventSource = class {
            static CLOSED = 2;
            addEventListener(_, handler) {
                f.update = posted => {
                    f.posted = posted;
                    handler({ data: JSON.stringify({ type: "memento_created", chat_id: "chat-noah" }) });
                };
            }
            close() {}
        };
        DemoAPI.prototype.chatEventsURL = () => "/fixture-events";
        DemoAPI.prototype.getChatDailyRow = async function (...args) {
            const row = await getChatDailyRow.apply(this, args);
            if (args[1] !== "chat-noah") return row;
            f.api = this;
            row.viewer_has_posted_today = row.viewer_has_shared = f.posted;
            row.posted_count = f.posted ? 2 : 1;
            const own = row.entries.find(entry => entry.user_id === "demo-user");
            own.has_posted = f.posted;
            if (mode === "unknown-photos") delete own.swapped_image_url;
            if (mode === "one-photo") own.swapped_image_url = null;
            if (!f.posted || mode === "peer") row.entries = row.entries.filter(entry => entry !== own);
            return row;
        };
        DemoAPI.prototype.request = async function (url, options = {}) {
            if (!url.includes("/memento-school-posts")) return request.call(this, url, options);
            const method = options.method || "GET";
            const body = options.body && JSON.parse(options.body);
            f.requests.push({ url, method, ...(body && { body }) });
            if (method === "GET") {
                if (mode === "slow") await new Promise(resolve => { f.resume = resolve; });
                if (mode === "private") return { available: false, code: "school_post_audience" };
                return { available: true };
            }
            if (mode === "retry" && f.requests.length === 2) throw Object.assign(new Error(), { status: 503 });
            return { post: { id: body.post_id }, daily_entry_id: body.daily_entry_id };
        };
    }, { module: modulePath("demo-api.js"), mode });
    await page.getByRole("button", { name: /^sign in$/i }).first().click();
    await page.getByRole("button", { name: "Chats", exact: true }).click();
    await page.getByRole("button", { name: /Noah Williams/ }).first().click();
    await expect(page.locator("[data-open-memento-gallery]")).toHaveAttribute("aria-label",
        new RegExp(`Mementos, ${mode === "already" ? 2 : 1} of 2 captured`));
}

async function update(page, posted = true) {
    await page.evaluate(posted => window.school.update(posted), posted);
    await expect(page.locator("[data-open-memento-gallery]")).toHaveAttribute("aria-label",
        new RegExp(`Mementos, ${posted ? 2 : 1} of 2 captured`));
}

async function preview(page) {
    await update(page);
    await sheet(page).getByRole("button", { name: "Preview post for School" }).click();
}

for (const theme of ["light", "dark"]) {
    test(`School preview names the audience and shows both of my own photos in ${theme}`, async ({ page }, info) => {
        await page.setViewportSize({ width: 320, height: 640 });
        await page.emulateMedia({ colorScheme: theme });
        await openRoom(page);
        await preview(page);
        await expect(post(page)).toBeEnabled();
        await expect(sheet(page)).toContainText(/school, your friends and your contacts/i);
        expect(await sheet(page).evaluate(dialog => dialog.scrollWidth <= dialog.clientWidth)).toBe(true);
        await expect(sheet(page).locator("img")).toHaveCount(2);
        await expect(sheet(page).locator("img").first()).toHaveAttribute("src", /pencil-clipboard.webp/);
        await expect(sheet(page).locator("img").last()).toHaveAttribute("src", /anonymous.webp/);
        expect(await requests(page)).toEqual([{ method: "GET", url: path + "/eligibility?daily_entry_id=entry-jules" }]);
        await page.screenshot({ path: info.outputPath(`school-preview-${theme}.png`), animations: "disabled", scale: "css" });
        await sheet(page).getByRole("button", { name: "Done" }).click();
        await expect(sheet(page)).toHaveCount(0);
        expect(await requests(page)).toHaveLength(1);
    });
}

test("an explicit single-photo entry shows just its photo", async ({ page }) => {
    await openRoom(page, "one-photo");
    await preview(page);
    await expect(post(page)).toBeEnabled();
    await expect(sheet(page).locator("img")).toHaveCount(1);
    await expect(sheet(page)).toContainText("this photo");
    expect(await requests(page)).toHaveLength(1);
});

test("only an explicit post writes, keeping the same id and caption on retry", async ({ page }) => {
    await openRoom(page, "retry");
    await preview(page);
    const caption = sheet(page).getByRole("textbox", { name: "Caption" });
    await caption.fill("x".repeat(301));
    await expect(post(page)).toBeDisabled();
    await caption.fill("   At the park   ");
    await post(page).click();
    await expect(sheet(page).getByRole("alert")).toBeVisible();
    await expect(caption).toHaveValue("   At the park   ");
    await post(page).click();
    await expect(sheet(page)).toContainText("Posted to School");
    const [, first, second] = await requests(page);
    expect(first).toEqual({ url: path, method: "POST", body: {
        daily_entry_id: "entry-jules", caption: "At the park", include_second_photo: true,
        post_id: expect.stringMatching(/^[a-f0-9-]{36}$/i),
    } });
    expect(second).toEqual(first);
    expect(await requests(page)).toHaveLength(3);
});

test("Done skips preview and a second transition on the same day never nags", async ({ page }) => {
    await openRoom(page);
    await update(page);
    await sheet(page).getByRole("button", { name: "Done" }).click();
    await update(page, false);
    await update(page);
    await expect(sheet(page)).toHaveCount(0);
    expect(await requests(page)).toEqual([]);
});

test("a smaller audience stays private and the original remains in chat", async ({ page }) => {
    await openRoom(page, "private");
    await preview(page);
    await expect(sheet(page)).toContainText("smaller audience");
    await expect(post(page)).toHaveCount(0);
    expect(await requests(page)).toHaveLength(1);
});

test("a late eligibility response cannot enable posting in another session", async ({ page }) => {
    await openRoom(page, "slow");
    await preview(page);
    await expect.poll(() => page.evaluate(() => typeof window.school.resume)).toBe("function");
    await page.evaluate(() => {
        window.school.api.sessionRevision = 42;
        window.school.resume();
    });
    await expect(sheet(page)).toHaveCount(0);
    expect(await requests(page)).toHaveLength(1);
});

for (const mode of ["off", "peer", "no-plan", "already", "unknown-photos"]) {
    test(`no School offer with ${mode}`, async ({ page }) => {
        await openRoom(page, mode);
        await update(page);
        await expect(sheet(page)).toHaveCount(0);
        expect(await requests(page)).toEqual([]);
    });
}
