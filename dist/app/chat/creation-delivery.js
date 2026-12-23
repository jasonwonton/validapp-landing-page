// ChatCreationModel.sendEachWithFriends. One outcome per recipient, in
// selection order, even when requests finish in a different order.
import { COPY, resetsAtOf } from "../friends/model.js";
import { userMessage } from "../user-message.js";
import { isGroupChatSummary } from "./models.js";
import { DRAFT_COPY, openWithMessage } from "./draft.js";
import { personCard, writablePairs } from "./creation-friends.js";
export { resultsMarkup, noticeAfterClose } from "./creation-results.js";

const held = new Set(["chat_awaiting_acceptance", "chat_add_first", "friendship_ended"]);
const failed = (reason = DRAFT_COPY.sendFailed, retryable = true) => ({ outcome: "failed", reason, retryable });

function refusal(error, requestOnly) {
    const code = error?.detail?.code;
    if (code === "people_daily_limit") return { outcome: "limited", limit: "daily", resetsAt: resetsAtOf(error) };
    if (code === "people_too_many_requests") return { outcome: "limited", limit: "pending" };
    if (requestOnly && error?.status === 404) return failed(DRAFT_COPY.unavailableFallback, false);
    const retryable = error?.status === 429 || !(error?.status >= 400 && error.status < 500);
    const reason = code && typeof error.detail.message === "string" && error.detail.message.trim();
    return failed(reason || userMessage(error, DRAFT_COPY.sendFailed), retryable);
}

async function openPair({ api, owner, body, store }, target, attempt, current) {
    if (!attempt.requestOnly) {
        try {
            const chat = await openWithMessage(api, owner, target.id, body, attempt);
            const message = chat?.initial_message;
            // A retry can return a room without a matching first message.
            // Never claim delivery, or follow up with a second text, on that answer.
            if (!chat?.id || !message?.id || message.chat_id !== chat.id
                || message.client_request_id !== attempt.messageRequestId) return failed();
            const relation = chat.friendship === "friends" ? "added"
                : chat.friendship === "incoming" || chat.friend_chat === "existing" ? null : "requested";
            return { outcome: "sent", relation, chat_id: chat.id };
        } catch (error) {
            if (!held.has(error?.detail?.code)) return refusal(error, false);
            // A lost response to the fallback must never turn into a message
            // after the other person accepts in the meantime.
            attempt.requestOnly = true;
        }
    }
    if (!current()) return failed();
    if (!store.canAddPeople()) return failed(COPY.requestNotSent, false);
    try {
        const answer = await store.requestFromChat(owner, target.id);
        if (!["added", "requested"].includes(answer?.relation)) return failed(COPY.requestNotSent, false);
        return { outcome: "requestOnly", relation: answer.relation, chat_id: answer.chat_id };
    } catch (error) {
        return refusal(error, true);
    }
}

export async function sendEach(options) {
    const { people, groups, liveChats, owner, body, store, attempts, eligible, queue } = options;
    const chats = liveChats();
    const pairs = writablePairs(chats, owner);
    const targets = [
        ...people.map(person => ({ id: person.id, name: person.first, person, room: pairs.get(person.id.toLowerCase()) })),
        ...groups.map(group => ({ id: group.id, name: group.display_name, room: group.id, group: true })),
    ];
    const opens = [], texts = [];
    for (const target of targets) {
        const key = (target.group ? "group:" : "person:") + target.id;
        const prior = attempts.get(key);
        // Keep the original route and IDs if a response was lost, even
        // when the new room has since appeared in the inbox.
        const attempt = prior?.body === body ? prior : {
            body, room: target.room, chatRequestId: crypto.randomUUID(), messageRequestId: crypto.randomUUID(),
        };
        attempts.set(key, attempt);
        target.key = key;
        target.attempt = attempt;
        target.friend = !target.group && store.relation(target.id) === "added";
        (attempt.room ? texts : opens).push(target);
    }

    let cap, next = 0;
    async function worker() {
        while (next < opens.length) {
            const target = opens[next++];
            const current = () => eligible(target);
            if (!current()) target.result = failed();
            else if (cap && !target.friend) target.result = { ...cap };
            else {
                target.result = await openPair(options, target, target.attempt, current);
                if (target.result.outcome === "limited") cap ??= target.result;
            }
        }
    }

    const width = Math.max(1, Math.min(6, store.state.addsRemaining ?? 6));
    await Promise.all(Array.from({ length: Math.min(width, opens.length) }, worker));
    for (const target of texts) {
        const { room, messageRequestId } = target.attempt;
        // An open can take seconds. Check the actual room again at the
        // outbox transaction, including changes while IndexedDB was opening.
        const current = () => {
            if (!eligible(target) || target.room !== room) return false;
            const live = liveChats().find(chat => chat.id === room);
            if (!live || live.membership_status !== "accepted" || live.read_only || live.has_viewer_blocked_member) return false;
            return target.group ? isGroupChatSummary(live) : writablePairs([live], owner).get(target.id.toLowerCase()) === room;
        };
        try {
            const saved = current() && await queue({ userId: owner, chatId: room, clientRequestId: messageRequestId, body, current });
            target.result = saved ? { outcome: "sent" } : failed();
        } catch { target.result = failed(); }
    }

    return targets.map(target => {
        const { id, name, group, key, result, person } = target;
        if (!result.retryable) attempts.delete(key);
        if (result.relation && eligible(target)) store.noteChatSend(personCard(person), result);
        return { id, name, group, ...result };
    });
}
