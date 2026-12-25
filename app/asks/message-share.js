// Sharing an opened Ask Me message (iOS AnonymousQuestionDetailView's share bar and
// AskInboxModel): the link for the Story's Link Sticker, its notices, the count of
// shares, and "Copy my Ask Me link". app.js draws the picture and hands it over.
import { uiIcon } from "../ui-icons-more.js";

const LINK_COPIED = "Your Ask Me link is copied — paste it as a Link Sticker.";
const LINK_COPIED_INSTAGRAM = "Link copied — go back to Instagram and paste it as a Link Sticker.";
const COPIED_MILLISECONDS = 2000;

/**
 * Safari lets a page write to the clipboard only during the tap, so the write
 * starts there and is handed the link once the server has made it.
 */
async function copyWhenReady(link, copyText) {
    if (navigator.clipboard?.write && window.ClipboardItem) {
        const text = link.then((url) => new Blob([url], { type: "text/plain" }));
        text.catch(() => {});
        try {
            await navigator.clipboard.write([new ClipboardItem({ "text/plain": text })]);
            return true;
        } catch (_) { /* An older browser takes only the finished text. */ }
    }
    return copyText(await link);
}

/**
 * @param {object} options
 * @param {() => object} options.getAPI
 * @param {() => string|null} options.getUserId
 * @param {() => object|null} options.getLink the account's own Ask Me link, once loaded
 * @param {(text: string) => Promise<boolean>} options.copyText
 * @param {(kind: string) => void} options.haptic
 */
export function createMessageShare({ getAPI, getUserId, getLink, copyText, haptic }) {
    const $ = (id) => document.getElementById(id);
    let visit = 0;
    /** The tracked link of this message's latest share; the copy button reuses it. */
    let sharedURL = null;
    let copiedTimer = null;

    /** True until the screen closes, shows another message or the account changes. */
    function openCheck() {
        const started = visit, userId = getUserId();
        return () => started === visit && userId === getUserId() && !$("anonymousQuestionDialog").classList.contains("hidden");
    }

    function showNotice(text = "") {
        $("anonymousShareNotice").innerHTML = text && `${uiIcon("checkmark-circle-filled")}<span>${text}</span>`;
        $("anonymousShareTip").hidden = Boolean(text);
    }

    function drawCopyButton(copied) {
        clearTimeout(copiedTimer);
        $("copyAnonymousAskLink").classList.toggle("copied", copied);
        $("copyAnonymousAskLink").innerHTML = `${uiIcon(copied ? "checkmark-circle-filled" : "link")}<span>${copied ? "Ask Me link copied!" : "Copy my Ask Me link"}</span>`;
        if (copied) copiedTimer = setTimeout(() => drawCopyButton(false), COPIED_MILLISECONDS);
    }

    /** A message opened. */
    function open() {
        visit++;
        sharedURL = null;
        showNotice();
        drawCopyButton(false);
    }

    /**
     * Copies this Story's own tracked link, else the plain one while it is on.
     * Call it during the tap; `saved` says whether the share goes ahead. A
     * TikTok Story can't carry a link, so none is made for it.
     */
    function copyForShare(platform, saved) {
        showNotice();
        if (platform === "tiktok") return null;
        const isOpen = openCheck(), api = getAPI(), userId = getUserId();
        const link = saved.then(async (ready) => {
            const share = ready && isOpen() ? await api.trackAskShare(userId, platform).catch(() => null) : null;
            const plain = getLink();
            const url = share?.share_url || (plain?.is_active ? plain.share_url : "");
            if (!ready || !isOpen() || !url) throw new Error("No link to copy");
            sharedURL = url;
            return url;
        });
        return copyWhenReady(link, copyText).catch(() => false);
    }

    /** Counts the tap now and the handoff when called. The server counts saved replies only. */
    function record(question, platform) {
        if (!question.answer_text) return () => {};
        const api = getAPI(), userId = getUserId(), id = crypto.randomUUID();
        const send = (stage) => api.recordAnonymousReplyShare(userId, question.id, {
            client_event_id: id, platform, event_stage: stage,
        }).catch(() => null);
        const tapped = send("tapped");
        return () => { void tapped.then(() => send("handoff_succeeded")); };
    }

    async function copyLink() {
        const button = $("copyAnonymousAskLink"), isOpen = openCheck();
        const known = sharedURL || getLink()?.share_url;
        haptic("light");
        button.disabled = true;
        try {
            const copied = await (known ? copyText(known)
                : copyWhenReady(getAPI().getAskLink(getUserId()).then((link) => link.share_url), copyText));
            if (!isOpen()) return;
            if (!copied) throw new Error("Copy failed");
            drawCopyButton(true);
            showNotice(LINK_COPIED);
            haptic("success");
        } catch (_) {
            if (isOpen()) $("anonymousAnswerStatus").textContent = "Could not copy that link.";
        } finally {
            button.disabled = false;
        }
    }

    return {
        open, copyForShare, record, copyLink,
        linkCopied: (platform) => showNotice(platform === "instagram" ? LINK_COPIED_INSTAGRAM : LINK_COPIED),
        url: () => sharedURL || getLink()?.share_url || null,
    };
}
