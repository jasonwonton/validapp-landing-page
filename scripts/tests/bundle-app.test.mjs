import assert from "node:assert/strict";
import { mkdtemp, mkdir, readFile, readdir, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { pathToFileURL } from "node:url";

import { bundleApp } from "../bundle-app.mjs";

const INDEX = `<!DOCTYPE html><html><head>
    <meta name="valid-app-version" content="web-v88">
    <script src="crash-reports.js"></script>
    <script src="preferences.js"></script>
    <link rel="manifest" href="manifest.webmanifest">
    <link rel="stylesheet" href="styles.css">
    <link rel="stylesheet" href="chat/styles.css">
</head><body>
    <script src="local-config.js"></script>
    <script type="module" src="app.js"></script>
</body></html>
`;
const WORKER = 'const CACHE_PREFIX = "valid-web-";\nconst CACHE_NAME = `${CACHE_PREFIX}v88`;\n'
    + 'const APP_SHELL = [\n    "./",\n    "./styles.css",\n    "./crash-reports.js",\n    "./preferences.js",\n    "./app.js",\n    "./shared.js",\n    "./chat/styles.css",\n    "./chat/room.js",\n    "./manifest.webmanifest",\n    "../assets/icon.png",\n];\n'
    + 'self.addEventListener("fetch", () => {});\n';

async function fixture() {
    const root = await mkdtemp(path.join(os.tmpdir(), "valid-bundle-"));
    const files = {
        "app/index.html": INDEX,
        "app/service-worker.js": WORKER,
        "app/crash-reports.js": "(() => { window.reporter = 'web-unknown'; })();\n",
        "app/preferences.js": "(() => { const themeKey = 'valid:appearance'; document.documentElement.dataset.theme = themeKey; })();\n",
        "app/styles.css": "body { background: url(\"../assets/logo.png\"); color: red; }\n",
        "app/chat/styles.css": ".room { background: url(../../assets/room.webp); }\n",
        "app/shared.js": "export let counter = 0;\nexport function bump() { counter += 1; }\n",
        "app/app.js": 'import { counter } from "./shared.js";\nexport const read = () => counter;\nexport const openRoom = () => import("./chat/room.js");\nexport const openSettings = () => import("./settings/index.js");\nexport const call = () => import("./calls/livekit.bundle.js");\n',
        "app/chat/room.js": 'import { bump } from "../shared.js";\nexport function enter() { bump(); return "room"; }\n',
        "app/settings/index.js": 'import { bump } from "../shared.js";\nexport const stylesheet = new URL("./styles.css", import.meta.url).href;\nexport const logo = new URL("/assets/logo.png", import.meta.url).href;\nexport function open() { bump(); }\n',
        "app/settings/styles.css": ".settings { background: url(../../assets/gear.webp); }\n",
        "app/calls/livekit-entry.js": "export const Room = class Room {};\n",
    };
    for (const [file, contents] of Object.entries(files)) {
        await mkdir(path.dirname(path.join(root, file)), { recursive: true });
        await writeFile(path.join(root, file), contents);
    }
    const output = path.join(root, "dist");
    await mkdir(path.join(output, "app"), { recursive: true });
    return { root, output };
}

test("the release bundle keeps lazy code lazy, shares one module instance and generates the precache", async () => {
    const { root, output } = await fixture();
    try {
        const manifest = await bundleApp({ repositoryRoot: root, outputRoot: output });
        assert.match(manifest.release, /^[a-f0-9]{20}$/);
        const releaseDir = path.join(output, "app/_static", manifest.release);
        const html = await readFile(path.join(output, "app/index.html"), "utf8");

        // One stylesheet, scripts from the release, startup chunks preloaded.
        assert.equal([...html.matchAll(/rel="stylesheet"/g)].length, 1);
        assert.match(html, new RegExp(`<link rel="stylesheet" href="${manifest.stylesheet}">`));
        assert.match(html, new RegExp(`<script type="module" src="${manifest.entry}"></script>`));
        assert.match(html, /<script src="\/app\/_static\/[a-f0-9]{20}\/preferences-[a-f0-9]{10}\.js"><\/script>/);
        // Crash reports are the top of that same file; the other pages' copy knows the version.
        assert.doesNotMatch(html, /crash-reports/);
        assert.match(await readFile(path.join(output, manifest.assets["/app/crash-reports.js"].slice(1)), "utf8"), /^window\.reporter="web-unknown";[\s\S]*valid:appearance/);
        assert.equal(manifest.assets["/app/crash-reports.js"], manifest.assets["/app/preferences.js"]);
        assert.equal((await readFile(path.join(output, "app/crash-reports.js"), "utf8")).trim(), 'window.reporter="web-v88";');
        assert.match(html, /<script src="\/app\/_static\/[a-f0-9]{20}\/local-config-[a-f0-9]{10}\.js"><\/script>/);
        for (const url of manifest.startup) assert.match(html, new RegExp(`<link rel="modulepreload" href="${url}">`));
        assert.match(html, /<link rel="manifest" href="manifest.webmanifest">/);

        // Shell CSS: both sheets, in order, minified, artwork URLs absolute.
        const css = await readFile(path.join(output, manifest.stylesheet.slice(1)), "utf8");
        assert.ok(css.indexOf("/assets/logo.png") < css.indexOf("/assets/room.webp"), css);
        assert.doesNotMatch(css, /\n\s+/);

        // Lazy modules stay out of the first load; LiveKit is its own file.
        const startupSource = (await Promise.all(manifest.startup.map((url) => readFile(path.join(output, url.slice(1)), "utf8")))).join("\n");
        assert.doesNotMatch(startupSource, /"room"/);
        assert.ok(!manifest.startup.includes(manifest.exports["/app/chat/room.js"]));
        assert.ok(!manifest.startup.includes(manifest.assets["/app/calls/livekit.bundle.js"]));
        assert.match(manifest.assets["/app/calls/livekit.bundle.js"], /\/livekit-[a-f0-9]{10}\.js$/);

        // A feature stylesheet resolves to its built file beside the chunk.
        const settings = await import(pathToFileURL(path.join(output, manifest.exports["/app/settings/index.js"].slice(1))).href);
        assert.match(settings.stylesheet, /\/settings-styles-[a-f0-9]{10}\.css$/);
        assert.match(await readFile(new URL(settings.stylesheet), "utf8"), /url\(\/assets\/gear\.webp\)/);
        assert.equal(new URL(settings.logo).pathname, "/assets/logo.png");

        // One instance of shared state across the entry and lazy chunks.
        const app = await import(pathToFileURL(path.join(output, manifest.entry.slice(1))).href);
        assert.equal(app.read(), 0);
        assert.equal((await app.openRoom()).enter(), "room");
        settings.open();
        assert.equal(app.read(), 2);

        // Precache: generated from the build, no maps, release-scoped cache name.
        const worker = await readFile(path.join(output, "app/service-worker.js"), "utf8");
        assert.match(worker, new RegExp(`v88-${manifest.release}\``));
        const shell = [...worker.match(/const APP_SHELL = \[([\s\S]*?)\];/)[1].matchAll(/"([^"]+)"/g)].map(([, entry]) => entry);
        assert.deepEqual(shell, manifest.precache);
        for (const url of manifest.startup) assert.ok(shell.includes(url), `${url} is precached`);
        assert.ok(shell.includes(manifest.exports["/app/chat/room.js"]), "listed lazy modules stay precached");
        assert.ok(!shell.includes(manifest.exports["/app/settings/index.js"]), "unlisted lazy modules stay network-only");
        assert.ok(shell.includes(manifest.stylesheet) && shell.includes("./") && shell.includes("../assets/icon.png"));
        assert.ok(!shell.some((entry) => entry.endsWith(".map") || entry.includes("livekit")));
        assert.match(await readFile(path.join(output, manifest.entry.slice(1)), "utf8"), /\/\/# sourceMappingURL=app-[A-Z0-9]+\.js\.map/);
        assert.ok((await readdir(releaseDir)).some((name) => name.endsWith(".js.map")));

        // Stable for the same input; a changed module makes a new release and
        // the old release directory stays for pages that are still open.
        await writeFile(path.join(output, "app/index.html"), "stale");
        assert.equal((await bundleApp({ repositoryRoot: root, outputRoot: output })).release, manifest.release);
        await writeFile(path.join(root, "app/chat/room.js"), 'import { bump } from "../shared.js";\nexport function enter() { bump(); return "room 2"; }\n');
        const second = await bundleApp({ repositoryRoot: root, outputRoot: output });
        assert.notEqual(second.release, manifest.release);
        assert.match(await readFile(path.join(output, manifest.exports["/app/chat/room.js"].slice(1)), "utf8"), /"room"/);
        assert.match(await readFile(path.join(output, second.exports["/app/chat/room.js"].slice(1)), "utf8"), /"room 2"/);
    } finally {
        await rm(root, { recursive: true, force: true });
    }
});

test("an import.meta.url use the bundle cannot keep stops the build", async () => {
    const { root, output } = await fixture();
    try {
        await writeFile(path.join(root, "app/settings/index.js"), 'export const worker = new URL("./worker.js", import.meta.url);\n');
        await assert.rejects(bundleApp({ repositoryRoot: root, outputRoot: output }), /import\.meta use the bundle cannot keep/);
    } finally {
        await rm(root, { recursive: true, force: true });
    }
});

test("a screen whose chunk could run before the icons it draws stops the build", async () => {
    const { root, output } = await fixture();
    const write = async (files) => {
        for (const [file, contents] of Object.entries(files)) await writeFile(path.join(root, "app", file), contents);
    };
    // Two screens share models.js, which draws as it loads; a third has the icons without it.
    await write({
        "ui-icons.js": 'const icons = {};\nexport const add = (set) => Object.assign(icons, set);\nexport function uiIcon(name) { if (!icons[name]) throw new Error(name); return icons[name]; }\n',
        "models.js": 'import { uiIcon } from "./ui-icons-more.js";\nexport const NOTICE = uiIcon("shield");\n',
        "one.js": 'import { NOTICE } from "./models.js";\nexport const one = NOTICE;\n',
        "two.js": 'import { NOTICE } from "./models.js";\nexport const two = NOTICE;\n',
        "three.js": 'import { uiIcon } from "./ui-icons-more.js";\nexport const three = () => uiIcon("shield");\n',
        "app.js": await readFile(path.join(root, "app/app.js"), "utf8") + 'export { uiIcon } from "./ui-icons.js";\nexport const screens = [() => import("./one.js"), () => import("./two.js"), () => import("./three.js")];\n',
    });
    try {
        const more = 'add({ shield: "<svg/>" });\n';
        await write({ "ui-icons-more.js": `import { add, uiIcon } from "./ui-icons.js";\n${more}export { uiIcon };\n` });
        await assert.rejects(bundleApp({ repositoryRoot: root, outputRoot: output }), /models\.js: its chunk doesn't load the icons first/);
        await write({ "ui-icons-more.js": `import { add, uiIcon as draw } from "./ui-icons.js";\n${more}export function uiIcon(name) { return draw(name); }\n` });
        const manifest = await bundleApp({ repositoryRoot: root, outputRoot: output });
        const { one } = await import(pathToFileURL(path.join(output, manifest.exports["/app/one.js"])).href);
        assert.equal(one, "<svg/>");
    } finally {
        await rm(root, { recursive: true, force: true });
    }
});

test("route retries use the exact lazy chunk from this document's release", async () => {
    const { root, output } = await fixture();
    const routes = ["feed", "chats", "play", "profile"];
    try {
        await mkdir(path.join(root, "app/routes"));
        for (const name of routes) {
            await writeFile(path.join(root, "app/routes", name + ".js"), `export const route = "${name}";`);
        }
        const entry = path.join(root, "app/app.js");
        await writeFile(entry, await readFile(entry, "utf8") + routes.map(name =>
            `export const ${name} = () => import("./routes/${name}.js");`).join("\n"));
        const manifest = await bundleApp({ repositoryRoot: root, outputRoot: output });
        const html = await readFile(path.join(output, "app/index.html"), "utf8");
        for (const name of routes) {
            const url = manifest.exports["/app/routes/" + name + ".js"];
            assert.ok(html.includes(`data-route-${name}="${path.basename(url)}"`));
            assert.ok(!manifest.startup.includes(url));
        }
    } finally {
        await rm(root, { recursive: true, force: true });
    }
});
