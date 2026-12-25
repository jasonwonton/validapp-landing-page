// "Sign out?" with what hasn't gone out yet (iOS SignOutUnsentItemsAlert,
// SignOutOutboxes): the list, "Try again" or "Wait", "Sign out anyway". What
// the choices do is in ./sign-out-unsent.js. Kept offline with the app: that
// is when messages are waiting.
import { holdChatTextOutbox, deliveringMediaRecords, listChatMediaOutbox, listChatTextOutbox, putChatTextOutbox } from "../chat/outbox.js";
import { keepRefusedSends } from "../chat/unsent.js";
import { ensureSafetyStylesheet } from "../safety/stylesheet.js";
import { uiIcon } from "../ui-icons.js";
import { createReview, items, mediaItems, textItem } from "./sign-out-unsent.js";

const escapeHTML = (value) => String(value ?? "").replace(/[&<>"']/g, (character) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
})[character]);

/**
 * Asks before a sign-out that would discard something, and at once goes ahead
 * when nothing would be lost.
 * @param {{
 *   userId: string, current?: (() => boolean) | null, api: object, showToast?: Function,
 *   openChats?: () => Promise<object|null>, votes?: object, memories?: object, forYou?: boolean,
 * }} host `openChats` gives the chat screen (it sends the messages), `votes`
 *   Play's and `memories` Memories' own waiting things. Without `openChats`
 *   only those are asked about.
 * @returns {Promise<boolean>} true to sign out.
 */
export async function settleUnsent(host) {
    const source = await outboxes(host);
    const first = await source.items();
    if (!first.length) return true;
    // From here a send the server refuses stays listed instead of going.
    keepRefusedSends(true);
    try { return await present(source, first); } finally { keepRefusedSends(false); }
}

/** Every outbox signing out would empty, read and retried together (SignOutOutboxes). */
async function outboxes({ userId, current, api, showToast, openChats, votes, memories, forYou }) {
    // The chat screen loads only when it has something to send.
    const holds = openChats && (await Promise.all([listChatTextOutbox(userId), listChatMediaOutbox(userId)]).catch(() => [])).flat().length;
    const chats = holds ? await openChats().catch(() => null) : null;
    const posts = forYou ? await import("../for-you/post-queue.js").catch(() => null) : null;
    // Texts this tab sends while the sheet is up: one that leaves the outbox without arriving was refused.
    const tried = new Map();
    // The words of a block of photos, a text of their own once the photos have gone.
    let captions = new Set();

    async function texts() {
        const list = [];
        const records = await listChatTextOutbox(userId).catch(() => []);
        for (const record of records) {
            const state = chats?.textState(record);
            if (state === "sent") continue;
            if (state === "sending") tried.set(record.id, record);
            list.push(textItem(record, state === "sending"));
        }
        for (const [id, record] of tried) {
            if (captions.has(id) || records.some((saved) => saved.id === id)) continue;
            const state = chats.textState(record);
            if (state === "sent") { tried.delete(id); continue; }
            // Kept as the iPhone keeps it: not sent, and only the person tries it again.
            if (state !== "sending") {
                await putChatTextOutbox({
                    userId, chatId: record.chat_id, clientRequestId: record.client_request_id, body: record.body,
                    replyToMessageId: record.reply_to_message_id, dailyEntryId: record.daily_entry_id, phoneNumberConfirmed: record.phone_number_confirmed,
                }).then(() => holdChatTextOutbox(userId, record.client_request_id)).catch(() => null);
            }
            list.push(textItem(record, state === "sending"));
        }
        return list;
    }

    // Asked before and after the outbox is read: a send that ends meanwhile is
    // gone from it, and one that starts still counts as sending.
    async function media() {
        const before = new Set(deliveringMediaRecords);
        const records = await listChatMediaOutbox(userId).catch(() => []);
        captions = new Set();
        for (const { caption, chat_id } of chats ? records.filter((record) => record.kind === "chat_photo_group" && record.caption) : []) {
            const id = `${userId}:${caption.client_request_id}`;
            captions.add(id);
            tried.set(id, { id, chat_id, client_request_id: caption.client_request_id, body: caption.body, phone_number_confirmed: false });
        }
        return records.flatMap((record) => mediaItems(record, before.has(record.id) || deliveringMediaRecords.has(record.id)));
    }

    async function playVotes() {
        const before = votes?.sending();
        const waiting = await votes?.waiting(String(userId)) || [];
        const after = votes?.sending();
        return waiting.flatMap(({ id }) => items("playVote", 1, before.has(id) || after.has(id)));
    }

    return {
        current,
        chatName: (id) => chats?.chatName(id) || null,
        async items() {
            // Media first: a block's words are saved as a text before its record goes.
            const chatItems = openChats ? [...await media(), ...await texts()] : [];
            const { saving = 0, failed = 0 } = memories?.unsent(userId) || {};
            return [
                ...chatItems,
                ...(posts?.unsentPosts() || []).flatMap(({ sending }) => items("forYouPost", 1, sending)),
                ...items("memoriesSave", saving, true), ...items("memoriesSave", failed, false),
                ...await playVotes(),
            ];
        },
        /** Each outbox's own retry, the failed ones too. Resolves once those that can be waited for are done. */
        async retry() {
            posts?.retryFailed();
            memories?.retry(userId);
            if (chats) for (const record of await listChatTextOutbox(userId).catch(() => [])) tried.set(record.id, record);
            await Promise.all([
                chats?.retry(),
                openChats && import("../camera/capture-queue.js").then((queue) => queue.retryQueue(api, userId, { showToast })),
                votes?.resume(),
            ].map((retry) => Promise.resolve(retry).catch(() => null)));
        },
    };
}

const row = (action, icon, label, className = "") => `<li><button class="safety-action-row${className}" type="button" data-sign-out="${action}">
    <span class="safety-action-icon">${uiIcon(icon)}</span><span class="safety-action-label">${label}</span></button></li>`;

const MARKS = {
    notSent: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="10" fill="currentColor"/><path d="M12 6.5v7m0 3.4v.1" stroke="var(--white)" stroke-width="2.6" stroke-linecap="round"/></svg>',
    sending: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9.5"/><path d="M12 17V7m-4 4 4-4 4 4"/></svg>',
};

/** The sheet, drawn again as the list and the choices change. */
function present(source, first) {
    const previousFocus = document.activeElement;
    const dialog = document.createElement("dialog");
    dialog.className = "ui-sheet safety-action-sheet sign-out-sheet";
    dialog.setAttribute("aria-labelledby", "signOutSheetTitle");
    dialog.innerHTML = `<div class="safety-action-content">
        <header class="sign-out-header">
            <div class="safety-action-header"><h2 id="signOutSheetTitle" tabindex="-1">Sign out?</h2><p class="safety-action-message" role="status"></p></div>
            <button class="sign-out-close" type="button" aria-label="Cancel" data-sign-out="cancel">${uiIcon("close")}</button>
        </header>
        <ul class="sign-out-items" role="list"></ul>
        <ul class="safety-action-list" role="list"></ul>
    </div>`;
    const [message, list, actions] = [".safety-action-message", ".sign-out-items", ".safety-action-list"].map((selector) => dialog.querySelector(selector));
    // Only what changed: a poll must not replace a button under a finger.
    const drawn = new Map();
    const draw = (element, markup) => {
        if (drawn.get(element) === markup) return;
        drawn.set(element, markup);
        element.innerHTML = markup;
    };
    const review = createReview(source, first, { changed: render });

    function render() {
        if (review.outcome) return void dialog.close();
        draw(message, escapeHTML(review.message));
        draw(list, review.lines.map(({ text, status }) => `<li${status ? ` class="is-${status === "notSent" ? "not-sent" : "sending"}"` : ""}><span class="sign-out-mark">${MARKS[status] || ""}</span><span>${escapeHTML(text)}</span></li>`).join(""));
        const focused = actions.contains(document.activeElement);
        draw(actions, [
            review.phase !== "review" ? '<li class="sign-out-sending"><span class="play-spinner" aria-hidden="true"></span><span>Sending…</span></li>' : "",
            review.offersRetry ? row("tryAgain", "retake", "Try again") : review.offersWait ? row("wait", "hourglass", "Wait") : "",
            row("signOutAnyway", "leave", "Sign out anyway", " is-destructive"),
        ].join(""));
        // The row that was tapped has gone: the keyboard stays in the sheet.
        if (focused && !actions.contains(document.activeElement)) dialog.querySelector("h2").focus({ preventScroll: true });
    }

    return ensureSafetyStylesheet().then(() => new Promise((resolve) => {
        dialog.addEventListener("click", (event) => {
            const button = event.target.closest("[data-sign-out]");
            if (button) return void review[button.dataset.signOut]();
            if (event.target !== dialog) return;
            const box = dialog.getBoundingClientRect();
            if (event.clientX < box.left || event.clientX > box.right || event.clientY < box.top || event.clientY > box.bottom) review.cancel();
        });
        dialog.addEventListener("close", () => {
            // Escape and Android's Back close it by themselves: Cancel.
            review.cancel();
            dialog.remove();
            if (previousFocus instanceof HTMLElement && previousFocus.isConnected) previousFocus.focus({ preventScroll: true });
            resolve(review.outcome === "signOut");
        }, { once: true });
        render();
        document.body.append(dialog);
        dialog.showModal();
        dialog.querySelector("h2").focus({ preventScroll: true });
    }));
}
