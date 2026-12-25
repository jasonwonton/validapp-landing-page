import { uiIcon } from "../ui-icons.js";
import { safeMediaURL } from "./models.js";
import { rememberedChatAccount, rememberChatAccount } from "./active-account.js";

const planCircle = {
    key: "plans:start",
    html: `<button type="button" class="chat-recent-link" data-plans aria-label="Make a plan" aria-description="See if a friend wants to hang out">
        <span class="chat-recent-avatar"><span>${uiIcon("plus")}Plan</span></span>
        <span class="chat-recent-name">Hang out</span></button>`,
};

// WhosDownStartButton: always the first circle while Who's down is on. Drawn
// here so the strip never waits for the optional discovery module.
const startCircle = {
    key: "plans:start",
    html: `<button type="button" class="chat-recent-link" data-down="start" aria-label="Who's down?" aria-description="Show your friends what you're up to">
        <span class="chat-recent-avatar"><span><svg width="28" height="28" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
            <path fill="currentColor" transform="rotate(-25 12 12)" d="M7.4 14V5.4a1.2 1.2 0 0 1 2.4 0v5.1a.35.35 0 0 0 .7 0V3.7a1.2 1.2 0 0 1 2.4 0v6.8a.35.35 0 0 0 .7 0V4.8a1.2 1.2 0 0 1 2.4 0v6.5a.35.35 0 0 0 .7 0V7.6a1.15 1.15 0 0 1 2.3 0v7.8a6.4 6.4 0 0 1-6.5 6.5c-2.7 0-4.4-1.2-5.9-3.4l-3.2-5.1a1.35 1.35 0 0 1 2.2-1.5l1.8 2.1Z"/>
            <path fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" d="M16 2a9 9 0 0 1 5 5M3 17a9 9 0 0 0 5 5"/></svg></span></span>
        <span class="chat-recent-name">Who's down?</span></button>`,
};

// The room list outlives a login. Keep all social surfaces scoped to one viewer.
export function createChatSocial({ $, api, userId, getProfile, mainUnread, isBlocked, ensureBlocks, getConfig, getForYou, softHaptic, openChat, demoMode, contactsHost,
    openChatFromElsewhere, openDetailScreen, closeDetailScreen, store, showToast, refreshRecent, renderChatList, listVisible }) {
    const viewer = userId();
    const recent = $(".chat-recent");
    let unread;
    const clearUnread = () => { unread?.stop(); unread = null; };
    window.addEventListener("valid:for-you-profiles", clearUnread);
    let closed = false, revision = 0, plans, matches;
    const active = () => !closed && userId() === viewer && getConfig()?.enable_web_chats && getConfig()?.enable_chats;
    const enabled = key => active() && getConfig()?.[key] === true;
    const failed = () => { if (active()) showToast("Couldn’t load. Try again."); };

    let discovery;
    const canDiscover = () => enabled("plans_enabled") && enabled("plans_whos_down_enabled");
    async function syncDiscovery() {
        if (!canDiscover()) {
            discovery?.reset();
            discovery = null;
            return;
        }
        if (!listVisible()) return;
        if (!discovery) {
            const {createDiscovery} = await import("../plans/discovery.js");
            if (!canDiscover() || !listVisible()) return;
            discovery ||= createDiscovery({api,viewer,enabled:canDiscover,visible:listVisible,
                root:recent,refreshRecent,openPlans:openRecent,closePlans:()=>plans?.closeDiscovery(),softHaptic,showToast});
        }
        discovery.refresh();
    }
    async function openPlans(options) {
        if (!enabled("plans_enabled")) return;
        try {
            const { createPlans } = await import("../plans/index.js");
            // A tap can beat the optional strip import on a cold connection.
            if (!discovery && (options?.open || options?.history === false)) await syncDiscovery().catch(()=>{});
            if (!enabled("plans_enabled") || options?.isCurrent?.() === false) return;
            plans ||= createPlans({ getDiscovery: () => discovery, getAPI: () => api, getUserId: userId, getConfig, demoMode, contactsHost, showToast,
                openChat: openChatFromElsewhere, openScreen: screen => openDetailScreen(screen),
                closeScreen: (screen, { leaving = false } = {}) => closeDetailScreen(screen, { fromHistory: leaving }) });
            await plans.open(options);
        } catch { failed(); }
    }
    const title = $(".chat-page-header h1");
    const canChoose = () => enabled("for_you_chat_enabled") && enabled("enable_web_for_you") && enabled("for_you_enabled");
    function mainProfile() {
        const profile = getProfile?.();
        return profile?.user_id === viewer ? profile : null;
    }
    function handle() {
        const username = mainProfile()?.username;
        return username ? "@" + username : "Chats";
    }
    let picking = false, recentTurn = 0;
    const cancelRecent = () => { recentTurn++; };
    // The main list stays mounted behind the account sheet and For You inbox.
    // A cold circle import can finish even after the user has returned to it.
    const mainListReady = () => listVisible() && !picking && !document.hidden &&
        !document.querySelector("dialog[open], .detail-screen:not(.hidden), .chat-search-form:not(.hidden)");
    function openRecent(options) {
        const turn = ++recentTurn, session = api.sessionRevision;
        const isCurrent = () => turn === recentTurn && session === api.sessionRevision &&
            mainListReady() && options.isCurrent?.() !== false;
        if (isCurrent()) return openPlans({ ...options, isCurrent });
    }
    function showAccounts(allowed) {
        if (!title) return;
        const button = title.querySelector("[data-chat-accounts]");
        if (!allowed) {
            if (button) title.textContent = "Chats";
            return;
        }
        if (!button) {
            title.innerHTML = '<button type="button" data-chat-accounts aria-haspopup="dialog" aria-description="Switches accounts" data-haptic="selection"><span></span></button>';
            title.firstChild.onclick = () => void chooseAccount().catch(failed);
        }
        title.querySelector("span").textContent = handle();
    }
    // The For You inbox is a detail screen on web. Restoring from every
    // activation would reopen it on Back, room links and notification routes.
    async function restoreAccount(account) {
        const actor = account(), route = location.href;
        const eligible = () => route === location.href && canChoose() && mainListReady() &&
            !location.hash && !history.state?.detail && !history.state?.sheet && account() === actor;
        if (!actor || rememberedChatAccount(viewer) !== actor || !eligible()) return;
        const query = new URLSearchParams(location.search);
        if (query.get("tab") !== "chats") return;
        // The install page leaves signup=1 in the signed-in tab URL.
        if (query.get("signup") === "1") query.delete("signup");
        const allowed = demoMode ? ["tab", "demo", "signin", "recap", "social", "foryou", "fysetup", "fychat"] : ["tab"];
        if ([...query.keys()].some(key => !allowed.includes(key))) return;
        try {
            const fy = await getForYou();
            if (!eligible() || !await fy?.canChat() || !eligible()) return;
            const selection = await fy.refreshChatSelection();
            if (!eligible() || !selection) return;
            if (selection.for_you_mode !== "profile" || selection.identity_id !== actor) {
                rememberChatAccount(viewer, null);
                return;
            }
            await openInbox(actor, eligible);
        } catch { /* A failed check leaves the main inbox available. */ }
    }
    async function openInbox(identityId, eligible = () => true, target = {}) {
        const session = api.sessionRevision;
        const fy = await getForYou();
        const stillOpen = () => session === api.sessionRevision && canChoose() && listVisible() && !document.hidden && eligible();
        if (!stillOpen()) return false;
        return await fy?.openChat({ ...(identityId ? { identityId } : {}), ...target, stillOpen, chooseAccount, mainUnread }) === true;
    }
    async function chooseAccount(currentId, back, valid = () => true) {
        const revision = api.sessionRevision;
        const current = () => revision === api.sessionRevision && canChoose() && listVisible() && !document.hidden;
        if (picking || !current() || !valid()) return;
        cancelRecent();
        picking = true;
        try {
            const { openSwitcher } = await import("../for-you/profile-switcher.js");
            if (!current() || !valid()) return;
            const choice = await openSwitcher({
                chats: {
                    main: handle(), currentId, photo: safeMediaURL(mainProfile()?.profile_picture_url, api),
                    unread: mainUnread(),
                },
                isCurrent: () => current() && valid(),
            });
            if (!current() || choice === false || choice === currentId) return;
            if (choice === null) {
                if (valid()) back?.();
            } else await openInbox(choice);
        } catch { failed(); }
        finally { picking = false; }
    }
    function click(event) {
        const start = event.target.closest("[data-down=start]");
        if ((!start && !event.target.closest("[data-plans]")) || !enabled("plans_enabled") || !listVisible()) return;
        softHaptic();
        void openRecent(start ? { compose: true, open: true } : { history: false });
    }
    recent.addEventListener("click", click);

    function recentItems() {
        // One circle either way: Who's down? with it on, else Make a plan.
        // Your plans are one tap inside both.
        if (!enabled("plans_enabled")) return [];
        const start = canDiscover() && discovery?.available() !== false;
        return [start ? startCircle : planCircle, ...(discovery?.rows() || [])];
    }
    return {
        openPlans, restoreAccount, openInbox, cancelRecent,
        resumeMatches() {
            if (matches && !closed && !document.hidden && navigator.onLine !== false && listVisible()) void matches.resume();
        },
        recentItems,
        refreshDiscovery: force => discovery ? discovery.refresh(force) : void syncDiscovery().catch(()=>{}),
        async sync(refresh) {
            const turn = ++revision;
            plans?.sync();
            void syncDiscovery().catch(()=>{});
            refreshRecent();
            const canMessage = canChoose();
            if (!canMessage) { showAccounts(false); clearUnread(); }
            if (canMessage) void Promise.resolve(getForYou()).then(fy => fy?.canChat()).catch(() => false).then(allowed => {
                if (!active() || turn !== revision) return;
                showAccounts(allowed);
                if (!allowed) return clearUnread();
                if (unread) return unread.refresh();
                void import("../for-you-chat/unread.js").then(async ({ watchInbox }) => {
                    if (turn !== revision || !active()) return;
                    const watcher = await watchInbox(title.querySelector("[data-chat-accounts]"), canChoose);
                    if (turn !== revision || !active()) watcher?.stop();
                    else unread = watcher;
                }).catch(() => {});
            });
            if (!enabled("repeat_pick_connect_enabled")) matches?.reset();
            else if (refresh) {
                const { createRepeatPicks } = await import("../repeat-picks/index.js");
                if (!enabled("repeat_pick_connect_enabled")) return;
                matches ||= createRepeatPicks({ root: $(".chat-repeat-picks"), api, getConfig, userId, isBlocked, ensureBlocks, softHaptic, openChat,
                    knownChat: id => store.state.chats.find(chat => chat.id === id),
                    updateChat: chat => { store.upsertChat(chat); renderChatList(); } });
                void matches.refresh();
            }
        },
        reset() {
            closed = true;
            showAccounts(false);
            clearUnread();
            window.removeEventListener("valid:for-you-profiles", clearUnread);
            recent.removeEventListener("click", click);
            refreshRecent();
            matches?.reset();
            discovery?.reset();
            plans?.reset();
        }
    };
}
