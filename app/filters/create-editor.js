// Make a Filter's first screen (CameraFilterCreateView.editor): the picture,
// the starters, the idea with its count and its optional detail, and Create
// at the bottom. The fields stay the same elements while the rest changes.
import { action, el, quiet, spinner } from "./create-sheet.js";
import { lookCard, pictureCard, pictureTarget } from "./create-picture.js";

export const LONGEST_IDEA = 240;
const MOTH_DETAIL = "Open your mouth to spread the wings.";
const STARTERS = [
    ["Moon moths", "../../assets/app/filter-moth.webp", null],
    ["Tiny crown", "../../assets/lenses/art/crown_filter_crown.webp", "crown"],
    ["Heart shades", "../../assets/lenses/art/heart_shades_filter_glasses.webp", "heart-shades"],
];

export const blankDraft = () => ({ idea: "", detail: null, detailOpen: false, picture: null });
/** What is typed for the detail, else the one the idea suggests (sent too, as on the iPhone). */
export const detailOf = ({ idea, detail }) => detail ?? (/moth/i.test(idea) ? MOTH_DETAIL : "");

/**
 * @param {{ draft: object, look: object|null, preparing: boolean, creating: boolean, error: string|null, count: string, out: boolean }} state  read on every draw
 * @param {object} does  what each control does
 */
export function createEditor(state, does) {
    const picture = el("div", { class: "filter-picture" }), problem = el("p", { class: "filter-problem", role: "alert", hidden: true });
    const starters = el("div", { class: "filter-starters" }, STARTERS.map(([name, art, lens]) => el("button", { class: "filter-starter", on: { click: () => (lens ? does.starter(lens) : write(name)) } },
        el("img", { src: new URL(art, import.meta.url).href, alt: "", decoding: "async" }), el("span", { text: name }))));
    const idea = el("textarea", { class: "filter-idea", rows: "2", maxlength: String(LONGEST_IDEA), autocapitalize: "sentences" });
    const counter = el("span", { class: "filter-counter" });
    const detail = el("input", { type: "text", class: "filter-detail-field", placeholder: "Optional detail", "aria-label": "Optional detail" });
    const more = el("button", { class: "filter-detail-open", "aria-controls": "filter-detail-more", on: { click: () => { state.draft.detailOpen = !state.draft.detailOpen; draw(); } } }, el("span", { text: "Optional detail" }), el("span", { icon: "chevron-down", "aria-hidden": "true" }));
    const detailRow = el("div", { class: "filter-detail" }, more, el("div", { id: "filter-detail-more", class: "filter-detail-more" }, detail, quiet("Leave it out", () => { state.draft.detail = ""; draw(); })));
    const footer = el("div", { class: "filter-create-control" });
    let shownPicture = null, shownFooter = null;

    function write(words) { state.draft.idea = idea.value = words; does.changed(); draw(); }
    idea.addEventListener("input", () => { state.draft.idea = idea.value = idea.value.slice(0, LONGEST_IDEA); does.changed(); draw(); });
    detail.addEventListener("input", () => { state.draft.detail = detail.value; });
    // The camera sits in the chat's form: Enter must not send that.
    detail.addEventListener("keydown", (event) => { if (event.key === "Enter") { event.preventDefault(); if (!event.isComposing) detail.blur(); } });

    function draw() {
        const { draft, look, error, count, out, creating } = state, typed = Boolean(draft.idea.trim());
        // Drawn again only when it changed: a button on it keeps its focus.
        const key = [draft.picture?.url, state.preparing, JSON.stringify(look), count, out].join("|");
        if (key !== shownPicture) {
            shownPicture = key;
            picture.replaceChildren(!draft.picture ? pictureTarget({ preparing: state.preparing, pick: does.pick, example: does.example })
                : look ? lookCard({ picture: draft.picture, look, choose: does.choose, make: does.makeIt, colors: does.colors, cancel: does.cancelLook })
                    : pictureCard({ picture: draft.picture, count, out, use: does.use, colors: does.colors, crop: does.crop, remove: does.remove }));
        }
        const asks = draft.picture ? "Add words, like cat ears or glitter" : "What should your filter do?";
        if (idea.value !== draft.idea) idea.value = draft.idea;
        idea.placeholder = asks;
        idea.setAttribute("aria-label", asks);
        counter.textContent = `${draft.idea.length}/${LONGEST_IDEA}`;
        detailRow.hidden = !typed;
        detailRow.classList.toggle("is-open", draft.detailOpen);
        more.setAttribute("aria-expanded", String(draft.detailOpen));
        if (detail.value !== detailOf(draft)) detail.value = detailOf(draft);
        if (problem.textContent !== (error || "")) {
            problem.textContent = error || "";
            problem.hidden = !error;
            if (error) problem.scrollIntoView?.({ block: "nearest" });
        }
        const below = [Boolean(draft.picture), typed, creating, count, out].join("|");
        if (below === shownFooter) return;
        const focused = footer.contains(document.activeElement);
        shownFooter = below;
        footer.hidden = Boolean(draft.picture);
        if (footer.hidden) return void footer.replaceChildren();
        footer.replaceChildren(...(creating ? [el("p", { class: "filter-creating", role: "status" }, spinner(), "Creating your filter…")]
            : [count && el("p", { class: "filter-count", text: count }), action("Create filter", does.create, { disabled: !typed, class: `filter-action${out ? " is-softened" : ""}` })].filter(Boolean)));
        if (focused) footer.querySelector("button")?.focus({ preventScroll: true });
    }
    draw();
    return { nodes: [picture, starters, el("div", { class: "filter-idea-row" }, idea, counter), detailRow, problem], footer, fields: [idea, detail], draw };
}
