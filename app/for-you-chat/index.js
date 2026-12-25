import { currentForYouSelection, forYouScreens, forYouSetupAPI, forYouUserId, profilesChanged, PROFILES_CHANGED } from "../for-you/profile-gate.js";
import { isWebOff } from "../for-you/contract.js";
import { screenElement, whenHidden } from "../for-you/profile.js";
import { esc, ICONS } from "../for-you/view.js";
import { showToast } from "../toast.js";
import { inboxRowMarkup } from "./inbox-row.js";
import { chatActions } from "./actions.js";
import { newMessage } from "./new-message.js";
import { activityGroups, activityList } from "./activity.js";
import { openRoom } from "./room.js";
import { uiIcon } from "../ui-icons-more.js";
import { badge, invalidateUnread, watchOtherAccounts } from "./unread.js";
import { listen } from "./signals.js";
import { updateOpeners } from "./safety.js";

let active, styles;
let generation = 0, profileGeneration = 0;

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

// Like ForYouChatSignals, text lives only for this sign-in. A confirmed
// profile switch keeps each profile's own rooms, never a pending send.
let draftSession;
function roomDrafts(account, owner, actor) {
    const revision = account.sessionRevision;
    if (!draftSession || draftSession.account !== account || draftSession.owner !== owner || draftSession.revision !== revision) {
        draftSession = { account, owner, revision, texts: new Map() };
    }
    const { texts } = draftSession;
    const key = id => actor + ":" + id;
    function forget(id) { texts.delete(key(id)); }
    return {
        forget,
        clear: () => texts.clear(),
        forgetPeer(peer) {
            for (const [id, saved] of texts) if (saved.actor === actor && saved.peer === peer) texts.delete(id);
        },
        keep(room, text) {
            const peer = room.peer_identity_id;
            if (!peer || peer === actor || !text.trim()) return forget(room.id);
            texts.set(key(room.id), { actor, peer, text });
        },
        read(room) {
            const saved = texts.get(key(room.id));
            if (saved && saved.peer !== room.peer_identity_id) return forget(room.id);
            return saved?.text;
        },
    };
}

export function resetForYouChat(event) {
    if (!event?.detail?.switchedTo) {
        draftSession?.texts.clear();
        draftSession = null;
    }
    generation++;
    profileGeneration++;
    active?.close();
}
window.addEventListener(PROFILES_CHANGED, resetForYouChat);
// A confirmed account or profile block covers all of their For You profiles.
// The server keeps those links private, so no saved text can be assumed unrelated.
window.addEventListener("valid:for-you-owner-blocked", () => draftSession?.texts.clear());
for (const event of ["valid:signed-out", "valid:session-expired"]) window.addEventListener(event, resetForYouChat);

export async function openForYouChat({ stillOpen, ...options } = {}) {
    const host = forYouScreens();
    const owner = forYouUserId();
    if (!owner || document.hidden || !host?.chatEnabled?.() || (stillOpen && !stillOpen())) return false;
    const token = ++generation;
    // Starting a room can create it on the server. The originating row must
    // still be eligible until the last read finishes, even if Back was tapped.
    const current = () => token === generation && owner === forYouUserId() && host === forYouScreens() &&
        host.chatEnabled() && !document.hidden && (!stillOpen || stillOpen());
    // `push`: a push for a profile Chats isn't showing opens as that profile and leaves the selected one alone.
    const selection = options.push ? null : await currentForYouSelection();
    const actor = options.push ? options.identityId : selection?.identity_id;
    if (!current() || !actor || (!options.push && selection.for_you_mode !== "profile") || (options.identityId && options.identityId !== actor)) return false;
    try {
        const setup = await forYouSetupAPI();
        if (!current()) return false;
        const [people] = await Promise.all([setup.profiles(), ensureStyles()]);
        const profiles = Array.isArray(people) ? people : people.identities;
        const profile = profiles.find(p => p.id === actor);
        if (!current()) return false;
        if (!profile?.username) throw new Error("Missing profile");
        active?.close();
        active = start(host, owner, profile, options, profiles.map(p => p.id));
        return true;
    } catch (_) {
        if (current()) showToast("Couldn't open this chat.");
        return false;
    }
}

const enc = encodeURIComponent;
function start(host, owner, profile, options, ids) {
    const actor = profile.id;
    const account = host.getAPI(), revision = account.sessionRevision, epoch = profileGeneration;
    const sameSession = () => host === forYouScreens() && owner === forYouUserId()
        && account === host.getAPI() && account.sessionRevision === revision && host.chatEnabled();
    const sameProfile = () => epoch === profileGeneration && sameSession();
    const base = `/users/${enc(owner)}/for-you-chats`;
    const drafts = roomDrafts(account, owner, actor);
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
    function push({ chat, preview, group, searching = false }, covered = false) {
        const parent = stack.at(-1);
        if (parent) {
            dispose?.();
            dispose = null;
            parent.screen.hidden = true;
            parent.screen.classList.remove("fy-dm");
            parent.screen.replaceChildren();
        }
        const screen = screenElement("fy-dm", searching ? "New message" : "For You messages");
        const entry = { screen, chat, preview, group, searching };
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
        if (!covered) render(entry);
    }

    function render({ screen, chat, preview, group, searching }) {
        dispose?.();
        const run = ++visit;
        const valid = () => run === visit && !screen.classList.contains("hidden") && sameProfile();
        const request = async (path, options, onCommit) => {
            if (!valid()) throw new Error("Stale chat");
            try {
                const result = await host.api.request(path, options);
                // A read can commit after switching profiles. Retire the
                // original badge without acting on the new profile's UI.
                if (options?.method && sameSession()) {
                    if (path.endsWith("/activity/read")) invalidateUnread(actor, "activity");
                    else if (/\/(read|unread|accept|decline|block|for-me)([?]|$)/.test(path)) invalidateUnread(actor);
                    // Only a whole-room deletion retires a draft. Deleting
                    // one message also ends in /for-me.
                    const removed = path.startsWith(base + "/") && path.slice(base.length).match(/^\/([^/]+)\/(for-me|decline|block)(?:\?|$)/);
                    // A block can finish after the acting profile switched.
                    if (removed?.[2] === "block") drafts.clear();
                    else if (removed) drafts.forget(decodeURIComponent(removed[1]));
                    if (sameProfile()) onCommit?.();
                }
                if (!valid()) throw new Error("Stale chat");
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
        const block = room => request(base + "/" + enc(room.id) + "/block",
            { method:"PUT", body:{ identity_id:actor } }, () => host.blockOwner(room.peer_identity_id));
        const find = () => { if (valid()) push({ searching: true }); };
        const show = (room, initial) => { if (valid()) push({ chat: room, preview: initial }); };
        const back = () => host.closeScreen(screen);
        // ForYouChatPushRoomScreen, ForYouChatPushRequestsScreen: Done, over whatever was up.
        const done = Boolean(options.push) && screen === stack[0]?.screen;
        screen.dataset.forYouChat = chat?.chatId || "";
        screen.innerHTML = `<header class="fy-screen-bar"${done ? " data-dm-done" : ""}>
            ${done ? `<button type="button" data-dm-back>Done</button>`
                : `<button type="button" class="fy-icon-button" aria-label="Back" data-dm-back>${ICONS.back}</button>`}
            <strong><span data-title>${chat ? "@" + esc(chat.peerHandle || "…") : searching ? "New message" : done ? "Requests" : "For You messages"}</span>
            <small>As @${esc(profile.username)}</small></strong>
            <button type="button" class="fy-icon-button" aria-label="Chat options" data-options hidden>${ICONS.more}</button>
        </header><div class="dm-pane"></div>`;
        screen.querySelector("[data-dm-back]").onclick = back;
        if (!group && !chat && !searching && options.chooseAccount) {
            const title = screen.querySelector("strong");
            title.innerHTML = `<button type="button" data-dm-accounts data-haptic="selection" aria-haspopup="dialog" aria-description="Switches accounts"><span>For You</span><b>@${esc(profile.username)}</b>${uiIcon("chevron-down")}</button>`;
            title.firstChild.onclick = () => void options.chooseAccount(actor, back, valid);
        }
        const context = { actor, owner, screen, host, valid, read, write, block, drafts, back, show, request, base, push: Boolean(options.push), done };
        if (searching) dispose = newMessage(context, search, profile.username);
        else if (group) dispose = activityList(context, group, profile.username);
        else if (chat) dispose = openRoom(context, chat, preview);
        else {
            const header = screen.querySelector("[data-dm-accounts]");
            const watcher = watchOtherAccounts(header, actor, ids, options.mainUnread, valid, folder);
            context.beginActivity = watcher?.beginActivity;
            const stop = inbox(context, folder, next => { folder = next; render(stack.at(-1)); }, find,
                group => { if (valid()) push({ group }); });
            dispose = () => { watcher?.stop(); stop(); };
        }
    }
    // A push for the inbox Chats shows: the list waits under the room for Back.
    if (direct && options.inboxBehind) push({ chat: null }, true);
    push({ chat: direct ? options : null });
    void host.api.request("/for-you/chats/opener-rules").then(updateOpeners).catch(() => {});
    return session;
}

// A row's Block can outlive this folder or even an inbox visit. Its effect
// applies across the account's profiles, never across sign-in sessions.
const rowActivity = new WeakMap();

function inbox(context, folder, select, find, openGroup) {
    const { actor, screen, valid, read, show, base, request } = context;
    const pane = screen.querySelector(".dm-pane");
    const received = folder === "requests";
    pane.innerHTML = `<div class="dm-scroll">
        ${received ? `${context.done ? "" : `<div class="dm-folder-title"><button type="button" data-folder="inbox" data-haptic="selection">${ICONS.back}Chats</button><b>Requests</b></div>`}
            <p><small>Messages from profiles that aren’t your mutuals. They won’t know you’ve read them until you accept.</small></p>`
            : `<button type="button" data-new-message class="dm-find" aria-label="New message" data-haptic="selection">${ICONS.search}<span>Search For You profiles</span>${uiIcon("compose")}</button>`}
        <div data-pause></div><div data-groups></div>
        ${received ? "" : `<button type="button" class="dm-summary" hidden data-folder="requests" data-haptic="selection">
            <i>${uiIcon("tray-down-filled")}</i><span><b>Requests</b><small></small></span>${ICONS.back}
        </button><h2>Messages</h2>`}
        <div data-list></div>
        <span class="fy-spinner fy-spinner-dark dm-loading" role="img" aria-label="Loading" data-paging hidden></span>
        <p role="status"></p><button class="fy-follow-button" data-more hidden></button>
        ${received ? "" : `<button type="button" data-dm-blocks aria-description="See and unblock For You profiles">${ICONS.handFilled}Blocked profiles${ICONS.back}</button>`}
    </div>`;
    const account = context.host.getAPI();
    let activity = rowActivity.get(account);
    if (!activity || activity.revision !== account.sessionRevision) {
        activity = { revision: account.sessionRevision, pending: 0, shortcut: null };
        rowActivity.set(account, activity);
    }
    const blocks = pane.querySelector("[data-dm-blocks]");
    let openingBlocks = false;
    if (blocks) {
        pane.querySelector("[data-new-message]").onclick = find;
        activity.shortcut = blocks;
        blocks.disabled = activity.pending > 0;
        blocks.onclick = async () => {
            if (blocks.disabled || activity.pending || !valid() || document.hidden) return;
            openingBlocks = blocks.disabled = true;
            try {
                const [setupAPI, { ensureSetupStyles }, { openBlockedProfiles }] = await Promise.all([
                    forYouSetupAPI(), import("../for-you/setup.js"), import("../for-you/profiles-manage.js"),
                ]);
                await ensureSetupStyles();
                if (!valid() || activity.pending || document.hidden || !blocks.isConnected || !setupAPI) return;
                screen.inert = true;
                try {
                    await openBlockedProfiles({ setupAPI, screens: context.host });
                } finally {
                    screen.inert = false;
                }
            } catch (_) {
                if (valid()) showToast("Couldn't load blocked profiles.");
            } finally {
                openingBlocks = false;
                blocks.disabled = activity.pending > 0;
                if (valid() && blocks.isConnected && !document.hidden && !blocks.disabled) blocks.focus({ preventScroll: true });
            }
        };
    }
    const list = pane.querySelector("[data-list]");
    // Only a failed page needs a tap; the next one loads near the list's end.
    const more = pane.querySelector("[data-more]");
    const paging = pane.querySelector("[data-paging]");
    const status = pane.querySelector('[role="status"]');
    const scroll = pane.querySelector(".dm-scroll");
    let seen = new Map(), firstCount = 0;
    const actions = chatActions(context);
    const requests = pane.querySelector("[data-folder=requests]");
    let cursor, refreshTimer, loading, acting, dirty, hold, retryRefresh, serial = 0;

    function showRequests(summary) {
        if (!requests) return;
        const count = summary?.count;
        requests.hidden = !Number.isSafeInteger(count) || count <= 0;
        if (requests.hidden) return;
        const unread = Number.isSafeInteger(summary.unread) && summary.unread > 0 ? summary.unread : 0;
        const line = count === 1 ? "1 message request" : `${count} message requests`;
        requests.querySelector("small").textContent = line;
        requests.setAttribute("aria-label", `Requests (${count})`);
        requests.setAttribute("aria-description", unread ? `${line}, ${unread} new` : line);
        badge(requests, unread);
    }

    // Block and decline may also hide other profiles owned by the
    // same person. Clear stale previews even if the next read fails.
    function invalidateList() {
        dirty = true;
        list.replaceChildren();
        seen.clear();
        firstCount = 0;
        showRequests(null);
        cursor = null;
    }

    function createRow(room) {
        const entry = document.createElement("div");
        entry.className = "dm-entry";
        const row = document.createElement("button");
        row.type = "button";
        row.className = "dm-row";
        const menu = document.createElement("button");
        menu.type = "button";
        menu.setAttribute("data-row-menu", "");
        menu.dataset.haptic = "selection";
        menu.setAttribute("aria-label", "More actions");
        menu.setAttribute("aria-haspopup", "dialog");
        menu.setAttribute("aria-describedby", screen.id + "-peer-" + ++serial);
        menu.innerHTML = ICONS.more;
        function paint() {
            row.innerHTML = inboxRowMarkup(room, menu.getAttribute("aria-describedby"));
        }
        async function manage() {
            if (!valid() || !entry.isConnected || acting || openingBlocks || document.hidden) return;
            acting = true;
            activity.pending++;
            if (activity.shortcut) activity.shortcut.disabled = true;
            menu.setAttribute("aria-busy", "true");
            try {
                const result = await actions.menu(room);
                if (!result || !valid()) return;
                if (result.updated) {
                    dirty ||= loading;
                    // The detail response may omit the inbox preview.
                    if (result.name === "mute") room.muted = result.updated.muted;
                    else room.unread_count = result.updated.unread_count;
                    paint();
                    if (result.name === "mute") showToast(room.muted ? "Muted" : "Unmuted");
                } else {
                    invalidateList();
                }
            } catch (error) {
                if (!valid()) return;
                if (error.status === 404) invalidateList();
                showToast(error.detail?.message || "Couldn't do that. Try again.");
            } finally {
                acting = false;
                activity.pending--;
                if (!activity.pending && activity.shortcut) activity.shortcut.disabled = false;
                menu.removeAttribute("aria-busy");
                if (dirty && valid()) refresh();
                else loadNear();
            }
        }
        menu.onclick = manage;
        // A hold (400 ms as in Chats) must never also open the thread.
        let held = false;
        function longPress() {
            if (held || !valid() || !entry.isConnected) return;
            held = true;
            window.ValidPreferences?.haptic?.("medium");
            void manage();
        }
        row.onpointerdown = event => {
            clearTimeout(hold);
            held = false;
            if (!event.isPrimary || event.button !== 0 || event.pointerType === "mouse") return;
            const x = event.clientX, y = event.clientY;
            hold = setTimeout(longPress, 400);
            row.onpointermove = e => { if (Math.hypot(e.clientX - x, e.clientY - y) > 10) clearTimeout(hold); };
        };
        row.onpointerup = row.onpointerleave = row.onpointercancel = () => clearTimeout(hold);
        row.oncontextmenu = event => { event.preventDefault(); longPress(); };
        row.onclick = event => {
            if (acting || (held && event.detail)) return;
            show({ chatId:room.id, peerHandle:room.peer_username });
        };
        paint();
        entry.append(row, menu);
        return entry;
    }

    function rooms(page) {
        const result = new Map();
        for (const room of page.chats) {
            if (!room?.id || room.identity_id !== actor || result.has(room.id)) continue;
            // An older server may ignore the requests folder entirely.
            if (received && room.state !== "request_received") continue;
            result.set(room.id, room);
        }
        return result;
    }

    async function refreshRows(page) {
        const incoming = rooms(page);
        const count = incoming.size;
        const ids = [...seen.keys()];
        const previous = ids.slice(0, firstCount);
        let later = page.next_cursor ? ids.slice(firstCount) : [];
        let next = page.next_cursor;
        // A new message can push the old tail onto page two. Verify that
        // boundary once rather than guessing whether missing rooms are hidden.
        if (later.length && previous.at(-1) !== [...incoming.keys()].at(-1) && previous.some(id => !incoming.has(id))) {
            const boundary = await read("", { folder, cursor: next }).catch(() => null);
            if (!valid() || acting || dirty) { dirty = true; return; }
            if (boundary) {
                const second = rooms(boundary);
                const last = later.indexOf([...second.keys()].at(-1));
                later = boundary.next_cursor && last >= 0 ? later.slice(last + 1) : [];
                next = boundary.next_cursor;
                for (const [id, room] of second) if (!incoming.has(id)) incoming.set(id, room);
            } else {
                // Keep only the verified page. The next page retries its cursor.
                later = [];
            }
        }

        // Preserve the visible conversation and keyboard focus. Older rows
        // below the refreshed range keep their existing nodes and cursor.
        const bounds = scroll.getBoundingClientRect();
        const anchor = scroll.scrollTop > 0 && document.elementFromPoint(bounds.left + bounds.width / 2, bounds.top + 22)?.closest(".dm-entry");
        const top = anchor && anchor.getBoundingClientRect().top;
        const focused = document.activeElement;
        const fresh = new Map();
        let keep = anchor, focus;
        for (const [id, room] of incoming) {
            const entry = createRow(room);
            const old = seen.get(id);
            if (anchor && old === anchor) keep = entry;
            if (old?.contains(focused)) focus = entry.querySelector(focused.matches("[data-row-menu]") ? "[data-row-menu]" : ".dm-row");
            fresh.set(id, entry);
        }
        list.prepend(...fresh.values());
        for (const id of later) if (!fresh.has(id)) fresh.set(id, seen.get(id));
        for (const [id, node] of seen) if (fresh.get(id) !== node) node.remove();
        if (fresh.size === incoming.size) cursor = next;
        firstCount = count;
        seen = fresh;
        showRequests(page.requests);
        if (keep?.isConnected) scroll.scrollTop += keep.getBoundingClientRect().top - top;
        focus?.focus({ preventScroll: true });
    }

    async function load(replace = false) {
        if (!valid() || loading || acting || document.hidden) return;
        dirty = false;
        loading = true;
        if (!replace || !seen.size) {
            more.hidden = true;
            paging.hidden = !seen.size;
            status.textContent = seen.size ? "" : "Loading…";
        }
        const asked = replace ? null : cursor;
        try {
            const page = await read("", { folder, ...(asked && { cursor: asked }) });
            if (!valid()) return;
            if (acting || dirty) { dirty = true; return; }
            if (replace) {
                await refreshRows(page);
                if (!valid() || dirty) return;
            } else {
                for (const [id, room] of rooms(page)) {
                    if (seen.has(id)) continue;
                    const entry = createRow(room);
                    seen.set(id, entry);
                    list.append(entry);
                }
                cursor = page.next_cursor === asked ? null : page.next_cursor;
            }
            status.textContent = seen.size ? "" : received ? "No message requests" : "No messages yet";
            retryRefresh = false;
            more.hidden = true;
        } catch (_) {
            if (!valid() || dirty) return;
            retryRefresh = replace;
            status.textContent = "Couldn't load messages.";
            more.textContent = "Try again";
            more.hidden = false;
        } finally {
            loading = false;
            paging.hidden = true;
            if (dirty && valid()) refresh();
            else loadNear();
        }
    }
    // ForYouInboxView.rowAppeared: the last row coming near brings the next page.
    function loadNear() {
        if (!cursor || loading || acting || !more.hidden || !valid() || document.hidden) return;
        if (scroll.scrollHeight - scroll.clientHeight - scroll.scrollTop < 200) void load();
    }
    scroll.addEventListener("scroll", loadNear, { passive: true });
    pane.querySelectorAll("[data-folder]").forEach(tab => tab.onclick = () => select(tab.dataset.folder));
    more.onclick = () => load(retryRefresh);
    function refresh() {
        clearTimeout(refreshTimer);
        if (document.hidden || !valid()) return;
        if (acting) { dirty = true; return; }
        if (dirty && !loading) return void load(true);
        refreshTimer = setTimeout(() => {
            if (loading || acting) return refresh();
            void load(true);
        }, 500);
    }
    const groups = received ? null : activityGroups(context, pane.querySelector("[data-groups]"), openGroup);
    const stop = listen(context, event => {
        if (event.type !== "for_you_chat_typing" && event.type !== "for_you_chat_reaction") refresh();
    }, groups?.receive);
    document.addEventListener("visibilitychange", refresh);
    void load(true);
    const pause = pane.querySelector("[data-pause]");
    const path = base.replace(/chats$/, "messaging-pause");
    function renderPause(data) {
        if (!valid() || !data.paused) return;
        pause.innerHTML = `<span class="dm-cant-send">${uiIcon("pause-circle-filled")}<span>${esc(data.message)}</span></span>`;
        if (!data.can_appeal) return;
        const appeal = document.createElement("button");
        appeal.textContent = "Ask to check again";
        appeal.onclick = async () => {
            appeal.disabled = true;
            try { renderPause(await request(path + "/appeal", { method: "POST", body: {} })); }
            catch (_) { if (valid()) { appeal.disabled = false; showToast("Couldn’t send that. Try again."); } }
        };
        pause.append(appeal);
    }
    void request(path).then(renderPause).catch(() => {});
    return () => {
        stop();
        groups?.stop();
        actions.close();
        if (activity.shortcut === blocks) activity.shortcut = null;
        clearTimeout(hold);
        clearTimeout(refreshTimer);
        document.removeEventListener("visibilitychange", refresh);
    };
}
