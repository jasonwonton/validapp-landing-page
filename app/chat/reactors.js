import { mediaImageMarkup } from "../media-url.js";
import { uiIcon } from "../ui-icons.js";
import { userMessage } from "../user-message.js";
import { CHAT_REACTIONS, compactChatTime, displayMember, escapeChatHTML as esc, safeMediaURL } from "./models.js";

function personRow(person, index, api, kind) {
    const name = displayMember(person);
    const initial = Array.from(name)[0].toUpperCase();
    const image = safeMediaURL(person.profile_picture_url_thumb, api) || safeMediaURL(person.profile_picture_url, api);
    const avatar = image ? mediaImageMarkup(image, { initials: initial }) : esc(initial);
    const time = compactChatTime(person.reacted_at);
    const reaction = CHAT_REACTIONS.find(([key]) => key === person.reaction_type)?.[1];
    const seen = kind === "readers" || (kind === "views" && person.opened);
    const label = kind === "readers" ? ` aria-label="${esc(name)}, seen"` : "";
    const detail = kind === "views" ? `<small>${person.opened ? Number(person.view_count || 1) + "×" : "Not opened"}</small>`
        : time ? `<time datetime="${esc(person.reacted_at)}">${time}</time>` : "";
    const badge = kind === "reactions" ? reaction || uiIcon("smile") : seen ? uiIcon("checkmark-circle-filled") : "";
    return `<button type="button" data-message-person="${index}"${label}>
        <span class="chat-avatar" aria-hidden="true">${avatar}</span>
        <span><strong>${esc(name)}</strong>${detail}</span>
        <b>${badge}</b>
    </button>`;
}

async function fetchPeople(api, item) {
    if (item.kind === "readers") return item.readers();
    if (item.kind === "views") {
        const response = await api.getChatViewOnceReceipts(item.viewer, item.chatId, item.messageId);
        if (response?.message_id !== item.messageId || !Array.isArray(response.members)) throw new Error();
        return response.members;
    }
    return api.getChatMessageReactors(item.viewer, item.chatId, item.messageId);
}

// Each opening owns its requests, including when someone closes and reopens
// the same message or switches from media receipts to ordinary readers.
export function bindMessagePeople({ dialog, api, ensureBlocks, isBlocked, openProfile }) {
    dialog.innerHTML = `<div class="chat-reactors-content">
        <header><span></span><strong></strong><button type="button" data-close-people>Done</button></header>
        <section aria-live="polite"></section></div>`;
    const body = dialog.querySelector("section");
    const heading = dialog.querySelector("header strong");
    let active = null;

    function close() {
        active = null;
        heading.textContent = "";
        body.replaceChildren();
        dialog.close();
    }

    const allowed = (item, person) => person?.user_id && !isBlocked(item.viewer, person.user_id)
        && (!item.eligible || item.eligible(person.user_id));

    function sync(item = active) {
        if (!item || item !== active) return false;
        if (!dialog.open || !item.current() || item.people.some(person => !allowed(item, person))) {
            close();
            return false;
        }
        return true;
    }

    async function load(item) {
        if (!sync(item)) return;
        const reactions = item.kind === "reactions";
        heading.textContent = reactions ? "Reactions" : item.kind === "views" ? "Opened by" : "Seen by";
        body.innerHTML = `<p class="chat-reactors-status">${reactions ? "Loading reactions…" : "Loading…"}</p>`;
        try {
            const ready = await ensureBlocks({ feed: true });
            if (!sync(item)) return;
            if (!ready) throw new Error();
            const people = await fetchPeople(api, item);
            if (!sync(item)) return;
            item.people = people.filter(person => allowed(item, person));
            if (item.kind === "readers") heading.textContent = "Seen by " + item.people.length;
            const empty = item.kind === "views" ? "No recipients yet." : "No one has read this yet.";
            body.innerHTML = item.people.length ? item.people.map((person, index) => personRow(person, index, api, item.kind)).join("")
                : reactions ? `<div class="chat-reactors-status">${uiIcon("smile")}<strong>No reactions yet</strong>Reactions to this message will appear here.</div>`
                : `<p class="chat-reactors-status">${empty}</p>`;
        } catch (error) {
            if (!sync(item)) return;
            body.innerHTML = `<div class="chat-reactors-status"><strong>${reactions ? "Couldn't load reactions" : "Couldn't load receipts"}</strong>
                <span>${esc(userMessage(error))}</span><button type="button" data-retry-people>Try again</button></div>`;
        }
    }

    dialog.addEventListener("click", event => {
        const button = event.target.closest("button");
        if (!button || !sync()) return;
        if (button.hasAttribute("data-close-people")) return close();
        if (button.hasAttribute("data-retry-people")) return void load(active);
        const person = active.people[button.dataset.messagePerson];
        if (!person) return;
        close();
        openProfile?.({
            user_id: person.user_id, first_name: person.first_name, last_name: person.last_name, username: person.username,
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
        body.scrollTop = 0;
        void load(active);
    } };
}
