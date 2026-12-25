// Release bundle for the web app (dist/ only; development and the Playwright
// suite run the unbundled app/ sources).
//
// - app.js and its static imports become one minified entry chunk plus the
//   shared chunks it needs; every dynamic import() target stays its own lazy
//   chunk (esbuild `splitting`), so nothing that loads lazily today joins the
//   first load.
// - The stylesheets index.html links become one minified stylesheet; every
//   other stylesheet stays a separate file that its feature loads on demand.
// - LiveKit keeps today's separate build (es2020) as its own lazy file.
// - Everything is written to /app/_static/<release>/ with content-hashed names,
//   linked source maps beside the scripts (never precached). Old release
//   directories stay, so an open page keeps loading its own lazy files.
// - The service-worker precache list is generated from the build: each module
//   the source APP_SHELL lists maps to the chunk that now holds it, plus every
//   chunk that chunk imports statically.
import { createHash } from "node:crypto";
import { mkdir, readFile, readdir, realpath, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { build, transform } from "esbuild";

// Never lower the app's syntax (it already needs ES2021/ES2022) and never let
// the minifier emit syntax newer than that.
export const APP_TARGET = "es2022";

const posix = (value) => value.split(path.sep).join("/");
const shortHash = (value) => createHash("sha256").update(value).digest("hex").slice(0, 10);
const flatName = (relative) => relative.replace(/\.[^.]+$/, "").replaceAll("/", "-");

async function filesBelow(root, extension, prefix = "") {
    const found = [];
    for (const entry of await readdir(path.join(root, prefix), { withFileTypes: true })) {
        if (entry.name === "_static" || entry.name === "node_modules") continue;
        const relative = path.posix.join(prefix, entry.name);
        if (entry.isDirectory()) found.push(...await filesBelow(root, extension, relative));
        else if (relative.endsWith(extension)) found.push(relative);
    }
    return found.sort();
}

// Stylesheets are served from /app/_static/<release>/, so relative artwork and
// font URLs become absolute (/assets/...), exactly as the unbundled release did.
export function absolutizeCSSURLs(source, relative) {
    return source.replace(/url\((['"]?)([^)'"\s]+)\1\)/g, (match, quote, value) => {
        if (/^(?:[a-z]+:|\/|#)/i.test(value)) return match;
        const absolute = new URL(value, `https://static.invalid/app/${relative}`);
        return `url(${quote}${absolute.pathname}${absolute.search}${absolute.hash}${quote})`;
    });
}

async function writeHashed(directory, base, extension, contents) {
    const name = `${base}-${shortHash(contents)}${extension}`;
    await writeFile(path.join(directory, name), contents);
    return name;
}

const STYLESHEET_LINK = /<link rel="stylesheet" href="([^"]+)">/g;

// exposeModules (tests only, VALID_BUILD_EXPOSE_TEST_MODULES=1): extra entry
// points, so a test that imports a shell module by its source path reaches the
// app's own instance (scripts/serve-dist-for-tests.mjs). Only chunk boundaries
// change; never used for a release.
export async function bundleApp({ repositoryRoot: checkout, outputRoot, exposeModules = [] }) {
    // esbuild reports real paths (macOS: /var -> /private/var).
    const repositoryRoot = await realpath(checkout);
    const appRoot = path.join(repositoryRoot, "app");
    const outputApp = path.join(outputRoot, "app");
    const index = await readFile(path.join(appRoot, "index.html"), "utf8");
    const worker = await readFile(path.join(appRoot, "service-worker.js"), "utf8");
    const staging = path.join(outputApp, "_static", ".building");
    await rm(staging, { recursive: true, force: true });
    await mkdir(staging, { recursive: true });

    // --- Stylesheets -------------------------------------------------------
    const shellSheets = [...index.matchAll(STYLESHEET_LINK)].map(([, href]) => path.posix.normalize(href));
    if (!shellSheets.length) throw new Error("index.html links no stylesheets");
    const cssOutputs = {}; // "chat/styles.css" -> "chat-styles-<hash>.css"
    const minifyCSS = async (source, relative) => (await transform(source, {
        loader: "css", minify: true, target: APP_TARGET, charset: "utf8", sourcefile: relative,
    })).code;
    // Concatenation keeps the cascade order of the separate <link> tags.
    const shellSource = (await Promise.all(shellSheets.map(async (relative) =>
        absolutizeCSSURLs(await readFile(path.join(appRoot, relative), "utf8"), relative)))).join("\n");
    const shellCSS = await writeHashed(staging, "app", ".css", await minifyCSS(shellSource, "app.css"));
    for (const relative of shellSheets) cssOutputs[relative] = shellCSS;
    for (const relative of await filesBelow(appRoot, ".css")) {
        if (cssOutputs[relative]) continue;
        const source = absolutizeCSSURLs(await readFile(path.join(appRoot, relative), "utf8"), relative);
        cssOutputs[relative] = await writeHashed(staging, flatName(relative), ".css", await minifyCSS(source, relative));
    }

    // --- LiveKit (calls only): today's separate es2020 build ----------------
    const livekit = await build({
        entryPoints: [path.join(appRoot, "calls", "livekit-entry.js")],
        bundle: true, format: "esm", target: ["es2020"], minify: true, legalComments: "none", write: false,
    });
    const livekitName = await writeHashed(staging, "livekit", ".js", livekit.outputFiles[0].contents);

    // --- Modules -------------------------------------------------------------
    // Feature modules find their stylesheet with new URL("./x.css", import.meta.url).
    // Point each at the built file (every script and stylesheet sits in the
    // same flat release directory). Any other import.meta.url use must be an
    // absolute path, or the build stops: it would no longer resolve.
    const releaseAssets = {
        name: "valid-release-assets",
        setup(builder) {
            builder.onResolve({ filter: /(^|\/)livekit\.bundle\.js$/ }, () => ({ path: `./${livekitName}`, external: true }));
            builder.onLoad({ filter: /\.js$/ }, async ({ path: file }) => {
                let source = await readFile(file, "utf8");
                if (!source.includes("import.meta")) return { contents: source, loader: "js" };
                const relative = posix(path.relative(appRoot, file));
                source = source.replace(/new URL\((['"])(\.{1,2}\/[^'"]+\.css)\1,\s*import\.meta\.url\)/g, (match, quote, specifier) => {
                    const target = path.posix.normalize(path.posix.join(path.posix.dirname(relative), specifier));
                    if (!cssOutputs[target]) throw new Error(`${relative}: no built stylesheet for ${specifier}`);
                    return `new URL("./${cssOutputs[target]}", import.meta.url)`;
                });
                const unsafe = source.replace(/new URL\((['"])(\.\/[^'"]+\.css|\/[^'"]*)\1,\s*import\.meta\.url\)/g, "")
                    .match(/import\.meta[^\n]{0,60}/);
                if (unsafe) throw new Error(`${relative}: import.meta use the bundle cannot keep: ${unsafe[0]}`);
                return { contents: source, loader: "js" };
            });
        },
    };
    const result = await build({
        absWorkingDir: repositoryRoot,
        entryPoints: [path.join(appRoot, "app.js"), ...exposeModules.map((source) => path.join(appRoot, source))],
        // A fixed virtual location (nothing is written there): chunk hashes and
        // source-map paths must not depend on where dist/ is. Maps point at
        // ../../<source>, the unbundled copy dist/ keeps under /app/.
        outdir: path.join(appRoot, "_static", "bundle"),
        outbase: appRoot,
        write: false,
        bundle: true,
        splitting: true,
        format: "esm",
        platform: "browser",
        target: APP_TARGET,
        minify: true,
        charset: "utf8",
        entryNames: "[name]-[hash]",
        chunkNames: "chunk-[hash]",
        sourcemap: "linked",
        sourcesContent: false,
        metafile: true,
        logLevel: "silent",
        plugins: [releaseAssets],
    });
    if (result.warnings.length) throw new Error(`Bundle warnings:\n${result.warnings.map((w) => w.text).join("\n")}`);
    for (const file of result.outputFiles) await writeFile(path.join(staging, path.basename(file.path)), file.contents);

    // Which output holds each source module, and what each output imports statically.
    const outputs = {};
    const moduleOutput = {}; // "chat/index.js" -> "index-<hash>.js"
    const exportingOutput = {}; // dynamic-import targets and entry points: the chunk exporting the module
    for (const [outputPath, output] of Object.entries(result.metafile.outputs)) {
        if (!outputPath.endsWith(".js")) continue;
        const name = path.posix.basename(outputPath);
        outputs[name] = {
            imports: output.imports.filter((entry) => entry.kind === "import-statement" && !entry.external)
                .map((entry) => path.posix.basename(entry.path)),
            dynamicImports: output.imports.filter((entry) => entry.kind === "dynamic-import")
                .map((entry) => path.posix.basename(entry.path)),
            exports: output.exports,
            bytes: output.bytes,
        };
        for (const input of Object.keys(output.inputs)) {
            const relative = posix(path.relative(appRoot, path.resolve(repositoryRoot, input)));
            if (!relative.startsWith("..")) moduleOutput[relative] ??= name;
        }
        if (output.entryPoint) {
            const relative = posix(path.relative(appRoot, path.resolve(repositoryRoot, output.entryPoint)));
            exportingOutput[relative] = name;
            moduleOutput[relative] = name;
        }
    }
    const entryChunk = exportingOutput["app.js"];
    if (!entryChunk) throw new Error("The bundle has no app.js entry chunk");
    const staticClosure = (names) => {
        const seen = new Set();
        const queue = [...names];
        while (queue.length) {
            const name = queue.shift();
            if (seen.has(name)) continue;
            seen.add(name);
            if (!outputs[name]) throw new Error(`Unknown bundle output ${name}`);
            queue.push(...outputs[name].imports);
        }
        return [...seen];
    };

    // A module may draw an icon as it loads, so its chunk has to import the chunk with the
    // icons. Otherwise it can run first, and its screen never opens ("Unknown interface icon").
    const built = Object.entries(result.metafile.outputs).filter(([file]) => file.endsWith(".js")).map(([file, output]) => [path.posix.basename(file), output.inputs]);
    const iconChunk = built.find(([, inputs]) => inputs["app/ui-icons-more.js"]?.bytesInOutput)?.[0];
    const drawsIcons = (input) => result.metafile.inputs[input].imports.some((entry) => entry.kind === "import-statement" && entry.path === "app/ui-icons-more.js");
    for (const [name, inputs] of iconChunk ? built : []) {
        const early = !staticClosure([name]).includes(iconChunk) && Object.keys(inputs).find((input) => inputs[input].bytesInOutput && drawsIcons(input));
        if (early) throw new Error(`${early}: its chunk doesn't load the icons first`);
    }

    // --- Classic scripts in index.html -------------------------------------
    // Crash reports come first, in the same file as the preferences: no extra request.
    const minifyScript = async (relative) => (await transform(await readFile(path.join(appRoot, relative), "utf8"), {
        loader: "js", minify: true, target: APP_TARGET, charset: "utf8",
    })).code;
    const crashReports = await minifyScript("crash-reports.js");
    const preferencesName = await writeHashed(staging, "preferences", ".js", crashReports + await minifyScript("preferences.js"));
    // The home page and the Smartest School pages load their own copy, which has no page version to read.
    const webVersion = index.match(/name="valid-app-version" content="(web-v\d+)"/)?.[1];
    if (!webVersion || crashReports.split('"web-unknown"').length !== 2) throw new Error("crash-reports.js needs the web version in one place");
    await writeFile(path.join(outputApp, "crash-reports.js"), crashReports.replace('"web-unknown"', `"${webVersion}"`));
    // Production uses the same-origin /api/v1 proxy; index.html still loads this file.
    const localConfigName = await writeHashed(staging, "local-config", ".js", "// Production uses the same-origin /api/v1 proxy.\n");

    // --- Release directory ---------------------------------------------------
    const hash = createHash("sha256").update(await readFile(new URL(import.meta.url))).update(index).update(worker);
    for (const name of (await readdir(staging)).sort()) hash.update(name).update("\0").update(await readFile(path.join(staging, name))).update("\0");
    const release = hash.digest("hex").slice(0, 20);
    const prefix = `/app/_static/${release}/`;
    const releaseRoot = path.join(outputApp, "_static", release);
    await rm(releaseRoot, { recursive: true, force: true });
    await rename(staging, releaseRoot);

    // --- index.html ------------------------------------------------------------
    const startupChunks = staticClosure([entryChunk]);
    let linkedShell = false;
    let html = index.replace(/\n?([ \t]*)<link rel="stylesheet" href="[^"]+">/g, (match, indent) => {
        if (linkedShell) return "";
        linkedShell = true;
        // The entry chunk's static imports are fetched in parallel with it.
        const preloads = startupChunks.map((name) => `\n${indent}<link rel="modulepreload" href="${prefix}${name}">`).join("");
        return `\n${indent}<link rel="stylesheet" href="${prefix}${shellCSS}">${preloads}`;
    });
    // Failed imports need a new module identity in the same release. Supply
    // just the local filenames, so retries never fetch a newer manifest.
    for (const [source, file] of Object.entries(exportingOutput)) {
        const route = /^routes\/(feed|play|chats|profile)\.js$/.exec(source);
        if (!route) continue;
        if (!/^chunk-[A-Z0-9]+\.js$/.test(file)) throw new Error("Unexpected route chunk: " + file);
        html = html.replace(/<html(?=[\s>])/, `<html data-route-${route[1]}="${file}"`);
        if (!html.includes(`data-route-${route[1]}="${file}"`)) throw new Error("Missing route chunk: " + file);
    }
    const scripts = { "preferences.js": preferencesName, "local-config.js": localConfigName, "app.js": entryChunk };
    html = html.replace(/\n[ \t]*<script src="crash-reports\.js"><\/script>/, "");
    html = html.replace(/<script (type="module" )?src="([^"]+)"><\/script>/g, (match, module, src) => {
        if (!scripts[src]) throw new Error(`index.html loads an unknown script: ${src}`);
        return `<script ${module || ""}src="${prefix}${scripts[src]}"></script>`;
    });
    if (html.includes('href="styles.css"') || !html.includes(prefix + entryChunk)) throw new Error("index.html was not rewritten");
    await writeFile(path.join(outputApp, "index.html"), html);

    // --- Service worker: precache list from the build -------------------------
    const shellMatch = worker.match(/const APP_SHELL = \[([\s\S]*?)\];/);
    if (!shellMatch) throw new Error("Service worker APP_SHELL was not found");
    const sourceShell = [...shellMatch[1].matchAll(/"([^"]+)"/g)].map(([, entry]) => entry);
    const precache = [];
    const add = (entry) => { if (!precache.includes(entry)) precache.push(entry); };
    for (const entry of sourceShell) {
        const relative = path.posix.normalize(entry.replace(/^\.\//, ""));
        if (entry === "./" || !/\.(js|css)$/.test(relative) || relative.startsWith("../")) add(entry);
        else if (relative === "preferences.js" || relative === "crash-reports.js") add(prefix + preferencesName);
        else if (relative.endsWith(".css")) {
            if (!cssOutputs[relative]) throw new Error(`APP_SHELL lists a stylesheet the build did not emit: ${entry}`);
            add(prefix + cssOutputs[relative]);
        } else {
            if (!moduleOutput[relative]) throw new Error(`APP_SHELL lists a module the bundle does not contain: ${entry}`);
            for (const name of staticClosure([moduleOutput[relative]])) add(prefix + name);
        }
    }
    add(prefix + localConfigName);
    for (const name of startupChunks) if (!precache.includes(prefix + name)) throw new Error(`Startup chunk ${name} is not precached`);
    const generatedShell = `const APP_SHELL = [\n    // Generated by scripts/bundle-app.mjs from the source list.\n${precache.map((entry) => `    "${entry}",`).join("\n")}\n];`;
    let builtWorker = worker.replace(shellMatch[0], generatedShell);
    builtWorker = builtWorker.replace(/(const CACHE_NAME = `[^`]+)(`;)/, `$1-${release}$2`);
    if (!builtWorker.includes(`-${release}\`;`)) throw new Error("Service worker cache name was not versioned");
    await writeFile(path.join(outputApp, "service-worker.js"), builtWorker);

    // --- Manifest ----------------------------------------------------------------
    const assets = {};
    for (const [relative, name] of Object.entries(moduleOutput)) assets[`/app/${relative}`] = prefix + name;
    for (const [relative, name] of Object.entries(cssOutputs)) assets[`/app/${relative}`] = prefix + name;
    assets["/app/preferences.js"] = prefix + preferencesName;
    assets["/app/crash-reports.js"] = prefix + preferencesName;
    assets["/app/local-config.js"] = prefix + localConfigName;
    assets["/app/calls/livekit.bundle.js"] = prefix + livekitName;
    const exports = Object.fromEntries(Object.entries(exportingOutput).map(([relative, name]) => [`/app/${relative}`, prefix + name]));
    const manifest = {
        release,
        prefix,
        bundled: true,
        ...(exposeModules.length ? { testBuild: true } : {}),
        entry: prefix + entryChunk,
        stylesheet: prefix + shellCSS,
        startup: startupChunks.map((name) => prefix + name),
        precache,
        // The chunk that holds each source module (shared chunks hold several).
        assets,
        // Chunks that export a module's own exports: entry points and import() targets.
        exports,
        chunks: Object.fromEntries(Object.entries(outputs).map(([name, output]) => [prefix + name, {
            bytes: output.bytes,
            exports: output.exports,
            imports: output.imports.map((child) => prefix + child),
            dynamicImports: output.dynamicImports.map((child) => prefix + child),
        }])),
    };
    await writeFile(path.join(outputApp, "build-manifest.json"), JSON.stringify(manifest, null, 2) + "\n");
    // A copy inside the release: release checks after the next deploy can still
    // find this release's chunks (scripts/check-pwa-release.mjs PWA_PREVIOUS_RELEASE).
    await writeFile(path.join(releaseRoot, "build-manifest.json"), JSON.stringify(manifest, null, 2) + "\n");
    return manifest;
}
