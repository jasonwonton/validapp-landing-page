// The room list outlives a login. Keep all social surfaces scoped to one viewer.
export function createChatSocial({ $, api, userId, isBlocked, ensureBlocks, getConfig, getForYou, softHaptic, openChat, demoMode,
    openChatFromElsewhere, openDetailScreen, closeDetailScreen, store, showToast, refreshRecent, renderChatList, listVisible }) {
    const viewer = userId();
    const bar = $(".chat-social");
    const inbox = $("[data-fy-inbox]");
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
                root:$(".chat-recent"),refreshRecent,openPlans,closePlans:()=>plans?.closeDiscovery(),softHaptic});
        }
        discovery.refresh();
    }
    async function openPlans(options) {
        if (!enabled("plans_enabled")) return;
        try {
            const { createPlans } = await import("../plans/index.js");
            // A tap can beat the optional strip import on a cold connection.
            if (!discovery && options?.history === false) await syncDiscovery().catch(()=>{});
            if (!enabled("plans_enabled") || options?.isCurrent?.() === false) return;
            plans ||= createPlans({ getDiscovery: () => discovery, getAPI: () => api, getUserId: userId, getConfig, demoMode,
                openChat: openChatFromElsewhere, openScreen: screen => openDetailScreen(screen),
                closeScreen: (screen, { leaving = false } = {}) => closeDetailScreen(screen, { fromHistory: leaving }) });
            await plans.open(options);
        } catch { failed(); }
    }
    async function openInbox() {
        const fy = await getForYou();
        if (enabled("for_you_chat_enabled")) await fy?.openChat();
    }
    function click(event) {
        const button = event.target.closest("button");
        if (!button || button.hidden) return;
        softHaptic();
        if (button === inbox) void openInbox().catch(failed);
        else void openPlans({ history: button.hasAttribute("data-hangouts") });
    }
    bar.addEventListener("click", click);
    return {
        openPlans,
        recentItems: () => discovery?.rows() || [],
        refreshDiscovery: force => discovery ? discovery.refresh(force) : void syncDiscovery().catch(()=>{}),
        async sync(refresh) {
            const turn = ++revision;
            plans?.sync();
            void syncDiscovery().catch(()=>{});
            const showPlans = enabled("plans_enabled");
            $("[data-plans]").hidden = $("[data-hangouts]").hidden = !showPlans;
            const canMessage = enabled("for_you_chat_enabled") && enabled("enable_web_for_you") && enabled("for_you_enabled");
            if (!canMessage) { inbox.hidden = true; clearUnread(); }
            bar.hidden = !showPlans && inbox.hidden;
            if (canMessage) void Promise.resolve(getForYou()).then(fy => fy?.canChat()).catch(() => false).then(allowed => {
                if (!active() || turn !== revision) return;
                inbox.hidden = !allowed;
                bar.hidden = !showPlans && !allowed;
                if (!allowed) return clearUnread();
                if (unread) return unread.refresh();
                void import("../for-you-chat/unread.js").then(async ({ watchInbox }) => {
                    if (turn !== revision || !active()) return;
                    const watcher = await watchInbox(inbox, () => active() && !inbox.hidden);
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
            clearUnread();
            window.removeEventListener("valid:for-you-profiles", clearUnread);
            bar.removeEventListener("click", click);
            bar.hidden = true;
            matches?.reset();
            discovery?.reset();
            plans?.reset();
        }
    };
}
