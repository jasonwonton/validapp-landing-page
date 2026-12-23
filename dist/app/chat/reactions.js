import { optimisticReactionState } from "../reaction-state.js";
import { chatTextSendIsRetryable } from "./outbox.js";
import { historyVisible } from "./history.js";

const eligible = m => m?.status === "active" && m.delivery_state === "sent"
    && m.kind !== "system" && m.kind !== "tombstone" && historyVisible(m);

// One outstanding PUT per message. Rendering the latest choice separately
// lets realtime edits, history expiry and saves update the underlying row.
export function createChatReactions({ api, store, userId, active, render, haptic, showToast }) {
    const pending = new Map();

    function reset() {
        for (const edit of pending.values()) clearTimeout(edit.timer);
        pending.clear();
    }

    function display(message) {
        const edit = pending.get(message.id);
        if (!edit || !eligible(message) || !edit.current()) return message;
        return { ...message, ...optimisticReactionState(message, edit.next) };
    }

    function choose(id, type) {
        const chatId = store.state.activeChatId, viewer = userId(), revision = api.sessionRevision;
        const message = store.messages().find(m => m.id === id);
        if (!viewer || !chatId || !active() || !eligible(message)) return;
        const existing = pending.get(id);
        const next = display(message).current_user_reaction === type ? null : type;
        const edit = existing?.current() ? existing : {
            id, viewer, chatId,
            current: () => pending.get(id) === edit && viewer === userId() && revision === api.sessionRevision
                && chatId === store.state.activeChatId && active(),
        };
        edit.next = next;
        edit.started = Date.now();
        pending.set(id, edit);
        haptic?.();
        render();
        if (!edit.sending && !edit.timer) void send(edit);
    }

    async function send(edit, attempt = 1) {
        const { viewer, chatId, id, next } = edit;
        const row = () => store.messages().find(m => m.id === id);
        if (!edit.current() || !eligible(row())) return discard(edit);
        edit.sending = true;
        let response, failure;
        try {
            response = await api.setChatMessageReaction(viewer, chatId, id, next);
        } catch (error) { failure = error; }
        edit.sending = false;
        if (!edit.current() || !eligible(row())) return discard(edit);
        const confirmed = response?.id === id && response.chat_id === chatId && response.status === "active"
            && (response.current_user_reaction ?? null) === next;
        if (confirmed) {
            // A reaction response may predate an edit, view-once receipt or
            // save. It owns only the three reaction fields.
            const { reaction_count, reaction_summary, current_user_reaction } = response;
            store.updateMessage(chatId, { ...row(), reaction_count, reaction_summary, current_user_reaction });
        }
        if (confirmed && next !== edit.next) return send(edit);
        if (failure && attempt < 3 && chatTextSendIsRetryable(failure) && failure.code !== "offline") {
            const wait = Math.max(400 * attempt, (failure.retryAfterSeconds || 0) * 1000);
            if (Date.now() + wait + 5000 <= edit.started + 30000) {
                // Edits during Retry-After change the visible choice only.
                // A denial never reaches this branch, even with a queued tap.
                edit.timer = setTimeout(() => {
                    edit.timer = null;
                    void send(edit, next === edit.next ? attempt + 1 : 1);
                }, wait);
                return;
            }
        }
        discard(edit);
        render();
        if (!confirmed) showToast?.("Couldn't update that reaction.");
    }

    function discard(edit) {
        if (pending.get(edit.id) === edit) pending.delete(edit.id);
    }
    return { choose, display, reset };
}
