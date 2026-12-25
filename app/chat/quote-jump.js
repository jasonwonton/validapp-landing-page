// A tap on a quote goes to the message it answers and lights it for a second
// (ChatRoomJumps on iPhone). A message carries only its original's id, so one
// that isn't loaded is looked for in older pages. They are kept here until it
// is found and join the room in one step, so the list never moves meanwhile.
const PAGE_LIMIT = 20;
const LIGHT_MS = 1_800;
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export function createQuoteJumps({ timeline, states, scope, busy, has, cursor, fetchOlder, denied, merge, rowOf, settle, describe, render }) {
    const live = document.createElement("div");
    live.className = "visually-hidden";
    live.setAttribute("role", "status");
    timeline.after(live);
    let search = null;
    // Pages already read but not in the room: the next tap goes on from them.
    let kept = null;
    let lit = null;

    // Only a drag that really moved the list means the person moved on. The
    // browser can scroll before it tells of the touch, so the place to measure
    // from is where the list last was without one.
    const moved = () => { if (search?.touched && Math.abs(timeline.scrollTop - search.top) > 8) end(search); };
    for (const type of ["touchmove", "wheel", "keydown"]) timeline.addEventListener(type, () => {
        if (search) { search.touched = true; moved(); }
    }, { passive: true });
    timeline.addEventListener("scroll", () => {
        if (search && !search.touched) search.top = timeline.scrollTop;
        moved();
    }, { passive: true });

    function setState(id, state) {
        if (states.get(id) === state) return;
        if (state) states.set(id, state); else states.delete(id);
        render();
    }

    function end(own, state = null) {
        if (search !== own) return;
        search = null;
        setState(own.id, state);
    }

    function light(row) {
        clearTimeout(lit?.timer);
        lit?.row.classList.remove("is-jump-lit");
        void row.offsetWidth; // The same row again: its light starts over.
        row.classList.add("is-jump-lit");
        lit = { row, timer: setTimeout(() => row.classList.remove("is-jump-lit"), LIGHT_MS) };
    }

    function show(id) {
        const row = rowOf(id);
        if (!row) return false;
        const view = timeline.getBoundingClientRect(), box = row.getBoundingClientRect();
        // Already on screen: the light alone answers the tap.
        if (box.top < view.top || box.bottom > view.bottom) {
            timeline.scrollTop += box.top + box.height / 2 - (view.top + view.height / 2);
            settle();
        }
        light(row);
        live.textContent = describe(id);
        return true;
    }

    async function find(own) {
        const current = () => search === own && own.scope === scope();
        for (let waits = 0; busy(); waits++) {
            if (waits === 100) return "failed";
            await wait(100);
            if (!current()) return null;
        }
        if (has(own.id)) return "found";
        const start = cursor();
        if (kept?.scope !== own.scope || kept.start !== start) kept = { scope: own.scope, start, next: start, items: [] };
        for (let pages = 0; kept.next; pages++) {
            if (pages === PAGE_LIMIT) return null;
            const before = kept.next;
            let page;
            try { page = await fetchOlder(before); } catch (error) {
                if (current() && [401, 403, 404].includes(error?.status)) await denied();
                return "failed";
            }
            if (!current()) return null;
            const items = (page.items || []).filter((item) => item.room_sequence < before);
            // Never loop on an answer that makes no progress.
            if (!items.length && page.items?.length) return "failed";
            kept.items = [...items, ...kept.items];
            kept.next = items.length && page.next_before_sequence < before ? page.next_before_sequence : null;
            if (!items.some((item) => String(item.id) === own.id)) continue;
            // The room loaded older pages itself meanwhile: these no longer join it.
            while (busy()) { await wait(50); if (!current()) return null; }
            if (cursor() !== kept.start) return has(own.id) ? "found" : "failed";
            merge(kept.items, kept.next);
            kept = null;
            return "found";
        }
        return "unavailable";
    }

    return async function open(messageId) {
        const id = String(messageId);
        if (search) end(search);
        if (has(id) && show(id)) return states.delete(id);
        const own = search = { id, scope: scope(), top: timeline.scrollTop, touched: false };
        setState(id, "loading");
        const outcome = await find(own);
        if (search !== own) return;
        if (own.scope !== scope()) return end(own);
        if (outcome === "unavailable") window.ValidPreferences?.haptic?.("warning");
        if (outcome !== "found") return end(own, outcome);
        search = null;
        states.delete(id);
        render();
        if (!show(id)) setState(id, "unavailable");
    };
}
