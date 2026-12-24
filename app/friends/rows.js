// Add beside anyone a list shows (six7 ios Views/People/PersonAddRow.swift,
// ViewModels/People/AddPeopleModel+Rows.swift): Classmates, Contacts, who
// viewed a Story, a Story's author, who reacted, and the people found after
// sign-up. A list leaves `<span class="add-slot" data-add-slot="{user id}"
// hidden></span>` in each row; this fills them and owns their taps, so the
// rows themselves never redraw.
//
// Those lists come from answers that don't say who is a friend, so the
// account's friends are read once for all of them (store.friendGraph) when
// one opens: never per person, never at start-up. Until it answers there is
// no button, so a friend never flashes Add.

import { userMessage } from "../user-message.js";
import { COPY, displayName, listFailureMessage, rowPill } from "./model.js";
import { noticesMarkup, pillMarkup } from "./view.js";

const attr = "data-add-act";

/**
 * @param {object} options
 * @param {Awaited<ReturnType<import("./index.js").createFriends>>} options.friends
 * @param {object} options.api says the username of someone a list shows without one
 * @param {HTMLElement} options.root the rows
 * @param {(id: string) => { person: object, isContact?: boolean } | null | undefined} options.find
 * @param {AbortSignal} options.signal the list closed
 * @param {() => boolean} options.current
 * @param {() => Promise<boolean> | boolean} options.loadBlocks false: no list, so nobody gets an Add
 * @param {(id: string) => boolean} options.blocked
 * @param {HTMLElement} options.noticesAfter what comes before "today's adds are used up" and why an Add didn't go
 * @param {boolean} [options.onMedia] over a Story: small, and gone (not grey) once today's adds are used up
 * @param {boolean} [options.showsFriends] false where a friend needs no word
 * @param {(asking: boolean) => void} [options.onAsking] from the tap until it is sent or cancelled
 * @param {() => void} [options.onChange] what a row offers changed (Story viewers: Add or the chat bubble)
 */
export function offerAdds({
    friends, api, root, find, signal, current, loadBlocks, blocked, noticesAfter, onMedia = false, showsFriends = true,
    onAsking = null, onChange = null,
}) {
    const { store, flows } = friends;
    const checking = new Set();
    const notices = document.createElement("div");
    notices.className = `add-notices${onMedia ? " on-media" : ""}`;
    notices.setAttribute("aria-live", "polite");
    noticesAfter.after(notices);
    let graph = null, unsure = new Set(), blocksKnown = false, error = null, saying = "", asking = 0;

    const live = () => !signal.aborted && current();
    const same = (id) => String(id).toLowerCase();

    async function read() {
        const [answer, ready] = await Promise.all([store.friendGraph(), loadBlocks(), friends.styled()]);
        if (!live()) return;
        // A failed read again later keeps what was known.
        graph = answer || graph;
        blocksKnown = ready !== false;
        unsure = new Set();
        fill();
    }

    /** What this session has heard wins over the read of everyone (rowRelation). */
    function relation(id) {
        const heard = store.relation(id);
        if (heard) return heard;
        if (!graph || unsure.has(same(id))) return null;
        if (graph.ids.has(String(id))) return "added";
        return graph.complete ? "none" : null;
    }

    /** The row's pill, or null while nothing says who they are to you. */
    function action(id) {
        if (!friends.enabled() || !blocksKnown || !store.canAddPeople()) return null;
        const known = relation(id);
        if (!known || known === "self") return null;
        const card = store.card(id), limited = Boolean(store.addLimitMessage());
        const unavailable = blocked(String(id)) || store.isForgotten(id) || card?.blocked_by_viewer === true || card?.can_add === false;
        if (onMedia && limited && known === "none" && !unavailable) return null;
        const pill = rowPill({
            relation: known, canAdd: !unavailable, isPublic: store.isPublic(id), showsFriendsLabel: showsFriends,
            addPaused: limited, name: displayName(find(id)?.person || {}),
        });
        return pill.kind === "none" ? null : pill;
    }

    function fill() {
        if (!live()) return;
        onChange?.();
        for (const slot of root.querySelectorAll("[data-add-slot]")) {
            const id = slot.dataset.addSlot;
            const markup = pillMarkup(action(id), { personId: id, act: attr, busy: checking.has(id) || store.isBusy(id), compact: onMedia });
            if ((slot.__drawn || "") === markup) continue;
            const focused = slot.contains(document.activeElement);
            slot.__drawn = markup;
            slot.innerHTML = markup;
            slot.hidden = !markup;
            // A keyboard stays on this row while its button is a spinner or a word.
            if (focused) {
                slot.tabIndex = -1;
                (slot.querySelector("button") || slot).focus({ preventScroll: true });
            }
        }
        const limit = onMedia ? null : store.addLimitMessage();
        const said = noticesMarkup({ limit, error: limit ? null : error });
        if (said === saying) return;
        saying = said;
        notices.innerHTML = said;
    }

    /**
     * Their card first, as their profile reads it, then "Do you know them?"
     * when it says so, then the request. Someone in the viewer's own contacts
     * is known already: nothing to read or ask.
     */
    async function tap(id) {
        const entry = find(id);
        const offers = (kind) => { const pill = action(id); return pill?.kind === kind && !pill.disabled; };
        const kind = offers("follow_back") ? "follow_back" : "follow";
        if (!entry || checking.has(id) || store.isBusy(id) || !offers(kind)) return;
        const { person, isContact = false } = entry;
        error = null;
        asking += 1;
        checking.add(id);
        onAsking?.(true);
        fill();
        try {
            if (kind === "follow" && !isContact) await store.readCard(person, async (userId) => (await api.getProfile(userId))?.username);
            checking.delete(id);
            fill();
            const options = { signal, current: () => live() && offers(kind) };
            if (!options.current()) return;
            const result = kind === "follow_back"
                ? await flows.followBack(person, { ...options, confirmLabel: COPY.addBack })
                : await flows.follow(person, { ...options, confirmLabel: COPY.add });
            error = listFailureMessage(result) || null;
        } catch (failure) {
            error = userMessage(failure, COPY.requestNotSent);
        } finally {
            checking.delete(id);
            asking -= 1;
            if (!asking) onAsking?.(false);
            fill();
        }
    }

    root.addEventListener("click", (event) => {
        const button = event.target.closest(`[${attr}]`);
        if (button && root.contains(button)) void tap(button.dataset.personId);
    }, { signal });
    notices.addEventListener("click", (event) => {
        if (!event.target.closest("[data-friends-action='dismiss-error']")) return;
        error = null;
        fill();
    }, { signal });
    signal.addEventListener("abort", () => notices.remove(), { once: true });
    store.events.addEventListener("change", ({ detail }) => {
        // Answered somewhere else: a friend now, or nobody. Nothing until that's read.
        if (detail?.answered?.length) {
            for (const id of detail.answered) unsure.add(same(id));
            void read();
        }
        fill();
    }, { signal });
    for (const change of ["valid:blocked-people-updated", "valid:config-refreshed"]) window.addEventListener(change, fill, { signal });
    void read();

    /** Why an Add beside these rows, but not one of theirs, didn't go; null once one did. */
    function say(message) {
        error = message || null;
        fill();
    }

    return { fill, action, say };
}
