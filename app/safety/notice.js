// The moderation notice over the app (iOS CommentModerationNoticeView):
// shown at launch and from its push, for a comment warning or pause and for
// a read-only account ("Your account is read-only", type `restricted`).
// "I understand" acknowledges it; a comment pause may offer one "Ask to
// check again". It can't be swiped away: only "I understand" closes it.

import { ensureSafetyStylesheet } from "./stylesheet.js";
import { noticeMarkup } from "./notice-view.js";

export const NOTICE_COPY = Object.freeze({
    acknowledge: "I understand",
    appeal: "Ask to check again",
    appealFailed: "Couldn't send that. Try again.",
    appealRequested: "Thanks. If the pause was a mistake, it'll end early.",
});

const RESTRICTION_TYPES = new Set(["restricted", "messaging_restricted", "profile_commenting_restricted"]);

/** "Commenting returns Dec 18, 2026, 3:00 PM." (nil without an end). */
export function noticeReturnsLine(notice) {
    const at = Date.parse(notice?.restriction_expires_at || "");
    if (!Number.isFinite(at)) return "";
    const what = notice.type === "messaging_restricted" ? "Messaging" : "Commenting";
    return `${what} returns ${new Date(at).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })}.`;
}

// Per account, as iOS keeps a store per signed-in user: another account's
// read or open notice never holds this one back.
const showing = new Map();

/**
 * Reads the account's notice and shows it if there is one. Resolves once it
 * closed (true) or there was none (false). `isCurrent` says whether `userId`
 * is still the signed-in account; nothing is shown or acknowledged once not.
 */
export function showModerationNotice({ api, userId, isCurrent = () => true }) {
    if (!showing.has(userId)) {
        showing.set(userId, present({ api, userId, isCurrent }).finally(() => showing.delete(userId)));
    }
    return showing.get(userId);
}

async function present({ api, userId, isCurrent }) {
    const moderation = await api.getCommentModerationState?.(userId).catch(() => null);
    const notice = moderation?.notice;
    if (!notice || !isCurrent()) return false;
    await ensureSafetyStylesheet();
    if (!isCurrent()) return false;
    const dialog = document.createElement("dialog");
    dialog.className = "ui-sheet moderation-notice";
    dialog.setAttribute("aria-labelledby", "moderationNoticeTitle");
    dialog.setAttribute("aria-describedby", "moderationNoticeMessage");
    let appeal = notice.can_appeal === true ? "available" : "";
    let working = false;
    const draw = () => {
        dialog.innerHTML = noticeMarkup({
            notice, copy: NOTICE_COPY, isRestriction: RESTRICTION_TYPES.has(notice.type),
            returnsLine: noticeReturnsLine(notice), appeal, working,
        });
    };
    draw();
    return new Promise((resolve) => {
        dialog.addEventListener("cancel", (event) => event.preventDefault());
        dialog.addEventListener("click", async (event) => {
            if (event.target.closest("[data-notice-appeal]")) {
                if (working) return;
                if (!isCurrent()) return void dialog.close();
                working = true;
                draw();
                try {
                    await api.appealCommentModeration(userId);
                    appeal = "requested";
                } catch (error) {
                    // Already asked: say it was received.
                    appeal = error?.detail?.code === "appeal_already_requested" ? "requested" : "failed";
                }
                working = false;
                draw();
                return;
            }
            if (event.target.closest("[data-notice-acknowledge]")) {
                if (working) return;
                // Checked right before the write: another account never acknowledges this one's notice.
                if (!isCurrent()) return void dialog.close();
                working = true;
                draw();
                if (notice.id) await api.acknowledgeCommentModerationNotice(userId, notice.id).catch(() => null);
                dialog.close();
            }
        });
        dialog.addEventListener("close", () => { dialog.remove(); resolve(true); }, { once: true });
        document.body.append(dialog);
        dialog.showModal();
        window.ValidPreferences?.haptic?.("warning");
        dialog.querySelector("#moderationNoticeTitle")?.focus({ preventScroll: true });
    });
}
