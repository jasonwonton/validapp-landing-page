import { test, expect } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { modulePath } from "./fixtures/app-modules.js";

// The iPhone's shared look (Six7Theme, Six7ActionButtonStyle, ValidConfirmation,
// ConfirmationModal), so one edit cannot quietly pull every screen away from it.
const app = path.join(path.dirname(fileURLToPath(import.meta.url)), "../app");
const open = async (page, theme) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.addInitScript((value) => localStorage.setItem("valid:appearance", value), theme);
    await page.goto("/app/?demo=1&signin=1&recap=off&tab=chats");
    await page.getByRole("button", { name: /^sign in$/i }).first().click();
    await expect(page.locator(".chat-list > .chat-row").first()).toBeVisible();
    await page.evaluate((value) => { document.documentElement.dataset.theme = value; }, theme);
};
const read = (page, selector, ...names) => page.locator(selector).first().evaluate((node, names) => names.map((name) => getComputedStyle(node)[name]), names);
const confirm = (page, options) => page.evaluate(async ([path, options]) => {
    window.__answer = undefined;
    void (await import(path)).confirmSheet(options).then((answer) => { window.__answer = answer; });
}, [modulePath("ui-dialogs.js"), options]);
const still = (page) => page.evaluate(() => Promise.all(document.getAnimations().filter((one) => one.effect?.getComputedTiming().iterations !== Infinity).map((one) => one.finished.catch(() => {}))));

const COLORS = {
    light: { "--aqua": "#ccf7f4", "--dark-teal": "#003f42", "--peach": "#ffb15e", "--modal": "#ccf7f4", "--modal-fill": "#ffffff", "--destructive": "#d62921" },
    dark: { "--aqua": "#07181a", "--dark-teal": "#91e3dd", "--peach": "#ffb15e", "--modal": "#0c1f22", "--modal-fill": "#203c40", "--destructive": "#cc3330" },
};
for (const theme of ["light", "dark"]) test(`shared colors, line height and the main button, ${theme}`, async ({ page }) => {
    await open(page, theme);
    const values = await page.evaluate((names) => Object.fromEntries(names.map((name) => [name, getComputedStyle(document.documentElement).getPropertyValue(name).trim()])), Object.keys(COLORS[theme]));
    expect(values).toEqual(COLORS[theme]);
    // A line of Jua is as tall as its size on the iPhone.
    expect(await read(page, ".chat-row-title strong", "fontSize", "lineHeight")).toEqual(["16px", "16px"]);
    await confirm(page, { title: "Follow Noah?", message: "He will see it.", confirmLabel: "Follow" });
    // Six7ActionButtonStyle: 56 high, a black edge in both themes, 3 across and 4 down of black behind it.
    expect(await read(page, ".ui-sheet .primary-button", "minHeight", "borderTopColor", "boxShadow", "fontSize")).toEqual(["56px", "rgb(0, 0, 0)", "rgb(0, 0, 0) 3px 4px 0px 0px", "17px"]);
});

// Where the iPhone's own grey is too pale to read, the web keeps a darker one.
for (const theme of ["light", "dark"]) test(`small quiet text reads at 4.5 to 1 on the page, a card and mint, ${theme}`, async ({ page }) => {
    await open(page, theme);
    const low = await page.evaluate(() => {
        const canvas = Object.assign(document.createElement("canvas"), { width: 1, height: 1 }).getContext("2d", { willReadFrequently: true });
        const value = (name) => getComputedStyle(document.documentElement).getPropertyValue(name);
        const paint = (...colors) => { for (const color of colors) { canvas.fillStyle = color; canvas.fillRect(0, 0, 1, 1); } return [...canvas.getImageData(0, 0, 1, 1).data].slice(0, 3); };
        const light = (rgb) => rgb.map((part) => (part /= 255) <= .03928 ? part / 12.92 : ((part + .055) / 1.055) ** 2.4).reduce((sum, part, index) => sum + part * [.2126, .7152, .0722][index], 0);
        const found = [];
        for (const text of ["--text-quiet", "--placeholder", "--muted"]) for (const back of ["--aqua", "--white", ...(text === "--placeholder" ? [] : ["--mint"])]) {
            const [high, less] = [light(paint(value(back), value(text))), light(paint(value(back)))].sort((one, two) => two - one);
            const ratio = (high + .05) / (less + .05);
            if (ratio < 4.5) found.push(`${text} on ${back}: ${ratio.toFixed(2)}`);
        }
        return found;
    });
    expect(low).toEqual([]);
});

test("a plain confirm is the phone's own sheet; a card keeps its outline", async ({ page }) => {
    await open(page, "light");
    await confirm(page, { title: "Block Noah?", message: "They won't be able to message you.", confirmLabel: "Block", destructive: true });
    const sheet = page.locator(".ui-sheet");
    await still(page);
    let box = await sheet.boundingBox();
    expect([box.x, 390 - box.x - box.width, 844 - box.y - box.height].map(Math.round)).toEqual([8, 8, 8]);
    await expect(sheet).toHaveCSS("border-top-width", "0px");
    expect(await sheet.locator("form").evaluate((form) => { const bar = getComputedStyle(form, "::before"); return [bar.width, bar.height, bar.top]; })).toEqual(["36px", "5px", "5px"]);
    await sheet.getByRole("button", { name: "Cancel" }).click();
    await confirm(page, { card: true, title: "Leave this group?", message: "Everyone else stays in it.", confirmLabel: "Leave Group", destructive: true });
    await still(page);
    box = await sheet.boundingBox();
    expect(Math.round(box.x)).toBe(10);
    await expect(sheet).toHaveCSS("border-top-width", "3px");
    expect(await sheet.locator("form").evaluate((form) => getComputedStyle(form, "::before").content)).toBe("none");
});

test("dragging a confirm's bar down cancels, never does the action; a short drag springs back", async ({ page }) => {
    await open(page, "light");
    const sheet = page.locator(".ui-sheet");
    const drag = async (distance) => {
        await still(page);
        const box = await sheet.boundingBox(), x = box.x + box.width / 2;
        await page.mouse.move(x, box.y + 7);
        await page.mouse.down();
        await page.mouse.move(x, box.y + 7 + distance / 2);
        await page.mouse.move(x, box.y + 7 + distance);
        return box;
    };
    await confirm(page, { title: "Block Noah?", message: "They won't be able to message you.", confirmLabel: "Block", destructive: true });
    const start = await drag(40);
    expect(Math.round((await sheet.boundingBox()).y - start.y)).toBe(40);
    await page.mouse.up();
    await expect(sheet).toBeVisible();
    expect(Math.round((await sheet.boundingBox()).y - start.y)).toBe(0);
    expect(await page.evaluate(() => window.__answer)).toBeUndefined();
    await drag(120);
    await page.mouse.up();
    await expect(sheet).toHaveCount(0);
    expect(await page.evaluate(() => window.__answer)).toBe(false);

    // Two choices and an action list: dragged away is no choice at all.
    await page.evaluate(async (path) => { window.__answer = undefined; void (await import(path)).choiceSheet({ title: "Stay?", confirmLabel: "Stay", secondaryLabel: "Leave" }).then((answer) => { window.__answer = answer; }); }, modulePath("ui-dialogs.js"));
    await drag(120);
    await page.mouse.up();
    await expect.poll(() => page.evaluate(() => window.__answer)).toBe(null);
    await page.evaluate(async (path) => { window.__answer = undefined; void (await import(path)).actionSheet({ title: "Noah", actions: [{ value: "block", label: "Block", destructive: true }] }).then((answer) => { window.__answer = answer; }); }, modulePath("safety/action-sheet.js"));
    await expect(sheet).toBeVisible();
    for (const distance of [0, 40]) {
        await drag(distance);
        await page.mouse.up();
        await page.waitForTimeout(100);
        await expect(sheet).toBeVisible();
    }
    await drag(120);
    await page.mouse.up();
    await expect.poll(() => page.evaluate(() => window.__answer)).toBe(null);
    await page.evaluate(async (path) => { window.__answer = undefined; void (await import(path)).storyOptionsSheet({ title: "Noah", escapeHTML: (text) => text, groups: [[{ value: "report", label: "Report", icon: "flag" }]] }).then((answer) => { window.__answer = answer; }); }, modulePath("stories/options-sheet.js"));
    await expect(sheet).toBeVisible();
    for (const distance of [0, 40]) {
        await drag(distance);
        await page.mouse.up();
        await page.waitForTimeout(100);
        await expect(sheet).toBeVisible();
    }
    await drag(120);
    await page.mouse.up();
    await expect.poll(() => page.evaluate(() => window.__answer)).toBe(null);
    // A press that starts on a button stays the button's.
    await confirm(page, { title: "Block Noah?", confirmLabel: "Block", destructive: true });
    await sheet.getByRole("button", { name: "Block" }).click();
    await expect.poll(() => page.evaluate(() => window.__answer)).toBe(true);
});

test("no stylesheet has a selector list left hanging", () => {
    const files = fs.readdirSync(app, { recursive: true }).filter((name) => name.endsWith(".css") && !name.startsWith("_static"));
    const hanging = files.flatMap((name) => [...fs.readFileSync(path.join(app, name), "utf8").matchAll(/([^{}]+)\{/g)]
        .filter(([, selector]) => !selector.includes("@") && /,\s*(\/\*|\n\s*\n)/.test(selector)).map(([, selector]) => `${name}: ${selector.trim().slice(0, 80)}`));
    expect(hanging).toEqual([]);
});
