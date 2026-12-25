// Safety flows shared by every surface, loaded on demand:
//   reportPerson    Report {name}: categories, details, optional photo; the server blocks them too
//   reportQuestion  a poll's or Play card's question, with categories
//   reportChat      Report {chat}, then the "Report submitted" leave offer stays with the caller
//   reportComment   the comment reasons (one tap)
// iOS: Views/Components/ReportFlowSheet.swift and the configurations named in report-model.js.

import {
    ASK_REPORT_COPY, ASK_REPORT_REASONS, COMMENT_REPORT_COPY, COMMENT_REPORT_REASONS,
    PLAY_QUESTION_REPORT_CONFIGURATION, QUESTION_REPORT_CONFIGURATION, REPORT_FLOW_COPY,
    chatReportConfiguration, requiredReason, userReportConfiguration,
} from "./report-model.js";
import { ensureSafetyStylesheet, openReportFlow } from "./report.js";
import { actionSheet } from "./action-sheet.js";

export { ensureSafetyStylesheet };
export { mountPollsOff } from "./polls-off.js";
export { showModerationNotice } from "./notice.js";
export { openPrivacy } from "./privacy.js";

const message = (userMessage, fallback) => (error) => (userMessage ? userMessage(error, fallback) : error?.message || fallback);

async function uploadPhoto(api, userId, photo, failure) {
    if (!photo) return undefined;
    try {
        const uploaded = await api.uploadReportPhoto(userId, photo);
        return uploaded?.photo_id;
    } catch (error) {
        throw Object.assign(new Error(failure), { cause: error });
    }
}

/**
 * Report {firstName}. Resolves true once sent (the server also blocked them).
 * @param {{ api: object, viewerId: string, reportedUserId: string, firstName: string, photosEnabled?: boolean, userMessage?: Function }} options
 */
export function reportPerson({ api, signal, onReported, viewerId, reportedUserId, firstName, photosEnabled = false, userMessage }) {
    return openReportFlow({
        api, signal,
        configuration: userReportConfiguration(firstName),
        photosEnabled,
        errorMessage: (error) => (error?.cause ? error.message : REPORT_FLOW_COPY.userReportFailed),
        send: async (submission, current) => {
            const photoId = await uploadPhoto(api, viewerId, submission.photo, REPORT_FLOW_COPY.photoUploadFailed);
            if (!current()) return;
            await api.reportUser(viewerId, reportedUserId, {
                reason: submission.details, category: submission.category, photoId,
            });
            // The call participant may disconnect and dismiss the sheet
            // while the report is in flight. The block still took effect.
            onReported?.();
        },
    });
}

/** A question from the feed (`surface: "feed"`) or a Play card (`"play"`). */
export function reportQuestion({ api, viewerId, questionId, surface = "feed", userMessage }) {
    return openReportFlow({
        api,
        configuration: surface === "play" ? PLAY_QUESTION_REPORT_CONFIGURATION : QUESTION_REPORT_CONFIGURATION,
        errorMessage: message(userMessage, "Could not report this question."),
        send: (submission) => api.reportQuestion(viewerId, questionId, {
            reason: submission.details, category: submission.category,
        }),
    });
}

/**
 * Report {chatName}. `submit(reason, { category, photoId })` sends it (the
 * caller checks the room is still open); resolves true once sent.
 */
export function reportChat({ api, viewerId, chatName, photosEnabled = false, submit, userMessage }) {
    return openReportFlow({
        api,
        configuration: chatReportConfiguration(chatName),
        photosEnabled,
        errorMessage: (error) => (error?.cause ? error.message : message(userMessage, "Could not submit the report. Try again.")(error)),
        send: async (submission, current) => {
            const photoId = await uploadPhoto(api, viewerId, submission.photo, REPORT_FLOW_COPY.photoUploadFailed);
            if (!current()) return;
            const result = await submit(requiredReason(submission), { category: submission.category, photoId });
            // The room closed under the sheet: the chat sheet's existing failure line.
            if (result === false) throw new Error("Could not submit the report. Try again.");
        },
    });
}

/**
 * The comment reasons (CommentActionSheets): one tap picks and sends.
 * @returns {Promise<string|null>} the reason key, or null when dismissed
 */
export async function pickCommentReportReason({ replyCount = 0 } = {}) {
    await ensureSafetyStylesheet();
    return actionSheet({
        title: COMMENT_REPORT_COPY.title,
        message: COMMENT_REPORT_COPY.message(replyCount),
        actions: COMMENT_REPORT_REASONS.map(({ value, label }) => ({ value, label, icon: "flag-line" })),
    });
}

/**
 * Ask Me's "Report a safety issue" (AnonymousQuestionDetailView.reportActions):
 * the six reasons, then "Remove from inbox instead".
 * @returns {Promise<{ reason: string } | { remove: true } | null>}
 */
export async function pickAskReportReason({ canBlockAccount }) {
    await ensureSafetyStylesheet();
    const choice = await actionSheet({
        title: ASK_REPORT_COPY.title,
        message: ASK_REPORT_COPY.message(canBlockAccount),
        actions: [
            ...ASK_REPORT_REASONS.map(({ value, label }) => ({ value, label, destructive: true })),
            { value: "__remove", label: ASK_REPORT_COPY.removeInstead },
        ],
    });
    if (!choice) return null;
    return choice === "__remove" ? { remove: true } : { reason: choice };
}

export { actionSheet, COMMENT_REPORT_COPY };
