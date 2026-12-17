import { expect, test } from "@playwright/test";

// Report details leave the URL once the server says it reads them from the
// body (/config report_details_in_body, six7 #2408); until then the old
// query, unchanged. Never a retry, so a report is never filed twice.
const SECRET = "he keeps texting me at night";

async function mockServer(page, { bodyCapable }) {
    const seen = [];
    await page.route("**/api/v1/config", (route) => route.fulfill({ json: bodyCapable === null ? {} : { report_details_in_body: bodyCapable } }));
    await page.route(/\/api\/v1\/users\/[^/]+\/(reports\/users|questions\/\d+\/report-question)/, async (route) => {
        const request = route.request();
        seen.push({ url: request.url(), body: request.postData() });
        await route.fulfill({ json: { message: "ok" } });
    });
    return seen;
}

async function report(page, config) {
    return page.evaluate(async ({ secret, config }) => {
        const { ValidAPI } = await import("/app/api.js");
        const api = new ValidAPI();
        if (config !== "skip") await api.getConfig();
        await api.reportUser("viewer-1", "person-2", { reason: secret, category: "harassment", photoId: "00000000-0000-4000-8000-0000000000aa" });
        await api.reportQuestion("viewer-1", 42, { reason: secret, category: "hate" });
        return true;
    }, { secret: SECRET, config });
}

test("a server that reads the body gets the details there and nothing personal in any URL", async ({ page }) => {
    await page.goto("/app/?signin=1");
    const seen = await mockServer(page, { bodyCapable: true });
    await report(page);
    expect(seen).toHaveLength(2);
    for (const call of seen) {
        expect(call.url).not.toContain("reason");
        expect(decodeURIComponent(call.url)).not.toContain(SECRET);
        expect(new URL(call.url).search).toBe("");
    }
    expect(JSON.parse(seen[0].body)).toEqual({ reason: SECRET, category: "harassment", photo_id: "00000000-0000-4000-8000-0000000000aa" });
    expect(JSON.parse(seen[1].body)).toEqual({ reason: SECRET, category: "hate" });
});

test("an older server (no capability, or false) gets exactly the old query, once", async ({ page }) => {
    await page.goto("/app/?signin=1");
    for (const bodyCapable of [null, false]) {
        const seen = await mockServer(page, { bodyCapable });
        await report(page);
        expect(seen).toHaveLength(2);
        const user = new URL(seen[0].url).searchParams;
        expect([user.get("reason"), user.get("category"), user.get("photo_id")]).toEqual([SECRET, "harassment", "00000000-0000-4000-8000-0000000000aa"]);
        expect(seen[0].body).toBeNull();
        expect(new URL(seen[1].url).searchParams.get("category")).toBe("hate");
        await page.unrouteAll();
    }
});

test("a config that changes during a session switches the next report (rollout and rollback)", async ({ page }) => {
    await page.goto("/app/?signin=1");
    let capable = false;
    const seen = [];
    await page.route("**/api/v1/config", (route) => route.fulfill({ json: { report_details_in_body: capable } }));
    await page.route(/\/reports\/users\//, async (route) => { seen.push(route.request().url()); await route.fulfill({ json: {} }); });
    const send = () => page.evaluate(async (secret) => {
        const { ValidAPI } = await import("/app/api.js");
        window.__api ||= new ValidAPI();
        await window.__api.getConfig();
        await window.__api.reportUser("viewer-1", "person-2", { reason: secret });
    }, SECRET);
    await send();
    capable = true;
    await send();
    capable = false;
    await send();
    expect(seen.map((url) => new URL(url).searchParams.has("reason"))).toEqual([true, false, true]);
});
