// In-app replacements for window.confirm() and window.prompt(), drawn as iOS
// draws them, Cancel left of the action: ValidConfirmation's fitted sheet, or
// with `card` ConfirmationModal's outlined card (reveal, invite, leave). Native
// dialogs look foreign in the installed PWA, block the page, and are
// suppressed after repeated use on iOS. These sheets use <dialog>.showModal()
// so they sit in the top layer above any other open dialog.
//
//   if (!await confirmSheet({ title: "Delete this question?", message: "This cannot be undone.", confirmLabel: "Delete", destructive: true })) return;
//   const report = await reasonSheet({ title: "Report this Story", reasons: [{ value: "spam", label: "Spam" }], allowOther: true });
//   if (report) await api.report(id, report.reason, report.details);

import { fillIcons } from "./ui-icons.js";
import { clearRuntimeStyles, setRuntimeStyles } from "./runtime-style.js";

let sheetSequence = 0;
const MAX_DETAILS_LENGTH = 500;

function element(tag, properties = {}, children = []) {
    const node = document.createElement(tag);
    for (const [key, value] of Object.entries(properties)) {
        if (value === undefined || value === null || value === false) continue;
        if (key === "className") node.className = value;
        else if (key === "text") node.textContent = value;
        else node.setAttribute(key, value === true ? "" : value);
    }
    node.append(...children);
    return node;
}

/** The sheet's grab bar: its top strip follows a finger down, and far enough closes it. */
export function dragToClose(dialog, close) {
    let from = null;
    dialog.addEventListener("pointerdown", (event) => {
        const box = dialog.getBoundingClientRect(), down = event.clientY - box.top;
        if (!event.isPrimary || down < 0 || down > 48 || event.clientX < box.left || event.clientX > box.right || event.target.closest("button, input, textarea, select, a")) return;
        from = event.clientY;
        // Held by what was pressed: a click on the dialog itself reads as one beside the sheet.
        event.target.setPointerCapture(event.pointerId);
    });
    dialog.addEventListener("pointermove", (event) => {
        if (from !== null) setRuntimeStyles(dialog, { "--sheet-drag": `${Math.max(0, event.clientY - from)}px` });
    });
    const end = (event) => {
        if (from === null) return;
        const far = event.type === "pointerup" && event.clientY - from > 60;
        from = null;
        clearRuntimeStyles(dialog, "--sheet-drag");
        if (far && dialog.open) close();
    };
    dialog.addEventListener("pointerup", end);
    dialog.addEventListener("pointercancel", end);
}

/** Its drawing comes with fillIcons. A mark is the red circle above a warning's title. */
function icon(name, className = "") {
    const holder = element("span", { className, "aria-hidden": "true" });
    holder.innerHTML = `<svg data-icon="${name}"></svg>`;
    return className ? holder : holder.firstChild;
}

/** The card itself, for a screen with its own field in it (for-you/sound-name.js). */
export function presentSheet({ signal, title, message, className = "", body = [], footer = [], confirmLabel, cancelLabel, mark, confirmIcon, cancelIcon, destructive, card = true, prepare, result, cancelled, secondary }) {
    const id = `ui-sheet-${++sheetSequence}`;
    const previousFocus = document.activeElement;
    const heading = element("h2", { id: `${id}-title`, text: title || "Are you sure?" });
    const description = message ? element("p", { id: `${id}-message`, className: "ui-sheet-message", text: message }) : null;
    const confirm = element("button", {
        type: "submit", value: "confirm",
        className: destructive ? "danger-button ui-sheet-confirm" : "primary-button ui-sheet-confirm",
        text: confirmLabel || "OK",
    });
    const cancel = element("button", { type: "button", value: "cancel", className: "secondary-button ui-sheet-cancel", text: cancelLabel || "Cancel" });
    for (const [button, name] of [[confirm, confirmIcon], [cancel, cancelIcon]]) if (name) button.prepend(icon(name));
    const form = element("form", { method: "dialog", className: "ui-sheet-content" }, [
        element("span", { className: "ui-sheet-grabber", "aria-hidden": "true" }),
        ...(mark ? [icon(mark, "ui-sheet-mark")] : []), heading, ...(description ? [description] : []), ...body,
        // ConfirmationModal: side by side, Cancel on the left.
        element("div", { className: "ui-sheet-actions" }, [cancel, confirm]),
        ...footer,
    ]);
    const dialog = element("dialog", {
        className: `ui-sheet ${card ? "" : "ui-sheet-fitted "}${className}`.trim(),
        "aria-labelledby": heading.id,
        "aria-describedby": description?.id,
    }, [form]);
    fillIcons(form);
    if (destructive) dialog.dataset.destructive = "true";

    return new Promise((resolve) => {
        let settled = false;
        const finish = (confirmed) => {
            if (settled) return;
            settled = true;
            if (confirmed) resolve(result(form));
            else resolve(dialog.returnValue === "secondary" ? secondary : cancelled);
        };
        cancel.addEventListener("click", () => dialog.close(secondary === undefined ? "cancel" : "secondary"));
        form.addEventListener("submit", (event) => {
            event.preventDefault();
            if (confirm.disabled) return;
            dialog.close("confirm");
        });
        // A tap on the dimmed backdrop targets the <dialog> itself, outside the sheet's box.
        dialog.addEventListener("click", (event) => {
            if (event.target !== dialog) return;
            const box = dialog.getBoundingClientRect();
            const inside = event.clientX >= box.left && event.clientX <= box.right && event.clientY >= box.top && event.clientY <= box.bottom;
            if (!inside) dialog.close("cancel");
        });
        dialog.addEventListener("cancel", () => { dialog.returnValue = "cancel"; });
        const dismiss = () => dialog.close("cancel");
        signal?.addEventListener("abort", dismiss, { once: true });
        dialog.addEventListener("close", () => {
            signal?.removeEventListener("abort", dismiss);
            finish(!signal?.aborted && dialog.returnValue === "confirm");
            dialog.remove();
            if (previousFocus instanceof HTMLElement && previousFocus.isConnected) previousFocus.focus({ preventScroll: true });
        }, { once: true });
        if (!card) dragToClose(dialog, dismiss);
        prepare?.({ dialog, form, confirm });
        document.body.append(dialog);
        dialog.showModal();
        // The primary action takes focus; a reason sheet starts on its first choice.
        (confirm.disabled ? form.querySelector("input, textarea") : confirm)?.focus({ preventScroll: true });
    });
}

/**
 * An iOS-style confirmation sheet.
 * @returns {Promise<boolean>} true only when the confirm button is chosen;
 *   Escape, Cancel, and a backdrop tap resolve false.
 */
export function confirmSheet({ signal, title, message = "", confirmLabel = "OK", cancelLabel = "Cancel", mark, confirmIcon, cancelIcon, destructive = false, card = false, className = "", manualHaptic = false } = {}) {
    if (signal?.aborted) return Promise.resolve(false);
    return presentSheet({ signal, title, message, className, confirmLabel, cancelLabel, mark, confirmIcon, cancelIcon, destructive, card, result: () => true, cancelled: false,
        prepare: ({ confirm }) => { confirm.dataset.haptic = manualHaptic ? "manual" : "medium"; },
    });
}

/**
 * A one-button alert ("Couldn't send" / OK), drawn as the same card.
 * @returns {Promise<void>} once it is dismissed.
 */
export function alertSheet({ title, message = "", confirmLabel = "OK" } = {}) {
    return presentSheet({ title, message, className: "ui-sheet-alert", card: false, confirmLabel, result: () => undefined, cancelled: undefined });
}

/**
 * Two real choices plus dismissal, e.g. an offer with a way past it.
 * @returns {Promise<"confirm" | "secondary" | null>} null on Escape or a backdrop tap.
 */
export function choiceSheet({ title, message = "", finePrint = "", confirmLabel = "OK", secondaryLabel = "Cancel", confirmIcon, card = false, className = "" } = {}) {
    return presentSheet({
        title, message, className, confirmLabel, cancelLabel: secondaryLabel, confirmIcon, destructive: false, card,
        footer: finePrint ? [element("p", { className: "ui-sheet-fineprint", text: finePrint })] : [],
        result: () => "confirm", secondary: "secondary", cancelled: null,
    });
}

/**
 * A sheet that asks for a reason (report flows). With `allowOther`, a
 * "Something else" choice reveals a free-text field.
 * @returns {Promise<{ reason: string, details: string } | null>} null when cancelled.
 */
export function reasonSheet({
    title, message = "", reasons = [], allowOther = false, otherLabel = "Something else",
    detailsLabel = "Tell us more (optional)", detailsPlaceholder = "Add details", confirmLabel = "Submit",
    cancelLabel = "Cancel", destructive = false, legend = "Choose a reason",
} = {}) {
    const name = `ui-sheet-reason-${sheetSequence + 1}`;
    const options = [...reasons, ...(allowOther && !reasons.some((reason) => reason.value === "other") ? [{ value: "other", label: otherLabel }] : [])];
    const fieldset = element("fieldset", { className: "ui-sheet-reasons" }, [
        element("legend", { className: "visually-hidden", text: legend }),
        ...options.map((option) => element("label", {}, [
            element("input", { type: "radio", name, value: option.value }),
            element("span", { text: option.label }),
        ])),
    ]);
    const details = element("textarea", { rows: "3", maxlength: String(MAX_DETAILS_LENGTH), placeholder: detailsPlaceholder, "aria-label": detailsLabel });
    const detailsField = element("label", { className: "ui-sheet-details", hidden: true }, [element("span", { text: detailsLabel }), details]);
    const selected = (form) => form.querySelector(`input[name="${name}"]:checked`)?.value || "";
    return presentSheet({
        title, message, confirmLabel, cancelLabel, destructive,
        className: "ui-reason-sheet", cancelled: null,
        body: [fieldset, ...(allowOther ? [detailsField] : [])],
        prepare: ({ form, confirm }) => {
            confirm.disabled = true;
            form.addEventListener("change", () => {
                const reason = selected(form);
                confirm.disabled = !reason;
                if (allowOther) {
                    const showDetails = reason === "other";
                    const wasHidden = detailsField.hidden;
                    detailsField.hidden = !showDetails;
                    if (showDetails && wasHidden) details.focus({ preventScroll: true });
                }
            });
        },
        result: (form) => ({ reason: selected(form), details: detailsField.hidden ? "" : details.value.trim().slice(0, MAX_DETAILS_LENGTH) }),
    });
}

/**
 * ConfirmationModal with its reason field (e.g. "Report a Safety Issue").
 * The reason is optional, as on iOS.
 * @returns {Promise<{ reason: string } | null>} null when cancelled.
 */
export function confirmReasonSheet({
    title, message = "", confirmLabel = "Confirm", cancelLabel = "Cancel", destructive = false,
    reasonPlaceholder = "Explain why...", reasonLabel = "Reason",
} = {}) {
    const field = element("textarea", { className: "ui-sheet-reason-field", rows: "2", maxlength: String(MAX_DETAILS_LENGTH), placeholder: reasonPlaceholder, "aria-label": reasonLabel });
    return presentSheet({
        title, message, confirmLabel, cancelLabel, destructive, className: "ui-reason-confirm", cancelled: null,
        body: [field],
        result: () => ({ reason: field.value.trim().slice(0, MAX_DETAILS_LENGTH) }),
    });
}
