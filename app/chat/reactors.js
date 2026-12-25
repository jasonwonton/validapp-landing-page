import { mediaImageMarkup } from "../media-url.js";
import { uiIcon } from "../ui-icons-more.js";
import { userMessage } from "../user-message.js";
import { compactChatTime, displayMember, escapeChatHTML as esc, safeMediaURL } from "./models.js";

function personRow(person, index, api, kind, mark) {
    const name = displayMember(person);
    const initial = Array.from(name)[0].toUpperCase();
    const image = safeMediaURL(person.profile_picture_url_thumb, api) || safeMediaURL(person.profile_picture_url, api);
    const avatar = image ? mediaImageMarkup(image, { initials: initial }) : esc(initial);
    const time = compactChatTime(person.reacted_at);
    const label = kind === "readers" ? ` aria-label="${esc(name)}, seen"` : "";
    const detail = time ? `<time datetime="${esc(person.reacted_at)}">${time}</time>` : "";
    const badge = kind === "reactions" ? mark?.(person) || uiIcon("smile") : uiIcon("checkmark-circle-filled");
    return `<div class="chat-reactor-row"><button type="button" data-message-person="${index}"${label}>
        <span class="chat-avatar" aria-hidden="true">${avatar}</span>
        <span><strong>${esc(name)}</strong>${detail}</span></button>
        <b>${badge}</b>
        ${kind === "reactions" ? `<span class="add-slot" data-add-slot="${esc(person.user_id)}" hidden></span>` : ""}
    </div>`;
}

async function fetchPeople(api, item) {
    if (item.kind === "readers") return item.readers();
    return api.getChatMessageReactors(item.viewer, item.chatId, item.messageId);
}

// Each opening owns its requests, including when someone closes and reopens
// the same message or switches from reactions to readers.
export function bindMessagePeople({ dialog, api, ensureBlocks, isBlocked, openProfile, mark, onDrawn, offerAdds }) {
    dialog.innerHTML = `<div class="chat-reactors-content">
        <header><span></span><strong></strong><button type="button" data-close-people>Done</button></header>
        <section aria-live="polite"></section></div>`;
    const body = dialog.querySelector("section");
    const heading = dialog.querySelector("header strong");
    let active = null;

    function close() {
        active?.life.abort();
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
        heading.textContent = reactions ? "Reactions" : "Seen by";
        body.innerHTML = `<p class="chat-reactors-status">${reactions ? "Loading reactions…" : "Loading…"}</p>`;
        try {
            const ready = await ensureBlocks({ feed: true });
            if (!sync(item)) return;
            if (!ready) throw new Error();
            const people = await fetchPeople(api, item);
            if (!sync(item)) return;
            item.people = people.filter(person => allowed(item, person));
            if (item.kind === "readers") heading.textContent = "Seen by " + item.people.length;
            body.innerHTML = item.people.length ? item.people.map((person, index) => personRow(person, index, api, item.kind, mark)).join("")
                : reactions ? `<div class="chat-reactors-status">${uiIcon("smile")}<strong>No reactions yet</strong>Reactions to this message will appear here.</div>`
                : `<p class="chat-reactors-status">No one has read this yet.</p>`;
            onDrawn?.();
            item.adds?.fill();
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
        active?.life.abort();
        const item = active = { ...scope, people: [], life: new AbortController() };
        dialog.showModal();
        body.scrollTop = 0;
        void load(item);
        if (item.kind !== "reactions") return;
        void offerAdds?.({
            root: body, noticesAfter: body, signal: item.life.signal, current: () => active === item && dialog.open && item.current(),
            find: id => { const person = item.people.find(reactor => reactor.user_id === id); return person ? { person } : null; },
        })?.then(adds => { item.adds = adds; }, () => null);
    } };
}
