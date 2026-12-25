// A chat with someone who isn't a friend yet, before anything exists, as
// iOS 1.6072 draws it (Views/Chats/ChatDraft/ChatDraftView.swift,
// ViewModels/Chats/ChatDraftModel.swift, PersonRowAction.swift
// ChatDraftRoute). Opening it creates nothing; the first send makes the
// request, the room and the message in one call (POST /chats with
// initial_message). When the server would hold the viewer's messages, the
// only action is "Send friend request". Loaded when a draft opens; it needs
// the network.
import { uiIcon } from "../ui-icons-more.js";
import { escapeChatHTML, safeMediaURL } from "./models.js";
import { userMessage } from "../user-message.js";

export const DRAFT_COPY = Object.freeze({
    sendFailed: "Couldn't send. Try again.",
    sendFriendRequest: "Send friend request",
    seesOnAccept: (first) => `${first} will see this when they accept.`,
    sayHi: (first) => `Say hi to ${first}`,
    requestOnlyTitle: (first) => `Add ${first} to chat`,
    requestOnlyDetail: (first) => `You can message ${first} once they accept.`,
    unavailableFallback: "You can only chat with people you know.",
    // FriendsCopy.requestNotSent
    requestNotSent: "Couldn't follow them right now.",
});

/**
 * ChatDraftRoute.resolve: what the server's preview says opening does.
 * @returns {{ kind: "room", chatId: string } | { kind: "friendChat" } | { kind: "draft", mode: "message" | "requestOnly" } | { kind: "unavailable", message: string }}
 */
export function draftRoute(preview) {
    switch (preview?.state) {
    case "friends": return preview.chat_id ? { kind: "room", chatId: String(preview.chat_id) } : { kind: "friendChat" };
    case "open":
    case "incoming": return preview.chat_id ? { kind: "room", chatId: String(preview.chat_id) } : { kind: "draft", mode: "message" };
    case "message": return { kind: "draft", mode: "message" };
    case "request_only": return { kind: "draft", mode: "requestOnly" };
    default: {
        const message = String(preview?.message || "").trim();
        return { kind: "unavailable", message: message || DRAFT_COPY.unavailableFallback };
    }
    }
}

export function openWithMessage(api, owner, personId, body, { chatRequestId, messageRequestId }) {
    return api.request(`/users/${encodeURIComponent(owner)}/chats`, {
        method: "POST",
        body: JSON.stringify({
            member_user_ids: [String(personId)],
            name: null,
            client_request_id: chatRequestId,
            timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC",
            // ChatDraftDataSource.openWithMessage: drafts count as drafts.
            created_from: "new_chat_draft",
            initial_message: { body, client_request_id: messageRequestId },
        }),
    });
}

const firstName = (person) => String(person?.first_name || "").trim() || displayName(person);
const displayName = (person) => String(person?.display_name || person?.name || [person?.first_name, person?.last_name].filter(Boolean).join(" ") || (person?.username ? `@${person.username}` : "Someone")).trim();

/**
 * @param {object} options
 * @param {HTMLElement} options.screen the [data-chat-screen="draft"] section
 */
export function createChatDraft({ screen, api, getUserId, onOpened, onBack, onOpenProfile, feedback }) {
    let draft = null;

    function open(person, mode, message = null) {
        draft = {
            person, mode, message, text: "", sending: false, error: null,
            // Kept until a send succeeds: a retry after a lost response returns the same room and message.
            chatRequestId: crypto.randomUUID(), messageRequestId: crypto.randomUUID(), owner: String(getUserId() || ""),
        };
        render();
        if (mode === "message") requestAnimationFrame(() => screen.querySelector("[data-draft-text]")?.focus({ preventScroll: true }));
    }

    function close() { draft = null; screen.querySelector(".chat-draft-body").innerHTML = ""; }

    function render() {
        const body = screen.querySelector(".chat-draft-body");
        if (!draft) { body.innerHTML = ""; return; }
        const { person, mode } = draft;
        const first = firstName(person);
        const name = displayName(person);
        screen.querySelector("[data-draft-title]").textContent = name;
        const photo = safeMediaURL(person.profile_picture_url || person.avatar_url, api);
        const school = String(person.school_name || "").trim();
        const detail = [person.username ? `@${person.username}` : null, school || null].filter(Boolean).join(" · ");
        const headline = mode === "message" ? DRAFT_COPY.sayHi(first) : mode === "requestOnly" ? DRAFT_COPY.requestOnlyTitle(first) : draft.message;
        const error = draft.error ? `<div class="chat-draft-error" role="alert">${uiIcon("alert-circle-filled")}<span>${escapeChatHTML(draft.error)}</span><button type="button" data-draft-dismiss-error aria-label="Dismiss">${uiIcon("close")}</button></div>` : "";
        const bottom = mode === "message"
            ? `<p class="chat-draft-note">${escapeChatHTML(DRAFT_COPY.seesOnAccept(first))}</p>
               <form class="chat-draft-composer" data-draft-form><textarea data-draft-text rows="1" maxlength="2000" placeholder="Send a chat" aria-label="Send a chat">${escapeChatHTML(draft.text)}</textarea><button type="submit" data-haptic="medium" class="chat-draft-send" aria-label="Send" ${!draft.text.trim() || draft.sending ? "disabled" : ""}>${draft.sending ? '<span class="friends-spinner" aria-hidden="true"></span>' : uiIcon("send")}</button></form>`
            : mode === "requestOnly"
            ? `<p class="chat-draft-detail">${escapeChatHTML(DRAFT_COPY.requestOnlyDetail(first))}</p>
               <button type="button" class="primary-button chat-draft-request" data-haptic="medium" data-draft-request ${draft.sending ? 'disabled aria-busy="true"' : ""}>${draft.sending ? '<span class="friends-spinner" aria-hidden="true"></span>' : escapeChatHTML(DRAFT_COPY.sendFriendRequest)}</button>`
            : "";
        body.innerHTML = `<div class="chat-draft-intro">
                <button type="button" class="chat-draft-avatar" data-draft-profile aria-label="${escapeChatHTML(`${name}'s profile`)}">${photo ? `<img src="${escapeChatHTML(photo)}" alt="">` : `<span>${escapeChatHTML(Array.from(name)[0]?.toUpperCase() || "?")}</span>`}</button>
                <h2>${escapeChatHTML(name)}</h2>
                ${detail ? `<p class="chat-draft-line">${escapeChatHTML(detail)}</p>` : ""}
                <p class="chat-draft-headline" data-draft-headline>${escapeChatHTML(headline)}</p>
            </div>
            <div class="chat-draft-bottom">${error}${bottom}</div>`;
    }

    const stillMine = (current) => draft === current && String(getUserId() || "") === current.owner;

    // The first message: the request, the room and the message together.
    async function send() {
        const current = draft;
        const body = current?.text.trim();
        if (!current || current.mode !== "message" || current.sending || !body) return;
        // Never another account's text (a sign-out left this tab open).
        if (String(getUserId() || "") !== current.owner) return void close();
        current.sending = true; current.error = null; render();
        try {
            const chat = await openWithMessage(api, current.owner, current.person.user_id, body, current);
            if (!stillMine(current)) return;
            feedback?.("success");
            draft = null;
            await onOpened(chat?.chat || chat);
        } catch (error) {
            if (!stillMine(current)) return;
            current.sending = false;
            const code = error?.detail?.code;
            if (code === "chat_awaiting_acceptance" || code === "chat_add_first") {
                // Held after all (the preview went stale): only a request now.
                current.mode = "requestOnly";
                current.error = error?.detail?.message || error?.message || null;
            } else if (code === "friends_reach_unavailable" || code === "friendship_ended") {
                current.mode = "unavailable";
                current.message = error?.detail?.message || DRAFT_COPY.unavailableFallback;
            } else {
                current.error = userMessage(error, DRAFT_COPY.sendFailed);
            }
            render();
        }
    }

    // "Send friend request": the request (and its room, held), then the room.
    async function sendFriendRequest() {
        const current = draft;
        if (!current || current.mode !== "requestOnly" || current.sending) return;
        if (String(getUserId() || "") !== current.owner) return void close();
        current.sending = true; current.error = null; render();
        try {
            const outcome = await api.request(`/users/${encodeURIComponent(getUserId())}/people/requests`, {
                method: "POST",
                body: JSON.stringify({ user_id: String(current.person.user_id), timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC" }),
            });
            if (!stillMine(current)) return;
            const relation = outcome?.relation;
            if ((relation !== "requested" && relation !== "added") || !outcome?.chat_id) throw Object.assign(new Error(DRAFT_COPY.requestNotSent), { notSent: true });
            const chat = await api.getChat(getUserId(), outcome.chat_id);
            if (!stillMine(current)) return;
            feedback?.("success");
            draft = null;
            await onOpened(chat?.chat || chat);
        } catch (error) {
            if (!stillMine(current)) return;
            current.sending = false;
            current.error = error?.notSent || error?.status === 404 ? DRAFT_COPY.requestNotSent : userMessage(error, DRAFT_COPY.requestNotSent);
            render();
        }
    }

    screen.addEventListener("input", (event) => {
        if (!draft || !event.target.matches("[data-draft-text]")) return;
        draft.text = event.target.value;
        const button = screen.querySelector(".chat-draft-send");
        if (button) button.disabled = !draft.text.trim() || draft.sending;
    });
    // Return is a new line, as on iOS (a multi-line field never submits): the arrow sends.
    screen.addEventListener("submit", (event) => { if (event.target.matches("[data-draft-form]")) { event.preventDefault(); void send(); } });
    screen.addEventListener("click", (event) => {
        const target = event.target.closest("button");
        if (!target) return;
        if (target.matches("[data-draft-request]")) return void sendFriendRequest();
        if (target.matches("[data-draft-dismiss-error]")) { if (draft) { draft.error = null; render(); } return; }
        if (target.matches("[data-draft-profile], [data-draft-title-button]")) return void (draft && onOpenProfile?.(draft.person));
        if (target.matches("[data-draft-back]")) { close(); return void onBack(); }
    });

    return { open, close, get person() { return draft?.person || null; } };
}
