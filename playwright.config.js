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
const chromiumChannel = installed(chromium) ? "chromium" : "chrome";

// Firefox and WebKit have no installed-browser channel: they run only where
// Playwright's own builds are installed. Say so loudly; CI must have them.
const missingProjects = [["desktop-firefox", firefox], ["desktop-webkit", webkit]]
    .filter(([, browserType]) => !installed(browserType)).map(([name]) => name);
if (missingProjects.length) {
    const message = `Playwright: skipping ${missingProjects.join(" and ")}: browser not installed (npx playwright install firefox webkit).`;
    if (process.env.CI) throw new Error(`${message} CI must run every project.`);
    console.warn(`\n*** ${message} This run has no ${missingProjects.join("/")} coverage. ***\n`);
}

export default defineConfig({
    testDir: "./tests",
    testIgnore: "**/deployed-origin.spec.js",
    fullyParallel: true,
    forbidOnly: true,
    retries: process.env.CI ? 1 : 0,
    workers: process.env.CI ? 1 : undefined,
    reporter: "list",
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
