// Use the signed-in app cache key, timestamp and lifetime. A saved profile
// is only a hint for a deliberate visit. The server still decides access.
const key = owner => `valid:pwa:v1:${owner}:chat-account`;
const profileId = id => typeof id === "string" && /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(id);

export function rememberChatAccount(owner, actor) {
    if (!owner) return;
    try {
        if (profileId(actor)) localStorage.setItem(key(owner), JSON.stringify({ savedAt: Date.now(), data: actor }));
        else localStorage.removeItem(key(owner));
    } catch { /* Without local storage each visit starts on main Chats. */ }
}

export function rememberedChatAccount(owner) {
    if (!owner) return null;
    try {
        const raw = localStorage.getItem(key(owner));
        if (raw === null) return null;
        const record = JSON.parse(raw);
        const age = Date.now() - record?.savedAt;
        if (profileId(record?.data) && Number.isSafeInteger(record.savedAt) &&
            age >= 0 && age < 7 * 86_400_000) return record.data;
    } catch { /* Storage may be blocked or contain a partial entry. */ }
    rememberChatAccount(owner, null);
    return null;
}
