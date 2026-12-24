import { CHAT_REACTIONS } from "../chat/models.js";
import { uiIcon } from "../ui-icons-more.js";
import { avatarMarkup, esc, onAvatarError } from "../for-you/view.js";
import { confirmSheet } from "../ui-dialogs.js";
import { chatActions } from "./actions.js";
import { showToast } from "../toast.js";
import { listen } from "./signals.js";
import { peerTitle } from "./peer-title.js";
import { bindMessageGestures } from "./gestures.js";
import { receipts, timeBreak } from "./rows.js";
import { reconcileKeyedElements } from "../keyed-list.js";
import { composer } from "./composer.js";
import { ensureLiftStyles, openLifted } from "../chat/message-lift.js";

// ForYouChatCantSendFooter: why there is no message box.
const cantSend = (icon, text) => `<span class="dm-cant-send">${uiIcon(icon)}<span>${esc(text)}</span></span>`;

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

function requestPanel(room, actor, reason) {
    const handle = "@" + room.peer_username;
    const avatar = avatarMarkup({ avatar_url: room.peer_avatar_url }, { size: "row" });
    const profile = room.peer_identity_id && room.peer_identity_id !== actor && room.peer_username
        ? action("peer", avatar, `aria-label="${esc(handle)}’s profile" data-haptic="selection"`) : avatar;
    const decision = (name, label) => action(name, label,
        `class="fy-follow-button${name === "accept" ? " is-primary" : ""}" aria-description="${esc(handle)}’s request"`);
    return `<fieldset aria-label="Message request">
        <div class="dm-request-peer">${profile}<div>${esc(handle)} wants to message you.<small>Not a mutual · From For You</small></div></div>
        <div class="dm-request-note">${uiIcon("eye-slash")}<span>They won’t know you’ve seen it unless you accept.</span></div>
        ${reason ? `<p>${esc(reason)}</p>` : ""}
        <div class="dm-request-actions">${reason ? "" : decision("accept", "Accept")}${decision("decline", "Decline")}</div>
        <div class="dm-request-safety">${action("block", "Block")}${action("report", "Report")}</div>
    </fieldset>`;
}

export function openRoom({ actor, host, valid, screen, read, write, block, drafts, back, push }, options, preview) {
    const pane = screen.querySelector(".dm-pane");
    pane.innerHTML = `<div class="dm-timeline"><div class="dm-scroll" tabindex="0" aria-label="Messages">
        <div data-messages></div></div>
        <button type="button" data-latest hidden><span></span>${uiIcon("down")}</button></div>
        <div data-typing hidden>Typing…</div><div data-error role="status">Loading…</div>
        <div data-controls aria-live="polite"></div><div data-menu hidden></div><form hidden></form>
        <dialog class="chat-message-actions" aria-label="Message actions" tabindex="-1"></dialog>`;
    ensureLiftStyles();
    const $ = selector => pane.querySelector(selector);
    const scroll = $(".dm-scroll");
    const list = $("[data-messages]");
    const menu = $("[data-menu]");
    const messageMenu = $("dialog.chat-message-actions");
    let held = null; // a message's menu while it is open
    const controls = $("[data-controls]");
    controls.addEventListener("error", onAvatarError, true);
    const form = $("form");
    const error = $("[data-error]");
    const more = screen.querySelector("[data-options]");
    const title = peerTitle({ host, screen, actor, valid, back, push });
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
    let olderFailed = false;
    let refusalLine, delivery, highlightTimer;
    const writable = () => !refusalLine && room.can_send === true && !received() && !(room.state === "request_sent" && room.requests_left === 0);
    const canReact = () => room.state === "open" && writable();
    const hidden = msg => Boolean(msg.notice || msg.notice_kind) && !revealed.has(msg.id);
    const draft = composer({
        form, valid, mine, room: () => room,
        remember: text => drafts.keep(room, text),
        onDelivery(next) {
            delivery = next;
            if (valid() && room) render(Boolean(next) || atBottom());
        },
        send: payload => {
            if (!jump.hidden) latest();
            return write(path + "/messages", payload);
        },
        sentCount: () => [...messages.values()].filter(mine).length,
        onMessage(msg) {
            version++;
            delivery = null;
            const replay = messages.has(msg.id);
            messages.set(msg.id, msg);
            if (!replay && room.state === "request_sent" && room.requests_left > 0) room.requests_left--;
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
    function timestamp(msg, previous) {
        const stamp = timeBreak(msg, previous);
        return stamp ? `<time datetime="${esc(msg.created_at)}">${esc(stamp)}</time>` : "";
    }
    function quoteMarkup(quote) {
        if (!quote) return "";
        const original = messages.get(quote.id);
        // Older pages, a withdrawn original and a safety notice are never
        // a source of preview text, even when a response includes it.
        if (!original || hidden(original)) return '<small class="dm-unavailable">Reply</small>';
        const author = (quote.from_me ?? mine(original)) ? "You" : "@" + room.peer_username;
        return `<button type="button" data-quote="${esc(original.id)}"><small><b>${esc(author)}</b><span dir="auto">${esc(quote.body_preview || "Original message unavailable")}</span></small></button>`;
    }
    function bubble(msg, previous, { seen, sent }) {
        const time = timestamp(msg, previous);
        if (hidden(msg)) {
            return `<div class="dm-line dm-hidden" data-id="${esc(msg.id)}">${time}<div class="dm-notice">${esc(notices[msg.notice_kind] || notices.inappropriate)}
                <div>${action("show", "Show")}${action("block", "Block")}${action("report", "Report")}</div></div></div>`;
        }
        const reacts = [msg.my_reaction, msg.their_reaction].filter(Boolean);
        const state = seen === msg ? "Seen" : sent === msg ? "Sent" : "";
        return `<div class="dm-line${mine(msg) ? " mine" : ""}" data-id="${esc(msg.id)}">${time}
            <div class="dm-bubble">${quoteMarkup(msg.reply_to)}${action("message", `<span dir="auto">${esc(msg.body)}</span>${reacts.length ? `<em>${esc(reacts.join(" "))}</em>` : ""}`)}</div>
            ${revealed.has(msg.id) ? action("hide", "Hide") : ""}
            ${state ? `<small class="dm-state">${state}</small>` : ""}</div>`;
    }
    function pendingBubble(previous) {
        const { sending, body, replyId } = delivery;
        const original = messages.get(replyId);
        const preview = original && !hidden(original) ? quoteMarkup({ id: replyId, body_preview: original.body }) : "";
        const content = `<span class="dm-outgoing" dir="auto">${esc(body)}</span>
            <small class="dm-state">${sending ? "Sending…" : "Didn’t send · Tap to try again"}</small>`;
        return `<div class="dm-line mine dm-pending">${timestamp(delivery, previous)}${preview}
            ${sending ? content : action("retry-send", content, 'aria-label="Try again"') + action("discard", "Delete")}</div>`;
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
            closeMenu();
        }
    }
    function introPrompt() {
        if (!writable()) return "";
        // Before the first send a request can still look like an open room.
        // Only the originating profile or follow row knows how it was opened.
        if (room.state === "request_sent" || (room.state === "open" && options.opensAsRequest === true)) {
            const left = room.requests_left ?? 3; // ForYouChatRoomModel.requestMessages
            if (!Number.isSafeInteger(left) || left <= 0) return "";
            return `Send a message request. They’ll see it in Requests, and you can send ${left} ${left === 1 ? "message" : "messages"} until they reply.`;
        }
        return room.state === "open" && options.opensAsRequest === false ? "You’re mutuals. Say hi!" : "";
    }
    function renderControls() {
        form.hidden = !writable();
        // A revoked header can arrive while the history read is offline.
        if (!messages.size && !before && (!delivery || form.hidden)) {
            reconcileKeyedElements(list, [{ key: "empty", html: title.intro(introPrompt()) }]);
        }
        if (form.hidden) {
            drafts.forget(room.id);
            typing.hidden = true;
            list.querySelector(".dm-pending")?.remove();
            if (held && messageMenu.querySelector("[data-do=reply], [data-do=react]")) closeMenu();
        }
        if (received()) {
            const reason = refusalLine || (room.can_send !== true && readOnly);
            // Preserve the focused control through live message refreshes.
            if (!controls.firstElementChild) controls.replaceChildren();
            reconcileKeyedElements(controls, [{ key: "request", html: requestPanel(room, actor, reason) }]);
            controls.firstElementChild.disabled = Boolean(busy);
        } else if (refusalLine) controls.innerHTML = cantSend(refusalLine === readOnly ? "lock-filled" : refusalLine === requestLimit ? "paperplane-filled" : "pause-circle-filled", refusalLine);
        else if (room.state === "request_sent" && room.requests_left === 0) {
            controls.innerHTML = cantSend("paperplane-filled", `Request sent. You can send more once @${room.peer_username} replies.`);
        } else if (room.can_send !== true) controls.innerHTML = cantSend("lock-filled", readOnly);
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
        const pending = delivery && writable();
        const markers = receipts(sorted, room, mine, pending);
        const entries = sorted.map((msg, i) => ({ key: msg.id, html: bubble(msg, sorted[i-1], markers) }));
        // Older messages load as the top comes near; only a failure needs a tap.
        if (before) entries.unshift({ key: "earlier", html: olderFailed
            ? `<div class="dm-earlier">Couldn't load messages. ${action("older", "Try again")}</div>`
            : '<div class="dm-earlier"><span class="fy-spinner fy-spinner-dark" role="img" aria-label="Loading"></span></div>' });
        if (pending) entries.push({ key: "pending", html: pendingBubble(sorted.at(-1)) });
        if (entries.length) reconcileKeyedElements(list, entries);
        renderControls();
        if (prepend) scroll.scrollTop = oldTop + scroll.scrollHeight - oldHeight;
        else if (pin) scroll.scrollTop = scroll.scrollHeight;
        updateJump(true);
        void markRead();
    }

    // Re-read one affected history page at a time. The latest 50 rows do
    // not include reactions on messages from earlier pages.
    async function refreshReactions(fresh) {
        const batch = new Map(reactionsDue);
        let end = 0;
        for (const id of batch.keys()) end = Math.max(end, messages.get(id)?.sequence || 0);
        if (!end) return reactionsDue.clear();
        const page = await read(path + "/messages", { before: end + 1 });
        if (!fresh() || document.hidden || busy || draft.busy() || menuOpen()) return;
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
                || (options.chatId && options.chatId !== next.id) || (options.peerId && options.peerId !== next.peer_identity_id)) {
                drafts.forget(room?.id || options.chatId);
                return back();
            }
            // A revoked room header takes effect even if history is offline.
            if (next.can_send !== true || next.state === "request_received") drafts.forget(next.id);
            if (room && !older && next.can_send === false && room.can_send) {
                room = next;
                renderControls();
            }
            path = "/" + enc(next.id);
            screen.dataset.forYouChat = next.id;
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
            const asked = before;
            if (older || initial || !page.next_before || page.next_before <= before) before = page.next_before;
            olderFailed = false;
            if (older && before >= asked) before = null; // No progress: stop there.
            error.replaceChildren();
            // Wait for both room authorization and history. Later page
            // refreshes must never overwrite what the user is typing.
            if (initial && writable()) draft.restore(drafts.read(room));
            render(initial || atBottom(), older);
        } catch (err) {
            if (!valid() || current !== version) return;
            if (err.status === 403 || err.status === 404) {
                drafts.forget(room?.id || options.chatId);
                if (options.peerId) drafts.forgetPeer(options.peerId);
                draft.clear();
                form.hidden = true;
                controls.replaceChildren();
                closeMenu();
                more.hidden = true;
                title.clear();
                list.replaceChildren();
                messages.clear();
                reactionsDue.clear();
                reconcileSelection();
                room = null;
                updateJump();
            } else if (priorRefusal !== refusalLine) return;
            else if (older) {
                olderFailed = true;
                return render(false, true);
            }
            error.innerHTML = `${esc(err.detail?.message || "Couldn't load messages.")} ${action("retry", "Try again")}`;
        } finally {
            pagingHints = null;
            loading = false;
            schedule(mode !== "latest");
            loadNear();
        }
    }
    // ForYouChatRoomScreen: the oldest row coming near brings the page before it.
    function loadNear() {
        if (room && before && !olderFailed && scroll.clientHeight > 0 && scroll.scrollTop < 200) void load("older");
    }
    function schedule(keepDeadline = false) {
        clearTimeout(timer);
        // Only a latest-page load checks the room's current send permission.
        if (!keepDeadline || !checkAt) checkAt = performance.now() + 60000;
        if (room && valid() && !document.hidden) timer = setTimeout(() => {
            if (!busy && !draft.busy() && !menuOpen() && !document.querySelector("dialog[open]")) void load();
            else schedule();
        }, Math.max(0, checkAt - performance.now()));
    }
    function refreshSoon(latest = true) {
        latestDue ||= latest;
        if (refreshTimer || document.hidden || !valid()) return;
        refreshTimer = setTimeout(() => {
            refreshTimer = null;
            if (loading || busy || draft.busy() || menuOpen()) return refreshSoon(false);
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
            // Keep one page of IDs while an earlier page is in flight. If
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
    const menuOpen = () => !menu.hidden || Boolean(held);
    function closeMenu() {
        menu.hidden = true;
        menu.replaceChildren();
        held?.close();
    }
    // ForYouChatMessageMenuOverlay: the reactions above the message, its actions below.
    function showMessageMenu(msg, touch) {
        const bubble = list.querySelector(`.dm-line[data-id="${CSS.escape(msg.id)}"] .dm-bubble`);
        if (!bubble) return;
        const row = (name, icon, label, extra) => action(name, `${uiIcon(icon)} ${label}`, extra);
        const emojis = canReact() ? reactions.map(emoji => action("react", emoji, `data-emoji="${emoji}" aria-pressed="${msg.my_reaction === emoji}" class="${msg.my_reaction === emoji ? "active" : ""}"`)).join("") : "";
        messageMenu.innerHTML = `${emojis ? `<div class="chat-reaction-picker">${emojis}</div>` : ""}<div class="chat-action-card">
            <div class="chat-action-pair">${writable() ? row("reply", "reply", "Reply") : ""}${row("copy", "copy", "Copy")}</div>
            ${mine(msg) ? "" : row("report", "flag", "Report message", 'class="danger"')}<hr>
            ${row("remove", "trash", "Delete for me", 'class="danger"')}
            ${mine(msg) ? row("unsend", "trash-filled", "Unsend for everyone", 'class="danger"') : ""}</div>`;
        held = openLifted(messageMenu, bubble, { mine: mine(msg), touch, scroller: scroll, frame: "dm-line",
            tick: () => window.ValidPreferences?.haptic?.("selection"), pick: button => button.click(), onClose: () => { held = null; } });
    }
    function showMenu(msg, touch = null) {
        selected = msg;
        if (msg) return showMessageMenu(msg, touch);
        const choices = [action("mute", room.muted ? "Unmute" : "Mute"), ...(received() ? [] : [action("unread", "Mark as unread")]),
            action("report", "Report"), action("block", "Block"), action("delete", "Delete chat")];
        menu.innerHTML = `${choices.join("")}${action("cancel", "Cancel")}`;
        menu.hidden = false;
        menu.querySelector("button").focus();
    }
    async function act(name, msg, button) {
        const item = path + "/messages/" + enc(msg?.id);
        if (name === "copy") {
            const source = messages.get(msg?.id);
            if (!source || hidden(source)) return;
            try { await navigator.clipboard.writeText(source.body); }
            catch { if (valid()) showToast("Couldn't copy. Try again."); }
            return;
        }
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
            const emoji = button?.dataset.emoji ?? reactions[0];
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
    async function perform(name, msg, button, touch) {
        if (!valid() || busy || !room) return;
        if (name === "message") return showMenu(msg, touch);
        if ((name === "react" && !canReact()) || (name === "reply" && !writable())) return;
        menu.hidden = true;
        held?.close();
        if (name === "cancel") return;
        version++;
        if (button) button.disabled = true;
        busy = true;
        controls.firstElementChild?.toggleAttribute("disabled", true);
        try { await act(name, msg, button); }
        catch (err) {
            if (!valid() || (name === "accept" && refuseSending(err))) return;
            showToast(err.detail?.message || "Couldn't do that. Try again.");
        }
        finally {
            busy = false;
            if (button) button.disabled = false;
            controls.firstElementChild?.removeAttribute("disabled");
        }
    }
    const unbind = bindMessageGestures(list, {
        allowed(id, kind) {
            const msg = messages.get(id);
            return valid() && room && !busy && !menuOpen() && msg && !hidden(msg) &&
                (kind === "menu" || (kind === "heart" ? canReact() : writable() && !draft.busy()));
        },
        perform(id, kind, touch) {
            window.ValidPreferences?.haptic?.(touch?.finger ? "medium" : "light");
            void perform(({ menu: "message", heart: "react", reply: "reply" })[kind], messages.get(id), null, touch);
        },
    });
    function jumpTo(id) {
        if (!messages.has(id) || hidden(messages.get(id))) return;
        const target = list.querySelector(`[data-id="${CSS.escape(id)}"] .dm-bubble`);
        if (!target) return;
        target.scrollIntoView({ block: "center", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth" });
        clearTimeout(highlightTimer);
        list.querySelector(".dm-highlight")?.classList.remove("dm-highlight");
        target.classList.add("dm-highlight");
        highlightTimer = setTimeout(() => target.classList.remove("dm-highlight"), 1200);
    }
    pane.onclick = e => {
        if (!valid() || busy) return;
        const quote = e.target.closest("[data-quote]");
        if (quote) return jumpTo(quote.dataset.quote);
        const button = e.target.closest("[data-do]");
        if (!button) return;
        const name = button.dataset.do;
        if (name === "retry") return load();
        if (name === "older") {
            olderFailed = false;
            render(false);
            return load("older");
        }
        if (!room || (name === "accept" && (refusalLine || !received() || room.can_send !== true))) return;
        if (name === "peer") return title.open(button);
        if (name === "retry-send" || name === "discard") {
            if (writable() && !form.hidden) return name === "discard" ? draft.discard() : draft.retry();
            return;
        }
        const msg = menu.contains(button) || messageMenu.contains(button) ? selected : messages.get(button.closest("[data-id]")?.dataset.id);
        return perform(name, msg, button);
    };
    scroll.onscroll = () => { updateJump(); void markRead(); loadNear(); };
    const resize = new ResizeObserver(() => updateJump());
    resize.observe(scroll);
    document.addEventListener("visibilitychange", onVisibility);
    void load();
    return () => {
        held?.close();
        unbind();
        clearTimeout(highlightTimer);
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
