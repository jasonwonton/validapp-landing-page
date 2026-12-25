import { expect, test } from "@playwright/test";
import { BUNDLED } from "./fixtures/app-modules.js";
import { creator, face, linkCalls, openFeed, passTime, photoServers, photosOf, pictured, see, swipeTo } from "./fixtures/for-you-photos.js";

// The trace viewer asks for media again on its own. Count only the app's requests.
test.use({ serviceWorkers: "allow", trace: "off" });

let servers;
test.afterEach(async ({ page }) => {
    await page.close();
    servers?.close();
});

async function open(page, browserName, { posts, before, ...options } = {}) {
    servers = await photoServers({ posts });
    before?.(servers.edge);
    await openFeed(page, servers, { worker: browserName === "chromium", ...options });
}
const icon = (page, index) => face(page, index).locator("svg.fy-icon");
const photoSource = (page, index) => face(page, index).locator("img").getAttribute("src");

test("a creator reached after their photo's link ended still has their photo", async ({ page, browserName }) => {
    await open(page, browserName);
    await see(page, 0);
    await passTime(page, servers, 6);
    // The fifth post is a classmate's, who has no photo.
    for (const index of [1, 2, 3, 5, 6, 7, 8]) await see(page, index);
    expect(photosOf(servers).filter(({ status }) => status !== 200)).toEqual([]);
    expect(await linkCalls(page)).toBeLessThanOrEqual(2);
});

test("going back later shows the photo it had, with no request", async ({ page, browserName }) => {
    await open(page, browserName);
    for (const index of [0, 1, 2, 3, 5, 6, 7]) await see(page, index);
    await page.waitForTimeout(500);
    await passTime(page, servers, 6);
    const before = servers.edge.sent.length;
    for (const index of [6, 5, 3, 2, 1, 0]) await see(page, index);
    expect(servers.edge.sent.length).toBe(before);
    expect(await linkCalls(page)).toBe(0);
});

test("one failed request is asked for again, once", async ({ page, browserName }) => {
    await open(page, browserName, { before: edge => edge.refuse(1) });
    await see(page, 0);
    expect(photosOf(servers, creator(0)).map(({ status }) => status)).toEqual([503, 200]);
});

test("a worker that lost its key still gets the photo", async ({ page, browserName }) => {
    test.skip(browserName !== "chromium", "needs the worker");
    await open(page, browserName);
    await see(page, 0);
    await page.waitForTimeout(500);
    await page.evaluate(() => navigator.serviceWorker.controller.postMessage({ type: "VALID_CLEAR_MEDIA_KEYS" }));
    for (const index of [1, 2, 3]) await see(page, index);
    expect(photosOf(servers).filter(({ status }) => status !== 200)).toEqual([]);
});

test("the same creator again costs nothing", async ({ page, browserName }) => {
    await open(page, browserName, { creators: 1 });
    for (const index of [0, 1, 2, 3]) await see(page, index);
    expect(photosOf(servers)).toHaveLength(1);
});

test("a new photo takes the old one's place once it is here, for one request", async ({ page, browserName }) => {
    await open(page, browserName, { creators: 1 });
    await see(page, 0);
    const old = await photoSource(page, 0);
    await page.evaluate(id => { window.photos.versions[id] = "two"; }, creator(0, 1));
    // The next page of posts brings the news.
    for (const index of [1, 2, 3, 5]) {
        await swipeTo(page, index);
        expect(await pictured(face(page, index))).toBe(true);
    }
    await expect.poll(() => photoSource(page, 5)).not.toBe(old);
    expect(photosOf(servers).map(({ version }) => version)).toEqual(["one", "two"]);
});

test("a photo taken down leaves at once and doesn't come back", async ({ page, browserName }) => {
    await open(page, browserName, { creators: 1 });
    await see(page, 0);
    const old = await photoSource(page, 0);
    await page.evaluate(id => { window.photos.none.push(id); }, creator(0, 1));
    for (const index of [1, 2, 3, 5]) await swipeTo(page, index);
    await expect(icon(page, 5)).toBeVisible();
    await swipeTo(page, 0);
    await expect(icon(page, 0)).toBeVisible();
    expect(await page.evaluate(src => fetch(src).then(() => "here", () => "gone"), old)).toBe("gone");
    expect(photosOf(servers)).toHaveLength(1);
});

test("a blocked person's photo is dropped, and old links don't bring it back", async ({ page, browserName }) => {
    await open(page, browserName, { creators: 1, feed: "short" });
    await see(page, 0);
    await page.evaluate(id => dispatchEvent(new CustomEvent("valid:for-you-owner-blocked", { detail: { profileId: id } })), creator(0, 1));
    await expect(icon(page, 0)).toBeVisible();
    await swipeTo(page, 3);
    await swipeTo(page, 0);
    await expect(icon(page, 0)).toBeVisible();
    expect(photosOf(servers)).toHaveLength(1);
});

test("signing out leaves no photo behind", async ({ page, browserName }) => {
    await open(page, browserName);
    await see(page, 0);
    const old = await photoSource(page, 0);
    await page.evaluate(() => window.__validForYou.reset());
    expect(await page.evaluate(src => fetch(src).then(() => "here", () => "gone"), old)).toBe("gone");
});

test("someone with no photo has the person icon, and nothing is asked for", async ({ page, browserName }) => {
    await open(page, browserName, { creators: 1, none: [creator(0, 1)] });
    await expect(icon(page, 0)).toBeVisible();
    await swipeTo(page, 1);
    await expect(icon(page, 1)).toBeVisible();
    expect(servers.edge.sent).toEqual([]);
});

test("an outage is two tries for each photo, then quiet, and it comes back when looked at", async ({ page, browserName }) => {
    test.setTimeout(60_000);
    await open(page, browserName, { before: edge => { edge.away = true; } });
    await expect(icon(page, 0)).toBeVisible();
    await page.waitForTimeout(9000);
    // This creator and the next two.
    const tried = photosOf(servers).map(({ id }) => id);
    expect(tried.filter(id => id === creator(0))).toHaveLength(2);
    expect(tried).toHaveLength(6);
    expect(await linkCalls(page)).toBeLessThanOrEqual(3);
    servers.edge.away = false;
    await swipeTo(page, 3);
    await see(page, 0);
    expect(photosOf(servers, creator(0))).toHaveLength(3);
});

test("the next creators' photos wait for the clip on screen to play", async ({ page, browserName }) => {
    await open(page, browserName, { holdClips: true });
    await see(page, 0);
    await page.waitForTimeout(1500);
    expect(new Set(photosOf(servers).map(({ id }) => id))).toEqual(new Set([creator(0)]));
    await page.evaluate(() => {
        window.photos.holdClips = false;
        const middle = innerHeight / 2;
        [...document.querySelectorAll(".fy-page video")].find(video => {
            const box = video.getBoundingClientRect();
            return box.top < middle && box.bottom > middle;
        }).play();
    });
    await expect.poll(() => new Set(photosOf(servers).map(({ id }) => id))).toEqual(new Set([0, 1, 2].map(index => creator(index))));
});

test("posts flicked past cost no photo", async ({ page, browserName }) => {
    await open(page, browserName, { feed: "short" });
    await see(page, 0);
    await page.waitForTimeout(4000);
    const before = photosOf(servers).length;
    await page.locator("[data-fy-pager]").evaluate(async pager => {
        const posts = pager.querySelectorAll("[data-fy-page]");
        for (let index = 1; index <= 10; index++) {
            pager.scrollTo({ top: posts[index].offsetTop, behavior: "instant" });
            await new Promise(requestAnimationFrame);
        }
    });
    await expect.poll(() => pictured(face(page, 10))).toBe(true);
    await page.waitForTimeout(4000);
    const asked = photosOf(servers).slice(before).map(({ id }) => id);
    expect(asked.sort()).toEqual([10, 11, 12].map(index => creator(index)).sort());
});

test("thirty posts cost one photo for each creator", async ({ page, browserName }) => {
    test.setTimeout(120_000);
    await open(page, browserName, { posts: 40, creators: 24 });
    const missing = [];
    for (let index = 0; index < 30; index++) {
        await swipeTo(page, index);
        await page.waitForTimeout(500);
        // Six minutes pass on the way, as they do for a person who watches.
        if (index % 10 === 9) await passTime(page, servers, 6);
        // Two of them are classmates' with no photo.
        if (index !== 4 && index !== 13 && !await expect.poll(() => pictured(face(page, index)), { timeout: 2000 }).toBe(true).then(() => true, () => false)) missing.push(index);
    }
    const { sent } = servers.edge;
    const count = { missing, photos: photosOf(servers).length, checks: sent.filter(({ kind }) => kind === "check").length,
        refused: photosOf(servers).filter(({ status }) => status !== 200).length, creators: new Set(sent.map(({ id }) => id)).size, linkCalls: await linkCalls(page) };
    test.info().annotations.push({ type: "thirty posts", description: JSON.stringify(count) });
    console.log("30 posts:", JSON.stringify(count));
    expect(count.missing).toEqual([]);
    expect(count.refused).toBe(0);
    // One photo each, and at most the one check a browser sends before it.
    expect(count.photos).toBe(count.creators);
    expect(count.checks).toBeLessThanOrEqual(count.creators);
    // One call for every photo about to be needed, each time the links end.
    expect(count.linkCalls).toBeLessThanOrEqual(4);
});

test("a list asks once for all the photos it needs", async ({ page, browserName }) => {
    test.skip(BUNDLED, "The release bundle folds this module into the app.");
    await open(page, browserName);
    await see(page, 0);
    const before = servers.edge.sent.length;
    const calls = await page.evaluate(async () => {
        const { photoAnswered, photoPlace } = await import("/app/for-you/photos.js");
        const { photoMarkup } = await import("/app/for-you/view.js");
        const people = Array.from({ length: 6 }, (_, index) => window.photos.sign({ id: `b1000000-0000-4000-8000-00000000000${index}` }));
        window.photos.late += 6 * 60_000;
        const list = document.createElement("dialog");
        list.innerHTML = people.map(person => photoMarkup(person, 'class="fy-avatar fy-avatar-row"')).join("");
        let count = 0;
        photoPlace(list, async wanted => {
            count++;
            for (const person of people) photoAnswered(window.photos.sign(person));
            wanted.clear();
        }, new AbortController().signal);
        document.body.append(list);
        list.showModal();
        const done = () => [...list.querySelectorAll("img")].filter(image => image.naturalWidth).length === 6;
        for (let tries = 0; tries < 100 && !done(); tries++) await new Promise(resolve => setTimeout(resolve, 50));
        return { count, done: done() };
    });
    expect(calls.done).toBe(true);
    expect(calls.count).toBeLessThanOrEqual(2);
    expect(servers.edge.sent.slice(before).filter(({ kind, id }) => kind === "photo" && id.startsWith("b1"))).toHaveLength(6);
});
