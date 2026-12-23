import { currentForYouSelection, forYouScreens, forYouUserId, PROFILES_CHANGED } from "../for-you/profile-gate.js";
import { MAX_PROFILES } from "../for-you/setup-model.js";
import { chatRealtime } from "../chat/realtime.js";

const freshFor = 30_000;
let current;

function clear() {
    current?.stop();
    current = null;
}

for (const name of [PROFILES_CHANGED, "valid:signed-out", "valid:session-expired"]) window.addEventListener(name, clear);
window.addEventListener("valid:config-refreshed", () => { if (!forYouScreens()?.chatEnabled?.()) clear(); });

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

function positive(value) {
    return Number.isSafeInteger(value) && value > 0 ? value : 0;
}

function summary(owner, host) {
    const base = "/users/" + encodeURIComponent(owner);
    const watchers = new Set();
    const counts = new Map();
    const pending = new Map();
    const queued = new Set();
    let timer, unsubscribe;
    const valid = () => owner === forYouUserId() && host === forYouScreens() && host.chatEnabled();
    const visible = listener => valid() && !document.hidden && listener.visible();

    function render(listener) {
        for (const [id, target] of listener.buttons) {
            const activity = listener.activity && counts.get("activity")?.value.get(id);
            badge(target, (counts.get(id)?.value || 0) + (activity || 0));
        }
    }

    // A five-profile switcher must not compete with the live feed for
    // six simultaneous network requests on a low-end device.
    function drain() {
        for (const id of queued) {
            if (pending.size >= 2) break;
            queued.delete(id);
            if ([...watchers].some(w => visible(w) && (id === "activity" ? w.activity : w.buttons.has(id)))) void load(id);
        }
    }

    async function load(id) {
        if (pending.has(id) || Date.now() - (counts.get(id)?.at || 0) < freshFor) return;
        const controller = new AbortController();
        pending.set(id, controller);
        try {
            const path = id === "activity" ? "/activity/for-you"
                : "/for-you-chats?" + new URLSearchParams({ identity_id: id, folder: "inbox", limit: "30" });
            const page = await host.api.request(base + path, { signal: controller.signal });
            if (!valid() || controller.signal.aborted) return;
            const value = id === "activity"
                ? new Map((page.enabled ? page.profiles : []).slice(0, MAX_PROFILES).map(p => [p.identity_id, positive(p.unread)]))
                : page.chats.filter(room => room.identity_id === id && positive(room.unread_count)).length
                    + positive(page.requests?.unread);
            counts.set(id, { value, at: Date.now() });
            for (const listener of watchers) if (visible(listener)) render(listener);
        } catch {
            if (controller.signal.aborted) return;
            counts.delete(id);
            if (valid()) for (const listener of watchers) render(listener);
        } finally {
            if (pending.get(id) === controller) pending.delete(id);
            drain();
        }
    }

    function refresh() {
        for (const listener of watchers) {
            if (!visible(listener)) continue;
            render(listener);
            for (const id of listener.buttons.keys()) queued.add(id);
            if (listener.activity) queued.add("activity");
        }
        drain();
    }
    function invalidate(id) {
        pending.get(id)?.abort();
        pending.delete(id);
        counts.delete(id);
        clearTimeout(timer);
        if ([...watchers].some(visible)) timer = setTimeout(refresh, 500);
    }
    function event(e) {
        if (!valid()) return;
        if (["ready", "resync"].includes(e.type)) return refresh();
        if (!e.for_you_chat_id || !e.type?.startsWith("for_you_chat_") ||
            ["for_you_chat_typing", "for_you_chat_reaction"].includes(e.type)) return;
        if ([...watchers].some(w => w.buttons.has(e.identity_id))) invalidate(e.identity_id);
    }

    function detach(listener) {
        watchers.delete(listener);
        for (const target of listener.buttons.values()) badge(target, 0);
        for (const [id, controller] of pending) {
            if ([...watchers].some(w => id === "activity" ? w.activity : w.buttons.has(id))) continue;
            controller.abort();
            pending.delete(id);
        }
        if (watchers.size) return;
        unsubscribe?.();
        unsubscribe = null;
        document.removeEventListener("visibilitychange", refresh);
        clearTimeout(timer);
        queued.clear();
    }

    return {
        owner, host, invalidate,
        watch(listener) {
            watchers.add(listener);
            if (!unsubscribe) {
                unsubscribe = chatRealtime({ api: host.getAPI(), getUser: () => host.getAPI()?.user }).subscribe(event);
                document.addEventListener("visibilitychange", refresh);
            }
            refresh();
            return { stop: () => detach(listener), refresh };
        },
        stop() { for (const listener of watchers) detach(listener); },
    };
}

export function invalidateUnread(actor) {
    if (current?.owner === forYouUserId()) current.invalidate(actor);
}

function watch(buttons, visible, activity) {
    const owner = forYouUserId(), host = forYouScreens();
    if (!owner || !host?.chatEnabled() || !buttons.size || buttons.size > MAX_PROFILES) return;
    if (owner !== current?.owner || host !== current?.host) {
        clear();
        current = summary(owner, host);
    }
    return current.watch({ buttons, visible, activity });
}

export function watchProfiles(buttons, visible) {
    return watch(buttons, visible, true);
}

export async function watchInbox(button, active) {
    const owner = forYouUserId(), host = forYouScreens();
    const selection = await currentForYouSelection();
    if (!owner || !active() || owner !== forYouUserId() || host !== forYouScreens() || !host?.chatEnabled() ||
        selection?.for_you_mode !== "profile" || !selection.identity_id) return;
    const buttons = new Map([[selection.identity_id, button]]);
    const visible = () => active() && button.getClientRects().length && !document.querySelector(".detail-screen:not(.hidden)");
    return watch(buttons, visible, false);
}
