import { remaining } from "../calls/active.js";
import { uiIcon } from "../ui-icons-more.js";

// Discovery never answers a call. The controller rechecks the server after
// the viewer's explicit tap, including when a stale banner survived an outage.
export function roomCallBanner({ host, calls, api, realtime, current, beforeJoin }) {
    let visit, record, pending, expiry, poll, joining;
    const button = host.querySelector("button");
    const valid = v => v && visit === v && current(v);
    function clear() {
        visit = record = pending = joining = null;
        clearTimeout(expiry);
        clearInterval(poll);
        host.hidden = true;
    }
    function paint() {
        clearTimeout(expiry);
        if (!valid(visit) || document.hidden) return clear();
        const live = calls.current();
        const local = live?.chat_id === visit.chat.id;
        const left = remaining(record, visit.chat.id);
        if (!(left > 0)) record = null;
        const shown = local ? live : record;
        host.hidden = !shown;
        if (!shown) return;
        if (record && Number.isFinite(left)) expiry = setTimeout(paint, Math.min(2147483647, Math.ceil(left)));
        const other = !local && !joining && calls.isActive();
        host.querySelector("i").innerHTML = uiIcon(shown.media_type === "video" ? "video" : "phone");
        host.querySelector("small").hidden = !other;
        button.textContent = joining ? "Joining…" : local && live.viewer_invitation_state !== "invited" ? "Return to call" : "Join call";
        button.disabled = Boolean(joining || other);
    }

    async function refresh() {
        paint();
        const v = visit;
        if (!v || joining) return;
        if (pending) { pending.dirty = true; return; }
        const read = pending = { dirty: false };
        try {
            const latest = await api.getActiveChatCall(v.viewer, v.chat.id);
            if (valid(v) && !read.dirty) record = latest;
        } catch (error) {
            // Keep the last known call across a brief outage, never a denial.
            if (valid(v) && [401, 403, 404].includes(error?.status)) record = null;
        } finally {
            if (pending === read) {
                pending = null;
                if (read.dirty) void refresh();
                else paint();
            }
        }
    }

    button.addEventListener("click", async () => {
        const v = visit;
        if (!valid(v) || joining || document.hidden) return;
        const live = calls.current();
        const call = live?.chat_id === v.chat.id ? live : record;
        if (!call || (live !== call && (!(remaining(call, v.chat.id) > 0) || calls.isActive()))) return paint();
        joining = v;
        paint();
        beforeJoin();
        try {
            await calls.joinActive(call, v.chat, () => valid(v));
        } catch {
            // The on-demand calling module may be unreachable while offline.
            // The next explicit tap can try again.
        } finally {
            if (joining === v) {
                joining = null;
                void refresh();
            } else if (visit) {
                // A replaced visit can still be showing the previous
                // permission prompt as a competing call until it settles.
                paint();
            }
        }
    });

    return { clear, refresh, paint, open(v, detail) {
        if (valid(visit) && visit.generation === v.generation) return paint();
        clear();
        visit = v;
        if (!valid(v) || document.hidden) return clear();
        poll = setInterval(() => {
            if (!valid(v)) return clear();
            if (!realtime.connected) void refresh();
        }, 30000);
        if (detail?.included?.includes("active_call")) {
            record = detail.active_call;
            paint();
        } else void refresh();
    } };
}
