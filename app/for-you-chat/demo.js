// The localhost For You DemoAPI only. Simulate a lost acknowledgement after
// saving a message, so retry tests catch duplicate writes.
export function createChatDemo(people, params, error) {
    const threads = new Map();
    let lost = params.get("fymsg") === "lost";
    return (url, method, body, actor) => {
        if (url.pathname.endsWith("/for-you-messaging-pause")) return { paused: false };
        const query = url.searchParams;
        if (url.pathname.endsWith("/for-you-profiles/search")) {
            const prefix = query.get("q").toLowerCase();
            const profiles = people.filter(p => p.username.startsWith(prefix)).slice(0, Number(query.get("limit")));
            return { profiles };
        }
        if (!actor || (body?.identity_id ?? query.get("identity_id")) !== actor) throw error(403, {});
        const [, id, action, messageId, sub] = url.pathname.split("/for-you-chats")[1].split("/");
        if (!threads.has(actor)) {
            threads.set(actor, people.slice(0, 4).map((peer, i) => {
                const room = { identity_id: actor, id: "room-" + i, peer_username: peer.username, peer_identity_id: peer.id,
                    peer_avatar_url: `/tests/fixtures/for-you/photo${i + 1}.jpg`, state: i === 0 ? "request_received" : "open",
                    unread_count: i === 0 ? 1 : 0, can_send: i !== 2, opener_early_messages: 3, opener_warning_scopes: ["any", "request"] };
                const messages = ["Look at this", "Want to draw together?", "Loved your latest sketch!"].map((text, index) =>
                    ({ id: String(index + 1), sequence: index + 1, body: text, sender_identity_id: peer.id,
                        created_at: new Date(Date.now() - (3 - index) * 60_000).toISOString() }));
                if (i === 1) messages.splice(1, 1, { ...messages[1], notice: "solicitation", notice_kind: "unsafe", body: "Hidden fixture" });
                return { room, messages, sent: new Map() };
            }));
        }
        const data = threads.get(actor);
        if (!id && method === "GET") {
            const requests = data.filter(t => t.room.state === "request_received");
            const rows = query.get("folder") === "requests" ? requests : data.filter(t => !requests.includes(t));
            const offset = Number(query.get("cursor"));
            return { chats: rows.slice(offset, offset + 2).map(({ room, messages }) => ({ ...room, last_message: messages.at(-1)?.body })),
                next_cursor: offset + 2 < rows.length ? "2" : null, requests: { count: requests.length, unread: requests.filter(t => t.room.unread_count > 0).length } };
        }
        const thread = data.find(t => id ? t.room.id === id : t.room.peer_identity_id === body?.peer_identity_id);
        if (!thread) throw error(404, { code: "chat_unavailable" });
        const { room, messages, sent } = thread;
        if (action === "messages") {
            if (method === "GET") {
                const rows = messages.filter(m => !query.has("before") || m.sequence < Number(query.get("before"))).reverse();
                return { messages: structuredClone(rows.slice(0, 2)), next_before: rows.length > 2 ? rows[1].sequence : null };
            }
            if (messageId) {
                const i = messages.findIndex(m => m.id === messageId);
                if (sub === "reaction") {
                    messages[i].my_reaction = body?.emoji;
                    return { ...messages[i] };
                }
                messages.splice(i, 1);
                return null;
            }
            if (body.body === "nudge fixture" && !body.nudge_response) throw error(409, { code: "dm_putdown_nudge", message: "This might be hurtful." });
            if (body.body === "refused fixture") throw error(409, { code: "dm_not_allowed", message: "Leave out contact details." });
            const key = body.client_request_id;
            if (sent.has(key)) return sent.get(key);
            const next = { id: key, body: body.body, sender_identity_id: actor, sequence: (messages.at(-1)?.sequence || 0) + 1,
                created_at: new Date().toISOString() };
            const original = messages.find(m => m.id === body.reply_to_message_id);
            if (original) {
                const text = original.body.trim().replace(/\s+/g, " ");
                const chars = Array.from(text);
                next.reply_to = { id: original.id, from_me: original.sender_identity_id === actor,
                    body_preview: chars.length > 120 ? chars.slice(0, 119).join("").trimEnd() + "…" : text };
            }
            sent.set(key, next);
            messages.push(next);
            if (lost) { lost = false; throw error(503, {}); }
            return next;
        }
        if (["block", "decline", "for-me"].includes(action)) data.splice(data.indexOf(thread), 1);
        if (action === "accept") room.state = "open";
        if (action === "read") room.unread_count = 0;
        if (action === "unread") room.unread_count = 1;
        if (action === "notifications") room.muted = body.muted;
        return { ...room };
    };
}
