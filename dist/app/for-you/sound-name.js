// Naming your own sound on its page (SoundPageScreen.swift nameAlerts and
// SoundHeaderCard.info, SoundPageModel.rename, SoundText). The words are the
// iPhone's. The server checks every name and says why it refuses one.

import { presentSheet } from "../ui-dialogs.js";
import { uiIcon } from "../ui-icons-more.js";
import { esc } from "./view.js";

const COPY = Object.freeze({
    name: "Name your sound",
    rename: "Rename your sound",
    field: "Sound name",
    message: "It shows wherever your sound is used, and people can search for it.",
    save: "Save",
    original: "original sound",
});
export const NAME_FAILED = "Couldn't name your sound. Try again.";
/** The server's SOUND_TITLE_MAX, in its measure (code points). */
export const SOUND_TITLE_LIMIT = 40;

export const soundTitle = (sound) => String(sound?.title || "").trim() || COPY.original;
/** SoundText.isUnnamed: its creator hasn't named it yet. */
export const isUnnamed = (title) => ["", COPY.original].includes(String(title || "").trim().toLowerCase());

const segmenter = typeof Intl !== "undefined" && Intl.Segmenter ? new Intl.Segmenter(undefined, { granularity: "grapheme" }) : null;
/** What fits in a name; an emoji made of several parts is kept whole or left out. */
export function fitTitle(text) {
    const value = String(text ?? "");
    const characters = segmenter ? Array.from(segmenter.segment(value), (part) => part.segment) : [...value];
    let kept = "";
    for (const character of characters) {
        if ([...kept, ...character].length > SOUND_TITLE_LIMIT) break;
        kept += character;
    }
    return kept;
}
/** SoundText.cleanedTitle: one line, single spaces, as the server keeps it. */
export const cleanTitle = (text) => fitTitle(String(text ?? "").trim().replace(/\s+/g, " ")).trim();

/** The name in the page's header; on your own sound, with the way to name it. */
export function nameMarkup(sound) {
    const heading = `<h2>${esc(soundTitle(sound))}</h2>`;
    if (sound.is_mine !== true) return heading;
    return isUnnamed(sound.title)
        ? `${heading}<button class="fy-sound-name-it" type="button" data-fy-name-sound>${COPY.name}</button>`
        : `<div class="fy-sound-named">${heading}<button class="fy-sound-rename" type="button" data-fy-name-sound aria-label="${COPY.rename}">${uiIcon("edit")}</button></div>`;
}

/** Asks for the name. @returns {Promise<string | null>} null when it's kept as it is. */
export function nameSheet(sound, signal) {
    const unnamed = isUnnamed(sound.title);
    const field = document.createElement("input");
    field.className = "ui-sheet-reason-field fy-sound-name-field";
    field.type = "text";
    field.placeholder = COPY.field;
    field.setAttribute("aria-label", COPY.field);
    field.autocapitalize = "sentences";
    field.autocomplete = "off";
    field.enterKeyHint = "done";
    field.value = unnamed ? "" : fitTitle(sound.title);
    const answer = presentSheet({
        signal, title: unnamed ? COPY.name : COPY.rename, message: COPY.message, confirmLabel: COPY.save,
        body: [field], cancelled: null, result: () => cleanTitle(field.value),
        prepare: ({ confirm }) => {
            const check = (event) => {
                // Never cut a word the keyboard is still composing.
                if (!event?.isComposing && fitTitle(field.value) !== field.value) field.value = fitTitle(field.value);
                confirm.disabled = !cleanTitle(field.value);
            };
            field.addEventListener("input", check);
            field.addEventListener("compositionend", () => check());
            check();
        },
    });
    // As an iPhone alert with a field: typing starts at the end of the name.
    field.focus({ preventScroll: true });
    field.setSelectionRange(field.value.length, field.value.length);
    return answer;
}
