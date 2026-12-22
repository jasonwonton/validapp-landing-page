import { CHAT_REACTIONS } from "../chat/models.js";
import { esc } from "../for-you/view.js";
import { confirmSheet } from "../ui-dialogs.js";
import { reportChat } from "../safety/index.js";
import { showToast } from "../toast.js";
import { listen } from "./signals.js";
import { composer } from "./composer.js";

const notices = {
    unsafe: "This message may not be safe. You don't have to answer. You can block or report them.",
    hurtful: "This message may be hurtful. You can block or report them.",
    inappropriate: "This message may be inappropriate or harmful. You can block or report them.",
};
const reactions = CHAT_REACTIONS.map(([, emoji]) => emoji);
const enc = encodeURIComponent;
const action = (name, label, extra = "") => `<button type="button" data-do="${name}" ${extra}>${label}</button>`;

export function openRoom({ actor, host, valid, screen, read, write, back }, options, preview) {
    const pane = screen.querySelector(".dm-pane");
    pane.innerHTML = `<div class="dm-scroll" tabindex="0" aria-label="Messages">
        <div data-messages></div></div>
        <div data-typing hidden>Typing…</div><div data-error role="status">Loading…</div>
        <div data-controls></div><div data-menu hidden></div><form hidden></form>`;
    const $ = selector => pane.querySelector(selector);
    const scroll = $(".dm-scroll");
    const list = $("[data-messages]");
    const menu = $("[data-menu]");
    const controls = $("[data-controls]");
    const form = $("form");
    const error = $("[data-error]");
    const more = screen.querySelector("[data-options]");
    const messages = new Map();
    const revealed = new Set();
    const mine = msg => msg.sender_identity_id === actor;
    let room, path, before, selected, busy, loading, timer, readThrough = -1, inFlight = false;
    let version = 0, typingTimer, lastTyped = 0, refreshTimer;
    const typing = $("[data-typing]");
    const openId = options.requestId || crypto.randomUUID();
    const received = () => room.state === "request_received";
    const writable = () => room.can_send && !received() && !(room.state === "request_sent" && room.requests_left === 0);
    const hidden = msg => Boolean(msg.notice || msg.notice_kind) && !revealed.has(msg.id);
    const draft = composer({
        form, valid, room: () => room, send: payload => write(path + "/messages", payload),
        sentCount: () => [...messages.values()].filter(mine).length,
        onMessage(msg) {
            version++;
            messages.set(msg.id, msg);
            if (room.state === "request_sent" && room.requests_left > 0) room.requests_left--;
            render(true);
            refreshSoon();
        },
        onRefusal(code) {
            if (["request_limit", "chat_unavailable", "for_you_messaging_paused"].includes(code)) refreshSoon();
        },
    });

    const atBottom = () => scroll.scrollHeight - scroll.clientHeight - scroll.scrollTop < 30;
    async function markRead() {
        if (!room || !valid() || inFlight || document.hidden || !atBottom() || screen !== [...document.querySelectorAll(".detail-screen:not(.hidden)")].at(-1)) return;
        const through = Math.max(0, ...Array.from(messages.values(), m => m.sequence));
        if (through <= readThrough || !through) return;
        inFlight = true;
        try {
            await write(path + "/read", { through_sequence: through });
            readThrough = through;
        } catch (_) { /* The next refresh retries the visible range. */ }
        finally { inFlight = false; }
    }
    function bubble(msg, seen) {
        if (hidden(msg)) {
            return `<div class="dm-notice" data-id="${esc(msg.id)}">${esc(notices[msg.notice_kind] || notices.inappropriate)}
                <div>${action("show", "Show")}${action("block", "Block")}${action("report", "Report")}</div></div>`;
        }
        const quote = msg.reply_to;
        const original = messages.get(quote?.id);
        const preview = quote && original && !hidden(original) ? `<small>${esc(quote.body_preview)}</small>` : quote ? "<small>Reply</small>" : "";
        const reacts = [msg.my_reaction, msg.their_reaction].filter(Boolean);
        return `<div class="dm-line${mine(msg) ? " mine" : ""}" data-id="${esc(msg.id)}">
            ${action("message", `${preview}<span dir="auto">${esc(msg.body)}</span>${reacts.length ? `<em>${esc(reacts.join(" "))}</em>` : ""}`)}
            ${seen === msg ? "<small>Seen</small>" : ""}</div>`;
    }
    function render(pin = atBottom(), prepend = false) {
        const oldHeight = scroll.scrollHeight;
        const oldTop = scroll.scrollTop;
        more.hidden = false;
        screen.querySelector("[data-title]").textContent = "@" + room.peer_username;
        const sorted = [...messages.values()].sort((a, b) => a.sequence - b.sequence);
        const seen = sorted.findLast(m => mine(m) && m.sequence <= room.peer_read_sequence);
        const html = (before ? action("older", "Earlier messages") : "") + sorted.map(m => bubble(m, seen)).join("");
        if (list.innerHTML !== html) list.innerHTML = html || "<p>Say hi</p>";
        form.hidden = !writable();
        if (received() && room.can_send) {
            controls.innerHTML = `<p>Accept this message request?</p>${action("decline", "Decline")}${action("accept", "Accept")}`;
        } else if (room.state === "request_sent" && room.requests_left === 0) {
            controls.textContent = "Wait for a reply to send more.";
        } else if (!room.can_send) {
            controls.textContent = "You can no longer send messages in this chat.";
        } else {
            controls.textContent = room.state === "request_sent" ? "Message request" : "";
        }
        if (prepend) scroll.scrollTop = oldTop + scroll.scrollHeight - oldHeight;
        else if (pin) scroll.scrollTop = scroll.scrollHeight;
        void markRead();
    }

    async function load(older = false) {
        if (!valid() || document.hidden || loading || busy || draft.busy() || (older && !before)) return;
        const current = version;
        loading = true;
        clearTimeout(timer);
        try {
            let next = room;
            if (!older) {
                if (!path && preview) next = preview;
                else if (!path && options.peerId) next = await write("", { peer_identity_id: options.peerId, client_request_id: openId });
                else next = await read(path || "/" + enc(options.chatId));
            }
            if (!valid() || document.hidden || current !== version) return;
            if (!next.id || next.identity_id !== actor || (room && room.id !== next.id) || (options.chatId && options.chatId !== next.id)
                || (options.peerId && options.peerId !== next.peer_identity_id)) return back();
            path = "/" + enc(next.id);
            const page = await read(path + "/messages", older ? { before } : {});
            if (!valid() || current !== version || busy || draft.busy()) return;
            const initial = !room;
            room = next;
            if (!older) {
                // Keep previously paged history, drop unsent messages in the refreshed range.
                for (const [id, m] of messages) {
                    if (!page.next_before || m.sequence >= page.next_before) messages.delete(id);
                }
            }
            for (const msg of page.messages) messages.set(msg.id, msg);
            if (older || initial || !page.next_before || page.next_before <= before) before = page.next_before;
            error.replaceChildren();
            render(initial || atBottom(), older);
        } catch (err) {
            if (!valid() || current !== version) return;
            if (err.status === 403 || err.status === 404) {
                form.hidden = true;
                controls.replaceChildren();
                menu.hidden = true;
                more.hidden = true;
                list.replaceChildren();
                messages.clear();
                room = null;
            }
            error.innerHTML = `${esc(err.detail?.message || "Couldn't load messages.")} ${action("retry", "Try again")}`;
        } finally {
            loading = false;
            schedule();
        }
    }
    function schedule() {
        clearTimeout(timer);
        if (room && valid() && !document.hidden) timer = setTimeout(() => {
            if (!busy && !draft.busy() && menu.hidden && !document.querySelector("dialog[open]")) void load();
            else schedule();
        }, 60000);
    }
    function refreshSoon() {
        if (refreshTimer || document.hidden || !valid()) return;
        refreshTimer = setTimeout(() => {
            refreshTimer = null;
            if (loading || busy || draft.busy() || !menu.hidden) return refreshSoon();
            void load();
        }, 400);
    }
    const stop = listen({ host, actor, valid }, event => {
        if (!room || (event.for_you_chat_id && event.for_you_chat_id !== room.id)) return;
        if (event.type === "for_you_chat_typing") {
            if (event.actor_identity_id !== room.peer_identity_id || !writable()) return;
            typing.hidden = false;
            clearTimeout(typingTimer);
            typingTimer = setTimeout(() => { typing.hidden = true; }, 4500);
            return;
        }
        if (event.type === "for_you_chat_read" && event.actor_identity_id === actor) return;
        if (event.type === "for_you_chat_message_deleted" && messages.delete(event.message_id)) {
            draft.remove(event.message_id);
            menu.hidden = true;
            render();
        }
        typing.hidden = true;
        refreshSoon();
    });
    form.addEventListener("input", event => {
        if (document.hidden || !room || room.state !== "open" || !writable() || !event.target.value.trim()) return;
        if (Date.now() - lastTyped < 3500) return;
        lastTyped = Date.now();
        void write(path + "/typing").catch(() => {});
    });
    function onVisibility() {
        if (document.hidden) { clearTimeout(timer); typing.hidden = true; }
        else void load();
    }
    function showMenu(msg) {
        selected = msg;
        const choices = msg ? [
            ...(writable() ? [action("reply", "Reply")] : []),
            ...(mine(msg) ? [action("unsend", "Unsend")] : [action("report", "Report")]),
            action("remove", "Delete for me"),
        ] : [action("mute", room.muted ? "Unmute" : "Mute"), action("unread", "Mark as unread"),
            action("report", "Report"), action("block", "Block"), action("delete", "Delete chat")];
        const emojis = msg && writable() ? reactions.map(emoji => action("react", emoji, `aria-pressed="${msg.my_reaction === emoji}"`)).join("") : "";
        menu.innerHTML = `${emojis ? `<div>${emojis}</div>` : ""}${choices.join("")}${action("cancel", "Cancel")}`;
        menu.hidden = false;
        menu.querySelector("button").focus();
    }
    async function act(name, msg, button) {
        const item = path + "/messages/" + enc(msg?.id);
        if (name === "reply") return draft.replyTo(msg);
        if (name === "show") { revealed.add(msg.id); render(); return; }
        if (name === "report") {
            const ok = await reportChat({ chatName: "@" + room.peer_username, submit: (reason, { category }) =>
                write(path + "/report", { reason, category, ...(msg && { message_id: msg.id }) }) });
            if (ok && valid()) showToast("Report sent");
            return;
        }
        const prompts = {
            block: [`Block @${room.peer_username}?`, "This hides all their profiles and ends your follows.", "Block"],
            decline: ["Decline this request?", "", "Decline"],
            unsend: ["Unsend this message?", "This removes it for both of you.", "Unsend"],
            remove: ["Delete for me?", "They’ll still see this message.", "Delete"],
            delete: ["Delete this chat?", "They’ll still see the messages.", "Delete"],
        };
        if (prompts[name]) {
            const [title, message, confirmLabel] = prompts[name];
            if (!await confirmSheet({ title, message, confirmLabel, destructive: true }) || !valid()) return;
        }
        if (name === "block") {
            await write(path + "/block", {}, "PUT");
            if (valid()) { back(); host.blockOwner(room.peer_identity_id); }
        } else if (name === "decline" || name === "unread" || name === "delete") {
            if (name === "delete") await write(path + "/for-me", {}, "DELETE");
            else await write(path + "/" + name, {}, name === "unread" ? "PUT" : "POST");
            if (valid()) back();
        } else if (name === "accept") {
            await write(path + "/accept");
            if (valid()) {
                readThrough = -1;
                busy = false;
                if (loading) refreshSoon();
                else await load();
            }
        } else if (name === "mute") {
            room = await write(path + "/notifications", { muted: !room.muted }, "PUT");
            if (valid()) showToast(room.muted ? "Muted" : "Unmuted");
        } else if (name === "react") {
            const emoji = button.textContent;
            const remove = emoji === msg.my_reaction;
            const next = await write(item + "/reaction", remove ? {} : { emoji }, remove ? "DELETE" : "PUT");
            if (!valid()) return;
            messages.set(msg.id, remove ? { ...msg, my_reaction: null } : next);
            render();
        } else if (name === "unsend" || name === "remove") {
            await write(item + (name === "remove" ? "/for-me" : ""), {}, "DELETE");
            if (!valid()) return;
            messages.delete(msg.id);
            draft.remove(msg.id);
            render();
        }
    }
    more.onclick = () => { if (!busy && room) showMenu(null); };
    pane.onclick = async e => {
        const button = e.target.closest("[data-do]");
        if (!button || !valid() || busy) return;
        const name = button.dataset.do;
        if (name === "retry" || name === "older") return load(name === "older");
        if (!room) return;
        const msg = menu.contains(button) ? selected : messages.get(button.closest("[data-id]")?.dataset.id);
        if (name === "message") return showMenu(msg);
        menu.hidden = true;
        if (name === "cancel") return;
        version++;
        button.disabled = true;
        busy = true;
        try { await act(name, msg, button); }
        catch (err) { if (valid()) showToast(err.detail?.message || "Couldn't do that. Try again."); }
        finally { busy = false; button.disabled = false; }
    };
    scroll.onscroll = markRead;
    document.addEventListener("visibilitychange", onVisibility);
    void load();
    return () => {
        stop();
        clearTimeout(timer);
        clearTimeout(typingTimer);
        clearTimeout(refreshTimer);
        pane.onclick = more.onclick = null;
        document.removeEventListener("visibilitychange", onVisibility);
    };
}
