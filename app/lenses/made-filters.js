// The live camera's `filters`: the one filter someone made that is on its
// picture (docs/filters-people-make.md). It is here from the start and lasts as
// long as the camera, so a filter asked for while the lenses are still loading
// goes on when they are ready, and the one worn comes back when the camera
// reopens. What draws a filter loads only when one is worn.

/** `onWorn`: another one has just gone on. */
export function createMadeFilters({ onWorn = () => {} } = {}) {
    const listeners = new Set();
    let lenses = null, coming = null, arrived = null, turn = 0, making = null, previewing = null;
    // The filter in the row, and whether it is on.
    let kept = null, worn = null;

    function note(lens, on) {
        if (previewing) return;
        kept = lens ? { lens, on } : null;
        const now = on ? lens.filter : null;
        if (now === worn) return;
        const another = now && now.id !== worn?.id;
        worn = now;
        if (another) onWorn();
        for (const listener of [...listeners]) listener(worn);
    }
    async function lensOf(filter) {
        const { lensFor, wearable } = await import('../filters/model.js');
        return wearable(filter) ? lensFor(filter) : null;
    }
    async function wear(filter) {
        const mine = turn += 1;
        previewing = null;
        if (!filter) {
            if (lenses) await lenses.wear(null); else note(null, false);
            return true;
        }
        if (!coming) return false;
        const [lens, camera] = await Promise.all([lensOf(filter), coming]);
        if (!lens || !camera || camera !== lenses || mine !== turn) return false;
        return await camera.wear(lens) && camera === lenses;
    }
    async function preview(filter) {
        const mine = turn += 1;
        if (!filter && !previewing) return true;
        const camera = lenses;
        if (!camera) { previewing = null; return false; }
        const lens = filter ? await lensOf(filter) : null;
        if (mine !== turn || camera !== lenses || filter && !lens) return false;
        if (lens) { previewing = lens; return camera.wear(lens); }
        // The one that was on goes back on; with none, only the preview leaves.
        previewing = null;
        const back = kept;
        if (!back) return camera.wear(null);
        const on = await camera.wear(back.lens);
        if (on && !back.on) await camera.engine.setLens('original');
        return on;
    }

    return {
        /** What the camera calls: lenses are on their way, are here (null: they can't be), are gone. */
        expect() { coming = new Promise(resolve => { arrived = resolve; }); },
        attach(controller) { lenses = controller; if (making) lenses?.setMaking(making); arrived?.(controller); },
        detach() { turn += 1; previewing = null; arrived?.(null); lenses = coming = arrived = null; },
        /** The filter in the row last time, for the lenses to start with. */
        get kept() { return kept; },
        note,
        filters: {
            wear, preview,
            get worn() { return worn; },
            subscribe(listener) { listeners.add(listener); return () => listeners.delete(listener); },
            /** The circle of one being made: { progress 0 to 1, thumbnail (an address), name, colors }, or null. */
            setMaking(value) { making = value; lenses?.setMaking(value); },
        },
    };
}
