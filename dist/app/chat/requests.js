// Requests, as iOS draws them (Views/Chats/ChatList/ChatRequestsView.swift,
// ViewModels/Chats/ChatRequestsModel.swift): add requests (the Friends store's
// incoming cards) and chat invitations joined so each request shows once, with
// Remove / Add back (Decline / Join for a group), the warning when the viewer
// has no connection with the sender, and "…" (Report, Block). The Friends page
// draws them at its top (rows, act); with Friends off they have this screen of
// their own. Loaded when either opens; it needs the network.
import { reconcileKeyedElements } from "../keyed-list.js";
import { createFlows } from "../friends/flows.js";
import { requestRowMarkup, faceMarkup, escapeHTML, icon } from "../friends/view.js";
import { COPY as FRIENDS_COPY } from "../friends/model.js";
import { userMessage } from "../user-message.js";
import { ensureBadgeStyles, markMarkup } from "../settings/school-email-badge.js";
import { isGroupChatSummary, requestEntries } from "./models.js";

export const REQUESTS_EXPLAINER = "Accept to add each other and start chatting.";
export const REQUESTS_EMPTY = "No requests right now";
const ASKED_AGAIN_MS = 30_000;

const sameId = (a, b) => a != null && b != null && String(a).toLowerCase() === String(b).toLowerCase();

// SF Symbol tray, for the empty card.
const TRAY = '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M3 13h5l1.5 3h5L16 13h5"/><path d="M5 5h14l2 8v6H3v-6Z"/></svg>';

/**
 * @param {object} options
 * @param {HTMLElement} options.screen the [data-chat-screen="requests"] section
 * @param {() => object[]} options.chats the signed-in account's chat list, empty when it holds another's
 */
export function createChatRequests({
    screen, api, getUserId, getConfig, friends, chats, faceURL, inviterName,
    openInvitation, openProfile, onAnswered, onBlocked, onChange, showToast, feedback, safety,
}) {
    const flows = friends ? createFlows({
        store: friends.store, getAPI: () => api, getUserId, safety, getConfig, userMessage,
        onBlocked: (personId) => onBlocked?.(personId),
    }) : null;
    // Answered here, hidden until both lists catch up (ChatRequestsModel.handledKeys):
    // key -> { at, gone }, `gone` once the lists dropped it.
    const handled = new Map();
    const busy = new Set();
    let entriesCache = [];
    let generation = 0;

    function currentSession() {
        const turn = generation, owner = getUserId(), revision = api.sessionRevision;
        return () => turn === generation && owner === getUserId() && revision === api.sessionRevision;
    }

    function entries() {
        const mine = chats();
        const store = friends?.store;
        const incoming = (store?.incoming?.() || []).filter((card) => !store.isForgotten?.(card.user_id));
        // Added since (this session or the friends list): answered with their add request.
        const added = new Set([...(store?.friendItems?.() || []).map((item) => String(item.user_id)),
            ...incoming.filter((card) => store.relation?.(card.user_id) === "added").map((card) => String(card.user_id))]);
        const list = requestEntries({
            invitedChats: mine.filter((chat) => chat.membership_status === "invited"),
            incoming,
            addedIds: added,
            joinedChatIds: new Set(mine.filter((chat) => chat.membership_status === "accepted").map((chat) => String(chat.id))),
        });
        const waiting = new Set(list.flatMap(keysOf));
        for (const [key, answered] of handled) {
            if (!waiting.has(key)) answered.gone = true;
            // Back after it was gone: they asked again. A read that began before the answer lands sooner.
            else if (answered.gone && Date.now() - answered.at > ASKED_AGAIN_MS) handled.delete(key);
        }
        return list.filter((entry) => !keysOf(entry).some((key) => handled.has(key)));
    }

    function keysOf(entry) {
        const keys = [entry.key];
        if (entry.chat) keys.push(`chat:${entry.chat.id}`);
        if (entry.card?.chat_id) keys.push(`chat:${entry.card.chat_id}`);
        if (entry.chat && !isGroupChatSummary(entry.chat)) keys.push(`person:${entry.chat.owner_user_id}`);
        return keys;
    }

    function answer(entry) {
        const keys = keysOf(entry).filter((key) => !handled.has(key));
        keys.forEach((key) => handled.set(key, { at: Date.now(), gone: false }));
        render();
        return () => { keys.forEach((key) => handled.delete(key)); render(); };
    }

    // Opening the request or profile explains the mark.
    function verifiedMark(verified) {
        if (!verified || getConfig()?.school_email_badge_enabled !== true) return "";
        void ensureBadgeStyles();
        return markMarkup();
    }

    // ChatRequestRow for a chat invitation that is no add request: a group
    // (Decline / Join), or a plain 1:1 invite (Remove / Add back, "…").
    function chatRowMarkup(entry) {
        const chat = entry.chat;
        const group = isGroupChatSummary(chat);
        const title = group ? chat.display_name : inviterName(chat);
        const details = group
            ? [`${inviterName(chat)} invited you · ${Number(chat.accepted_count || 0) + Number(chat.pending_count || 0)} people`]
            : chat.invited_by_username ? [`@${chat.invited_by_username}`] : [];
        const preview = String(chat.invitation_preview || "").trim();
        const decline = group ? "Decline" : FRIENDS_COPY.remove;
        const accept = group ? "Join" : FRIENDS_COPY.addBack;
        const working = busy.has(entry.key);
        const face = faceURL(group ? chat.chat_photo_url : chat.pair_profile_picture_url);
        return `<article class="friends-card friends-request chat-request-row" data-request-key="${escapeHTML(entry.key)}">
            <button class="friends-request-person" type="button" data-request-open="${escapeHTML(entry.key)}" aria-description="Opens the request">
                ${faceMarkup({ display_name: title }, { url: face, size: "large", name: title })}
                <span class="friends-person-text">
                    <strong class="friends-name">${escapeHTML(title)}${verifiedMark(!group && chat.invited_by_school_email_verified === true)}</strong>
                    ${details.map((line) => `<small>${escapeHTML(line)}</small>`).join("")}
                    ${preview ? `<span class="friends-preview"><span class="friends-preview-text">${escapeHTML(preview)}</span></span>` : ""}
                </span>
            </button>
            <div class="friends-request-actions">
                <button class="friends-decision friends-decision-remove" type="button" data-request-ignore="${escapeHTML(entry.key)}" aria-label="${escapeHTML(`${decline} ${title}`)}" ${working ? "disabled" : ""}>${icon("remove")}<span>${escapeHTML(decline)}</span></button>
                <button class="friends-decision friends-decision-accept" type="button" data-request-accept="${escapeHTML(entry.key)}" aria-label="${escapeHTML(`${accept} ${title}`)}" ${working ? 'disabled aria-busy="true"' : ""}>${working ? '<span class="friends-spinner" aria-hidden="true"></span>' : `${icon("addBack")}<span>${escapeHTML(accept)}</span>`}</button>
                ${group ? "" : `<button class="friends-more" type="button" data-request-more="${escapeHTML(entry.key)}" aria-label="${escapeHTML(FRIENDS_COPY.moreFor(title))}">${moreIcon()}</button>`}
            </div>
        </article>`;
    }

    const moreIcon = () => '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><circle cx="5" cy="12" r="1.8"/><circle cx="12" cy="12" r="1.8"/><circle cx="19" cy="12" r="1.8"/></svg>';

    // ChatRequestRow, the one request row everywhere.
    function rowMarkup(entry) {
        if (!entry.card) return chatRowMarkup(entry);
        return requestRowMarkup(entry.card, {
            face: faceURL(entry.card.profile_picture_url || entry.chat?.pair_profile_picture_url), busy: busy.has(entry.key) || friends.store.isBusy(entry.card.user_id),
            badge: verifiedMark(entry.card.school_email_verified === true || entry.chat?.pair_school_email_verified === true),
        }).replace('<article class="friends-card friends-request"', `<article class="friends-card friends-request" data-request-key="${escapeHTML(entry.key)}"`);
    }

    function render() {
        onChange?.();
        const body = screen.querySelector(".chat-requests-body");
        if (!body || screen.classList.contains("hidden")) return;
        entriesCache = entries();
        // An earlier response can arrive between pointerdown and click.
        // Keep unaffected request buttons attached through that refresh.
        const rows = [{ key: "intro", html: `<p class="chat-requests-explainer">${escapeHTML(REQUESTS_EXPLAINER)}</p>` }];
        for (const entry of entriesCache) rows.push({ key: entry.key, html: rowMarkup(entry) });
        if (rows.length === 1) rows.push({
            key: "empty",
            html: `<div class="friends-card chat-requests-empty"><span class="chat-requests-empty-icon">${TRAY}</span><strong>${escapeHTML(REQUESTS_EMPTY)}</strong></div>`,
        });
        reconcileKeyedElements(body, rows);
    }

    // A Join or Decline the server refused (ChatRequestsModel.accept/ignore):
    // the Friends page says why in its own notice, this screen in
    // ChatRequestsView's alert ("Couldn't update", the server's reason).
    async function refused(error, current, say) {
        if (say) return say(userMessage(error, "Try again."));
        const { alertSheet } = await import("../ui-dialogs.js");
        if (!current()) return;
        await alertSheet({ title: "Couldn't update", message: userMessage(error, "Try again.") });
    }

    const entryFor = (key) => entriesCache.find((entry) => entry.key === key) || null;
    const entryForPerson = (personId) => entriesCache.find((entry) => entry.card && sameId(entry.card.user_id, personId)) || null;

    async function answerInvitation(entry, accepting, say) {
        const current = currentSession();
        busy.add(entry.key);
        const restore = answer(entry);
        try {
            if (accepting) {
                const chat = await api.acceptChatInvitation(getUserId(), entry.chat.membership_id);
                if (!current()) return;
                feedback?.("success");
                onAnswered?.(chat?.id || entry.chat.id, true, chat);
            } else {
                await api.declineChatInvitation(getUserId(), entry.chat.membership_id);
                if (current()) onAnswered?.(entry.chat.id, false);
            }
        } catch (error) {
            if (!current()) return;
            restore();
            void refused(error, current, say);
        } finally {
            if (current()) { busy.delete(entry.key); render(); }
        }
    }

    async function accept(entry, say) {
        if (!entry || busy.has(entry.key)) return;
        if (!entry.card) return answerInvitation(entry, true, say);
        const current = currentSession();
        busy.add(entry.key);
        render();
        try {
            const result = await flows.followBack(entry.card, { confirmLabel: FRIENDS_COPY.addBack, current });
            if (!current()) return;
            if (result?.ok) {
                answer(entry);
                feedback?.("success");
                onAnswered?.(entry.chat?.id || result.chat_id || entry.card.chat_id || null, true);
            } else if (result?.message) (say || showToast)?.(result.message);
        } finally {
            if (current()) { busy.delete(entry.key); render(); }
        }
    }

    async function ignore(entry, say) {
        if (!entry || busy.has(entry.key)) return;
        if (!entry.card) return answerInvitation(entry, false, say);
        const current = currentSession();
        const result = await flows.removeRequest(entry.card);
        if (!current()) return;
        if (result?.ok) { answer(entry); onAnswered?.(entry.chat?.id || entry.card.chat_id || null, false); }
        else if (result?.message) (say || showToast)?.(result.message);
    }

    async function more(entry, say) {
        if (!entry || busy.has(entry.key)) return;
        const person = entry.card || {
            user_id: entry.chat.owner_user_id, first_name: entry.chat.invited_by_first_name || "",
            last_name: entry.chat.invited_by_last_name || "", username: entry.chat.invited_by_username || null,
            display_name: inviterName(entry.chat), profile_picture_url: entry.chat.pair_profile_picture_url || null,
        };
        const current = currentSession();
        const result = await flows.personMenu(person);
        if (!current()) return;
        // Report (which blocks) and Block end the request.
        if (result?.ok) { answer(entry); onAnswered?.(entry.chat?.id || entry.card?.chat_id || null, false); }
        else if (result?.message) (say || showToast)?.(result.message);
    }

    function open(entry) {
        if (!entry) return;
        // A request with its room opens the request; one the inbox doesn't hold yet, the profile.
        if (entry.chat) return openInvitation(entry.chat);
        return openProfile?.(entry.card);
    }

    /** A row's own answers. `say`: where a failure is said, in place of this screen's own. */
    function act(target, say) {
        if (target.dataset.requestAccept) return void accept(entryFor(target.dataset.requestAccept), say);
        if (target.dataset.requestIgnore) return void ignore(entryFor(target.dataset.requestIgnore), say);
        if (target.dataset.requestMore) return void more(entryFor(target.dataset.requestMore), say);
        // The Friends page's row (requestRowMarkup): its own data attributes.
        const entry = target.dataset.personId ? entryForPerson(target.dataset.personId) : null;
        if (target.dataset.friendsAct === "follow-back") return void accept(entry, say);
        if (target.dataset.friendsAct === "remove-request") return void ignore(entry, say);
        if (target.dataset.friendsAct === "more") return void more(entry, say);
    }

    screen.addEventListener("click", (event) => {
        const target = event.target.closest("button");
        if (!target || !screen.contains(target)) return;
        if (target.dataset.requestOpen) return void open(entryFor(target.dataset.requestOpen));
        if (target.dataset.friendsPerson) return void open(entryForPerson(target.dataset.friendsPerson));
        act(target);
    });

    friends?.store?.events?.addEventListener("change", () => render());

    return {
        render,
        entries,
        /** Whether add requests are joined in: false made before Friends was on. */
        joined: Boolean(friends),
        /** The Friends page's rows: what waits, newest first, each drawn when asked. */
        rows() {
            entriesCache = entries();
            return entriesCache.map((entry) => ({ invitation: !entry.card, draw: () => rowMarkup(entry) }));
        },
        act,
        /** The chat a drawn invitation row opens. */
        chatOf: (key) => entryFor(key)?.chat || null,
        /** Pull the requests list again (the screen opening, a push). */
        refresh: () => friends?.store?.loadRequests?.({ force: true }),
        reset() {
            generation++;
            handled.clear();
            busy.clear();
            entriesCache = [];
            screen.querySelector(".chat-requests-body")?.replaceChildren();
        },
    };
}
