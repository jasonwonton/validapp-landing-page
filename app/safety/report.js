// The two-step report sheet (iOS ReportFlowView): pick what's going on (one
// tap), then optionally say more, add a photo where allowed, and send. The
// send runs while the sheet is open, so a failure shows under the button and
// nothing typed or picked is lost. Loaded on demand (reporting needs the
// network), with its own stylesheet.

import {
    REPORT_CATEGORIES, REPORT_FLOW_COPY, REPORT_PHOTO_MAX_PIXELS, offersPhoto, reportSubmission,
} from "./report-model.js";
import { categoryStepMarkup, detailsStepMarkup, photoRowMarkup } from "./report-view.js";
import { ensureSafetyStylesheet } from "./stylesheet.js";

export { ensureSafetyStylesheet };

/**
 * Re-encodes a picked image as a JPEG, longest side at most 1600 px. Drawing
 * it drops EXIF (location included); the server re-encodes again.
 * @returns {Promise<{ blob: Blob, url: string } | null>}
 */
export async function prepareReportPhoto(file) {
    if (!file || !/^image\//.test(file.type || "")) return null;
    try {
        const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
        const scale = Math.min(1, REPORT_PHOTO_MAX_PIXELS / Math.max(bitmap.width, bitmap.height));
        const width = Math.max(1, Math.round(bitmap.width * scale));
        const height = Math.max(1, Math.round(bitmap.height * scale));
        const canvas = document.createElement("canvas");
        canvas.width = width;
        canvas.height = height;
        canvas.getContext("2d").drawImage(bitmap, 0, 0, width, height);
        bitmap.close?.();
        const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.85));
        return blob ? { blob, url: URL.createObjectURL(blob) } : null;
    } catch {
        return null;
    }
}

/**
 * Opens the report sheet.
 * @param {object} options
 * @param {{ title: string, message: string, categories: string[], submitTitle: string, allowsPhoto?: boolean }} options.configuration
 * @param {object} [options.api] session owner when supplied by the caller
 * @param {boolean} [options.photosEnabled] the server's enable_report_photos
 * @param {(submission: { category: string, details: string|null, photo: Blob|null }, current: () => boolean) => Promise<unknown>} options.send
 *   throws to keep the sheet open with the error under the button
 * @param {(error: unknown) => string} [options.errorMessage]
 * @returns {Promise<boolean>} true once a send went through (the sheet has closed)
 */
export async function openReportFlow({ api, signal, configuration, photosEnabled = false, send, errorMessage = (error) => error?.message || "Please try again." }) {
    // Sign-out closes mounted sheets. Check the session also while loading
    // the sheet and between an attachment upload and the report itself.
    const revision = api?.sessionRevision;
    await ensureSafetyStylesheet();
    if (signal?.aborted || revision !== api?.sessionRevision) return false;
    const previousFocus = document.activeElement;
    const dialog = document.createElement("dialog");
    const current = () => !signal?.aborted && dialog.open && revision === api?.sessionRevision;
    dialog.className = "ui-sheet report-flow";
    dialog.setAttribute("aria-labelledby", "reportFlowTitle");
    const state = { category: null, details: "", photo: null, sending: false, error: "", preparing: false };

    const render = () => {
        if (!state.category) {
            dialog.innerHTML = categoryStepMarkup(configuration);
            return;
        }
        const category = state.category;
        dialog.innerHTML = detailsStepMarkup({
            configuration,
            category,
            details: state.details,
            photoRow: offersPhoto(configuration, category, photosEnabled) ? photoRowMarkup(state) : "",
            error: state.error,
            sending: state.sending,
        });
    };

    const refreshPhotoRow = () => {
        const slot = dialog.querySelector("[data-report-photo-slot]");
        if (slot) slot.innerHTML = photoRowMarkup(state);
    };

    const setError = (message) => {
        state.error = message;
        const line = dialog.querySelector("[data-report-error]");
        if (line) {
            line.textContent = message;
            line.hidden = !message;
        }
    };

    const dropPhoto = () => {
        if (state.photo?.url) URL.revokeObjectURL(state.photo.url);
        state.photo = null;
    };

    return new Promise((resolve) => {
        let sent = false;
        dialog.addEventListener("click", async (event) => {
            if (event.target === dialog) {
                // A tap on the dimmed backdrop closes it, unless a send is running.
                const box = dialog.getBoundingClientRect();
                const outside = event.clientX < box.left || event.clientX > box.right || event.clientY < box.top || event.clientY > box.bottom;
                if (outside && !state.sending) dialog.close();
                return;
            }
            const pick = event.target.closest("[data-report-category]");
            if (pick) {
                state.category = pick.dataset.reportCategory;
                state.error = "";
                render();
                dialog.querySelector("#reportFlowTitle")?.focus({ preventScroll: true });
                return;
            }
            if (event.target.closest("[data-report-back]")) {
                if (state.sending) return;
                state.details = dialog.querySelector("[data-report-details]")?.value || state.details;
                state.category = null;
                state.error = "";
                render();
                dialog.querySelector("#reportFlowTitle")?.focus({ preventScroll: true });
                return;
            }
            if (event.target.closest("[data-report-cancel]")) {
                if (!state.sending) dialog.close();
                return;
            }
            if (event.target.closest("[data-report-photo-remove]")) {
                if (state.sending) return;
                dropPhoto();
                refreshPhotoRow();
                return;
            }
            if (event.target.closest("[data-report-submit]")) {
                if (state.sending || state.preparing || !state.category) return;
                state.details = dialog.querySelector("[data-report-details]")?.value || "";
                const attach = offersPhoto(configuration, state.category, photosEnabled) ? state.photo?.blob || null : null;
                const submission = reportSubmission(state.category, state.details, attach);
                state.sending = true;
                setError("");
                const button = event.target.closest("[data-report-submit]");
                button.disabled = true;
                button.setAttribute("aria-busy", "true");
                dialog.querySelectorAll("[data-report-back], [data-report-cancel], [data-report-photo-remove], [data-report-photo-input]").forEach((control) => { control.disabled = true; });
                try {
                    if (!current()) return dialog.close();
                    await send(submission, current);
                    if (!current()) return dialog.close();
                    sent = true;
                    state.sending = false;
                    dialog.close();
                } catch (error) {
                    if (!current()) return dialog.close();
                    state.sending = false;
                    button.disabled = false;
                    button.removeAttribute("aria-busy");
                    dialog.querySelectorAll("[data-report-back], [data-report-cancel], [data-report-photo-remove], [data-report-photo-input]").forEach((control) => { control.disabled = false; });
                    setError(errorMessage(error));
                }
            }
        });
        dialog.addEventListener("change", async (event) => {
            const input = event.target.closest("[data-report-photo-input]");
            if (!input) return;
            const file = input.files?.[0];
            input.value = "";
            if (!file) return;
            state.preparing = true;
            refreshPhotoRow();
            const prepared = await prepareReportPhoto(file);
            if (!current()) {
                if (prepared?.url) URL.revokeObjectURL(prepared.url);
                return;
            }
            state.preparing = false;
            if (!prepared) {
                refreshPhotoRow();
                setError(REPORT_FLOW_COPY.photoFailed);
                return;
            }
            dropPhoto();
            state.photo = prepared;
            setError("");
            refreshPhotoRow();
        });
        dialog.addEventListener("input", (event) => {
            if (event.target.matches?.("[data-report-details]")) state.details = event.target.value;
        });
        // Escape: closes, unless a send is running.
        dialog.addEventListener("cancel", (event) => { if (state.sending) event.preventDefault(); });
        const dismiss = () => dialog.close();
        signal?.addEventListener("abort", dismiss, { once: true });
        dialog.addEventListener("close", () => {
            signal?.removeEventListener("abort", dismiss);
            dropPhoto();
            dialog.remove();
            if (previousFocus instanceof HTMLElement && previousFocus.isConnected) previousFocus.focus({ preventScroll: true });
            resolve(sent);
        }, { once: true });
        render();
        document.body.append(dialog);
        dialog.showModal();
        // Focus starts on the title (read first, no row looks picked).
        dialog.querySelector("#reportFlowTitle")?.focus({ preventScroll: true });
    });
}

export { REPORT_CATEGORIES };
