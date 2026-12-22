import { currentForYouSelection, forYouScreens, forYouSetupAPI, forYouUserId, profilesChanged, PROFILES_CHANGED } from "../for-you/profile-gate.js";
import { isWebOff } from "../for-you/contract.js";
import { screenElement, whenHidden } from "../for-you/profile.js";
import { avatarMarkup, esc, ICONS } from "../for-you/view.js";
import { showToast } from "../toast.js";
import { newMessage } from "./new-message.js";
import { openRoom } from "./room.js";
import { invalidateUnread } from "./unread.js";
import { listen } from "./signals.js";
import { updateOpeners } from "./safety.js";

let active, styles;
let generation = 0;

function ensureStyles() {
    return styles ||= new Promise((resolve, reject) => {
        const link = document.createElement("link");
        link.rel = "stylesheet";
        link.href = new URL("./styles.css", import.meta.url).href;
        link.onload = resolve;
        link.onerror = () => { styles = null; link.remove(); reject(new Error("Styles unavailable")); };
        document.head.append(link);
    });
}

export function resetForYouChat() {
    generation++;
    active?.close();
}
window.addEventListener(PROFILES_CHANGED, resetForYouChat);

export async function openForYouChat(options = {}) {
    const host = forYouScreens();
    const owner = forYouUserId();
    if (!owner || document.hidden || !host?.chatEnabled?.()) return false;
    const token = ++generation;
    const current = () => token === generation && owner === forYouUserId() && host === forYouScreens() && host.chatEnabled();
    const selection = await currentForYouSelection();
    const actor = selection?.identity_id;
    if (!current() || !actor || selection.for_you_mode !== "profile" || (options.identityId && options.identityId !== actor)) return false;
    try {
        const setup = await forYouSetupAPI();
        if (!current()) return false;
        const [people] = await Promise.all([setup.profiles(), ensureStyles()]);
        const profile = (Array.isArray(people) ? people : people.identities).find(p => p.id === actor);
        if (!current()) return false;
        if (!profile?.username) throw new Error("Missing profile");
        active?.close();
        active = start(host, owner, profile, options);
        return true;
    } catch (_) {
        if (current()) showToast("Couldn't open this chat.");
        return false;
    }
}

const enc = encodeURIComponent;
function start(host, owner, profile, options) {
    const actor = profile.id;
    const base = `/users/${enc(owner)}/for-you-chats`;
    const stack = [];
    const session = { close };
    let dispose, visit = 0;
    let folder = options.folder === "requests" ? "requests" : "inbox";
    const direct = options.chatId || options.peerId;
    const search = { query: "", requestIds: new Map() };

    function close() {
        if (active === session) active = null;
        visit++;
        dispose?.();
        dispose = null;
        for (const { screen } of stack.splice(0).reverse()) {
            if (!screen.classList.contains("hidden")) host.closeScreen(screen);
            screen.remove();
        }
    }

    // Each level needs its own detail entry for Android Back. Keep only
    // the active level subscribed, and rebuild its parent from fresh data.
    function push({ chat, preview, searching = false }) {
        const parent = stack.at(-1);
        if (parent) {
            dispose?.();
            dispose = null;
            parent.screen.hidden = true;
            parent.screen.classList.remove("fy-dm");
            parent.screen.replaceChildren();
        }
        const screen = screenElement("fy-dm", searching ? "New message" : "For You messages");
        const entry = { screen, chat, preview, searching };
        stack.push(entry);
        host.openScreen(screen);
        whenHidden(screen).then(() => {
            if (!stack.includes(entry)) return;
            if (!parent || entry !== stack.at(-1) || parent.screen.classList.contains("hidden")) return close();
            stack.pop();
            screen.remove();
            parent.screen.hidden = false;
            parent.screen.classList.add("fy-dm");
            render(parent);
        });
        render(entry);
    }

    function render({ screen, chat, preview, searching }) {
        dispose?.();
        const run = ++visit;
        const valid = () => run === visit && !screen.classList.contains("hidden") && host === forYouScreens()
            && owner === forYouUserId() && host.chatEnabled();
        const request = async (path, options) => {
            if (!valid()) throw new Error("Stale chat");
            try {
                const result = await host.api.request(path, options);
                if (!valid()) throw new Error("Stale chat");
                if (options?.method && /\/(read|unread|accept|decline|block|for-me)([?]|$)/.test(path)) invalidateUnread(actor);
                return result;
            } catch (error) {
                if (valid() && isWebOff(error)) host.turnOff();
                if (valid() && ["for_you_profile_required", "for_you_profile_age", "for_you_profile_parent_off"].includes(error.detail?.code)) {
                    profilesChanged({ selection: undefined });
                }
                throw error;
            }
        };
        const read = (path, params = {}) => request(base + path + "?" + new URLSearchParams({ identity_id: actor, ...params }));
        const write = (path, data = {}, method = "POST", signal) => method === "DELETE"
            ? request(base + path + "?identity_id=" + enc(actor), { method })
            : request(base + path, { method, signal, body: { ...data, identity_id: actor } });
        const find = () => { if (valid()) push({ searching: true }); };
        const show = (room, initial) => { if (valid()) push({ chat: room, preview: initial }); };
        const back = () => host.closeScreen(screen);
        screen.innerHTML = `<header class="fy-screen-bar">
            <button type="button" class="fy-icon-button" aria-label="Back" data-dm-back>${ICONS.back}</button>
            <strong><span data-title>${chat ? "@" + esc(chat.peerHandle || "…") : searching ? "New message" : "For You messages"}</span>
            <small>As @${esc(profile.username)}</small></strong>
            <button type="button" class="fy-icon-button" aria-label="Chat options" data-options hidden>${ICONS.more}</button>
        </header><div class="dm-pane"></div>`;
        screen.querySelector("[data-dm-back]").onclick = back;
        const context = { actor, screen, host, valid, read, write, back, show, request, base };
        if (searching) dispose = newMessage(context, search, profile.username);
        else if (chat) dispose = openRoom(context, chat, preview);
        else dispose = inbox(context, folder, next => { folder = next; render(stack.at(-1)); }, find);
    }
    push({ chat: direct ? options : null });
    void host.api.request("/for-you/chats/opener-rules").then(updateOpeners).catch(() => {});
    return session;
}

function inbox(context, folder, select, find) {
    const { actor, screen, valid, read, show, base, request } = context;
    const pane = screen.querySelector(".dm-pane");
    const received = folder === "requests";
    pane.innerHTML = `<nav aria-label="For You messages">
        <button type="button" aria-pressed="${!received}" data-folder="inbox">Chats</button>
        <button type="button" aria-pressed="${received}" data-folder="requests">Requests<span></span></button>
    </nav><div class="dm-scroll">
        ${received ? "" : `<button type="button" data-new-message class="dm-find" aria-label="New message" data-haptic="selection">${ICONS.search}Search For You profiles</button>`}
        <div data-pause></div><div data-list></div>
        <p role="status"></p><button class="fy-follow-button" data-more hidden></button>
    </div>`;
    if (!received) pane.querySelector("[data-new-message]").onclick = find;
    const list = pane.querySelector("[data-list]");
    const more = pane.querySelector("[data-more]");
    const status = pane.querySelector('[role="status"]');
    const seen = new Set();
    let cursor, refreshTimer, loading;

    async function load(refresh = false) {
        if (!valid() || loading || document.hidden) return;
        loading = true;
        more.hidden = true;
        if (!refresh) status.textContent = "Loading…";
        try {
            const page = await read("", { folder, ...(!refresh && cursor && { cursor }) });
            if (!valid()) return;
            pane.querySelector("nav span").textContent = page.requests?.count ? ` (${page.requests.count})` : "";
            if (refresh) {
                seen.clear();
                list.replaceChildren();
            }
            for (const room of page.chats) {
                if (room.identity_id !== actor || seen.has(room.id)) continue;
                seen.add(room.id);
                const row = document.createElement("button");
                row.type = "button";
                row.className = "dm-row";
                const preview = room.last_message || (received ? "Message request" : "Say hi");
                row.innerHTML = `${avatarMarkup({ avatar_url: room.peer_avatar_url })}
                    <span><b>@${esc(room.peer_username)}</b><small>${room.last_message_from_me ? "You · " : ""}${esc(preview)}</small></span>
                    ${room.unread_count ? `<em>${esc(room.unread_count)}</em>` : room.muted ? ICONS.muted : ""}`;
                row.onclick = () => show({ chatId: room.id, peerHandle: room.peer_username });
                list.append(row);
            }
            status.textContent = seen.size ? "" : received ? "No message requests" : "No messages yet";
            cursor = page.next_cursor;
            more.textContent = "Show more";
            more.hidden = !cursor;
        } catch (_) {
            if (!valid()) return;
            status.textContent = "Couldn't load messages.";
            more.textContent = "Try again";
            more.hidden = false;
        } finally { loading = false; }
    }
    pane.querySelectorAll("[data-folder]").forEach(tab => tab.onclick = () => select(tab.dataset.folder));
    more.onclick = () => load();
    function refresh() {
        clearTimeout(refreshTimer);
        if (document.hidden || !valid()) return;
        refreshTimer = setTimeout(() => {
            if (loading) return refresh();
            // Don't jump to the top while someone is paging through history.
            if (seen.size <= 30 && pane.querySelector(".dm-scroll").scrollTop < 20) void load(true);
        }, 500);
    }
    const stop = listen(context, event => {
        if (event.type !== "for_you_chat_typing" && event.type !== "for_you_chat_reaction") refresh();
    });
    document.addEventListener("visibilitychange", refresh);
    void load();
    const pause = pane.querySelector("[data-pause]");
    const path = base.replace(/chats$/, "messaging-pause");
    function renderPause(data) {
        if (!valid() || !data.paused) return;
        pause.textContent = data.message;
        if (!data.can_appeal) return;
        const appeal = document.createElement("button");
        appeal.textContent = "Ask for a review";
        appeal.onclick = async () => {
            appeal.disabled = true;
            try { renderPause(await request(path + "/appeal", { method: "POST", body: {} })); }
            catch (_) { if (valid()) { appeal.disabled = false; showToast("Couldn't request a review."); } }
        };
        pause.append(appeal);
    }
    void request(path).then(renderPause).catch(() => {});
    return () => {
        stop();
        clearTimeout(refreshTimer);
        document.removeEventListener("visibilitychange", refresh);
    };
}
