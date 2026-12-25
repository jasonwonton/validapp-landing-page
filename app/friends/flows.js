// Friends and Add: the taps every surface shares, with the iOS confirmations
// and safety checks in front of them (PeopleSafetyChecks, FollowersCopy,
// MyFollowsCopy, PersonSafetyActions). Each resolves { ok, message } so the
// surface that was tapped says what went wrong, in its own place.

import { confirmSheet } from "../ui-dialogs.js";
import { PERSON_SAFETY_COPY, confirmBlock } from "../safety/person-safety.js";
import {
    COPY, acceptCheckMessage, addCheckMessage, checkTitle, displayName, firstName, handle, sameId, warningLines,
} from "./model.js";

/**
 * @param {object} options
 * @param {ReturnType<import("./store.js").createFriendsStore>} options.store
 * @param {() => object} options.getAPI
 * @param {() => string|null} options.getUserId
 * @param {() => Promise<object|null>} options.safety app.js's safetyFlows (null when it can't load)
 * @param {(personId: string) => void} [options.onBlocked] app.js's own lists (Play, the directory)
 * @param {() => object|null} options.getConfig
 * @param {(error: unknown, fallback: string) => string} options.userMessage
 */
export function createFlows({ store, getAPI, getUserId, safety, getConfig, userMessage, onBlocked = null }) {
    /**
     * Follow / Add, asking "Do you know {name}?" first when the card says so.
     * `source`: "link" | "qr" only on the profile an add link opened.
     */
    async function follow(person, { confirmLabel = COPY.follow, source = null, signal, current = () => true } = {}) {
        if (store.asksBefore(person)) {
            const first = firstName(person);
            const yes = await confirmSheet({ signal, title: checkTitle(first), message: addCheckMessage(first), confirmLabel, cancelLabel: COPY.cancel });
            if (!yes) return { ok: false, cancelled: true };
        }
        if (!current()) return { ok: false, cancelled: true };
        return store.add(person, { source });
    }

    function requestCard(person) {
        // Their request card when it is listed, else the lookup card's own
        // flags: the warning never depends on the list (AddPeopleModel+Safety.swift:8-21).
        const listed = store.incoming().find((item) => sameId(item.user_id, person.user_id));
        const looked = store.card(person.user_id);
        const usable = looked && !looked.notFound && !looked.failed && sameId(looked.user_id, person.user_id) ? looked : null;
        return listed || (usable ? {
            ...person,
            connection: usable.connection ?? person.connection ?? null,
            requester_is_adult: usable.requester_is_adult === true || person.requester_is_adult === true,
            requester_is_college: usable.requester_is_college === true || person.requester_is_college === true,
        } : person);
    }

    /** Follow back / Add back, asking first when their request carries a warning. */
    async function followBack(person, { confirmLabel = COPY.addBack, signal, current = () => true } = {}) {
        const card = requestCard(person);
        const lines = warningLines(card);
        if (lines.length) {
            const yes = await confirmSheet({ signal, title: checkTitle(firstName(card)), message: acceptCheckMessage(lines), confirmLabel, cancelLabel: COPY.cancel });
            if (!yes) return { ok: false, cancelled: true };
        }
        if (!current()) return { ok: false, cancelled: true };
        return store.accept(card);
    }

    /** Remove on an add waiting on the viewer: "Remove {name}?" (FollowersCopy). */
    async function removeRequest(person) {
        const yes = await confirmSheet({
            title: COPY.removeRequestTitle(displayName(person)), message: COPY.removeRequestMessage,
            confirmLabel: COPY.remove, cancelLabel: COPY.cancel, destructive: true,
        });
        if (!yes) return { ok: false, cancelled: true };
        return store.ignore(person);
    }

    /** Requested, tapped: "Cancel your request to {name}?" (MyFollowsCopy). */
    async function cancelRequest(person) {
        const yes = await confirmSheet({
            title: COPY.cancelTitle(displayName(person)), message: COPY.cancelMessage,
            confirmLabel: COPY.cancelRequest, cancelLabel: COPY.cancel,
        });
        if (!yes) return { ok: false, cancelled: true };
        return store.cancel(person);
    }

    /** Following (a public account), tapped: "Unfollow {@handle}?" (ProfileFollowCopy). */
    async function unfollow(person) {
        const yes = await confirmSheet({
            title: COPY.unfollowTitle(handle(person) || displayName(person)), message: COPY.unfollowMessage,
            confirmLabel: COPY.unfollow, cancelLabel: COPY.cancel,
        });
        if (!yes) return { ok: false, cancelled: true };
        return store.cancel(person);
    }

    /**
     * Unfriend. `name` is what the title says (the profile says the first
     * name; the lists say the whole name). `via` picks the route; `signal`
     * takes the question away (the call it was asked in has ended).
     */
    async function unfriend(person, { name = displayName(person), via = "friends", signal } = {}) {
        const yes = await confirmSheet({
            signal, title: COPY.unfriendTitle(name), message: COPY.unfriendMessage,
            confirmLabel: COPY.removeFriend, cancelLabel: COPY.cancel, destructive: true,
        });
        if (!yes) return { ok: false, cancelled: true };
        return store.unfriend(person, { via });
    }

    /**
     * The shared person sheet (PersonSafetyActions): Remove friend (friends only), Report, Block.
     * `extras`: the surface's own rows, above them (PersonActionsRequest.extras); one picked, or a
     * report or block that went through, is the result's `choice`.
     */
    async function personMenu(person, { extras = [] } = {}) {
        const userId = getUserId();
        if (!userId) return { ok: false };
        const api = getAPI(), revision = api.sessionRevision;
        const current = () => userId === getUserId() && api === getAPI() && revision === api.sessionRevision;
        const cancelled = { ok: false, cancelled: true };
        // app.js's safetyFlows(): null (after its offline toast) when the module can't load.
        const safetyModule = await safety();
        if (!safetyModule || !current()) return cancelled;
        const { actionSheet, reportPerson } = safetyModule;
        const isFriend = store.relation(person.user_id) === "added";
        const shared = [
            ...(isFriend ? [{ value: "unfriend", label: COPY.removeFriend, icon: "person-minus" }] : []),
            { value: "report", label: PERSON_SAFETY_COPY.report, icon: "flag" },
            { value: "block", label: PERSON_SAFETY_COPY.block, icon: "block", destructive: true },
        ];
        if (extras.length) shared[0].divider = true;
        const choice = await actionSheet({ title: displayName(person), actions: [...extras, ...shared] });
        if (!current()) return cancelled;
        if (extras.some(({ value }) => value === choice)) return { ok: true, choice };
        if (choice === "unfriend") {
            const result = await unfriend(person);
            if (!result.cancelled && current()) globalThis.ValidPreferences?.haptic?.(result.ok ? "success" : "error");
            return result;
        }
        if (choice === "report") {
            // Report {first}: the server blocks them too, so they leave every list.
            const sent = await reportPerson({
                api, viewerId: userId, reportedUserId: person.user_id, firstName: firstName(person),
                photosEnabled: getConfig?.()?.enable_report_photos === true, userMessage,
            });
            if (!current()) return cancelled;
            if (sent) { globalThis.ValidPreferences?.haptic?.("success"); store.forget(person.user_id); onBlocked?.(person.user_id); }
            return { ok: Boolean(sent), choice };
        }
        if (choice === "block") {
            if (!await confirmBlock(firstName(person)) || !current()) return cancelled;
            try {
                await api.blockUser(userId, person.user_id);
                if (!current()) return cancelled;
                globalThis.ValidPreferences?.haptic?.("success");
                store.forget(person.user_id);
                onBlocked?.(person.user_id);
                return { ok: true, choice };
            } catch (error) {
                if (!current()) return cancelled;
                globalThis.ValidPreferences?.haptic?.("error");
                return { ok: false, message: userMessage(error, "Could not block this profile.") };
            }
        }
        return cancelled;
    }

    /** A friend's Chat: their room from the card, else the 1:1 opened now (created_from "friends"). */
    async function chatRoom(person) {
        const known = store.chatId(person.user_id);
        if (known) return { ok: true, chatId: known };
        const userId = getUserId();
        try {
            const chat = await getAPI().createChat(userId, [person.user_id], null, crypto.randomUUID(), "friends");
            const chatId = chat?.chat?.id || chat?.id;
            if (!chatId) throw new Error("No chat.");
            return { ok: true, chatId };
        } catch (error) {
            return { ok: false, message: userMessage(error, COPY.chatFailed) };
        }
    }

    return { requestCard, follow, followBack, removeRequest, cancelRequest, unfollow, unfriend, personMenu, chatRoom };
}
