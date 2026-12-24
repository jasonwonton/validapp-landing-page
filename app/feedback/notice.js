// "We got back to you" and "Report update" (iOS FeedbackResponseNoticeView,
// FeedbackPromptManager.refreshTeamResponses): the team's replies this browser
// hasn't shown, newest first, one card at a time. Loaded on demand.

import { uiIcon } from "../ui-icons-more.js";
import { ensureStylesheet, escapeHTML, shortDate } from "./index.js";
import { markRepliesSeen, seenReplies } from "./seen.js";

const CHECK_EVERY = 60 * 60 * 1000;
// A browser that never checked shows only fresh replies: older ones were
// answered long ago, on another phone or in the Feedback sheet.
const FIRST_CHECK_DAYS = 7;

let checking = false;

/** The unseen replies, a card for each note they answer. */
export function unseenNotices(feedback, seen, { firstCheck = false, now = Date.now() } = {}) {
    const latest = (notice) => new Date(notice.responses.at(-1).created_at).getTime() || 0;
    return (Array.isArray(feedback) ? feedback : [])
        .map((item) => ({ ...item, responses: (Array.isArray(item.responses) ? item.responses : [])
            .filter((reply) => reply?.id && !seen.has(String(reply.id)))
            .sort((a, b) => new Date(a.created_at) - new Date(b.created_at)) }))
        .filter((item) => item.responses.length && (!firstCheck || now - latest(item) < FIRST_CHECK_DAYS * 86_400_000))
        .sort((a, b) => latest(b) - latest(a));
}

function markup(notice) {
    const report = notice.notice_type === "question_report_moderation";
    const original = { profile: "Reported profile", question: "Reported question" }[notice.report_subject_type] || "Your feedback";
    return `<header><i>${uiIcon(report ? "shield-check" : "message-fill")}</i><h2 id="feedbackNoticeTitle">${report ? "Report update" : "We got back to you"}</h2></header>
        <div class="feedback-notice-scroll">
            <div class="feedback-notice-original"><small>${original}</small><p>${escapeHTML(notice.feedback_text)}</p></div>
            ${notice.responses.map((reply) => `<div class="feedback-notice-reply"><header><strong>${uiIcon("seal-check")}${report ? "Valid safety team" : "Valid team"}</strong><time datetime="${escapeHTML(reply.created_at)}">${escapeHTML(shortDate(reply.created_at))}</time></header><p>${escapeHTML(reply.response_text)}</p></div>`).join("")}
        </div>
        <footer><button type="button" class="primary-button" aria-description="Marks this response as read">Got it</button></footer>`;
}

function show(notice, { userId, current }) {
    return new Promise((resolve) => {
        const dialog = document.createElement("dialog");
        dialog.className = "ui-sheet feedback-notice";
        dialog.setAttribute("aria-labelledby", "feedbackNoticeTitle");
        dialog.innerHTML = markup(notice);
        // Read once it was on screen and closed, by Got it or Back.
        dialog.querySelector("footer button").onclick = () => dialog.close();
        const signedOut = () => dialog.close();
        addEventListener("valid:signed-out", signedOut);
        dialog.addEventListener("close", () => {
            removeEventListener("valid:signed-out", signedOut);
            dialog.remove();
            if (current()) markRepliesSeen(userId, notice.responses.map((reply) => reply.id));
            resolve();
        }, { once: true });
        document.body.append(dialog);
        dialog.showModal();
    });
}

/** At launch and on each return to the app, at most once an hour. */
export async function checkReplies({ api, current, busy }) {
    const userId = api.user?.id;
    if (checking || !userId || !current()) return;
    const { ids, checkedAt } = seenReplies(userId);
    if (checkedAt && Math.abs(Date.now() - checkedAt) < CHECK_EVERY) return;
    checking = true;
    try {
        const answer = await api.getFeedbackHistory();
        if (!current()) return;
        const notices = unseenNotices(answer?.feedback, ids, { firstCheck: !checkedAt });
        if (notices.length) await ensureStylesheet();
        for (const notice of notices) {
            // Never over another sheet or screen: what is left waits for the next check.
            for (let wait = 0; busy() && wait < 60; wait++) await new Promise((resolve) => setTimeout(resolve, 2_000));
            if (!current() || busy()) return;
            await show(notice, { userId, current });
        }
        // All of them, so a reply too old for the first check stays quiet.
        const all = (answer?.feedback || []).flatMap((item) => (item.responses || []).map((reply) => reply.id));
        if (current()) markRepliesSeen(userId, all, { checked: true });
    } catch { /* asked again on the next return */ } finally { checking = false; }
}
