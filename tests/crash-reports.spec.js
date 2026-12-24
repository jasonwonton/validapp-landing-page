import { expect, test } from "@playwright/test";
import { moduleRoute } from "./fixtures/app-modules.js";

// app/preferences.js: script errors, unhandled promises and files that didn't
// load reach /client-logs from the live site only, with no words from the page.
// The service worker is off so that these routes see every request.
test.use({ serviceWorkers: "block" });
const SITE = "https://validapp.lol";
const PRIVATE = "Maya Cruz 4155550123 https://validapp.lol/app/?chat=c0ffee00-1111-4222-8333-444455556666";

const BOOM = `const make = ({ name = "Error", message = "", ...rest }) => Object.assign(name === "AbortError" ? new DOMException(message, name) : new (self[name]?.prototype instanceof Error ? self[name] : Error)(message), name === "AbortError" ? {} : { name }, rest);
const kinds = {
    throws: (error) => { throw make(error); },
    rejects: (error) => { void Promise.reject(typeof error === "string" ? error : make(error)); },
    missing: () => { null.name; },
    // Safari's engine says nothing about an import() whose result nobody waits for; the app always waits.
    loads: async (address) => { await import(address); },
};
window.boom = (kind, value) => setTimeout(() => kinds[kind](value));
`;
/** The real app on the live site's address, signed out; `boom.js` stands for one of the app's own files. */
async function open(page, { config = null, path = "/app/?signin=1", setup = null } = {}) {
    const reports = [], origin = test.info().project.use.baseURL;
    await page.route(`${SITE}/**`, async (route) => {
        const url = new URL(route.request().url());
        if (url.pathname === "/api/v1/client-logs") {
            const report = route.request().postDataJSON();
            if (report.event.startsWith("web.")) reports.push({ ...report, headers: await route.request().allHeaders() });
            return route.fulfill({ status: 201, json: {} });
        }
        if (url.pathname.startsWith("/api/")) return route.fulfill({ status: 401, json: { detail: "Authentication required" } });
        if (url.pathname === "/app/boom.js") return route.fulfill({ contentType: "text/javascript", body: BOOM });
        // Only a developer's machine has this file; the build writes an empty one.
        if (url.pathname === "/app/local-config.js") return route.fulfill({ contentType: "text/javascript", body: "" });
        const answer = await route.fetch({ url: `${origin}${url.pathname}${url.search}` });
        return route.fulfill({ response: answer });
    });
    if (setup) await setup();
    await page.goto(`${SITE}${path}`);
    await page.waitForFunction(() => window.ValidCrashReports);
    await page.addScriptTag({ url: `${SITE}/app/boom.js` });
    if (config !== null) await page.evaluate((settings) => window.ValidCrashReports.settings(settings), config);
    return reports;
}
/** Goes wrong inside one of the app's own files, on its own turn, so that the browser reports it as the page's. */
const boom = (page, kind, value) => page.evaluate(([what, detail]) => window.boom(what, detail), [kind, value]);

test("a script error is reported with its type, our file, line, column, screen and browser, and nothing it says", async ({ page }) => {
    const reports = await open(page, { config: {} });
    await boom(page, "throws", { name: "RangeError", message: PRIVATE });
    await expect.poll(() => reports.length).toBe(1);
    const [{ headers, id, occurred_at: at, ...report }] = reports;
    expect(id).toMatch(/^[0-9a-f-]{36}$/);
    expect(Math.abs(Date.now() - Date.parse(at))).toBeLessThan(60_000);
    const { app_version: version, bundle_id: build, client_instance_id: browser, build_number: number, underlying_error_code: place, device_model: family, ...context } = report.context;
    expect({ ...report, context }).toEqual({ event: "web.script_error", severity: "error", message: "Web app error.", breadcrumbs: [], context: {
        distribution_channel: "web_pwa", environment: "production", flow: "web_errors", stage: "script", error_code: "RangeError", route: "signed_out" } });
    expect(version).toMatch(/^web-v\d+$/);
    expect(version).toBe(`web-v${number}`);
    expect(build).toMatch(process.env.PLAYWRIGHT_DIST ? /^web\.[0-9a-f]{20}$/ : /^web\.source$/);
    expect(browser).toMatch(/^[0-9a-f]{64}$/);
    expect(place).toMatch(/^boom\.js:\d+:\d+$/);
    expect(["chrome", "safari", "firefox"]).toContain(family);
    // No words from the error, no address, no cookie.
    expect(JSON.stringify(report)).not.toMatch(/Maya|Cruz|4155550123|c0ffee00|https?:|signin/);
    expect(headers.cookie).toBeUndefined();
    expect(headers.referer).toBeUndefined();
});

test("a promise nobody handled is reported by its type, or by one of our own codes", async ({ page }) => {
    const reports = await open(page, { config: {} });
    await boom(page, "rejects", { message: PRIVATE });
    await expect.poll(() => reports.length).toBe(1);
    await boom(page, "rejects", PRIVATE);
    await expect.poll(() => reports.length).toBe(2);
    await boom(page, "rejects", { name: "APIError", message: PRIVATE, status: 503, detail: PRIVATE });
    await expect.poll(() => reports.length).toBe(3);
    await boom(page, "rejects", { name: PRIVATE });
    await expect.poll(() => reports.length).toBe(4);
    await boom(page, "rejects", { name: "TypeError", message: "Failed to fetch" });
    await expect.poll(() => reports.length).toBe(5);
    expect(reports.map(({ event }) => event)).toEqual(Array(5).fill("web.promise_failed"));
    expect(reports.map(({ context }) => context.error_code)).toEqual(["Error", "not_an_error", "api_5xx", "other", "request_failed"]);
    expect(reports[0].context.underlying_error_code).toMatch(/^boom\.js:\d+:\d+$/);
    expect(reports[1].context.underlying_error_code).toBe("unknown");
    expect(JSON.stringify(reports.map(({ headers, ...report }) => report))).not.toMatch(/Maya|Cruz|4155550123|c0ffee00|https?:|Failed to fetch/);
});

test("the app's code or styles not arriving is reported, though the app never starts", async ({ page }) => {
    await page.clock.install();
    const reports = await open(page, { setup: async () => {
        await page.route(moduleRoute("app.js"), (route) => route.abort("connectionreset"));
        await page.route(moduleRoute("styles.css"), (route) => route.abort("connectionreset"));
    } });
    await page.clock.runFor(9_000);
    expect(reports).toHaveLength(0);
    await page.clock.runFor(2_000);
    await expect.poll(() => reports.length).toBe(2);
    const found = Object.fromEntries(reports.map(({ event, context }) => [context.error_code, [event, context.route, context.underlying_error_code]]));
    expect(found.script_not_loaded).toEqual(["web.file_failed", "starting", expect.stringMatching(/^app(-\w+)?\.js$/)]);
    expect(found.style_not_loaded).toEqual(["web.file_failed", "starting", expect.stringMatching(/^(styles|app-\w+)\.css$/)]);
});

test("a screen's code that didn't arrive has its own name", async ({ page }) => {
    const reports = await open(page, { config: {} });
    await page.route(`${SITE}/app/gone.js`, (route) => route.abort("connectionreset"));
    await boom(page, "loads", "/app/gone.js");
    await expect.poll(() => reports.length).toBe(1);
    expect(reports[0].context.error_code).toBe("code_not_loaded");
    expect(reports[0].context.underlying_error_code).toMatch(test.info().project.name.endsWith("webkit") ? /^(boom\.js:\d+:\d+|unknown)$/ : /^gone\.js$/);
});

test("leaving before the settings arrive still sends what went wrong", async ({ page }) => {
    const reports = await open(page);
    await boom(page, "missing");
    await page.waitForTimeout(300);
    expect(reports).toHaveLength(0);
    await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent("pagehide")));
    await expect.poll(() => reports.length).toBe(1);
    expect(reports[0].context.error_code).toBe("TypeError");
});

test("the same error counts once, a visit sends five at most, and a loop of errors stays harmless", async ({ page }) => {
    const reports = await open(page, { config: {} });
    await page.evaluate(() => { for (let i = 0; i < 20; i++) window.boom("missing"); });
    await expect.poll(() => reports.length).toBe(1);
    await page.waitForTimeout(300);
    expect(reports).toHaveLength(1);
    const took = await page.evaluate(async () => {
        const start = performance.now(), names = ["TypeError", "RangeError", "SyntaxError", "ReferenceError", "URIError", "EvalError", "DataError"];
        for (let i = 0; i < 3000; i++) window.boom("rejects", { name: names[i % names.length], message: `${i}` });
        await new Promise((done) => setTimeout(done, 50));
        return performance.now() - start;
    });
    expect(took).toBeLessThan(3000);
    await expect.poll(() => reports.length).toBe(5);
    await page.waitForTimeout(500);
    expect(reports).toHaveLength(5);
});

test("other people's code, and things stopped on purpose, are not reported", async ({ page }) => {
    const reports = await open(page, { config: {} });
    // An extension's or an in-app browser's own script, and a promise that failed inside one.
    await page.evaluate(() => {
        for (const filename of ["https://other.example/ad.js", "chrome-extension://abcdef/inject.js", "", location.href]) {
            window.dispatchEvent(new ErrorEvent("error", { filename, lineno: 1, colno: 2, error: new Error("theirs"), message: "Script error." }));
        }
        setTimeout(() => { throw new Error("run in the page by someone else"); });
    });
    await boom(page, "rejects", { stack: "Error: theirs\n    at theirs (chrome-extension://abcdef/inject.js:1:2)" });
    await boom(page, "rejects", { stack: "theirs@https://other.example/ad.js:1:2" });
    await boom(page, "rejects", { name: "AbortError" });
    await page.waitForTimeout(400);
    expect(reports).toEqual([]);
    await boom(page, "missing");
    await expect.poll(() => reports.length).toBe(1);
});

for (const [name, config] of [["by name", { client_diagnostics_dropped_events: ["transport.api_observation", "web.*"] }], ["with all reports", { enable_client_diagnostics: false }]]) {
    test(`the server's settings switch crash reports off, ${name}`, async ({ page }) => {
        const reports = await open(page);
        await boom(page, "missing");
        await page.evaluate((settings) => window.ValidCrashReports.settings(settings), config);
        await boom(page, "rejects", { name: "RangeError" });
        await page.waitForTimeout(400);
        expect(reports).toEqual([]);
    });
}

test("a browser without storage, random numbers or a network gets no second error", async ({ page }) => {
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    const reports = await open(page, { config: {} });
    await page.evaluate(() => {
        Object.defineProperty(window, "localStorage", { configurable: true, get() { throw new DOMException("no", "SecurityError"); } });
        window.fetch = () => { throw new TypeError("no network"); };
    });
    await boom(page, "throws", { message: "one" });
    await page.evaluate(() => { Object.defineProperty(crypto, "randomUUID", { configurable: true, value: undefined }); });
    await boom(page, "missing");
    await page.waitForTimeout(300);
    expect(errors.filter((message) => message !== "one" && !/null/.test(message))).toEqual([]);
    expect(reports).toEqual([]);
});

test("nothing is reported from a local copy", async ({ page }) => {
    await page.goto("/app/?demo=1");
    expect(await page.evaluate(() => typeof window.ValidCrashReports)).toBe("undefined");
});

test("the app hands over its settings and the open screen", async ({ page }) => {
    await page.addInitScript(() => {
        window.handed = { settings: [] };
        window.ValidCrashReports = { screen: (get) => { window.handed.screen = get; }, settings: (config) => window.handed.settings.push(config) };
    });
    await page.goto("/app/?demo=1");
    expect(await page.evaluate(() => window.handed.screen())).toBe("signed_out");
    await page.getByRole("button", { name: /^sign in$/i }).click();
    await expect.poll(() => page.evaluate(() => window.handed.settings.length)).toBeGreaterThan(0);
    expect(await page.evaluate(() => typeof window.handed.settings[0].enable_chats)).toBe("boolean");
    await expect.poll(() => page.evaluate(() => window.handed.screen())).toBe("feed");
    await page.getByRole("button", { name: "Profile", exact: true }).click();
    await expect.poll(() => page.evaluate(() => window.handed.screen())).toBe("profile");
});
