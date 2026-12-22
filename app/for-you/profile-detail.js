import { ICONS, esc } from "./view.js";

export function profileDetail(title, editor, writing = () => false) {
    const dialog = document.createElement("dialog");
    dialog.className = "fy-setup fy-privacy-screen";
    dialog.dataset.forYouSetup = "";
    dialog.setAttribute("aria-label", title);
    dialog.innerHTML = `<header class="fy-setup-bar fy-edit-bar">
        <button type="button" class="fy-setup-text-button" aria-label="Back">${ICONS.back}</button><h2>${esc(title)}</h2></header>
        <div class="fy-setup-scroll"><div class="fy-setup-body"></div></div>`;
    const close = () => dialog.close();
    editor?.addEventListener("close", close, { once: true });
    dialog.addEventListener("close", () => {
        editor?.removeEventListener("close", close);
        dialog.remove();
    }, { once: true });
    // A write belongs to this page. Wait for its outcome before allowing
    // another page for the same setting to open with an old value.
    dialog.addEventListener("cancel", event => { if (writing()) event.preventDefault(); });
    dialog.querySelector("header button").onclick = () => { if (!writing()) close(); };
    document.body.append(dialog);
    dialog.showModal();
    return dialog;
}
