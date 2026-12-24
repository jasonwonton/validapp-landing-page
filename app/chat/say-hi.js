import { mediaImageMarkup } from "../media-url.js";
import { uiIcon } from "../ui-icons-more.js";
import { escapeChatHTML, isGroupChatSummary, safeMediaURL, SAY_HI_WAVE } from "./models.js";

const WEEK = 7 * 24 * 60 * 60_000;
const FRESH = 5 * 60_000;
const sessions = new WeakMap();

function history(owner, kind, value) {
    const key = `valid.sayHi.${kind}.${owner}`;
    try {
        if (value !== undefined) localStorage.setItem(key, JSON.stringify(value));
        else return JSON.parse(localStorage.getItem(key));
    } catch { /* Also keep the current login's state when storage is unavailable. */ }
}

export const dismissSayHiButton = `<button type="button" class="chat-say-hi-dismiss" data-dismiss-say-hi aria-label="Hide for a week">${uiIcon("close")}</button>`;

// SayHiModel. Both tabs use the same five-minute read and in-flight attempts.
// Only the originating card keeps its sent row. The other tab skips that friend.
export function createSayHi({ api, userId, getConfig, isBlocked, active, render, deliver, feedback, feed = false }) {
    if (!sessions.has(api)) sessions.set(api, { views: new Map() });
    const shared = sessions.get(api);
    const source = feed ? "say_hi_feed" : "say_hi_inbox";
    shared.views.set(source, () => { if (active()) render(); });
    const changed = () => shared.views.forEach(refresh => refresh());
    const current = model => model && shared.model === model && model.owner === userId()
        && model.revision === api.sessionRevision && getConfig()?.enable_chats === true && getConfig()?.enable_web_chats === true;
    const allowed = (model, id) => current(model) && id !== String(model.owner) && !isBlocked?.(model.owner, id);
    const dismissed = model => Date.now() - Math.max(model.dismissedAt, Number(history(model.owner, "dismissedAt")) || 0) < WEEK;

    async function load() {
        const owner = userId();
        if (!active() || !owner || typeof api.getSayHiSuggestions !== "function") return;
        if (!shared.model || owner !== shared.model.owner || api.sessionRevision !== shared.model.revision) {
            shared.model = { owner, revision: api.sessionRevision, items: [], attempts: new Map(), dismissedAt: 0, reloadAt: 0 };
        }
        const model = shared.model;
        if (!current(model) || dismissed(model) || model.loading || Date.now() < model.reloadAt) return;
        model.loading = true;
        try {
            const response = await api.getSayHiSuggestions(owner, 5);
            if (!current(model)) return;
            model.items = Array.isArray(response?.items) ? response.items.filter(friend => friend?.user_id && friend.display_name) : [];
            model.reloadAt = Date.now() + FRESH;
            for (const [id, attempt] of model.attempts) {
                if (attempt.status !== "sending" && !model.items.some(item => String(item.user_id) === id)) model.attempts.delete(id);
            }
        } catch {
            // Never keep an expired suggestion on a rejected refresh.
            model.items = [];
            model.reloadAt = Date.now() + 30_000;
        } finally {
            model.loading = false;
        }
        if (current(model)) changed();
    }

    function visible() {
        const model = shared.model;
        if (!current(model) || dismissed(model) || model.reloadAt <= Date.now()) return [];
        const ids = history(model.owner, "waved");
        const waved = new Set(Array.isArray(ids) ? ids : []);
        return model.items.filter(friend => {
            const id = String(friend.user_id);
            if (!allowed(model, id)) return false;
            const attempt = model.attempts.get(id);
            return attempt?.status === "sent" ? attempt.source === source : !waved.has(id);
        }).slice(0, feed ? 1 : 3);
    }

    function row(friend) {
        const id = String(friend.user_id);
        const attempt = shared.model.attempts.get(id);
        const status = attempt?.status;
        const image = safeMediaURL(friend.avatar_url, api);
        const initial = String(friend.first_name || friend.display_name).slice(0, 1).toUpperCase();
        const subtitle = status === "sent" ? `You said hi ${SAY_HI_WAVE}` : status === "failed" ? "Didn't send. Try again"
            : feed ? "Friend on Valid" : friend.voted_today ? "On Valid today" : "On Valid this week";
        const button = status === "sending" ? '<span class="chat-say-hi-progress" role="status" aria-label="Sending"></span>'
            : status === "sent" ? (feed ? '<span class="chat-say-hi-sent">Sent</span>' : `<button type="button" class="chat-say-hi-button open" data-open-say-hi="${escapeChatHTML(id)}">Open</button>`)
            : `<button type="button" class="chat-say-hi-button" data-say-hi="${escapeChatHTML(id)}">${SAY_HI_WAVE} Say hi</button>`;
        return `<div class="chat-say-hi-row"><span class="chat-avatar chat-say-hi-avatar">${image ? mediaImageMarkup(image, { initials: initial }) : `<span>${escapeChatHTML(initial)}</span>`}</span><span class="chat-say-hi-copy"><strong>${escapeChatHTML(friend.display_name)}</strong><small aria-live="polite">${escapeChatHTML(subtitle)}</small></span>${button}</div>`;
    }

    function shown(id) {
        return active() && visible().some(friend => String(friend.user_id) === id);
    }

    async function send(id) {
        const model = shared.model;
        if (!active() || !current(model)) return;
        if (model.reloadAt <= Date.now()) await load();
        if (!current(model) || !shown(id)) return;
        const attempt = model.attempts.get(id) || { chatId: crypto.randomUUID(), textId: crypto.randomUUID() };
        if (attempt.status === "sending" || attempt.status === "sent") return;
        model.attempts.set(id, attempt);
        attempt.source = source;
        attempt.status = "sending";
        feedback?.("light");
        changed();
        const eligible = () => allowed(model, id);
        try {
            const chat = await api.createChat(model.owner, [id], null, attempt.chatId, source);
            if (!eligible() || !chat?.id || !["accepted", "invited"].includes(chat.membership_status)
                || chat.status === "closed" || isGroupChatSummary(chat) || chat.has_viewer_blocked_member
                || chat.people_request_messages_held || chat.read_only) throw new Error();
            // An incoming invitation waits for the viewer to accept it. Never
            // text into it or accept it as a side effect of waving.
            if (chat.membership_status === "accepted" && !await deliver({
                userId: model.owner, chatId: chat.id, clientRequestId: attempt.textId, body: SAY_HI_WAVE, current: eligible,
            })) throw new Error();
            if (!eligible()) throw new Error();
            attempt.chat = chat;
            attempt.status = "sent";
            const prior = history(model.owner, "waved");
            const ids = Array.isArray(prior) ? prior.filter(other => other !== id) : [];
            history(model.owner, "waved", [...ids, id].slice(-100));
            if (active()) feedback?.("success");
        } catch {
            attempt.status = "failed";
        }
        if (current(model)) changed();
        return eligible() ? attempt.chat : null;
    }

    function dismiss() {
        const model = shared.model;
        if (!active() || !current(model)) return;
        model.dismissedAt = Date.now();
        history(model.owner, "dismissedAt", model.dismissedAt);
        changed();
    }

    return { load, visible, row, send, dismiss,
        pending: () => current(shared.model) && !dismissed(shared.model) && shared.model.loading,
        chat: id => shown(id) && shared.model.attempts.get(id)?.chat,
        reset() { shared.model = null; } };
}
