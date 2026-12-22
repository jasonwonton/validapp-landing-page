// The room list outlives a login. Keep all social surfaces scoped to one viewer.
export function createChatSocial({ $, api, userId, getConfig, getForYou, softHaptic, openChat, demoMode,
    openChatFromElsewhere, openDetailScreen, closeDetailScreen, store, showToast }) {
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

    async function openPlans(options) {
        if (!enabled("plans_enabled")) return;
        try {
            const { createPlans } = await import("../plans/index.js");
            if (!enabled("plans_enabled") || options?.isCurrent?.() === false) return;
            plans ||= createPlans({ getAPI: () => api, getUserId: userId, getConfig, demoMode,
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
        async sync(refresh) {
            const turn = ++revision;
            plans?.sync();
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
                matches ||= createRepeatPicks({ root: $(".chat-repeat-picks"), api, getConfig, userId, softHaptic, openChat,
                    knownChat: id => store.state.chats.find(chat => chat.id === id) });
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
            plans?.reset();
        }
    };
}
