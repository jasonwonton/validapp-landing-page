// Where an app module is served, for tests that watch or replace the module
// files themselves. The suite normally runs the unbundled app/ sources; with
// PLAYWRIGHT_DIST=<built dist> it runs the release bundle, where a module lives
// in a content-hashed chunk (dist/app/build-manifest.json maps one to the other).
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const repositoryRoot = fileURLToPath(new URL("../../", import.meta.url));
const distRoot = process.env.PLAYWRIGHT_DIST ? path.resolve(repositoryRoot, process.env.PLAYWRIGHT_DIST) : null;
const manifest = distRoot ? JSON.parse(readFileSync(path.join(distRoot, "app/build-manifest.json"), "utf8")) : null;

export const BUNDLED = Boolean(manifest?.bundled);

// The URL path the app loads `source` ("routes/chats.js") from: its own chunk
// when it is an import() target, else the shared chunk that holds it.
export function modulePath(source) {
    if (!BUNDLED) return `/app/${source}`;
    const url = manifest.exports[`/app/${source}`] || manifest.assets[`/app/${source}`];
    if (!url) throw new Error(`The bundle has no module ${source}`);
    return url;
}

// A page.route() pattern for the file the app loads `source` from.
export function moduleRoute(source) {
    return `**${modulePath(source)}*`;
}

// The text of that file, for a test that serves an edited copy. In the bundle
// the module's own names are minified: appended code reaches the module's
// exports through `import { Name } from "<self>"` (see withExports).
export function moduleText(source) {
    const file = BUNDLED ? path.join(distRoot, modulePath(source)) : path.join(repositoryRoot, "app", source);
    return readFileSync(file, "utf8");
}

// Code appended to a served copy of `source` that uses the module's exports by
// name (`DemoAPI.prototype...`). Unbundled, they are already in scope; bundled,
// they are imported from the chunk itself. `./x.js` imports in the appended
// code are written as /app/x.js so they resolve from either location.
export function withExports(source, names, code) {
    const self = BUNDLED ? `import { ${names.join(", ")} } from "${modulePath(source)}";\n` : "";
    return `\n${self}${code}`;
}

// The unbundled sources a test serves from its own origin: `entries` ("api.js")
// and every module they import when they load, as a Map of "/app/<file>" to its
// text. Follow the imports: a hand-kept list breaks at the next one added.
export function sourceModules(...entries) {
    const found = new Map();
    const add = (file) => {
        if (found.has(`/app/${file}`)) return;
        const text = readFileSync(path.join(repositoryRoot, "app", file), "utf8");
        found.set(`/app/${file}`, text);
        for (const [, next] of text.matchAll(/^(?:import|export)\b(?:[^'";]*?\bfrom)?\s*['"](\.[^'"]+)['"]/gm)) add(path.posix.join(path.posix.dirname(file), next));
    };
    entries.forEach(add);
    return found;
}
