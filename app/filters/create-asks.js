// The questions Make a Filter asks on small sheets: "Make your filter?" the
// first time (CameraFilterConsentSheet), "Ready now" (CameraFilterIdeaMatchSheet),
// and that today's tries are used (CameraFilterLimitSheet).
import { matchesSubtitle, wearsText } from "./create-matches.js";
import { action, backTitle, el, quiet, smallSheet } from "./create-sheet.js";
import { RESET_TEXT, usedText } from "./tries.js";
import { filterPicture } from "./create-own.js";

/** What is sent, before the first one. Resolves true for "Create filter". */
export const askConsent = ({ count, hasPicture, hasIdea }) => smallSheet("filter-consent", (done, id) => [
    backTitle(id, "Make your filter?", () => done()),
    el("p", { text: hasPicture
        ? `Valid receives the square crop you choose. Valid designs and draws your filter from ${hasIdea ? "your idea and " : ""}the colors in your crop. Your photo stays with Valid.`
        : "Valid designs and draws your filter from your idea." }),
    el("p", { class: "filter-note", icon: "lock" }, el("span", { text: "Your live camera stays on your phone." })),
    count && el("p", { class: "filter-centered", text: count }),
    action("Create filter", () => done(true))]);

function matchRow(match, wear) {
    const { filter } = match;
    return el("li", { class: "filter-match" }, filterPicture(filter, "filter-match-art"),
        el("div", { class: "filter-match-words" }, el("span", { class: "filter-match-name", text: filter.name }), match.wears > 0 && el("span", { class: "filter-match-wears", text: wearsText(match.wears) })),
        action("Wear it", wear, { fits: true, "aria-label": `Wear it, ${filter.name}` }));
}
/** Filters already made for these words. Resolves a match to wear, "keep" to go on, or null to stay on the idea. */
export const askMatches = (matches) => smallSheet("filter-matches", (done, id) => [
    el("div", { class: "filter-said" }, el("h2", { id, class: "filter-title", tabindex: "-1", text: "Ready now" }), el("p", { text: matchesSubtitle(matches) })),
    el("ul", { class: "filter-match-list", role: "list" }, matches.map((match) => matchRow(match, () => done(match)))),
    quiet("Keep making mine", () => done("keep"), { class: "filter-quiet is-small" })]);

export const sayLimit = (allowance) => smallSheet("filter-limit", (done, id) => [
    el("div", { class: "filter-said" }, el("h2", { id, class: "filter-title", tabindex: "-1", text: usedText(allowance) }), el("p", { text: "Come back tomorrow." }),
        el("p", { class: "filter-note", icon: "clock" }, el("span", { text: RESET_TEXT }))),
    allowance.godMode ? action("Done", () => done()) : quiet("Come back tomorrow", () => done(), { class: "filter-quiet is-small" })]);
