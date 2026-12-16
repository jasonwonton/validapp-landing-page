// Friends and Add: the taps every surface shares, with the iOS confirmations
// and safety checks in front of them (PeopleSafetyChecks, FollowersCopy,
// MyFollowsCopy, PersonSafetyActions). Each resolves { ok, message } so the
// surface that was tapped says what went wrong, in its own place.

import { confirmSheet } from "../ui-dialogs.js";
import { PERSON_SAFETY_COPY, confirmBlock } from "../safety/person-safety.js";
import {
    COPY, acceptCheckMessage, addCheckMessage, checkTitle, displayName, firstName, handle, warningLines,
} from "./model.js";

/**
 * @param {object} options
 * @param {ReturnType<import("./store.js").createFriendsStore>} options.store
 * @param {() => object} options.getAPI
 * @param {() => string|null} options.getUserId
 * @param {() => Promise<object>} options.safety the app's lazy safety/index.js
 * @param {() => object|null} options.getConfig
 * @param {(error: unknown, fallback: string) => string} options.userMessage
 */
export function createFlows({ store, getAPI, getUserId, safety, getConfig, userMessage }) {
    /** Follow / Add, asking "Do you know {name}?" first when the card says so. */
    async function follow(person, { confirmLabel = COPY.follow } = {}) {
        if (store.asksBefore(person)) {
            const first = firstName(person);
            const yes = await confirmSheet({ title: checkTitle(first), message: addCheckMessage(first), confirmLabel, cancelLabel: COPY.cancel });
            if (!yes) return { ok: false, cancelled: true };
        }
        return store.add(person);
    }

    /** Follow back / Add back, asking first when their request carries a warning. */
    async function followBack(person, { confirmLabel = COPY.followBack } = {}) {
        const card = store.incoming().find((item) => String(item.user_id) === String(person.user_id)) || person;
        const lines = warningLines(card);
        if (lines.length) {
            const yes = await confirmSheet({ title: checkTitle(firstName(card)), message: acceptCheckMessage(lines), confirmLabel, cancelLabel: COPY.cancel });
            if (!yes) return { ok: false, cancelled: true };
        }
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
     * name; the lists say the whole name). `via` picks the route.
     */
    async function unfriend(person, { name = displayName(person), via = "friends" } = {}) {
        const yes = await confirmSheet({
            title: COPY.unfriendTitle(name), message: COPY.unfriendMessage,
            confirmLabel: COPY.removeFriend, cancelLabel: COPY.cancel, destructive: true,
        });
        if (!yes) return { ok: false, cancelled: true };
        return store.unfriend(person, { via });
    }

    /** The shared person sheet (PersonSafetyActions): Remove friend (friends only), Report, Block. */
    async function personMenu(person) {
        const userId = getUserId();
        if (!userId) return { ok: false };
        const { actionSheet, reportPerson } = await safety();
        const isFriend = store.relation(person.user_id) === "added";
        const choice = await actionSheet({
            title: displayName(person),
            actions: [
                ...(isFriend ? [{ value: "unfriend", label: COPY.removeFriend }] : []),
                { value: "report", label: PERSON_SAFETY_COPY.report, icon: "flag" },
                { value: "block", label: PERSON_SAFETY_COPY.block, icon: "block", destructive: true },
            ],
        });
        if (choice === "unfriend") return unfriend(person);
        if (choice === "report") {
            // Report {first}: the server blocks them too, so they leave every list.
            const sent = await reportPerson({
                api: getAPI(), viewerId: userId, reportedUserId: person.user_id, firstName: firstName(person),
                photosEnabled: getConfig?.()?.enable_report_photos === true, userMessage,
            });
            if (sent) store.forget(person.user_id);
            return { ok: Boolean(sent) };
        }
        if (choice === "block") {
            if (!await confirmBlock(firstName(person))) return { ok: false, cancelled: true };
            try {
                await getAPI().blockUser(userId, person.user_id);
                store.forget(person.user_id);
                return { ok: true };
            } catch (error) {
                return { ok: false, message: userMessage(error, "Could not block this profile.") };
            }
        }
        return { ok: false, cancelled: true };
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

    return { follow, followBack, removeRequest, cancelRequest, unfollow, unfriend, personMenu, chatRoom };
}
