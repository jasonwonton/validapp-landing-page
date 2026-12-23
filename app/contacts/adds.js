// The Add button on a friend's row here: New Chat's own (chat/creation-friends.js
// personActions), so the daily limit, blocks, requests both ways, the
// "Do you know…?" check and a parent's switch are one set of rules.

import { personActions } from "../chat/creation-friends.js";
import { rowPill } from "../friends/model.js";
import { pillMarkup } from "../friends/view.js";
import { ensureFriendsStylesheet } from "./stylesheet.js";

/**
 * @param {object} host contacts/index.js's host
 * @param {{ signal: AbortSignal, current: () => boolean, find: (id: string) => object, refresh: () => void, attribute?: string }} place
 * @returns {Promise<{ markup: (friend: object) => string, act: (id: string, kind: string) => void } | null>}
 */
export async function connectAdds(host, { signal, current, find, refresh, attribute = "data-contacts-add" }) {
    const friends = await host.friends();
    if (!friends?.enabled() || !current()) return null;
    const { store } = friends;
    // Without a block list nobody gets an Add.
    const [requests, blocksKnown] = await Promise.all([store.loadRequests(), host.loadBlocks(), ensureFriendsStylesheet()]);
    if (!current() || !requests?.can_add_people || !blocksKnown) return null;
    await Promise.all([store.loadAddQuota(), store.loadAllFriends()]);
    if (!current()) return null;
    const active = () => current() && !signal.aborted && friends.enabled();
    const available = (id) => {
        const card = store.card(id);
        return active() && store.canAddPeople() && !host.blockedIds().includes(String(id)) && !store.isForgotten(id) && !card?.blocked_by_viewer && !card?.notFound;
    };
    const { markup, act } = personActions({
        store, flows: friends.flows, signal, active, available, refresh, find, showToast: host.showToast, attribute,
    });
    store.events.addEventListener("change", refresh, { signal });
    window.addEventListener("valid:blocked-people-updated", refresh, { signal });
    return {
        act,
        // Someone already a friend says so here; New Chat leaves it out.
        markup: (friend) => (store.relation(friend.id) === "added"
            ? pillMarkup(rowPill({ relation: "added", showsFriendsLabel: true }), { personId: friend.id, act: attribute })
            : markup(friend)),
    };
}
