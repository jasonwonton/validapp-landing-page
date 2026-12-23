// ActivityFollowBackButton and ActivityStore.followBack. Only the server can
// offer this action. Neither a group nor a main account is a follow target.
import { isForYouProfile } from "./model.js";

const titles = { follow: "Follow back", requested: "Requested", following: "Following" };
// The bell can rebuild a row during a write. Lock the edge, not the DOM node.
const pending = new Map();
let sequence = 0;

function edge(item) {
    if (item?.kind !== "profile_followed" || item.anonymous || (item.actor_count ?? 1) !== 1 ||
        !Array.isArray(item.actors) || item.actors.length !== 1 ||
        typeof item.follow_back !== "string" || !Object.hasOwn(titles, item.follow_back)) return;
    const [actor] = item.actors;
    const target = actor?.user_id, mine = item.profile?.id;
    if (!isForYouProfile(actor) || typeof target !== "string" || !target ||
        typeof mine !== "string" || !mine || mine === target) return;
    return { target, mine, key: JSON.stringify([mine, target]) };
}

export function followButton(item) {
    const pair = edge(item);
    if (!pair) return "";
    const state = item.follow_back;
    const wait = pending.get(pair.key);
    return `<button type="button" class="activity-follow" data-activity-follow="${state}" data-haptic="selection"${wait ? ` disabled data-activity-wait="${wait}"` : ""}><span>${titles[state]}</span></button>`;
}

export async function changeFollow({ item, owner, current, button }) {
    const pair = edge(item);
    if (!pair || !owner || !current() || !button || button.disabled || pending.has(pair.key)) return;
    const { key, mine, target } = pair;
    const before = item.follow_back;
    if (button.dataset.activityFollow !== before) return;
    button.disabled = true;
    const wait = ++sequence;
    pending.set(key, wait);
    try {
        // Keep the signed-out or For You-off bell free of For You code.
        const gate = await import("../for-you/profile-gate.js");
        const host = gate.forYouScreens();
        const active = () => current() && host?.enabled() && host === gate.forYouScreens() &&
            gate.forYouUserId() === owner && !host.blocked(target) && edge(item)?.key === key && item.follow_back === before;
        if (!active()) return;
        if (before !== "follow") {
            const { unfollowConfirm } = await import("../for-you/follow-lists.js");
            const row = { username: item.actors[0].username || "this profile", is_private: item.follow_back_private === true };
            if (!active() || !await unfollowConfirm(row, before === "requested") || !active()) return;
        }
        const [api, selection, { hasForYouProfile }, { isWebOff }] = await Promise.all([
            gate.forYouSetupAPI(), gate.currentForYouSelection(), import("../for-you/setup-model.js"), import("../for-you/contract.js"),
        ]);
        if (!active() || !api || !hasForYouProfile(selection)) return;
        // The bell mixes profiles. Follow as the recipient of this event,
        // without changing the viewer's selected profile.
        let state;
        try {
            state = before === "follow" ? await api.follow(target, mine) : await api.unfollow(target, mine);
        } catch (error) {
            if (active() && isWebOff(error)) host.turnOff();
            return;
        }
        if (!active() || typeof state?.following !== "boolean") return;
        const selected = await gate.currentForYouSelection();
        if (!active()) return;
        const next = state.following ? "following" : state.requested === true ? "requested" : "follow";
        item.follow_back = next;
        button.dataset.activityFollow = next;
        button.querySelector("span").textContent = titles[next];
        if (selected?.identity_id === mine) {
            host.followChanged(target, { following: next === "following", requested: next === "requested" });
        }
        return next;
    } catch {
        // As on iOS, a failed write leaves the previous action available.
    } finally {
        pending.delete(key);
        button.disabled = false;
        // A different visit may have rendered this edge while the original
        // was pending. Unlock its own button without applying stale data.
        for (const row of document.querySelectorAll(`button[data-activity-wait="${wait}"]`)) {
            delete row.dataset.activityWait;
            row.disabled = false;
        }
    }
}
