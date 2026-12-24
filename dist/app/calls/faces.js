import { mediaImageMarkup } from "../media-url.js";

// iOS CallCoordinator+Profiles: the photos on the call screen, its tiles, the
// people list and the small call bar. A photo that does not arrive leaves the
// name's first letter, and never holds up the call.
export function createCallFaces({ api, viewer, onChange }) {
    let owner = null, photos = new Map(), asked = new Set();
    const key = id => String(id || "").toLowerCase();

    function claim() {
        if (owner === viewer()) return;
        owner = viewer(); photos = new Map(); asked = new Set();
    }

    async function load(ids) {
        claim();
        const wanted = [...new Set((ids || []).map(key))].filter(id => id && !asked.has(id)).slice(0, 100);
        if (!wanted.length || !owner || !api.request) return;
        for (const id of wanted) asked.add(id);
        const mine = photos, result = await Promise.resolve(api.request("/users/profiles/lookup", {
            method: "POST", body: JSON.stringify({ user_ids: wanted }),
        })).catch(() => null);
        if (mine !== photos || owner !== viewer()) return;
        for (const person of result?.profiles || []) {
            const sources = [person.profile_picture_url_medium, person.profile_picture_url, person.profile_picture_url_thumb]
                .filter(url => url && !/\/default\.png(?:\?|$)/.test(url));
            if (sources.length) photos.set(key(person.user_id), sources);
        }
        if (photos.size) onChange();
    }

    // Repainted on every participant event, so it only touches the page when
    // the person or their photo changed.
    function paint(node, id, name) {
        claim();
        const initial = (Array.from(String(name || "").trim())[0] || "").toUpperCase();
        const sources = photos.get(key(id)) || [];
        const stamp = `${initial} ${sources[0] || ""}`;
        if (node.dataset.face === stamp) return;
        node.dataset.face = stamp;
        const markup = sources.length ? mediaImageMarkup(sources, { initials: initial || "V", loading: null }) : "";
        if (markup) node.innerHTML = markup;
        else node.textContent = initial;
    }

    return { load, paint };
}
