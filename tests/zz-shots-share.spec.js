import { test, expect } from "@playwright/test";
const OUT = process.env.SHOTS_DIR;
test.skip(!OUT, "shots only");
const sizes = [[320, 568], [360, 740], [390, 844], [412, 915]];
for (const theme of ["light", "dark"]) for (const [w, h] of sizes) for (const big of [false, true]) {
    if (big && w !== 390) continue;
    test(`share ${theme} ${w}${big ? " big" : ""}`, async ({ page }, info) => {
        test.skip(info.project.name !== "android");
        await page.setViewportSize({ width: w, height: h });
        await page.emulateMedia({ colorScheme: theme });
        if (big) { const cdp = await page.context().newCDPSession(page); await cdp.send("Page.setFontSizes", { fontSizes: { standard: 24, fixed: 20 } }); }
        await page.goto("/app/?demo=1&signin=1&mementoshare=limit");
        await page.getByRole("button", { name: /^sign in$/i }).click();
        await page.getByRole("button", { name: "Chats", exact: true }).click();
        await page.getByRole("button", { name: /Noah Williams/ }).click();
        const tag = `${theme}-${w}${big ? "-150" : ""}`;
        await page.locator('[data-message-id="msg-n2"] [data-view-memento]').click();
        const chatViewer = page.getByRole("dialog", { name: "Chat media" });
        await expect(chatViewer.getByRole("group", { name: "share" })).toBeVisible();
        await page.waitForTimeout(400);
        await page.screenshot({ path: `${OUT}/share-chat-viewer-${tag}.png` });
        await chatViewer.getByRole("button", { name: "Close" }).click();
        await page.locator("[data-open-memento-gallery]").click();
        await page.getByRole("dialog", { name: "Mementos", exact: true }).getByRole("button", { name: "Open Noah Williams's Memento full screen" }).click();
        const viewer = page.getByRole("dialog", { name: "Memento", exact: true });
        await expect(viewer.getByRole("group", { name: "share" })).toBeVisible();
        await page.waitForTimeout(400);
        await page.screenshot({ path: `${OUT}/share-page-viewer-${tag}.png` });
        await viewer.getByRole("group", { name: "share" }).getByRole("button", { name: "save" }).click();
        await expect(viewer.getByText("You’ve reached your share limit. Try again later.")).toBeVisible();
        await page.screenshot({ path: `${OUT}/share-refused-${tag}.png` });
    });
}
test("face choice and card", async ({ page }, info) => {
    test.skip(info.project.name !== "android");
    await page.setViewportSize({ width: 390, height: 844 });
    await page.addInitScript(() => {
        navigator.canShare = (data) => Boolean(data?.files?.length);
        navigator.share = async (data) => { window.card = URL.createObjectURL(data.files[0]); };
    });
    await page.goto("/app/?demo=1&signin=1");
    await page.getByRole("button", { name: /^sign in$/i }).click();
    await page.getByRole("button", { name: "Chats", exact: true }).click();
    await page.getByRole("button", { name: /Noah Williams/ }).click();
    await page.locator("[data-open-memento-gallery]").click();
    await page.getByRole("dialog", { name: "Mementos", exact: true }).getByRole("button", { name: "Open Jules Rivera's Memento full screen" }).click();
    const viewer = page.getByRole("dialog", { name: "Memento", exact: true });
    await viewer.getByRole("group", { name: "share" }).getByRole("button", { name: "share" }).click();
    const faces = page.getByRole("dialog", { name: "There are other faces in this Memento" });
    await expect(faces).toBeVisible();
    await page.screenshot({ path: `${OUT}/share-face-choice-light-390.png` });
    await faces.getByRole("button", { name: "Selfie only" }).click();
    await expect.poll(() => page.evaluate(() => Boolean(window.card))).toBe(true);
    await page.evaluate(() => { const img = document.createElement("img"); img.id = "cardShot"; img.src = window.card; img.width = 360; img.height = 640; document.body.append(img); });
    await page.locator("#cardShot").scrollIntoViewIfNeeded();
    await page.waitForTimeout(300);
    await page.locator("#cardShot").screenshot({ path: `${OUT}/share-card-selfie-only.png` });
});
