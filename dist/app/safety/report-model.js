// What a report is about, and what each report sends: the iPhone app's
// words and the server's keys, in one place. No DOM here (node tests).
//
// iOS references (six7 ios/Six7/Six7):
//   Models/ReportCategory.swift               the eight categories, notes, photo rule
//   Views/Components/ReportFlowSheet.swift    the two steps and their words
//   Views/People/PersonSafetyActions.swift    Report {name} (reports and blocks)
//   Views/Chats/ChatReportReasonView.swift    Report {chat}
//   Views/Feed/QuestionDetail/QuestionDetailPresentations.swift, Views/Play/PlayGameView+Overlays.swift
//   Views/Feed/CommentActions.swift + Services/Feed/PostCommentsAPI.swift  comment reasons
//   Six7Core AnonymousAskModels.swift + Views/Ask/AnonymousQuestionDetailView.swift  Ask Me
// Server: app/utils/report_categories.py (keys), app/api/questions.py
// (report-question, reports/users: query `reason`, `category`, `photo_id`),
// app/models/chat_schemas.py ChatReportRequest (JSON `reason` 3-500,
// `category`, `photo_id`), app/models/ask_schemas.py (Ask reasons).

/** The server's keys; keep them stable (they are stored with each report). */
export const REPORT_CATEGORIES = Object.freeze({
    harassment: { title: "Bullying or harassment", icon: "harassment" },
    threat: {
        title: "Threats or feeling unsafe", icon: "threat",
        safetyNote: "If you're in danger right now, call 911 and tell an adult you trust.",
    },
    self_harm: {
        title: "Self-harm or suicide", icon: "self_harm",
        safetyNote: "If someone might be in danger right now, call 911. You can call or text 988 any time to talk to someone.",
        crisisLine: true,
    },
    sexual: {
        title: "Nudity or sexual content", icon: "sexual",
        safetyNote: "We'll review what was shared on Valid. Don't screenshot or forward nude images, even as proof.",
        // Never a photo: an image of a minor is illegal to store or send, even as proof.
        noPhoto: true,
    },
    hate: { title: "Hate speech or slurs", icon: "hate" },
    impersonation: { title: "Pretending to be someone", icon: "impersonation" },
    spam: { title: "Spam or scam", icon: "spam" },
    other: { title: "Something else", icon: "other" },
});

/** Each kind of report's categories, most serious first (ReportCategory.forUser/forChat/forQuestion). */
export const CATEGORIES_FOR = Object.freeze({
    user: ["harassment", "threat", "self_harm", "sexual", "hate", "impersonation", "spam", "other"],
    chat: ["harassment", "threat", "self_harm", "sexual", "hate", "spam", "other"],
    question: ["harassment", "sexual", "hate", "threat", "self_harm", "spam", "other"],
});

/** ReportPhotoPreparation.maximumPixelSize: the longest side of a report photo. */
export const REPORT_PHOTO_MAX_PIXELS = 1600;

export const REPORT_FLOW_COPY = Object.freeze({
    whatsGoingOn: "What's going on?",
    detailsPlaceholder: "Add details (optional)",
    addPhoto: "Add a photo (optional)",
    photoAdded: "Photo added",
    removePhoto: "Remove the photo",
    photoFinePrint: "Only Valid's safety team sees it, and it's deleted when your report is closed.",
    photoFailed: "That photo couldn't be added. Try another one.",
    // UserProfileModel.photoUploadFailedMessage (the chat sheet shows the server's line).
    photoUploadFailed: "The photo couldn't be added. Try again, or remove it to report without it.",
    userReportFailed: "The user could not be reported. Please try again.",
    back: "Back to categories",
    cancel: "Cancel",
    callCrisisLine: "Call 988",
    textCrisisLine: "Text 988",
});

/** Report {name}: a user report, which also blocks them (PersonSafetyCopy.reportConfiguration). */
export function userReportConfiguration(firstName) {
    return {
        // No name: iOS's row title, "Report".
        title: firstName ? `Report ${firstName}` : "Report",
        message: "A human will review your report, and this account will be blocked for you.",
        categories: CATEGORIES_FOR.user,
        submitTitle: "Report & Block",
        allowsPhoto: true,
    };
}

/** Report {chat} (ChatReportReasonView). */
export function chatReportConfiguration(chatName) {
    return {
        // No name: iOS's row title, "Report chat".
        title: chatName ? `Report ${chatName}` : "Report chat",
        message: "Your report is sent for review. After reporting, you can choose whether to leave this chat.",
        categories: CATEGORIES_FOR.chat,
        submitTitle: "Send Report",
        allowsPhoto: true,
    };
}

/** A shared poll's question (QuestionDetailPresentations.questionReportConfiguration). */
export const QUESTION_REPORT_CONFIGURATION = Object.freeze({
    title: "Report this question",
    message: "Report only if this question is unsafe or breaks the rules. It's hidden across your feeds and sent for review.",
    categories: CATEGORIES_FOR.question,
    submitTitle: "Send Report",
    allowsPhoto: false,
});

/** A Play card's question (PlayGameView.reportConfiguration). */
export const PLAY_QUESTION_REPORT_CONFIGURATION = Object.freeze({
    title: "Report this question",
    message: "Report only if this question is unsafe or breaks the rules. If you just don't want to answer it, use Skip instead.",
    categories: CATEGORIES_FOR.question,
    submitTitle: "Send Report",
    allowsPhoto: false,
});

/** What the reporter chose. `details` trimmed (null when empty); no photo where the category forbids one. */
export function reportSubmission(category, details = "", photo = null) {
    if (!REPORT_CATEGORIES[category]) throw new Error(`Unknown report category: ${category}`);
    const trimmed = String(details || "").trim().slice(0, 500);
    return {
        category,
        details: trimmed || null,
        photo: REPORT_CATEGORIES[category].noPhoto ? null : photo,
    };
}

/** A chat report's reason can't be empty (3+ characters): the details, or the category's title. */
export function requiredReason(submission) {
    const details = submission.details || "";
    return details.length >= 3 ? details : REPORT_CATEGORIES[submission.category].title;
}

/** Whether the details step offers a photo (the surface allows it, the server's flag, the category). */
export function offersPhoto(configuration, category, photosEnabled) {
    return Boolean(configuration.allowsPhoto && photosEnabled && !REPORT_CATEGORIES[category]?.noPhoto);
}

/** Query for report-question and reports/users: `reason` only when typed, `category`, `photo_id`. */
export function reportQuery({ reason, category, photoId } = {}) {
    const params = new URLSearchParams();
    const text = String(reason || "").trim();
    if (text) params.set("reason", text);
    if (category) params.set("category", category);
    if (photoId) params.set("photo_id", photoId);
    return params;
}

/** JSON body for chats/{id}/report. */
export function chatReportBody({ reason, category, photoId } = {}) {
    const body = { reason: String(reason || "").trim().slice(0, 500) };
    if (category) body.category = category;
    if (photoId) body.photo_id = photoId;
    return body;
}

// Comments on polls and TBHs (CommentActionSheets + PostCommentReportReason):
// a one-tap reason; its key is the report's `reason` (server takes 1-120 chars).
export const COMMENT_REPORT_REASONS = Object.freeze([
    { value: "bullying", label: "Bullying or harassment" },
    { value: "hate", label: "Hate" },
    { value: "violence", label: "Threats or violence" },
    { value: "self_harm", label: "Self-harm or suicide" },
    { value: "nudity", label: "Sexual content" },
    { value: "minor_safety", label: "Child safety" },
    { value: "spam", label: "Spam or scam" },
    { value: "other", label: "Something else" },
]);

export const COMMENT_REPORT_COPY = Object.freeze({
    title: "Why are you reporting this?",
    message: (replyCount) => (replyCount > 0
        ? "You won't see this comment or its replies again. Your report is anonymous."
        : "You won't see this comment again. Your report is anonymous."),
    reportedTitle: "Thanks for reporting",
    reportedDetail: "You won't see this comment again. We'll review it.",
    failedTitle: "Couldn't send your report",
    limited: "You've sent a lot of reports. Try again in a little while.",
});

// Ask Me (AnonymousAskReportReason): the server takes exactly these keys.
export const ASK_REPORT_REASONS = Object.freeze([
    { value: "harassment", label: "Harassment or bullying" },
    { value: "sexual_content", label: "Sexual content" },
    { value: "threat", label: "Threat or violence" },
    { value: "personal_information", label: "Personal information" },
    { value: "spam", label: "Spam" },
    { value: "other", label: "Another safety issue" },
]);

export const ASK_REPORT_COPY = Object.freeze({
    title: "Report a safety issue",
    message: (canBlockAccount) => (canBlockAccount
        ? "Only report unsafe messages or rule violations. The question will be removed, sent for review, and the hidden asker will be blocked."
        : "Only report unsafe messages or rule violations. The question will be removed and sent for review. There is no Valid member account to block."),
    removeInstead: "Remove from inbox instead",
});

// Someone else's Story: "Report this Story" sends at once (StoryViewerModel.perform(.report)).
export const STORY_REPORT_REASON = "inappropriate_content";
