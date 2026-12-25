import { cp, mkdir, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { bundleApp } from "./bundle-app.mjs";

const repositoryRoot = fileURLToPath(new URL("../", import.meta.url));
// VALID_BUILD_OUTPUT builds a scratch copy (for example a copy of dist/ for the
// Playwright suite or measurements) without touching the tracked dist/.
const outputRoot = process.env.VALID_BUILD_OUTPUT ? path.resolve(process.env.VALID_BUILD_OUTPUT) : path.join(repositoryRoot, "dist");
// A test build (every module the tests import is its own entry point) must
// never reach dist/: refuse before anything is wiped or written.
const exposeTestModules = process.env.VALID_BUILD_EXPOSE_TEST_MODULES === "1";
if (exposeTestModules && (!process.env.VALID_BUILD_OUTPUT || outputRoot === path.resolve(repositoryRoot, "dist"))) {
    throw new Error("VALID_BUILD_EXPOSE_TEST_MODULES builds only a scratch copy: set VALID_BUILD_OUTPUT to a directory other than dist/");
}

// Keep the lazy worker's content hash and source in sync before packaging.
// VALID_BUILD_SKIP_GENERATORS=1 (test fixtures building a scratch copy while
// other tests read the checkout) packages the committed generated files as they are.
if (process.env.VALID_BUILD_SKIP_GENERATORS !== "1") {
    await import('./weekly-game/build-tracker.mjs');
    await import('./weekly-game/build-web-host.mjs');
    await import('./weekly-game/build-camera-host.mjs');
    await import('./weekly-game/build-race-host.mjs');
    await import('./lenses/build-face-tracker.mjs');
    await import('./lenses/build-person-finder.mjs');
    await import('./stickers/build-subject-worker.mjs');
}
const staticDirectories = [".well-known", "app", "assets", "make", "quiz", "race-game"];
const staticFiles = [
    "founding-creators.html",
    "_headers",
    "robots.txt",
    "sitemap.xml",
    "text-messages.html",
    "contacts-and-permissions.html",
    "anonymity-and-reveals.html",
    "valid-on-android-and-iphone.html",
    "positive-compliments-at-school.html",
    "poll-moderation-and-reporting.html",
    "manage-valid-texts-and-invitations.html",
    "valid-and-peek-parent-guide.html",
    "parents.html",
    "community-guidelines.html",
    "contact.html",
    "brands.html",
    "manage-subscription.html",
    "creatorprogram.html",
    "validchallenge.html",
    "askme-challenge.html",
    "paid-stories.html",
    "paid-stories-users.html",
    "index.html",
    "privacy-policy.html",
    "terms.html",
];

// Keep immutable releases reachable for installed clients and cold edge caches.
for (const entry of await readdir(outputRoot, { withFileTypes: true }).catch(error => {
    if (error.code === "ENOENT") return [];
    throw error;
})) {
    if (entry.name === "app" && entry.isDirectory()) {
        for (const child of await readdir(path.join(outputRoot, "app"))) {
            if (child !== "_static") await rm(path.join(outputRoot, "app", child), { recursive: true, force: true });
        }
    } else await rm(path.join(outputRoot, entry.name), { recursive: true, force: true });
}
await mkdir(outputRoot, { recursive: true });

for (const directory of staticDirectories) {
    await cp(path.join(repositoryRoot, directory), path.join(outputRoot, directory), {
        recursive: true,
        filter: (source) => path.basename(source) !== "local-config.js",
    });
}

for (const file of staticFiles) {
    await cp(path.join(repositoryRoot, file), path.join(outputRoot, file));
}

// The source checkout can provide a gitignored local override. Production uses
// the same-origin /api/v1 proxy, but index.html still loads this file, so keep
// the packaged app shell complete instead of shipping a guaranteed 404.
await writeFile(
    path.join(outputRoot, "app", "local-config.js"),
    "// Production uses the same-origin /api/v1 proxy.\n",
);

// The release bundle: minified, content-hashed chunks under
// /app/_static/<release>/ (scripts/bundle-app.mjs). The unbundled copies above
// stay as the revalidated legacy files; index.html and the service worker
// reference only the release directory. LiveKit stays its own lazy file.
// VALID_BUILD_EXPOSE_TEST_MODULES=1 (test copies only, never dist/): every app
// module a Playwright test imports by path becomes its own entry point.
const exposeModules = [];
if (exposeTestModules) {
    const tests = path.join(repositoryRoot, "tests");
    for (const file of await readdir(tests)) {
        if (!file.endsWith(".js")) continue;
        const source = await readFile(path.join(tests, file), "utf8");
        for (const [, module] of source.matchAll(/import\(\s*["'`]\/app\/([\w./-]+\.js)["'`]\s*\)/g)) {
            if (!exposeModules.includes(module) && !module.startsWith("_static/")) exposeModules.push(module);
        }
    }
}
const manifest = await bundleApp({ repositoryRoot, outputRoot, exposeModules });
await rm(path.join(outputRoot, "app", "calls", "livekit-entry.js"), { force: true });
await cp(path.join(outputRoot, manifest.assets["/app/calls/livekit.bundle.js"]), path.join(outputRoot, "app", "calls", "livekit.bundle.js"));

console.log(`Static site packaged in ${path.relative(repositoryRoot, outputRoot)}/ (release ${manifest.release})`);
