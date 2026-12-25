// Several invites from Contacts' "Not on Valid" (iOS ContactInvitesModel): tap
// everyone, then Messages opens for one person after another, each with their
// own link. Never two people in one message: that is a group chat, and a link
// counts one join. A browser opens Messages only from a tap, so the next
// person waits for one. No DOM here.

const OPENING_MS = 1500;

/**
 * @param {object} options
 * @param {(id: string) => boolean} options.canText this tab has their number, and the device has Messages
 * @param {(person: object, attempt: { current: () => boolean, signal: AbortSignal }) => Promise<{ opened: Promise<boolean> }>} options.text
 * @param {(person: object) => void} options.invited Messages opened for them
 * @param {(error: Error) => void} options.failed no link was made
 * @param {() => void} options.changed
 */
export function createPicks({ canText, text, invited, failed, changed }) {
    const picked = new Set();
    let attempt = null, busy = false, inviting = false;

    /** Who is left, in the list's order. Somebody who joined, or left the list, is no longer picked. */
    function waiting(rows) {
        const left = rows.filter(({ id }) => picked.has(id) && canText(id));
        picked.clear();
        for (const { id } of left) picked.add(id);
        if (!left.length) inviting = false;
        return left;
    }

    function stop() {
        attempt?.abort();
        attempt = null;
        busy = inviting = false;
    }

    return {
        canText, waiting,
        has: (id) => picked.has(id),
        /** The next person is ready: one of them has been to Messages already. */
        get inviting() { return inviting; },
        /** Their link is being made, or Messages is opening. */
        get busy() { return busy; },
        toggle(id) {
            if (!picked.delete(id) && canText(id)) picked.add(id);
            changed();
        },
        async next(rows) {
            const [person] = waiting(rows);
            if (!person || busy) return;
            // A tap that never got to Messages is over: only this one may count.
            attempt?.abort();
            const own = attempt = new AbortController();
            const mine = () => attempt === own;
            const settle = () => { if (mine()) { busy = false; changed(); } };
            let slow;
            busy = true;
            changed();
            try {
                const { opened } = await text(person, { signal: own.signal, current: () => mine() && picked.has(person.id) });
                // A second tap right behind this one would open Messages twice. Past this it didn't open: try again.
                slow = setTimeout(settle, OPENING_MS);
                if (await opened && mine()) {
                    picked.delete(person.id);
                    inviting = true;
                    invited(person);
                }
            } catch (error) {
                if (mine()) failed(error);
            }
            clearTimeout(slow);
            settle();
        },
        /** Valid texted them. */
        drop(ids) {
            for (const id of ids) picked.delete(id);
            changed();
        },
        /** Whoever is left stays picked. */
        stop() { stop(); changed(); },
        clear() { stop(); picked.clear(); },
    };
}
