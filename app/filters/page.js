// A filter's page (iPhone CameraFilterDirectoryPageView), and the pieces
// Explore, Yours and the share sheet are drawn with: the sheet, the rows of
// choices, chips, counts and a filter's picture. The words are the iPhone's.
import { REPORT_REASONS } from "../for-you/model.js";
import { rememberFilterShare } from "../routes/deep-links.js";
import { clearRuntimeStyles, setRuntimeStyles } from "../runtime-style.js";
import { ensureSafetyStylesheet } from "../safety/stylesheet.js";
import { dragToClose } from "../ui-dialogs.js";
import { uiIcon } from "../ui-icons-more.js";
import { userMessage } from "../user-message.js";
import { wearable } from "./model.js";

/** CameraFilterDirectoryCopy. */
export const COPY = Object.freeze({
    title: "Explore filters", close: "Close", popular: "Popular", new: "New", all: "All",
    search: "Search filters", clearSearch: "Clear search",
    emptyList: "No filters here yet.", emptySearch: "No filters with that name.",
    loadFailed: "Couldn't load filters. Try again.", retry: "Try again",
    wearIt: "Wear it", madeOnValid: "Made on Valid", share: "Share filter",
    report: "Report", reportTitle: "Report this filter", reported: "Thanks for telling us.",
    unavailable: "That filter isn't available.",
    challenges: "Challenges", seeAll: "See all", filters: "Filters", filter: "Filter",
});
const counted = (count, one, many) => (Number(count) === 1 ? `1 ${one}` : `${(Number(count) || 0).toLocaleString("en-US")} ${many}`);
export const wearsLine = (wears) => counted(wears, "wear", "wears");
export const countsLine = ({ wears, posts }) => `${wearsLine(wears)} · ${counted(posts, "post", "posts")}`;
/** A post's reasons without self-harm: a filter isn't a person's own post (CameraFilterDirectoryReporting). */
export const FILTER_REPORT_REASONS = REPORT_REASONS.filter(({ value }) => value !== "self_harm");

/** The account the sheets are open for: `context.userId` is the id, or a function giving it. */
export const ownerOf = (context) => String((typeof context.userId === "function" ? context.userId() : context.userId) || "").toLowerCase();

// MARK: A list read a page at a time

/** The server leaves out filters a browser can't draw, so a page can come back empty with more behind it: how many are read by themselves. */
const EMPTY_PAGES = 4;

/**
 * CameraFilterDirectoryList. `load(true, what)` starts over and makes every
 * older answer void; `load(false)` adds the next page, each filter once.
 * @param {{ read: (what: object) => Promise<{ filters: object[], nextOffset: number | null }>, onChange?: (list: object) => void }} options
 */
export function createFilterList({ read, onChange = () => {} }) {
    const list = { entries: [], loading: true, failed: false, nextOffset: null, load, stop };
    let turn = 0, asked = {}, reading = null;
    async function load(reset, what = asked) {
        if (!reset && (list.loading || list.nextOffset === null)) return;
        const mine = ++turn;
        reading?.abort();
        reading = new AbortController();
        const { signal } = reading;
        asked = what;
        list.loading = true;
        onChange(list);
        let offset = reset ? 0 : list.nextOffset, first = reset;
        try {
            for (let page = 0; page < EMPTY_PAGES && offset !== null; page++) {
                const answer = await read({ ...what, offset, signal });
                if (mine !== turn) return;
                const seen = new Set(first ? [] : list.entries.map(({ filter }) => filter.id));
                const added = answer.filters.filter(({ filter }) => !seen.has(filter.id) && seen.add(filter.id));
                list.entries = first ? added : [...list.entries, ...added];
                first = false;
                list.failed = false;
                list.nextOffset = offset = answer.nextOffset;
                if (added.length) break;
            }
        } catch (_) {
            if (mine !== turn) return;
            // A later page that fails leaves what is there: the end showing again asks for it once more.
            if (first || !list.entries.length) { list.entries = []; list.nextOffset = null; list.failed = true; }
        }
        list.loading = false;
        onChange(list);
    }
    function stop() { turn++; reading?.abort(); }
    return list;
}

/** Asks for more as the last tile comes near the bottom of `root`. */
export function watchEnd(root, more) {
    let last = null;
    const eye = new IntersectionObserver((seen) => { if (seen.some(({ isIntersecting }) => isIntersecting)) more(); }, { root, rootMargin: "0px 0px 240px" });
    return {
        /** Looks at this tile from now on; the same one is not asked about twice. */
        look(tile) { if (tile === last) return; eye.disconnect(); last = tile; if (tile) eye.observe(tile); },
        stop() { eye.disconnect(); },
    };
}

/** Puts tiles in a grid, adding to its end when that is all that changed: focus and pictures stay. */
export function fillGrid(grid, tiles) {
    const kept = [...grid.children];
    const added = kept.length <= tiles.length && kept.every((tile, index) => tile === tiles[index]) ? tiles.slice(kept.length) : null;
    if (added) grid.append(...added); else grid.replaceChildren(...tiles);
    if (gridWidths.has(grid)) return fitWords(added || tiles);
    // Its first width, and a phone turned on its side.
    gridWidths.set(grid, 0);
    new ResizeObserver(() => {
        if (!grid.clientWidth || grid.clientWidth === gridWidths.get(grid)) return;
        gridWidths.set(grid, grid.clientWidth);
        fitWords([...grid.children]);
    }).observe(grid);
}

const gridWidths = new WeakMap();
/** What `minimumScaleFactor` does: words too wide for their tile are drawn smaller, down to a point, before they are cut. */
const LEAST = { "filter-tile-name": 0.85, "filter-count": 0.8, "filter-not-listed": 0.8 };
export const wordScale = (room, wanted, least) => (wanted <= room || !(room > 0) ? 1 : Math.max(least, Math.floor(room / wanted * 100) / 100));
function fitWords(tiles) {
    let words = tiles.flatMap((tile) => [...tile.querySelectorAll(Object.keys(LEAST).map((name) => `.${name}`).join())]).map((node) => ({ node, scale: 1, least: LEAST[node.className] }));
    for (const { node } of words) clearRuntimeStyles(node, "--word-scale");
    // Letters don't narrow exactly with their size, so a smaller word is measured again.
    // Every width is read before any is changed: one layout a pass for the lot.
    for (let pass = 0; pass < 4 && words.length; pass++) {
        for (const word of words) {
            const { paddingLeft, paddingRight } = getComputedStyle(word.node), line = document.createRange();
            line.selectNodeContents(word.node);
            // Whole pixels won't do: a word half a pixel too wide is cut. 0.05 is the browser's own rounding.
            const room = word.node.getBoundingClientRect().width - parseFloat(paddingLeft) - parseFloat(paddingRight) + 0.05;
            word.next = Math.max(word.least, word.scale * wordScale(room, line.getBoundingClientRect().width, word.least));
        }
        words = words.filter(({ scale, next }) => next < scale);
        for (const word of words) setRuntimeStyles(word.node, { "--word-scale": word.scale = word.next });
    }
}

// MARK: Elements

export function make(tag, { className, text, icon, ...attributes } = {}, children = []) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (tag === "button") node.type = "button";
    if (icon) node.innerHTML = uiIcon(icon);
    if (text !== undefined) node.append(text);
    for (const [name, value] of Object.entries(attributes)) {
        if (name.startsWith("on")) { if (value) node.addEventListener(name.slice(2), value); }
        else if (value === true) node.setAttribute(name, "");
        else if (value !== undefined && value !== null && value !== false) node.setAttribute(name, value);
    }
    node.append(...children.filter(Boolean));
    return node;
}

/** CameraFilterExploreChip. `selected` undefined: a plain action, not a choice. */
export const chip = (label, { selected, onclick, expands = false, icon } = {}) => make("button", {
    className: `filter-chip${expands ? " is-wide" : ""}`, "aria-pressed": selected === undefined ? undefined : String(selected), onclick, icon,
}, [make("span", { text: label })]);
/** CameraFilterExploreCount. */
export const countTag = (text) => make("span", { className: "filter-count", text });
/** The main action of these sheets (Six7ActionButtonStyle at 52). */
export const action = (label, onclick, className = "") => make("button", { className: `primary-button filter-action ${className}`.trim(), text: label, onclick });
export const spinner = () => make("span", { className: "play-spinner filter-spinner", role: "status", "aria-label": "Loading" });

let stylesheet;
/** explore.css, once. */
export function ensureFilterStyles() {
    return stylesheet ||= new Promise((resolve) => {
        const link = make("link", { rel: "stylesheet", href: new URL("./explore.css", import.meta.url).href, onload: resolve, onerror: resolve });
        document.head.append(link);
    });
}

// MARK: A filter's picture

/** Where a drawing or icon is read from. The demo's "demo:" drawings are painted on this device. */
export const drawings = { address: async (url) => (url.startsWith("demo:") ? (await import("./demo-art.js")).demoArtURL(url) : url) };

const TRIM = { threshold: 8, inset: 0.06 }, TILE_ART = 320, PAGE_ART = 1024;

/** CameraFilterArtTrim: the smallest box round every pixel that is drawn, with its margin; null when there is nothing to cut. */
export function drawnBox(alphaAt, width, height) {
    let left = width, top = height, right = -1, bottom = -1;
    for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
            if (alphaAt(x, y) <= TRIM.threshold) continue;
            left = Math.min(left, x); right = Math.max(right, x);
            top = Math.min(top, y); bottom = y;
        }
    }
    if (right < 0) return null;
    const margin = Math.ceil(Math.max(right - left + 1, bottom - top + 1) * TRIM.inset);
    left = Math.max(0, left - margin); top = Math.max(0, top - margin);
    return { x: left, y: top, width: Math.min(width, right + 1 + margin) - left, height: Math.min(height, bottom + 1 + margin) - top };
}

/** A filter's first drawn piece, cut from its drawing; null without one or when it can't load. */
async function firstPiece(filter, size) {
    const address = filter.artURL && await drawings.address(filter.artURL);
    if (!address) return null;
    const art = new Image();
    art.crossOrigin = "anonymous"; art.decoding = "async"; art.src = address;
    try {
        await art.decode();
        const part = (filter.recipe.asset_parts || []).find(({ status }) => status === "generated");
        const cell = { x: part?.atlas_x ?? 0, y: part?.atlas_y ?? 0, width: part?.atlas_width ?? 1, height: part?.atlas_height ?? 1 };
        const scale = Math.min(1, size / Math.max(art.naturalWidth, art.naturalHeight));
        const canvas = make("canvas"), brush = canvas.getContext("2d", { willReadFrequently: true });
        canvas.width = Math.max(1, Math.round(art.naturalWidth * cell.width * scale));
        canvas.height = Math.max(1, Math.round(art.naturalHeight * cell.height * scale));
        brush.drawImage(art, art.naturalWidth * cell.x, art.naturalHeight * cell.y, art.naturalWidth * cell.width, art.naturalHeight * cell.height, 0, 0, canvas.width, canvas.height);
        const { data } = brush.getImageData(0, 0, canvas.width, canvas.height);
        const box = drawnBox((x, y) => data[(y * canvas.width + x) * 4 + 3], canvas.width, canvas.height);
        if (!box) return canvas;
        const piece = make("canvas");
        piece.width = box.width; piece.height = box.height;
        piece.getContext("2d").drawImage(canvas, box.x, box.y, box.width, box.height, 0, 0, box.width, box.height);
        return piece;
    } catch (_) { return null; }
}

async function icon(filter) {
    const address = filter.iconURL && await drawings.address(filter.iconURL);
    if (!address) return null;
    const image = make("img", { alt: "", decoding: "async" });
    return new Promise((resolve) => {
        image.onload = () => resolve(image);
        image.onerror = () => resolve(null);
        image.src = address;
    });
}

/**
 * CameraFilterDirectoryThumbnail: the filter's icon on its plate, else the
 * first piece of its drawing (`art`: the drawing first, large, for its page).
 * A circle of the filter's own colors stands in until one loads, or for good.
 */
export function thumbnail(filter, { art = false } = {}) {
    const circle = make("span", { className: "filter-colors" }), plate = make("span", { className: `filter-plate${art ? " is-art" : ""}`, "aria-hidden": "true" }, [circle]);
    setRuntimeStyles(circle, { background: `linear-gradient(135deg, ${filter.colors[0]}, ${filter.colors[1]})` });
    void (async () => {
        const drawing = () => firstPiece(filter, art ? PAGE_ART : TILE_ART);
        const picture = art ? await drawing() || await icon(filter) : filter.iconURL ? await icon(filter) : await drawing();
        if (picture) plate.replaceChildren(picture);
    })();
    return plate;
}

// MARK: Sheets

/**
 * One sheet over the camera. Escape, Back, a drag down, a tap beside it and
 * its own buttons all end in `close`; for Escape and Back, `onBack` returning
 * true means the sheet went back a step instead. Signing out closes open dialogs itself: `onClosed`
 * runs then too, and `signal` ends with the sheet.
 */
export function openSheet({ host, className, labelledby, label, onBack = () => false, onClosed = () => {} }) {
    const before = document.activeElement, ending = new AbortController();
    const dialog = make("dialog", { className: `ui-sheet ${className}`, "aria-labelledby": labelledby, "aria-label": label });
    let ended = false;
    const end = () => {
        if (ended) return;
        ended = true;
        ending.abort(); dialog.remove();
        before?.focus?.({ preventScroll: true });
        onClosed();
    };
    /** Resolves once the sheet's own step in the history is gone, so another sheet can open or close. */
    function close() {
        if (!dialog.open) { end(); return Promise.resolve(); }
        const listed = Boolean(dialog.id) && history.state?.sheet === dialog.id;
        dialog.close();
        return !listed ? Promise.resolve() : new Promise((resolve) => {
            const late = setTimeout(resolve, 400);
            window.addEventListener("popstate", () => { clearTimeout(late); resolve(); }, { once: true });
        });
    }
    dialog.addEventListener("close", (event) => { if (event.target === dialog) end(); });
    dialog.addEventListener("cancel", (event) => { if (event.target !== dialog) return; event.preventDefault(); if (!onBack()) void close(); });
    dialog.addEventListener("click", (event) => {
        if (event.target !== dialog) return;
        const box = dialog.getBoundingClientRect();
        if (event.clientX < box.left || event.clientX > box.right || event.clientY < box.top || event.clientY > box.bottom) void close();
    });
    // The camera's sheet is a form of its own: Return in a field here must not send it.
    dialog.addEventListener("keydown", (event) => { if (event.key === "Enter" && event.target.matches?.("input")) event.preventDefault(); });
    dragToClose(dialog, () => void close());
    void Promise.all([ensureFilterStyles(), ensureSafetyStylesheet()]).then(() => {
        if (ended) return;
        host.append(dialog);
        dialog.showModal();
        dialog.querySelector("[data-first-focus]")?.focus({ preventScroll: true });
    });
    return { dialog, close, signal: ending.signal };
}

let titles = 0;
/**
 * ValidActionSheet: a title, a line, one row a choice, Cancel. A row with
 * `next` shows that step in the same sheet. Resolves the chosen row's value
 * once the sheet has gone, or null.
 * @param {{ title: string, message?: string, rows: { value?: string, label: string, icon?: string, role?: "primary" | "destructive", next?: () => object }[] }} step
 */
export function rowsSheet(host, step, { cancel = "Cancel" } = {}) {
    return new Promise((resolve) => {
        const id = `filter-rows-${++titles}`;
        let picked = null, closing = Promise.resolve();
        // As on the iPhone, a row's work starts once the sheet has gone.
        const sheet = openSheet({ host, className: "safety-action-sheet filter-rows", labelledby: id, onClosed: () => void closing.then(() => resolve(picked)) });
        const choose = (row) => {
            if (row.next) { show(row.next()); sheet.dialog.querySelector("h2").focus({ preventScroll: true }); return; }
            picked = row.value ?? null;
            closing = sheet.close();
        };
        const show = ({ title, message, rows }) => sheet.dialog.replaceChildren(make("div", { className: "safety-action-content" }, [
            make("div", { className: "safety-action-header" }, [make("h2", { id, tabindex: "-1", text: title, "data-first-focus": true }), message && make("p", { className: "safety-action-message", text: message })]),
            make("ul", { className: "safety-action-list", role: "list" }, rows.map((row) => make("li", {}, [make("button", {
                className: row.role === "primary" ? "primary-button filter-row-primary" : `safety-action-row${row.role === "destructive" ? " is-destructive" : ""}`,
                onclick: () => choose(row),
            }, [row.icon && make("span", { className: "safety-action-icon", icon: row.icon, "aria-hidden": "true" }), make("span", { className: "safety-action-label", text: row.label })])]))),
            make("button", { className: "secondary-button safety-action-cancel", text: cancel, onclick: () => void sheet.close() }),
        ]));
        show(step);
    });
}

/** The top row of Explore and of a page: a way out, the title, and at most one thing on the right. */
export function sheetHeader({ id, title = "", onclose, onback }) {
    const leading = make("button", onback
        ? { className: "filter-header-back", icon: "back", "aria-label": "Back", onclick: onback }
        : { className: "filter-header-button", text: COPY.close, onclick: onclose });
    const trailing = make("span", { className: "filter-header-trailing" });
    return { element: make("div", { className: "filter-header" }, [leading, title && make("h2", { id, text: title }), trailing]), trailing };
}

// MARK: Wearing one

/** How long a sheet waits for the camera before it goes: past this it goes, and a filter that then fails says so. */
const WEAR_WAIT = 1500;

/**
 * Puts a filter on the camera's picture. Someone else's is kept with the
 * account's added filters (Yours), as on the iPhone. False: it can't be worn.
 */
export async function wearFilter(context, filter, { mine = false } = {}) {
    if (!wearable(filter)) return false;
    const owner = ownerOf(context);
    const going = Promise.resolve().then(() => context.camera.filters.wear(filter)).catch(() => false);
    const early = await Promise.race([going, new Promise((resolve) => setTimeout(resolve, WEAR_WAIT, "going"))]);
    if (early === false || ownerOf(context) !== owner) return false;
    if (early === "going") void going.then((worn) => { if (worn === false) context.toast?.(COPY.unavailable); });
    if (!mine) rememberFilterShare(localStorage, owner, filter.shareToken);
    return true;
}

// MARK: The page

/**
 * A filter's page: its art, name, counts, Wear it, Share filter, its maker
 * and Report. `preview` ({ filter, wears }) draws it before the server answers.
 * `trailing` is where Report goes; `wore(filter)` closes the sheet it is in.
 */
export function filterPage(context, { filterId = null, token = null, preview = null, from = "directory", trailing, signal, wore }) {
    const element = make("div", { className: "filter-page" }), note = make("p", { className: "filter-page-note", role: "status" });
    const counts = make("div", { className: "filter-page-counts" }), wear = action(COPY.wearIt, wearIt), chips = make("div", { className: "filter-page-chips" });
    let filter = preview?.filter && wearable(preview.filter) ? preview.filter : null, page = null;
    wear.dataset.filterWear = "";

    function unavailable() {
        // Nothing of it here, or nothing this browser can draw: the line alone.
        if (!filter) return element.replaceChildren(make("p", { className: "filter-page-gone", role: "status", text: COPY.unavailable }));
        wear.disabled = true;
        note.textContent = COPY.unavailable;
    }
    function draw() {
        element.replaceChildren(
            thumbnail(filter, { art: true }),
            make("div", { className: "filter-page-name" }, [make("h3", { text: filter.name }), counts]),
            wear, chips, note,
        );
        counts.replaceChildren(countTag(page ? countsLine(page) : wearsLine(preview?.wears)));
        counts.hidden = !page && !preview;
        fillChips();
    }
    function fillChips() {
        const share = chip(COPY.share, { icon: "upload", onclick: async () => (await import("./share.js")).openFilterShare(context, { filter }) });
        share.dataset.filterShare = "";
        let maker = null;
        if (page?.maker) {
            const words = `Made by @${page.maker.username}`, open = context.openProfile;
            maker = open ? chip(words, { onclick: () => open(page.maker.identity_id) }) : make("span", { className: "filter-chip", text: words });
        } else if (page) maker = make("span", { className: "filter-page-valid", text: COPY.madeOnValid });
        chips.replaceChildren(share, ...(maker ? [maker] : []));
    }
    async function wearIt() {
        if (wear.getAttribute("aria-busy") === "true") return;
        wear.setAttribute("aria-busy", "true");
        // Counted once a day by the server; nothing waits for it.
        void context.api.countWear(filter.id).catch(() => {});
        const worn = await wearFilter(context, filter, { mine: page?.mine === true });
        wear.removeAttribute("aria-busy");
        if (signal.aborted) return;
        if (worn) wore(filter); else note.textContent = COPY.unavailable;
    }
    async function report() {
        const reason = await rowsSheet(context.host, { title: COPY.reportTitle, rows: FILTER_REPORT_REASONS.map(({ value, label }) => ({ value, label })) });
        if (!reason || signal.aborted) return;
        try { await context.api.report(filter.id, reason); note.textContent = COPY.reported; } catch (error) { note.textContent = userMessage(error); }
    }
    async function load() {
        try {
            if (!filterId && token) {
                filter = await context.api.shared(token);
                if (signal.aborted) return;
                if (!filter || !wearable(filter)) { filter = null; return unavailable(); }
                draw();
            }
            const answer = await context.api.filterPage(filterId || filter.id, { from });
            if (signal.aborted) return;
            if (!answer.filter || !wearable(answer.filter)) { filter = null; return unavailable(); }
            const drawn = Boolean(filter);
            page = answer; filter = answer.filter;
            if (!drawn) draw();
            counts.hidden = false;
            counts.replaceChildren(countTag(countsLine(page)));
            fillChips();
            if (page.mine === false) trailing.replaceChildren(make("button", { className: "filter-header-button", text: COPY.report, onclick: report }));
        } catch (_) {
            // A link's filter that isn't in Explore has no page there: it can still be worn.
            if (!signal.aborted && !(token && filter)) unavailable();
        }
    }
    if (filter) draw(); else element.replaceChildren(spinner());
    void load();
    return { element };
}

/**
 * A filter's page as a sheet of its own (from a post, or a link).
 * @param {{ filterId?: string, token?: string, from?: "directory" | "made_with" | "link", onWear?: (filter: object) => void }} options
 */
export function openFilterPage(context, { filterId = null, token = null, from = "directory", onWear = () => {} }) {
    const sheet = openSheet({ host: context.host, className: "filter-sheet", label: COPY.filter });
    const header = sheetHeader({ onclose: () => void sheet.close() });
    const page = filterPage(context, {
        filterId, token, from, trailing: header.trailing, signal: sheet.signal,
        wore: (filter) => void sheet.close().then(() => onWear(filter)),
    });
    sheet.dialog.append(header.element, make("div", { className: "filter-scroll" }, [page.element]));
    return { close: () => void sheet.close() };
}
