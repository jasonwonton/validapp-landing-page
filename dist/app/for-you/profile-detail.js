import { ICONS, esc } from "./view.js";

// A full-screen profile lives outside the modal layer. Temporarily release
// that layer without settling the editor or discarding the paged list.
const dismissals = new WeakMap();
const suspended = new WeakMap();

// Allow late privacy responses to update a retained editor, never one
// invalidated by a different profile, signed-out session or closed parent.
export function retainedEditor(editor) {
    return editor.open || Boolean(suspended.get(editor)?.());
}

export function onProfileDismiss(dialog, dismiss) {
    dismissals.set(dialog, dismiss);
    dialog.addEventListener("close", dismiss, { once: true });
}

export async function overProfileDialogs(dialogs, show, current) {
    const stack = dialogs.map(dialog => {
        const scroll = dialog.querySelector(".fy-setup-scroll, .fy-switcher-body");
        return { dialog, dismiss: dismissals.get(dialog), scroll, top: scroll?.scrollTop };
    });
    // Close events are queued. Wait for all of them, including the switcher's
    // history handler, before opening the viewer or restoring the stack.
    await Promise.all(stack.map(({ dialog, dismiss }) => new Promise(resolve => {
        suspended.set(dialog, current);
        dialog.removeEventListener("close", dismiss);
        dialog.addEventListener("close", resolve, { once: true });
        dialog.close();
    })));
    try {
        if (current()) await show();
    } finally {
        for (const { dialog } of stack) suspended.delete(dialog);
        if (!current()) {
            for (const { dismiss } of stack) dismiss();
        } else {
            for (const { dialog, dismiss, scroll, top } of stack.reverse()) {
                onProfileDismiss(dialog, dismiss);
                dialog.showModal();
                if (scroll) scroll.scrollTop = top;
            }
        }
    }
}

export function profileDetail(title, editor, writing = () => false) {
    const dialog = document.createElement("dialog");
    dialog.className = "fy-setup fy-privacy-screen";
    dialog.dataset.forYouSetup = "";
    dialog.setAttribute("aria-label", title);
    dialog.innerHTML = `<header class="fy-setup-bar fy-edit-bar">
        <button type="button" class="fy-setup-text-button" aria-label="Back">${ICONS.back}</button><h2>${esc(title)}</h2></header>
        <div class="fy-setup-scroll"><div class="fy-setup-body"></div></div>`;
    const close = () => dialog.close();
    editor?.addEventListener("close", close);
    onProfileDismiss(dialog, () => {
        editor?.removeEventListener("close", close);
        dialog.remove();
    });
    // A write belongs to this page. Wait for its outcome before allowing
    // another page for the same setting to open with an old value.
    dialog.addEventListener("cancel", event => { if (writing()) event.preventDefault(); });
    dialog.querySelector("header button").onclick = () => { if (!writing()) close(); };
    document.body.append(dialog);
    dialog.showModal();
    return dialog;
}
