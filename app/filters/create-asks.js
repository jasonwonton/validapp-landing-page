// The questions Make a Filter asks on small sheets: "Make your filter?" the
// first time (CameraFilterConsentSheet), "Ready now" (CameraFilterIdeaMatchSheet),
// and that today's tries are used (CameraFilterLimitSheet).
import { matchesSubtitle, wearsText } from "./create-matches.js";
import { action, backTitle, el, quiet, smallSheet } from "./create-sheet.js";
import { RESET_TEXT, usedText } from "./tries.js";
import { filterPicture } from "./create-own.js";

/** What is sent, before the first one. Resolves true for "Create filter". */
export const askConsent = ({ count, hasPicture, hasIdea }) => smallSheet("maker-consent", (done, id) => [
    backTitle(id, "Make your filter?", () => done()),
    el("p", { text: hasPicture
        ? `Valid receives the square crop you choose. Valid designs and draws your filter from ${hasIdea ? "your idea and " : ""}the colors in your crop. Your photo stays with Valid.`
        : "Valid designs and draws your filter from your idea." }),
    el("p", { class: "maker-note", icon: "lock" }, el("span", { text: "Your live camera stays on your phone." })),
    count && el("p", { class: "maker-centered", text: count }),
    action("Create filter", () => done(true))]);

function matchRow(match, wear) {
    const { filter } = match;
    return el("li", { class: "maker-match" }, filterPicture(filter, "maker-match-art"),
        el("div", { class: "maker-match-words" }, el("span", { class: "maker-match-name", text: filter.name }), match.wears > 0 && el("span", { class: "maker-match-wears", text: wearsText(match.wears) })),
        action("Wear it", wear, { fits: true, "aria-label": `Wear it, ${filter.name}` }));
}
/** Filters already made for these words. Resolves a match to wear, "keep" to go on, or null to stay on the idea. */
export const askMatches = (matches) => smallSheet("maker-matches", (done, id) => [
    el("div", { class: "maker-said" }, el("h2", { id, class: "maker-title", tabindex: "-1", text: "Ready now" }), el("p", { text: matchesSubtitle(matches) })),
    el("ul", { class: "maker-match-list", role: "list" }, matches.map((match) => matchRow(match, () => done(match)))),
    quiet("Keep making mine", () => done("keep"), { class: "maker-quiet is-small" })]);

export const sayLimit = (allowance) => smallSheet("maker-limit", (done, id) => [
    el("div", { class: "maker-said" }, el("h2", { id, class: "maker-title", tabindex: "-1", text: usedText(allowance) }), el("p", { text: "Come back tomorrow." }),
        el("p", { class: "maker-note", icon: "clock" }, el("span", { text: RESET_TEXT }))),
    allowance.godMode ? action("Done", () => done()) : quiet("Come back tomorrow", () => done(), { class: "maker-quiet is-small" })]);
