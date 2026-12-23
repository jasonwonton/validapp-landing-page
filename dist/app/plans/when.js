export const times = {
    after_school: "After school", this_weekend: "This weekend", next_week: "Next week",
    exact: "Pick a time", decide_later: "Decide later", later_today: "Later today", now: "Now",
};
export function whenText(when) {
    if (when?.kind !== "exact") return times[when?.kind] || "";
    const at = new Date(when.at);
    return Number.isFinite(at.valueOf()) ? at.toLocaleString(undefined, { weekday:"short", month:"short", day:"numeric", hour:"numeric", minute:"2-digit" }) : "";
}
