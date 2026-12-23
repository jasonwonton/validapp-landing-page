// The overview seeds three independent cursors. Pending uses the server's
// oldest-first queue offset. Responses use a stable (created_at, id) pair.
const historyLimit = 50;
const sources = {
    pending: ["getPendingTbhRequests", "tbhPendingRequests"],
    inbox: ["getTbhInbox", "tbhInboxItems"],
    sent: ["getSentTbhs", "tbhSentItems"],
};

function nextPage(key, result, previous) {
    if (key === "pending") {
        const cursor = result?.next_cursor;
        // Actionable requests precede snoozed ones. Don't walk hidden pages.
        if (!cursor || !(Number(cursor) > Number(previous || 0)) || Number(cursor) >= result.actionable_count) return null;
        return cursor;
    }
    const items = result?.items;
    const last = items?.at(-1);
    if (items?.length !== historyLimit || !last?.id || !last.created_at || last.id === previous?.before_id) return null;
    return { limit: historyLimit, offset: (previous?.offset || 0) + historyLimit,
        before_created_at: last.created_at, before_id: last.id };
}

export function createTbhPages({ $, state, api, enabled, locked, render, renderGive }) {
    const give = document.getElementById("giveTbhDialog");
    const more = document.createElement("button");
    more.type = "button";
    more.className = "secondary-button hidden";
    more.dataset.tbhMore = "";
    document.getElementById("loadMoreFeed").before(more);
    let active;
    const visible = () => state.activePanel === "feed" && state.feedType === "personal"
        && ["all", "tbhs"].includes(state.personalInboxFilter) && !state.feedSearch.trim() && !locked();
    const fresh = page => page && page === active && page.current() && enabled();

    function sync() {
        const show = fresh(active) && visible() && Object.values(active.next).some(Boolean);
        more.classList.toggle("hidden", !show);
        if (show) {
            more.disabled = Boolean(active.busy || state.tbhRemoving.size);
            more.textContent = active.busy ? "Loading more…" : active.failed.size ? "Try again" : "Show more TBHs";
        }
    }

    function reset() {
        active = null;
        more.classList.add("hidden");
    }

    function clear() {
        reset();
        if (give.open) give.close();
        $("#giveTbhList").replaceChildren();
    }

    function start(results, merge, current) {
        const next = {};
        for (const key of Object.keys(sources)) next[key] = nextPage(key, results[key]);
        active = { next, merge, current, failed: new Set(), dismissed: new Set(), suppressed: new Set() };
        if (give.open) renderGive();
    }

    function removed(requests, suppress) {
        // A mutation can supersede a pending overview. Only that case needs
        // another snapshot. Otherwise keep all pages and the live composer.
        if (!fresh(active)) return false;
        if (active.next.pending) {
            // The queue shrank ahead of our offset. Don't skip the next request,
            // or resurrect answered/dismissed requests if the pages overlap.
            active.next.pending = String(Math.max(0, Number(active.next.pending) - requests.length));
            for (const request of requests) {
                active.dismissed.add(request.id);
                if (suppress) active.suppressed.add(request.requester_user_id);
            }
        }
        if (give.open) renderGive();
        return true;
    }

    async function append(page, keys, generation) {
        const client = api();
        const results = await Promise.allSettled(keys.map(key =>
            client[sources[key][0]](client.user.id, page.next[key])));
        if (!fresh(page) || state.tbhGeneration !== generation) return;
        results.forEach((result, index) => {
            const key = keys[index];
            if (result.status !== "fulfilled" || !Array.isArray(result.value?.items)) {
                page.failed.add(key);
                return;
            }
            page.failed.delete(key);
            const list = state[sources[key][1]];
            const ids = new Set(list.map(item => item.id));
            for (const item of result.value.items) {
                if (!item?.id || ids.has(item.id)) continue;
                if (key === "pending") {
                    if (page.dismissed.has(item.id) || page.suppressed.has(item.requester_user_id)) continue;
                    if (item.snoozed_until && !(Date.parse(item.snoozed_until) <= Date.now())) continue;
                }
                ids.add(item.id);
                list.push(key === "pending" ? item : page.merge(item));
            }
            page.next[key] = nextPage(key, result.value, page.next[key]);
        });
        render();
    }

    function load(pendingOnly = false) {
        const page = active;
        if (!fresh(page) || state.tbhRemoving.size || locked()) return;
        if (page.busy) return page.busy;
        const keys = (pendingOnly ? ["pending"] : page.failed.size ? [...page.failed] : Object.keys(sources))
            .filter(key => page.next[key]);
        if (!keys.length) return;
        page.busy = append(page, keys, state.tbhGeneration).finally(() => {
            page.busy = null;
            if (!fresh(page)) return;
            sync();
            if (give.open) renderGive();
        });
        sync();
        return page.busy;
    }

    async function findRequest(id, valid) {
        const page = active;
        while (id && fresh(page) && valid() && !locked() && !state.tbhRemoving.size) {
            if (state.tbhPendingRequests.some(item => String(item.id) === id)) return true;
            if (!page.next.pending || page.failed.has("pending")) break;
            await load(true);
        }
        return false;
    }

    function addGiveButton(list) {
        if (!fresh(active) || !active.next.pending) return;
        const button = document.createElement("button");
        button.type = "button";
        button.className = "secondary-button";
        button.textContent = active.failed.has("pending") ? "Try again" : "Show more requests";
        button.disabled = Boolean(active.busy || state.tbhRemoving.size);
        button.onclick = () => {
            button.disabled = true;
            void load(true);
        };
        list.append(button);
    }

    more.onclick = () => { if (visible()) void load(); };
    if ("IntersectionObserver" in window) {
        new IntersectionObserver(entries => {
            if (entries.some(entry => entry.isIntersecting) && visible() && !active?.failed.size
                && !give.open && window.scrollY > 0 && more.getClientRects().length
                && more.getBoundingClientRect().top <= window.innerHeight + 600) void load();
        }, { rootMargin: "0px 0px 600px 0px" }).observe(more);
    }
    return { reset, clear, start, sync, removed, findRequest, addGiveButton };
}
