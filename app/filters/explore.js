// Explore (iPhone CameraFilterDirectorySheet): Popular, New and Yours, the
// kinds, a name search behind its switch, the challenges above the filters,
// and each filter's page with Wear it. Opened over the camera.
import {
    action, chip, COPY, countTag, createFilterList, fillGrid, filterPage, make, openSheet, sheetHeader, spinner, thumbnail, watchEnd, wearsLine,
} from "./page.js";
import { yoursView } from "./yours.js";

/** CameraFilterDirectoryCategory, in the iPhone's order. */
export const KINDS = Object.freeze([
    ["crowns_hats", "Crowns & hats"], ["glasses", "Glasses"], ["characters", "Characters"],
    ["spooky", "Spooky"], ["makeup", "Makeup"], ["stickers", "Stickers"],
]);
const SEARCH_WAIT = 300;

/** What a search looks for: two letters or more, or null. */
export function searchTerm(query, enabled = true) {
    const term = String(query || "").trim();
    return enabled && term.length >= 2 ? term : null;
}

/**
 * @param {object} context docs/filters-people-make.md; also `openProfile(identityId)`, `chatAPI` and `usage` where there are any
 * @param {object} [options]
 * @param {"popular" | "new" | "yours"} [options.tab]
 * @param {object} [options.filter] opens on this filter's page (See filter on the camera)
 * @param {() => void} [options.onMake] Yours' Make a Filter, after Explore has gone
 * @param {(filter: object) => void} [options.onWear] it is on, and Explore has gone
 * @param {(filter: object) => void} [options.onEdit] Edit filter, after Explore has gone; without it the row is left out
 * @param {Element | ((slot: { view: "row" | "grid", search: string | null, signal: AbortSignal, leave: (then?: () => void) => void }) => Element | null)} [options.challenges]
 *   the challenges: a row above the filters, and alone, two across, under their chip and See all. A function draws
 *   them for that place and search (null: none found) until `signal` ends; `leave` closes Explore, then runs.
 * @returns {{ close(): void }}
 */
export function openExplore(context, { tab = "popular", filter = null, onMake = () => {}, onWear = () => {}, onEdit = null, challenges = null } = {}) {
    const config = context.getConfig?.() || {};
    const searches = config.camera_filter_directory_search_enabled === true, hasYours = config.camera_filter_yours_enabled === true;
    const state = { tab: tab === "new" ? "new" : "popular", yours: tab === "yours" && hasYours && !filter, kind: null, challenges: false, query: "" };
    let page = null, yours = null, asked = null, waiting = 0;

    const sheet = openSheet({
        host: context.host, className: "filter-sheet filter-explore", labelledby: "filter-explore-title",
        onBack: () => { if (!page) return false; back(); return true; },
        onClosed: () => { clearTimeout(waiting); list.stop(); end.stop(); yours?.stop(); shelf.stop(); },
    });
    const leave = (then = () => {}) => void sheet.close().then(then);
    const wore = (worn) => leave(() => onWear(worn));

    // The search, the tabs and the kinds.
    const field = make("input", { type: "text", inputmode: "search", enterkeyhint: "search", placeholder: COPY.search, "aria-label": COPY.search, autocomplete: "off", autocapitalize: "none", spellcheck: "false", oninput: () => { state.query = field.value; refresh(); } });
    const clear = make("button", { icon: "close-circle-filled", "aria-label": COPY.clearSearch, onclick: () => { clearSearch(); refresh(); field.focus(); } });
    const search = make("div", { className: "filter-search", icon: "search" }, [field, clear]);
    const clearSearch = () => { state.query = field.value = ""; };
    const tabs = [["popular", COPY.popular], ["new", COPY.new]].map(([value, label]) => {
        const button = chip(label, { selected: false, expands: true, onclick: () => { Object.assign(state, { tab: value, yours: false, challenges: false }); refresh(); } });
        button.dataset.filterTab = value;
        return button;
    });
    const yoursTab = hasYours && chip("Yours", { selected: false, expands: true, onclick: () => { clearSearch(); state.yours = true; refresh(); } });
    const kind = (value, label) => {
        const button = chip(label, { selected: false, onclick: () => { Object.assign(state, { kind: value, challenges: false }); refresh(); } });
        button.dataset.filterKind = value ?? "all";
        return button;
    };
    const showAll = () => { Object.assign(state, { kind: null, challenges: true }); refresh(); };
    const all = kind(null, COPY.all), challengesChip = challenges && chip(COPY.challenges, { selected: false, onclick: showAll }), kinds = KINDS.map(([value, label]) => kind(value, label));
    const kindsRow = make("div", { className: "filter-kinds", role: "group" }, [all, challengesChip, ...kinds]);

    // What they list.
    const row = make("section", { className: "filter-challenges", "aria-label": COPY.challenges }), heading = make("h3", { className: "filter-heading", text: COPY.filters });
    const grid = make("div", { className: "filter-grid" }), rest = make("div", { className: "filter-rest" });
    const scroll = make("div", { className: "filter-scroll" }, [row, heading, grid, rest]);
    const tiles = new Map();
    const list = createFilterList({ read: (what) => context.api.browse(what), onChange: draw });
    const end = watchEnd(scroll, () => { if (!state.yours && !state.challenges) void list.load(false); });
    const listScreen = make("div", { className: "filter-screen" }, [
        sheetHeader({ id: "filter-explore-title", title: COPY.title, onclose: () => leave() }).element,
        searches && search, make("div", { className: "filter-tabs", role: "group" }, [...tabs, yoursTab]), kindsRow, scroll,
    ]);
    const shelf = challengeSlot();

    /** The challenges part: drawn again only when its place or the search changes. */
    function challengeSlot() {
        let key = null, ending = null, content = null;
        return {
            show(view, term) {
                const next = view && `${view}:${term ?? ""}`;
                if (next !== key) {
                    ending?.abort();
                    ending = new AbortController(); key = next;
                    content = !view ? null : typeof challenges === "function" ? challenges({ view, search: term, signal: ending.signal, leave }) : challenges;
                    row.replaceChildren(...(!content ? [] : view === "grid" ? [content] : [
                        make("div", { className: "filter-challenges-head" }, [make("h3", { className: "filter-heading", text: COPY.challenges }), make("button", { className: "filter-see-all", text: COPY.seeAll, onclick: showAll })]),
                        make("div", { className: "filter-challenges-row" }, [content]),
                    ]));
                }
                return Boolean(content);
            },
            stop() { ending?.abort(); },
        };
    }

    /** After every choice: what is chosen, and what that asks the server for. */
    function refresh() {
        const term = state.yours ? null : searchTerm(state.query, searches);
        search.hidden = state.yours;
        clear.hidden = !state.query;
        for (const button of tabs) { button.setAttribute("aria-pressed", String(!state.yours && state.tab === button.dataset.filterTab)); button.disabled = Boolean(term); }
        if (yoursTab) yoursTab.setAttribute("aria-pressed", String(state.yours));
        all.setAttribute("aria-pressed", String(!state.kind && !state.challenges));
        if (challengesChip) challengesChip.setAttribute("aria-pressed", String(state.challenges));
        for (const button of kinds) button.setAttribute("aria-pressed", String(state.kind === button.dataset.filterKind));
        kindsRow.hidden = scroll.hidden = state.yours;
        if (state.yours !== Boolean(yours)) {
            yours?.stop(); yours?.element.remove();
            yours = state.yours ? yoursView(context, { onMake: () => leave(onMake), onEdit: onEdit && ((own) => leave(() => onEdit(own))), wore }) : null;
            if (yours) listScreen.append(yours.element);
        }
        if (state.yours) return;
        const what = { tab: state.tab, category: state.kind, search: term }, key = JSON.stringify(what);
        if (key !== asked) {
            asked = key;
            clearTimeout(waiting);
            if (term) waiting = setTimeout(() => void list.load(true, what), SEARCH_WAIT); else void list.load(true, what);
        }
        draw();
    }

    function draw() {
        const term = searchTerm(state.query, searches), found = shelf.show(!challenges || state.yours ? null : state.challenges ? "grid" : state.kind ? null : "row", term);
        const alone = state.challenges, none = !list.entries.length, note = (text) => make("p", { className: "filter-note", text });
        const nothing = () => note(term ? COPY.emptySearch : COPY.emptyList);
        row.hidden = !found;
        heading.hidden = alone || !found;
        grid.hidden = alone || none;
        for (const entry of list.entries) if (!tiles.has(entry.filter.id)) tiles.set(entry.filter.id, tile(entry));
        fillGrid(grid, list.entries.map(({ filter: one }) => tiles.get(one.id)));
        end.look(alone ? null : grid.lastElementChild);
        rest.classList.toggle("is-empty", alone ? !found : none);
        rest.replaceChildren(...(alone ? (found ? [] : [nothing()]) : list.loading ? [spinner()] : !none ? [] : list.failed ? [
            make("p", { className: "filter-failed", role: "alert", text: COPY.loadFailed }), action(COPY.retry, () => void list.load(true), "is-fitted"),
        ] : [nothing()]));
    }

    function tile(entry) {
        const button = make("button", { className: "filter-tile", onclick: () => open(entry) }, [
            thumbnail(entry.filter), make("span", { className: "filter-tile-name", text: entry.filter.name }), countTag(wearsLine(entry.wears)),
        ]);
        button.dataset.filterTile = entry.filter.id;
        return button;
    }

    /** A filter's page, over the list in the same sheet. */
    function open(entry) {
        const ending = new AbortController(), header = sheetHeader({ onback: back });
        sheet.signal.addEventListener("abort", () => ending.abort(), { once: true });
        const view = filterPage(context, { filterId: entry.filter.id, preview: entry, trailing: header.trailing, signal: ending.signal, wore });
        page = { ending, top: scroll.scrollTop, from: document.activeElement, screen: make("div", { className: "filter-screen is-page" }, [header.element, make("div", { className: "filter-scroll" }, [view.element])]) };
        listScreen.hidden = true;
        sheet.dialog.append(page.screen);
        page.screen.querySelector("button").focus({ preventScroll: true });
    }
    function back() {
        const { ending, top, from, screen } = page;
        page = null;
        ending.abort(); screen.remove();
        listScreen.hidden = false;
        scroll.scrollTop = top;
        from?.focus?.({ preventScroll: true });
    }

    sheet.dialog.append(listScreen);
    refresh();
    if (filter) open({ filter, wears: 0 });
    return { close: () => leave() };
}

// MARK: The challenges the web already has

const USES = { voice: ["mic-filled", "Uses your voice"], face: ["smile", "Uses your face"], hands: ["hand-filled", "Uses your hands"] };

/** Moves the pictures on screen, a frame of their sheet at a time (CameraChallengePicture). */
function moving(tiles, still, signal) {
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const seen = new Set(), eye = new IntersectionObserver((entries) => entries.forEach(({ target, isIntersecting }) => (isIntersecting ? seen.add(target) : seen.delete(target))));
    for (const tile of tiles) if (tile.picture) eye.observe(tile.picture);
    const started = performance.now(), timer = setInterval(() => {
        if (document.hidden || still()) return;
        for (const picture of seen) {
            const { columns, rows, frames, fps } = picture.sheet, frame = Math.floor((performance.now() - started) / 1000 * fps) % frames;
            picture.style.transform = `translate(${-(frame % columns) * 100 / columns}%, ${-Math.floor(frame / columns) * 100 / rows}%)`;
        }
    }, 100);
    signal.addEventListener("abort", () => { clearInterval(timer); eye.disconnect(); }, { once: true });
}

/**
 * Explore's `challenges`, from app/weekly-game's published list, in its order.
 * One camera at a time: `lend` lets go of the chat camera before a round,
 * `giveBack` runs once the round has gone. `onVideo` takes a finished round's
 * video ({ file, durationMs, poster, game }) after Explore has closed; the
 * camera is not given back then. `boards` reads the leaderboards; without it there are none.
 */
export async function challengeShelf({ api, lend, giveBack, onVideo = null, boards = null }) {
    const [{ playableChallenges, loadChallenges }, { bests }, { uiIcon }] = await Promise.all([import("../weekly-game/challenges.js"), import("../weekly-game/bests.js"), import("../ui-icons-more.js")]);
    await loadChallenges(api);
    if (!document.querySelector("link[data-weekly-game-css]")) document.head.append(make("link", { rel: "stylesheet", href: new URL("../weekly-game/styles.css", import.meta.url).href, "data-weekly-game-css": true }));
    let player = null;
    return ({ view, search, signal, leave }) => {
        const wanted = search?.toLowerCase();
        const found = playableChallenges().filter(({ title, dare }) => !wanted || `${dare || ""}\n${title}`.toLowerCase().includes(wanted));
        if (!found.length) return null;
        const best = (tile) => { const score = Number(bests()[tile.dataset.challenge]) || 0, line = tile.querySelector("small"); line.textContent = score ? `Best ${score.toLocaleString("en-US")}` : ""; line.hidden = !score; };
        const tiles = found.map((challenge) => {
            const { title, dare, uses, sheet, release } = challenge;
            const tile = make("button", { className: "weekly-game-challenge", onclick: () => void play(challenge) });
            tile.dataset.challenge = release.game_id;
            if (sheet) {
                const picture = tile.picture = make("img", { alt: "", decoding: "async", loading: "lazy", referrerpolicy: "no-referrer", onerror: () => picture.remove() });
                picture.sheet = sheet;
                picture.style.width = `${sheet.columns * 100}%`; picture.style.height = `${sheet.rows * 100}%`;
                picture.src = sheet.url;
                tile.append(picture);
            }
            if (uses) { const mark = make("span", { className: "weekly-game-challenge-uses", role: "img", "aria-label": USES[uses][1] }); mark.innerHTML = uiIcon(USES[uses][0]); tile.append(mark); }
            tile.append(make("span", { className: "weekly-game-challenge-words", text: dare || title }, [make("small")]));
            best(tile);
            return tile;
        });
        async function play({ release, board }) {
            if (player) return;
            const round = player = {};
            let taken = false;
            lend();
            const part = await import("../weekly-game/camera.js").catch(() => null);
            if (signal.aborted || !part) { player = null; giveBack(); return; }
            Object.assign(round, part.createCameraWeeklyGame({
                boards,
                onVideo: onVideo && ((video) => { taken = true; round.close(); leave(() => onVideo(video)); }),
                onClose: () => { player = null; tiles.forEach(best); if (!taken) giveBack(); },
            }));
            signal.addEventListener("abort", () => { if (player === round) round.close(); }, { once: true });
            await round.open({ release, board, challenge: true });
        }
        moving(tiles, () => Boolean(player), signal);
        void import("../weekly-game/seen.js").then(({ whenSeen }) => whenSeen(tiles[0], () => found.slice(0, 8).map(({ release: one }) => one))).catch(() => {});
        return make("div", { className: view === "grid" ? "filter-challenge-grid" : "filter-challenge-strip" }, tiles);
    };
}
