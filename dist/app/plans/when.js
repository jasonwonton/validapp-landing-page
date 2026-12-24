export const times = {
    after_school: "After school", this_weekend: "This weekend", next_week: "Next week",
    exact: "Pick a time", decide_later: "Let's figure it out", later_today: "Later today", now: "Now",
};
const day = 86400000;
const format = (at,options) => at.toLocaleString(undefined,options);
// PlanWhen.label: "After school", "Today 6:00 PM", "Fri 6:00 PM".
export function whenText(when) {
    if (when?.kind === "decide_later") return "Time to figure out";
    if (when?.kind !== "exact") return times[when?.kind] || "";
    const at = new Date(when.at);
    if (!Number.isFinite(at.valueOf())) return "Time to figure out";
    const clock = format(at,{hour:"numeric",minute:"2-digit"});
    const days = Math.round((new Date(at).setHours(0,0,0,0) - new Date().setHours(0,0,0,0)) / day);
    if (days === 0 || days === 1) return (days ? "Tomorrow " : "Today ")+clock;
    return format(at,days > 1 && days < 7 ? {weekday:"short"} : {weekday:"short",month:"short",day:"numeric"})+" "+clock;
}
// WhosDownCard.shortWhen: the circle's second line.
export function shortWhen(when) {
    if (when?.kind === "decide_later" || (when?.kind !== "exact" && !Object.hasOwn(times,when?.kind || ""))) return "soon";
    if (when.kind !== "exact") return times[when.kind].toLowerCase();
    const at = new Date(when.at);
    if (!Number.isFinite(at.valueOf())) return "soon";
    if (at.toDateString() !== new Date().toDateString()) return format(at,{weekday:"short"});
    return format(at,{hour:"numeric",...(at.getMinutes() ? {minute:"2-digit"} : {})});
}
