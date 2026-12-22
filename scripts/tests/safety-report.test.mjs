import assert from "node:assert/strict";
import test from "node:test";

// Report categories (iOS Models/ReportCategory.swift; server app/utils/report_categories.py)
// and what each report request carries. api.js runs here against a stub fetch.
import {
    ASK_REPORT_REASONS, CATEGORIES_FOR, COMMENT_REPORT_REASONS, REPORT_CATEGORIES,
    chatReportBody, offersPhoto, reportQuery, reportSubmission, requiredReason, userReportConfiguration,
} from "../../app/safety/report-model.js";

globalThis.window = { location: { origin: "http://127.0.0.1:4173", hostname: "127.0.0.1" }, addEventListener() {}, dispatchEvent() {} };
globalThis.document = { querySelector: () => null };
globalThis.localStorage = { getItem: () => null, setItem() {}, removeItem() {} };
const calls = [];
globalThis.fetch = async (url, init = {}) => {
    calls.push({ url: new URL(url), method: init.method, body: init.body });
    return new Response("{}", { status: 200, headers: { "content-type": "application/json" } });
};
const { ValidAPI } = await import("../../app/api.js");
const api = new ValidAPI();
api.token = "token";
const last = () => calls.at(-1);

test("the eight server keys, labels and per-surface order match iOS", () => {
    assert.deepEqual(Object.keys(REPORT_CATEGORIES), ["harassment", "threat", "self_harm", "sexual", "hate", "impersonation", "spam", "other"]);
    assert.deepEqual(Object.values(REPORT_CATEGORIES).map((category) => category.title), [
        "Bullying or harassment", "Threats or feeling unsafe", "Self-harm or suicide", "Nudity or sexual content",
        "Hate speech or slurs", "Pretending to be someone", "Spam or scam", "Something else",
    ]);
    assert.deepEqual(CATEGORIES_FOR.user, ["harassment", "threat", "self_harm", "sexual", "hate", "impersonation", "spam", "other"]);
    assert.deepEqual(CATEGORIES_FOR.chat, ["harassment", "threat", "self_harm", "sexual", "hate", "spam", "other"]);
    assert.deepEqual(CATEGORIES_FOR.question, ["harassment", "sexual", "hate", "threat", "self_harm", "spam", "other"]);
    assert.equal(userReportConfiguration("Maya").submitTitle, "Report & Block");
});

test("no photo for sexual content, and only where the surface and the server allow one", () => {
    assert.equal(reportSubmission("sexual", "x", new Uint8Array(1)).photo, null);
    assert.ok(reportSubmission("threat", "", new Uint8Array(1)).photo);
    const user = userReportConfiguration("Maya");
    assert.equal(offersPhoto(user, "harassment", true), true);
    assert.equal(offersPhoto(user, "sexual", true), false);
    assert.equal(offersPhoto(user, "harassment", false), false);
    assert.equal(offersPhoto({ ...user, allowsPhoto: false }, "harassment", true), false);
    assert.throws(() => reportSubmission("inappropriate"));
});

test("a chat report's reason is the details (3+ characters) or the category's title", () => {
    assert.equal(requiredReason(reportSubmission("spam", "  ")), "Spam or scam");
    assert.equal(requiredReason(reportSubmission("spam", "ok")), "Spam or scam");
    assert.equal(requiredReason(reportSubmission("threat", " they said they'd hurt me ")), "they said they'd hurt me");
    assert.deepEqual(chatReportBody({ reason: "Spam or scam", category: "spam" }), { reason: "Spam or scam", category: "spam" });
});

test("every user category reaches reports/users, with the details and photo id", async () => {
    for (const category of CATEGORIES_FOR.user) {
        await api.reportUser("me", "them", { reason: "", category });
        assert.equal(last().url.pathname, "/api/v1/users/me/reports/users/them");
        assert.equal(last().method, "POST");
        assert.equal(last().url.searchParams.get("category"), category);
        assert.equal(last().url.searchParams.has("reason"), false, "no reason when nothing was typed");
    }
    await api.reportUser("me", "them", { reason: "keeps messaging me", category: "harassment", photoId: "photo-1" });
    assert.equal(last().url.searchParams.get("reason"), "keeps messaging me");
    assert.equal(last().url.searchParams.get("photo_id"), "photo-1");
});

test("every question category reaches report-question", async () => {
    for (const category of CATEGORIES_FOR.question) {
        await api.reportQuestion("me", 42, { reason: "mean", category });
        assert.equal(last().url.pathname, "/api/v1/users/me/questions/42/report-question");
        assert.equal(last().url.searchParams.get("category"), category);
        assert.equal(last().url.searchParams.get("reason"), "mean");
    }
    await api.reportQuestion("me", 42, "old reason only");
    assert.equal(last().url.searchParams.get("reason"), "old reason only");
    assert.equal(last().url.searchParams.has("category"), false);
});

test("every chat category reaches the chat report body", async () => {
    for (const category of CATEGORIES_FOR.chat) {
        const reason = requiredReason(reportSubmission(category));
        await api.reportChat("me", "chat-1", reason, { category, photoId: category === "sexual" ? undefined : "p" });
        assert.equal(last().url.pathname, "/api/v1/users/me/chats/chat-1/report");
        const body = JSON.parse(last().body);
        assert.equal(body.category, category);
        assert.equal(body.reason, REPORT_CATEGORIES[category].title);
        assert.ok(body.reason.length >= 3);
        assert.equal("photo_id" in body, category !== "sexual");
    }
});

test("a report photo is uploaded as multipart `photo`", async () => {
    await api.uploadReportPhoto("me", new Blob(["x"], { type: "image/jpeg" }));
    assert.equal(last().url.pathname, "/api/v1/users/me/report-photos");
    assert.ok(last().body instanceof FormData);
    assert.equal(last().body.get("photo").name, "report.jpg");
});

test("comment and Ask Me reasons are the server's keys", async () => {
    assert.deepEqual(COMMENT_REPORT_REASONS.map((reason) => reason.value), ["bullying", "hate", "violence", "self_harm", "nudity", "minor_safety", "spam", "other"]);
    for (const { value } of COMMENT_REPORT_REASONS) assert.ok(value.length <= 120);
    // app/models/ask_schemas.py AnonymousAskReportRequest
    assert.deepEqual(ASK_REPORT_REASONS.map((reason) => reason.value), ["harassment", "sexual_content", "threat", "personal_information", "spam", "other"]);
    for (const { value } of ASK_REPORT_REASONS) {
        await api.reportAnonymousQuestion("me", "q-1", value);
        assert.deepEqual(JSON.parse(last().body), { reason: value });
    }
    assert.equal(reportQuery({}).toString(), "");
});
