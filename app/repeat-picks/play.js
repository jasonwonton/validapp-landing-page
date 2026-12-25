// The voter's private offer is independent of the anonymous mutual match.
import { BLOCK_CHANGE_EVENT } from "../api.js";
import { escapeChatHTML, safeMediaURL, SAY_HI_WAVE } from "../chat/models.js";
import { mediaImageMarkup } from "../media-url.js";
import { uiIcon } from "../ui-icons-more.js";
import { ensureStyles, validId } from "./shared.js";

let active;

export function offer(api, prompt, enabled, openChat) {
    const { target_user_id: target, first_name: first, pick_count: count } = prompt;
    const viewer = api.user?.id;
    if (!enabled() || !viewer || !validId(target) || target === viewer || typeof first !== "string" ||
        !first.trim() || !Number.isSafeInteger(count) || count < 2) return;
    if (active?.keep()) return;
    active?.close();
    ensureStyles();

    const card = document.createElement("section");
    card.className = "play-repeat-pick";
    const initials = Array.from(first.trim())[0].toUpperCase();
    const avatar = safeMediaURL(prompt.avatar_url, api);
    card.innerHTML = `<span aria-hidden="true">${avatar ? mediaImageMarkup(avatar, { initials }) : escapeChatHTML(initials)}</span>
        <div aria-live="polite"><strong></strong><small></small></div>
        <button type="button" class="play-repeat-close" aria-label="Close">${uiIcon("close")}</button>
        <button type="button" class="play-repeat-action">👋 Say hi</button>`;
    const button = card.querySelector(".play-repeat-action");
    const title = card.querySelector("strong");
    const note = card.querySelector("small");
    const name = first.trim();
    title.textContent = `You've picked ${name} ${count} times this week`;
    note.textContent = "They won't see your picks";

    // One pair per offer. A lost reply must not create a second room or wave.
    const chatRequestId = crypto.randomUUID();
    const messageRequestId = crypto.randomUUID();
    let chat, sending = false, untouched = true;
    const current = () => active?.close === close && enabled() && api.user?.id === viewer;
    const deadline = Date.now() + 12_000;
    const timer = setTimeout(close, 12_000);
    function close() {
        if (active?.close !== close) return;
        clearTimeout(timer);
        removeEventListener(BLOCK_CHANGE_EVENT, sync);
        removeEventListener("valid:blocked-people-updated", sync);
        removeEventListener("valid:config-refreshed", sync);
        removeEventListener("valid:signed-out", close);
        document.removeEventListener("visibilitychange", sync);
        active = null;
        card.remove();
    }
    function sync() {
        if (!current() || (untouched && Date.now() >= deadline)) close();
    }
    active = { close, keep: () => current() && (sending || Boolean(chat)) };
    addEventListener(BLOCK_CHANGE_EVENT, sync);
    addEventListener("valid:blocked-people-updated", sync);
    addEventListener("valid:config-refreshed", sync);
    addEventListener("valid:signed-out", close);
    document.addEventListener("visibilitychange", sync);
    card.querySelector(".play-repeat-close").onclick = close;
    button.onclick = async () => {
        sync();
        if (!current() || sending) return;
        if (chat) {
            close();
            return openChat(chat.id);
        }
        window.ValidPreferences?.haptic?.("light");
        untouched = false;
        clearTimeout(timer);
        sending = button.disabled = true;
        button.setAttribute("aria-busy", "true");
        note.textContent = "They won't see your picks";
        try {
            const room = await api.createChat(viewer, [target], null, chatRequestId, "repeat_pick_play");
            if (!current()) return close();
            if (!validId(room?.id) || room.status === "closed" || room.has_viewer_blocked_member ||
                !["accepted", "invited"].includes(room.membership_status)) throw new Error();
            // An incoming invitation stays an invitation until explicitly accepted.
            if (room.membership_status === "accepted") {
                await api.sendChatMessage(viewer, room.id, {
                    body: SAY_HI_WAVE, client_request_id: messageRequestId, reply_to_message_id: null,
                });
                if (!current()) return close();
            }
            chat = room;
            title.textContent = room.membership_status === "accepted" ? `You said hi to ${name} 👋` : `${name} invited you to chat`;
            button.textContent = "Open";
            button.classList.add("open");
        } catch {
            if (!current()) return close();
            note.textContent = "Didn't send. Try again";
        } finally {
            sending = button.disabled = false;
            button.removeAttribute("aria-busy");
        }
    };
    document.querySelector("#playPanel").append(card);
}
