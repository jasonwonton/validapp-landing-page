// Serves a built dist/ for the Playwright suite (PLAYWRIGHT_DIST=<dir>; see
// WEBAPP_TESTING.md). Production never runs this.
//
// The pages load the bundle exactly as production does. Only test code reaches
// app modules by their source path (await import("/app/demo-api.js")) to patch
// or drive the running app, so:
// - a module the bundle exports (app.js, every import() target: demo-api.js,
//   chat/outbox.js, chat/index.js...) is answered with a two-line module that
//   re-exports the bundle chunk, so the test reaches the app's own instance;
// - any other module path serves the unbundled copy dist/ keeps under /app/
//   (a separate instance: fine for the pure helpers tests import that way).
// /tests/ fixtures come from the checkout. Headers match the source server
// (python http.server): no CSP header (the page's meta CSP applies), no
// Cache-Control, Last-Modified with If-Modified-Since, so the browser's HTTP
// cache behaves as it does for the unbundled run.
import { createReadStream } from "node:fs";
import { readFile, realpath, stat } from "node:fs/promises";
import { createServer } from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";

const repositoryRoot = fileURLToPath(new URL("../", import.meta.url));
const TYPES = {
    ".css": "text/css", ".html": "text/html", ".js": "text/javascript", ".mjs": "text/javascript", ".json": "application/json",
    ".map": "application/json", ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webp": "image/webp",
    ".svg": "image/svg+xml", ".woff2": "font/woff2", ".ttf": "font/ttf", ".webmanifest": "application/manifest+json",
    ".mp4": "video/mp4", ".webm": "video/webm", ".wasm": "application/wasm", ".txt": "text/plain", ".xml": "application/xml",
    ".task": "application/octet-stream", ".tflite": "application/octet-stream", ".gif": "image/gif", ".mp3": "audio/mpeg",
};

export async function createDistTestServer({ root }) {
    const distRoot = await realpath(path.resolve(root));
    const manifest = JSON.parse(await readFile(path.join(distRoot, "app/build-manifest.json"), "utf8"));
    const shims = new Map();
    const shimModified = (await stat(path.join(distRoot, "app/build-manifest.json"))).mtime;
    for (const [source, chunk] of Object.entries(manifest.exports || {})) {
        const names = manifest.chunks?.[chunk]?.exports || [];
        shims.set(source, `export * from "${chunk}";\n${names.includes("default") ? `export { default } from "${chunk}";\n` : ""}`);
    }
    return createServer(async (request, response) => {
        let pathname;
        try { pathname = decodeURIComponent(new URL(request.url, "http://x").pathname); } catch { pathname = null; }
        if (!pathname || pathname.includes("\0") || pathname.split("/").includes("..")) {
            response.writeHead(400); return response.end();
        }
        const send = (modified, headers, body) => {
            const lastModified = new Date(Math.floor(modified.getTime() / 1000) * 1000);
            const since = Date.parse(request.headers["if-modified-since"] || "");
            if (Number.isFinite(since) && since >= lastModified.getTime()) {
                response.writeHead(304, { "Last-Modified": lastModified.toUTCString() });
                return response.end();
            }
            response.writeHead(200, { ...headers, "Last-Modified": lastModified.toUTCString() });
            if (request.method === "HEAD") return response.end();
            if (typeof body === "string") return response.end(body);
            body().on("error", () => response.destroy()).pipe(response);
        };
        const shim = shims.get(pathname);
        if (shim) return send(shimModified, { "Content-Type": "text/javascript", "Content-Length": Buffer.byteLength(shim) }, shim);
        const base = pathname.startsWith("/tests/") ? repositoryRoot : distRoot;
        const file = path.join(base, pathname.endsWith("/") ? `${pathname}index.html` : pathname);
        const info = await stat(file).catch(() => null);
        if (!info?.isFile()) {
            response.writeHead(404, { "Content-Type": "text/plain" }); return response.end("Not found");
        }
        send(info.mtime, { "Content-Type": TYPES[path.extname(file).toLowerCase()] || "application/octet-stream", "Content-Length": info.size }, () => createReadStream(file));
    });
}

const executedDirectly = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (executedDirectly) {
    const root = process.env.PLAYWRIGHT_DIST || path.join(repositoryRoot, "dist");
    const port = Number(process.env.PLAYWRIGHT_PORT || process.env.PORT || 4173);
    const server = await createDistTestServer({ root });
    server.listen(port, "127.0.0.1", () => console.log(`Serving ${root} for tests on ${port}`));
    const shutdown = () => server.close(() => process.exit(0));
    process.once("SIGINT", shutdown);
    process.once("SIGTERM", shutdown);
}
