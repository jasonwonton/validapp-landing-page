// "Allow Valid to text friends you vote for?": once, after the first vote for a
// contact who isn't on Valid, in place of any invite for that vote, and only
// when the server says to ask. The answer is Privacy's "Text people I pick".
// It is saved, and that is all that happens here.

import { presentSheet } from "../ui-dialogs.js";
import { knownTextSettings, readTextSettings, saveTextSettings } from "../safety/text-settings.js";
import { ensurePlayExtrasStylesheet } from "./stylesheet.js";

export const COPY = Object.freeze({
    title: "Allow Valid to text friends you vote for?",
    detail: "We won't name you.",
    exampleTitle: "What they get",
    deny: "Don't Allow",
    allow: "Allow",
    later: "Change it any time in Privacy.",
});
/** Saved with the answer: which words were shown. New words need a new one. */
export const COPY_VERSION = "vote-2026-12-24";

// The second tap of a double tap on a choice may land on the sheet. It is no answer.
const SETTLE_MS = 400;

let shown = false;

/** The example is the server's, shown as it comes. Without it nobody can see what they would be allowing, so nothing is asked. */
const asks = (settings) => settings?.available === true && settings.ask_pick_texts === true && Boolean(String(settings.pick_text_example || "").trim());

/** As a round starts, so no vote waits for the server. Closed without an answer, it is asked again in a later round. */
export async function prepare({ api, userId }) {
    shown = false;
    const known = knownTextSettings(userId);
    if (known && !asks(known)) return;
    if (asks(await readTextSettings(api, userId))) ensurePlayExtrasStylesheet();
}

export const due = (userId) => !shown && asks(knownTextSettings(userId));

function example(text) {
    const box = document.createElement("div");
    box.className = "text-question-example";
    const title = document.createElement("small");
    title.textContent = COPY.exampleTitle;
    const message = document.createElement("p");
    message.textContent = text;
    box.append(title, message);
    return box;
}

/** Answers once the sheet has closed. The save goes on behind the next card. */
export async function ask({ api, userId, current }) {
    shown = true;
    const body = example(knownTextSettings(userId).pick_text_example);
    const later = document.createElement("p");
    later.className = "ui-sheet-fineprint";
    later.textContent = COPY.later;
    let heading;
    const answer = presentSheet({
        title: COPY.title, message: COPY.detail, body: [body], footer: [later], confirmLabel: COPY.allow, cancelLabel: COPY.deny,
        // The fitted sheet's look without its drag: only a button answers it.
        className: "ui-sheet-fitted text-question", result: () => true, secondary: false, cancelled: null,
        prepare: ({ dialog, form }) => {
            heading = form.querySelector("h2");
            heading.tabIndex = -1;
            body.id = `${heading.id}-example`;
            dialog.setAttribute("aria-describedby", `${dialog.getAttribute("aria-describedby")} ${body.id}`);
            const opened = performance.now();
            // A tap beside the sheet does nothing. Escape and Back still leave it unanswered.
            dialog.addEventListener("click", (event) => {
                if (event.target !== dialog && performance.now() - opened >= SETTLE_MS) return;
                event.preventDefault();
                event.stopImmediatePropagation();
            }, { capture: true });
        },
    });
    // Neither button starts out chosen: Enter answers nothing.
    heading.focus({ preventScroll: true });
    const allowed = await answer;
    if (allowed === null || !current()) return;
    // Not saved, it is still unanswered: Privacy shows it so, and a later round asks again.
    void saveTextSettings(api, userId, { pick_texts: allowed, source: "vote_question", copy: COPY_VERSION }).catch(() => null);
}
