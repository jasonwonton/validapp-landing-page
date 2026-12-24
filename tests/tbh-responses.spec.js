import { expect, test } from "@playwright/test";
import { modulePath } from "./fixtures/app-modules.js";

const request = (page, n) => page.locator('[data-tbh-request="tbh-request-' + n + '"]');
const composer = page => page.locator("#tbhComposerDialog");
const text = page => page.locator("#tbhResponseText");
const send = page => page.locator("#sendTbhResponse");
const response = "You always look out for people at practice.";

async function inbox(page, theme = "light", count = 2) {
    await page.setViewportSize(theme === "light" ? { width: 320, height: 568 } : { width: 390, height: 844 });
    await page.emulateMedia({ colorScheme: theme, reducedMotion: "reduce" });
    await page.goto("/app/?demo=1&signin=1&recap=off&tab=feed");
    await page.evaluate(async ({ path, count }) => {
        const { DemoAPI } = await import(path);
        const api = DemoAPI.prototype;
        const pending = api.getPendingTbhRequests;
        window.cursors = [];
        api.getPendingTbhRequests = async function (...args) {
            if (!window.fixture) {
                window.fixture = this;
                this.tbhPending.push({ ...this.tbhPending[0], id: "tbh-request-2", requester_user_id: "classmate-2", requester_first_name: "Noah" });
                for (let i = 3; i <= count; ++i) this.tbhPending.push({ ...this.tbhPending[0],
                    id: "tbh-request-" + i, requester_user_id: "classmate-" + i, requester_first_name: "Peer " + i });
            }
            const result = await pending.apply(this, args);
            const offset = Number(args[1] || 0);
            if (args[1]) window.cursors.push(args[1]);
            return { ...result, items: result.items.slice(offset, offset + 20),
                next_cursor: offset + 20 < result.items.length ? String(offset + 20) : null };
        };
        window.sends = [];
        window.reads = 0;
        const overview = api.getTbhOverview;
        api.getTbhOverview = function (...args) { window.reads++; return overview.apply(this, args); };
        const respond = api.respondToTbhRequest;
        api.respondToTbhRequest = async function (...args) {
            window.sends.push(args);
            if (window.sends.length === 1) await new Promise((resolve, reject) => {
                window.finish = ok => ok ? resolve() : reject(new Error("Offline"));
            });
            return respond.apply(this, args);
        };
    }, { path: modulePath("demo-api.js"), count });
    await page.getByRole("button", { name: /^sign in$/i }).click();
    await expect(request(page, 2)).toBeVisible();
}

async function sendFirst(page) {
    await request(page, 1).click();
    await text(page).fill(response);
    await send(page).click();
    await page.waitForFunction(() => !!window.finish);
}
async function finish(page, ok) {
    await page.evaluate(async ok => {
        window.finish(ok);
        await new Promise(requestAnimationFrame);
    }, ok);
}

test("a pending reply cannot be submitted twice and a failed retry keeps its original key", async ({ page }) => {
    await inbox(page);
    await sendFirst(page);
    await expect(text(page)).not.toBeEditable();
    await expect(composer(page).getByRole("button", { name: "Your vibe is…" })).toBeDisabled();
    await text(page).evaluate(field => field.dispatchEvent(new Event("input")));
    await expect(send(page)).toBeDisabled({ timeout: 650 });
    await page.locator("#tbhComposerForm").evaluate(form => form.requestSubmit());
    expect(await page.evaluate(() => window.sends.length)).toBe(1);
    await finish(page, false);
    await expect(send(page)).toHaveText("Send TBH");
    await expect(text(page)).toHaveValue(response);
    await send(page).click();
    await expect(composer(page)).toBeHidden();
    const sends = await page.evaluate(() => window.sends);
    expect(sends).toHaveLength(2);
    expect(sends[0][3]).toBeTruthy();
    expect(sends[1]).toEqual(sends[0]);
});

for (const [theme, ok] of [["light", true], ["dark", false]]) test("a late reply cannot change a newer composer in " + theme, async ({ page }, info) => {
    await inbox(page, theme);
    await sendFirst(page);
    await page.goBack();
    await request(page, 2).click();
    await text(page).fill("You're always there for your teammates.");
    await finish(page, ok);
    await expect(composer(page)).toBeVisible({ timeout: 700 });
    await expect(composer(page)).toContainText("TBH for Noah");
    await expect(text(page)).toHaveValue("You're always there for your teammates.");
    await expect(page.locator("#tbhComposerStatus")).toBeEmpty({ timeout: 700 });
    await expect(send(page)).toHaveText("Send TBH");
    await expect(send(page)).toBeEnabled();
    await page.screenshot({ path: info.outputPath("tbh-responses-" + theme + ".png"), scale: "css", animations: "disabled" });
    await composer(page).getByRole("button", { name: "Close" }).click();
    await expect(request(page, 1)).toHaveCount(ok ? 0 : 1);
});

test("the next request starts with a clean send button after success", async ({ page }) => {
    await inbox(page);
    await sendFirst(page);
    await finish(page, true);
    await expect(composer(page)).toBeHidden();
    await request(page, 2).click();
    await expect(send(page)).toHaveText("Send TBH", { timeout: 650 });
    await expect(send(page)).toBeDisabled();
});

const menuRow = (page, value) => page.locator(`dialog.safety-action-sheet [data-sheet-action="${value}"]`);
async function openMenu(page, n) {
    await request(page, n).locator("..").locator("[data-tbh-menu]").click();
    await expect(menuRow(page, "dismiss")).toBeVisible();
}
async function remove(page, n, suppress = false) {
    await openMenu(page, n);
    if (n === 1) {
        await page.screenshot({ path: test.info().outputPath("tbh-responses-menu-" + (suppress ? "dark" : "light") + ".png"), scale: "css", animations: "disabled" });
    }
    await menuRow(page, suppress ? "suppress" : "dismiss").click();
    await expect(request(page, n)).toHaveCount(0);
}
for (const method of ["dismissTbhRequest", "suppressTbhRequester"]) test(method + " failure cannot restore another dismissed request", async ({ page }) => {
    await inbox(page, method === "suppressTbhRequester" ? "dark" : "light");
    await page.evaluate(name => {
        const api = window.fixture, original = api[name];
        api[name] = () => new Promise((_, reject) => {
            api[name] = original;
            window.finish = () => reject(new Error("Offline"));
        });
    }, method);
    await remove(page, 1, method === "suppressTbhRequester");
    await remove(page, 2);
    await finish(page, false);
    await expect(request(page, 1)).toHaveCount(1);
    await expect(request(page, 2)).toHaveCount(0, { timeout: 650 });
});

test("reopening the same request while sending keeps a single pending reply", async ({ page }) => {
    await inbox(page);
    await sendFirst(page);
    await page.goBack();
    await request(page, 1).click();
    await expect(text(page)).toHaveValue(response, { timeout: 650 });
    await expect(send(page)).toBeDisabled();
    await expect(send(page)).toHaveText("Sending…");
    await finish(page, false);
    await expect(send(page)).toBeEnabled();
    await send(page).click();
    await expect(composer(page)).toBeHidden();
    const sends = await page.evaluate(() => window.sends);
    expect(sends[1]).toEqual(sends[0]);
});

for (const ok of [true, false]) test("session expiry clears a pending reply and ignores a late " + (ok ? "send" : "error"), async ({ page }) => {
    await inbox(page);
    await sendFirst(page);
    const before = await page.evaluate(() => window.reads);
    await page.evaluate(() => window.dispatchEvent(new Event("valid:session-expired")));
    await finish(page, ok);
    await expect(composer(page)).toHaveClass(/hidden/, { timeout: 700 });
    await expect(page.locator("#tbhComposerHeading")).toBeEmpty({ timeout: 700 });
    await expect(text(page)).toHaveValue("");
    await expect(page.locator("#tbhComposerStatus")).toBeEmpty();
    await expect(page.locator("#toast")).not.toContainText("TBH sent");
    expect(await page.evaluate(() => window.reads)).toBe(before);
});

for (const ok of [true, false]) test("browser Forward after a background " + (ok ? "success skips the sent reply" : "failure keeps retry available"), async ({ page }) => {
    await inbox(page);
    await sendFirst(page);
    await page.goBack();
    await expect(composer(page)).toBeHidden();
    await finish(page, ok);
    await page.goForward();
    if (ok) {
        await expect(composer(page)).toBeHidden({ timeout: 750 });
        await expect(request(page, 1)).toHaveCount(0);
    } else {
        await expect(composer(page)).toBeVisible();
        await expect(send(page)).toHaveText("Send TBH", { timeout: 750 });
        await expect(send(page)).toBeEnabled();
        await expect(text(page)).toHaveValue(response);
    }
});

test("a late failed dismissal does not touch the next session", async ({ page }) => {
    await inbox(page);
    await page.evaluate(() => {
        window.fixture.dismissTbhRequest = () => new Promise((_, reject) => {
            window.finish = () => reject(new Error("Offline"));
        });
    });
    await remove(page, 2);
    const before = await page.evaluate(() => window.reads);
    await page.evaluate(() => window.dispatchEvent(new Event("valid:session-expired")));
    await finish(page, false);
    await expect(request(page, 2)).toHaveCount(0);
    await expect(page.locator("#toast")).not.toContainText("dismiss");
    expect(await page.evaluate(() => window.reads)).toBe(before);
});

test("a delayed recovery cannot fall back to reads from another session", async ({ page }) => {
    await inbox(page);
    await page.evaluate(() => {
        const api = window.fixture;
        window.fallbacks = 0;
        api.dismissTbhRequest = () => new Promise((_, reject) => {
            window.rejectDismiss = () => reject(new Error("Lost response"));
        });
        api.getTbhOverview = () => new Promise((_, reject) => {
            window.finish = () => reject(new Error("Offline"));
        });
        api.getPendingTbhRequests = async () => { window.fallbacks++; return { items: [] }; };
    });
    await remove(page, 2);
    await page.evaluate(() => window.rejectDismiss());
    await page.waitForFunction(() => !!window.finish);
    await page.evaluate(() => window.dispatchEvent(new Event("valid:session-expired")));
    await finish(page, false);
    expect(await page.evaluate(() => window.fallbacks)).toBe(0);
});

test("a lost dismissal acknowledgement reconciles with the latest server list", async ({ page }) => {
    await inbox(page);
    await page.evaluate(() => {
        const api = window.fixture, dismiss = api.dismissTbhRequest;
        api.dismissTbhRequest = async (...args) => {
            await dismiss.apply(api, args);
            await new Promise((_, reject) => { window.finish = () => reject(new Error("Lost response")); });
        };
    });
    await remove(page, 2);
    const before = await page.evaluate(() => window.reads);
    await finish(page, false);
    await expect.poll(() => page.evaluate(() => window.reads)).toBeGreaterThan(before);
    await expect(request(page, 2)).toHaveCount(0);
    await expect(request(page, 1)).toHaveCount(1);
});

for (const theme of ["light", "dark"]) test("TBH preservation keeps a later page composer sendable after the previous reply in " + theme, async ({ page }, info) => {
    await inbox(page, theme, 25);
    await sendFirst(page);
    await page.goBack();
    await page.locator("[data-give-tbh]").click();
    const sheet = page.locator("#giveTbhDialog");
    await sheet.getByRole("button", { name: "Show more requests" }).click();
    await sheet.locator('[data-give-tbh-request="tbh-request-25"]').click();
    const body = "You made our first practice so much fun.";
    await text(page).fill(body);
    const reads = await page.evaluate(() => window.reads);
    await finish(page, true);
    await expect(composer(page)).toContainText("TBH for Peer 25");
    await expect(text(page)).toHaveValue(body);
    await page.screenshot({ path: info.outputPath("tbh-preserve-" + theme + ".png"), animations: "disabled", scale: "css" });
    await send(page).click();
    await expect.poll(() => page.evaluate(() => window.sends.length), { timeout: 1200 }).toBe(2);
    expect(await page.evaluate(() => window.sends[1].slice(1, 3))).toEqual(["tbh-request-25", body]);
    await expect(composer(page)).toBeHidden();
    expect(await page.evaluate(() => window.reads)).toBe(reads);
    await expect(request(page, 25)).toHaveCount(0);
    await expect(request(page, 24)).toHaveCount(1);
});

test("TBH preservation continues at the right offset after replying then dismissing during a slow overview", async ({ page }) => {
    await inbox(page, "dark", 25);
    await sendFirst(page);
    await page.evaluate(() => {
        const api = window.fixture, overview = api.getTbhOverview;
        api.getTbhOverview = async (...args) => {
            const snapshot = await overview.apply(api, args);
            await new Promise(resolve => { window.releaseOverview = resolve; });
            return snapshot;
        };
    });
    await finish(page, true);
    await expect(composer(page)).toBeHidden();
    await remove(page, 2);
    await page.evaluate(() => window.releaseOverview?.());
    await page.locator("[data-give-tbh]").click();
    const sheet = page.locator("#giveTbhDialog");
    const more = sheet.getByRole("button", { name: "Show more requests" });
    await expect(more).toBeEnabled({ timeout: 1200 });
    await more.click();
    await expect(sheet.locator('[data-give-tbh-request="tbh-request-21"]')).toHaveCount(1);
    await expect(sheet.locator("[data-give-tbh-request]")).toHaveCount(23);
    expect(await page.evaluate(() => window.cursors)).toEqual(["18"]);
});

test("TBH preservation removes a revoked later request and keeps other replies available", async ({ page }) => {
    await inbox(page, "light", 25);
    await page.locator("[data-give-tbh]").click();
    const sheet = page.locator("#giveTbhDialog");
    await sheet.getByRole("button", { name: "Show more requests" }).click();
    await sheet.locator('[data-give-tbh-request="tbh-request-25"]').click();
    await page.evaluate(() => {
        window.fixture.respondToTbhRequest = async () => {
            throw Object.assign(new Error("Unavailable"), { status: 404, detail: { code: "tbh_request_unavailable" } });
        };
    });
    await text(page).fill(response);
    await send(page).click();
    await expect(composer(page)).toBeHidden({ timeout: 1200 });
    await expect(request(page, 25)).toHaveCount(0);
    await expect(request(page, 24)).toHaveCount(1);
});

test("TBH preservation keeps a pending send from racing a dismissal of the same request", async ({ page }) => {
    await inbox(page, "dark", 25);
    await page.evaluate(() => {
        window.dismissals = 0;
        window.fixture.dismissTbhRequest = async () => { window.dismissals++; };
    });
    await sendFirst(page);
    await page.goBack();
    await openMenu(page, 1);
    await menuRow(page, "dismiss").click();
    expect(await page.evaluate(() => window.dismissals)).toBe(0);
    await finish(page, true);
    await expect(request(page, 1)).toHaveCount(0);
});

test("TBH preservation a late revoked open cannot close another composer", async ({ page }) => {
    await inbox(page, "dark", 25);
    await page.evaluate(() => {
        window.fixture.openTbhRequest = async (_, id) => {
            if (id === "tbh-request-1") await new Promise((_, reject) => {
                window.revokeOpen = () => reject(Object.assign(new Error("Unavailable"), {
                    status: 404, detail: { code: "tbh_request_unavailable" },
                }));
            });
        };
    });
    await request(page, 1).click();
    await expect(composer(page)).toBeVisible();
    await page.goBack();
    await request(page, 2).click();
    await text(page).fill(response);
    await page.evaluate(() => window.revokeOpen());
    await expect(request(page, 1)).toHaveCount(0);
    await expect(composer(page)).toContainText("TBH for Noah");
    await expect(text(page)).toHaveValue(response);
    await expect(send(page)).toBeEnabled();
});

test("TBH preservation a confirmed unavailable dismissal does not restore an old request", async ({ page }) => {
    await inbox(page, "dark", 25);
    await page.evaluate(() => {
        window.fixture.dismissTbhRequest = async () => {
            throw Object.assign(new Error("Unavailable"), { status: 404, detail: { code: "tbh_request_unavailable" } });
        };
    });
    await remove(page, 2);
    await expect(request(page, 2)).toHaveCount(0);
    await expect(request(page, 1)).toHaveCount(1);
});

for (const changedSort of [false, true]) test("TBH school refresh after a late reply " + (changedSort ? "respects newer sorting" : "updates visible rows only"), async ({ page }) => {
    await inbox(page, "dark", 25);
    await sendFirst(page);
    await page.goBack();
    await page.locator('[data-feed="school"]').click();
    await expect(page.locator(".tbh-school").first()).toBeVisible();
    const before = await page.evaluate(() => {
        window.schoolReads = [];
        const api = window.fixture;
        api.getTbhSchoolFeed = async (uid, sort) => {
            window.schoolReads.push([uid, sort]);
            if (sort === "recent") await new Promise(resolve => { window.resumeSchool = resolve; });
            return { items: [{ ...api.tbhSchool[0], id: sort + "-new", created_at: new Date().toISOString() }] };
        };
        return window.reads;
    });
    await finish(page, true);
    await expect.poll(() => page.evaluate(() => window.schoolReads), { timeout: 1200 }).toEqual([["demo-user", "recent"]]);
    expect(await page.evaluate(() => window.reads)).toBe(before);
    if (changedSort) {
        await page.locator('[data-school-sort="hottest"]').click();
        await expect(page.locator('[data-tbh-detail="school:hottest-new"]')).toBeVisible();
    }
    await page.evaluate(async () => { window.resumeSchool(); await new Promise(requestAnimationFrame); });
    await expect(page.locator('[data-tbh-detail="school:recent-new"]')).toHaveCount(changedSort ? 0 : 1);
    if (changedSort) await expect(page.locator('[data-tbh-detail="school:hottest-new"]')).toBeVisible();
});

// The create endpoint returns the inbox model before the activity join. Only
// shared detail can give the sender the matching sent model without paging.
async function sendWithoutActivity(page, theme = "dark") {
    await inbox(page, theme, 25);
    await page.evaluate(() => {
        const api = window.fixture, submit = api.respondToTbhRequest;
        window.detailReads = [];
        api.respondToTbhRequest = async (...args) => {
            const request = api.tbhPending.find(item => item.id === args[1]);
            const row = await submit.apply(api, args);
            window.sentDetail = {
                id: row.id, request_id: args[1], body: row.body, prompt_key: row.prompt_key, created_at: row.created_at,
                subject_user_id: request.requester_user_id, subject_first_name: request.requester_first_name,
                subject_last_name: request.requester_last_name, activity_id: "sent-activity", can_react: true,
                reaction_count: 2, comment_count: 3,
            };
            return { ...row, request_id: args[1], activity_id: null, can_react: false, comment_count: 0 };
        };
        api.getSharedTbhDetail = async (uid, id) => {
            window.detailReads.push([uid, id]);
            return new Promise(resolve => { window.releaseSent = patch => resolve({ viewer_context: "sent", sent: sentDetail, ...patch }); });
        };
    });
    await sendFirst(page);
    await finish(page, true);
    await expect(composer(page)).toBeHidden();
    const id = await page.evaluate(() => window.sentDetail.id);
    const row = page.locator('[data-tbh-detail="sent:' + id + '"]');
    await expect(row).toContainText(response);
    await expect.poll(() => page.evaluate(() => window.detailReads), { timeout: 850 }).toEqual([["demo-user", id]]);
    return row;
}

for (const theme of ["light", "dark"]) test("sent TBH hydration restores the activity in its open detail and retained row in " + theme, async ({ page }, info) => {
    const row = await sendWithoutActivity(page, theme);
    await row.click({ timeout: 2000 });
    const detail = page.locator("#tbhDetailDialog");
    await expect(detail).toBeVisible();
    await expect(detail.getByRole("button", { name: "Send TBH" })).toBeDisabled();
    await page.evaluate(() => window.releaseSent());
    const reaction = '[data-reaction-picker="activity:sent-activity"]';
    await expect(detail.locator(reaction)).toBeEnabled();
    await expect(row.locator(reaction)).toBeEnabled();
    await expect(detail.locator('[data-comments-target="activity:sent-activity"]')).toHaveAccessibleName("Open 3 comments");
    await expect(detail.locator('[data-send-content="activity:sent-activity"]')).toBeEnabled();
    await expect(page.locator("#toast.visible")).toHaveCount(0);
    await page.screenshot({ path: info.outputPath("tbh-sent-detail-" + theme + ".png"), animations: "disabled", scale: "css" });
});

test("sent TBH hydration leaves the next composer and its draft intact", async ({ page }) => {
    const row = await sendWithoutActivity(page);
    await request(page, 2).click();
    await text(page).fill("Practice is better when you're here.");
    await page.evaluate(() => window.releaseSent());
    await expect(row.locator('[data-reaction-picker="activity:sent-activity"]')).toBeEnabled();
    await expect(text(page)).toHaveValue("Practice is better when you're here.");
    await expect(send(page)).toBeEnabled();
    await expect(page.locator("#tbhDetailDialog")).toBeHidden();
});

for (const mismatch of ["viewer", "subject", "response", "request", "session"]) test("sent TBH hydration rejects mismatched " + mismatch, async ({ page }) => {
    await sendWithoutActivity(page);
    await page.evaluate(async mismatch => {
        if (mismatch === "session") window.dispatchEvent(new CustomEvent("valid:session-expired"));
        if (mismatch === "subject") window.sentDetail.subject_user_id = "someone-else";
        if (mismatch === "response") window.sentDetail.id = "wrong-id";
        if (mismatch === "request") window.sentDetail.request_id = "wrong-request";
        window.releaseSent(mismatch === "viewer" ? { viewer_context: "school" } : {});
        await new Promise(requestAnimationFrame);
    }, mismatch);
    await expect(page.locator('[data-reaction-control="activity:sent-activity"]')).toHaveCount(0);
});
