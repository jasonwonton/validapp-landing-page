// A Story's options (iOS StoryViewerPresentations): your own Story's rows in
// the plain action sheet; someone else's in the shared person sheet
// (PersonActionsSheet), their photo and name over the Story's own rows, a
// divider, then Report and Block. The look is the safety sheets' own.
import { ACTION_ICONS } from "../safety/action-sheet-view.js";
import { ensureSafetyStylesheet } from "../safety/stylesheet.js";
import { uiIcon } from "../ui-icons-more.js";
import { dragToClose } from "../ui-dialogs.js";

/**
 * Resolves the picked row's value, or null when it was closed.
 * @param {{ title: string, avatar?: string, groups: { value: string, label: string, icon: string, destructive?: boolean }[][], escapeHTML: (value: unknown) => string, signal?: AbortSignal }} options
 * `avatar` is ready markup; with it the header is a person's.
 */
export async function storyOptionsSheet({ title, avatar = "", groups, escapeHTML, signal }) {
    await ensureSafetyStylesheet();
    if (signal?.aborted) return null;
    const row = (action) => `<li><button class="safety-action-row${action.destructive ? " is-destructive" : ""}" type="button" data-sheet-action="${action.value}"><span class="safety-action-icon">${ACTION_ICONS[action.icon] || uiIcon(action.icon)}</span><span class="safety-action-label">${escapeHTML(action.label)}</span></button></li>`;
    const dialog = document.createElement("dialog");
    dialog.className = "ui-sheet safety-action-sheet story-options-sheet";
    dialog.setAttribute("aria-labelledby", "storyOptionsTitle");
    dialog.innerHTML = `<div class="safety-action-content">
        <header class="safety-action-header${avatar ? " is-person" : ""}">${avatar ? `<span class="story-options-avatar" aria-hidden="true">${avatar}</span>` : ""}<h2 id="storyOptionsTitle" tabindex="-1">${escapeHTML(title)}</h2></header>
        ${groups.filter((group) => group.length).map((group) => `<ul class="safety-action-list" role="list">${group.map(row).join("")}</ul>`).join('<hr aria-hidden="true">')}
        <button class="secondary-button safety-action-cancel" type="button" data-sheet-cancel>Cancel</button>
    </div>`;
    return new Promise((resolve) => {
        let choice = null;
        const dismiss = () => dialog.close();
        dialog.addEventListener("click", (event) => {
            const picked = event.target.closest("[data-sheet-action]");
            if (picked) choice = picked.dataset.sheetAction;
            if (picked || event.target === dialog || event.target.closest("[data-sheet-cancel]")) dismiss();
        });
        signal?.addEventListener("abort", dismiss, { once: true });
        dragToClose(dialog, dismiss);
        dialog.addEventListener("close", () => {
            signal?.removeEventListener("abort", dismiss);
            dialog.remove();
            resolve(signal?.aborted ? null : choice);
        }, { once: true });
        document.body.append(dialog);
        dialog.showModal();
        dialog.querySelector("#storyOptionsTitle").focus({ preventScroll: true });
    });
}
