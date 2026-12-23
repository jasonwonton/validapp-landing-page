import { chatRealtime } from "../chat/realtime.js";

// Reuse the account's single event stream. It carries IDs and sequences
// only. Re-read authoritative rows after a burst or a reconnect.
export function listen({ host, actor, valid }, receive, onActivity) {
    const stream = chatRealtime({ api: host.getAPI(), getUser: () => host.getAPI()?.user });
    const unsubscribe = stream.subscribe(event => {
        if (!valid()) return;
        if (event.type === "activity_changed") return onActivity?.(event);
        if (["ready", "resync"].includes(event.type)) {
            // The stream has no replay. Coalesce missed Activity with live updates.
            onActivity?.({ type: "activity_changed" });
            if (!document.hidden) receive(event);
            return;
        }
        if (!document.hidden && event.identity_id === actor && event.for_you_chat_id && event.type?.startsWith("for_you_chat_")) receive(event);
    });
    stream.start();
    return unsubscribe;
}
