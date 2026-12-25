// The parent view's Chats (ParentChatsView.swift, ParentForYouChatsSection.swift):
// the read-only note, the child's rooms with their last message, their For
// You profiles' rooms as handles, and one room's text with Report beside
// each message. Reading here sends no read receipt and shows no composer.

import { actionSheet } from "../safety/action-sheet.js";
import { CHATS_COPY as COPY, VIEW_COPY } from "./copy.js";
import { avatar, button, errorLine, h, icon, spinner } from "./dom.js";
import { errorText, mergeMessages } from "./model.js";
import { isStale } from "./client.js";
import { openReport } from "./report.js";

export function chatsTab(ctx) {
    const { client, childId } = ctx;
    const name = ctx.child().first_name;
    const state = { rooms: null, error: "", forYou: [], forYouError: "", reading: false };
    const body = h("div", { class: "parents-chats" });
    const usable = () => ctx.alive() && body.isConnected;

    async function load() {
        if (state.reading) return;
        state.reading = true;
        render();
        try {
            state.rooms = (await client.chats(childId)).chats || [];
            state.error = "";
        } catch (error) {
            if (isStale(error)) return;
            state.error = errorText(error, COPY.loadFailed);
            if (error.status === 403) ctx.lost();
        }
        if (!usable()) return;
        try {
            state.forYou = (await client.forYouChats(childId)).chats || [];
            state.forYouError = "";
        } catch (error) {
            if (isStale(error)) return;
            // No profiles, or a server without the route: nothing to show.
            const none = error.status === 404 || error.status === 403;
            if (none) state.forYou = [];
            state.forYouError = none ? "" : errorText(error, COPY.forYouFailed);
        } finally {
            state.reading = false;
            if (usable()) render();
        }
    }

    function render() {
        const loading = state.reading && state.rooms === null;
        const rooms = state.rooms || [];
        const focused = body.contains(document.activeElement) ? document.activeElement.dataset.room : null;
        body.replaceChildren(...[
            h("p", { class: "parents-note" }, icon("lock"), h("span", { text: COPY.readOnly })),
            rooms.length > 0 && h("ul", { class: "parents-list", role: "list" }, rooms.map((room) => h("li", {}, roomRow(room, client.messages)))),
            (state.forYou.length > 0 || state.forYouError) && h("section", { class: "parents-for-you-chats", "aria-labelledby": "parentsForYouChats" },
                h("h3", { id: "parentsForYouChats", text: COPY.forYouTitle }),
                h("p", { class: "parents-muted", text: COPY.forYouSubtitle(name) }),
                state.forYouError && errorLine(state.forYouError),
                h("ul", { class: "parents-list", role: "list" }, state.forYou.map((room) => h("li", {}, roomRow(room, client.forYouMessages, COPY.forYouAs(name, room.identity_username)))))),
            loading && spinner(VIEW_COPY.loading),
            state.error && errorLine(state.error),
            state.error && button({ class: "secondary-button parents-retry", text: VIEW_COPY.tryAgain, on: { click: () => void load() } }),
            !loading && !state.error && state.rooms && !rooms.length && !state.forYou.length && !state.reading && h("p", { class: "parents-empty", text: COPY.empty }),
        ].filter(Boolean));
        if (focused) body.querySelector(`[data-room="${CSS.escape(focused)}"]`)?.focus({ preventScroll: true });
    }

    function roomRow(room, read, as = null) {
        const open = () => ctx.push({ title: room.name, build: () => messagesScreen(ctx, room, read) });
        return button({ class: "parents-row", data: { room: room.id }, on: { click: open } },
            avatar({ title: room.name.replace(/^@/, "") }),
            h("span", { class: "parents-row-copy" },
                h("strong", { dir: "auto", text: room.name }),
                as && h("small", { class: "parents-row-as", text: as }),
                room.preview && h("small", { dir: "auto", text: room.preview })),
            h("span", { class: "parents-row-chevron" }, icon("chevron")));
    }

    return { title: COPY.title(name), body, shown: () => void load(), refresh: load };
}

/** One room’s text, oldest first, an earlier page at a time. */
function messagesScreen(ctx, room, read) {
    const state = { messages: [], before: null, loading: false, loaded: false, error: "" };
    const list = h("ul", { class: "parents-messages", role: "list" });
    const top = h("div", { class: "parents-messages-top" });
    const foot = h("div", {});
    const body = h("div", { class: "parents-room" }, top, list, foot);
    const drawn = new Map();

    async function load(before) {
        if (state.loading) return;
        Object.assign(state, { loading: true, error: "" });
        render();
        try {
            const page = await read(ctx.childId, room.id, before);
            state.messages = mergeMessages(state.messages, page);
            state.before = page.next_before ?? null;
        } catch (error) {
            if (isStale(error)) return;
            state.error = errorText(error, COPY.messagesFailed);
            if (error.status === 403) ctx.lost();
        }
        Object.assign(state, { loading: false, loaded: true });
        if (ctx.alive() && body.isConnected) render({ earlier: before !== null });
    }

    function render({ earlier = false } = {}) {
        const scroller = body.parentElement;
        const height = scroller?.scrollHeight || 0;
        const offset = scroller?.scrollTop || 0;
        for (const message of state.messages) if (!drawn.has(message.id)) drawn.set(message.id, messageRow(message));
        list.replaceChildren(...state.messages.map((message) => drawn.get(message.id)));
        const more = top.querySelector("button");
        if (state.before === null) top.replaceChildren();
        else if (more) more.disabled = state.loading;
        else top.append(button({ class: "parents-earlier", disabled: state.loading, text: COPY.earlier, on: { click: () => void load(state.before) } }));
        foot.replaceChildren(...[
            state.loading && spinner(VIEW_COPY.loading),
            state.error && errorLine(state.error),
            state.error && button({ class: "secondary-button parents-retry", text: VIEW_COPY.tryAgain, on: { click: () => void load(state.messages.length ? state.before : null) } }),
            state.loaded && !state.messages.length && !state.error && !state.loading && h("p", { class: "parents-empty", text: COPY.noMessages }),
        ].filter(Boolean));
        // What was being read stays where it was.
        if (earlier && scroller) scroller.scrollTop = offset + scroller.scrollHeight - height;
    }

    function messageRow(message) {
        const menu = button({ class: "parents-message-more", "aria-label": COPY.messageOptions(message.sender), "aria-haspopup": "dialog", on: { click: () => void options(message) } }, icon("more"));
        return h("li", { class: "parents-message", data: { message: message.id } },
            h("div", {}, h("small", { dir: "auto", text: message.sender }), h("p", { dir: "auto", text: message.body })), menu);
    }

    async function options(message) {
        const choice = await actionSheet({ title: COPY.messageMenu(message.sender), cancelLabel: VIEW_COPY.cancel, actions: [{ value: "report", label: COPY.reportMessage, icon: "flag-line", destructive: true }] });
        if (choice === "report" && ctx.alive()) await openReport({ client: ctx.client, childId: ctx.childId, target: { kind: "chat_message", itemId: message.id, summary: `${message.sender}: ${message.body}` } });
    }

    void load(null);
    return body;
}
