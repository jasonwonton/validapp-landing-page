// A filter of your own once it is made: its share screen with "Show in
// Explore" (CameraFilterFriendsSheet's sharing options, CameraFilterDirectoryShareRow),
// and its menu: Share filter, Rename, Show in or Hide from Explore, Delete
// filter (CameraLensOwnMenu, CameraFilterRenameView, CameraFilterDeleteCopy).
import { actionSheet } from "../safety/action-sheet.js";
import { setRuntimeStyles } from "../runtime-style.js";
import { userMessage } from "../user-message.js";
import { action, el, quiet, smallSheet, spinner } from "./create-sheet.js";

const LONGEST_NAME = 48;
const NOTE = "Anyone on Valid can find and wear it. Turn it off any time.";

/** Its little picture on a mint plate, or its colors where it has none. */
export function filterPicture(filter, name = "") {
    const colors = el("i", { class: "filter-colors" }), plate = el("span", { class: `filter-plate ${name}`, "aria-hidden": "true" }, colors);
    setRuntimeStyles(colors, { background: `linear-gradient(135deg, ${filter.colors[0]}, ${filter.colors[1]})` });
    if (/^https:/.test(filter.iconURL || "")) {
        const image = el("img", { alt: "", decoding: "async" });
        image.onload = () => plate.replaceChildren(image);
        image.src = filter.iconURL;
    }
    return plate;
}

const countsLine = ({ state, wears, posts }) => {
    if (state !== "listed" || !Number.isFinite(wears)) return "";
    const say = (count, one) => count === 1 ? `1 ${one}` : `${Number(count).toLocaleString("en-US")} ${one}s`;
    return `${say(wears, "wear")} · ${say(posts || 0, "post")}`;
};
/** "Show in Explore", for a filter just made. Nothing where the server has no Explore, or the filter can't be shown. */
export function exploreSwitch({ api }, filterId) {
    const row = el("div", { class: "filter-explore-row", hidden: true });
    let state = null, working = false;
    const note = el("span", { class: "filter-explore-note" }), counts = el("span", { class: "filter-match-wears" });
    const control = el("button", { class: "filter-switch", role: "switch", "aria-label": "Show in Explore", on: { click: () => void change() } }, el("i"));
    const id = `filter-explore-${filterId}`;
    note.id = id;
    control.setAttribute("aria-describedby", id);
    function draw(message = null) {
        row.hidden = !state || (state.state !== "removed" && !state.shareable);
        if (row.hidden) return;
        if (state.state === "removed") return void row.replaceChildren(el("p", { class: "filter-explore-note", text: "This filter can't be shown in Explore." }));
        control.setAttribute("aria-checked", String(state.state === "listed"));
        control.disabled = working;
        note.textContent = message || NOTE;
        counts.textContent = countsLine(state);
        counts.hidden = !counts.textContent;
        if (!control.isConnected || !row.firstChild) row.replaceChildren(el("div", {}, el("span", { class: "filter-explore-title", text: "Show in Explore", on: { click: () => control.click() } }), note, counts), control);
    }
    async function change() {
        if (working || !state) return;
        const before = state, listed = state.state === "listed";
        working = true;
        state = { ...state, state: listed ? "none" : "listed" };
        draw();
        let message = null;
        try { state = await (listed ? api.unshare(filterId) : api.shareToExplore(filterId)) || state; } catch (error) {
            state = before;
            message = userMessage(error);
        }
        working = false;
        draw(message);
    }
    void api.shareState(filterId).then((answer) => { state = answer; draw(); }, () => {});
    return row;
}

/** The link, through the phone's own share sheet or copied. `made`: just made, so it has the Explore switch. */
export const shareOptions = (context, filter, { made = false } = {}) => smallSheet("filter-share", (done, id) => {
    const said = el("p", { class: "filter-share-said", role: "status", hidden: true });
    const say = (text) => { said.textContent = text; said.hidden = !text; };
    const shared = () => void context.api.event(filter.id, "shared").catch(() => {});
    const open = async () => {
        try { await navigator.share({ url: filter.shareURL }); shared(); } catch (error) { if (error?.name !== "AbortError") say(userMessage(error)); }
    };
    const copy = async () => {
        try { await navigator.clipboard.writeText(filter.shareURL); shared(); say("Link copied."); } catch (error) { say(userMessage(error)); }
    };
    return [
        el("div", { class: "filter-share-title" }, el("h2", { id, class: "filter-title", tabindex: "-1", text: "Share filter" }), el("button", { class: "filter-back", icon: "close", "aria-label": "Close", on: { click: () => done() } })),
        el("div", { class: "filter-share-card" }, filterPicture(filter, "filter-share-art"), el("div", {}, el("span", { class: "filter-share-kind", text: "Filter" }), el("span", { class: "filter-share-name", text: filter.name }))),
        navigator.share && el("p", { text: "Choose an app for this filter link." }), navigator.share && action("Open share sheet", () => void open()),
        quiet("Copy link", () => void copy()), said, made && context.getConfig?.()?.camera_filter_directory_enabled === true && exploreSwitch(context, filter.id)];
});

/** Resolves the filter with its new name, or null. */
export const renameFilter = (context, filter) => smallSheet("filter-rename", (done, id) => {
    let working = false;
    const field = el("textarea", { id: `${id}-field`, rows: "1", maxlength: String(LONGEST_NAME), enterkeyhint: "done" }), problem = el("p", { class: "filter-count", role: "status", hidden: true });
    field.value = filter.name;
    const save = action("Save name", () => void submit());
    const draw = () => {
        save.disabled = working || !field.value.trim();
        save.setAttribute("aria-busy", String(working));
        save.replaceChildren(...(working ? [spinner()] : []), "Save name");
    };
    async function submit() {
        const name = field.value.trim().slice(0, LONGEST_NAME);
        if (working || !name) return;
        working = true;
        problem.hidden = true;
        draw();
        try { return done(await context.api.rename(filter, name)); } catch (error) {
            problem.textContent = userMessage(error);
            problem.hidden = false;
        }
        working = false;
        draw();
    }
    field.addEventListener("input", draw);
    field.addEventListener("keydown", (event) => { if (event.key === "Enter" && !event.isComposing) { event.preventDefault(); void submit(); } });
    draw();
    return [el("h2", { id, class: "filter-title", tabindex: "-1", text: "Rename filter" }), el("label", { class: "filter-count", for: field.id, text: "Filter name" }), field, problem, save, quiet("Go back", () => done())];
});

/** Asks first. Resolves true once it is gone. */
export async function deleteFilter(context, filter) {
    const answer = await actionSheet({
        title: "Delete this filter?", message: "It will be removed from your camera.", className: "filter-keep-first",
        actions: [{ value: "keep", label: "Keep filter" }, { value: "delete", label: "Delete filter", destructive: true }],
    });
    if (answer !== "delete") return false;
    try { await context.api.remove(filter.id); return true; } catch (error) {
        if (error?.status === 404) return true;
        await actionSheet({ title: "Something went wrong", message: "Couldn't delete the filter. Try again.", actions: [] });
        return false;
    }
}

/**
 * Your own filter's menu, as a long press on its tile opens on the iPhone.
 * @param {{ onWear(filter: object): void, onShare(filter: object): void, onChanged(filter: object): void, onDeleted(filter: object): void }} then
 */
export async function ownFilterMenu(context, filter, { onWear, onShare, onChanged = () => {}, onDeleted = () => {} }) {
    const explore = context.getConfig?.()?.camera_filter_directory_enabled === true ? await context.api.shareState(filter.id).catch(() => null) : null;
    const listed = explore?.state === "listed";
    const choice = await actionSheet({ title: filter.name, actions: [
        ...(context.camera.filters.worn?.id === filter.id ? [] : [{ value: "wear", label: "Wear it" }]),
        { value: "share", label: "Share filter" }, { value: "rename", label: "Rename" },
        ...(explore?.shareable && explore.state !== "removed" ? [{ value: "explore", label: listed ? "Hide from Explore" : "Show in Explore" }] : []),
        { value: "delete", label: "Delete filter", destructive: true },
    ] });
    if (choice === "wear") onWear(filter);
    else if (choice === "share") onShare(filter);
    else if (choice === "rename") { const renamed = await renameFilter(context, filter); if (renamed) onChanged(renamed); }
    else if (choice === "delete") { if (await deleteFilter(context, filter)) onDeleted(filter); }
    else if (choice === "explore") {
        try { await (listed ? context.api.unshare(filter.id) : context.api.shareToExplore(filter.id)); } catch (error) { context.toast?.(userMessage(error)); }
    }
}
