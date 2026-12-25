// Posting's sheets: the iPhone's confirmation dialogs and action sheets
// (a title, a line, stacked choices, Cancel), and sheets with their own
// content (who can see this, posting as). Each is a <dialog class="ui-sheet">
// so the app's Back handling closes it.

import { dragToClose } from "../ui-dialogs.js";
import { esc } from "./view.js";

/**
 * Opens a sheet. `html` is its content; `onReady({ dialog, done })` wires it.
 * Resolves what `done(value)` was given, or null when dismissed.
 */
export function openPostSheet({ className = "", label, html, onReady = () => {} }) {
    const dialog = document.createElement("dialog");
    dialog.className = `ui-sheet fy-sheet fy-post-sheet ${className}`.trim();
    dialog.setAttribute("aria-label", label);
    dialog.innerHTML = html;
    const previousFocus = document.activeElement;
    return new Promise((resolve) => {
        let result = null;
        const done = (value) => { result = value; if (dialog.open) dialog.close(); };
        dialog.addEventListener("click", (event) => {
            if (event.target !== dialog) return;
            const box = dialog.getBoundingClientRect();
            if (event.clientX < box.left || event.clientX > box.right || event.clientY < box.top || event.clientY > box.bottom) done(null);
        });
        dialog.addEventListener("close", () => {
            dialog.remove();
            if (previousFocus instanceof HTMLElement && previousFocus.isConnected) previousFocus.focus({ preventScroll: true });
            resolve(result);
        }, { once: true });
        document.body.append(dialog);
        dialog.showModal();
        dialog.tabIndex = -1;
        dialog.focus({ preventScroll: true });
        onReady({ dialog, done });
    });
}

/**
 * The iPhone's confirmationDialog / validActionSheet: the title, an optional
 * line, one button per action (`role`: "primary", "destructive" or plain),
 * and Cancel. Resolves the chosen action's `value`, or null. "save" is felt once the draft is kept (saveDraft).
 */
export function actionSheet({ title, message = "", actions, cancelLabel = "Cancel", className = "" }) {
    const rows = actions.map((action, index) => `<button type="button" class="fy-post-action${action.role ? ` is-${action.role}` : ""}" data-fy-post-choice="${index}"${action.value === "save" ? ' data-haptic="manual"' : ""}>${action.icon || ""}${esc(action.label)}</button>`).join("");
    return openPostSheet({
        className: `ui-sheet-fitted fy-post-action-sheet ${className}`,
        label: title,
        html: `<div class="ui-sheet-content fy-post-action-body">
            <h2>${esc(title)}</h2>
            ${message ? `<p class="ui-sheet-message">${esc(message)}</p>` : ""}
            <div class="fy-post-action-list">${rows}</div>
            <button type="button" class="fy-post-action is-cancel" data-fy-post-choice="cancel">${esc(cancelLabel)}</button>
        </div>`,
        onReady: ({ dialog, done }) => {
            dragToClose(dialog, () => done(null));
            dialog.addEventListener("click", (event) => {
                const choice = event.target.closest("[data-fy-post-choice]")?.dataset.fyPostChoice;
                if (choice === undefined) return;
                done(choice === "cancel" ? null : actions[Number(choice)].value);
            });
        },
    });
}
