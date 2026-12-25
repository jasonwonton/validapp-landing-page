// What signing out would discard, and the two ways to keep it. Copied from
// iOS SignOutUnsentItems.swift (the list's words) and SignOutUnsentReview.swift
// (what "Try again" and "Wait" do). ./sign-out-sheet.js reads the outboxes and
// draws it.

// In the order the sheet lists them.
const NOUNS = {
    photo: ["photo", "photos"],
    video: ["video", "videos"],
    voiceNote: ["voice note", "voice notes"],
    message: ["message", "messages"],
    memento: ["Memento", "Mementos"],
    storyPost: ["Story post", "Story posts"],
    forYouPost: ["post to For You", "posts to For You"],
    memoriesSave: ["save to Memories", "saves to Memories"],
    playVote: ["Play vote", "Play votes"],
};
const ORDER = Object.keys(NOUNS);
export const MAX_LINES = 4;
export const POLL_MS = 500;

/** `sending`: it is going out now. Otherwise it failed, or waits for a try nothing has started. */
const item = (kind, chatIds, sending) => ({ kind, chatIds: chatIds.map(String), sending });

export const textItem = (record, sending) => item(record.daily_entry_id ? "memento" : "message", [record.chat_id], sending);

/** A saved upload. A block of photos is one record, and its words go as a message after it. */
export function mediaItems(record, sending) {
    const type = String(record.content_type || "");
    if (record.kind === "story") return [item("storyPost", [], sending)];
    if (record.kind === "memento") return [item("memento", record.chat_ids?.length ? record.chat_ids : [record.chat_id], sending)];
    if (record.kind === "chat_photo_group") {
        return [...(record.photos || []).filter((photo) => !photo.sent).map((photo) => item(photo.kind === "video" ? "video" : "photo", [record.chat_id], sending)), ...(record.caption ? [item("message", [record.chat_id], sending)] : [])];
    }
    if (record.kind === "chat_media") return [item(type.startsWith("audio/") ? "voiceNote" : type.startsWith("video/") ? "video" : "photo", [record.chat_id], sending)];
    // "pending_paste": a paste still being saved, which only its own room may use.
    return [];
}

/** `count` things that go to no chat. */
export const items = (kind, count, sending) => Array.from({ length: count }, () => item(kind, [], sending));

/** "to Liam" (1:1), "in Study group" (group), "to 3 chats"; none for a chat the inbox doesn't know. */
function destination(chatIds, chatName) {
    const unique = [...new Set(chatIds)];
    if (unique.length > 1) return `to ${unique.length} chats`;
    const name = unique.length ? chatName(unique[0]) : null;
    return name?.title ? `${name.isGroup ? "in" : "to"} ${name.title}` : "";
}

/**
 * The sheet's lines: grouped by what, where and status, what didn't send
 * first, the rest past MAX_LINES as "and N more". Without `withStatus` (the
 * sheet while it waits) every line is on its way.
 * @returns {{ text: string, status: "notSent" | "sending" | null }[]}
 */
export function summaryLines(list, chatName, { withStatus = true } = {}) {
    const groups = new Map();
    for (const entry of list) {
        const sending = !withStatus || entry.sending;
        const where = destination(entry.chatIds, chatName);
        const key = JSON.stringify([sending, entry.kind, where]);
        const group = groups.get(key) || { sending, kind: entry.kind, where, count: 0 };
        group.count += 1;
        groups.set(key, group);
    }
    const sorted = [...groups.values()].sort((a, b) => a.sending - b.sending || ORDER.indexOf(a.kind) - ORDER.indexOf(b.kind));
    const shown = sorted.length > MAX_LINES ? sorted.slice(0, MAX_LINES - 1) : sorted;
    const lines = shown.map(({ sending, kind, where, count }) => ({
        text: [count, NOUNS[kind][count === 1 ? 0 : 1], where, withStatus ? (sending ? "still sending" : "didn't send") : ""].filter(Boolean).join(" "),
        status: sending ? "sending" : "notSent",
    }));
    const rest = sorted.slice(shown.length).reduce((sum, group) => sum + group.count, 0);
    if (rest) lines.push({ text: `and ${rest} more`, status: null });
    return lines;
}

const MESSAGES = {
    review: "These haven't gone out yet. Signing out now discards them.",
    retrying: "Trying again. You'll be signed out once everything has gone out.",
    waiting: "Waiting for these to send. You'll be signed out once they have.",
};

/**
 * The sheet's state. "Try again" (something didn't send) runs every outbox's
 * own retry; "Wait" (everything is still sending) runs none. Both then follow
 * the list: empty, the sign-out goes ahead; nothing sending and the retry
 * over, the choices come back with the list as it is now.
 * @param {{ items: () => Promise<object[]>, retry: () => Promise<unknown>, chatName: (id: string) => object | null, current?: () => boolean }} source
 */
export function createReview(source, firstItems, { pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms)), changed = () => {} } = {}) {
    let list = firstItems;
    let phase = "review";
    let outcome = null;
    let following = null;

    function finish(next) {
        if (outcome) return;
        outcome = next;
        changed();
    }

    async function follow(retry) {
        let retrying = Boolean(retry);
        void Promise.resolve(retry).catch(() => null).then(() => { retrying = false; });
        while (!outcome) {
            // Read before the list: a retry that ends meanwhile may have left it as it was.
            const over = !retrying;
            const now = await source.items();
            if (outcome) return;
            // Another account, or signed out elsewhere: this question is no longer theirs.
            if (source.current?.() === false) return finish("cancel");
            list = now;
            if (!list.length) return finish("signOut");
            if (over && !list.some((entry) => entry.sending)) {
                phase = "review";
                return changed();
            }
            changed();
            await pause(POLL_MS);
        }
    }

    function begin(next) {
        if (phase !== "review" || outcome) return;
        phase = next;
        changed();
        following = follow(next === "retrying" ? source.retry() : null);
    }

    const offersRetry = () => phase === "review" && list.some((entry) => !entry.sending);
    return {
        get outcome() { return outcome; },
        get phase() { return phase; },
        get message() { return MESSAGES[phase]; },
        get lines() { return summaryLines(list, source.chatName, { withStatus: phase === "review" }); },
        get offersRetry() { return offersRetry(); },
        get offersWait() { return phase === "review" && !offersRetry() && list.some((entry) => entry.sending); },
        tryAgain: () => begin("retrying"),
        wait: () => begin("waiting"),
        signOutAnyway: () => finish("signOut"),
        cancel: () => finish("cancel"),
        /** Resolves once the current "Try again" or "Wait" has settled (tests). */
        settled: () => following,
    };
}
