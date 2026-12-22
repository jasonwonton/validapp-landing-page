import { timeZone } from "../friends/model.js";

// six7 app/config/plans_rules.py. The server still screens text and rechecks
// every invitation and join against the whole group.
export const activities = {
    hang_out: ["🛋️", "Just hang out"], get_food: ["🍔", "Get food"], boba: ["🧋", "Get boba"],
    movie: ["🎬", "Movie"], mall: ["🛍️", "Mall"], game: ["🎮", "Play games"], study: ["📚", "Study"],
    football_game: ["🏈", "Football game"], basketball_game: ["🏀", "Basketball game"],
    baseball_game: ["⚾", "Baseball game"], sports_game: ["🏟️", "Sports game"], other: ["✨", "Other"],
};
export const times = {
    after_school: "After school", this_weekend: "This weekend", next_week: "Next week",
    exact: "Pick a time", decide_later: "Decide later", later_today: "Later today", now: "Now",
};
export function whenText(when) {
    if (when?.kind !== "exact") return times[when?.kind] || "";
    const at = new Date(when.at);
    return Number.isFinite(at.valueOf()) ? at.toLocaleString(undefined, { weekday:"short", month:"short", day:"numeric", hour:"numeric", minute:"2-digit" }) : "";
}

export function whenPayload(kind, exact) {
    if (!Object.hasOwn(times, kind)) return null;
    const result = { kind, timezone:timeZone() };
    if (kind === "exact") {
        const date = new Date(exact);
        const ahead = date.valueOf() - Date.now();
        if (!(ahead > 0 && ahead <= 60 * 86400000)) return null;
        result.at = date.toISOString();
    }
    return result;
}

export function createPayload(draft) {
    return {
        recipient_user_ids: draft.picked,
        activity_key: draft.activity,
        activity_text: draft.activity === "other" ? draft.custom?.trim() : null,
        when: whenPayload(draft.kind, draft.exact),
        where: draft.where?.trim() || null,
        note: draft.note?.trim() || null,
        whos_down: draft.open === true,
        post_hangout_to_school: draft.open === true && draft.school === true,
    };
}

export function actions(plan) {
    const live = ["pending", "active"].includes(plan.status);
    const organizer = live && plan.viewer_role === "organizer";
    const member = plan.status === "active" && plan.viewer_role === "member" && plan.viewer_invite_state === "accepted";
    const answer = live && plan.viewer_role === "invitee" && plan.viewer_invite_state === "pending"
        && (!plan.invite_expires_at || Date.parse(plan.invite_expires_at) > Date.now());
    return { answer, cancel:organizer, leave:member, manage:member || organizer,
        invite:(member || organizer) && plan.spots_left !== 0 };
}

export function selectionLimit(eligibility) {
    if (eligibility.pending_asks_left === 0 && eligibility.spots_left == null) return 0;
    return Math.max(0, Math.min(49, eligibility.max_recipients - 1, eligibility.daily_invites_left, eligibility.spots_left ?? 49));
}

export const canShowHangout = config => config?.plans_enabled === true;

export function appendUnique(current = [], next = [], key) {
    return [...new Map([...current, ...next].map(row => [row[key], row])).values()];
}

export function mergePage(current, next) {
    // A changed audience invalidates every earlier signed URL. Always paint
    // School from one fresh response if membership changes mid-scroll.
    if (!current || current.plan_id !== next.plan_id || current.view !== next.view) return next;
    return { ...next, pics:appendUnique(current.pics,next.pics,"item_id"), videos:appendUnique(current.videos,next.videos,"item_id") };
}
