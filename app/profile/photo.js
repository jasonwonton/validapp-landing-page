// EnlargedProfilePictureView: a main profile's photo full screen, the same
// picture its header shows. A tap, Close or Back closes it.
import { uiIcon } from "../ui-icons-more.js";

export function enlargePhoto(button) {
    const picture = button.querySelector("img");
    const dialog = document.createElement("dialog");
    dialog.className = "profile-photo-viewer";
    dialog.setAttribute("aria-label", button.getAttribute("aria-label"));
    dialog.innerHTML = `<button type="button" aria-label="Close">${uiIcon("close")}</button>`;
    if (picture) {
        const image = Object.assign(new Image(), { decoding: "async", alt: button.getAttribute("aria-label"), src: picture.currentSrc || picture.src });
        dialog.append(image);
    } else dialog.append(Object.assign(document.createElement("p"), { textContent: "No profile picture" }));
    dialog.addEventListener("click", () => dialog.close());
    dialog.addEventListener("close", () => { dialog.remove(); button.focus({ preventScroll: true }); });
    document.body.append(dialog);
    dialog.showModal();
}
