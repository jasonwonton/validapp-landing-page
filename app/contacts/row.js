// "Find your friends" in the Friends page's empty place (friends/view.js
// contactsSlotMarkup). The tap is app.js's [data-choose-friends].

import { uiIcon } from "../ui-icons-more.js";
import { ensureContactsStylesheet } from "./stylesheet.js";

export const ready = ensureContactsStylesheet;

/** Nothing goes in where Choose Friends can't open, so the empty place takes no room. */
export function fill(screen) {
    const slot = screen?.querySelector("[data-friends-contacts]");
    if (!slot || slot.firstElementChild || !document.documentElement.hasAttribute("data-contacts-offered")) return;
    slot.innerHTML = `<button class="friends-card contacts-find" type="button" data-choose-friends>
        <span class="contacts-face" aria-hidden="true">${uiIcon("person-2-fill")}</span>
        <span class="contacts-copy"><strong>Find your friends</strong><small>Choose from your contacts</small></span>${uiIcon("next")}
    </button>`;
}
