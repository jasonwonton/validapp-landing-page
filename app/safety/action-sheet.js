// A list of choices in one sheet (iOS validActionSheet / ValidSheetAction):
// a title, an optional message, one row per choice (red when destructive),
// and Cancel. A row tap resolves its value; Cancel, Escape or a backdrop tap
// resolve null.

import { actionSheetMarkup } from "./action-sheet-view.js";
import { dragToClose } from "../ui-dialogs.js";
import { ensureSafetyStylesheet } from "./report.js";

/**
 * @param {{ title: string, message?: string, actions: { value: string, label: string, destructive?: boolean, icon?: string, divider?: boolean }[], cancelLabel?: string, className?: string, signal?: AbortSignal }} options
 * @returns {Promise<string|null>}
 */
export async function actionSheet({ title, message = "", actions = [], cancelLabel = "Cancel", className = "", signal }) {
    await ensureSafetyStylesheet();
    if (signal?.aborted) return null;
    const previousFocus = document.activeElement;
    const dialog = document.createElement("dialog");
    dialog.className = `ui-sheet safety-action-sheet ${className}`.trim();
    dialog.setAttribute("aria-labelledby", "safetyActionSheetTitle");
    dialog.innerHTML = actionSheetMarkup({ title, message, actions, cancelLabel });
    return new Promise((resolve) => {
        let choice = null;
        dialog.addEventListener("click", (event) => {
            const row = event.target.closest("[data-sheet-action]");
            if (row) {
                choice = row.dataset.sheetAction;
                dialog.close();
                return;
            }
            if (event.target.closest("[data-sheet-cancel]")) return void dialog.close();
            if (event.target === dialog) {
                const box = dialog.getBoundingClientRect();
                const outside = event.clientX < box.left || event.clientX > box.right || event.clientY < box.top || event.clientY > box.bottom;
                if (outside) dialog.close();
            }
        });
        const dismiss = () => dialog.close();
        signal?.addEventListener("abort", dismiss, { once: true });
        dragToClose(dialog, dismiss);
        document.body.append(dialog);
        dialog.showModal();
        // After showModal: the sheet's own Back entry is taken away first, so what the
        // choice opens (a confirmation) or closes (the screen) never lands on it.
        dialog.addEventListener("close", () => {
            signal?.removeEventListener("abort", dismiss);
            dialog.remove();
            if (previousFocus instanceof HTMLElement && previousFocus.isConnected) previousFocus.focus({ preventScroll: true });
            resolve(signal?.aborted ? null : choice);
        }, { once: true });
        dialog.querySelector("#safetyActionSheetTitle")?.focus({ preventScroll: true });
    });
}
