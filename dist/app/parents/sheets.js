// The parent view's small sheets, in the app's own sheet looks: a list with
// the current choice marked (validActionSheet's isSelected), and a page of
// text (SettingsInfoSheet).

import { dragToClose } from "../ui-dialogs.js";
import { VIEW_COPY } from "./copy.js";
import { button, closesOnBackdrop, h, icon, present } from "./dom.js";

/** Resolves the chosen value, or null. */
export async function chooseSheet({ title, options }) {
    let choice = null;
    const dialog = h("dialog", { class: "ui-sheet safety-action-sheet", "aria-labelledby": "parentsChooseTitle" },
        h("div", { class: "safety-action-content" },
            h("header", { class: "safety-action-header" }, h("h2", { id: "parentsChooseTitle", tabindex: -1, "data-first-focus": true, text: title })),
            h("ul", { class: "safety-action-list", role: "list" }, options.map((option) => h("li", {},
                button({
                    class: "safety-action-row", "aria-current": option.selected ? "true" : null, data: { choice: option.value },
                    on: { click: () => { choice = option.value; dialog.close(); } },
                }, h("span", { class: "safety-action-label", text: option.label }), option.selected && h("span", { class: "parents-choice-mark" }, icon("check")))))),
            button({ class: "secondary-button safety-action-cancel", text: VIEW_COPY.cancel, on: { click: () => dialog.close() } })));
    closesOnBackdrop(dialog);
    dragToClose(dialog, () => dialog.close());
    await present(dialog);
    return choice;
}

export function infoSheet({ title, paragraphs }) {
    const dialog = h("dialog", { class: "ui-sheet privacy-audience-sheet", "aria-labelledby": "parentsInfoTitle" },
        h("div", { class: "privacy-audience-content" },
            h("h2", { id: "parentsInfoTitle", tabindex: -1, "data-first-focus": true, text: title }),
            h("div", { class: "privacy-audience-body parents-info" }, paragraphs.map((text) => h("p", { text }))),
            button({ class: "primary-button privacy-sheet-done", text: VIEW_COPY.done, on: { click: () => dialog.close() } })));
    closesOnBackdrop(dialog);
    return present(dialog);
}
