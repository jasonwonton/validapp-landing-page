import { setRuntimeStyles } from "../runtime-style.js";
import { uiIcon } from "../ui-icons.js";

// CallVideoLayoutPolicy and CallActiveSpeakerPolicy on iOS. A momentary
// interruption shouldn't make the stage jump, nor should a pause in speech.
const HOLD_MS = 1500;
const PAGE_SIZE = 6;
const layoutFor = n => n < 2 ? "waiting" : n === 2 ? "pair" : n <= 6 ? "gallery" : n <= 12 ? "strip" : "pages";

export const pinIcon = `<svg class="ui-icon" viewBox="0 0 24 24" aria-hidden="true" fill="currentColor">
    <path d="M14 2 22 10 20 12 18 11 13 16 13 20 11 20 8 17 3 22 2 21 7 16 4 13 4 11 8 11 13 6 12 4Z"/>
    <path class="call-pin-slash" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" d="m3 3 18 18"/>
</svg>`;

const CALL_ICONS = {
    'chevron-down': '<path d="m5 9 7 7 7-7"/>',
    'chevron-up': '<path d="m5 15 7-7 7 7"/>',
    pip: '<path d="M21 11V7a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v10a2 2 0 0 0 2 2h5M7 9l4 4m0-4v4H7"/><rect x="13.5" y="14.5" width="8" height="6" rx="1.5" fill="currentColor"/>',
    speaking: '<path d="M3 10v4M7.5 7v10M12 3.5v17M16.5 7v10M21 10v4"/>',
    reconnect: '<path d="M4 11a8 8 0 0 1 14-4l2 2m0-5v5h-5M20 13a8 8 0 0 1-14 4l-2-2m0 5v-5h5"/>',
    poor: '<path d="M2 9.5a15 15 0 0 1 20 0M5.5 14a10 10 0 0 1 3.5-2.2M15 11.8a10 10 0 0 1 3.5 2.2M12 10v5"/><circle cx="12" cy="19.5" r="1" fill="currentColor"/>',
};
export const callIcon = name => `<svg class="ui-icon" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round">${CALL_ICONS[name]}</svg>`;

export function createCallTile(isLocal) {
    const card = document.createElement("article");
    card.className = "call-participant";
    card.classList.toggle("is-local", isLocal);
    card.innerHTML = `<b class="call-participant-avatar" aria-hidden="true"></b>
        <i class="call-camera-off" aria-hidden="true">${uiIcon("video-off")}</i>
        <span aria-hidden="true"><i class="call-speaking"></i>${uiIcon("mic-off")}<strong></strong><i class="call-poor">${callIcon("poor")}</i></span>
        <button type="button" class="call-pin" hidden>${pinIcon}</button>`;
    return {
        card, isLocal, tracks: new Map(), avatar: card.querySelector("b"),
        label: card.querySelector("strong"), pin: card.querySelector("button"),
    };
}

// A single grid owns all the cards. Changing grid placement rather than
// moving DOM nodes keeps LiveKit tracks attached and playing on Safari.
export function createCallLayout(root) {
    const track = document.createElement("div");
    track.className = "call-tile-grid";
    // Do not announce every speaker change over the conversation.
    track.setAttribute("aria-live", "off");
    const pager = document.createElement("div");
    pager.className = "call-pages";
    pager.innerHTML = `<button type="button" aria-label="Previous page">${uiIcon("back")}</button>
        <span role="status"></span><button type="button" aria-label="Next page">${uiIcon("next")}</button>`;
    const [previous, status, next] = pager.children;
    let tiles = [], pinned, speaker, since, timer;
    let page = 0, pages = 1;
    const pageWidth = () => (track.scrollWidth - track.clientWidth) / (pages - 1);
    function showPage(index) {
        page = Math.max(0, Math.min(index, pages - 1));
        previous.disabled = !page;
        next.disabled = page === pages - 1;
        status.textContent = `${page + 1} / ${pages}`;
    }
    track.addEventListener("scroll", () => {
        if (pages <= 1) return;
        const width = pageWidth();
        if (!width) return;
        const index = Math.round(track.scrollLeft / width);
        if (page !== index) showPage(index);
    }, {passive:true});
    pager.addEventListener("click", event => {
        event.stopPropagation();
        const button = event.target.closest("button");
        if (!button) return;
        showPage(page + (button === next ? 1 : -1));
        track.scrollLeft = pageWidth() * page;
    });
    track.addEventListener("click", event => {
        const button = event.target.closest(".call-pin");
        if (!button) return;
        event.stopPropagation();
        togglePin(tiles.find(t => t.pin === button));
    });

    // Only a call with one large tile has something to pin (CallParticipantListView.allowsPinning).
    const hasStage = () => root.dataset.layout === "strip" || root.dataset.layout === "pages";
    function togglePin(tile) {
        if (!tile || tile.isLocal || !hasStage()) return;
        pinned = pinned === tile ? null : tile;
        place();
    }
    // The people list pins the same tiles.
    const pins = {
        available: hasStage,
        has: person => pinned?.person === person,
        toggle: person => togglePin(tiles.find(t => t.person === person)),
    };

    function place() {
        const mode = root.dataset.layout;
        const staged = hasStage();
        const main = staged && (pinned || speaker) || tiles.find(t => !t.isLocal && t.avatar.hidden) || tiles.find(t => !t.isLocal);
        let index = 0;
        for (const tile of tiles) {
            const {card,pin,label} = tile;
            const onStage = (staged || mode === "pair") && tile === main;
            card.classList.toggle("is-stage", onStage);
            pin.hidden = !staged || tile.isLocal;
            if (!pin.hidden) {
                pin.setAttribute("aria-label", (pinned === tile ? "Unpin " : "Pin ") + label.textContent);
                pin.setAttribute("aria-pressed", String(pinned === tile));
            }
            let row = null, column = null;
            if (staged && !onStage) {
                const i = index++;
                const paged = mode === "pages";
                row = paged && i % PAGE_SIZE >= 3 ? 3 : 2;
                column = paged ? 1 + Math.floor(i / PAGE_SIZE)*3 + i%3 : i + 1;
            }
            card.classList.toggle("page-start", mode === "pages" && row === 2 && column%3 === 1);
            setRuntimeStyles(card, {"grid-row": row, "--call-column": column});
        }
    }

    function followSpeaker(reposition = false) {
        clearTimeout(timer);
        let loudest;
        for (const tile of tiles) {
            if (!tile.isLocal && tile.speaking && tile.hasCamera && (!loudest || tile.rank < loudest.rank)) loudest = tile;
        }
        if (loudest && speaker !== loudest) {
            const now = performance.now();
            const remaining = speaker ? HOLD_MS - (now - since) : 0;
            if (remaining > 0) timer = setTimeout(followSpeaker, remaining);
            else { speaker = loudest; since = now; reposition ||= !pinned; }
        }
        if (reposition) place();
    }

    function speakers(active) {
        const ranks = active && new Map(active.map((person,index) => [person,index]));
        let changed = false;
        for (const tile of tiles) {
            const rank = ranks ? ranks.get(tile.person) ?? -1 : tile.person.isSpeaking ? Math.max(0,tile.rank || 0) : -1;
            const speaking = rank >= 0 && !tile.muted;
            if (active && tile.rank === rank && tile.speaking === speaking) continue;
            changed = true;
            tile.rank = rank;
            tile.speaking = speaking;
            tile.card.classList.toggle("is-speaking", speaking);
            tile.card.classList.toggle("is-muted", tile.muted);
            tile.card.setAttribute("aria-label", [tile.label.textContent, speaking ? "Speaking" : tile.muted ? "Muted" : "Mic on",
                tile.avatar.hidden ? "Camera on" : "Camera off"].join(", "));
        }
        if (changed) followSpeaker(!active);
    }

    function sync(items) {
        tiles = items;
        if (!tiles.includes(pinned)) pinned = null;
        if (!tiles.includes(speaker)) speaker = null;
        const mode = layoutFor(tiles.length);
        if (root.dataset.layout !== mode) {
            page = 0;
            track.scrollLeft = 0;
            root.dataset.layout = mode;
        }
        if (track.parentElement !== root) root.replaceChildren(track,pager);
        for (const tile of tiles) if (tile.card.parentElement !== track) track.append(tile.card);
        pages = mode === "pages" ? Math.ceil((tiles.length - 1)/PAGE_SIZE) : 1;
        pager.hidden = pages === 1;
        if (!pager.hidden) showPage(page);
        const columns = mode === "pages" ? pages*3 : mode === "strip" ? tiles.length - 1 : tiles.length <= 4 ? 2 : 3;
        setRuntimeStyles(track, {"--columns": columns});
        speakers();
    }
    function reset() {
        clearTimeout(timer);
        tiles = [];
        pinned = speaker = null;
        delete root.dataset.layout;
        track.remove();
        pager.remove();
    }
    return {sync,speakers,reset,pins};
}
