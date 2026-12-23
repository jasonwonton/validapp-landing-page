import { mediaImageMarkup } from "../media-url.js";
import { uiIcon } from "../ui-icons.js";
import { userMessage } from "../user-message.js";
import { CHAT_REACTIONS, compactChatTime, displayMember, escapeChatHTML as esc, safeMediaURL } from "./models.js";

function reactorRow(person, index, api) {
    const name = displayMember(person);
    const initial = Array.from(name)[0].toUpperCase();
    const image = safeMediaURL(person.profile_picture_url_thumb, api) || safeMediaURL(person.profile_picture_url, api);
    const emoji = CHAT_REACTIONS.find(([key]) => key === person.reaction_type)?.[1];
    const time = compactChatTime(person.reacted_at);
    return `<button type="button" data-reactor="${index}">
        <span class="chat-avatar" aria-hidden="true">${image ? mediaImageMarkup(image, { initials: initial }) : esc(initial)}</span>
        <span><strong>${esc(name)}</strong>${time ? `<time datetime="${esc(person.reacted_at)}">${time}</time>` : ""}</span>
        <b>${emoji || uiIcon("smile")}</b>
    </button>`;
}

// The dialog is reused, including when a person closes and reopens the
// same message. Each opening owns just its own requests and visible people.
export function bindMessageReactors({ dialog, api, ensureBlocks, isBlocked, openProfile }) {
    dialog.innerHTML = `<div class="chat-reactors-content">
        <header><span></span><strong>Reactions</strong><button type="button" data-close-reactors>Done</button></header>
        <section aria-live="polite"></section></div>`;
    const body = dialog.querySelector("section");
    let active = null;

    function close() {
        active = null;
        body.replaceChildren();
        dialog.close();
    }

    function sync(item = active) {
        if (!item || item !== active) return false;
        if (!dialog.open || !item.current() || item.people.some(person => isBlocked(item.viewer, person.user_id))) {
            close();
            return false;
        }
        return true;
    }

    async function load(item) {
        if (!sync(item)) return;
        body.innerHTML = '<p class="chat-reactors-status">Loading reactions…</p>';
        try {
            const ready = await ensureBlocks({ feed: true });
            if (!sync(item)) return;
            if (!ready) throw new Error();
            const people = await api.getChatMessageReactors(item.viewer, item.chatId, item.messageId);
            if (!sync(item)) return;
            item.people = people.filter(person => person?.user_id && !isBlocked(item.viewer, person.user_id));
            body.innerHTML = item.people.length ? item.people.map((person, index) => reactorRow(person, index, api)).join("")
                : `<div class="chat-reactors-status">${uiIcon("smile")}<strong>No reactions yet</strong>Reactions to this message will appear here.</div>`;
        } catch (error) {
            if (!sync(item)) return;
            body.innerHTML = `<div class="chat-reactors-status"><strong>Couldn't load reactions</strong>
                <span>${esc(userMessage(error))}</span><button type="button" data-retry-reactors>Try again</button></div>`;
        }
    }

    dialog.addEventListener("click", event => {
        const button = event.target.closest("button");
        if (!button || !sync()) return;
        if (button.hasAttribute("data-close-reactors")) return close();
        if (button.hasAttribute("data-retry-reactors")) return void load(active);
        const person = active.people[button.dataset.reactor];
        if (!person) return;
        close();
        openProfile?.({
            user_id: person.user_id, first_name: person.first_name, last_name: person.last_name,
            profile_picture_url: safeMediaURL(person.profile_picture_url, api),
            profile_picture_url_thumb: safeMediaURL(person.profile_picture_url_thumb, api),
        });
    });
    dialog.addEventListener("close", () => { if (!dialog.open) close(); });
    window.addEventListener("valid:blocked-people-updated", () => sync());
    window.addEventListener("valid:session-expired", close);
    window.addEventListener("valid:signed-out", close);
    window.addEventListener("pagehide", close);

    return { close, sync, show(scope) {
        if (!scope.current()) return;
        active = { ...scope, people: [] };
        dialog.showModal();
        void load(active);
    } };
}
