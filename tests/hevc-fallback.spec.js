import { expect, test } from "@playwright/test";
import { BUNDLED } from "./fixtures/app-modules.js";

// media/hevc-fallback.js: a video with no browser rendition ("unavailable")
// plays from its HEVC master where this browser decodes HEVC; the Vault's
// "can't play on the web" line is left only where nothing can play it.

// Stands in for the browser's HEVC answer before any app code runs.
async function hevcSupport(page, supported) {
    await page.addInitScript((supported) => {
        const decodingInfo = async (config) => ({ supported: supported && /hvc1|hev1/.test(config.video.contentType), smooth: true, powerEfficient: true });
        Object.defineProperty(navigator, "mediaCapabilities", { configurable: true, value: { decodingInfo } });
        const canPlay = HTMLMediaElement.prototype.canPlayType;
        HTMLMediaElement.prototype.canPlayType = function (type) { return /hvc1|hev1/.test(type) ? (supported ? "probably" : "") : canPlay.call(this, type); };
    }, supported);
}

async function openUnavailableVideo(page, { fixture = "tests/fixtures/view-once.mp4" } = {}) {
    await page.route("**/assets/demo.mp4", (route) => fixture
        ? route.fulfill({ path: fixture, contentType: "video/mp4" })
        : route.fulfill({ body: "not a video", contentType: "video/mp4" }));
    await page.goto("/app/?demo=1&signin=1&vaultunavailable=1");
    await page.getByRole("button", { name: /^sign in$/i }).click();
    await page.getByRole("button", { name: "Profile", exact: true }).click();
    await page.locator("#memoriesEntry button").first().click();
    const screen = page.locator("#vaultScreen");
    await expect(screen).toBeVisible();
    await screen.locator('[data-vault-open="vault-demo-003"]').click();
    return screen;
}

test("a browser that decodes HEVC plays the master of an unavailable Vault video", async ({ page }) => {
    await hevcSupport(page, true);
    const screen = await openUnavailableVideo(page);
    const video = screen.locator('[data-vault-page="vault-demo-003"] video');
    await expect(video).toHaveAttribute("src", /demo\.mp4/);
    await expect(screen.getByText("This video can't play on the web yet.")).toHaveCount(0);
    await expect(screen.getByText("Open it in the Valid app to watch.")).toHaveCount(0);
});

test("without HEVC (and no rendition) the Vault says it cannot play here", async ({ page }) => {
    await hevcSupport(page, false);
    const screen = await openUnavailableVideo(page);
    await expect(screen.getByText("This video can't play on the web yet.")).toBeVisible();
    await expect(screen.getByText("Open it in the Valid app to watch.")).toBeVisible();
    await expect(screen.locator('[data-vault-page="vault-demo-003"] video')).toHaveCount(0);
});

test("a master the browser then fails to decode falls back to the unavailable line", async ({ page }) => {
    await hevcSupport(page, true);
    const screen = await openUnavailableVideo(page, { fixture: null });
    await expect(screen.getByText("This video can't play on the web yet.")).toBeVisible();
    await expect(screen.locator('[data-vault-page="vault-demo-003"] video')).toHaveCount(0);
});

test.describe("the module", () => {
    test.skip(BUNDLED, "The release bundle folds this module into the Vault chunk.");

    test("playableSourceFor and canDecodeHEVC follow the server's state and the browser's answer", async ({ page }) => {
        await page.goto("/app/?demo=1");
        const result = await page.evaluate(async () => {
            const { playableSourceFor, canDecodeHEVC, resetHEVCProbe } = await import("/app/media/hevc-fallback.js");
            const yes = async () => true, no = async () => false;
            const sources = [
                await playableSourceFor({ video_state: "ready", url: "r.mp4" }, { canDecode: no }),
                await playableSourceFor({ video_state: null, url: "r.mp4" }, { canDecode: no }),
                await playableSourceFor({ video_state: "processing", url: "m.mp4" }, { canDecode: yes }),
                await playableSourceFor({ video_state: "unavailable", url: "m.mp4" }, { canDecode: yes }),
                await playableSourceFor({ video_state: "unavailable", url: "m.mp4" }, { canDecode: no }),
                await playableSourceFor({ video_state: "unavailable", url: null }, { canDecode: yes }),
            ];
            const probes = [];
            const nav = (info, throws = false) => ({ mediaCapabilities: { decodingInfo: async () => { if (throws) throw new TypeError("bad codec"); return info; } } });
            const video = (answer) => () => ({ canPlayType: () => answer });
            resetHEVCProbe(); probes.push(await canDecodeHEVC({ nav: nav({ supported: true }), createVideo: video("") }));
            resetHEVCProbe(); probes.push(await canDecodeHEVC({ nav: nav({ supported: false }), createVideo: video("") }));
            resetHEVCProbe(); probes.push(await canDecodeHEVC({ nav: nav(null, true), createVideo: video("maybe") }));
            resetHEVCProbe(); probes.push(await canDecodeHEVC({ nav: {}, createVideo: video("probably") }));
            resetHEVCProbe(); probes.push(await canDecodeHEVC({ nav: {}, createVideo: () => { throw new Error("no DOM"); } }));
            resetHEVCProbe();
            return { sources, probes };
        });
        expect(result.sources).toEqual([
            { status: "ready", url: "r.mp4", master: false },
            { status: "ready", url: "r.mp4", master: false },
            { status: "processing" },
            { status: "ready", url: "m.mp4", master: true },
            { status: "unavailable" },
            { status: "unavailable" },
        ]);
        expect(result.probes).toEqual([true, false, true, true, false]);
    });
});
