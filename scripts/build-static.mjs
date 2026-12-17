import { cp, mkdir, readdir, rm, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { bundleApp } from "./bundle-app.mjs";

// Keep the lazy worker's content hash and source in sync before packaging.
await import('./weekly-game/build-tracker.mjs');
await import('./weekly-game/build-web-host.mjs');
await import('./weekly-game/build-camera-host.mjs');
await import('./lenses/build-face-tracker.mjs');

const repositoryRoot = fileURLToPath(new URL("../", import.meta.url));
// VALID_BUILD_OUTPUT builds a scratch copy (for example a copy of dist/ for the
// Playwright suite or measurements) without touching the tracked dist/.
const outputRoot = process.env.VALID_BUILD_OUTPUT ? path.resolve(process.env.VALID_BUILD_OUTPUT) : path.join(repositoryRoot, "dist");
const staticDirectories = [".well-known", "app", "assets"];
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
const manifest = await bundleApp({ repositoryRoot, outputRoot });
await rm(path.join(outputRoot, "app", "calls", "livekit-entry.js"), { force: true });
await cp(path.join(outputRoot, manifest.assets["/app/calls/livekit.bundle.js"]), path.join(outputRoot, "app", "calls", "livekit.bundle.js"));

console.log(`Static site packaged in ${path.relative(repositoryRoot, outputRoot)}/ (release ${manifest.release})`);
