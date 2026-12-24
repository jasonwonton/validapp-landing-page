import { BLOCK_CHANGE_EVENT } from "../api.js";
import { serverClock } from "../server-clock.js";
import { cardsForViewer, ensureStyles, expiry, inboxCard, live, stripItems } from "./strip.js";

// One viewer, one outstanding read shared by Chats and Plans. Expiry only
// removes items locally. Network refreshes come from the existing chat hooks.
export function createDiscovery({api,viewer,enabled,visible,root,refreshRecent,openPlans,closePlans,softHaptic}) {
    const owner = api.sessionRevision;
    const summary = root.querySelector(".pl-inbox");
    const blocked = new Set();
    let closed = false, data, pending, timer, rows = [], freshUntil = 0, opening = false;
    const valid = () => !closed && owner === api.sessionRevision && enabled();

    function paint() {
        clearTimeout(timer);
        if (!valid()) data = null;
        if (data) {
            data.plans = data.plans.filter(live);
            const next = data.plans.reduce((time,card)=>Math.min(time,expiry(card)),Infinity);
            if (Number.isFinite(next)) timer = setTimeout(paint,Math.max(1,Math.min(2147483647,next-serverClock.now())));
        }
        rows = stripItems(data,api,true);
        const html = inboxCard(data?.plans || [],api);
        if (summary.innerHTML !== html) summary.innerHTML = html;
        summary.hidden = !html;
        refreshRecent();
    }
    function invalidate() {
        pending?.controller.abort();
        pending = null;
        freshUntil = 0;
        data = null;
        paint();
    }
    async function read(force = false) {
        if (!valid()) return null;
        if (pending) return pending.promise;
        if (!force && Date.now() < freshUntil) return data;
        const controller = new AbortController();
        const task = pending = {controller};
        task.promise = (async () => {
            try {
                const [result] = await Promise.all([
                    api.request("/users/"+encodeURIComponent(viewer)+"/whos-down",{signal:controller.signal}),
                    ensureStyles(),
                ]);
                if (!valid() || task !== pending) return null;
                data = cardsForViewer(result,viewer,blocked);
            } catch (error) {
                if (!valid() || task !== pending) return null;
                if ([401,403,404].includes(error?.status)) data = null;
                else if (data) {
                    // Stale cards may still be viewed during a network failure,
                    // but previous capacity cannot authorize a new upload.
                    data = {...data,open_plans_left:null};
                    paint();
                    return null;
                }
            }
            freshUntil = Date.now() + 30000;
            paint();
            return data;
        })().finally(()=>{ if (pending === task) pending = null; });
        return task.promise;
    }
    function refresh(force = false) {
        if (valid() && visible() && !document.hidden) void read(force);
    }
    function onVisible() { refresh(); }
    function onBlock({detail}) {
        if (!valid() || String(detail?.viewerId) !== String(viewer)) return;
        if (detail.personId) {
            if (detail.blocked === false) blocked.delete(String(detail.personId));
            else blocked.add(String(detail.personId));
        }
        invalidate();
        closePlans();
        refresh();
    }
    async function tap(event) {
        const button = event.target.closest("[data-down]");
        if (!button || !valid() || !visible() || opening || !data) return;
        const {down,id} = button.dataset;
        const snapshot = data;
        const current = () => valid() && visible() && data === snapshot;
        if (id && !data.plans.some(p=>p.plan_id === id && live(p))) return paint();
        if (down === "start" && !(data.open_plans_left > 0)) return;
        softHaptic();
        opening = true;
        try {
            await openPlans(down === "start" ? {compose:true,open:true,isCurrent:current} :
                {down, id, strip:snapshot, isCurrent:current});
        } finally { opening = false; }
    }
    root.addEventListener("click",tap);
    window.addEventListener(BLOCK_CHANGE_EVENT,onBlock);
    document.addEventListener("visibilitychange",onVisible);
    return {
        hasStart:()=>valid() && data?.open_plans_left > 0,
        rows:()=>valid() ? rows : [],refresh,read,invalidate,
        reset() {
            closed = true;
            root.removeEventListener("click",tap);
            window.removeEventListener(BLOCK_CHANGE_EVENT,onBlock);
            document.removeEventListener("visibilitychange",onVisible);
            invalidate();
        },
    };
}
