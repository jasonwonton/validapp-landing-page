import { createHash } from "node:crypto";
import { expect, test } from "@playwright/test";

// Contacts on the web through the real API client (app/api.js, not DemoAPI):
// every request is answered as the live server answers it. The shapes are its
// own (ContactResponse and ContactSettings, printed from the schema), with
// every field and null it sends. Made-up people, 555-01xx numbers.

test.use({ serviceWorkers: "block" });

const ME = "11111111-1111-4111-8111-111111111111";
const RILEY = "22222222-2222-4222-8222-222222222222";
const LIMIT = "Too many contacts uploaded today. Try again tomorrow.";
const READ_ONLY = "Your Valid account is read-only for breaking Valid's rules. You can still read. Questions? Email support@validapp.lol.";
const PAUSED = "Your parent paused your account.";
const ANY_NUMBER = /555\D{0,4}01\d\d/;

/** hash_phone_number: ten digits, salted. The web never computes one. */
const hash = (digits) => createHash("sha256").update(`test-salt${digits}`).digest("hex");
/** ContactResponse: POST fills hashed_phone_number, GET puts the hash in phone_number. */
const contact = (fields) => ({
    phone_number: "", hashed_phone_number: null, name: null, is_six7_user: false, user_id: null, profile_picture_url: null,
    school_id: null, school_name: null, visibility_boosts: [], recommendation_strength: 0, vote_count: 0, invite_suggested: false, ...fields,
});
const saved = (digits, name, fields) => contact({ phone_number: hash(digits), name, ...fields });
const RILEY_ROW = saved("4155550111", "Riley Demo", { is_six7_user: true, user_id: RILEY, school_id: 7, school_name: "Westview High School", recommendation_strength: 3, vote_count: 5 });

/** The contacts part of the server; `calls` keeps what the web sent. */
async function serve(page, account = {}) {
    const server = { rows: [], picked: new Set(), enabled: true, available: true, onValid: new Map([[hash("4155550111"), RILEY_ROW]]), refuse: [], calls: [], ...account };
    const settings = () => ({ web_contacts_enabled: server.enabled, contact_count: server.rows.length, picked_contact_count: server.rows.filter((row) => server.picked.has(row.phone_number)).length });
    // web_contacts.py: with the switch off a browser gets only its own picks, and nobody while it is off for everyone.
    const shown = () => (!server.available ? [] : server.rows.filter((row) => server.enabled || server.picked.has(row.phone_number)));
    await page.route("**/api/v1/**", async (route) => {
        const request = route.request(), url = new URL(request.url()), method = request.method();
        const path = url.pathname.replace(/^\/api\/v1/, "");
        const json = (body, status = 200, headers = {}) => route.fulfill({ status, contentType: "application/json", headers, body: JSON.stringify(body) });
        const mine = path.startsWith(`/users/${ME}/contact`);
        if (mine) server.calls.push({ method, path: path.slice(`/users/${ME}`.length), query: url.search, headers: request.headers(), body: request.postDataJSON() });
        if (path === "/auth/session") return json({ user: { id: ME } });
        if (path === "/auth/passkey/status") return json({ registered: true, credentialCount: 1 });
        if (path === "/config") return json({
            contacts_upload_disclosure_text: "🔒 Valid uploads your contacts to our servers to match you with friends. We will never spam your contacts.",
            contact_filter_rules: { version: 2, excluded_terms: ["venmo"], excluded_phrases: ["home phone"], excluded_regexes: ["^(?:home|family|someone|somebody|contact|classmate)$"] },
        });
        if (path === `/users/${ME}/profile`) return json({ user_id: ME, first_name: "Taylor", last_name: "Demo", username: "taylor_demo", school_id: 7, school_name: "Westview High School", grade: "Junior", aura_points: 10 });
        if (path === `/users/${ME}/classmates/status`) return json({ is_unlocked: true, lock_reasons: [], votes_cast: 0, required_votes: 0 });
        if (["blocks", "classmates", "feed"].some((name) => path === `/users/${ME}/${name}`)) return json([]);
        if (path === `/users/${ME}/chats`) return json({ items: [] });
        if (path === `/users/${ME}/stories`) return json({ authors: [], server_time: new Date().toISOString() });
        if (path === `/users/${ME}/contact-settings`) {
            if (!server.available) return json({ detail: "Not Found" }, 404);
            if (method === "PUT") {
                server.enabled = request.postDataJSON().web_contacts_enabled;
                if (!server.enabled) server.picked.clear();
            }
            return json(settings());
        }
        if (path === `/users/${ME}/contacts` && method === "GET") {
            const limit = Number(url.searchParams.get("limit")), offset = Number(url.searchParams.get("offset"));
            return json(shown().slice(offset, offset + limit));
        }
        if (path === `/users/${ME}/contacts` && method === "POST") {
            const refusal = server.refuse.shift();
            if (refusal) return json(refusal.body, refusal.status, refusal.headers);
            const answer = [];
            for (const { phone_number: phone, name } of request.postDataJSON()) {
                // Names its own longer list refuses are left out without a word.
                if (/^Zia\b/.test(name)) continue;
                const digits = phone.replace(/\D/g, "").replace(/^1(?=\d{10}$)/, "");
                // No area code starts with 0: echoed without a hash, and not stored.
                if (digits.startsWith("0")) { answer.push(contact({ phone_number: digits, name })); continue; }
                const row = server.onValid.get(hash(digits)) || saved(digits, name);
                if (!server.rows.some((item) => item.phone_number === row.phone_number)) server.rows.unshift(row);
                if (server.available) server.picked.add(row.phone_number);
                answer.push(contact({ phone_number: digits, hashed_phone_number: hash(digits), name }));
            }
            return json(answer, 202);
        }
        return json({ detail: "Not Found" }, 404);
    });
    server.sent = (method, path) => server.calls.filter((call) => call.method === method && call.path === path);
    return server;
}

async function openContacts(page) {
    await page.goto("/app/");
    await page.getByRole("button", { name: "Profile", exact: true }).click();
    await page.locator("#findContactsButton").click();
    const screen = page.getByRole("dialog", { name: "Contacts" });
    await expect(screen).toBeVisible();
    return screen;
}

/** Chrome's contact picker, answering with these people. */
async function picker(page, ...people) {
    await page.addInitScript((picked) => {
        Object.defineProperty(Navigator.prototype, "contacts", { configurable: true, get: () => ({ select: async () => picked }) });
    }, people.map(([name, ...tel]) => ({ name: [name], tel })));
}

async function choose(page, screen) {
    await screen.getByRole("button", { name: "Choose Friends" }).click();
    const sheet = page.locator("#contactsSheet");
    await expect(sheet).toContainText("Valid uploads your contacts to our servers");
    await sheet.getByRole("button", { name: "Choose Friends" }).click();
    return sheet;
}

const names = (place) => place.getByRole("listitem").locator("strong").allTextContents();

test("an upload: the server's rows, the numbers and names as it takes them, and no number kept anywhere", async ({ page }) => {
    const said = [], addresses = [];
    page.on("console", (message) => said.push(message.text()));
    page.on("request", (request) => addresses.push(request.url()));
    await picker(page, ["Riley Demo", "(415) 555-0111"], ["Casey Demo", "415.555.0112", "1 415 555 0113"], ["Robin Demo", "015-555-0114"],
        ["Zia Demo", "+1 415-555-0115"], ["Venmo Demo", "415-555-0116"], ["Sam Demo", "+44 7700 900123"]);
    const server = await serve(page);
    const screen = await openContacts(page);
    const sheet = await choose(page, screen);
    await expect(sheet.getByRole("heading", { name: "Friends on Valid (1)" })).toBeVisible();

    // Every number on a card is a row; the config's "venmo" and a number from abroad never leave.
    const [upload, ...again] = server.sent("POST", "/contacts");
    expect(again).toEqual([]);
    expect(upload.body).toEqual([
        { phone_number: "+14155550111", name: "Riley Demo" }, { phone_number: "+14155550112", name: "Casey Demo" }, { phone_number: "+14155550113", name: "Casey Demo" },
        { phone_number: "+10155550114", name: "Robin Demo" }, { phone_number: "+14155550115", name: "Zia Demo" },
    ]);
    expect(upload.headers["content-type"]).toBe("application/json");
    // How the server knows a browser, and marks these people as picked in one.
    expect(upload.headers["x-client-version"]).toMatch(/^web-v\d+$/);
    expect(upload.headers.authorization).toBeUndefined();

    // Not on Valid, no hash and left out of the answer are one list.
    expect(await names(sheet)).toEqual(["Riley Demo", "Casey Demo", "Robin Demo", "Zia Demo"]);
    await expect(sheet.getByRole("listitem").first()).toContainText("Westview High School");
    await expect(sheet.getByRole("listitem").first()).toContainText("3 mutuals · 5 votes");
    await expect(sheet.getByRole("button", { name: /^Invite / })).toHaveCount(3);
    expect(await sheet.innerHTML()).not.toMatch(ANY_NUMBER);
    await sheet.getByRole("button", { name: "Done" }).click();
    await expect(screen.getByRole("tab", { name: "On Valid (1)", exact: true })).toBeVisible();
    // The server keeps a row for each number, so Casey is here twice, as on the iPhone.
    await expect(screen.getByRole("tab", { name: "Not on Valid (2)" })).toBeVisible();

    const kept = await page.evaluate(async () => JSON.stringify([{ ...localStorage }, { ...sessionStorage }, document.cookie, location.href,
        (await indexedDB.databases()).map(({ name }) => name), document.documentElement.outerHTML]));
    for (const text of [kept, ...said, ...addresses]) expect(text).not.toMatch(ANY_NUMBER);
});

test("a list longer than a page is read to its end", async ({ page }) => {
    const people = Array.from({ length: 500 }, (_, index) => contact({ phone_number: hash(`row-${index}`), name: `Demo ${String.fromCharCode(97 + (index % 26))}${"x".repeat(1 + (index % 7))}`, visibility_boosts: [], recommendation_strength: index % 4 }));
    // Every field a person on Valid can carry.
    people[499] = { ...RILEY_ROW, visibility_boosts: [{ boost_id: "33333333-3333-4333-8333-333333333333", boost_type: "targeted", remaining_uses: 1, target_user_id: ME }] };
    const server = await serve(page, { rows: people });
    const screen = await openContacts(page);
    await expect(screen.getByRole("tab", { name: "Not on Valid (499)" })).toBeVisible();
    await expect(screen.getByRole("tab", { name: "On Valid (1)", exact: true })).toBeVisible();
    await expect(screen.getByRole("switch", { name: "Show all my contacts" })).toHaveAttribute("aria-checked", "true");
    // 500 is two full pages: only the empty third says it is the end.
    const pages = server.sent("GET", "/contacts").map((call) => call.query);
    expect(pages.slice(-3)).toEqual(["?limit=250&offset=0", "?limit=250&offset=250", "?limit=250&offset=500"]);
});

test("off lets everybody go, here and at the server, and stays off", async ({ page }) => {
    const server = await serve(page, { rows: [RILEY_ROW, saved("4155550112", "Casey Demo")], picked: new Set([hash("4155550112")]) });
    const screen = await openContacts(page);
    await expect(screen.getByRole("tab", { name: "Not on Valid (1)" })).toBeVisible();
    const toggle = screen.getByRole("switch", { name: "Show all my contacts" });
    await toggle.click();
    await page.getByRole("dialog", { name: "Turn this off?" }).getByRole("button", { name: "Turn off" }).click();
    await expect(toggle).toHaveAttribute("aria-checked", "false");
    await expect(screen.getByRole("tab")).toHaveCount(0);
    expect(server.sent("PUT", "/contact-settings").map((call) => call.body)).toEqual([{ web_contacts_enabled: false }]);
    expect(server.picked.size).toBe(0);
    // The account keeps its contacts; this browser gets none of them, also after a new start.
    expect(server.rows).toHaveLength(2);
    const later = await openContacts(page);
    await expect(later.getByRole("switch", { name: "Show all my contacts" })).toHaveAttribute("aria-checked", "false");
    await expect(later.getByRole("tab")).toHaveCount(0);
    expect(await page.evaluate(() => JSON.stringify({ ...localStorage }))).not.toContain(RILEY);
    // On again: everybody, and the picks stay forgotten.
    await later.getByRole("switch", { name: "Show all my contacts" }).click();
    await expect(later.getByRole("tab", { name: "On Valid (1)", exact: true })).toBeVisible();
    expect(server.sent("PUT", "/contact-settings").at(-1).body).toEqual({ web_contacts_enabled: true });
});

test("contacts on the web off for everyone: no switch, and picks are only people to invite", async ({ page }) => {
    await picker(page, ["Riley Demo", "415-555-0111"], ["Casey Demo", "415-555-0112"]);
    const server = await serve(page, { available: false });
    const screen = await openContacts(page);
    await expect(screen.getByRole("button", { name: "Choose Friends" })).toBeVisible();
    await expect(screen.getByRole("switch")).toHaveCount(0);
    const sheet = await choose(page, screen);
    await expect(sheet.getByRole("button", { name: /^Invite / })).toHaveCount(2);
    expect(await names(sheet)).toEqual(["Riley Demo", "Casey Demo"]);
    await expect(sheet.getByText("Your contacts didn't sync.")).toHaveCount(0);
    expect(server.sent("POST", "/contacts")).toHaveLength(1);
});

test("contacts on the web go off for everyone while the screen is open: the switch goes too", async ({ page }) => {
    const server = await serve(page, { rows: [RILEY_ROW, saved("4155550112", "Casey Demo")] });
    const screen = await openContacts(page);
    await expect(screen.getByRole("tab", { name: "On Valid (1)", exact: true })).toBeVisible();
    server.available = false;
    await screen.getByRole("switch", { name: "Show all my contacts" }).click();
    await page.getByRole("dialog", { name: "Turn this off?" }).getByRole("button", { name: "Turn off" }).click();
    await expect(screen.getByRole("switch")).toHaveCount(0);
    await expect(screen.getByRole("tab")).toHaveCount(0);
    await expect(screen.getByText("Couldn't save your change. Try again.")).toHaveCount(0);
});

test("a server error: one more try by itself, then Try again sends the same picks", async ({ page }) => {
    const broken = { status: 500, body: { detail: "Internal server error" } };
    await picker(page, ["Riley Demo", "415-555-0111"]);
    const server = await serve(page, { refuse: [broken, broken] });
    const sheet = await choose(page, await openContacts(page));
    await expect(sheet.getByText("Your contacts didn't sync. Check your connection and try again.")).toBeVisible();
    await expect(sheet).not.toContainText("Internal server error");
    expect(server.sent("POST", "/contacts")).toHaveLength(2);
    await sheet.getByRole("button", { name: "Try again" }).click();
    await expect(sheet.getByRole("heading", { name: "Friends on Valid (1)" })).toBeVisible();
    const bodies = server.sent("POST", "/contacts").map((call) => call.body);
    expect(bodies).toEqual(Array(3).fill([{ phone_number: "+14155550111", name: "Riley Demo" }]));
});

for (const [what, refusal, words, invites] of [
    // No Retry-After: the sentence is the only thing that says when.
    ["the daily limit", { status: 429, body: { detail: { code: "contacts_rate_limited", message: LIMIT } } }, LIMIT, 1],
    ["a read-only account", { status: 403, body: { detail: READ_ONLY }, headers: { "X-Valid-Account-Suspension": "read_only", "Cache-Control": "no-store" } }, READ_ONLY, 0],
    ["an account a parent paused", { status: 403, body: { detail: PAUSED } }, PAUSED, 0],
]) test(`${what}: the server's own sentence, asked once, with no Try again`, async ({ page }) => {
    await picker(page, ["Riley Demo", "415-555-0111"]);
    const server = await serve(page, { refuse: [refusal] });
    const sheet = await choose(page, await openContacts(page));
    await expect(sheet.getByText(words)).toBeVisible();
    await expect(sheet.getByRole("button", { name: "Try again" })).toHaveCount(0);
    await expect(sheet.getByRole("button", { name: "Invite Riley Demo" })).toHaveCount(invites);
    expect(server.sent("POST", "/contacts")).toHaveLength(1);
});
