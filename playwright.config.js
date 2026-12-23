import { existsSync } from "node:fs";
import { chromium, firefox, webkit, defineConfig, devices } from "@playwright/test";

// PLAYWRIGHT_PORT lets several checkouts run the suite at once.
const PORT = Number(process.env.PLAYWRIGHT_PORT || 4173);
const ORIGIN = `http://127.0.0.1:${PORT}`;
// PLAYWRIGHT_DIST=<built dist directory> runs the suite against the release
// bundle instead of the unbundled app/ sources (see WEBAPP_TESTING.md).
const DIST = process.env.PLAYWRIGHT_DIST || "";

function installed(browserType) {
    try {
        return existsSync(browserType.executablePath());
    } catch (_) {
        return false;
    }
}

// Playwright's bundled Chromium when it is installed, else the installed
// Google Chrome (`npx playwright install` isn't run on every machine).
const chromiumChannel = process.env.CI || installed(chromium) ? "chromium" : "chrome";
const engines = new Map([
    ["android", chromium], ["desktop", chromium],
    ["desktop-firefox", firefox], ["desktop-webkit", webkit],
]);

// webapp.yml installs one engine per job. Narrow preflight only for one
// exact project. --project accepts multiple names and glob patterns too.
function singleProject(args) {
    const flags = args.filter(arg => /^--project(?:=|$)/.test(arg));
    if (flags.length !== 1) return;
    const flag = flags[0];
    if (flag !== "--project") return flag.slice("--project=".length);
    const index = args.indexOf(flag);
    if (args[index + 2] && !args[index + 2].startsWith("-")) return;
    return args[index + 1];
}

// Workers reload this config without the runner's CLI arguments. Validate
// once in the runner, keeping identical project definitions in its workers.
if (process.env.CI && process.env.TEST_WORKER_INDEX === undefined) {
    const selected = singleProject(process.argv.slice(2));
    const required = engines.has(selected) ? [selected] : [...engines.keys()];
    const missing = required.filter(name => !installed(engines.get(name)));
    if (missing.length) throw new Error(`Playwright: browser not installed for ${missing.join(" and ")}. Run npx playwright install.`);
} else if (!process.env.CI) {
    const missing = ["desktop-firefox", "desktop-webkit"].filter(name => !installed(engines.get(name)));
    if (missing.length) {
        const message = `Playwright: skipping ${missing.join(" and ")}: browser not installed (npx playwright install firefox webkit).`;
        console.warn(`\n*** ${message} This run has no ${missing.join("/")} coverage. ***\n`);
    }
}

export default defineConfig({
    testDir: "./tests",
    testIgnore: "**/deployed-origin.spec.js",
    fullyParallel: true,
    forbidOnly: true,
    // A test that passes on its second try is still named: "flaky" in the log
    // and an annotation on the run. Fix it; don't leave it to the retry.
    retries: process.env.CI ? 1 : 0,
    workers: process.env.CI ? 2 : undefined,
    reporter: process.env.CI ? [["list"], ["github"]] : "list",
    use: {
        baseURL: ORIGIN,
        trace: "retain-on-failure",
    },
    projects: [
        // Use full Chromium's headless mode: the separate Linux headless shell
        // repeatedly crashed in browser.newContext before loading the app.
        { name: "android", use: { ...devices["Pixel 7"], channel: chromiumChannel } },
        { name: "desktop", use: { ...devices["Desktop Chrome"], channel: chromiumChannel } },
        ...(installed(firefox) ? [{ name: "desktop-firefox", use: { ...devices["Desktop Firefox"], serviceWorkers: "block" } }] : []),
        ...(installed(webkit) ? [{ name: "desktop-webkit", workers: 1, use: { ...devices["Desktop Safari"], serviceWorkers: "block" } }] : []),
    ],
    webServer: {
        command: DIST
            ? `node scripts/serve-dist-for-tests.mjs`
            : `python3 -m http.server ${PORT}`,
        url: `${ORIGIN}/app/`,
        // A chosen port must be this checkout's own server: reusing whatever
        // already listens there could test another checkout's files.
        reuseExistingServer: !process.env.PLAYWRIGHT_PORT,
        stdout: "ignore",
        stderr: "ignore",
    },
});
