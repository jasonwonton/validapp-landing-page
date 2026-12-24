// Match iOS QuestionSubmitterAttribution. Older responses could include the
// author's own name. Anonymous authors still get only the private hint.

export const ANONYMOUS_SUBMITTER_NAME = "Someone at your school";
export const AUTHOR_ANONYMITY_HINT = "Your name is hidden from classmates";

/**
 * @returns {{ kind: "none" } | { kind: "named", name: string } | { kind: "anonymous", viewerIsAuthor: boolean }}
 */
export function resolveQuestionAttribution({ showsAttribution, isAnonymous, identityRevealed = false, submitterName = null, submitterUserId = null, viewerUserId = null }) {
    if (!showsAttribution) return { kind: "none" };
    const viewerIsAuthor = viewerUserId != null && submitterUserId != null && String(submitterUserId) === String(viewerUserId);
    if (isAnonymous && viewerIsAuthor) return { kind: "anonymous", viewerIsAuthor: true };
    const name = String(submitterName ?? "").trim();
    if ((!isAnonymous || identityRevealed) && name) return { kind: "named", name };
    return { kind: "anonymous", viewerIsAuthor: false };
}

// A user submission can be redistributed globally. Only the server knows
// whether this viewer is at the submitting school (including a local copy).
export function playQuestionAttribution(question, viewerUserId) {
    return resolveQuestionAttribution({
        showsAttribution: question?.is_school_question === true && question.is_user_submitted !== false,
        isAnonymous: question?.is_anonymous ?? !String(question?.submitted_by_name ?? "").trim(),
        identityRevealed: question?.question_submitter_revealed === true,
        submitterName: question?.submitted_by_name,
        submitterUserId: question?.submitted_by_user_id,
        viewerUserId,
    });
}

/** A feed or inbox row's question, from the feed payload. */
export function feedQuestionAttribution(item, viewerUserId) {
    return resolveQuestionAttribution({
        showsAttribution: item?.question_school_id != null && item?.question_is_user_submitted !== false,
        isAnonymous: item?.question_is_anonymous ?? !String(item?.question_submitted_by_display_name ?? "").trim(),
        identityRevealed: Boolean(item?.question_submitter_revealed),
        submitterName: item?.question_submitted_by_display_name,
        submitterUserId: item?.question_submitted_by_user_id,
        viewerUserId,
    });
}
