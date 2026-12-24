import { BLOCK_CHANGE_EVENT } from "../api.js";
import { serverClock } from "../server-clock.js";
import { cardsForViewer, ensureStyles, expiry, friend, inboxCard, live, stripItems } from "./strip.js";

// One viewer, one outstanding read shared by Chats and Plans. Expiry only
// removes items locally. Network refreshes come from the existing chat hooks.
export function createDiscovery({api,viewer,enabled,visible,root,refreshRecent,openPlans,closePlans,softHaptic,showToast}) {
    const owner = api.sessionRevision;
    const summary = root.querySelector(".pl-inbox");
    const blocked = new Set(), hidden = new Set();
    let closed = false, missing = false, held, data, pending, timer, rows = [], freshUntil = 0, opening = false;
    const valid = () => !closed && owner === api.sessionRevision && enabled();

    function paint() {
        clearTimeout(timer);
        if (!valid()) data = null;
        if (data) {
            data.plans = data.plans.filter(live);
            const next = data.plans.reduce((time,card)=>Math.min(time,expiry(card)),Infinity);
            if (Number.isFinite(next)) timer = setTimeout(paint,Math.max(1,Math.min(2147483647,next-serverClock.now())));
        }
        rows = stripItems(data,api);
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
                missing = false;
                data = cardsForViewer(result,viewer,blocked);
                if (data) data.plans = data.plans.filter(card=>!hidden.has(card.plan_id));
            } catch (error) {
                if (!valid() || task !== pending) return null;
                if ([401,403,404].includes(error?.status)) {
                    data = null;
                    missing = error.status !== 401;
                }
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
        if (button && held === button) { held = null; return; }
        if (!button || button.dataset.down === "start" || !valid() || !visible() || opening || !data) return;
        const {down,id} = button.dataset;
        const snapshot = data;
        const current = () => valid() && visible() && data === snapshot;
        if (id && !data.plans.some(p=>p.plan_id === id && live(p))) return paint();
        softHaptic();
        if (down === "hide") return hide(id);
        opening = true;
        try {
            await openPlans({down, id, strip:snapshot, isCurrent:current});
        } finally { opening = false; }
    }
    // Not now: private and immediate. The organizer is never told.
    async function hide(id) {
        const card = data?.plans.find(p=>p.plan_id === id);
        if (!card || !friend(card) || !valid()) return;
        hidden.add(id);
        data = {...data,plans:data.plans.filter(p=>p !== card)};
        paint();
        try {
            await api.request("/users/"+encodeURIComponent(viewer)+"/whos-down/"+encodeURIComponent(id)+"/hide",{method:"POST"});
        } catch (error) {
            if (error?.status !== 404) {
                hidden.delete(id);
                if (!valid()) return;
                void read(true);
                return showToast("Couldn't hide that. Try again.");
            }
        }
        if (valid()) showToast("Hidden. They won't know.");
    }
    // A friend's circle: hold it for Not now, as its iPhone menu.
    let holding, point;
    const release = () => { clearTimeout(holding); };
    async function menu(button) {
        const {id} = button.dataset;
        const {actionSheet} = await import("../safety/action-sheet.js");
        if (!valid() || !visible()) return;
        const choice = await actionSheet({title:button.querySelector(":scope > span:nth-child(2)").textContent,
            actions:[{value:"hide",label:"Not now"}]});
        if (choice === "hide") void hide(id);
    }
    function press(event) {
        release();
        held = null;
        const button = event.target.closest(".pl-bubble[data-down=friend]");
        if (!button || event.button) return;
        point = [event.clientX,event.clientY];
        holding = setTimeout(()=>{ held = button; softHaptic(); void menu(button); },500);
    }
    function move(event) {
        if (point && Math.hypot(event.clientX-point[0],event.clientY-point[1]) > 8) release();
    }
    function context(event) {
        if (event.target.closest(".pl-bubble[data-down=friend]")) event.preventDefault();
    }
    const holds = [["pointerdown",press],["pointermove",move],["pointerup",release],["pointercancel",release],["contextmenu",context]];
    for (const [type,handler] of holds) root.addEventListener(type,handler);
    root.addEventListener("click",tap);
    window.addEventListener(BLOCK_CHANGE_EVENT,onBlock);
    document.addEventListener("visibilitychange",onVisible);
    return {
        available:()=>valid() && !missing,
        rows:()=>valid() ? rows : [],refresh,read,invalidate,
        reset() {
            closed = true;
            root.removeEventListener("click",tap);
            release();
            for (const [type,handler] of holds) root.removeEventListener(type,handler);
            window.removeEventListener(BLOCK_CHANGE_EVENT,onBlock);
            document.removeEventListener("visibilitychange",onVisible);
            invalidate();
        },
    };
}
