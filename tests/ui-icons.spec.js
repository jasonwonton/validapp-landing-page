import { readdir, readFile } from "node:fs/promises";
import { expect, test } from "@playwright/test";

// One drawing per icon, in app/ui-icons.js (the first screens) or
// app/ui-icons-more.js (the rest). These tests stop a second copy, a name
// without a drawing and a drawing that sits off-center in its box.

const APP = new URL("../app/", import.meta.url);
const LIBRARY = ["ui-icons.js", "ui-icons-more.js"];
// Vendored or generated: no icons of ours.
const OTHERS = /^(_static|lenses)\/|\.bundle\.js$|(^|\/|-)demo(-|\.)/;

// Pictures, not icons: each draws something no other screen shows.
const PICTURES = {
    "app.js": 1, // iMessage's own mark
    "camera/review-sound.js": 1, // a sound's waveform
    "chat/inbox-status.js": 2, // Chats' message shapes, and the hourglass that empties
    "chat/index.js": 1, // the "opened" arrow of those shapes
    "chat/voice-interaction.js": 2, // a voice message's waveform
    "for-you/heart-motion.js": 1, // the heart a like sends up
    "for-you/view.js": 1, // the school email mark
    "notification-help.js": 1, // the browser's own menu buttons, as its bar draws them
    "settings/school-email-view.js": 1, // the school email mark
    "settings/screen.js": 1, // the theme previews
    "votes-are-in/view.js": 6, // the envelope
    "index.html": 2, // iMessage's own mark, and God Mode's picture of a face wearing a filter
};
// Drawn for screens still on their way: signing in from a computer, and the lens row's Explore.
const WAITING = ["laptop"];
const SIGN_IN = 2; // index.html's two Face ID marks, with the sign-in sheet's next change

async function sources() {
    const files = (await readdir(APP, { recursive: true })).filter((file) => /\.(js|html)$/.test(file) && !OTHERS.test(file));
    return Promise.all(files.map(async (file) => ({ file, text: await readFile(new URL(file, APP), "utf8") })));
}
async function rules() {
    const files = (await readdir(APP, { recursive: true })).filter((file) => file.endsWith(".css") && !OTHERS.test(file));
    return (await Promise.all(files.map(async (file) => [...(await readFile(new URL(file, APP), "utf8")).matchAll(/([^{}]+)\{([^{}]*)\}/g)]
        .map(([, selector, body]) => ({ file, selector: selector.replace(/\/\*[\s\S]*?\*\//g, "").trim(), body }))))).flat();
}
// The names a file asks for: uiIcon("a"), uiIcon(on ? "a" : "b"), index.html's <svg data-icon="a">, and a sheet's.
// The last two wait for a drawing that comes with ui-icons-more.js; a call can't.
function asked(text, calls = false) {
    const found = calls ? [] : [...text.matchAll(/<svg data-icon="([a-z0-9-]+)"|\b(?:confirmIcon|cancelIcon|mark): "([a-z0-9-]+)"/g)].map((match) => match[1] || match[2]);
    for (const { index } of text.matchAll(/\buiIcon\(/g)) {
        let end = index + 7;
        for (let depth = 1; depth && end < text.length; end++) {
            if ("([{".includes(text[end])) depth++;
            else if (")]}".includes(text[end])) depth--;
            else if (text[end] === "," && depth === 1) break;
        }
        for (const [, name] of text.slice(index + 7, end).matchAll(/(?:^|[?:]|\|\|)\s*["']([a-z0-9-]+)["']/g)) found.push(name);
    }
    return found;
}
const names = (text) => [...text.matchAll(/^ {4}"?([a-z0-9-]+)"?: \[[\d.]+, /gm)].map((match) => match[1]);
const library = async () => {
    const [startup, more] = await Promise.all(LIBRARY.map(async (file) => names(await readFile(new URL(file, APP), "utf8"))));
    return { startup, more, all: [...startup, ...more] };
};

test("every icon's ink sits in the middle of its box", async ({ page }) => {
    await page.goto("/app/");
    const { all } = await library();
    const measured = await page.evaluate(async (list) => {
        const { uiIcon } = await import("/app/ui-icons-more.js");
        const SIZE = 240, PAD = 60, side = SIZE + 2 * PAD;
        const canvas = Object.assign(document.createElement("canvas"), { width: side, height: side });
        const ctx = canvas.getContext("2d", { willReadFrequently: true });
        const out = {};
        for (const name of list) {
            const holder = document.createElement("div");
            holder.innerHTML = uiIcon(name);
            document.body.append(holder);
            const svg = holder.firstElementChild;
            // The line widths the page really draws, as shares of the box.
            const widths = [...svg.querySelectorAll("*")].map((shape) => getComputedStyle(shape).strokeWidth);
            const frame = Number(svg.getAttribute("viewBox").split(" ")[2]), room = frame * PAD / SIZE, edge = 12 - frame / 2 - room;
            [...svg.querySelectorAll("*")].forEach((shape, index) => {
                const width = Number.parseFloat(widths[index]);
                shape.setAttribute("stroke-width", widths[index].endsWith("%") ? width / 100 * frame : width);
            });
            holder.remove();
            svg.setAttribute("xmlns", "http://www.w3.org/2000/svg");
            svg.setAttribute("viewBox", [edge, edge, frame + 2 * room, frame + 2 * room].join(" "));
            svg.setAttribute("width", side); svg.setAttribute("height", side); svg.setAttribute("color", "#000");
            const image = new Image();
            image.src = `data:image/svg+xml,${encodeURIComponent(svg.outerHTML)}`;
            await image.decode();
            ctx.clearRect(0, 0, side, side);
            ctx.drawImage(image, 0, 0);
            const { data } = ctx.getImageData(0, 0, side, side);
            let left = side, right = -1, top = side, bottom = -1;
            for (let y = 0; y < side; y++) for (let x = 0; x < side; x++) if (data[(y * side + x) * 4 + 3] > 96) {
                left = Math.min(left, x); right = Math.max(right, x); top = Math.min(top, y); bottom = Math.max(bottom, y);
            }
            const share = (low, high) => Math.round(((low + high + 1) / 2 - side / 2) / SIZE * 1000) / 10;
            out[name] = right < 0 ? null : { x: share(left, right), y: share(top, bottom), width: (right - left + 1) / SIZE, height: (bottom - top + 1) / SIZE };
        }
        return out;
    }, all);
    const wrong = Object.entries(measured).filter(([, ink]) => {
        const size = ink && Math.max(ink.width, ink.height);
        return !ink || Math.abs(ink.x) > .8 || Math.abs(ink.y) > .8 || size < .25 || size > 1.45;
    });
    expect(all.length).toBeGreaterThan(200);
    expect(wrong, "percent of the box, off the middle").toEqual([]);
});

test("a drawing with a class of its own never collapses to nothing", async ({ page }) => {
    await page.goto("/app/");
    const box = await page.evaluate(async () => {
        const { uiIcon } = await import("/app/ui-icons-more.js");
        const row = Object.assign(document.createElement("span"), { innerHTML: uiIcon("flag", "a-class-without-a-size") });
        row.style.cssText = "display: grid; justify-content: start";
        document.body.append(row);
        row.innerHTML += uiIcon("flag", "a-class-without-a-size").replace("<svg", '<svg width="14" height="14"');
        const sizes = [...row.children].map((mark) => mark.getBoundingClientRect().width);
        row.remove();
        return sizes;
    });
    // A drawing that says its own size keeps it.
    expect(box).toEqual([24, 14]);
});

test("no screen keeps its own copy of an icon", async () => {
    const found = {};
    for (const { file, text } of await sources()) {
        if (LIBRARY.includes(file)) continue;
        const count = [...text.matchAll(/<svg(?![^>]*data-icon=)[\s>](?!width="24" height="24"'\))/g)].length;
        const allowed = (PICTURES[file] || 0) + (file === "index.html" ? SIGN_IN : 0);
        if (count > allowed) found[file] = `${count} drawings, ${allowed} allowed`;
        // Shapes kept apart from their <svg>, except in the pictures built from parts.
        const loose = text.replace(/<svg\b[\s\S]*?<\/svg>/g, "").match(/<(path|circle|ellipse|polyline|polygon|rect) /);
        if (loose && (!PICTURES[file] || file === "app.js")) found[file] = `${loose[0]} outside an <svg>`;
    }
    expect(found, "draw it in ui-icons.js and call uiIcon(name)").toEqual({});
});

test("no letter or symbol stands in for an icon", async () => {
    const found = [];
    for (const { file, text } of await sources()) {
        for (const match of text.matchAll(/<(span|i|b|button)\b[^<>]*>\s*(×|✕|✖|‹|›|→|←|•••|⋯|\+|↑|↓|▶|⌄|⌃)\s*<\/\1>/g)) found.push(`${file}: ${match[0]}`);
        for (const match of text.matchAll(/.{0,40}[?:] ?["'`][+×‹›→←▣⋯]["'`]\}.{0,20}/g)) found.push(`${file}: ${match[0]}`);
        // These are never words, wherever they stand.
        for (const match of text.replace(/^\s*(\/\/|\*|\/\*).*$/gm, "").matchAll(/.{0,30}[⇄⇆↔❝❞✕✖⌄⌃↪↩▣▧■▲].{0,20}/g)) found.push(`${file}: ${match[0]}`);
    }
    // Nor one a stylesheet draws: a turned corner of a border, or a character.
    for (const { file, selector, body } of await rules()) {
        const corner = /\bborder(-[a-z]+)*:/.test(body) && /rotate(: ?|\()-?(45|135|225)deg/.test(body);
        const mark = /\bcontent: ?["'][!?+×✕✓✔‹›→←↪↩↑↓▶…]["']/.test(body);
        if (corner || mark) found.push(`${file}: ${selector}`);
    }
    expect(found, "use uiIcon(name)").toEqual([]);
});

test("no stylesheet repaints a drawing", async () => {
    // A size, a color and a --weight are a screen's to set. A fill or a line of
    // its own blanks the parts of a drawing it was not written for.
    const pictures = /voice-wave|inbox-glyph|chat-media-marker|school-email|theme-preview|review-sound|streak-hourglass|sign-in-(face|button)-icon/;
    const found = (await rules()).filter(({ selector, body }) => /(^|[;\s])(fill|stroke(-width)?):/.test(body)
        && !/^\[data-ui-icon\]( \.(w\d|pen))?$/.test(selector) && !pictures.test(selector));
    expect(found.map(({ file, selector }) => `${file}: ${selector}`)).toEqual([]);
});

test("no icon's code is printed as text", async () => {
    // Without templates, a ${ that is left stands in a plain string.
    // The build's own tool: a shared test machine may have it for another system.
    const { transformSync } = await import("esbuild");
    try { transformSync(""); } catch { test.skip(true, "esbuild isn't installed for this machine"); }
    const found = [];
    for (const { file, text } of await sources()) if (file.endsWith(".js"))
        for (const match of transformSync(text, { supported: { "template-literal": false } }).code.matchAll(/.{0,40}\$\{.{0,40}/g)) found.push(`${file}: ${match[0]}`);
    expect(found).toEqual([]);
});

test("every name has one drawing, every drawing has a use, and the first load holds only its own", async () => {
    const [{ startup, more, all }, files] = await Promise.all([library(), sources()]);
    expect(all.filter((name, index) => all.indexOf(name) !== index), "drawn twice").toEqual([]);

    const screens = files.filter(({ file }) => !LIBRARY.includes(file));
    const missing = [];
    for (const { file, text } of screens) for (const name of asked(text)) if (!all.includes(name)) missing.push(`${file}: ${name}`);
    // Names handed on by a helper, not written in the call: their endings give them away.
    for (const { file, text } of screens) for (const [, name] of text.matchAll(/["'`]([a-z0-9-]+-(?:filled|slash|circle))["'`](?!:)/g)) {
        if (!all.includes(name) && !text.includes(`.${name}`) && !text.includes(`class="${name}`)) missing.push(`${file}: ${name}`);
    }
    expect(missing, "a name with no drawing").toEqual([]);

    const words = new Set(screens.flatMap(({ text }) => [...text.matchAll(/["'`]([a-z0-9-]+)["'`]/g)].map((match) => match[1])));
    const unused = all.filter((name) => !WAITING.includes(name) && !words.has(name) && !words.has(name.replace(/-filled$/, "")));
    expect(unused, "a drawing no screen uses").toEqual([]);

    // What app.js imports before the first screen may not ask for a later drawing.
    const byFile = new Map(files.map(({ file, text }) => [file, text])), first = new Set(), queue = ["app.js"];
    while (queue.length) {
        const file = queue.pop();
        if (first.has(file) || !byFile.has(file)) continue;
        first.add(file);
        for (const [, path] of byFile.get(file).matchAll(/^(?:import|export)\b[^;]*?from\s*["'](\.[^"']+)["']/gm)) {
            queue.push(new URL(path, new URL(file, "http://app/")).pathname.slice(1));
        }
    }
    expect([...first], "ui-icons-more.js loads later").not.toContain("ui-icons-more.js");
    const early = [];
    for (const file of first) if (!LIBRARY.includes(file)) for (const name of asked(byFile.get(file), true)) if (more.includes(name)) early.push(`${file}: ${name}`);
    expect(early, `move the drawing to ui-icons.js (it has ${startup.length})`).toEqual([]);
});
