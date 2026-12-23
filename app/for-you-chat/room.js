import { CHAT_REACTIONS } from "../chat/models.js";
import { uiIcon } from "../ui-icons.js";
import { esc } from "../for-you/view.js";
import { confirmSheet } from "../ui-dialogs.js";
import { chatActions } from "./actions.js";
import { showToast } from "../toast.js";
import { listen } from "./signals.js";
import { peerTitle } from "./peer-title.js";
import { composer } from "./composer.js";

const notices = {
    unsafe: "This message may not be safe. You don't have to answer. You can block or report them.",
    hurtful: "This message may be hurtful. You can block or report them.",
    inappropriate: "This message may be inappropriate or harmful. You can block or report them.",
};
const reactions = CHAT_REACTIONS.map(([, emoji]) => emoji);
const enc = encodeURIComponent;
const pageSize = 50;
const requestLimit = "Wait for a reply to send more.";
const readOnly = "You can no longer send messages in this chat.";
const action = (name, label, extra = "") => `<button type="button" data-do="${name}" ${extra}>${label}</button>`;

export function openRoom({ actor, host, valid, screen, read, write, block, back }, options, preview) {
    const pane = screen.querySelector(".dm-pane");
    pane.innerHTML = `<div class="dm-timeline"><div class="dm-scroll" tabindex="0" aria-label="Messages">
        <div data-messages></div></div>
        <button type="button" data-latest hidden><span></span>${uiIcon("down")}</button></div>
        <div data-typing hidden>Typing…</div><div data-error role="status">Loading…</div>
        <div data-controls aria-live="polite"></div><div data-menu hidden></div><form hidden></form>`;
    const $ = selector => pane.querySelector(selector);
    const scroll = $(".dm-scroll");
    const list = $("[data-messages]");
    const menu = $("[data-menu]");
    const controls = $("[data-controls]");
    const form = $("form");
    const error = $("[data-error]");
    const more = screen.querySelector("[data-options]");
    const title = peerTitle({ host, screen, actor, valid, back });
    const messages = new Map();
    const revealed = new Set();
    const reactionsDue = new Map();
    let latestBefore, latestDue = false, pagingHints, checkAt;
    const actions = chatActions({ actor, valid, write, block });
    const mine = msg => msg.sender_identity_id === actor;
    let room, path, before, selected, busy, loading, timer, readThrough = -1, inFlight = false;
    let version = 0, typingTimer, lastTyped = 0, refreshTimer;
    const typing = $("[data-typing]");
    const openId = options.requestId || crypto.randomUUID();
    const received = () => room.state === "request_received";
    let refusalLine;
    const writable = () => !refusalLine && room.can_send === true && !received() && !(room.state === "request_sent" && room.requests_left === 0);
    const canReact = () => room.state === "open" && writable();
    const hidden = msg => Boolean(msg.notice || msg.notice_kind) && !revealed.has(msg.id);
    const draft = composer({
        form, valid, room: () => room, send: payload => {
            if (!jump.hidden) latest();
            return write(path + "/messages", payload);
        },
        sentCount: () => [...messages.values()].filter(mine).length,
        onMessage(msg) {
            version++;
            messages.set(msg.id, msg);
            if (room.state === "request_sent" && room.requests_left > 0) room.requests_left--;
            render(true);
            refreshSoon();
        },
        onRefusal(err, quoteId) {
            if (quoteId) {
                withdraw(quoteId);
                refreshSoon();
                return false;
            }
            return refuseSending(err);
        },
    });

    function refuseSending(err) {
        if (!room) return false;
        const { code, message } = err.detail || {};
        if (err.status === 404 && code === "for_you_messaging_paused") {
            refusalLine = (typeof message === "string" && message.trim()) || "Messaging paused";
        } else if (err.status === 404 && code === "chat_unavailable") refusalLine = readOnly;
        else if (err.status === 409 && code === "request_limit") refusalLine = requestLimit;
        else return false;
        renderControls();
        refreshSoon();
        return true;
    }

    // Like ForYouChatJumpToLatest, latch once when leaving the newest rows.
    // Count from the actual timeline so pagination, replay and unsends are safe.
    const jump = $("[data-latest]");
    let newest, anchor;
    const gap = () => scroll.scrollHeight - scroll.clientHeight - scroll.scrollTop;
    const atBottom = () => gap() < 30;
    function updateJump(changed = false) {
        const away = room && scroll.clientHeight > 0 && gap() > 240;
        if (!away) {
            anchor = null;
            jump.hidden = true;
            return;
        }
        if (jump.hidden) anchor = newest;
        else if (!changed) return;
        const edge = messages.get(anchor);
        let count = 0;
        if (edge) for (const msg of messages.values()) {
            if (msg.sequence > edge.sequence && !mine(msg)) count++;
        }
        jump.querySelector("span").textContent = count === 1 ? "1 new message" : count ? `${Math.min(99, count)} new messages` : "";
        jump.setAttribute("aria-label", count ? `${count} new, jump to the latest message` : "Jump to the latest message");
        jump.hidden = false;
    }
    function latest() {
        if (!valid() || !room) return;
        scroll.scrollTop = scroll.scrollHeight;
        updateJump();
        void markRead();
    }
    jump.onclick = () => {
        scroll.focus({ preventScroll: true });
        latest();
    };
    async function markRead() {
        if (!room || received() || !valid() || inFlight || document.hidden || !atBottom() || screen !== [...document.querySelectorAll(".detail-screen:not(.hidden)")].at(-1)) return;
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
            ${revealed.has(msg.id) ? action("hide", "Hide") : ""}
            ${seen === msg ? "<small>Seen</small>" : ""}</div>`;
    }
    function withdraw(id) {
        // A page already in flight can still contain the withdrawn text.
        version++;
        revealed.delete(id);
        reactionsDue.delete(id);
        if (messages.delete(id)) render();
    }
    function reconcileSelection() {
        const visible = id => messages.has(id) && !hidden(messages.get(id));
        draft.reconcileReply(visible);
        if (selected && !visible(selected.id)) {
            selected = null;
            menu.hidden = true;
        }
    }
    function renderControls() {
        form.hidden = !writable();
        if (form.hidden) {
            typing.hidden = true;
            if (menu.querySelector("[data-do=reply], [data-do=react]")) {
                menu.hidden = true;
                menu.replaceChildren();
            }
        }
        if (received()) {
            const reason = refusalLine || (room.can_send !== true && readOnly);
            controls.innerHTML = `<p>${esc(reason || "@" + room.peer_username + " wants to message you.")}</p>
                <small>They won’t know you’ve seen it unless you accept.</small><div>${action("decline", "Decline")}${reason ? "" : action("accept", "Accept")}</div>`;
        } else if (refusalLine) controls.textContent = refusalLine;
        else if (room.state === "request_sent" && room.requests_left === 0) {
            controls.textContent = `Request sent. You can send more once @${room.peer_username} replies.`;
        } else if (room.can_send !== true) controls.textContent = readOnly;
        else if (room.state === "request_sent") {
            controls.textContent = Number.isSafeInteger(room.requests_left) && room.requests_left > 0
                ? `Message request · ${room.requests_left} left until @${room.peer_username} replies` : "Message request";
        } else controls.textContent = "";
    }
    function render(pin = atBottom(), prepend = false) {
        reconcileSelection();
        const oldHeight = scroll.scrollHeight;
        const oldTop = scroll.scrollTop;
        more.hidden = false;
        title.update(room);
        const sorted = [...messages.values()].sort((a, b) => a.sequence - b.sequence);
        newest = sorted.at(-1)?.id;
        const seen = sorted.findLast(m => mine(m) && m.sequence <= room.peer_read_sequence);
        const html = (before ? action("older", "Earlier messages") : "") + sorted.map(m => bubble(m, seen)).join("");
        if (list.innerHTML !== html) list.innerHTML = html || "<p>Say hi</p>";
        renderControls();
        if (prepend) scroll.scrollTop = oldTop + scroll.scrollHeight - oldHeight;
        else if (pin) scroll.scrollTop = scroll.scrollHeight;
        updateJump(true);
        void markRead();
    }

    // Re-read one affected history page at a time. The latest 50 rows do
    // not include reactions on messages reached through Earlier messages.
    async function refreshReactions(fresh) {
        const batch = new Map(reactionsDue);
        let end = 0;
        for (const id of batch.keys()) end = Math.max(end, messages.get(id)?.sequence || 0);
        if (!end) return reactionsDue.clear();
        const page = await read(path + "/messages", { before: end + 1 });
        if (!fresh() || document.hidden || busy || draft.busy() || !menu.hidden) return;
        const rows = new Map(page.messages.map(m => [m.id, m]));
        const top = scroll.getBoundingClientRect().top;
        const first = [...list.children].find(el => el.dataset.id && el.getBoundingClientRect().bottom > top);
        const y = first?.getBoundingClientRect().top;
        for (const [id, hint] of batch) {
            const message = messages.get(id);
            if (message && page.next_before && message.sequence < page.next_before) continue;
            if (reactionsDue.get(id) !== hint) continue;
            reactionsDue.delete(id);
            if (!message) continue;
            if (rows.has(id)) messages.set(id, rows.get(id));
            else {
                messages.delete(id);
                revealed.delete(id);
            }
        }
        const pin = atBottom();
        render(pin);
        if (first && !pin) {
            const row = list.querySelector(`[data-id="${CSS.escape(first.dataset.id)}"]`);
            if (row) scroll.scrollTop += row.getBoundingClientRect().top - y;
        }
    }
    async function load(mode = "latest") {
        const older = mode === "older";
        if (!valid() || document.hidden || loading || busy || draft.busy() || (older && !before)) return;
        // A send refusal invalidates an older grant, but a denial of
        // history from that same read still has to clear the room.
        const current = version, priorRefusal = refusalLine;
        const fresh = () => valid() && current === version && priorRefusal === refusalLine;
        loading = true;
        clearTimeout(timer);
        try {
            if (mode === "reactions") {
                await refreshReactions(fresh);
                if (reactionsDue.size) refreshSoon(false);
                return;
            }
            let next = room;
            if (!older) {
                latestDue = false;
                if (reactionsDue.size) refreshSoon(false);
                if (!path && preview) next = preview;
                else if (!path && options.peerId) next = await write("", { peer_identity_id: options.peerId, client_request_id: openId });
                else next = await read(path || "/" + enc(options.chatId));
            }
            if (!fresh() || document.hidden) return;
            if (!next.id || next.identity_id !== actor || (room && (room.id !== next.id || room.peer_identity_id !== next.peer_identity_id))
                || (options.chatId && options.chatId !== next.id) || (options.peerId && options.peerId !== next.peer_identity_id)) return back();
            // A revoked room header takes effect even if history is offline.
            if (room && !older && next.can_send === false && room.can_send) {
                room = next;
                renderControls();
            }
            path = "/" + enc(next.id);
            // New arrivals can push a reacted row off this page. Only
            // consume hints actually covered, and keep any arriving mid-read.
            const batch = !older && new Map(reactionsDue);
            if (older) pagingHints = new Set();
            const page = await read(path + "/messages", older ? { before } : {});
            if (!fresh() || busy || draft.busy()) return;
            const initial = !room;
            room = next;
            if (!older) {
                latestBefore = page.next_before;
                if (next.can_send === true) refusalLine = null;
                // Keep previously paged history, drop unsent messages in the refreshed range.
                for (const [id, m] of messages) {
                    if (page.next_before && m.sequence < page.next_before) continue;
                    if (batch.has(id) && reactionsDue.get(id) === batch.get(id)) reactionsDue.delete(id);
                    messages.delete(id);
                }
            }
            for (const msg of page.messages) {
                messages.set(msg.id, msg);
                if (pagingHints && (pagingHints.size > pageSize || pagingHints.has(msg.id))) reactionsDue.set(msg.id, msg);
            }
            if (pagingHints?.size && reactionsDue.size) refreshSoon(false);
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
                title.clear();
                list.replaceChildren();
                messages.clear();
                reactionsDue.clear();
                reconcileSelection();
                room = null;
                updateJump();
            } else if (priorRefusal !== refusalLine) return;
            error.innerHTML = `${esc(err.detail?.message || "Couldn't load messages.")} ${action("retry", "Try again")}`;
        } finally {
            pagingHints = null;
            loading = false;
            schedule(mode !== "latest");
        }
    }
    function schedule(keepDeadline = false) {
        clearTimeout(timer);
        // Only a latest-page load checks the room's current send permission.
        if (!keepDeadline || !checkAt) checkAt = performance.now() + 60000;
        if (room && valid() && !document.hidden) timer = setTimeout(() => {
            if (!busy && !draft.busy() && menu.hidden && !document.querySelector("dialog[open]")) void load();
            else schedule();
        }, Math.max(0, checkAt - performance.now()));
    }
    function refreshSoon(latest = true) {
        latestDue ||= latest;
        if (refreshTimer || document.hidden || !valid()) return;
        refreshTimer = setTimeout(() => {
            refreshTimer = null;
            if (loading || busy || draft.busy() || !menu.hidden) return refreshSoon(false);
            if (latestDue) void load();
            else if (reactionsDue.size) void load("reactions");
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
        if (event.type === "for_you_chat_message_deleted") withdraw(event.message_id);
        typing.hidden = true;
        if (event.type === "for_you_chat_reaction" && pagingHints && event.message_id
            && !messages.has(event.message_id) && (!event.sequence || event.sequence < before)) {
            // Keep one page of IDs while Earlier messages is in flight. If
            // more than 50 arrive, repair the returned page once as a whole.
            if (pagingHints.size <= pageSize) pagingHints.add(event.message_id);
            return;
        }
        if (event.type === "for_you_chat_reaction" && messages.has(event.message_id)) {
            reactionsDue.set(event.message_id, event);
            if (messages.get(event.message_id).sequence < latestBefore) return refreshSoon(false);
        }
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
        ] : [action("mute", room.muted ? "Unmute" : "Mute"), ...(received() ? [] : [action("unread", "Mark as unread")]),
            action("report", "Report"), action("block", "Block"), action("delete", "Delete chat")];
        const emojis = msg && canReact() ? reactions.map(emoji => action("react", emoji, `aria-pressed="${msg.my_reaction === emoji}"`)).join("") : "";
        menu.innerHTML = `${emojis ? `<div>${emojis}</div>` : ""}${choices.join("")}${action("cancel", "Cancel")}`;
        menu.hidden = false;
        menu.querySelector("button").focus();
    }
    async function act(name, msg, button) {
        const item = path + "/messages/" + enc(msg?.id);
        if (name === "reply") return draft.replyTo(msg);
        if (name === "show" || name === "hide") {
            if (name === "show") revealed.add(msg.id);
            else revealed.delete(msg.id);
            render();
            return;
        }
        if (name === "unsend" || name === "remove") {
            const unsend = name === "unsend";
            const title = unsend ? "Unsend this message?" : "Delete for me?";
            const message = unsend ? "This removes it for both of you." : "They’ll still see this message.";
            if (!await confirmSheet({ title, message, confirmLabel:unsend ? "Unsend" : "Delete", destructive:true, className:"fy-dm-action-sheet" }) || !valid()) return;
            await write(item + (unsend ? "" : "/for-me"), {}, "DELETE");
            if (!valid()) return;
            withdraw(msg.id);
        } else if (name === "react") {
            const emoji = button.textContent;
            const remove = emoji === msg.my_reaction;
            const next = await write(item + "/reaction", remove ? {} : { emoji }, remove ? "DELETE" : "PUT");
            if (!valid() || !messages.has(msg.id)) return;
            messages.set(msg.id, remove ? { ...msg, my_reaction: null } : next);
            render();
        } else {
            const result = await actions.run(room, name, { messageId:msg?.id });
            if (!valid() || !result) return;
            if (result.name === "accept") {
                readThrough = -1;
                busy = false;
                if (loading) refreshSoon();
                else await load();
            } else if (result.name === "mute") {
                room = result.updated;
                title.update(room);
                renderControls();
                showToast(room.muted ? "Muted" : "Unmuted");
            } else back();
        }
    }
    more.onclick = () => { if (!busy && room) showMenu(null); };
    pane.onclick = async e => {
        const button = e.target.closest("[data-do]");
        if (!button || !valid() || busy) return;
        const name = button.dataset.do;
        if (name === "retry" || name === "older") return load(name === "older" ? "older" : "latest");
        if (!room || (name === "accept" && (refusalLine || !received() || room.can_send !== true))) return;
        if ((name === "react" && !canReact()) || (name === "reply" && !writable())) return;
        const msg = menu.contains(button) ? selected : messages.get(button.closest("[data-id]")?.dataset.id);
        if (name === "message") return showMenu(msg);
        menu.hidden = true;
        if (name === "cancel") return;
        version++;
        button.disabled = true;
        busy = true;
        try { await act(name, msg, button); }
        catch (err) {
            if (!valid() || (name === "accept" && refuseSending(err))) return;
            showToast(err.detail?.message || "Couldn't do that. Try again.");
        }
        finally { busy = false; button.disabled = false; }
    };
    scroll.onscroll = () => { updateJump(); void markRead(); };
    const resize = new ResizeObserver(() => updateJump());
    resize.observe(scroll);
    document.addEventListener("visibilitychange", onVisibility);
    void load();
    return () => {
        title.clear();
        actions.close();
        stop();
        clearTimeout(timer);
        clearTimeout(typingTimer);
        clearTimeout(refreshTimer);
        resize.disconnect();
        scroll.onscroll = jump.onclick = pane.onclick = more.onclick = null;
        document.removeEventListener("visibilitychange", onVisibility);
    };
}
