import { activityEntry, ensureStylesheet, PROFILE_ACTIVITY_READ } from "../activity/index.js";
import { createActivityMedia } from "../activity/media.js";
import { changeFollow } from "../activity/follow.js";
import { createPeople } from "../activity/people.js";
import { activityRowMarkup } from "../activity/view.js";
import { createLiveRefresh } from "../activity/model.js";
import { uiIcon } from "../ui-icons-more.js";
import { ICONS, esc } from "../for-you/view.js";
import { showToast } from "../toast.js";
import { badge } from "./unread.js";

// ForYouActivity.swift. An older server can return unfiltered account
// activity, so verify the recipient and kind before previewing or reading.
const groups = {
    follows: {
        title: "New followers", empty: "New followers show up here", icon: uiIcon("person-plus-filled"),
        kinds: ["profile_followed", "profile_follow_requested", "profile_follow_approved"],
    },
    likes: {
        title: "Likes", empty: "Likes on your posts show up here", icon: ICONS.heart,
        kinds: ["profile_post_liked"],
    },
    comments: {
        title: "Comments", empty: "Comments and mentions show up here", icon: uiIcon("bubble-filled"),
        kinds: ["profile_post_commented", "profile_comment_replied", "profile_mentioned",
            "profile_comment_video_replied", "profile_post_video_replied"],
    },
    reposts: {
        title: "Reposts", empty: "Reposts of your posts show up here", icon: ICONS.repost,
        kinds: ["profile_post_reposted"],
    },
};

function matches(item, actor, group) {
    if (item?.profile?.id !== actor || !group.kinds.includes(item.kind)) return false;
    // An approval opens the profile that approved. Other destinations
    // carrying a profile ID belong to the recipient.
    const target = item.destination?.identity_id;
    return !target || target === actor || (item.kind === "profile_follow_approved" && item.destination.route === "for_you_profile");
}
const endpoint = owner => "/users/" + encodeURIComponent(owner) + "/activity";

export function activityGroups({ owner, actor, valid, host, request, beginActivity }, card, open) {
    const enabled = () => valid() && host.activityEnabled?.() === true;
    let loading, dirty, loadedAt = 0;
    async function load() {
        if (!enabled() || document.hidden) return;
        if (loading) { dirty = true; return; }
        loading = true;
        const publish = beginActivity?.();
        let profiles;
        try {
            const data = await request(endpoint(owner) + "/for-you?" + new URLSearchParams({ identity_id: actor }));
            if (!enabled() || dirty) return;
            card.replaceChildren();
            if (data?.enabled === false) profiles = [];
            if (data?.enabled !== true || !Array.isArray(data.groups) || !data.groups.some(row => Object.hasOwn(groups, row?.group))) return;
            loadedAt = Date.now();
            profiles = data.profiles;
            for (const [key, group] of Object.entries(groups)) {
                const summary = data.groups.find(item => item?.group === key);
                const latest = matches(summary?.latest, actor, group) ? summary.latest.text : null;
                const count = Number.isSafeInteger(summary?.unread) && summary.unread > 0 ? summary.unread : 0;
                const button = document.createElement("button");
                button.type = "button";
                button.className = "dm-summary";
                button.dataset.group = key;
                button.dataset.haptic = "selection";
                button.innerHTML = `<i>${group.icon}</i><span><b>${group.title}</b><small>${esc(latest || group.empty)}</small></span>`;
                badge(button, count);
                button.insertAdjacentHTML("beforeend", ICONS.back);
                button.setAttribute("aria-label", [group.title, count && count + " new", latest].filter(Boolean).join(", "));
                button.onclick = () => { if (enabled() && button.isConnected && !document.hidden) open(key); };
                card.append(button);
            }
        } catch { /* Older servers have no profile summaries. Leave the inbox usable. */ }
        finally {
            loading = false;
            if (dirty) { dirty = false; void load(); }
            else if (enabled()) publish?.(profiles);
        }
    }
    function refresh() {
        if (!enabled()) { loadedAt = 0; card.replaceChildren(); }
        else if (!document.hidden && !loading && Date.now() - loadedAt >= 30000) {
            live.stop();
            void load();
        }
    }
    const live = createLiveRefresh(load);
    document.addEventListener("visibilitychange", refresh);
    window.addEventListener("valid:config-refreshed", refresh);
    window.addEventListener(PROFILE_ACTIVITY_READ, load);
    void load();
    return {
        receive(event) {
            // Calls keep the stream alive. Remember a missed event even if a
            // short background visit ends inside the summary reuse window.
            loadedAt = 0;
            if (loading) dirty = true;
            else if (!document.hidden) live.receive(event);
        },
        stop() {
            live.stop();
            window.removeEventListener(PROFILE_ACTIVITY_READ, load);
            window.removeEventListener("valid:config-refreshed", refresh);
            document.removeEventListener("visibilitychange", refresh);
        },
    };
}

export function activityList({ owner, actor, valid, host, request, screen, back }, key, username) {
    const group = groups[key];
    const visit = new AbortController();
    const current = () => !visit.signal.aborted && valid() && host.activityEnabled?.() === true;
    const visible = () => current() && !document.hidden && !screen.inert && !document.querySelector("dialog[open]") &&
        screen === [...document.querySelectorAll(".detail-screen:not(.hidden)")].at(-1);
    screen.setAttribute("aria-label", group.title + ", @" + username);
    screen.querySelector("[data-title]").textContent = group.title;
    screen.querySelector("header small").textContent = "@" + username;
    const pane = screen.querySelector(".dm-pane");
    pane.innerHTML = `<div class="dm-scroll"><ul class="activity-rows activity-content"></ul>
        <span class="fy-spinner fy-spinner-dark dm-loading" role="img" aria-label="Loading" hidden></span>
        <p role="status"></p><button type="button" class="fy-follow-button" hidden>Try again</button></div>`;
    const scroll = pane.querySelector(".dm-scroll");
    const paging = pane.querySelector(".dm-loading");
    const rows = pane.querySelector("ul");
    const status = pane.querySelector("p");
    // Only a failed page needs a tap; the next one loads near the list's end.
    const retry = pane.querySelector("button");
    const items = new Map();
    const blockedHere = new Set();
    const canOpen = id => current() && !blockedHere.has(id) && !host.blocked(id);
    const denied = item => !item.anonymous && item.actors?.some(person => person.identity_kind === "alt" && !canOpen(person.user_id));
    const context = { api: host.getAPI(), owner, current, canOpen, request };
    const media = createActivityMedia(context);
    const people = createPeople({ ...context, openScreen: host.openScreen, closeScreen: host.closeScreen,
        openDestination: (target, valid) => host.openDestination(target, valid, visit.signal) });
    let cursor, loading, opening, resume, empty = 0;
    async function load() {
        if (loading || !current()) return;
        if (!visible()) { resume = true; return; }
        loading = true;
        resume = false;
        retry.hidden = true;
        paging.hidden = !items.size;
        status.textContent = items.size ? "" : "Loading…";
        const params = new URLSearchParams({ identity_id: actor, group: key, limit: "30" });
        if (cursor) params.set("cursor", cursor);
        try {
            const [page] = await Promise.all([request(endpoint(owner) + "?" + params), ensureStylesheet()]);
            if (!current()) return;
            if (!visible()) { resume = true; return; }
            if (page.enabled === false) return back();
            if (page.enabled !== true || !Array.isArray(page.items)) throw new Error("Invalid activity page");
            const ids = [], before = items.size;
            const now = new Date();
            for (const item of page.items) {
                if (!matches(item, actor, group) || denied(item) || !Number.isSafeInteger(item.id) || items.has(item.id)) continue;
                const entry = activityEntry(item, item.id, items.size, host.getAPI(), now, item.unread === true, null, canOpen);
                const row = document.createElement("li");
                row.innerHTML = activityRowMarkup(entry);
                rows.append(row);
                items.set(item.id, item);
                media.mount(row, item);
                if (entry.isUnread) ids.push(item.id);
            }
            cursor = page.next_cursor !== cursor ? page.next_cursor : null;
            // An older server's pages can hold nothing for this list: stop asking after a few.
            empty = items.size > before ? 0 : empty + 1;
            if (empty === 3) cursor = null;
            status.textContent = items.size || cursor ? "" : group.empty;
            // The bell's through timestamp would clear unrelated profiles and
            // groups. Keep this visit's dots and let the next summary reconcile.
            if (ids.length && visible()) {
                void request(endpoint(owner) + "/read", { method: "POST", body: { ids } },
                    () => window.dispatchEvent(new Event(PROFILE_ACTIVITY_READ))).catch(() => {});
            }
        } catch {
            if (!current()) return;
            status.textContent = "Couldn’t load this. Try again.";
            retry.hidden = false;
        } finally {
            loading = false;
            paging.hidden = true;
            loadNear();
        }
    }
    // ForYouActivityListModel.rowAppeared: the last row coming near brings the next page.
    function loadNear() {
        if (!cursor || loading || resume || !retry.hidden || !visible()) return;
        if (scroll.scrollHeight - scroll.clientHeight - scroll.scrollTop < 200) void load();
    }
    rows.onclick = async event => {
        const row = event.target.closest("[data-activity-row]");
        const item = row && items.get(Number(row.dataset.activityRow));
        if (!visible() || opening || !item?.destination) return;
        const button = event.target.closest("[data-activity-follow]");
        if (button) return changeFollow({ item, owner, current, button });
        opening = true;
        try {
            if (event.target.closest("[data-activity-faces]")) await people.open(item);
            else await host.openDestination(item.destination, current, visit.signal);
        }
        catch { if (visible()) showToast("Couldn’t load this. Try again."); }
        finally {
            opening = false;
            if (resume && visible()) void load();
        }
    };
    function refresh() {
        if (!valid()) return;
        if (!host.activityEnabled()) return back();
        if (resume && visible()) void load();
    }
    function blocked(event) {
        if (event.detail?.profileId) blockedHere.add(event.detail.profileId);
        queueMicrotask(() => {
            if (!current()) return;
            people.dismiss();
            media.clearRows();
            for (const row of Array.from(rows.children)) {
                const item = items.get(Number(row.firstElementChild.dataset.activityRow));
                if (denied(item)) {
                    items.delete(item.id);
                    row.remove();
                } else media.mount(row, item);
            }
            if (!items.size && !cursor && !loading) status.textContent = group.empty;
            loadNear();
        });
    }
    window.addEventListener("valid:for-you-owner-blocked", blocked);
    retry.onclick = load;
    scroll.addEventListener("scroll", loadNear, { passive: true });
    document.addEventListener("close", refresh, true);
    window.addEventListener("valid:config-refreshed", refresh);
    document.addEventListener("visibilitychange", refresh);
    void load();
    return () => {
        visit.abort();
        people.reset();
        media.reset();
        window.removeEventListener("valid:for-you-owner-blocked", blocked);
        document.removeEventListener("close", refresh, true);
        window.removeEventListener("valid:config-refreshed", refresh);
        document.removeEventListener("visibilitychange", refresh);
    };
}
