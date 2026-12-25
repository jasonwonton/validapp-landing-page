// Several people picked to invite, on Contacts (./screen.js) or in another
// list (./pick-list.js), for one visit there. Valid texts two or more at once
// when it can (./valid-texts.js); otherwise, for one, and for those it couldn't
// text, Messages opens for one person after another (./picks.js).

import { COPY } from "./model.js";
import { createPicks } from "./picks.js";
import { inviteBarMarkup } from "./view.js";

/**
 * @param {object} options
 * @param {object} options.host app.js's side (contactsHost)
 * @param {object} options.validTexts createValidTexts() for this screen
 * @param {AbortSignal} options.signal the visit is over
 * @param {() => boolean} options.shown the list is still what the person sees
 * @param {() => object[]} options.rows who can be invited, in the list's order; `id` is the server's hash of their number
 * @param {(person: object, attempt: { current: () => boolean, signal: AbortSignal }) => Promise<{ opened: Promise<boolean> }>} options.text Messages to one person
 * @param {(people: object[]) => void} options.invited they were texted, or Messages opened for them
 * @param {() => void} options.changed
 */
export function createSeveral({ host, validTexts, signal, shown, rows, text, invited, changed }) {
    const signedIn = host.scope();
    const live = () => !signal.aborted && signedIn();
    // Valid couldn't text them, so they are texted from Messages.
    const notTexted = new Set();
    // Listed with a number in this tab already.
    const known = new Set();
    const picks = createPicks({
        canText: (id) => Boolean((host.apple || host.android) && host.numberOf(id)),
        text: (person, attempt) => text(person, { signal: attempt.signal, current: () => live() && shown() && attempt.current() }),
        invited: (person) => invited([person]),
        failed(error) {
            if (error?.name !== "AbortError") host.showToast(host.userMessage(error, "Couldn't create your invite link. Please try again."));
        },
        changed: () => { if (live()) changed(); },
    });
    signal.addEventListener("abort", () => picks.clear(), { once: true });

    async function invite() {
        const people = picks.waiting(rows()).filter(({ id }) => !notTexted.has(id));
        if (picks.inviting || picks.busy || !validTexts.covers(people.map(({ id }) => id))) return picks.next(rows());
        const answer = await validTexts.ask(people, signal);
        if (!answer || !signedIn()) return;
        if (answer === "messages") {
            // A browser opens Messages only for a tap: when this one is too long ago, the next does.
            if (live() && navigator.userActivation?.isActive !== false) void picks.next(rows());
            return;
        }
        for (const { id } of people) if (!answer.sent.has(id)) notTexted.add(id);
        if (answer.sent.size) invited(people.filter(({ id }) => answer.sent.has(id)));
        if (answer.morning && answer.sent.size) host.showToast(COPY.morning);
        if (!live()) return;
        picks.drop(answer.sent);
        void validTexts.read();
    }

    return {
        canText: picks.canText, has: picks.has, toggle: picks.toggle, stop: picks.stop, invite,
        /** Who is still picked. */
        waiting: () => picks.waiting(rows()),
        /** The button that invites them; "" while nobody is picked. */
        bar() {
            const waiting = picks.waiting(rows());
            return waiting.length ? inviteBarMarkup({ waiting, inviting: picks.inviting, busy: picks.busy, notTexted: waiting.filter(({ id }) => notTexted.has(id)).length }) : "";
        },
        /** Whether Valid may text them is read once somebody new to text is listed, so no tap waits. Answers whether there was. */
        readAhead(people) {
            const before = known.size;
            for (const { id } of people) if (picks.canText(id)) known.add(id);
            if (known.size === before) return false;
            void validTexts.read();
            return true;
        },
    };
}
