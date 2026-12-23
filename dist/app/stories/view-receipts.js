// StoryViewReceipts.swift. A recording plays as one Story. Taps while the
// request is in flight join the next batch, even if the viewer closes.
const BATCH_LIMIT = 50;
const ATTEMPT_LIMIT = 3;
const HISTORY_LIMIT = 200;

function remember(map, id, value) {
    if (map.size >= HISTORY_LIMIT) map.delete(map.keys().next().value);
    map.set(id, value);
}

export function createStoryViewReceipts({ api, getUser, getConfig, onViewed }) {
    const owner = getUser()?.id;
    const revision = api.sessionRevision;
    const waiting = new Map();
    const retry = new Map();
    const sent = new Map();
    let closed = false;
    let sending = null;
    let singles = !api.recordStoryViews;

    function current() {
        const config = getConfig?.();
        return !closed && owner && owner === getUser()?.id && revision === api.sessionRevision
            && config?.enable_stories !== false && config?.enable_web_stories !== false;
    }

    async function send(ids) {
        // Only route absence means "use the older server contract". A busy
        // server must never turn one failed request into fifty more.
        const results = new Map();
        if (!singles) {
            try {
                const { views } = await api.recordStoryViews(owner, ids);
                const accepted = new Set(views.map(view => String(view.story_id)));
                // The API omits removed or inaccessible items. Don't retry
                // those or claim they were viewed.
                for (const id of ids) results.set(id, accepted.has(id));
                return results;
            } catch (error) {
                if (error?.status !== 404 && error?.status !== 405) return results;
                singles = true;
            }
        }
        for (const id of ids) {
            if (!current()) break;
            try {
                await api.recordStoryView(owner, id);
                results.set(id, true);
            } catch (error) {
                if (error?.status === 403 || error?.status === 404) results.set(id, false);
            }
        }
        return results;
    }

    function mark(entry, changed) {
        entry.segment.viewer_has_viewed = true;
        changed.set(entry.item, entry);
    }

    function render(changed) {
        if (!changed.size) return;
        const authors = new Set();
        for (const { item, segments, author } of changed.values()) {
            item.viewer_has_viewed = segments.every(segment => segment.viewer_has_viewed);
            authors.add(author);
        }
        for (const author of authors) author.has_unviewed = author.items.some(item => !item.viewer_has_viewed);
        onViewed?.();
    }

    async function drain() {
        try {
            while (waiting.size && current()) {
                const ids = [];
                for (const id of waiting.keys()) {
                    ids.push(id);
                    if (ids.length === BATCH_LIMIT) break;
                }
                const results = await send(ids);
                if (!current()) return;
                const changed = new Map();
                for (const id of ids) {
                    const entry = waiting.get(id);
                    waiting.delete(id);
                    if (results.has(id)) {
                        remember(sent, id, results.get(id));
                        if (results.get(id)) mark(entry, changed);
                    } else if (++entry.attempts < ATTEMPT_LIMIT) remember(retry, id, entry);
                }
                render(changed);
            }
        } finally {
            sending = null;
        }
    }

    function record(author, item, segments) {
        if (!current() || !author || author.is_owner) return;
        const changed = new Map();
        let fresh = false;
        for (const segment of segments) {
            // A chat supplies a viewed placeholder without a real receipt.
            if (!segment.id || (segment.viewer_has_viewed && !segment.sharedFromChat)) continue;
            const id = String(segment.id);
            const entry = { author, item, segments, segment, attempts: retry.get(id)?.attempts || 0 };
            if (sent.has(id)) {
                if (sent.get(id) && !segment.viewer_has_viewed) mark(entry, changed);
            } else if (waiting.has(id)) {
                // A refreshed rail may have replaced the object in flight.
                entry.attempts = waiting.get(id).attempts;
                waiting.set(id, entry);
            } else {
                retry.delete(id);
                waiting.set(id, entry);
                fresh = true;
            }
        }
        render(changed);
        if (!fresh) return;
        // Transient failures can ride along with a new view. No retry timer.
        for (const [id, entry] of retry) waiting.set(id, entry);
        retry.clear();
        if (!sending) sending = drain();
    }

    function reset() {
        closed = true;
        waiting.clear();
        retry.clear();
        sent.clear();
    }

    return { current, record, reset, settled: () => sending };
}
