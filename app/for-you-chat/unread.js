import { currentForYouSelection, forYouConfig, forYouScreens, forYouUserId, PROFILES_CHANGED } from "../for-you/profile-gate.js";
import { MAX_PROFILES } from "../for-you/setup-model.js";
import { chatRealtime } from "../chat/realtime.js";

const freshFor = 30_000;
let current;

function clear() {
    current?.stop();
    current = null;
}

for (const name of ["valid:signed-out", "valid:session-expired"]) window.addEventListener(name, clear);
window.addEventListener(PROFILES_CHANGED, event => {
    const target = event.detail?.switchedTo;
    if (!target || !chatsEnabled() || !current?.valid() || !current.switchTo(target)) clear();
});
const chatsEnabled = () => forYouConfig().enable_chats && forYouConfig().enable_web_chats;
window.addEventListener("valid:config-refreshed", () => {
    if (!forYouScreens()?.chatEnabled?.()) clear();
    else if (!chatsEnabled()) current?.stopHeaders();
});

export function badge(button, count) {
    if (!button) return;
    let mark = button.querySelector(".fy-unread-count");
    if (!count) return mark?.remove();
    if (!mark) {
        mark = document.createElement("span");
        mark.className = "fy-unread-count";
        mark.setAttribute("role", "img");
        button.append(mark);
    }
    mark.textContent = count > 99 ? "99+" : String(count);
    mark.setAttribute("aria-label", `${count} unread`);
}

function markAccount(button, hasNew) {
    if (!button) return;
    const dot = button.querySelector(".chat-account-dot");
    if (!hasNew) return dot?.remove();
    if (dot) return;
    const mark = document.createElement("i");
    mark.className = "chat-account-dot";
    mark.setAttribute("role", "img");
    mark.setAttribute("aria-label", "Another account has something new");
    button.append(mark);
}

function positive(value) {
    return Number.isSafeInteger(value) && value > 0 ? value : 0;
}

function summary(owner, host) {
    const base = "/users/" + encodeURIComponent(owner);
    const watchers = new Set();
    const counts = new Map();
    const pending = new Map();
    const queued = new Set();
    const changed = new Set();
    let activityRevision = 0, appliedActivity = 0;
    let timer, unsubscribe, owned = new Set(), rosterKnown = false, resuming = false;
    const api = host.getAPI(), revision = api.sessionRevision;
    const valid = () => owner === forYouUserId() && host === forYouScreens() && host.chatEnabled()
        && api === host.getAPI() && revision === api.sessionRevision;
    const visible = listener => valid() && !document.hidden && listener.visible();

    // Only the picker and the inbox's existing profiles response supply
    // owned IDs. A realtime event must never introduce a new profile.
    const interested = (listener, id) => id === "activity" ? listener.activity : listener.buttons.has(id)
        || (listener.header && id !== listener.actor && owned.has(id));
    const fresh = id => Date.now() - (counts.get(id)?.at || 0) < freshFor ? counts.get(id)?.value : undefined;

    function otherUnread(listener, read) {
        const ids = [...owned].filter(id => id !== listener.actor);
        const activity = read("activity");
        if (ids.some(id => activity?.get(id) > 0)) return "activity";
        return ids.find(id => read(id) > 0);
    }
    const cached = id => counts.get(id)?.value;
    function render(listener) {
        if (listener.header) {
            markAccount(listener.header, listener.mainUnread?.() > 0 || otherUnread(listener, resuming ? cached : fresh));
        }
        for (const [id, target] of listener.buttons) {
            const activity = listener.activity && counts.get("activity")?.value.get(id);
            badge(target, (counts.get(id)?.value || 0) + (activity || 0));
        }
    }

    function activityCounts(profiles) {
        return new Map(profiles.slice(0, MAX_PROFILES).map(p => [p?.identity_id, positive(p?.unread)]));
    }

    // The visible inbox already reads every profile's Activity total with
    // its own groups. Rank both reads by start order, but a picker that
    // closes and cancels its read must not supersede a live inbox result.
    function beginActivity(listener) {
        const turn = ++activityRevision;
        return profiles => {
            if (!watchers.has(listener) || !valid()) return;
            listener.shared = null;
            if (turn > appliedActivity && Array.isArray(profiles)) {
                appliedActivity = turn;
                if (turn === activityRevision) pending.get("activity")?.abort();
                listener.shared = { value: activityCounts(profiles), at: Date.now() };
                counts.set("activity", listener.shared);
                for (const watcher of watchers) render(watcher);
            }
            drain();
        };
    }

    // A five-profile switcher must not compete with the live feed for
    // six simultaneous network requests on a low-end device.
    function drain() {
        if (!valid()) return stop();
        // A debounced hint can outlive the foreground. Keep it queued until
        // visibilityChanged can recheck interest; reconnect has no replay.
        if (document.hidden) return;
        for (const id of queued) {
            if (pending.size >= 2) break;
            queued.delete(id);
            if ([...watchers].some(w => visible(w) && interested(w, id))) void load(id);
        }
        // Reconnect has no replay. After the ordinary reads, check only
        // previously positive sources, one at a time until the dot is known.
        if (!resuming || pending.size) return;
        if (chatsEnabled()) {
            for (const listener of watchers) {
                if (!listener.header || !visible(listener) || listener.mainUnread?.() > 0 || otherUnread(listener, fresh)) continue;
                const id = otherUnread(listener, cached);
                // The groups list rechecks its stale summary on foreground.
                // Wait for it, falling back to a counts-only read on failure.
                if (id === "activity" && listener.shared === counts.get(id) && host.activityEnabled()) return;
                if (id) return void load(id);
            }
        }
        resuming = false;
    }

    async function load(id) {
        if (pending.has(id) || Date.now() - (counts.get(id)?.at || 0) < freshFor) return;
        const controller = new AbortController();
        pending.set(id, controller);
        const turn = id === "activity" ? ++activityRevision : 0;
        try {
            const path = id === "activity" ? "/activity/for-you"
                : "/for-you-chats?" + new URLSearchParams({ identity_id: id, folder: "inbox", limit: "30" });
            const page = await host.api.request(base + path, { signal: controller.signal });
            if (!valid() || controller.signal.aborted || (turn && turn < appliedActivity)) return;
            if (turn) appliedActivity = turn;
            const value = id === "activity"
                ? activityCounts(page.enabled ? page.profiles : [])
                : page.chats.filter(room => room.identity_id === id && positive(room.unread_count)).length
                    + positive(page.requests?.unread);
            counts.set(id, { value, at: Date.now() });
            for (const listener of watchers) if (visible(listener)) render(listener);
        } catch {
            if (controller.signal.aborted || (turn && turn < appliedActivity)) return;
            if (turn) appliedActivity = turn;
            counts.delete(id);
            if (valid()) for (const listener of watchers) render(listener);
        } finally {
            if (pending.get(id) === controller) pending.delete(id);
            drain();
        }
    }

    function visibilityChanged() {
        if (!valid()) return stop();
        resuming = !document.hidden;
        if (resuming) refresh();
    }
    function refresh() {
        for (const id of changed) queued.add(id);
        changed.clear();
        for (const listener of watchers) {
            if (!visible(listener)) continue;
            render(listener);
            for (const id of listener.buttons.keys()) queued.add(id);
            if (listener.activity) queued.add("activity");
        }
        drain();
    }
    function invalidate(id) {
        if (id === "activity") appliedActivity = ++activityRevision;
        pending.get(id)?.abort();
        pending.delete(id);
        counts.delete(id);
        clearTimeout(timer);
        // An active call keeps realtime connected even in the background.
        // Remember the owned ID, never a count from the event itself.
        if (watchers.size && owned.has(id)) changed.add(id);
        if ([...watchers].some(visible)) timer = setTimeout(refresh, 500);
    }
    function event(e) {
        if (!valid()) return;
        if (["ready", "resync"].includes(e.type)) return refresh();
        if (!e.for_you_chat_id || !e.type?.startsWith("for_you_chat_") ||
            ["for_you_chat_typing", "for_you_chat_reaction"].includes(e.type)) return;
        if (e.identity_id !== "activity" && [...watchers].some(w => interested(w, e.identity_id))) invalidate(e.identity_id);
    }

    function stop() {
        for (const listener of watchers) detach(listener);
    }

    function detach(listener) {
        if (!watchers.delete(listener)) return;
        listener.observer?.disconnect();
        markAccount(listener.header, false);
        for (const target of listener.buttons.values()) badge(target, 0);
        for (const [id, controller] of pending) {
            if ([...watchers].some(w => interested(w, id))) continue;
            controller.abort();
            pending.delete(id);
        }
        if (watchers.size) return;
        unsubscribe?.();
        unsubscribe = null;
        document.removeEventListener("visibilitychange", visibilityChanged);
        resuming = false;
        clearTimeout(timer);
        queued.clear();
        changed.clear();
    }

    return {
        valid,
        committed(actor, key) {
            if (valid() && owned.has(actor)) invalidate(key);
        },
        switchTo(id) {
            if (!rosterKnown || !owned.has(id)) return false;
            // Release old DOM and reads. The next header needs only the
            // fresh totals the picker already fetched, never chat contents.
            stop();
            for (const key of counts.keys()) {
                if ((key !== "activity" && !owned.has(key)) || fresh(key) === undefined) counts.delete(key);
            }
            return true;
        },
        watch(listener) {
            const identities = listener.activity ? [...listener.buttons.keys()] : listener.ids;
            if (identities) {
                if (rosterKnown && (identities.length !== owned.size || identities.some(id => !owned.has(id)))) counts.clear();
                rosterKnown = true;
                owned = new Set(identities);
            } else if (!owned.size) owned = new Set(listener.buttons.keys());
            watchers.add(listener);
            // Back recreates the For You header without a visibility change.
            // Use the same stale-positive pass as foregrounding. The inbox
            // starts its own Activity read on mount, but Requests does not.
            if (listener.ids && visible(listener)) {
                resuming = true;
                if (listener.folder === "inbox" && host.activityEnabled()) listener.shared = counts.get("activity");
            }
            // Main Chats already publishes changes to its tab badge.
            const tab = listener.mainUnread && document.getElementById("chatsTabBadge");
            if (tab) {
                listener.observer = new MutationObserver(() => { if (visible(listener)) render(listener); });
                listener.observer.observe(tab, { childList: true });
            }
            if (!unsubscribe) {
                unsubscribe = chatRealtime({ api: host.getAPI(), getUser: () => host.getAPI()?.user }).subscribe(event);
                document.addEventListener("visibilitychange", visibilityChanged);
            }
            refresh();
            return { stop: () => detach(listener), refresh, beginActivity: () => beginActivity(listener) };
        },
        stopHeaders() { for (const listener of watchers) if (listener.header) detach(listener); },
        stop,
    };
}

export function invalidateUnread(actor, key = actor) {
    current?.committed(actor, key);
}

function watch(buttons, visible, activity, account) {
    const owner = forYouUserId(), host = forYouScreens();
    if (!owner || !host?.chatEnabled() || (!buttons.size && !account?.actor) || buttons.size > MAX_PROFILES) return;
    if (!current?.valid()) {
        clear();
        current = summary(owner, host);
    }
    return current.watch({ buttons, visible, activity, ...account });
}

export function watchProfiles(buttons, visible) {
    return watch(buttons, visible, true);
}

// Opening a header reuses the switcher's counts. It never polls all inboxes.
export function watchOtherAccounts(header, actor, ids, mainUnread, visible, folder) {
    if (!header || !chatsEnabled() || !ids.includes(actor) || ids.length > MAX_PROFILES) return;
    return watch(new Map(), visible, false, { header, actor, ids, mainUnread, folder });
}

export async function watchInbox(header, active) {
    const owner = forYouUserId(), host = forYouScreens();
    const selection = await currentForYouSelection();
    if (!owner || !active() || owner !== forYouUserId() || host !== forYouScreens() || !host?.chatEnabled() ||
        selection?.for_you_mode !== "profile" || !selection.identity_id) return;
    // Subscribe to the selected inbox for the title dot. Only picker rows display counts.
    const buttons = new Map([[selection.identity_id, null]]);
    const visible = () => active() && header.getClientRects().length && !document.querySelector(".detail-screen:not(.hidden)");
    return watch(buttons, visible, false, { header });
}
