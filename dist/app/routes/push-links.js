// Where a tapped push's `open=` goes: the screen the iPhone's PushTapRoute
// opens for it. The values come from six7 app/services/web_push.py and, for the
// destinations its links don't name yet, from service-worker.js. app.js has
// already checked the account and taken the parameters out of the address.
// A value this build doesn't know leaves the person on the link's tab.

import { rememberedChatAccount } from "../chat/active-account.js";
import { linkIsForSignedInAccount } from "../push-recipient.js";

const ID = /^[A-Za-z0-9_-]{1,64}$/;
/** ForYouInboxPush.inboxWait: how long a push waits for Chats before its room opens full screen. */
const INBOX_WAIT_MS = 8_000;

// These name one of the account's own profiles or a Hangout, so the link must
// say which account it was for (`r`). The rest open the account's own screens.
const PRIVATE = {
    for_you_post: openForYouLink,
    for_you_profile: openForYouLink,
    for_you_follow_requests: openForYouLink,
    for_you_chat: openForYouChat,
    for_you_chat_requests: openForYouChat,
    hangout: openHangout,
    hangouts: openHangout,
};
const OWN = {
    votes_are_in: async (params, app) => {
        if (app.state.config?.votes_are_in_enabled !== false) await (await app.votesAreIn()).open({ source: "push" });
    },
    inbox: (params, app) => app.openInbox(),
    camera: (params, app) => app.openCamera(),
    submit_question: (params, app) => {
        if (app.state.activePanel !== "profile") app.switchPanel("profile", { historyMode: "replace", restoreScroll: false });
        return app.openQuestionDialog();
    },
    friend_requests: async (params, app) => (await app.friends())?.open(),
    // "<name> is ready": the iPhone opens its camera with that filter picked.
    // The web's camera can't wear a made filter yet, so this opens the bell's
    // list, which has that row, as the in-app banner's tap does.
    activity: async (params, app) => {
        const inbox = await app.activity();
        if (!inbox || !app.current()) return;
        if (app.state.activePanel !== "chats") app.switchPanel("chats", { historyMode: "replace", restoreScroll: false });
        void inbox.open().catch(() => null);
    },
};

/**
 * @param {URLSearchParams} params the tapped link
 * @param {object} app app.js's openers; `current()` is false once the account has changed
 */
export async function openPushLink(params, app) {
    const name = params.get("open");
    const open = Object.hasOwn(PRIVATE, name) ? PRIVATE[name] : Object.hasOwn(OWN, name) ? OWN[name] : null;
    if (!open) return;
    if (open === PRIVATE[name] && !await linkIsForSignedInAccount(params, app.api.user?.id, { requireHint: true })) return;
    if (app.current()) await open(params, app);
}

async function openForYouLink(params, app) {
    const forYou = await app.forYou();
    if (!forYou || !app.current()) return;
    const postId = params.get("post_id");
    // The post's bell sent this one: its maker's "opened" count, once per push.
    if (params.get("bell") === "1" && ID.test(postId || "")) {
        void app.api.request(`/users/${encodeURIComponent(app.api.user.id)}/post-notifications/opened`, {
            method: "POST", body: JSON.stringify({ post_id: postId }),
        }).catch(() => null);
    }
    await forYou.openFromLink(params.get("open"), params, app.current);
}

// ActivityActionPerformer.openForYouChat: for the profile Chats shows, its
// inbox with the room (or Requests) over it, so Back lands on the list. For
// another of the account's profiles, full screen as that profile, with Done;
// the selected profile stays as it was.
async function openForYouChat(params, app) {
    const identityId = params.get("identity_id"), chatId = params.get("for_you_chat_id");
    const requests = params.get("open") === "for_you_chat_requests";
    if (!ID.test(identityId || "") || (!requests && !ID.test(chatId || ""))) return;
    const target = requests ? { folder: "requests" } : { chatId };
    const forYou = await app.forYou();
    if (!forYou || !app.current()) return;
    if (app.chatsOn() && rememberedChatAccount(app.api.user.id) === identityId) {
        let waiting = true;
        const shown = await new Promise((resolve) => {
            setTimeout(resolve, INBOX_WAIT_MS, false);
            app.switchPanel("chats", { historyMode: "replace", restoreScroll: false, forYouChat: {
                identityId, target, wanted: () => waiting && app.current(), opened: resolve,
            } });
        });
        waiting = false;
        if (shown || !app.current()) return;
    }
    await forYou.openChat({ ...target, identityId, push: true, stillOpen: app.current });
}

// PushTapDestination .planInvite (the invite, read fresh) and .plansList.
let hangouts = null;
async function openHangout(params, app) {
    const planId = params.get("plan_id"), list = params.get("open") === "hangouts";
    if (!list && !ID.test(planId || "")) return;
    const { createPlans } = await import("../plans/index.js");
    if (!app.current()) return;
    if (!hangouts) {
        hangouts = createPlans({
            getAPI: () => app.api, getUserId: () => app.api.user?.id || null, getConfig: () => app.state.config,
            demoMode: app.demoMode, contactsHost: app.contactsHost, showToast: app.showToast, openChat: app.openChatFromElsewhere, openScreen: (screen) => app.openDetailScreen(screen),
            closeScreen: (screen, { leaving = false } = {}) => app.closeDetailScreen(screen, { fromHistory: leaving }),
        });
        for (const event of ["valid:signed-out", "valid:session-expired"]) window.addEventListener(event, () => hangouts.reset());
    }
    await hangouts.open({ ...(list ? {} : { activityPlanId: planId }), isCurrent: app.current });
    hangouts.sync();
}
