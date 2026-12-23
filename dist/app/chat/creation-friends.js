// New Chat and the profile share one relationship graph. Resolve it once for
// the picker, and look up a username only on an explicit Add, never per row.
import { isGroupChatSummary } from "./models.js";
import { BLOCK_CHANGE_EVENT } from "../api.js";
import { COPY, rowPill, sameId } from "../friends/model.js";
import { pillMarkup } from "../friends/view.js";

export function personCard(person) {
    return {
        user_id: person.id, first_name: person.first, last_name: person.name.slice(person.first.length).trim(),
        username: person.username, profile_picture_url: person.avatar, school_name: person.school, grade: person.grade,
    };
}

// Use the same recipient rules for the daily-limit hint and actual send.
export function writablePairs(chats, owner) {
    const rooms = new Map();
    for (const chat of chats) {
        if (isGroupChatSummary(chat) || chat.membership_status !== "accepted" || !chat.id) continue;
        const others = (chat.member_previews || []).filter(member => !sameId(member.user_id, owner));
        if (others.length !== 1 || !others[0].user_id) continue;
        const id = String(others[0].user_id).toLowerCase();
        if (!rooms.has(id)) rooms.set(id, chat.has_viewer_blocked_member || chat.read_only || chat.friendship === "ended" || chat.people_request_messages_held
            ? null : chat.id);
    }
    return rooms;
}

export async function connectFriends(creation, friends, { current, isBlocked, ensureBlocks, render, renderSelection, showToast, openProfile, feedback }) {
    if (!friends?.enabled() || !current()) return;
    const { store } = friends;
    const { signal } = creation.controller;
    const [requests] = await Promise.all([store.loadRequests(), ensureBlocks({ feed: true })]);
    if (!current() || !requests?.can_add_people) return;
    await Promise.all([store.loadAddQuota(), store.loadAllFriends()]);
    if (!current()) return;

    const active = () => current() && !signal.aborted && creation.mode === "direct" && creation.step === "people";
    const refresh = () => { if (active()) render(); };

    // The picker's original block list has an explicit unblock flow. New
    // revocations, including a block from a held profile, must also remove
    // any pending recipient without disturbing the other choices.
    function removeRecipients(blocked) {
        const people = creation.people.filter(person => !blocked(person.id));
        if (people.length === creation.people.length) return refresh();
        creation.people = people;
        creation.selected = creation.selected.filter(id => !blocked(id));
        renderSelection();
    }

    let read = 0;
    async function syncBlocks() {
        const generation = ++read;
        // isBlocked fails closed while a shared read is pending. Never
        // mistake a failed refresh for the entire school being blocked.
        const ready = await ensureBlocks();
        if (!current() || generation !== read) return;
        if (!ready) return refresh();
        removeRecipients(id => !creation.blocked.has(id) && isBlocked(creation.owner, id));
    }

    function available(id) {
        const card = store.card(id);
        return active() && friends.enabled() && sameId(store.state.userId, creation.owner)
            && store.canAddPeople() && !creation.blocked.has(id) && !isBlocked(creation.owner, id)
            && !store.isForgotten(id) && !card?.blocked_by_viewer && !card?.notFound;
    }

    function profileRow(target) {
        const row = target.closest("[data-pick-person]");
        return row && openProfile && available(row.dataset.pickPerson) ? row : null;
    }

    async function showProfile(row) {
        if (!row.isConnected || !profileRow(row)) return;
        const ready = await ensureBlocks({ feed: true });
        if (!row.isConnected || !profileRow(row) || creation.working || document.hidden) return;
        if (!ready) return showToast("Couldn’t load the profile. Try again.");
        const person = creation.people.find(person => person.id === row.dataset.pickPerson);
        if (!person) return;
        feedback("selection");
        creation.profileOpen = true;
        return openProfile(personCard(person), { unavailableToast: true });
    }

    // NewChatSend.route: an accepted, writable pair can receive a message
    // without spending an add. Groups never spend one either.
    function quotaNotice(chats) {
        const message = store.addLimitMessage();
        if (!message || !store.state.friendsComplete || store.state.friendsError) return null;
        const needsAdd = new Set(creation.selected
            .filter(id => available(id) && store.relation(id) !== "added")
            .map(id => id.toLowerCase()));
        if (!needsAdd.size) return null;
        const rooms = writablePairs(chats, creation.owner);
        for (const id of needsAdd) if (!rooms.get(id)) return message;
        return null;
    }

    const { markup, act } = personActions({
        store, flows: friends.flows, signal, active, available, refresh, showToast,
        find: id => creation.people.find(row => row.id === id), working: () => creation.working,
        attribute: "data-create-friend", offerWave: friends.offerWave,
    });
    creation.friendActions = { markup, act, profileRow, showProfile, quotaNotice };
    window.addEventListener("valid:config-refreshed", refresh, { signal });
    window.addEventListener("valid:blocked-people-updated", syncBlocks, { signal });
    window.addEventListener(BLOCK_CHANGE_EVENT, ({ detail }) => {
        if (current() && detail?.blocked !== false && detail?.personId && sameId(detail.viewerId, creation.owner)) {
            removeRecipients(id => sameId(id, detail.personId));
        }
    }, { signal });
    store.events.addEventListener("change", ({ detail }) => {
        if (current() && detail?.personId && store.isForgotten(detail.personId)) {
            return removeRecipients(id => sameId(id, detail.personId));
        }
        refresh();
    }, { signal });
    await syncBlocks();
}

// Main Search uses the same inline controls without New Chat’s Wave prompt.
export function personActions({ store, flows, signal, active, available, refresh, showToast, find,
    working = () => false, attribute, offerWave }) {
    const pending = new Set();
    function action({ id, name }) {
        const { state } = store;
        if (!available(id) || state.requestsError || !state.requests?.outgoingKnown || !state.friendsComplete
            || state.friendsError || state.friends?.total !== store.friendItems().length) return null;
        return rowPill({
            name, relation: store.relation(id) || "none", canAdd: store.card(id)?.can_add !== false,
            isPublic: store.isPublic(id), addPaused: Boolean(store.addLimitMessage()),
        });
    }

    function markup(person) {
        return pillMarkup(action(person), {
            personId: person.id, act: attribute, busy: pending.has(person.id) || store.isBusy(person.id),
        });
    }

    async function act(id, kind) {
        const person = find(id);
        const accept = kind === "follow-back";
        const eligible = () => {
            const pill = action(person);
            return !working() && !document.hidden && !store.isBusy(id) && !pill?.disabled
                && pill?.kind === (accept ? "follow_back" : "follow");
        };
        if (!person || pending.has(id) || !eligible()) return;
        pending.add(id);
        refresh();
        try {
            if (!accept && person.username && !store.card(id)?.user_id) {
                const lookup = await store.lookup(person.username, { personId: id });
                if (!sameId(lookup?.user_id, id)) throw new Error();
                if (!eligible()) return;
            }
            const card = personCard(person);
            const options = { signal, current: eligible };
            const result = accept
                ? await flows.followBack(card, { ...options, confirmLabel: COPY.followBack })
                : await flows.follow(card, options);
            if (!active()) return;
            if (!accept && available(id) && store.relation(id) === "requested") offerWave?.(card, result);
            if (result.message) showToast(result.message);
        } catch {
            if (active()) showToast(COPY.requestNotSent);
        } finally {
            pending.delete(id);
            refresh();
        }
    }

    return { markup, act };
}
