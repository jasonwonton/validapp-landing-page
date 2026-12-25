// Private production-account preview. No database credentials or provider SDKs.
import { createHmac, timingSafeEqual } from "node:crypto";
import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import { request as httpsRequest } from "node:https";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { createStaticOrigin } from "./serve-production.mjs";
import { authStage, authRejectionCode, authDeviceFamily } from '../app/auth-diagnostics.js';

const COOKIE = "__Host-valid-preview";
const SESSION_COOKIE = "__Host-valid_web_session";
const SIGNUP_COOKIE = '__Host-valid-preview-signup';
const MAX_BODY = 12_582_912;
const MAX_ACTIVE = 64;
const TTL = 86_400;
const SAFE = new Set(["GET", "HEAD", "OPTIONS"]);
// Open without the preview cookie until it ends by itself: the camera check page and exactly the files
// it loads. An app's own browser starts with no cookies. Everything else still needs the cookie.
const OPEN_UNTIL = Date.parse("2026-12-28T00:00:00-08:00");
const OPEN_PAGE = "/camera-check.html";
const OPEN_FILES = new Set([
    "face_landmarker.task", "vision_bundle.mjs",
    "wasm/vision_wasm_internal.js", "wasm/vision_wasm_internal.wasm",
    // For a phone too old for the pair above.
    "wasm/vision_wasm_nosimd_internal.js", "wasm/vision_wasm_nosimd_internal.wasm",
].map((file) => `/assets/weekly-game/mediapipe-0.10.32/${file}`));
const FORWARDED = new Set(["accept", "content-type", "authorization", "origin", "user-agent", "last-event-id", "x-client-version", "x-client-platform", "x-client-instance-id", "x-easter-egg-camera-modes", "x-vault-unlock"]);

function equal(a, b) {
    const x = Buffer.from(a || ""), y = Buffer.from(b || "");
    return x.length === y.length && timingSafeEqual(x, y);
}
function signature(secret, value) { return createHmac("sha256", secret).update(value).digest("hex"); }
function cookieValue(request, name) {
    return String(request.headers.cookie || "").split(";").map((v) => v.trim()).find((v) => v.startsWith(`${name}=`))?.slice(name.length + 1) || "";
}
function admitted(request, secret) {
    const [expiry, sig] = cookieValue(request, COOKIE).split(".");
    const now = Math.floor(Date.now() / 1000);
    return /^\d+$/.test(expiry || "") && Number(expiry) > now && Number(expiry) <= now + TTL && equal(sig, signature(secret, expiry));
}
function signupAdmitted(request, secret) {
    const [expiry, sig] = cookieValue(request, SIGNUP_COOKIE).split('.');
    const now = Math.floor(Date.now() / 1000);
    return /^\d+$/.test(expiry || '') && Number(expiry) > now && Number(expiry) <= now + 3600 && equal(sig, signature(secret, `signup:${expiry}`));
}
function reply(response, status, detail, headers = {}) {
    response.writeHead(status, {
        "content-type": "application/json", "cache-control": "no-store",
        "connection": "close",
        "x-content-type-options": "nosniff", "referrer-policy": "no-referrer",
        "content-security-policy": "default-src 'none'; frame-ancestors 'none'",
        ...headers,
    });
    response.end(JSON.stringify({ detail }));
}

function sendOpen(request, response, rawPath, page, staticHandler) {
    if (rawPath === OPEN_PAGE) {
        response.writeHead(200, {
            "content-type": "text/html; charset=utf-8", "content-length": page.length, "cache-control": "no-store",
            "x-robots-tag": "noindex, nofollow", "x-content-type-options": "nosniff", "referrer-policy": "no-referrer",
            // The page carries the rest of its own policy. Its script is inline and its reader starts from a blob.
            "content-security-policy": "frame-ancestors 'none'", "permissions-policy": "camera=(self), microphone=()",
        });
        return response.end(request.method === "HEAD" ? undefined : page);
    }
    const writeHead = response.writeHead.bind(response);
    response.writeHead = (status, headers) => writeHead(status, {
        // Kept by the phone alone, so nothing in between still has it after the end.
        ...headers, "Cache-Control": "private, max-age=300", "X-Robots-Tag": "noindex, nofollow",
        // A browser runs a script only if it is sent as one, and .mjs has no type in the static server.
        ...(status < 400 && rawPath.endsWith(".mjs") ? { "Content-Type": "text/javascript; charset=utf-8" } : {}),
    });
    return staticHandler(request, response);
}

export async function createStagingOrigin({
    origin = "https://staging.validapp.lol",
    secret = process.env.PREVIEW_ACCESS_KEY,
    root,
    upstreamRequest = httpsRequest,
    logAuth = event => console.info(JSON.stringify(event)),
    enableCalls = process.env.STAGING_ENABLE_CALLS !== 'false',
    now = Date.now,
} = {}) {
    if (!/^[a-f0-9]{64}$/.test(secret || "")) throw new Error("PREVIEW_ACCESS_KEY must be 32 random hex bytes");
    if (origin !== "https://staging.validapp.lol") throw new Error("Unapproved staging origin");
    const staticServer = await createStaticOrigin({ root });
    const staticHandler = staticServer.listeners("request")[0];
    const page = await readFile(new URL("./staging-pages/camera-check.html", import.meta.url));
    let active = 0;
    return createServer((request, response) => {
        const rawPath = String(request.url || "/").split("?", 1)[0];
        if (rawPath === "/healthz" && SAFE.has(request.method)) return reply(response, 200, "ready");
        if (request.headers.host !== new URL(origin).hostname) return reply(response, 421, "Use staging.validapp.lol");
        if (rawPath.startsWith("/preview/") && request.method === "GET") {
            if (!equal(rawPath.slice("/preview/".length), secret)) return reply(response, 403, "Invalid preview link");
            const expiry = String(Math.floor(Date.now() / 1000) + TTL);
            return reply(response, 303, "Preview enabled. Actions use your real production account.", {
                location: "/app/?signin=1",
                "set-cookie": `${COOKIE}=${expiry}.${signature(secret, expiry)}; Path=/; Max-Age=${TTL}; HttpOnly; Secure; SameSite=Lax`,
            });
        }
        if ((request.method === "GET" || request.method === "HEAD") && (rawPath === OPEN_PAGE || OPEN_FILES.has(rawPath)) && now() < OPEN_UNTIL) {
            return sendOpen(request, response, rawPath, page, staticHandler);
        }
        if (!admitted(request, secret)) return reply(response, 403, "Private preview. Reopen your preview link to continue.");
        if (rawPath === '/preview/signup-enable') {
            if (request.method !== 'POST' || request.headers.origin !== origin || request.headers['x-valid-preview-signup'] !== 'confirm-production') return reply(response, 403, 'Explicit production signup confirmation required.');
            const expiry = String(Math.floor(Date.now() / 1000) + 3600);
            return reply(response, 200, 'Signup testing enabled for one hour. Accounts and SMS are real.', {
                'set-cookie': `${SIGNUP_COOKIE}=${expiry}.${signature(secret, `signup:${expiry}`)}; Path=/; Max-Age=3600; HttpOnly; Secure; SameSite=Strict`,
            });
        }
        if (!rawPath.startsWith("/api/")) return staticHandler(request, response);
        // Reject encoded/ambiguous paths and client-chosen upstreams before forwarding cookies.
        if (!rawPath.startsWith("/api/v1/") || /[%\\\x00-\x20]/.test(rawPath) || rawPath.split("/").some((p) => p === "." || p === "..")) {
            return reply(response, 400, "Invalid API path");
        }
        if (!new Set(["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"]).has(request.method)) return reply(response, 405, "Method not allowed");
        if ((request.headers.origin && request.headers.origin !== origin) || (!SAFE.has(request.method) && request.headers.origin !== origin)) return reply(response, 403, "Invalid request origin");
        // Signup remains opt-in and exact-route only. Backend safety checks are unchanged.
        if (rawPath.startsWith('/api/v1/auth/passkey/signup/') &&
            (request.method !== 'POST' || !['/api/v1/auth/passkey/signup/challenge', '/api/v1/auth/passkey/signup/complete'].includes(rawPath) || !signupAdmitted(request, secret))) {
            return reply(response, 403, 'Enable signup testing from Create an account first. This uses real production accounts.');
        }
        if (active >= MAX_ACTIVE) return reply(response, 503, "Preview is busy. Try again shortly.", { "retry-after": "5" });
        if (Number(request.headers["content-length"] || 0) > MAX_BODY) return reply(response, 413, "Request too large");
        const headers = {};
        for (const [name, value] of Object.entries(request.headers)) if (FORWARDED.has(name)) headers[name] = value;
        const session = cookieValue(request, SESSION_COOKIE);
        if (session && rawPath !== '/api/v1/client-logs') headers.cookie = `${SESSION_COOKIE}=${session}`;
        if (rawPath === '/api/v1/client-logs') delete headers.authorization;
        headers["accept-encoding"] = "identity";
        active += 1;
        let settled = false, deadline;
        const finish = () => { if (!settled) { settled = true; active -= 1; clearTimeout(deadline); } };
        let upstream;
        try { upstream = upstreamRequest({ hostname: "api.six7.lol", port: 443, path: request.url, method: request.method, headers }, (incoming) => {
            const stage = authStage(rawPath.slice('/api/v1'.length));
            if (stage) {
                let bytes = 0; const chunks = [];
                incoming.on('data', chunk => {
                    if (incoming.statusCode < 400) return;
                    bytes += chunk.length;
                    if (bytes <= 8192) chunks.push(chunk); else chunks.length = 0;
                });
                incoming.on('end', () => {
                    let detail;
                    try { if (bytes <= 8192) detail = JSON.parse(Buffer.concat(chunks).toString()).detail; } catch {}
                    const requestId = incoming.headers['x-request-id'];
                    const version = request.headers['x-client-version'];
                    try { logAuth({ event: 'auth.preview_response', stage, status: incoming.statusCode,
                        code: incoming.statusCode < 400 ? 'accepted' : authRejectionCode(incoming.statusCode, detail),
                        device: authDeviceFamily(request.headers['user-agent']), origin: 'staging.validapp.lol',
                        build: /^web-v\d{1,6}$/.test(version || '') ? version : 'unknown',
                        ...( /^[a-f0-9-]{12,36}$/i.test(requestId || '') ? { request_id: requestId } : {} ),
                    }); } catch {} // Observability cannot break the proxied response.
                });
            }
            const output = { "cache-control": "no-store", "x-content-type-options": "nosniff" };
            for (const name of ["content-type", "retry-after", "x-request-id", "www-authenticate", "x-active-classmates-this-week", "x-valid-account-suspension", "x-server-now", "date"]) if (incoming.headers[name]) output[name] = incoming.headers[name];
            // Preserve only host-bound application session cookies. Never relay CDN cookies.
            const cookies = (incoming.headers["set-cookie"] || []).filter((v) => v.startsWith(`${SESSION_COOKIE}=`) && !/;\s*domain=/i.test(v));
            if (cookies.length) output["set-cookie"] = cookies;
            const isConfig = rawPath === "/api/v1/config" && request.method === "GET" && incoming.statusCode === 200;
            if (isConfig) {
                let bytes = 0; const chunks = [];
                incoming.on("data", (chunk) => { bytes += chunk.length; if (bytes > 65_536) { upstream.destroy(); if (!response.headersSent) reply(response, 502, "Invalid configuration response"); } else chunks.push(chunk); });
                incoming.on("end", () => {
                    if (response.writableEnded) return;
                    try {
                        const config = JSON.parse(Buffer.concat(chunks).toString());
                        // Presentation-only private cohort gates. Native capability and all
                        // permissions/membership/idempotency checks remain owned by the API.
                        // Stories and comments keep whatever production has live.
                        config.enable_web_chats = config.enable_chats === true;
                        config.enable_web_mementos = config.enable_chat_daily_ledger === true;
                        config.enable_web_calls = enableCalls && config.enable_calls === true;
                        response.writeHead(200, output); response.end(JSON.stringify(config));
                    } catch { reply(response, 502, "Invalid configuration response"); }
                });
            } else {
                response.writeHead(incoming.statusCode || 502, output);
                incoming.pipe(response);
            }
            incoming.on("error", () => response.destroy());
            incoming.on("aborted", () => response.destroy());
        }); } catch { finish(); return reply(response, 400, "Invalid upstream request"); }
        deadline = setTimeout(() => { upstream.destroy(); if (!response.headersSent) reply(response, 504, "Preview request timed out"); else response.destroy(); }, 300_000);
        deadline.unref();
        upstream.setTimeout(60_000, () => upstream.destroy());
        upstream.on("error", () => { if (!response.headersSent) reply(response, 502, "Could not reach Six7. Please retry."); else response.destroy(); finish(); });
        response.on("close", () => { upstream.destroy(); finish(); });
        request.on("aborted", () => { upstream.destroy(); finish(); });
        let bodyBytes = 0;
        request.on("data", (chunk) => {
            bodyBytes += chunk.length;
            if (bodyBytes > MAX_BODY) { request.unpipe(upstream); upstream.destroy(); if (!response.headersSent) reply(response, 413, "Request too large"); }
        });
        request.pipe(upstream);
    });
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    const server = await createStagingOrigin();
    server.listen(Number(process.env.PORT || 8080), "0.0.0.0", () => console.log("Private PWA preview ready"));
    const shutdown = () => { server.close(() => process.exit(0)); setTimeout(() => process.exit(0), 10_000).unref(); };
    process.once("SIGTERM", shutdown); process.once("SIGINT", shutdown);
}
