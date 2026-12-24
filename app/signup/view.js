// Sign-up's grade-or-year list and the optional major picker: the markup
// (styles in ./styles.css). Pure functions of the state index.js hands over;
// every word comes from model.js (the iOS copy). index.js listens for
// [data-signup-kind-retry], [data-signup-other-kind], [data-signup-major],
// [data-signup-major-continue], [data-signup-major-skip],
// [data-signup-major-clear] and [data-signup-majors-retry]. Grade buttons keep
// app.js's own [data-signup-grade] hook. No inline styles (the CSP allows none).

import { uiIcon } from "../ui-icons-more.js";

function escapeHTML(value) {
    return String(value ?? "").replace(/[&<>"']/g, (character) => ({
        "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
    })[character]);
}

/** GradeOptionText: "Junior" over "C/O 2028", or "2028" over "Class of". */
export function gradeOptionsMarkup(options, selected) {
    return options.map((option) => {
        const isSelected = option.value === selected;
        const year = /^\d{4}$/.test(option.top);
        return `<button class="signup-grade-option ${isSelected ? "selected" : ""} ${year ? "is-year" : ""}" type="button" role="radio" aria-checked="${isSelected}" aria-label="${escapeHTML(option.label)}" data-signup-grade="${escapeHTML(option.value)}"><span><strong>${escapeHTML(option.top)}</strong><small>${escapeHTML(option.bottom)}</small></span></button>`;
    }).join("");
}

/** "Checking your school…" with no list, or "Couldn't check your school" with Try again. */
export function kindStateMarkup(list, copy) {
    if (list === "failed") {
        return `<div class="signup-zip-card signup-kind-state" data-signup-kind-state="failed" role="status">
            <strong>${escapeHTML(copy.checkFailed)}</strong>
            <button class="primary-button" type="button" data-signup-kind-retry>${escapeHTML(copy.tryAgain)}</button>
        </div>`;
    }
    return `<div class="signup-zip-card signup-kind-state" data-signup-kind-state="checking" role="status" aria-live="polite">
        <span class="signup-kind-spinner" aria-hidden="true"></span>
        <span>${escapeHTML(copy.checkingSchool)}</span>
    </div>`;
}

/** MajorSelectionView: the frame (search stays put while the list redraws). */
export function majorFrameMarkup(copy) {
    return `<header class="signup-major-header">
            <img class="signup-step-logo signup-major-logo" src="../assets/valid_logo.webp" alt="Valid" width="964" height="372" decoding="async">
            <h2 id="signupMajorTitle">${escapeHTML(copy.majorTitle)}</h2>
            <p class="form-hint signup-major-hint">${escapeHTML(copy.majorHint)}</p>
        </header>
        <div class="signup-school-search signup-major-search">
            <span class="signup-school-search-icon" aria-hidden="true">${uiIcon("search")}</span>
            <input id="signupMajorSearch" type="search" inputmode="search" autocomplete="off" autocapitalize="words" spellcheck="false" placeholder="${escapeHTML(copy.searchMajors)}" aria-label="${escapeHTML(copy.searchMajors)}">
            <button class="icon-button signup-major-clear hidden" type="button" data-signup-major-clear aria-label="${escapeHTML(copy.clearSearch)}">${uiIcon("close-circle-filled")}</button>
        </div>
        <div id="signupMajorList" class="signup-major-list" role="radiogroup" aria-labelledby="signupMajorTitle"></div>
        <div class="signup-major-actions">
            <button id="signupMajorContinue" class="primary-button hidden" type="button" data-signup-major-continue>${escapeHTML(copy.continue)}</button>
            <button class="text-button signup-major-skip" type="button" data-signup-major-skip>${escapeHTML(copy.skip)}</button>
        </div>`;
}

/** The rows: labels only, the picked one with a check. */
export function majorListMarkup({ phase, majors, selected, copy }) {
    if (phase === "loading") return `<div class="signup-major-empty" role="status"><span class="signup-kind-spinner" aria-hidden="true"></span></div>`;
    if (phase === "failed") {
        return `<div class="signup-zip-card signup-kind-state" role="status">
            <strong>${escapeHTML(copy.majorsFailed)}</strong>
            <button class="primary-button" type="button" data-signup-majors-retry>${escapeHTML(copy.tryAgain)}</button>
        </div>`;
    }
    if (!majors.length) return `<p class="signup-major-empty" role="status">${escapeHTML(copy.noMajorMatch)}</p>`;
    return majors.map((major) => {
        const isSelected = major.key === selected;
        return `<button class="signup-major-option ${isSelected ? "selected" : ""}" type="button" role="radio" aria-checked="${isSelected}" data-signup-major="${escapeHTML(major.key)}"><span>${escapeHTML(major.label)}</span>${isSelected ? `<span class="signup-major-check" aria-hidden="true">${uiIcon("checkmark-circle-filled")}</span>` : ""}</button>`;
    }).join("");
}
