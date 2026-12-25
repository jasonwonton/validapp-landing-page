// Yours in Explore (iPhone CameraFilterYoursGrid): every filter the person
// made and what they can do with each, and the ones added from a link.
// The words are the iPhone's (CameraFilterYoursCopy, CameraFilterDeleteCopy).
import { userMessage } from "../user-message.js";
import { forgetFilterShare, sharedTokens } from "./link.js";
import { wearable } from "./model.js";
import {
    action, COPY as SHARED, countsLine, countTag, createFilterList, ensureFilterStyles, fillGrid, make, openSheet, ownerOf, rowsSheet, spinner, thumbnail, watchEnd, wearFilter,
} from "./page.js";

const COPY = Object.freeze({
    emptyTitle: "No filters yet", emptyLine: "Filters you make show up here.", make: "Make a Filter",
    inExplore: "In Explore", notInExplore: "Not in Explore", added: "Added", madeByYou: "Made by you",
    edit: "Edit filter", rename: "Rename", show: "Show in Explore", hide: "Hide from Explore", remove: "Remove from camera",
    delete: "Delete filter", deleteTitle: "Delete this filter?", deleteLine: "It will be removed from your camera.", keep: "Keep filter",
    deleteFailed: "Couldn't delete the filter. Try again.", failedTitle: "Something went wrong",
    renameTitle: "Rename filter", nameLabel: "Filter name", saveName: "Save name", goBack: "Go back",
});
/** CameraFilterRenameView keeps this much of a name. */
const NAME_LIMIT = 48;
export const filterName = (typed) => String(typed || "").trim().slice(0, NAME_LIMIT);

/** The filters behind the links this account opened or wore here: gone ones and ones a browser can't draw are left out. */
export async function addedFilters(context, storage = localStorage) {
    const found = await Promise.all(sharedTokens(storage, ownerOf(context)).map((token) => context.api.shared(token).catch(() => null)));
    return found.filter((filter) => filter && wearable(filter));
}

/** The rename's own sheet; resolves the filter as saved, or null. */
function renameSheet(context, filter) {
    return new Promise((resolve) => {
        let saved = null;
        const sheet = openSheet({ host: context.host, className: "ui-sheet-fitted filter-rename", labelledby: "filter-rename-title", onClosed: () => resolve(saved) });
        const field = make("input", { type: "text", id: "filter-rename-name", placeholder: COPY.nameLabel, autocomplete: "off", "data-first-focus": true, oninput: check, onkeydown: (event) => { if (event.key === "Enter") void save(); } });
        const problem = make("p", { className: "filter-rename-problem", role: "alert" }), button = action(COPY.saveName, () => void save(), "is-tall");
        field.value = filter.name;
        function check() { button.disabled = !filterName(field.value); }
        async function save() {
            if (button.disabled || button.getAttribute("aria-busy") === "true") return;
            button.setAttribute("aria-busy", "true");
            try {
                saved = await context.api.rename(filter, filterName(field.value));
                void sheet.close();
            } catch (error) { problem.textContent = userMessage(error); }
            button.removeAttribute("aria-busy");
        }
        sheet.dialog.append(make("div", { className: "filter-rename-content" }, [
            make("h2", { id: "filter-rename-title", text: COPY.renameTitle }), make("label", { for: "filter-rename-name", text: COPY.nameLabel }), field, problem,
            button, make("button", { className: "filter-quiet", text: COPY.goBack, onclick: () => void sheet.close() }),
        ]));
    });
}

/**
 * The Yours tab of Explore. `onEdit` null: no Edit filter. `wore(filter)`
 * runs once a filter is on the camera and closes Explore.
 * @returns {{ element: HTMLElement, stop(): void }}
 */
export function yoursView(context, { onMake, onEdit = null, wore }) {
    const { api, host, camera } = context;
    const made = make("div", { className: "filter-grid is-two" }), given = make("div", { className: "filter-grid is-two" }), rest = make("div", { className: "filter-rest" });
    const givenTitle = make("h3", { className: "filter-section", text: COPY.added }), madeTitle = make("h3", { className: "filter-section", text: COPY.madeByYou });
    const element = make("div", { className: "filter-scroll filter-yours" }, [givenTitle, given, madeTitle, made, rest]);
    const tiles = new Map();
    let added = null, stopped = false;
    const list = createFilterList({ read: ({ offset }) => api.yours({ offset }), onChange: draw });
    const end = watchEnd(element, () => void list.load(false));
    const makeButton = () => { const button = action(COPY.make, onMake); button.dataset.filterMake = ""; return button; };
    const problem = (message) => rowsSheet(host, { title: COPY.failedTitle, message, rows: [] });

    function draw() {
        if (stopped) return;
        const { entries } = list, own = new Set(entries.map(({ filter }) => filter.id));
        // Nothing is said about either part until both are read.
        const reading = added === null || (list.loading && !entries.length), others = reading ? [] : added.filter(({ id }) => !own.has(id));
        const mine = reading ? [] : entries;
        fillGrid(given, others.map((filter) => tileFor({ filter }, true)));
        fillGrid(made, mine.map((entry) => tileFor(entry)));
        givenTitle.hidden = given.hidden = madeTitle.hidden = !others.length;
        made.hidden = !mine.length;
        rest.className = `filter-rest${mine.length ? "" : others.length ? " is-first" : " is-empty"}`;
        rest.replaceChildren(...(reading || list.loading ? [spinner()] : mine.length ? [] : list.failed ? [
            make("p", { className: "filter-failed", role: "alert", text: SHARED.loadFailed }), action(SHARED.retry, () => void list.load(true), "is-fitted"),
        ] : others.length ? [make("p", { text: COPY.emptyLine }), makeButton()] : [
            make("div", { className: "filter-face", "aria-hidden": "true" }, [make("img", { src: new URL("../../assets/lenses/art/heart_shades_filter_glasses.webp", import.meta.url).href, alt: "", decoding: "async" })]),
            make("div", { className: "filter-empty-words" }, [make("h3", { text: COPY.emptyTitle }), make("p", { text: COPY.emptyLine })]), makeButton(),
        ]));
        end.look(made.lastElementChild);
    }

    /** CameraFilterYourTile, the same element until something it shows changes. */
    function tileFor(entry, isAdded = false) {
        const { filter } = entry, listed = entry.state === "listed";
        const key = JSON.stringify([filter.name, listed, entry.wears, entry.posts, isAdded]), kept = tiles.get(filter.id);
        if (kept?.key === key) return kept.tile;
        const plate = thumbnail(filter);
        const tile = make("button", { className: "filter-tile", onclick: () => void (isAdded ? addedRows(filter) : ownRows(filter.id)), "aria-description": isAdded ? COPY.added : listed ? COPY.inExplore : undefined }, [
            make("span", { className: "filter-tile-picture" }, [plate, listed && make("span", { className: "filter-listed", icon: "sparkles", "aria-hidden": "true" })]),
            make("span", { className: "filter-tile-name", text: filter.name }),
            isAdded ? null : listed ? countTag(countsLine(entry)) : make("span", { className: "filter-not-listed", text: COPY.notInExplore }),
        ]);
        tile.dataset.filterTile = filter.id;
        tiles.set(filter.id, { key, tile });
        return tile;
    }

    const wearRow = (filter) => (wearable(filter) ? [{ value: "wear", label: SHARED.wearIt, icon: "smile", role: "primary" }] : []);
    const share = async (filter) => (await import("./share.js")).openFilterShare(context, { filter });
    async function wear(filter, mine) {
        if (await wearFilter(context, filter, { mine })) { if (!stopped) wore(filter); } else if (!stopped) void problem(SHARED.unavailable);
    }
    /** Off the picture when it was the one on it. */
    function takeOff(filter) { if (camera.filters.worn?.id === filter.id) void Promise.resolve(camera.filters.wear(null)).catch(() => {}); }

    async function ownRows(id) {
        const entry = list.entries.find(({ filter: one }) => one.id === id);
        if (!entry) return;
        const { filter } = entry, listed = entry.state === "listed";
        const choice = await rowsSheet(host, { title: filter.name, message: listed ? countsLine(entry) : "", rows: [
            ...wearRow(filter), { value: "share", label: SHARED.share, icon: "upload" },
            ...(onEdit && wearable(filter) ? [{ value: "edit", label: COPY.edit, icon: "edit" }] : []),
            { value: "rename", label: COPY.rename, icon: "text" },
            // One the moderators took down can't come back.
            ...(entry.state === "removed" ? [] : [listed ? { value: "hide", label: COPY.hide, icon: "eye-slash" } : { value: "show", label: COPY.show, icon: "sparkles" }]),
            { label: COPY.delete, icon: "trash", role: "destructive", next: () => ({ title: COPY.deleteTitle, message: COPY.deleteLine, rows: [
                { value: null, label: COPY.keep, role: "primary" }, { value: "delete", label: COPY.delete, role: "destructive" },
            ] }) },
        ] });
        if (stopped) return;
        if (choice === "wear") void wear(filter, true);
        if (choice === "share") void share(filter);
        if (choice === "edit") onEdit(filter);
        if (choice === "rename") {
            const saved = await renameSheet(context, filter);
            if (!saved) return;
            entry.filter = saved;
            if (camera.filters.worn?.id === saved.id) void Promise.resolve(camera.filters.wear(saved)).catch(() => {});
            draw();
        }
        if (choice === "show" || choice === "hide") {
            try {
                const { state, wears = 0, posts = 0 } = await (choice === "show" ? api.shareToExplore(id) : api.unshare(id));
                Object.assign(entry, { state, wears: wears || 0, posts: posts || 0 });
                draw();
            } catch (error) { if (!stopped) void problem(userMessage(error)); }
        }
        if (choice === "delete") {
            // Already gone counts as deleted.
            try { await api.remove(id); } catch (error) { if (error?.status !== 404) { if (!stopped) void problem(COPY.deleteFailed); return; } }
            takeOff(filter);
            list.entries = list.entries.filter((one) => one !== entry);
            draw();
        }
    }
    async function addedRows(filter) {
        const choice = await rowsSheet(host, { title: filter.name, rows: [
            ...wearRow(filter), { value: "share", label: SHARED.share, icon: "upload" }, { value: "remove", label: COPY.remove, icon: "stop-circle", role: "destructive" },
        ] });
        if (stopped) return;
        if (choice === "wear") void wear(filter, false);
        if (choice === "share") void share(filter);
        if (choice === "remove") {
            forgetFilterShare(localStorage, ownerOf(context), filter.shareToken);
            takeOff(filter);
            added = added.filter(({ id }) => id !== filter.id);
            draw();
        }
    }

    void ensureFilterStyles();
    void list.load(true, {});
    void addedFilters(context).then((found) => { added = found; draw(); });
    return { element, stop() { stopped = true; list.stop(); end.stop(); } };
}
