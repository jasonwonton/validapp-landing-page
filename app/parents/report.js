// A parent reports a feed card or a chat message to Valid
// (ParentReportSheet.swift): a reason, an optional note, then a thank-you.

import { REPORT_COPY as COPY } from "./copy.js";
import { button, closesOnBackdrop, h, icon, present } from "./dom.js";
import { errorText } from "./model.js";
import { isStale } from "./client.js";

const NOTE_LIMIT = 500;

/**
 * @param {{ client: object, childId: string, target: { kind: "feed_item"|"chat_message", itemId: string|number, summary: string } }} options
 */
export function openReport({ client, childId, target }) {
    const state = { reason: null, sending: false };
    const error = h("p", { class: "report-flow-error", role: "alert", hidden: true });
    const note = h("textarea", { rows: 3, maxlength: NOTE_LIMIT, placeholder: COPY.note, "aria-label": COPY.note });
    const reasons = COPY.reasons.map((reason) => button({
        class: "report-flow-category", role: "radio", "aria-checked": "false", data: { reason: reason.value }, on: { click: () => pick(reason.value) },
    }, h("span", { class: "report-flow-category-icon" }, icon(reason.icon)), h("span", { text: reason.label }), h("span", { class: "parents-choice-mark" }, icon("check"))));
    const send = button({ class: "danger-button report-flow-submit", disabled: true, text: COPY.send, on: { click: () => submit() } });
    const close = button({ class: "report-flow-icon-button", "aria-label": COPY.cancel, on: { click: () => dialog.close() } }, icon("close"));
    const form = h("div", { class: "report-flow-step" },
        h("header", { class: "report-flow-header" },
            h("div", { class: "report-flow-heading" }, h("h2", { id: "parentReportTitle", tabindex: -1, "data-first-focus": true, text: COPY.title }), h("p", { class: "report-flow-subtitle", text: COPY.subtitle })),
            close),
        h("div", { class: "report-flow-fields" },
            h("p", { class: "parents-report-summary", "aria-label": COPY.reporting(target.summary), text: target.summary }),
            h("div", { class: "report-flow-categories", role: "radiogroup", "aria-label": COPY.subtitle }, reasons),
            note, error),
        send,
        h("p", { class: "report-flow-fineprint parents-centered", text: COPY.fine }));
    const dialog = h("dialog", { class: "ui-sheet report-flow parents-report", "aria-labelledby": "parentReportTitle" }, form);

    function pick(reason) {
        if (state.sending) return;
        state.reason = reason;
        for (const row of reasons) row.setAttribute("aria-checked", String(row.dataset.reason === reason));
        send.disabled = false;
    }

    async function submit() {
        if (!state.reason || state.sending) return;
        state.sending = true;
        error.hidden = true;
        send.disabled = close.disabled = true;
        send.setAttribute("aria-busy", "true");
        try {
            await client.report(childId, { kind: target.kind, itemId: target.itemId, reason: state.reason, note: note.value.trim().slice(0, NOTE_LIMIT) });
            if (dialog.isConnected) thank();
        } catch (failure) {
            if (isStale(failure)) return;
            error.textContent = errorText(failure, COPY.failed);
            error.hidden = false;
            send.disabled = false;
        } finally {
            state.sending = false;
            close.disabled = false;
            send.removeAttribute("aria-busy");
        }
    }

    function thank() {
        dialog.replaceChildren(h("div", { class: "report-flow-step parents-thanks" },
            h("header", { class: "report-flow-header" }, h("span"), button({ class: "report-flow-icon-button", "aria-label": COPY.done, on: { click: () => dialog.close() } }, icon("close"))),
            h("span", { class: "parents-seal" }, icon("seal")),
            h("h2", { id: "parentReportTitle", tabindex: -1, text: COPY.thanks }),
            button({ class: "primary-button", text: COPY.done, on: { click: () => dialog.close() } })));
        dialog.querySelector("h2").focus({ preventScroll: true });
    }

    dialog.addEventListener("cancel", (event) => { if (state.sending) event.preventDefault(); });
    closesOnBackdrop(dialog, () => !state.sending);
    return present(dialog);
}
