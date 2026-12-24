// Which page the Feed tab opens on (six7 ios FeedOpeningPage.swift): For You,
// unless something came to the Inbox since the Feed page last showed its count;
// then the Feed. Asked only as the app opens: the tab's first appearance, and a
// return after RETURN_AFTER_MS away. It waits for the count only until For You
// shows a post, and at most COUNT_WAIT_MS, so the page never turns under
// someone watching.

export const RETURN_AFTER_MS = 10 * 60_000;
export const COUNT_WAIT_MS = 1500;
const KEY_PREFIX = "valid:feedOpening.shownUnread.";

/**
 * FeedOpeningShown.next: on screen the Feed page follows the count. Off screen
 * it only falls with it (read elsewhere), so what comes after is new again.
 */
export function nextShown({ shown, unread, previous = null, feedOnScreen }) {
    if (feedOnScreen) return Math.max(unread, 0);
    return previous !== null && unread < previous ? Math.min(shown, Math.max(unread, 0)) : shown;
}

/**
 * @param {() => number} unread the Feed tab's count
 * @param {() => string|null} userId
 * @param {() => boolean} atRest For You is the page shown, with nothing over it
 * @param {() => void} openFeed
 */
export function createOpeningPage({ unread, userId, atRest, openFeed, now = Date.now, storage = () => localStorage }) {
    let waiting = null;
    let leftAt = null;
    let previous = null;
    let feedOnScreen = false;
    let memory = 0; // Storage blocked: this visit only.

    const key = () => KEY_PREFIX + userId();
    const shown = () => {
        try { return Math.max(Number(storage().getItem(key())) || 0, 0); } catch (_) { return memory; }
    };

    function note(before) {
        if (!userId()) return;
        const current = shown();
        const next = nextShown({ shown: current, unread: unread(), previous: before, feedOnScreen });
        if (next === current) return;
        memory = next;
        try { storage().setItem(key(), String(next)); } catch (_) { /* memory only */ }
    }

    function cancel() {
        clearTimeout(waiting);
        waiting = null;
    }

    function settle() {
        if (waiting === null) return;
        if (!atRest()) return cancel();
        if (unread() <= shown()) return;
        cancel();
        openFeed();
    }

    function begin() {
        cancel();
        if (!atRest()) return;
        waiting = setTimeout(cancel, COUNT_WAIT_MS);
        settle();
    }

    return {
        launched: begin,
        cancel,
        /** A post is on screen: stay on For You until the next opening. */
        postShown: cancel,
        left() { leftAt ??= now(); },
        returned() {
            const away = leftAt === null ? 0 : now() - leftAt;
            leftAt = null;
            if (away >= RETURN_AFTER_MS) begin();
        },
        unreadChanged() {
            note(previous);
            previous = unread();
            settle();
        },
        feedShown(on) {
            if (on === feedOnScreen) return false;
            feedOnScreen = on;
            note(null);
            return true;
        },
        reset() {
            cancel();
            leftAt = previous = null;
            feedOnScreen = false;
            memory = 0;
        },
    };
}
