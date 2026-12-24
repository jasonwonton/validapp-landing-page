// Block and Unblock, the same rows and words on every surface (iOS
// PersonSafetyActions / PersonSafetyCopy, FriendsCopy). Precached: the
// profile, chats, comments and Stories all confirm with it.

import { confirmSheet } from "../ui-dialogs.js";

/** When the report flows can't load (offline): chat's existing line, shared by every entry point. */
export const SAFETY_FLOWS_UNAVAILABLE = "Reporting is unavailable offline. Try again.";

export const PERSON_SAFETY_COPY = Object.freeze({
    report: "Report",
    block: "Block",
    unblock: "Unblock",
    // No name: iOS's "Block this person?" (PersonSafetyCopy.blockHiddenTitle).
    blockTitle: (firstName) => (firstName ? `Block ${firstName}?` : "Block this person?"),
    blockMessage: "They won't be able to message you or see your Story. They won't be told. You both stay in any groups you share.",
    // A sender whose name is hidden (a poll's or Play's).
    blockHiddenTitle: "Block this person?",
    blockHiddenSenderMessage: "You won't see their questions anymore. They won't be told.",
    // No name: "Unblock them?", as iOS BlockedUsersView (`.unblock(name: name.isEmpty ? "them" : name)`).
    unblockTitle: (firstName) => `Unblock ${firstName || "them"}?`,
    unblockMessage: "They can find and message you again, based on your privacy settings. They won’t be told.",
    unblockSenderTitle: "Unblock this sender?",
    unblockSenderMessage: "Their polls can show up for you again.",
    // Ask Me's hidden asker (block without a report).
    stopAskerAction: "Stop questions from this asker",
    stopAskerTitle: "Stop questions from this asker?",
    stopAskerMessage: "This hidden Valid member won't be able to send you more Ask Me questions. This does not report them.",
    stopAskerConfirm: "Block hidden asker",
    removeFromInbox: "Remove from inbox",
    blockSender: "Block the sender",
});

/** "Block {first}?" with what blocking does; true when confirmed. */
export function confirmBlock(firstName, { signal } = {}) {
    return confirmSheet({ signal,
        title: PERSON_SAFETY_COPY.blockTitle(firstName), message: PERSON_SAFETY_COPY.blockMessage,
        confirmLabel: PERSON_SAFETY_COPY.block, destructive: true,
    });
}

/** "Block this person?" for a sender whose name is hidden. */
export function confirmBlockHiddenSender() {
    return confirmSheet({
        title: PERSON_SAFETY_COPY.blockHiddenTitle, message: PERSON_SAFETY_COPY.blockHiddenSenderMessage,
        confirmLabel: PERSON_SAFETY_COPY.block, destructive: true,
    });
}

/** "Unblock {first}?" (or the anonymous poll sender's); Unblock is not red. */
export function confirmUnblock({ firstName, anonymousSender = false, className = "" } = {}) {
    return confirmSheet({
        className,
        title: anonymousSender ? PERSON_SAFETY_COPY.unblockSenderTitle : PERSON_SAFETY_COPY.unblockTitle(firstName),
        message: anonymousSender ? PERSON_SAFETY_COPY.unblockSenderMessage : PERSON_SAFETY_COPY.unblockMessage,
        confirmLabel: PERSON_SAFETY_COPY.unblock,
    });
}
