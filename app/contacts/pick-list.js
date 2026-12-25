// Picking several people in a list of Invite rows on another screen (app.js
// playInviteRowMarkup). Each row has its own Invite, for one person at a tap;
// whoever this tab has a number for can be picked as well, and the button for
// everybody picked is at the bottom, as on Contacts (./several.js). While
// somebody is picked it takes the place of the rows' own (styles.css), which
// only those who can't be picked keep.

import { uiIcon } from "../ui-icons-more.js";
import { inviteByText } from "./invite.js";
import { createSeveral } from "./several.js";
import { escapeHTML } from "./view.js";

/** How a row shows it can be picked, and is. That look is only here and in styles.css ("Picking in another list"). */
const pickMarkup = ({ id, name }) => `<button class="contacts-list-pick" type="button" role="checkbox" aria-label="${escapeHTML(name)}" data-contacts-pick="${escapeHTML(id)}"><span class="contacts-mark" aria-hidden="true">${uiIcon("check")}</span></button>`;

/**
 * @param {object} options
 * @param {HTMLElement} options.root holds the rows, and stays while they are drawn again
 * @param {() => HTMLElement} options.place where the button goes, at the end
 * @param {AbortSignal} options.signal the list has closed
 * @param {() => boolean} options.shown
 * @param {() => object[]} options.rows who isn't invited yet, in order: `id` (data-play-invite-row in lower case) and `name`
 * @param {(person: object) => string} options.surface
 * @param {boolean} [options.godMode] the link that counts toward God Mode
 * @param {(people: object[]) => void} options.invited
 */
export function createPickList({ host, validTexts, root, place, signal, shown, rows, surface, godMode = false, invited }) {
    const several = createSeveral({
        host, validTexts, signal, shown, rows, invited, changed: draw,
        text: (person, attempt) => inviteByText(host, { ...attempt, phone: host.numberOf(person.id), surface: surface(person), godMode }),
    });

    function draw() {
        const people = new Map(rows().filter(({ id }) => several.canText(id)).map((person) => [person.id, person]));
        for (const row of root.querySelectorAll("[data-play-invite-row]")) {
            const person = people.get(row.dataset.playInviteRow.toLowerCase());
            let pick = row.querySelector("[data-contacts-pick]");
            if (!person) pick?.remove();
            else if (!pick) {
                row.insertAdjacentHTML("afterbegin", pickMarkup(person));
                pick = row.firstElementChild;
            }
            if (person) pick.setAttribute("aria-checked", String(several.has(person.id)));
        }
        // An Invite that goes away hands the focus to its row's circle.
        const focused = document.activeElement?.closest("[data-play-invite-contact]");
        if (root.contains(focused) && several.waiting().length) focused.parentElement.querySelector("[data-contacts-pick]")?.focus({ preventScroll: true });
        drawBar();
        several.readAhead([...people.values()]);
    }

    function drawBar() {
        let bar = root.querySelector("[data-contacts-bar]");
        if (!bar) {
            bar = Object.assign(document.createElement("footer"), { className: "contacts-bar" });
            bar.dataset.contactsBar = "";
            place().append(bar);
        }
        const markup = several.bar();
        bar.hidden = !markup;
        if (bar.drawn === markup) return;
        bar.drawn = markup;
        const focused = bar.contains(document.activeElement);
        bar.innerHTML = markup;
        // Its buttons take each other's place; without any, the list's first has the focus.
        if (focused) (bar.querySelector(".primary-button") || root.querySelector("button"))?.focus({ preventScroll: true });
    }

    root.addEventListener("click", (event) => {
        const pick = event.target.closest("[data-contacts-pick]");
        if (pick) return several.toggle(pick.dataset.contactsPick);
        const action = event.target.closest("[data-contacts-action]")?.dataset.contactsAction;
        if (action === "invite-picked") void several.invite();
        else if (action === "stop-inviting") several.stop();
    }, { signal });
    draw();
    return { draw, waiting: several.waiting };
}
