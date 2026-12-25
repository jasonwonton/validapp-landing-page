// The inbox and the open room use the same confirmations and identity-scoped
// writes. Only the menu in the inbox can explicitly read an entire thread.
import { actionSheet, ensureSafetyStylesheet, reportChat } from "../safety/index.js";
import { confirmSheet } from "../ui-dialogs.js";

const throughNewest = 2147483647; // ForYouChatInboxModel.throughNewest, bounded by the server.
const received = room => room.state === "request_received";

export function rowActions(room, fromInbox = true) {
    const choices = received(room)
        ? [...(room.can_send ? [{ value:"accept", label:"Accept", icon:"accept" }] : []),
            { value:"decline", label:"Decline", icon:"dismiss", destructive:true }]
        : [fromInbox && room.unread_count > 0 ? { value:"read", label:"Mark as read", icon:"read" } : { value:"unread", label:"Mark as unread", icon:"unread" }];
    return [...choices,
        { value:"mute", label:room.muted ? "Unmute" : "Mute", icon:room.muted ? "unmute" : "mute" },
        { value:"report", label:"Report", icon:"flag" },
        { value:"block", label:"Block", icon:"block", destructive:true },
        { value:"delete", label:"Delete chat", icon:"trash", destructive:true }];
}

export async function updateRoom({ actor, valid, write, block }, room, name, fromInbox) {
    if (!valid() || room.identity_id !== actor) return;
    if (!rowActions(room, fromInbox).some(item => item.value === name)) return;
    const path = "/" + encodeURIComponent(room.id);
    const read = () => write(path + "/read", { through_sequence:throughNewest });
    let updated;
    switch (name) {
    case "read":
        await read();
        updated = { ...room, unread_count:0 };
        break;
    case "unread":
        updated = await write(path + "/unread", {}, "PUT");
        break;
    case "mute":
        updated = await write(path + "/notifications", { muted:!room.muted }, "PUT");
        break;
    case "accept":
        await write(path + "/accept");
        // An accepted room stays accepted even if the separate read marker
        // fails. An open room instead reads through its visible messages.
        if (fromInbox && valid()) await read().catch(() => {});
        break;
    case "decline": await write(path + "/decline"); break;
    case "block": await block(room); break;
    case "delete": await write(path + "/for-me", {}, "DELETE"); break;
    default: return;
    }
    if (!valid()) return;
    if (["mute", "unread"].includes(name) && (updated?.id !== room.id || updated.identity_id !== actor ||
        updated.peer_identity_id !== room.peer_identity_id)) throw new Error("Stale chat");
    return { name, updated };
}

export function chatActions(context) {
    const { actor, valid, write } = context;
    const className = "fy-dm-action-sheet";
    let reporting = false;
    const current = room => valid() && room.identity_id === actor;
    async function run(room, name, { fromInbox = false, messageId } = {}) {
        if (!name || !current(room)) return;
        const handle = "@" + room.peer_username;
        const prompts = {
            block: ["Block " + handle + "?", "This hides all their profiles and ends your follows.", "Block"],
            decline: ["Decline " + handle + "’s request?", "They won’t be told. The request leaves your Requests.", "Decline"],
            delete: ["Delete this chat?", "It leaves your inbox and its messages are deleted for you. " + handle +
                " keeps their copy and can still message you. To stop that, block them.", "Delete"],
        };
        if (name === "report") {
            await ensureSafetyStylesheet();
            if (!current(room)) return;
            reporting = true;
            try {
                const sent = await reportChat({ chatName:handle, submit:(reason, { category }) =>
                    write("/" + encodeURIComponent(room.id) + "/report", { reason, category, ...(messageId && { message_id:messageId }) }) });
                if (!sent || !current(room)) return;
            } finally { reporting = false; }
            prompts.block = ["Thanks for telling us", "Valid will review your report. Want to block " + handle +
                " too? They won’t be told. You’ll stop seeing each other’s posts and this chat closes.", "Block"];
            name = "block";
        }
        if (prompts[name]) {
            const [title, message, confirmLabel] = prompts[name];
            if (!await confirmSheet({ title, message, confirmLabel, destructive:true, className })) return;
        }
        return updateRoom(context, room, name, fromInbox);
    }
    async function menu(room) {
        await ensureSafetyStylesheet();
        if (!current(room)) return;
        const name = await actionSheet({ title:"@" + room.peer_username, actions:rowActions(room), className });
        return run(room, name, { fromInbox:true });
    }
    function close() {
        document.querySelector("dialog.fy-dm-action-sheet[open]")?.close();
        if (reporting) document.querySelector("dialog.report-flow[open]")?.close();
    }
    return { menu, run, close };
}
