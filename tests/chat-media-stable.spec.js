import { expect, test } from "@playwright/test";

// Sending a message must not rebuild existing bubbles or reload their images.
test("sending keeps loaded chat images in place", async ({ page }) => {
    await page.goto("/app/?demo=1&signin=1");
    await page.getByRole("button", { name: /^sign in$/i }).click();
    await page.getByRole("button", { name: "Chats", exact: true }).click();
    await page.getByRole("button", { name: /Noah Williams/ }).click();
    const image = page.locator(".chat-timeline img[data-media-key]").first();
    await expect(image).toBeVisible();
    await expect.poll(() => image.evaluate((node) => node.complete && node.naturalWidth > 0)).toBe(true);
    await image.evaluate((node) => { node.__marker = "original"; window.__mediaLoads = 0; node.addEventListener("load", () => { window.__mediaLoads += 1; }); });
    const rowsBefore = await page.locator(".chat-timeline [data-list-key]").evaluateAll((rows) => rows.map((row) => { row.__row = true; return row.dataset.listKey; }));
    const composer = page.getByRole("textbox", { name: "Message", exact: true });
    for (const text of ["one", "two"]) {
        await composer.fill(text);
        await page.getByRole("button", { name: "Send message", exact: true }).click();
        await expect(page.locator(".chat-message.mine").filter({ hasText: text }).last()).toBeVisible();
    }
    expect(await page.locator(".chat-timeline img[data-media-key]").first().evaluate((node) => node.__marker)).toBe("original");
    expect(await page.evaluate(() => window.__mediaLoads)).toBe(0);
    // Earlier rows are reused, not rebuilt, and still carry list positions.
    const reused = await page.locator(".chat-timeline [data-list-key]").evaluateAll((rows, keys) => rows.filter((row) => keys.includes(row.dataset.listKey)).every((row) => row.__row === true), rowsBefore);
    expect(reused).toBe(true);
    const sizes = await page.locator(".chat-timeline [aria-setsize]").evaluateAll((rows) => [...new Set(rows.map((row) => row.getAttribute("aria-setsize")))]);
    expect(sizes).toEqual(["-1"]);
});

// ARIA positions are whole room sequences; a pending send has none yet, and
// sending writes no list size on the other rows (it is -1, unknown, on all).
test("a pending message never carries a fractional ARIA position and sending rewrites no row's size", async ({ page }) => {
    await page.goto("/app/?demo=1&signin=1");
    await page.getByRole("button", { name: /^sign in$/i }).click();
    await page.getByRole("button", { name: "Chats", exact: true }).click();
    await page.getByRole("button", { name: /Noah Williams/ }).click();
    await expect(page.locator(".chat-timeline [aria-posinset]").first()).toBeAttached();
    await page.evaluate(async () => {
        const { DemoAPI } = await import("/app/demo-api.js");
        const send = DemoAPI.prototype.sendChatMessage;
        DemoAPI.prototype.sendChatMessage = async function held(...args) {
            await new Promise((resolve) => { window.__releaseSend = resolve; });
            return send.apply(this, args);
        };
        const timeline = document.querySelector(".chat-timeline");
        const existing = new Set(timeline.children);
        window.__ariaWrites = { sizeOnOthers: 0, values: [] };
        new MutationObserver((records) => records.forEach((record) => {
            const value = record.target.getAttribute(record.attributeName);
            if (value !== null) window.__ariaWrites.values.push(value);
            if (record.attributeName === "aria-setsize" && existing.has(record.target)) window.__ariaWrites.sizeOnOthers++;
        })).observe(timeline, { subtree: true, attributes: true, attributeFilter: ["aria-setsize", "aria-posinset"] });
    });
    await page.getByRole("textbox", { name: "Message", exact: true }).fill("pending aria");
    await page.getByRole("button", { name: "Send message", exact: true }).click();
    const pending = page.locator(".chat-message.mine").filter({ hasText: "pending aria" }).last();
    await expect(pending).toBeVisible();
    await expect.poll(() => page.evaluate(() => typeof window.__releaseSend)).toBe("function");
    await expect(pending).not.toHaveAttribute("aria-posinset", /.*/);
    await expect(pending).toHaveAttribute("aria-setsize", "-1");
    await page.evaluate(() => window.__releaseSend());
    const sent = page.locator(".chat-message.mine").filter({ hasText: "pending aria" }).last();
    await expect(sent).toHaveAttribute("aria-posinset", /^[1-9]\d*$/);
    const allValues = await page.locator(".chat-timeline [aria-posinset], .chat-timeline [aria-setsize]").evaluateAll((rows) => rows.flatMap((row) => [row.getAttribute("aria-posinset"), row.getAttribute("aria-setsize")]).filter((value) => value !== null));
    const writes = await page.evaluate(() => window.__ariaWrites);
    for (const value of [...allValues, ...writes.values]) expect(value).toMatch(/^(-1|[1-9]\d*)$/);
    expect(writes.sizeOnOthers).toBe(0);
});
