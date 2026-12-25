// Privacy → School and grade (SchoolDetailsRow.swift, SchoolDetailsModel.swift):
// who sees the account's school, grade and major. Friends, classmates and
// contacts (the default) or No one, which also takes them off the account's
// own profile. GET/PUT /users/{id}/school-details; a pick shows at once and
// the server's answer replaces it. One account at a time: sign-out forgets.
import { uiIcon } from "../ui-icons-more.js";

export const SCHOOL_DETAILS_COPY = Object.freeze({
    title: "School and grade",
    choices: Object.freeze({
        connections: Object.freeze({
            title: "Friends, classmates and contacts",
            detail: "Your friends, people at your school and your contacts see your school and grade. People you don’t know never do.",
        }),
        nobody: Object.freeze({
            title: "No one",
            detail: "Your school and grade are hidden from everyone, on your profile too.",
        }),
    }),
    saveFailed: "Couldn’t save your change. Try again.",
    done: "Done",
});

export const SCHOOL_DETAILS_VALUES = ["connections", "nobody"];

const path = (userId) => `/users/${encodeURIComponent(userId)}/school-details`;

let model = { userId: null, settings: null, saving: false, error: "", listeners: new Set() };

function notify() {
    for (const listener of [...model.listeners]) listener();
}

export function schoolDetailsState(userId) {
    if (model.userId !== userId) return { settings: null, setting: "connections", saving: false, error: "" };
    return { settings: model.settings, setting: model.settings?.setting || "connections", saving: model.saving, error: model.error };
}

/** The account's own profile shows school and grade unless No one. */
export function showsSchoolOnProfile(userId) {
    return schoolDetailsState(userId).setting !== "nobody";
}

export function onSchoolDetailsChange(listener) {
    model.listeners.add(listener);
    return () => model.listeners.delete(listener);
}

export function forgetSchoolDetails() {
    const listeners = model.listeners;
    model = { userId: null, settings: null, saving: false, error: "", listeners };
    notify();
}

function adopt(userId) {
    if (model.userId !== userId) {
        const listeners = model.listeners;
        model = { userId, settings: null, saving: false, error: "", listeners };
    }
}

export async function loadSchoolDetails(api, userId) {
    if (!userId) return;
    adopt(userId);
    // ", parent access" on the profile's Privacy row, read once per account like this (parents/link.js).
    void import("../parents/link.js").then((access) => access.labelPrivacyRow(api, userId)).catch(() => null);
    try {
        const read = await api.request(path(userId));
        if (model.userId !== userId || model.saving) return;
        if (SCHOOL_DETAILS_VALUES.includes(read?.setting)) model.settings = { setting: read.setting };
    } catch {
        // A server without the setting: the row stays hidden, the profile shows school.
    }
    if (model.userId === userId) notify();
}

export async function setSchoolDetails(api, userId, value) {
    if (model.userId !== userId || model.saving || !SCHOOL_DETAILS_VALUES.includes(value) || value === schoolDetailsState(userId).setting) return;
    const previous = model.settings;
    model.saving = true;
    model.error = "";
    model.settings = { setting: value };
    notify();
    try {
        const saved = await api.request(path(userId), { method: "PUT", body: JSON.stringify({ setting: value }) });
        if (model.userId !== userId) return;
        model.settings = SCHOOL_DETAILS_VALUES.includes(saved?.setting) ? { setting: saved.setting } : { setting: value };
    } catch {
        if (model.userId !== userId) return;
        model.settings = previous;
        model.error = SCHOOL_DETAILS_COPY.saveFailed;
    } finally {
        if (model.userId === userId) {
            model.saving = false;
            notify();
        }
    }
}

const escapeHTML = (value) => String(value ?? "").replace(/[&<>"']/g, (character) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
})[character]);
// SchoolDetailsCopy.symbol: person.2.fill and eye.slash.fill.
const CHOICE_ICONS = {
    connections: uiIcon("person-2-fill", "privacy-glyph"),
    nobody: uiIcon("eye-slash-filled", "privacy-glyph"),
};
const CHECK = uiIcon("check", "privacy-glyph");
/** graduationcap.fill, for the Privacy row. */
export const SCHOOL_DETAILS_ROW_ICON = uiIcon("cap-filled", "privacy-glyph");

/** The row's subtitle: the choice now (SchoolDetailsRow). */
export function schoolDetailsSubtitle(userId) {
    return SCHOOL_DETAILS_COPY.choices[schoolDetailsState(userId).setting].title;
}

function sheetMarkup(userId) {
    const { setting, saving, error } = schoolDetailsState(userId);
    return `<div class="privacy-audience-content">
        <h2 id="schoolDetailsTitle" tabindex="-1">${escapeHTML(SCHOOL_DETAILS_COPY.title)}</h2>
        <div class="privacy-audience-body">
            <div class="privacy-card" role="radiogroup" aria-labelledby="schoolDetailsTitle">
                ${SCHOOL_DETAILS_VALUES.map((value) => `
                <button class="privacy-choice${value === setting ? " is-selected" : ""}" type="button" role="radio" aria-checked="${value === setting}" data-school-details="${value}"${saving ? " disabled" : ""}>
                    <span class="privacy-choice-icon">${CHOICE_ICONS[value]}</span>
                    <span class="privacy-row-text"><strong>${escapeHTML(SCHOOL_DETAILS_COPY.choices[value].title)}</strong><small>${escapeHTML(SCHOOL_DETAILS_COPY.choices[value].detail)}</small></span>
                    <span class="privacy-choice-check">${value === setting ? CHECK : ""}</span>
                </button>`).join("")}
                ${error ? `<p class="privacy-error" role="alert">${escapeHTML(error)}</p>` : ""}
            </div>
        </div>
        <button class="primary-button privacy-sheet-done" type="button" data-sheet-done>${escapeHTML(SCHOOL_DETAILS_COPY.done)}</button>
    </div>`;
}

/** SchoolDetailsSheet: the two choices; a pick saves at once. Uses Privacy's sheet styles. */
export function openSchoolDetailsSheet({ api, userId, returnFocus }) {
    const sheet = document.createElement("dialog");
    sheet.className = "ui-sheet privacy-audience-sheet school-details-sheet";
    sheet.setAttribute("aria-labelledby", "schoolDetailsTitle");
    const draw = () => {
        if (!sheet.isConnected) return;
        sheet.innerHTML = sheetMarkup(userId);
    };
    const stop = onSchoolDetailsChange(draw);
    sheet.addEventListener("click", (event) => {
        const choice = event.target.closest("[data-school-details]");
        if (choice && !choice.disabled) return void setSchoolDetails(api, userId, choice.dataset.schoolDetails);
        if (event.target.closest("[data-sheet-done]")) return void sheet.close();
        if (event.target === sheet) {
            const box = sheet.getBoundingClientRect();
            if (event.clientX < box.left || event.clientX > box.right || event.clientY < box.top || event.clientY > box.bottom) sheet.close();
        }
    });
    sheet.addEventListener("close", () => {
        stop();
        sheet.remove();
        returnFocus?.();
    }, { once: true });
    document.body.append(sheet);
    draw();
    sheet.showModal();
    sheet.querySelector("#schoolDetailsTitle")?.focus({ preventScroll: true });
    return sheet;
}
