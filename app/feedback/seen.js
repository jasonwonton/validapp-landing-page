// Which of the team's replies this browser has shown (iOS
// FeedbackPromptManager seen_feedback_team_response_ids), per account.

const key = (userId) => `valid:feedback:seen-replies:${String(userId).toLowerCase()}`;
const KEPT = 500;

export function seenReplies(userId) {
    try {
        const saved = JSON.parse(localStorage.getItem(key(userId)) || "{}");
        return { ids: new Set(Array.isArray(saved.ids) ? saved.ids.map(String) : []), checkedAt: Number(saved.checkedAt) || 0 };
    } catch { return { ids: new Set(), checkedAt: 0 }; }
}

export function markRepliesSeen(userId, replyIds, { checked = false } = {}) {
    const { ids, checkedAt } = seenReplies(userId);
    for (const id of replyIds) ids.add(String(id));
    try {
        localStorage.setItem(key(userId), JSON.stringify({ ids: [...ids].slice(-KEPT), checkedAt: checked ? Date.now() : checkedAt }));
    } catch { /* shown again next time */ }
}
