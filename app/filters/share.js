// A filter's share sheet (iPhone CameraFilterFriendsSheet): its link to
// friends in a chat, through the phone's own share sheet, or copied. Each
// finished share counts once (usage.js). A photo just taken with a filter uses
// the same sheet (openPhotoShare); the camera sends it. The words are the iPhone's.
//
// Sending to friends needs `context.chatAPI`, app/api.js's client; without it
// the sheet is the sharing options alone.
import { chatPersonSubtitle, mergeChatPeople } from "../chat/people.js";
import { isGroupChatSummary, normalizeChat, safeMediaURL } from "../chat/models.js";
import { schoolPeople } from "../classmate-directory.js";
import { mediaImageMarkup } from "../media-url.js";
import { userMessage } from "../user-message.js";
import { action, chip, COPY as SHARED, make, openSheet, ownerOf, spinner, thumbnail } from "./page.js";
import { storyCardSection } from "./story-card.js";
import { createFilterUsage, SHARED as SHARED_EVENT } from "./usage.js";

const COPY = Object.freeze({
    friends: "Send to friends", sentTitle: "Sent", back: "Go back",
    more: "More sharing options", copy: "Copy link", copied: "Link copied.", open: "Open share sheet",
    search: "Search friends", recent: "Recent chats", chats: "Chats", results: "Search results", start: "Start a chat with", people: "People",
    none: "No one to send to yet.", noMatches: "No matches.", startFailed: "Couldn't start a chat. Try again.", done: "Done",
});
const LINK_COPY = Object.freeze({ kind: SHARED.filter, options: "Share filter", chooseApp: "Choose an app for this filter link." });
const PHOTO_COPY = Object.freeze({ kind: "Photo", name: "Your photo", options: "Share photo", chooseApp: "Choose an app for this photo." });
const RECENT = 6, CHAT_PAGES = 5, CHAT_PAGE = 100, PEOPLE_BATCH = 50, STARTS = 6;

export const sendTitle = (names) => (names.length === 1 ? `Send to ${names[0]}` : names.length ? `Send to ${names.length} chats` : "Send");
/** CameraFilterFriendsSheet.recentChats: the strip above the list; none while searching, or when it would hold every chat with no one else to list. */
export function recentChats({ chats, people }, query) {
    if (query.trim()) return [];
    const strip = chats.slice(0, RECENT);
    return strip.length === chats.length && !people.length ? [] : strip;
}

/**
 * CameraFilterLinkDelivery: each chat is told once. Sending again after a
 * failure keeps the request ids, so an answer that was lost isn't a second message.
 */
export function createLinkDelivery(newId = () => crypto.randomUUID()) {
    const ids = new Map(), sent = new Set();
    return {
        sent,
        async deliver(chatIds, send) {
            for (const chatId of chatIds) {
                if (sent.has(chatId)) continue;
                if (!ids.has(chatId)) ids.set(chatId, newId());
                await send(chatId, ids.get(chatId));
                sent.add(chatId);
            }
        },
    };
}
/** Unfinished sends, kept past the sheet: one for each account and filter. */
const deliveries = new Map();

const activity = (chat) => Date.parse(chat.last_message_at) || Date.parse(chat.updated_at) || 0;

/** Chats newest first, and people with no chat yet: nobody blocked, and nobody new without the block list (as camera/send-to.js). */
async function readRecipients(api, userId, signal) {
    const chatRows = async () => {
        const rows = [];
        for (let page = 0; page < CHAT_PAGES; page++) {
            const answer = await api.getChats(userId, CHAT_PAGE, page * CHAT_PAGE), items = Array.isArray(answer) ? answer : answer?.items || [];
            rows.push(...items);
            if (items.length < CHAT_PAGE) break;
        }
        return rows;
    };
    const [chatAnswer, classmates, contacts, blocked] = await Promise.allSettled([chatRows(), schoolPeople(api, userId, signal), api.getAllContacts?.(userId), api.getBlockedUsers?.(userId)]);
    const chats = (chatAnswer.value || []).map(normalizeChat).filter((chat) => chat.membership_status === "accepted" && chat.has_viewer_blocked_member !== true).sort((a, b) => activity(b) - activity(a));
    const blockedId = (person) => person?.user_id || person?.id || person?.blocked_user_id;
    if (!Array.isArray(blocked.value) || blocked.value.some((person) => !blockedId(person))) return { chats, people: [] };
    const out = new Set(blocked.value.map((person) => String(blockedId(person))));
    for (const chat of chats) if (!isGroupChatSummary(chat)) for (const member of chat.member_previews || []) out.add(String(member.user_id));
    const people = mergeChatPeople((classmates.value || []).filter((person) => person?.user_id || person?.id), Array.isArray(contacts.value) ? contacts.value : [], userId)
        .filter((person) => !out.has(person.id))
        .sort((a, b) => Number(b.contact) - Number(a.contact) || Number(b.school_mate) - Number(a.school_mate) || b.mutual - a.mutual || a.name.localeCompare(b.name));
    return { chats, people };
}

/** A filter's link. @returns {{ close(): void }} */
export const openFilterShare = (context, { filter, extra = null }) => openShare(context, { filter, extra });

/**
 * A photo just taken with `filter` on. People chosen get their chats here, as
 * for a link; then the sheet goes and `send` has the camera send the photo to
 * `chatIds`, as on the iPhone, where the camera closes with no "Sent" step.
 * `people` is always empty (they are chats by then) and `story` false: a Valid
 * Story is Post it's. `story: false` in the options leaves out the story card.
 * `host`: the camera's review, as the camera's own part is hidden by then.
 * @param {{ host?: Element, photo: { blob: Blob, thumbnail?: Blob | null }, filter: object, story?: boolean, send: (to: { chatIds: string[], people: [], story: false }) => void }} options
 * @returns {{ close(): void }}
 */
export const openPhotoShare = (context, { host = context.host, photo, filter, story = true, send }) => openShare(context, { host, filter, photo, story, sendPhoto: send });

function openShare(context, { host = context.host, filter, extra = null, photo = null, story = false, sendPhoto = null }) {
    const api = context.chatAPI || null, owner = ownerOf(context), userId = api ? String(api.user?.id || owner) : owner;
    const usage = context.usage || createFilterUsage({ api: context.api });
    const state = { view: api ? "friends" : "options", loading: true, query: "", sending: false, message: "", limit: PEOPLE_BATCH, recipients: { chats: [], people: [] }, chosen: new Map(), started: new Map(), startIds: new Map() };
    const sheet = openSheet({
        host, className: "filter-sheet filter-share", labelledby: "filter-share-title",
        onBack: () => { if (state.sending) return true; if (state.view !== "options" || !api) return false; show(state.before || "friends"); return true; },
    });
    const { signal } = sheet, current = () => !signal.aborted && ownerOf(context) === owner;
    const words = photo ? PHOTO_COPY : LINK_COPY;
    const photoFile = photo && new File([photo.blob], `valid-${Date.now()}.jpg`, { type: photo.blob.type || "image/jpeg" });
    // Where the browser has no share sheet, a link can still be copied; a photo has Save under the camera's review.
    const system = photo ? Boolean(navigator.canShare?.({ files: [photoFile] })) : typeof navigator.share === "function";

    // The parts that stay while others change.
    const heading = make("h2", { id: "filter-share-title", tabindex: "-1" }), leave = make("button", { onclick: () => { if (state.view === "options" && api) show(state.before || "friends"); else void sheet.close(); } });
    const header = make("header", { className: "filter-share-header" }, [heading, leave]);
    const card = make("div", { className: "filter-share-card" }, [photo ? photoPlate() : thumbnail(filter, { art: true }), make("span", {}, [make("small", { text: words.kind }), make("strong", { text: photo ? words.name : filter.name })])]);
    const message = make("p", { className: "filter-share-message", role: "status" });
    const chosenRow = make("div", { className: "filter-share-chosen" }), results = make("div", { className: "filter-share-list" });
    const field = make("input", { type: "text", inputmode: "search", enterkeyhint: "search", placeholder: COPY.search, "aria-label": COPY.search, autocomplete: "off", autocapitalize: "none", spellcheck: "false", oninput: () => { state.query = field.value; state.limit = PEOPLE_BATCH; drawList(); } });
    const clear = make("button", { icon: "close-circle-filled", "aria-label": SHARED.clearSearch, onclick: () => { state.query = field.value = ""; drawList(); field.focus(); } });
    const send = action("", () => void submit());
    const chips = make("div", { className: "filter-share-chips" }, [(system || !photo) && chip(COPY.more, { onclick: () => show("options") }), !photo && chip(COPY.copy, { onclick: () => void copy() })]);
    const storyCard = photo && story && filter ? storyCardSection({
        photo: photo.blob, filter, username: api?.user?.username, signal, onShared: shared, haptic: context.haptic,
        own: async () => (await context.api.mine()).some(({ id }) => id === filter.id),
    }) : null;
    const scroll = make("div", { className: "filter-scroll" });

    function photoPlate() {
        const url = URL.createObjectURL(photo.thumbnail || photo.blob);
        signal.addEventListener("abort", () => URL.revokeObjectURL(url), { once: true });
        return make("span", { className: "filter-plate is-photo", "aria-hidden": "true" }, [make("img", { src: url, alt: "", decoding: "async" })]);
    }
    function shared() { void usage.report(filter.id, [SHARED_EVENT]); }
    function say(text) { state.message = message.textContent = text; }
    function show(view) {
        if (view === "options") state.before = state.view;
        state.view = view;
        say("");
        const options = view === "options", sent = view === "sent";
        sheet.dialog.classList.toggle("is-fitted", options || sent);
        sheet.dialog.classList.toggle("is-sent", sent);
        heading.textContent = sent ? COPY.sentTitle : options ? words.options : COPY.friends;
        const goesBack = options && api;
        leave.innerHTML = ""; leave.append(...make("i", { icon: goesBack ? "back" : "close" }).childNodes);
        leave.setAttribute("aria-label", goesBack ? COPY.back : SHARED.close);
        leave.disabled = state.sending;
        // `extra`: a filter just made has its Show in Explore row under Send.
        const footer = make("footer", { className: "filter-share-send" }, [message, send, extra]);
        if (options) {
            scroll.replaceChildren(card, ...(system ? [make("p", { text: words.chooseApp }), action(COPY.open, () => void openSystem())] : []), ...(photo ? [] : [make("button", { className: "filter-quiet", text: COPY.copy, onclick: () => void copy() })]), message);
        } else if (sent) {
            scroll.replaceChildren(card, message, make("button", { className: "filter-quiet", text: COPY.more, onclick: () => show("options") }), action(COPY.done, () => void sheet.close()));
        } else {
            scroll.replaceChildren(...(storyCard ? [storyCard] : []), card, ...(chips.children.length ? [chips] : []), chosenRow, make("div", { className: "filter-search", icon: "search" }, [field, clear]), results);
        }
        sheet.dialog.replaceChildren(header, scroll, ...(options || sent ? [] : [footer]));
        if (!options && !sent) drawList();
        if (sheet.dialog.open) heading.focus({ preventScroll: true });
    }

    const names = () => [...state.chosen.values()].map(({ name }) => name);
    const chatRow = (chat) => ({ key: `chat:${chat.id}`, id: chat.id, name: chat.display_name, image: chat.chat_photo_url || chat.pair_profile_picture_url || chat.member_previews?.[0]?.profile_picture_url });
    const personRow = (person) => ({ key: `person:${person.id}`, id: person.id, name: person.name, person: true, image: person.avatar, line: chatPersonSubtitle(person, false) });
    function toggle(row) {
        if (state.sending) return;
        if (!state.chosen.delete(row.key)) state.chosen.set(row.key, row);
        drawList();
    }
    function avatar(row) {
        const holder = make("span", { className: "filter-share-avatar", "aria-hidden": "true" }), image = safeMediaURL(row.image, api), initial = row.name.trim().slice(0, 1).toUpperCase() || "V";
        if (image) holder.innerHTML = mediaImageMarkup(image, { initials: initial }); else holder.textContent = initial;
        return holder;
    }
    function drawList() {
        const { chats, people } = state.recipients, query = state.query.trim().toLowerCase().replace(/^@/, "");
        const matches = (...words) => !query || words.some((word) => String(word || "").toLowerCase().includes(query));
        const strip = recentChats(state.recipients, state.query), inStrip = new Set(strip.map(({ id }) => id)), focused = document.activeElement?.dataset?.shareRow;
        const listed = chats.filter((chat) => !inStrip.has(chat.id) && matches(chat.display_name)).map(chatRow), found = people.filter((person) => matches(person.name, person.username)).map(personRow);
        const title = (text) => make("h3", { text });
        const line = (row) => {
            const on = state.chosen.has(row.key), mark = make("span", { className: "filter-share-mark", icon: on ? "checkmark-circle-filled" : "circle-outline", "aria-hidden": "true" });
            const button = make("button", { className: "filter-share-row", "aria-pressed": String(on), disabled: state.sending, onclick: () => toggle(row) }, [avatar(row), make("span", {}, [make("strong", { text: row.name }), row.line && make("small", { text: row.line })]), mark]);
            button.dataset.shareRow = row.key;
            return button;
        };
        clear.hidden = !state.query;
        chosenRow.hidden = !state.chosen.size;
        chosenRow.replaceChildren(...[...state.chosen.values()].map((row) => make("button", { icon: "close-circle-filled", text: row.name, "aria-label": `Remove ${row.name}`, disabled: state.sending, onclick: () => toggle(row) })));
        for (const button of chips.children) button.disabled = state.sending;
        results.replaceChildren(...(state.loading ? [spinner()] : [
            strip.length && title(COPY.recent),
            strip.length && make("div", { className: "filter-share-strip" }, strip.map((chat) => {
                const row = chatRow(chat), on = state.chosen.has(row.key);
                const button = make("button", { "aria-pressed": String(on), disabled: state.sending, onclick: () => toggle(row) }, [avatar(row), on && make("span", { className: "filter-share-picked", icon: "checkmark-circle-filled", "aria-hidden": "true" }), make("span", { text: row.name })]);
                button.dataset.shareRow = row.key;
                return button;
            })),
            listed.length && title(query ? COPY.results : COPY.chats), ...listed.map(line),
            found.length && title(listed.length ? COPY.start : COPY.people), ...found.slice(0, state.limit).map(line),
            !strip.length && !listed.length && !found.length && make("p", { className: "filter-share-none", text: query ? COPY.noMatches : COPY.none }),
        ].filter(Boolean)));
        send.textContent = sendTitle(names());
        send.disabled = !state.chosen.size || state.sending;
        send.toggleAttribute("aria-busy", state.sending);
        leave.disabled = state.sending;
        if (focused) results.querySelector(`[data-share-row="${CSS.escape(focused)}"]`)?.focus({ preventScroll: true });
    }
    // People past the first fifty come as the list is scrolled.
    scroll.addEventListener("scroll", () => {
        if (state.view !== "friends" || state.limit >= state.recipients.people.length || scroll.scrollHeight - scroll.scrollTop - scroll.clientHeight > 600) return;
        state.limit += PEOPLE_BATCH;
        drawList();
    }, { passive: true });

    async function copy() {
        try { await navigator.clipboard.writeText(filter.shareURL); } catch (error) { return say(userMessage(error)); }
        say(COPY.copied);
        shared();
    }
    async function openSystem() {
        // A photo that leaves this way isn't a share of its filter.
        try { if (photo) await navigator.share({ files: [photoFile] }); else { await navigator.share({ url: filter.shareURL }); shared(); } } catch (error) { if (error?.name !== "AbortError" && current()) say(userMessage(error)); }
    }

    /** One chat for each chosen person, six at a time; ones started already are kept for another try. */
    async function startChats(people) {
        const queue = people.filter(({ id }) => !state.started.has(id));
        await Promise.all(Array.from({ length: Math.min(STARTS, queue.length) }, async () => {
            while (queue.length && current()) {
                const { id } = queue.shift();
                if (!state.startIds.has(id)) state.startIds.set(id, crypto.randomUUID());
                try { state.started.set(id, normalizeChat(await api.createChat(userId, [id], null, state.startIds.get(id))).id); } catch (_) { /* Said below. */ }
            }
        }));
        return people.every(({ id }) => state.started.has(id));
    }
    async function submit() {
        if (state.sending || !state.chosen.size) return;
        const chosen = [...state.chosen.values()], said = names();
        state.sending = true;
        say("");
        drawList();
        try {
            if (!await startChats(chosen.filter(({ person }) => person))) { if (current()) say(COPY.startFailed); return; }
            const chatIds = chosen.map(({ id, person }) => (person ? state.started.get(id) : id));
            if (photo) {
                if (!current()) return;
                await sheet.close();
                if (ownerOf(context) === owner) void sendPhoto({ chatIds, people: [], story: false });
                return;
            }
            const key = `${owner}:${filter.id}`, delivery = deliveries.get(key) || createLinkDelivery();
            deliveries.set(key, delivery);
            await delivery.deliver(chatIds, async (chatId, requestId) => {
                if (ownerOf(context) !== owner) throw new Error("");
                await api.sendChatMessage(userId, chatId, { body: filter.shareURL, client_request_id: requestId, reply_to_message_id: null });
            });
            deliveries.delete(key);
            shared();
            if (!current()) return;
            state.sending = false;
            show("sent");
            say(`Sent to ${new Intl.ListFormat(undefined, { style: "long", type: "conjunction" }).format(said)}.`);
        } catch (error) { if (current()) say(userMessage(error)); } finally {
            state.sending = false;
            if (current() && state.view === "friends") drawList();
        }
    }

    show(state.view);
    if (api) void readRecipients(api, userId, signal).then((recipients) => { if (!current()) return; state.recipients = recipients; state.loading = false; if (state.view === "friends") drawList(); });
    return { close: () => void sheet.close() };
}
