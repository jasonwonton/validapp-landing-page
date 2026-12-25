import { createSayHi, dismissSayHiButton } from "./say-hi.js";
import { createChatReactions } from "./reactions.js";
import { createStickerReactions, withServerReactions } from "./sticker-reactions.js";
import { addedPics, cardFromDetail, planCards, planCardMarkup } from "./plan-card.js";
import { recapAvailable, recapButton } from "./plan-recap-card.js";
import { appendPage, requestBody } from "../search/paging.js";
import { cameraStreamRequest, releaseStreamRequest } from "../camera/stream-request.js";
import { planTokenFromURL } from "../routes/plan-link.js";
import { bindMessageActions, messageActionsMarkup } from './actions.js';
import { HISTORY_MODES, canSaveMessage, historyVisible, createClearedHistory, createHistoryReceipts } from './history.js';
import { viewOncePresentation } from './view-once.js';
import { bindOpenedTimes, createRoomClock, openedStatusMarkup, quoteAuthor, quoteMarkup, readStatusMarkup, senderAvatarMarkup, sendingStatusMarkup, withViewOnceReceipts } from "./message-status.js";
import { presenceLabel } from "./presence.js";
import { reconcileKeyedElements } from "../keyed-list.js";
import { ingestEnabled, ingestSegmentCount, isVideoFile, photoPipeline, prepareChatMedia, prepareMementoImages } from "./media.js";
import { bindPhotoPaste } from './photo-paste.js';
import { clipsOf, displayRow, groupMarkup, groupOf, groupStatusMarkup, isGroupVideo, photoGroupsEnabled, reactedPhoto, reactionTarget, roomRows, rowFor, rowKey, rowSequence } from './photo-groups.js';
import { createPhotoStickers } from './photo-stickers.js';
import { bindVoiceGesture, createVoiceWaveform, voicePath, voicePlaceholder, voiceWaveMarkup, VOICE_GLYPH, VOICE_LOCKED_HINT } from './voice-interaction.js';
import {
    chatAttentionPriority, chatInboxStatus, dayHeaderMarkup, displayMember, escapeChatHTML,
    invitedByDisplayName, isGroupChatSummary, KNOWN_MESSAGE_KINDS, linkifyChatText, mementoIsHidden,
    messageTime, normalizeMessage, quotePreview, startsNewDay, recentConversations, requestEntries, requestsRowSubtitle, newFollowersLine, closePhoneNumberWarning, isPhoneNumberHeld, isPhoneNumberWarning, PHONE_HELD_REASON, phoneNumberNoticeMarkup, safeMediaURL, SAY_HI_WAVE, streakAtRisk, streakBroken,
    streakCountdown, streakAccessibilityLabel, streakIsFinalHour, streakTimeLeft,
    VIDEO_PROCESSING_MESSAGE, VIDEO_UNAVAILABLE_MESSAGE, videoPlaybackState, videoRefreshDelay,
} from "./models.js";
import { hourglassMarkup, inboxStatusLineMarkup, roomTypingText, streakLabelMarkup, typingPreviewText, typingRowMarkup } from "./inbox-status.js";
import { thumbHashDataURL } from "./thumbhash.js";
import { confirmSheet } from "../ui-dialogs.js";
import { SAFETY_FLOWS_UNAVAILABLE } from "../safety/person-safety.js";
import { userMessage } from "../user-message.js";
import { createChatStore, createHiddenChats } from "./store.js";
import {
    MAX_AUTOMATIC_ATTEMPTS,
    MAX_MEDIA_AUTOMATIC_ATTEMPTS,
    chatTextSendIsRefused,
    chatTextSendIsRetryable,
    deliveringMediaRecords,
    listChatMediaOutbox,
    listChatTextOutbox,
    markChatMediaOutboxAttempt,
    markChatTextOutboxAttempt,
    patchChatMediaOutbox,
    putChatMediaOutbox,
    putChatTextOutbox,
    queueSeparateText,
    removeChatMediaOutbox,
    removeChatTextOutbox,
    holdChatTextOutbox,
} from "./outbox.js";
import { createDrafts, latestSequence, pendingMediaId, refusedSendsStay, unsentPlace, withUnsent } from "./unsent.js";
import { answeredOnNotification, callService } from "../calls/service.js";
import { uiIcon } from "../ui-icons-more.js";
import { mediaImageMarkup } from "../media-url.js";
import { createMementoSide, mementoLineMarkup, mementoSideMarkup, SIDE_LOAD_LIMIT_MS } from "./memento-side.js";
import { setRuntimeStyles } from "../runtime-style.js";
import {
    loadChatAppearance,
    saveChatAppearance,
} from "./appearance.js";
const loadSendTo = () => import("../camera/send-to.js");
const loadCaptureQueue = () => import("../camera/capture-queue.js");
const loadReviewSound = () => import("../camera/review-sound.js");
import { createNotificationNudge } from "./notification-nudge.js";
import { createMessageWindow } from "./message-window.js";
import { createTimelineScroll } from "./timeline-scroll.js";
import { callHistoryPresentation } from './call-history.js';

const REFRESH_MS = 30_000;
const MEMENTO_CAMERA_ART = "../assets/app/memento-camera.webp";
// The New Chat field placeholder (ChatSeparateMessageField).
const SEPARATE_MESSAGE_PLACEHOLDER = `Add a message, or we\u2019ll send ${SAY_HI_WAVE}`;
const MAX_VOICE_RECORDING_MS = 300_000;
const TIME_REVEAL_WIDTH = 86;

const connectingWords = '<span class="network-banner-spinner" aria-hidden="true"></span><span aria-hidden="true">Connecting…</span>';

export async function deliverMementoRecord(api, userId, record, { onProgress, signal } = {}) {
    const { deliverMemento } = await import("../media-delivery.js");
    return deliverMemento(api, userId, record, { onProgress, signal });
}

// Camera, review editing and uploads load on first use (outside the app shell).
const loadLiveCamera = () => import("../live-camera.js");
const cameraHaptic = (kind) => window.ValidPreferences?.haptic?.(kind);

// Voice notes are only ever recorded in the app, never picked from files.
// M4A goes straight to chat-media-uploads (unchanged). Browsers that can only
// record Opus send it through the server ingest when /config enables it.
// With neither, the mic button is hidden (syncVoiceComposer).
function voiceRecordingFormat(ingestEnabled = false) {
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") return null;
    const supported = (type) => { try { return MediaRecorder.isTypeSupported?.(type) === true; } catch (_) { return false; } };
    const direct = ["audio/mp4;codecs=mp4a.40.2", "audio/mp4"].find(supported);
    if (direct) return { mimeType: direct, ingest: false };
    if (!ingestEnabled) return null;
    const opus = ["audio/webm;codecs=opus", "audio/ogg;codecs=opus", "audio/webm"].find(supported);
    return opus ? { mimeType: opus, ingest: true } : null;
}

function formatClock(seconds) {
    const value = Math.max(0, Math.floor(Number(seconds) || 0));
    return `${Math.floor(value / 60)}:${String(value % 60).padStart(2, "0")}`;
}

function localLedgerDate(date = new Date()) {
    return [date.getFullYear(), String(date.getMonth() + 1).padStart(2, "0"), String(date.getDate()).padStart(2, "0")].join("-");
}

export function createChatsView({ chatDestinations, demoMode, contactsHost, memories, isBlocked, ensureBlocks, openChatFromElsewhere, openDetailScreen, closeDetailScreen, getForYou, root, api, getUser, getProfile = getUser, getConfig, presence, softHaptic, successHaptic, haptic, showToast, installSwipeBack, onUnreadChange, onPlay, notifications, onChatsLoaded, getFriends = null, offerAdds = null, openProfile = null, openForYouProfile = null, openGodMode = null, safety = null }) {
    const feedback = (kind) => (haptic || globalThis.ValidPreferences?.haptic)?.(kind);
    const attentionPriority = chat => chatAttentionPriority(chat, {
        dailyLedgerEnabled: dailyLedgerEnabled(),
        callsEnabled: getConfig()?.enable_calls === true && getConfig()?.enable_web_calls === true,
    });
    const store = createChatStore();
    const hiddenChats = createHiddenChats();
    const clearedHistory = createClearedHistory();
    const drafts = createDrafts();
    const messageWindow = createMessageWindow();
    const callsService = callService({ api, getUser, getConfig, getFriends, showToast });
    const calls = callsService.calls;
    const realtime = callsService.realtime;
    callsService.onCallChanged((call) => handleRealtimeEvent({ type: 'call_history_changed', chat_id: call.chat_id }));
    realtime.subscribe((event) => { if (activation) void handleRealtimeEvent(event); });
    let lastListLoad = 0;
    let activation = null;
    let linkHandler, linkCard, linkCards, storyCard;
    let selectedMementoFile = null;
    let selectedMementoSecondaryFile = null;
    let selectedMementoSourceFile = null;
    let selectedMementoSecondarySourceFile = null;
    let selectedMementoPreview = null;
    let mementoFrontIsPrimary = false; // the two views were swapped: the second photo is big
    let mementoFirstSide = null;
    let mementoPreparationGeneration = 0;
    let mementoRequestId = null;
    let selectedChatMedia = null;
    let phoneCameraSince = 0; // when the phone's own menu began standing in for our camera
    let selectedChatMediaSourceFile = null;
    let selectedChatMediaPreview = null;
    let chatMediaPreparationGeneration = 0;
    let chatMediaPublishing = false;
    let chatMediaUploadRequestId = null;
    let chatMediaSendRequestId = null;
    let voiceRecorder = null;
    let voiceMode = false;
    let voicePermissionPending = false;
    let photoStickerMode = false;
    let stickerReactionFor = null; // the message the sticker library picks a reaction for
    let voiceRecordingStartedAt = 0;
    let voiceRecordingTimer = null;
    let discardVoiceRecording = false;
    const viewOnceSessionByMessage = new Map();
    const viewOnceStates = new Map();
    let replayHoldTimer = null;
    let replayHoldTarget = null;
    let replaySuppressClick = false;
    let mediaOpenGeneration = 0;
    let ephemeralTimer = null;
    let ephemeralPaused = false;
    let ephemeralPointer = null;
    let historyReceipts = null;
    let receiptUser = null;
    let sharedHistoryLoading = false;
    let sharedHistoryError = '';
    let sharedHistorySaving = false;
    let sharedHistoryRevision = 0;
    const viewOnceRequestByMessage = new Map();
    const stickerRequestById = new Map();
    let stickerLibraryGeneration = 0;
    let stickerSending = false;
    let sharedMementoDraft = null;
    let viewedMessageId = null;
    let viewerSave = null;
    const savingMessages = new Map();
    let viewedMementoEntryId = null;
    let viewedMementoOwner = null;
    let viewedMementoPrimaryURL = null;
    let viewedMementoSwappedURL = null;
    let viewedMementoSide = null;
    let typingTimer = null;
    let typingSent = false;
    let roomGeneration = 0;
    let verifiedTitleVisit = null;
    // Back can re-read older room history. Keep only per-account version
    // cutoffs so a stale replay cannot restore rejected people or places.
    const reviewedPlans = new Map();
    function planVersionAllowed(m) {
        const reviewed = reviewedPlans.get(m?.plan_id);
        if (!reviewed) return true;
        const time = Date.parse(m?.plan?.updated_at);
        return time > reviewed.time || (time === reviewed.time && reviewed.allowed);
    }
    function roomPlanCards(items, visible) {
        const chat = store.state.detail?.chat, viewer = userId();
        if (!getConfig()?.plans_enabled || chat?.id !== store.state.activeChatId) return;
        return planCards(items, chat, viewer, id => isBlocked(viewer, id), visible, planVersionAllowed);
    }
    // HangoutExplainedGate: what a Hangout is, said once per account on this
    // device, until the person closes it or leaves the room.
    let explainedIn = null;
    function explainsHangout() {
        const key = `valid:hangout-explained:${userId()}`;
        try {
            if (!localStorage.getItem(key)) {
                localStorage.setItem(key, "1");
                explainedIn = roomGeneration;
            }
        } catch { /* Without storage the usual tip shows. */ }
        return explainedIn === roomGeneration;
    }
    const cardHangout = planId => getConfig()?.plans_memento_enabled === true
        ? { pics: addedPics(store.messages(), planId, userId()), explains: explainsHangout } : null;

    // "It's time" above the message box, once a room has a plan (plan-prompt.js).
    let planPrompt = null;
    function renderPlanPrompt() {
        if (planPrompt) return planPrompt();
        const enabled = () => getConfig()?.plans_memento_enabled === true;
        if (!enabled() || !store.messages().some(m => m.plan_message_role)) return;
        planPrompt = () => {};
        void import("./plan-prompt.js").then(({ createPlanPrompt }) => {
            planPrompt = createPlanPrompt({ slot: $(".chat-plan-prompt-slot"), messages: () => store.messages(), cards: roomPlanCards, userId, enabled, add: addToHangout });
            planPrompt();
        }).catch(() => { planPrompt = null; });
    }
    // The Hangout's page has both ways to add: the camera and the camera roll.
    async function addToHangout(planId) {
        if (openingCard) return;
        const visit = activation, viewer = userId(), generation = roomGeneration;
        openingCard = true;
        try {
            await syncSocial();
            await social?.openPlans({ hangoutId: planId, fromRoom: true, isCurrent: () => visit && visit === activation && visit.isCurrent() &&
                userId() === viewer && generation === roomGeneration && !document.hidden });
        } finally { openingCard = false; }
    }
    let openingCard = false;
    async function openChatPlan(target) {
        if (openingCard || !target.isConnected) return;
        const row = target.closest("[data-list-key]")?.dataset.listKey;
        const viewer = userId(), revision = api.sessionRevision, generation = roomGeneration;
        const chatId = store.state.activeChatId, visit = activation;
        const live = () => {
            const items = store.messages().filter(m => historyVisible(m));
            return roomPlanCards(items, [items.find(m => m.id === row)])?.get(row);
        };
        const card = live();
        if (!card?.plan) return;
        if (target.dataset.chatPlanAction === "hangout") return addToHangout(card.plan.id);
        let snapshot = card.plan;
        const sameVisit = () => visit && visit === activation && visit.isCurrent() && userId() === viewer &&
            api.sessionRevision === revision && generation === roomGeneration && store.state.activeChatId === chatId;
        const current = () => sameVisit() && !document.hidden && chatsEnabled() && getConfig()?.plans_enabled === true &&
            live()?.plan === snapshot;
        function reconcile(result) {
            if (!sameVisit()) return;
            // A denial must also retire older copies which could resurface
            // after the latest notice expires. Preserve a newer socket update.
            const plan = result ? cardFromDetail(result, snapshot) : { id: snapshot.id, updated_at: snapshot.updated_at };
            const rows = store.messages().map(m => {
                if (m.plan_id !== snapshot.id || !m.plan) return m;
                const old = m.plan.updated_at === snapshot.updated_at || Date.parse(m.plan.updated_at) < Date.parse(snapshot.updated_at);
                return old ? { ...m, plan } : m;
            });
            reviewedPlans.set(plan.id, { time: Date.parse(plan.updated_at), allowed: !!result });
            snapshot = plan;
            store.replaceMessages(chatId, rows, store.state.messagePageByChat.get(String(chatId)));
            renderMessages(false, { preservePosition: true });
        }
        if (!current()) return;
        openingCard = true;
        try {
            await syncSocial();
            if (!current() || !target.isConnected) return;
            await social?.openPlans({ planId: card.plan.id, isCurrent: current, chatCard: {
                action: target.dataset.chatPlanAction, card,
                blocked: id => isBlocked(viewer, id),
                reconcile,
            } });
        } finally { openingCard = false; }
    }
    let recap;
    let openingRecap = false;
    async function openPlanRecap(target) {
        if (openingRecap || recap) return;
        const viewer = userId(), revision = api.sessionRevision, generation = roomGeneration;
        const chatId = store.state.activeChatId, visit = activation;
        const messageId = target.dataset.planRecap;
        const message = () => store.messages().find(m => m.id === messageId);
        const planId = message()?.plan_id;
        const current = () => {
            const chat = store.state.detail?.chat, row = message();
            return visit && visit === activation && visit.isCurrent() && !document.hidden &&
                userId() === viewer && api.sessionRevision === revision && generation === roomGeneration &&
                chatsEnabled() && getConfig()?.plans_enabled === true && store.state.activeChatId === chatId &&
                chat?.id === chatId && chat.status === "active" && chat.membership_status === "accepted" && !chat.has_viewer_blocked_member &&
                planVersionAllowed(row) && recapAvailable(row, chatId, viewer) && row.plan_id === planId && historyVisible(row);
        };
        if (!current()) return;
        openingRecap = true;
        try {
            const [{ openRecap }, ready] = await Promise.all([import("./plan-recap.js"), ensureBlocks({ feed: true })]);
            if (!current() || !target.isConnected) return;
            if (!ready) return showToast("Couldn't load the Hangout. Try again.");
            recap = openRecap({ viewer, api, planId, current, title: target.querySelector("strong").textContent,
                canShow: photo => {
                    if (isBlocked(viewer, photo.user_id)) return false;
                    const source = store.messages().find(m => m.id === photo.message_id);
                    return !source || (source.status === "active" && !source.view_once && historyVisible(source));
                },
                haptic: softHaptic, onClose: () => { recap = null; } });
        } catch {
            if (current()) showToast("Couldn't load the Hangout. Try again.");
        } finally { openingRecap = false; }
    }
    let historyLoading = null;
    let historyEdgeFocus = null;
    let chatListPlace = null;
    let historyError = null;
    let historyHasNewer = false;
    let messagesRevision = 0;
    let realtimeRefreshing = false;
    let pendingRealtimeEvent = null;
    const lateReactions = new Set(), reactionReads = new Map();
    let readWatermark = { chatId: null, sequence: 0 };
    let inviteMode = false;
    let outboxRetrying = null;
    let waveLogin = null;
    let outboxRetryTimer = null;
    let mediaOutboxRetrying = false;
    let mediaOutboxRetryTimer = null;
    let viewUserId = null;
    let historySweepTimer = null;
    let listRefreshTimer = null;
    const chatRefreshTimers = new Map();
    const refreshedMediaMessages = new Set();
    let viewerGestures = null;
    let reportingChat = false;
    // Chat camera sends start as View once (ChatMediaCaptureView.isViewOnce).
    let chatViewOnce = true;
    let viewOnceHintTimer = null;
    let chatMediaSaved = false;
    let mementoSaved = false;
    // Chats with a text the viewer's sends could not deliver, and in-flight sends.
    const failedChatIds = new Set();
    const sendingChatCounts = new Map();
    // Outbox records this tab is delivering right now; the retry loop leaves them alone.
    const deliveringRecordIds = deliveringMediaRecords;
    // The room's "New messages" boundary for this visit (ChatUnreadAnchorState).
    let unreadAnchor = { chatId: null, boundary: 0, dividerId: null, anchored: false };
    // The local Memento sends of today, by chat (the viewer's own post counts from Send).
    const mementoSentToday = new Map();
    let streakTicker = null;
    // New Chat (ChatCreationModel): mode, step, people, choices.
    let creation = null;
    // The shoot-first camera (CameraFirstFlowView: Camera tab, Story rail +)
    // and the Camera tab's Memento camera; null while the camera belongs to
    // the open chat. { startsWithStory, mementoAvailable, postedChatIds, mementoDay, onClose, onMementoSent }
    let shootFirst = null;
    let mementoFromTab = null;

    // ChatsTopBar: two 44 px slots a side keep the title centred. The right side
    // ([data-chat-header-actions]) is filled by the on-demand Friends (Add friends)
    // and Activity (the bell) modules. New chat floats above the tab bar (NewChatFloatingButton).
    root.innerHTML = `
        <div class="chat-shell">
            <button class="chat-compose-float" type="button" data-new-chat aria-label="New chat">${uiIcon('compose')}</button>
            <section class="chat-list-screen" data-chat-screen="list">
                <header class="chat-page-header"><div class="chat-header-side"><button class="chat-icon-button" type="button" data-focus-chat-search aria-label="Search chats" aria-expanded="false">${uiIcon('search')}</button></div><h1>Chats</h1><div class="connecting-label" role="heading" aria-level="1" aria-label="Connecting">${connectingWords}</div><div class="chat-header-side chat-header-actions" data-chat-header-actions></div></header>
                <form class="chat-search-form hidden" role="search"><label><span aria-hidden="true">${uiIcon('search')}</span><input type="search" maxlength="100" placeholder="Search chats &amp; messages" aria-label="Search chats &amp; messages" autocomplete="off" enterkeyhint="search"><button type="button" class="chat-search-clear" data-clear-chat-search aria-label="Clear search" hidden>${uiIcon('close')}</button></label><button type="button" data-cancel-chat-search>Cancel</button></form>
                <div class="chat-notification-nudge-slot" data-nudge-slot="inbox" hidden></div>
                <div class="chat-list-status" role="status"></div>
                <section class="chat-search-people hidden" aria-label="People"></section>
                <div class="chat-search-results hidden" aria-label="Chat search results"></div>
                <div class="chat-requests-slot"></div>
                <section class="chat-say-hi hidden" aria-labelledby="chatSayHiTitle"></section>
                <section class="chat-repeat-picks hidden" aria-live="polite"></section>
                <section class="chat-recent hidden" aria-label="Recent conversations"><h2>Recent</h2><div class="chat-recent-rail"></div><div class="pl-inbox" hidden></div></section>
                <div class="chat-list" aria-label="Conversations"></div>
                <div class="chat-list-page" hidden><span role="status"></span><button type="button" data-more-chats>Show more chats</button></div>
            </section>
            <section class="chat-create-screen hidden" data-chat-screen="create">
                <header class="chat-room-header chat-create-header"><button class="chat-create-back" type="button" data-create-back>Close</button><strong>New Chat</strong><span></span></header>
                <div class="chat-create-body">
                    <label class="chat-person-search"><span aria-hidden="true">${uiIcon("search")}</span><input type="search" placeholder="Search friends and groups" aria-label="Search friends and groups" autocomplete="off"></label>
                    <div class="chat-people-list"></div>
                    <div class="chat-group-details hidden"></div>
                    <p class="chat-create-status" role="status"></p>
                </div>
                <div class="chat-create-bar hidden"></div>
            </section>
            <section class="chat-draft-screen hidden" data-chat-screen="draft">
                <header class="chat-room-header"><button class="chat-back" type="button" data-draft-back aria-label="Back to chats">${uiIcon("back")}</button><button class="chat-draft-title" type="button" data-draft-title-button><strong data-draft-title></strong></button><span></span></header>
                <div class="chat-draft-body"></div>
            </section>
            <section class="chat-requests-screen hidden" data-chat-screen="requests">
                <header class="chat-room-header"><button class="chat-back" type="button" data-requests-back aria-label="Back to chats">${uiIcon("back")}</button><strong>Requests</strong><span></span></header>
                <div class="chat-requests-body"></div>
            </section>
            <section class="chat-invite-screen hidden" data-chat-screen="invite">
                <header class="chat-room-header"><button class="chat-back" type="button" data-chat-list aria-label="Back to chats">${uiIcon("back")}</button><strong data-invite-title>Chat invite</strong><span class="chat-invite-tools"><button class="chat-icon-button hidden" type="button" data-invite-more aria-label="More">${uiIcon("ellipsis-circle")}</button></span></header>
                <div class="chat-invite-body"></div>
            </section>
            <section class="chat-room-screen hidden" data-chat-screen="room">
                <header class="chat-room-header"><button class="chat-back" type="button" data-chat-list aria-label="Back to chats">${uiIcon("back")}</button><button class="chat-room-title" type="button" data-room-title><strong>Chat</strong><small>Loading…</small><span class="connecting-label"><span class="visually-hidden">Connecting</span>${connectingWords}</span></button><div class="chat-room-tools"><span class="chat-call-actions hidden"><button class="chat-icon-button" type="button" data-start-call="audio" aria-label="Start voice call">${uiIcon("phone")}</button></span><button class="chat-memento-toolbar hidden" type="button" data-open-memento-gallery aria-label="Mementos"></button><button class="chat-icon-button" type="button" data-chat-settings aria-label="Chat details">${uiIcon("ellipsis-circle")}</button></div></header>
                <div class="chat-active-call" data-active-chat-call hidden>
                    <i aria-hidden="true"></i><div><strong>Call in progress</strong><small hidden>Leave your other call to join</small></div>
                    <button type="button">Join call</button>
                </div>
                <div class="chat-invite-reminder hidden"></div>
                <div class="group-friends-slot" hidden aria-live="polite"></div>
                <div class="chat-room-status" role="status"></div>
                <div class="chat-timeline" role="list" aria-live="polite" aria-label="Messages"></div>
                <button class="chat-jump-latest hidden" type="button" data-jump-latest aria-label="Jump to the latest message"><span></span>${uiIcon('down')}</button>
                <div class="chat-typing hidden" aria-live="polite"><span class="chat-typing-dots" aria-hidden="true"><i></i><i></i><i></i></span><span class="chat-typing-text"></span></div>
                <div class="chat-notification-nudge-slot" data-pending-call-slot hidden></div>
                <div class="chat-notification-nudge-slot" data-nudge-slot="conversation" hidden></div>
                <div class="chat-plan-prompt-slot"></div>
                <div class="chat-memento-capture hidden"><button type="button" class="chat-memento-capture-button" data-open-memento aria-describedby="chatMementoCaptureHint"><img src="${MEMENTO_CAMERA_ART}" alt="" width="28" height="28" decoding="async"><span>Take a Memento</span></button><span class="visually-hidden" id="chatMementoCaptureHint">Opens the camera to share a photo with this chat</span></div>
                <div class="chat-reply-draft hidden"><div><strong></strong><span></span></div><button type="button" data-cancel-reply aria-label="Cancel reply">${uiIcon('close')}</button></div>
                <div class="chat-friendship-line hidden" role="note"></div>
                <div class="chat-room-alt-composer hidden"></div>
                <form class="chat-composer">
                    <div class="chat-memento-draft hidden">
                        <img alt="" decoding="async">
                        <span><strong></strong><small>Add an optional message</small></span>
                        <button type="button" data-remove-memento-draft aria-label="Remove Memento">${uiIcon("close-circle-filled")}</button>
                    </div>
                    <button class="chat-camera-button" type="button" data-open-chat-media aria-label="Open camera"><img src="${MEMENTO_CAMERA_ART}" alt="" width="30" height="30" decoding="async"></button>
                    <button class="chat-attachment-button" type="button" data-open-stickers aria-label="Send a sticker"><span class="native-sticker-icon" aria-hidden="true"></span></button>
                    <div class="chat-input-wrap"><textarea rows="1" maxlength="2000" placeholder="Message" aria-label="Message" enterkeyhint="send"></textarea><button type="button" class="chat-mic-button" data-record-voice aria-label="Record voice message" aria-description="Hold to record, slide left to cancel, or slide up to lock">${VOICE_GLYPH}</button></div>
                    <button class="chat-send-button" type="submit" aria-label="Send message">${uiIcon('send')}</button>
                    <section class="chat-voice-inline hidden" aria-label="Voice message"><button type="button" data-cancel-voice aria-label="Discard voice message">${uiIcon('trash-filled')}</button><div class="chat-voice-body"><p class="chat-voice-status" role="status"></p><canvas class="chat-voice-waveform" width="476" height="72" aria-hidden="true"></canvas><p class="chat-voice-hint"></p><audio class="chat-inline-audio" aria-label="Voice message preview" hidden></audio><div class="chat-voice-player" hidden><button type="button" data-voice-play aria-label="Play voice preview">${uiIcon('play')}</button>${voiceWaveMarkup([], '<input type="range" min="0" max="100" value="0" step="0.1" aria-label="Voice preview position">')}<small class="chat-voice-clock" aria-hidden="true">0:00</small><button type="button" class="chat-voice-speed" data-voice-speed aria-label="Playback speed 1×">1×</button></div><div class="chat-voice-preview-actions" hidden><button type="button" class="chat-voice-delete" data-delete-voice>${uiIcon('trash')}<span>Delete</span></button><button type="button" data-record-again>${uiIcon('retake')}<span>Record again</span></button><button type="button" class="chat-voice-send" data-send-voice aria-label="Send voice message">${uiIcon('arrow-up-circle-filled')}<span>Send</span></button></div></div><button type="button" data-stop-voice aria-label="Stop recording and preview">${uiIcon('stop')}${uiIcon('mic')}</button></section>
                </form>
            </section>
        </div>
        <dialog class="chat-sheet memento-sheet" data-memento-dialog aria-label="Today's Memento">
            <form class="memento-form">
                <header><button type="button" class="memento-close" data-close-memento aria-label="Close">${uiIcon('close')}</button><strong>Today's Memento</strong><span></span></header>
                <section class="live-camera" data-memento-camera hidden aria-label="Memento camera"></section>
                <div class="memento-review-content">
                <div class="memento-preview">${uiIcon('camera')}<p>Capture one real moment from today.</p></div>
                <p class="memento-swap-hint" hidden>Tap the small photo to swap</p>
                </div>
                <div class="memento-send-feedback" aria-live="polite" aria-atomic="true">
                <div class="memento-progress hidden"><span></span></div>
                <p class="memento-status" role="status"></p>
                </div>
                <div class="memento-review-actions">
                    <button class="memento-retake" type="button" data-retake-memento aria-label="Retake">${uiIcon('retake')}</button>
                    <button class="review-save" type="button" data-save-memento aria-label="Save"><span class="review-save-circle">${uiIcon('save-down')}</span><small>Save</small></button>
                    <button class="primary-button memento-publish send-pill" type="submit" disabled><span class="send-pill-title">Send</span>${uiIcon('send')}</button>
                </div>
                <button class="memento-more" type="button" data-memento-more aria-description="Choose more chats and friends for this Memento" hidden disabled>Send to more…</button>
            </form>
            <div class="camera-mode-bar" role="group" aria-label="Camera mode" hidden><button type="button" data-camera-mode="memento" aria-label="Memento">MEMENTO</button><button type="button" data-camera-mode="snap" aria-label="Camera">CAMERA</button></div>
        </dialog>
        <dialog class="chat-sheet chat-camera-sheet" data-chat-media-dialog aria-label="Send media">
            <form class="chat-media-form">
                <header><button type="button" data-close-chat-media aria-label="Close camera">${uiIcon('close')}</button><strong>Camera</strong><span></span></header>
                <section class="live-camera" data-chat-camera tabindex="-1" hidden aria-label="Message camera"></section>
                <section class="chat-media-editor">
                <div class="chat-photo-tools"><button type="button" data-retake-chat-photo>${uiIcon('retake')} Retake</button><span></span><button type="button" data-close-chat-media aria-label="Close camera">${uiIcon('close')}</button></div>
                <div class="chat-media-preview"><span aria-hidden="true">${uiIcon("plus")}</span><p>Choose a photo or video.</p></div>
                <div class="chat-review-tools" data-review-tools hidden><button type="button" data-photo-cutout aria-label="Make a sticker from this photo">${uiIcon('cutout')}</button><button type="button" data-photo-stickers aria-label="Open My Stickers"><span class="native-sticker-icon" aria-hidden="true"></span></button><button type="button" data-photo-text aria-label="Add or edit caption">${uiIcon('text')}</button><button type="button" data-photo-draw aria-label="Draw on this" aria-pressed="false"></button><button type="button" data-photo-sound hidden></button><button type="button" class="review-view-once" data-chat-view-once role="switch" aria-checked="true" aria-label="View once"><span class="view-once-glyph" aria-hidden="true"></span></button><div class="review-draw-tools" hidden></div><button type="button" data-undo-zoom aria-label="Undo zoom" hidden>${uiIcon('undo')}</button></div>
                <div class="view-once-hint" role="status" hidden></div>
                <p class="chat-media-send-count" hidden></p>
                <div class="chat-media-progress hidden"><span></span></div>
                <p class="chat-media-status" role="status"></p>
                <div class="chat-media-review-actions"><button type="button" class="review-save" data-save-chat-media aria-label="Save"><span class="review-save-circle">${uiIcon('save-down')}</span><small>Save</small></button><button type="button" class="review-send-chip" data-send-to-chip aria-description="Add My Story or more people"><span class="review-chip-avatar" aria-hidden="true"></span><strong></strong><span class="review-chip-plus" aria-hidden="true">${uiIcon('plus')}</span></button><button class="primary-button chat-media-publish send-pill" type="submit" aria-label="Send" disabled><span class="send-pill-copy" aria-hidden="true"><span class="send-pill-title">Send</span><small class="send-pill-subtitle">View once</small></span>${uiIcon('send')}</button></div>
                </section>
                <input class="chat-media-file-input" type="file" accept="image/*,video/mp4" hidden aria-label="Photo or video file">
            </form>
            <div class="camera-mode-bar" role="group" aria-label="Camera mode" hidden><button type="button" data-camera-mode="memento" aria-label="Memento">MEMENTO</button><button type="button" data-camera-mode="snap" aria-label="Camera">CAMERA</button></div>
        </dialog>
        <dialog class="chat-sheet chat-stickers-sheet" data-sticker-library-dialog aria-label="Send a sticker"><section class="chat-stickers-content"><header><button type="button" data-close-stickers>Close</button><strong>Send a Sticker</strong><button type="button" data-edit-stickers aria-pressed="false">Edit</button></header><p>Tap a sticker to send it in this chat.</p><p class="chat-sticker-status" role="status"></p><section class="chat-sticker-library"><input class="chat-sticker-file-input visually-hidden" type="file" accept="image/*" capture="environment"><div><small>Loading…</small></div></section></section></dialog>
        <dialog class="memento-days-sheet" data-memento-gallery-dialog aria-label="Mementos"></dialog>
        <dialog class="chat-sticker-maker" data-sticker-maker-dialog aria-label="Make a sticker">
            <form class="chat-sticker-maker-form">
                <header><button type="button" data-close-sticker-maker>Cancel</button><strong>Make a sticker</strong><span></span></header>
                <div class="chat-sticker-canvas">
                    <canvas tabindex="0" role="img" aria-label="Photo with selected sticker cutout" aria-describedby="chatStickerInstructions"></canvas>
                </div>
                <p id="chatStickerInstructions">A center cut works with a keyboard or screen reader. On a touch screen or mouse, draw one complete loop around the person or object to refine it.</p>
                <p data-sticker-maker-status role="status"></p>
                <div class="chat-sticker-maker-actions">
                    <button type="button" data-reset-sticker-cut disabled>Reset to center cut</button>
                    <button class="primary-button" type="submit" data-haptic="medium" data-save-sticker disabled>Save and send</button>
                </div>
            </form>
        </dialog>
        <dialog class="chat-sheet" data-chat-settings-dialog aria-label="Chat settings"><div class="chat-settings-content"></div></dialog>
        <dialog class="chat-sheet" data-chat-reactors-dialog aria-label="Message reactions"></dialog>
        <dialog class="chat-sheet" data-chat-readers-dialog aria-label="Read receipts"></dialog>
        <dialog class="chat-media-viewer" data-chat-media-viewer aria-label="Chat media" aria-describedby="chatViewerHint"><span class="visually-hidden" id="chatViewerHint">Drag down to close. Pinch or double-tap to zoom.</span><button type="button" data-close-media aria-label="Close">${uiIcon('close')}</button><button type="button" data-viewer-save hidden>${uiIcon("bookmark")}<span></span></button><button type="button" data-viewer-phone hidden></button><small data-viewer-save-error role="alert" hidden></small><div class="chat-viewer-stage"><div class="chat-photo-track"><div class="chat-viewer-media"><img class="chat-viewer-placeholder" alt="" aria-hidden="true" hidden><img alt="" hidden><video playsinline controls hidden></video>${mementoSideMarkup}<div class="chat-viewer-overlay" hidden></div></div></div>${mementoLineMarkup}</div><progress class="chat-ephemeral-progress" max="1" value="0" aria-label="Media time remaining" hidden></progress><small class="chat-capture-note" hidden>Screenshots aren’t detected on the web</small><button type="button" data-pause-ephemeral aria-label="Pause media" hidden>${uiIcon("pause")}</button><p></p><div class="chat-viewer-actions"><button type="button" data-swap-viewed-memento aria-label="Swap front and back photos" hidden>${uiIcon("swap")}<span>Swap views</span></button><button type="button" data-share-viewed-memento hidden>Send</button><button type="button" data-reply-viewed-media hidden>Reply</button><button type="button" data-react-viewed-media hidden>${uiIcon("heart")} React</button></div><div class="chat-viewer-memento-share" data-viewer-memento-share></div></dialog>`;

    // The camera, Memento and viewer sheets open over any tab (the Camera tab,
    // the Story rail's +), so they live outside the hidden Chats panel.
    const overlayHost = document.createElement('div');
    overlayHost.className = 'chat-overlay-host';
    overlayHost.append(...root.querySelectorAll(':scope > dialog'));
    document.body.append(overlayHost);
    const $ = (selector) => root.querySelector(selector) || overlayHost.querySelector(selector);
    const $$ = (selector) => [...root.querySelectorAll(selector), ...overlayHost.querySelectorAll(selector)];
    const stickerReactions = createStickerReactions({
        api, userId: () => getUser()?.id, emptyIcon: uiIcon("plus"),
        enabled: () => getConfig()?.chat_sticker_reactions_enabled === true,
        message: id => reactionTarget(groupOf(store.messages(), id).map(reactions.display)),
    });
    // Who reacted and who has seen a message (reactors.js), loaded ahead (warmSheets).
    const loadMessagePeople = () => import("./reactors.js");
    function messagePeople(options) {
        let people = null, turn = 0;
        return {
            close() { turn++; people?.close(); },
            sync() { people?.sync(); },
            show(scope) {
                if (people) return people.show(scope);
                const wanted = ++turn;
                void loadMessagePeople().then(({ bindMessagePeople }) => {
                    people ||= bindMessagePeople(options);
                    if (wanted === turn) people.show(scope);
                }).catch((error) => { if (wanted === turn && scope.current()) showToast?.(userMessage(error)); });
            },
        };
    }
    const messageReactors = messagePeople({
        dialog: $("[data-chat-reactors-dialog]"), api, ensureBlocks, isBlocked, openProfile, offerAdds,
        mark: stickerReactions.personMark, onDrawn: () => stickerReactions.paint(),
    });
    const messageReaders = messagePeople({
        dialog: $("[data-chat-readers-dialog]"), api, ensureBlocks, isBlocked, openProfile,
    });
    const notificationNudge = createNotificationNudge({
        notifications,
        getUserId: () => getUser()?.id,
        slots: {
            conversation: () => $('[data-nudge-slot="conversation"]'),
            inbox: () => $('[data-nudge-slot="inbox"]'),
        },
        showToast,
    });
    notificationNudge.bind();
    addEventListener("valid:web-push-status", () => notificationNudge.refresh());
    let mementoCamera = null;
    let mementoCameraToken = 0;
    async function ensureMementoCamera() {
        if (mementoCamera) return mementoCamera;
        const { createLiveCamera, ensureCameraStyles } = await loadLiveCamera();
        await ensureCameraStyles();
        // The Memento camera: back camera first, then the front one, with no
        // lenses, flip or library (MementoSequentialCameraView).
        mementoCamera ||= createLiveCamera({
            container: $('[data-memento-camera]'),
            maxDimension: 1600,
            haptic: cameraHaptic,
            memento: true,
            onCapture: async ([first, second], [side]) => {
                mementoFirstSide = side;
                $('[data-memento-dialog]').classList.remove('is-capturing');
                mementoFromTab?.day1?.phase?.("review", $('[data-memento-dialog]'));
                selectedMementoSourceFile = first;
                selectedMementoSecondarySourceFile = second || null;
                mementoFrontIsPrimary = false;
                await prepareSelectedMemento(first);
            },
            onFallback: () => {},
        });
        return mementoCamera;
    }
    // Initialize on first use so opening a chat never requests camera permission.
    let chatCamera = null;
    let cameraWarmed = false;
    let chatCameraToken = 0;
    let reviewEditor = null;
    let reviewEditorLoading = null;
    let chatMediaEncoded = null;
    function ensureReviewEditor() {
        reviewEditorLoading ||= Promise.all([import("../camera/review-editor.js"), loadLiveCamera().then((module) => module.ensureCameraStyles())])
            .then(([{ createReviewEditor }]) => (reviewEditor = createReviewEditor({
                preview: $('.chat-media-preview'),
                toolColumn: $('[data-review-tools]'),
                drawTools: $('[data-review-tools] .review-draw-tools'),
                api, showToast, haptic: cameraHaptic,
                isBusy: () => chatMediaPublishing,
                onChange: chatMediaEdited,
            })))
            .catch((error) => { reviewEditorLoading = null; throw error; });
        return reviewEditorLoading;
    }
    const photoStickers = createPhotoStickers($('.chat-media-preview'), { onChange: () => chatMediaEdited(), disabled: () => chatMediaPublishing });
    const voiceWaveform = createVoiceWaveform($('.chat-voice-waveform'));
    const voiceGesture = bindVoiceGesture($('[data-record-voice]'), {
        canStart: () => !voiceMode && !chatMediaPublishing && !requestBlocksMedia() && !chatAccessUnavailable() && !calls.isActive() && Boolean(voiceRecordingFormat(ingestEnabled(getConfig()))),
        begin: () => toggleVoiceRecording(), recording: () => Boolean(voiceRecorder),
        stop: () => stopVoiceRecorder(), discard: () => resetChatMediaComposer(),
        hint: (value, danger = false) => { $('.chat-voice-hint').textContent = value; $('.chat-voice-hint').classList.toggle('is-danger', danger); $('.chat-voice-inline').classList.toggle('is-held', Boolean(value) && value !== VOICE_LOCKED_HINT); },
        haptic: feedback,
    });
    const voiceAudio = $('.chat-inline-audio');

    // ---- A row's long-press menu (ChatInboxRowMenu) ------------------------
    // The rows with a menu: the viewer's own chats (invitations are answered
    // on their own screen). The menu's code loads on the first press.
    function rowMenuChat(target) {
        const row = target?.closest?.('.chat-list .chat-row');
        const chat = row && store.state.chats.find((item) => item.id === row.dataset.listKey);
        return chat?.membership_status === 'accepted' ? chat : null;
    }

    function bindRowMenuGestures(list, rowAt, open) {
        let pending = null;
        let suppressClickUntil = 0;
        const cancel = () => { clearTimeout(pending?.timer); pending = null; };
        list.addEventListener('pointerdown', (event) => {
            cancel();
            // Android can cancel the original pointer when the profile opens.
            // Never carry that hold's suppressed click into the next gesture.
            if (event.isPrimary) suppressClickUntil = 0;
            if (!event.isPrimary || event.button !== 0 || event.pointerType === 'mouse') return;
            const row = rowAt(event.target);
            if (!row || event.target.closest('.chat-inbox-action')) return;
            pending = { x: event.clientX, y: event.clientY, pointerId: event.pointerId, timer: setTimeout(() => {
                pending = null;
                suppressClickUntil = Infinity;
                void open(row);
            }, 400) };
        });
        list.addEventListener('pointermove', (event) => {
            if (pending && (event.pointerId !== pending.pointerId || Math.hypot(event.clientX - pending.x, event.clientY - pending.y) > 10)) cancel();
        });
        list.addEventListener('pointerleave', cancel);
        const finish = () => {
            cancel();
            if (suppressClickUntil === Infinity) suppressClickUntil = performance.now() + 400;
        };
        list.addEventListener('pointerup', finish);
        list.addEventListener('pointercancel', finish);
        // The press that opened the menu never opens the row as well.
        list.addEventListener('click', (event) => {
            if (suppressClickUntil !== Infinity && performance.now() >= suppressClickUntil) return;
            suppressClickUntil = 0;
            event.preventDefault();
            event.stopImmediatePropagation();
        }, true);
        list.addEventListener('contextmenu', (event) => {
            const row = rowAt(event.target);
            if (!row) return;
            event.preventDefault();
            // A touch long press also fires contextmenu: the timer opens it once.
            if (pending || suppressClickUntil === Infinity || performance.now() < suppressClickUntil) return;
            void open(row);
        });
    }
    bindRowMenuGestures($('.chat-list'), rowMenuChat, chat => openRowMenu(chat.id));
    bindRowMenuGestures($('.chat-search-people'),
        target => target.closest("[data-search-person]"),
        row => searchSession?.people?.showProfile(row));
    bindRowMenuGestures($('.chat-people-list'),
        target => creation?.friendActions?.profileRow(target),
        row => creation?.friendActions?.showProfile(row));

    // ChatInboxRowMenu.otherPerson: a 1:1's other member, when the row names them.
    function rowMenuPerson(chat) {
        if (isGroupChatSummary(chat)) return null;
        const member = (chat.member_previews || []).find((item) => item?.user_id && String(item.user_id) !== String(userId()));
        return member || null;
    }

    // Every change a menu action makes waits on the server; if the account
    // changed meanwhile (sign-out, session expiry, a switch), the answer
    // belongs to nobody on screen and is dropped: no patch, undo or alert.
    const stillOwner = (owner) => Boolean(owner) && String(userId() || '') === owner;

    function patchChatRow(chatId, patch, owner) {
        if (!stillOwner(owner)) return null;
        const chat = store.state.chats.find((item) => item.id === chatId);
        if (!chat) return null;
        const before = { ...chat };
        store.upsertChat({ ...chat, ...patch });
        renderChatList();
        return before;
    }

    let rowMenuOpen = false;
    async function openRowMenu(chatId) {
        const chat = store.state.chats.find((item) => item.id === chatId && item.membership_status === 'accepted');
        if (!chat || rowMenuOpen) return;
        rowMenuOpen = true;
        const owner = String(userId() || '');
        try {
            const menu = await import('./row-menu.js');
            feedback('medium');
            const isGroup = isGroupChatSummary(chat);
            const person = rowMenuPerson(chat);
            const showsUnread = Number(chat.regular_unread_count ?? chat.unread_count ?? 0) > 0 || chat.marked_unread === true;
            const choice = await menu.chooseFromSheet({
                title: chat.display_name,
                actions: menu.rowMenuActions({ isGroup, showsUnread, muted: chat.notification_level === 'muted', person }),
            });
            if (!choice || String(userId() || '') !== owner) return;
            await runRowMenuAction(choice, chat, { menu, isGroup, person, owner });
        } catch (_) {
            if (stillOwner(owner)) showToast?.(SAFETY_FLOWS_UNAVAILABLE);
        } finally {
            rowMenuOpen = false;
        }
    }

    async function rowMenuRefused(error, revert, owner) {
        if (!stillOwner(owner)) return;
        revert?.();
        renderChatList();
        const { alertSheet } = await import("../ui-dialogs.js");
        await alertSheet({ title: "Couldn't update chat", message: userMessage(error, "Try again.") });
    }

    async function runRowMenuAction(choice, chat, { menu, isGroup, person, owner }) {
        const chatId = chat.id;
        const uid = owner;
        if (choice === 'unread') {
            // One unread on the row and in the badge at once, until any read.
            const before = patchChatRow(chatId, {
                marked_unread: true,
                unread_count: Math.max(1, Number(chat.unread_count || 0)),
                regular_unread_count: Math.max(1, Number(chat.regular_unread_count || 0)),
            }, owner);
            try {
                const tz = encodeURIComponent(Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC');
                const server = await api.request(`/users/${uid}/chats/${chatId}/unread?timezone=${tz}`, { method: 'PUT' });
                if (server) patchChatRow(chatId, { marked_unread: server.marked_unread, unread_count: server.unread_count, regular_unread_count: server.regular_unread_count, last_read_sequence: server.last_read_sequence }, owner);
            } catch (error) { await rowMenuRefused(error, () => before && store.upsertChat(before), owner); }
            return;
        }
        if (choice === 'read') {
            // Read through the latest message; unopened snaps stay to open.
            const through = Math.max(Number(chat.last_read_sequence || 0), Number(chat.last_room_sequence || 0));
            const before = patchChatRow(chatId, { marked_unread: false, last_read_sequence: through, unread_count: 0, regular_unread_count: 0 }, owner);
            try { await api.markChatRead(uid, chatId, through); }
            catch (error) { await rowMenuRefused(error, () => before && store.upsertChat(before), owner); }
            return;
        }
        if (choice === 'mute' || choice === 'unmute') {
            const level = choice === 'mute' ? 'muted' : 'all';
            const before = patchChatRow(chatId, { notification_level: level }, owner);
            try {
                const server = await api.updateChatNotificationLevel(uid, chatId, level);
                if (server?.notification_level) patchChatRow(chatId, { notification_level: server.notification_level }, owner);
            } catch (error) { await rowMenuRefused(error, () => before && store.upsertChat(before), owner); }
            return;
        }
        if (choice === 'report') {
            if (person) {
                // A 1:1: the person report (it blocks them too); the row goes.
                const { reportPerson } = await import("../safety/index.js");
                const sent = await reportPerson({
                    api, viewerId: uid, reportedUserId: person.user_id,
                    firstName: person.first_name || displayMember(person),
                    photosEnabled: getConfig()?.enable_report_photos === true, userMessage,
                });
                if (sent && stillOwner(owner)) removeChatRow(chatId);
                return;
            }
            // A group: the chat report, then the offer to leave.
            const tools = await loadRoomTools();
            if (!tools) return void showToast?.(SAFETY_FLOWS_UNAVAILABLE);
            await tools.reportChatFlow({
                chatName: chat.display_name || "this chat", isGroup,
                api, viewerId: uid, photosEnabled: getConfig()?.enable_report_photos === true,
                submit: (reason, extra) => api.reportChat(uid, chatId, reason, extra),
                leave: () => leaveChatFromRow(chat, owner),
                showToast, haptic: feedback,
            });
            return;
        }
        if (choice === 'block' && person) {
            // The same in-place Block as everywhere (PersonActionsSheet): a failure stays in the sheet.
            if (await blockInSheet(person.first_name || displayMember(person), person.user_id) && stillOwner(owner)) removeChatRow(chatId);
            return;
        }
        if (choice === 'leave') {
            const confirmed = await menu.chooseFromSheet({
                title: menu.leaveTitle(isGroup), message: menu.leaveMessage(isGroup),
                actions: [{ value: 'confirm', label: menu.leaveLabel(isGroup), icon: isGroup ? 'leave' : 'trash', destructive: true }],
            });
            if (confirmed === 'confirm' && stillOwner(owner)) await leaveChatFromRow(chat, owner);
        }
    }

    function removeChatRows(remove) {
        const kept = store.state.chats.filter(row => !remove(row));
        const count = store.state.chats.length - kept.length;
        if (pages.more) pages.offset = Math.max(0, pages.offset - count);
        store.replaceChats(kept);
        renderChatList();
    }
    function removeChatRow(chatId) {
        removeChatRows(row => row.id === chatId);
    }

    // The row goes now and comes back if the server refuses; once it went,
    // what this browser kept for the room goes too.
    async function leaveChatFromRow(chat, owner) {
        if (!stillOwner(owner)) return;
        const revision = api.sessionRevision;
        removeChatRow(chat.id);
        try {
            presence?.invalidate();
            await api.leaveChat(owner, chat.id);
            presence?.invalidate();
            if (!stillOwner(owner)) return;
            historyReceipts?.forget(chat.id);
            store.state.messagesByChat.delete(String(chat.id));
            store.state.messagePageByChat.delete(String(chat.id));
            const records = await listChatTextOutbox(owner).catch(() => []);
            for (const record of records.filter((item) => item.chat_id === String(chat.id))) await removeChatTextOutbox(owner, record.client_request_id).catch(() => null);
        } catch (error) {
            if (revision !== api.sessionRevision) return;
            await rowMenuRefused(error, () => {
                // A whole-inbox rollback would erase pages loaded in the meantime.
                if (!store.state.chats.some(item => item.id === chat.id)) store.upsertChat(chat);
            }, owner);
        }
    }

    function pasteScope() {
        const owner = userId(), revision = api.sessionRevision, visit = activation, chatId = store.state.activeChatId;
        return () => {
            if (!owner || !chatId || userId() !== owner || api.sessionRevision !== revision || activation !== visit ||
                !visit?.isCurrent() || store.state.activeChatId !== chatId || roomScreen.classList.contains("hidden") ||
                voiceMode || sharedMementoDraft || shootFirst || selectedChatMedia || chatMediaPublishing) return false;
            const chat = store.state.detail?.chat;
            if (chat?.id !== chatId || chat.membership_status !== "accepted" || chat.read_only) return false;
            const mode = friendshipMode(chat);
            return mode.kind === "normal" && mode.messagesLeft == null && !chat.people_request_messages_held;
        };
    }

    const photoPaste = bindPhotoPaste({
        composer: $(".chat-composer"), scope: pasteScope, getConfig, showToast,
        preview: url => showMediaViewer(url, { label: "Preview selected photo" }),
        publish: sendPastedPhoto, sendText: () => !store.state.replyToMessageId && sendMessage(),
        keepText: () => {
            const owner = userId(), chatId = store.state.activeChatId;
            return text => {
                if (userId() === owner && store.state.activeChatId !== chatId && !drafts.get(owner, chatId)?.text) drafts.set(owner, chatId, { text });
            };
        },
        claim: file => Boolean(photoGroups?.active()) && (void photoGroups.add([file]), true),
    });

    // Several photos at once. The room draws a block that arrives either way;
    // choosing and sending one loads only where /config allows it.
    let photoGroups = null, photoGroupsLoading = null;
    function groupScope() {
        const owner = userId(), revision = api.sessionRevision, visit = activation, chatId = store.state.activeChatId;
        return () => {
            const chat = store.state.detail?.chat || store.state.chats.find(item => item.id === chatId);
            return Boolean(owner && chatId && userId() === owner && api.sessionRevision === revision && activation === visit && visit?.isCurrent()
                && store.state.activeChatId === chatId && !roomScreen.classList.contains("hidden") && !chatAccessUnavailable()
                && chat?.membership_status === "accepted" && !requestBlocksMedia(chat));
        };
    }
    function loadPhotoGroups() {
        photoGroupsLoading ||= import("./photo-group-send.js").then(({ createPhotoGroups }) => photoGroups = createPhotoGroups({
            api, store, userId, getUser, getConfig, showToast, composer: $(".chat-composer"),
            room: {
                scope: groupScope,
                render: () => renderMessages(false),
                progress: (groupId, value) => $(`[data-group-progress="${CSS.escape(groupId)}"]`)?.setAttribute("aria-valuenow", String(Math.round(value * 100))),
                sending: bumpSending,
                // The words and the reply leave the composer with the photos.
                takeComposer() {
                    const textarea = $(".chat-composer textarea"), body = textarea.value.trim(), replyId = store.state.replyToMessageId || null;
                    textarea.value = "";
                    resizeComposer();
                    stopTyping();
                    store.state.replyToMessageId = null;
                    if (draftRoom) draftRoom.replyId = null;
                    keepDraft();
                    renderReplyDraft();
                    return { body, replyId };
                },
                queued: (chatId) => {
                    if (store.state.activeChatId === chatId) renderMessages(true);
                },
                sendOne: (photo, current) => { photoPaste.hold(photo, current); return photoPaste.submit(); },
                async sent(chatId, caption) {
                    if (store.state.activeChatId === chatId) {
                        if (historyHasNewer) await openChat(chatId, { updateHistory: false, force: true, latest: true });
                        else renderMessages(false);
                        notificationNudge.sendConfirmed();
                    }
                    scheduleChatRowRefresh(chatId);
                    if (caption) await sendMessage(null, caption.id, { automatic: caption.saved });
                },
                async failed() { scheduleMediaOutboxRetry(await listChatMediaOutbox(userId()).catch(() => [])); },
                returnText(chatId, body) {
                    const textarea = $(".chat-composer textarea");
                    if (store.state.activeChatId !== chatId) return;
                    textarea.value = [body, textarea.value].filter(Boolean).join("\n");
                    resizeComposer();
                },
            },
        })).catch(() => { photoGroupsLoading = null; return null; });
        return photoGroupsLoading;
    }

    /** Blocks that couldn't be sent come back, even if choosing several has been turned off since. */
    async function restorePhotoGroups(chatId) {
        const waiting = photoGroupsEnabled(getConfig()) || (await listChatMediaOutbox(userId()).catch(() => []))
            .some((record) => record.kind === "chat_photo_group" && record.chat_id === String(chatId));
        if (waiting) (await loadPhotoGroups())?.restore(chatId);
    }

    // Interaction-only code loads with the first room, outside the app shell.
    let roomTools = null, cancelTimelineGestures;
    function loadRoomTools() {
        roomTools ||= import('./room-tools.js').then((tools) => {
            cancelTimelineGestures = tools.bindTimelineGestures($('.chat-timeline'), { width: TIME_REVEAL_WIDTH, actionsFor: messageGestures });
            roomVoice = tools.bindVoicePlayers(root, { composerAudio: voiceAudio, onChange: () => softHaptic?.(), renew: renewVoiceMessage });
            return { ...tools, voice: roomVoice };
        }).catch(() => { roomTools = null; return null; });
        return roomTools;
    }
    function syncVoiceComposer() {
        $('[data-record-voice]').classList.toggle('hidden', !voiceMode && !voiceRecordingFormat(ingestEnabled(getConfig())));
        $('.chat-composer').classList.toggle('voice-mode', voiceMode);
        $('.chat-voice-inline').classList.toggle('hidden', !voiceMode);
        const audio = $('.chat-inline-audio');
        const ready = voiceMode && selectedChatMedia?.kind === 'audio';
        audio.hidden = true;
        $('.chat-voice-player').hidden = !ready;
        $('[data-stop-voice]').hidden = !voiceRecorder;
        // The preview card's labeled row: Delete · Record again · Send.
        $('.chat-voice-preview-actions').hidden = !ready;
        $('[data-cancel-voice]').hidden = ready;
        $('.chat-voice-inline').classList.toggle('is-preview', ready);
        if (ready && audio.getAttribute('src') !== selectedChatMediaPreview) {
            audio.src = selectedChatMediaPreview;
            const seconds = Math.max(1, Math.round(selectedChatMedia.durationMs / 1000)), clock = $('.chat-voice-player .chat-voice-clock');
            clock.dataset.duration = seconds;
            clock.textContent = `0:00 · −${formatClock(seconds)}`;
            $$('.chat-voice-player .chat-voice-wave path').forEach(path => path.setAttribute('d', voicePath(voiceWaveform.bars())));
        }
        if (!voiceMode) { audio.pause(); audio.removeAttribute('src'); }
        $('[data-send-voice]').disabled = !ready || chatMediaPublishing;
        $('[data-cancel-voice]').disabled = chatMediaPublishing;
        $('[data-delete-voice]').disabled = chatMediaPublishing;
        $('[data-record-again]').disabled = chatMediaPublishing;
        if (voiceMode && !voiceRecorder) $('.chat-voice-status').textContent = $('.chat-media-status').textContent || (ready ? `${Math.max(1, Math.round(selectedChatMedia.durationMs / 1000))}s` : 'Voice message');
    }
    new MutationObserver(syncVoiceComposer).observe($('.chat-media-status'), { childList: true });
    // Leaving the app ends a recording as its preview, and a finished one stays
    // (ChatRoomView+Lifecycle). Only a wait for the microphone is given up.
    document.addEventListener('visibilitychange', () => {
        if (!document.hidden || !voiceMode) return;
        if (voicePermissionPending) return resetChatMediaComposer();
        voiceAudio.pause();
        if (voiceRecorder) { voiceGesture.reset(); stopVoiceRecorder(); }
    });
    // Notes stop for a recording, a call, and on the way out of the room.
    let roomVoice = null;
    function pauseRoomAudio() {
        roomVoice?.pauseAll();
        $$('audio').forEach(audio => audio.pause());
    }
    window.addEventListener('valid:call-joining', pauseRoomAudio);
    const panel = root.closest('.panel');
    if (panel) new MutationObserver(() => { if (panel.classList.contains('hidden') && voiceMode) resetChatMediaComposer(); }).observe(panel, { attributes: true, attributeFilter: ['class'] });
    function showChatMediaReview() {
        chatCameraToken++;
        chatCamera?.close();
        $('[data-chat-media-dialog]').classList.remove('is-capturing');
    }
    // Challenges use the camera themselves, so this one lets go of it until they close.
    async function exploreChallenges() {
        const token = chatCameraToken;
        const { openChallenges, loadChallenges } = await import('../weekly-game/challenges.js');
        await loadChallenges(api);
        // Gone, already open, or a photo was taken while this loaded.
        if (token !== chatCameraToken || !$('[data-chat-media-dialog]').open) return;
        chatCameraToken++;
        chatCamera?.close();
        openChallenges({
            onClose: () => { if ($('[data-chat-media-dialog]').open) void startChatCamera(); },
            onVideo: challengeVideo(),
            boards: challengeBoards(),
        });
    }
    const challengeBoards = () => getConfig()?.challenge_leaderboards_enabled === true ? api : null;
    // A finished round is reviewed and sent like any other video. Without the ingest only a short MP4 can be.
    const challengeVideo = () => ingestEnabled(getConfig()) ? async ({ file, durationMs, poster, game }) => {
        if (!$('[data-chat-media-dialog]').open) return;
        await prepareSelectedChatMedia(file, { durationMsHint: durationMs, poster });
        if (selectedChatMedia) selectedChatMedia.cameraChallenge = { game };
    } : null;
    // Filters people make (filters/index.js), behind the server's switch.
    let madeFilters = null, waitingFilter = null;
    const madeFiltersOn = () => getConfig()?.enable_web_make_a_filter === true;
    const loadMadeFilters = () => madeFilters ||= import('../filters/index.js').then(({ createCameraFilters }) => createCameraFilters({
        host: $('[data-chat-camera]'), camera: () => chatCamera, api, userId, getConfig, demoMode, haptic: feedback,
        toast: (words) => showToast?.(words), openProfile: openForYouProfile, openGodMode,
        isOpen: () => $('[data-chat-media-dialog]').open,
        challenges: getConfig().web_camera_games_enabled === false ? null : {
            lend: () => { chatCameraToken++; chatCamera?.close(); },
            giveBack: () => { if ($('[data-chat-media-dialog]').open) void startChatCamera(); },
            onVideo: challengeVideo(),
            boards: challengeBoards(),
        },
    })).catch((error) => { madeFilters = null; throw error; });
    const madeFilter = (action) => () => void loadMadeFilters().then(action).catch((error) => showToast?.(userMessage(error)));
    const wornFilter = () => chatCamera?.filters?.worn || null;
    // A photo taken with one in the shoot-first camera has its own controls in the review.
    let filterPhoto = null, photoControls = null;
    const loadPhotoControls = () => import('../filters/photo-actions.js').then((module) => (photoControls = module));
    function endFilterPhoto() { filterPhoto?.destroy(); filterPhoto = null; }
    async function showFilterPhoto(filter, current) {
        const { photoActions } = photoControls || await loadPhotoControls();
        if (!current()) return;
        filterPhoto = photoActions({ saved: chatMediaSaved, retake: () => void startChatCamera(), save: () => void saveChatMedia(), send: () => void sendFilterPhoto(filter), post: () => void sendShootFirst() });
        filterPhoto.setWorking(true);
        $('.chat-media-editor').append(filterPhoto.element);
    }
    /** What was just taken keeps the made filter it was taken with: it goes with a For You post, and its use is counted. */
    async function takeWith(filter, prepare, { photo = false } = {}) {
        const work = prepare(), generation = chatMediaPreparationGeneration, current = () => generation === chatMediaPreparationGeneration;
        const controls = photo && filter && shootFirst && !shootFirst.forYou && getConfig().camera_filter_create_enabled === true ? showFilterPhoto(filter, current).catch(() => {}) : null;
        await work;
        if (!filter || !current()) return;
        if (selectedChatMedia) selectedChatMedia.cameraFilterId = filter.id;
        await controls;
        if (!current()) return;
        if (!selectedChatMedia) return endFilterPhoto();
        filterPhoto?.setWorking(false);
        void loadMadeFilters().then((filters) => filters.captured()).catch(() => {});
    }
    function countFilterUse(media, places) {
        if (media?.cameraFilterId && places.length) void loadMadeFilters().then((filters) => filters.used(media.cameraFilterId, { video: media.kind === 'video', places })).catch(() => {});
    }
    async function startChatCamera() {
        if (chatMediaPublishing) return;
        resetChatMediaComposer();
        const token = ++chatCameraToken;
        const streamRequest = chatCamera ? null : cameraStreamRequest('user');
        $('[data-chat-media-dialog]').classList.add('is-capturing');
        try {
            if (!chatCamera) {
                const { createLiveCamera, ensureCameraStyles } = await loadLiveCamera();
                await ensureCameraStyles();
                chatCamera ||= createLiveCamera({
                    container: $('[data-chat-camera]'), singlePhoto: true, aspect: 'fill',
                    // iOS opens the message camera on the front camera.
                    initialFacing: 'user',
                    maxDimension: 3840,
                    haptic: cameraHaptic,
                    onCapture: ([bitmap]) => takeWith(wornFilter(), () => { showChatMediaReview(); return prepareSelectedChatMedia(bitmap); }, { photo: true }),
                    // The same switch as the app's Explore, and the web's own for its camera games.
                    onExplore: getConfig()?.camera_filter_directory_enabled !== true ? null
                        : madeFiltersOn() ? madeFilter((filters) => filters.explore()) : getConfig().web_camera_games_enabled !== false ? exploreChallenges : null,
                    onMakeFilter: madeFiltersOn() && getConfig().camera_filter_create_enabled === true ? madeFilter((filters) => filters.make()) : null,
                    onMadeFilter: madeFiltersOn() ? { held: (filter) => madeFilter((filters) => filters.held(filter))(), share: (filter) => madeFilter((filters) => filters.share(filter))() } : null,
                    onFallback: ({ failed }) => {
                        phoneCameraSince = failed ? Date.now() : 0;
                        void openLibrary();
                    },
                    recording: {
                        // Without the ingest only a small MP4 (Safari) can go straight up.
                        limitFor: (mimeType) => ingestEnabled(getConfig())
                            ? Number(getConfig()?.web_media_ingest_video_max_duration_ms) || 60_000
                            : mimeType.startsWith('video/mp4') ? 15_000 : 0,
                        onRecorded: ({ file, durationMs, poster }) => void takeWith(wornFilter(), () => { showChatMediaReview(); return prepareSelectedChatMedia(file, { durationMsHint: durationMs, poster }); }),
                    },
                });
            }
        } catch (_) {
            releaseStreamRequest(streamRequest);
            if (token !== chatCameraToken) return;
            phoneCameraSince = Date.now();
            showChatMediaReview();
            $(".chat-media-status").textContent = "The camera needs a connection to load. Choose a photo from your library instead.";
            return;
        }
        if (token !== chatCameraToken || !$('[data-chat-media-dialog]').open) return releaseStreamRequest(streamRequest);
        phoneCameraSince = 0;
        chatCamera.open({ stream: streamRequest });
        if (madeFiltersOn()) {
            const waiting = waitingFilter;
            waitingFilter = null;
            void loadMadeFilters().then((filters) => filters.opened(waiting)).catch(() => {});
            // Ready before a photo is taken, so its review starts with them.
            if (shootFirst) void loadPhotoControls().catch(() => {});
        }
        memoriesPage = await memories?.() || null;
        void memoriesPage?.paintCameraButton($('[data-chat-camera] [data-camera-library]')).catch(() => null);
    }
    // The Library button (VaultCameraButton): the phone's own picker, over
    // Memories and the Vault where the account has them.
    let memoriesPage = null;
    async function openLibrary() {
        const pick = () => $('.chat-media-file-input').click();
        if (memoriesPage) {
            chatCamera.cover(true);
            await memoriesPage.open({ camera: { pick, closed: () => chatCamera.cover(false) } });
        }
        pick();
    }
    $('[data-retake-chat-photo]').addEventListener('click', startChatCamera);
    async function startMementoCamera() {
        if (mementoPublishing) return;
        resetMementoComposer();
        const token = ++mementoCameraToken;
        const streamRequest = mementoCamera ? null : cameraStreamRequest('environment');
        $('[data-memento-dialog]').classList.add('is-capturing');
        try {
            await ensureMementoCamera();
        } catch (_) {
            releaseStreamRequest(streamRequest);
            if (token !== mementoCameraToken) return;
            $('[data-memento-dialog]').classList.remove('is-capturing');
            $(".memento-status").textContent = "The camera needs a connection to load. Reconnect and try again.";
            return;
        }
        if (token !== mementoCameraToken || !$('[data-memento-dialog]').open) return releaseStreamRequest(streamRequest);
        mementoCamera.open({ stream: streamRequest });
        mementoFromTab?.day1?.phase?.("capture", $('[data-memento-dialog]'));
        void showMementoPrompt(token);
    }
    // The Camera tab's Memento camera says who posted and the streak it keeps
    // (MementoCameraPromptHeader); from a chat, and on day one, its title.
    let mementoPrompt = null;
    async function showMementoPrompt(token) {
        const title = $('[data-memento-camera] .live-camera-title');
        const day = mementoFromTab && !mementoFromTab.day1 ? mementoFromTab.mementoDay : null;
        const shown = () => token === mementoCameraToken && Boolean(day);
        title.classList.remove('is-prompt');
        title.textContent = 'Memento';
        if (!day) return;
        const owner = userId(), today = localLedgerDate();
        if (mementoPrompt?.owner !== owner || Date.now() - mementoPrompt.at > 60_000) mementoPrompt = { owner, at: Date.now(), feed: api.getMementoWidgetFeed(owner).catch(() => null) };
        try {
            const [feed, { mementoCameraPrompt, mementoPromptMarkup }] = await Promise.all([mementoPrompt.feed, import('../memento/camera-prompt.js')]);
            if (!shown() || owner !== userId()) return;
            title.innerHTML = mementoPromptMarkup(mementoCameraPrompt(feed, day(), today), { escape: escapeChatHTML, photoURL: (url) => safeMediaURL(url, api) });
            title.classList.add('is-prompt');
        } catch (_) { /* The title stays. */ }
    }
    $('[data-retake-memento]').addEventListener('click', startMementoCamera);
    let searchGeneration = 0;
    let searchSession;
    // Where the list was read when search covered it.
    let searchReturn = null;
    function resetSearch() {
        searchGeneration++;
        searchSession?.controller.abort();
        searchSession = null;
        $('.chat-search-results').replaceChildren();
        $('.chat-search-form').classList.add('hidden');
        $('.chat-search-form input').value = '';
        $('.chat-search-results').classList.add('hidden');
        $('.chat-list').classList.remove('hidden');
        $('.chat-list-status').textContent = '';
        $('[data-focus-chat-search]').setAttribute('aria-expanded', 'false');
        $('[data-clear-chat-search]').hidden = true;
        searchSubmitted = false; searchResponse = null; searchError = ''; searchLoading = false;
    }
    function closeSearch() {
        // Search has its own history entry, so Android Back leaves it too.
        if (history.state?.chatSearch) history.back();
        resetSearch();
        renderRecentConversations();
        renderSayHi();
        if (searchReturn) {
            chatListPlace = { ...searchReturn, at: performance.now() };
            searchReturn = null;
            restoreChatListPlace();
        }
        $('[data-focus-chat-search]').focus({ preventScroll: true });
    }
    // Results follow the typing (ChatSearchResultsView); Return searches everything.
    $('.chat-search-form input').addEventListener('input', () => searchInput());
    $('[data-clear-chat-search]').addEventListener('click', () => {
        $('.chat-search-form input').value = '';
        searchInput();
        $('.chat-search-form input').focus();
    });
    $('[data-focus-chat-search]').addEventListener('click', () => {
        social?.cancelRecent();
        if (!searchCurrent()) {
            searchSession = { owner: userId(), revision: api.sessionRevision, controller: new AbortController() };
            if (getFriends) void startPeopleSearch(searchSession);
        }
        if ($('.chat-search-form').classList.contains('hidden')) {
            searchReturn = { top: window.scrollY, list: window.scrollY - chatListTop(), drawn: chatListDrawn };
            $('.chat-search-form').classList.remove('hidden');
            history.pushState({ validApp: true, panel: 'chats', chatSearch: true }, '', location.href);
            renderSearchResults();
            window.scrollTo(0, 0);
        }
        $('[data-focus-chat-search]').setAttribute('aria-expanded', 'true');
        $('.chat-search-form input').focus();
    });
    window.addEventListener('popstate', event => {
        if (!event.state?.chatSearch && !event.state?.sheet && !event.state?.detail && !event.state?.chatId
            && !$('.chat-search-form').classList.contains('hidden')) closeSearch();
    });
    $('[data-cancel-chat-search]').addEventListener('click', closeSearch);
    $('.chat-search-form').addEventListener('keydown', event => {
        if (event.key === 'Escape') { event.preventDefault(); closeSearch(); }
    });
    // Cutting a sticker out of a photo (sticker-maker.js), loaded ahead (warmSheets).
    let stickerMaker = null;
    const loadStickerMaker = () => stickerMaker ||= import("./sticker-maker.js").then(({ createStickerMaker }) => createStickerMaker({
        dialog: $("[data-sticker-maker-dialog]"),
        saveSticker: (file) => api.createSticker(file),
        onCreated: async (sticker) => {
            if (photoStickerMode) {
                const url = safeMediaURL(sticker.image_url, api);
                if (url) await photoStickers.add(url);
                return;
            }
            const reacting = Boolean(stickerReactionFor);
            if (reacting) reactWithSticker(sticker.id, sticker.image_url);
            await loadStickerLibrary();
            if (reacting) return;
            await sendSticker(sticker.id);
        },
        onUnconfirmed: async () => {
            $("[data-sticker-library-dialog]").showModal();
            await loadStickerLibrary();
            $(".chat-sticker-status").textContent = "We couldn't confirm that save. Check your stickers before trying again so you don't create a duplicate.";
        },
        softHaptic,
        successHaptic,
    })).catch((error) => {
        stickerMaker = null;
        throw error;
    });
    async function openStickerMaker(file) {
        const viewer = userId(), chatId = store.state.activeChatId;
        const maker = await loadStickerMaker();
        if (viewer === userId() && chatId === store.state.activeChatId) await maker.open(file);
    }
    // Sheets only a deliberate tap opens: fetched while the page is quiet, so that tap doesn't wait.
    function warmSheets() {
        if (navigator.connection?.saveData) return;
        const warm = () => { for (const load of [loadStickerMaker, loadMessagePeople, loadInvitationReview]) void load().catch(() => null); };
        if (typeof requestIdleCallback === "function") requestIdleCallback(warm, { timeout: 5_000 });
        else setTimeout(warm, 1_000);
    }
    const userId = () => getUser()?.id;
    const dailyLedgerEnabled = () => getConfig()?.enable_chat_daily_ledger === true
        && getConfig()?.enable_web_mementos === true;
    // ChatRoomPlansLayer observes the confirmed daily row, never the optimistic bubble.
    let schoolOffer;
    function offerSchoolPost(previous) {
        const row = store.state.dailyRow;
        const enabled = () => dailyLedgerEnabled() && getConfig()?.plans_enabled === true
            && getConfig()?.plans_school_post_enabled === true;
        if (previous?.viewer_has_posted_today !== false || row?.viewer_has_posted_today !== true ||
            previous.ledger_date !== row.ledger_date || previous.chat_id !== row.chat_id || !enabled() ||
            !store.messages().some(m => m.kind === "system" && m.status === "active" && m.plan_id)) return;
        const owner = userId(), visit = activation, revision = api.sessionRevision;
        const current = () => enabled() && visit && visit === activation && visit.isCurrent() &&
            owner === userId() && revision === api.sessionRevision && row.chat_id === store.state.activeChatId &&
            store.state.detail?.chat?.membership_status === "accepted" && row.ledger_date === localLedgerDate();
        if (!current()) return;
        schoolOffer?.abort();
        const controller = schoolOffer = new AbortController();
        void import("../memento/school-offer.js").then(({ openSchoolOffer }) => openSchoolOffer({
            api, owner, row, controller, current, feedback, latest: () => store.state.dailyRow,
        })).catch(() => controller.abort());
    }
    // A chat never locks (ChatMementoRevealPolicy): only friends' Mementos from
    // today wait for the viewer's own. The server's view_gate_locked is ignored
    // in rooms, as iOS ignores it.
    const chatAccessUnavailable = () => false;

    // ---- Friends v2 room states (ChatRoomComposerMode.resolve) -------------
    // An unfriended 1:1 keeps its composer with a line above it, or shows
    // Follow back when they asked again; a request whose messages the server
    // holds shows the held line in place of the composer; a request to
    // someone who doesn't know the viewer counts its messages left.
    const friendshipEndedHere = new Set();
    const requestedAfterEndHere = new Set();
    const firstWord = (name) => String(name || "").trim().split(/\s+/)[0] || String(name || "");

    function pairFirstName(chat) {
        return firstWord(chat?.pair_display_name || chat?.display_name) || "them";
    }

    const mediaHeldMessage = "You can send photos and videos once they accept your request.";
    const awaitingAcceptance = chat => Number(chat.accepted_count || 0) < 2 &&
        (Number(chat.pending_count || 0) > 0 || chat.people_request === "requested");

    function friendshipMode(chat) {
        if (!chat || isGroupChat(chat) || chat.membership_status !== "accepted") return { kind: "normal" };
        const name = pairFirstName(chat);
        const awaiting = awaitingAcceptance(chat) ? name : null;
        const held = chat.people_request_messages_held === true && awaiting ? awaiting : null;
        const friendsOn = getConfig()?.friends_enabled === true;
        const ended = friendsOn && chat.friendship !== "friends" && (chat.friendship === "ended" || chat.read_only === true || friendshipEndedHere.has(chat.id));
        if (ended) {
            if (chat.friend_request === "incoming" || (!chat.friend_request && chat.friendship === "incoming")) return { kind: "endedIncoming", name };
            if (held) return { kind: "held", name: held };
            if (chat.friend_request === "outgoing" || (!chat.friend_request && chat.friendship === "requested") || requestedAfterEndHere.has(chat.id)) return { kind: "endedRequested", name };
            return { kind: "ended", name };
        }
        if (held) return { kind: "held", name: held };
        const left = chat.people_request_messages_left;
        return { kind: "normal", name, messagesLeft: awaiting && left != null ? Number(left) : null };
    }

    // A pending request may allow a limited number of texts and stickers.
    // Its remaining quota (including zero) never authorizes media.
    function requestBlocksMedia(chat = store.state.detail?.chat || store.state.chats.find(item => item.id === store.state.activeChatId)) {
        if (!chat || isGroupChat(chat)) return false;
        return awaitingAcceptance(chat) && (chat.people_request_messages_held === true || chat.people_request_messages_left != null);
    }

    // FriendsCopy.requestMessagesLeft
    function messagesLeftLine(left, name) {
        if (!(left >= 1)) return null;
        if (left === 1) return `1 more message until ${name} accepts`;
        if (left >= 3) return `You can send 3 messages until ${name} accepts`;
        return `${left} more messages until ${name} accepts`;
    }

    function renderFriendshipState() {
        const chat = store.state.detail?.chat || store.state.chats.find((item) => item.id === store.state.activeChatId);
        const mode = friendshipMode(chat);
        const line = mode.kind === "ended" ? `You're no longer friends. A message asks ${mode.name} to follow you back.`
            : mode.kind === "endedRequested" ? `Waiting for ${mode.name} to follow you back`
            : mode.kind === "normal" ? messagesLeftLine(mode.messagesLeft, mode.name) : null;
        const lineNode = $(".chat-friendship-line");
        const lineMarkup = line ? `${uiIcon("person-badge-clock")}<span>${escapeChatHTML(line)}</span>` : "";
        if (lineNode.innerHTML !== lineMarkup) lineNode.innerHTML = lineMarkup;
        lineNode.classList.toggle("hidden", !line);
        const alt = $(".chat-room-alt-composer");
        const altMarkup = mode.kind === "held"
            ? `<p class="chat-held-composer">${uiIcon("lock-filled")}<span>${escapeChatHTML(`You can message ${mode.name} once they accept.`)}</span></p>`
            : mode.kind === "endedIncoming"
            ? `<div class="chat-ended-composer"><strong>You're no longer friends</strong><p>${escapeChatHTML(`${mode.name} wants to be friends again. Follow back to message each other.`)}</p><button type="button" class="chat-invite-accept" data-follow-back-after-end ${followingBack ? 'disabled aria-busy="true"' : ""}>${followingBack ? "<span>…</span>" : `${uiIcon("check")}<span>Follow back</span>`}</button></div>`
            : "";
        if (alt.innerHTML !== altMarkup) alt.innerHTML = altMarkup;
        alt.classList.toggle("hidden", !altMarkup);
        $(".chat-composer").classList.toggle("hidden", Boolean(altMarkup));
        const restricted = requestBlocksMedia(chat);
        $(".chat-composer").classList.toggle("request-text-only", restricted);
        if (restricted) {
            if (voiceMode) resetChatMediaComposer();
            if (!shootFirst) $("[data-chat-media-dialog]").close();
            if (!mementoFromTab) $("[data-memento-dialog]").close();
            if (sharedMementoDraft) clearSharedMementoDraft();
        }
        photoPaste.revalidate();
    }

    let followingBack = false;
    // "Follow back" in an unfriended 1:1 they asked again in: friends again.
    async function followBackAfterEnd() {
        const chat = store.state.detail?.chat;
        if (!chat || followingBack) return;
        const other = String(chat.owner_user_id) !== String(userId()) ? chat.owner_user_id
            : (chat.member_previews || []).find((member) => String(member.user_id) !== String(userId()))?.user_id
            || (store.state.detail?.members || []).find((member) => String(member.user_id) !== String(userId()))?.user_id;
        if (!other) return;
        followingBack = true; renderFriendshipState();
        try {
            const tz = encodeURIComponent(Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC");
            await api.request(`/users/${encodeURIComponent(userId())}/people/requests/${encodeURIComponent(other)}/accept?timezone=${tz}`, { method: "POST" });
            friendshipEndedHere.delete(chat.id);
            requestedAfterEndHere.delete(chat.id);
            Object.assign(chat, { friendship: "friends", friend_request: null, read_only: false });
            successHaptic?.();
        } catch (error) {
            // ChatRoomView.acceptFriendAfterEnd: the room's "Couldn't update chat" alert.
            const { alertSheet } = await import("../ui-dialogs.js");
            void alertSheet({ title: "Couldn't update chat", message: userMessage(error, "Couldn't accept. Try again.") });
        } finally {
            followingBack = false;
            renderFriendshipState();
        }
    }
    const chatsEnabled = () => getConfig()?.enable_chats === true && getConfig()?.enable_web_chats === true;
    const storiesEnabled = () => getConfig()?.enable_stories === true && getConfig()?.enable_web_stories === true;

    function currentChatAppearance() {
        return loadChatAppearance(userId(), store.state.activeChatId);
    }

    function applyChatAppearance(appearance = currentChatAppearance()) {
        const room = $(".chat-room-screen");
        const settings = $("[data-chat-settings-dialog]");
        room.dataset.chatFont = appearance.font;
        room.dataset.chatColor = appearance.color;
        settings.dataset.chatFont = appearance.font;
        settings.dataset.chatColor = appearance.color;
    }

    function updateChatAppearance(change) {
        if (!userId() || !store.state.activeChatId) return;
        const appearance = saveChatAppearance(userId(), store.state.activeChatId, {
            ...currentChatAppearance(),
            ...change,
        });
        applyChatAppearance(appearance);
        renderSettings();
        softHaptic?.();
    }

    const mediaViewer = $('[data-chat-media-viewer]');
    mediaViewer.addEventListener('pointerdown', event => {
        if (!ephemeralTimer || event.target.closest('button')) return;
        ephemeralPointer = { x: event.clientX, y: event.clientY, at: performance.now() };
        setEphemeralPaused(true);
    });
    mediaViewer.addEventListener('pointerup', event => {
        if (!ephemeralPointer) return;
        const point = ephemeralPointer; ephemeralPointer = null;
        // Drag-to-dismiss belongs to the gesture module once it has loaded.
        const dragged = event.clientY - point.y > 90;
        if (dragged && viewerGestures) return;
        if (dragged || (performance.now() - point.at < 220 && Math.abs(event.clientY - point.y) < 12 && event.clientX > innerWidth / 2)) closeMediaViewer();
        else setEphemeralPaused(false);
    });
    mediaViewer.addEventListener('pointercancel', () => { ephemeralPointer = null; setEphemeralPaused(false); });
    $('.chat-timeline').addEventListener('scroll', () => scheduleVisibleHistory(), { passive: true });
    document.addEventListener('visibilitychange', () => {
        if (document.hidden) { keepDraft(); roomCall?.clear(); void historyReceipts?.leave(store.state.activeChatId); closeMediaViewer(); closeMessageActions(); stopTyping(); }
        else if (activation) {
            if (sayHiActive()) { renderSayHi(); void loadSayHi(); }
            void showRoomCall();
            void refreshSharedHistory(); requestAnimationFrame(recordVisibleHistory);
            social?.resumeMatches();
            void retryPendingMessages(null);
        } else resumeFeedWave();
        scheduleHistorySweep();
        reportActiveChat();
    });
    addEventListener('pagehide', () => { keepDraft(); void historyReceipts?.leave(); closeMediaViewer(); closeMessageActions(); stopTyping(); reportActiveChat(); });
    addEventListener('online', () => { void historyReceipts?.retry({ immediately: true }); void refreshSharedHistory(); });
    if (panel) new MutationObserver(() => {
        if (panel.classList.contains('hidden')) {
            void historyReceipts?.leave(); closeMediaViewer(); closeMessageActions();
            // Another tab replaced this room; typing and presence must not linger.
            if (store.state.activeChatId) leaveRoom();
        }
        else { void refreshSharedHistory(); requestAnimationFrame(recordVisibleHistory); }
        scheduleHistorySweep();
        reportActiveChat();
    }).observe(panel, { attributes: true, attributeFilter: ['class'] });

    // Expired history disappears at its deadline. One timer for the nearest
    // deadline in the open room, never a standing interval, and none while hidden.
    function scheduleHistorySweep() {
        clearTimeout(historySweepTimer);
        historySweepTimer = null;
        if (!store.state.activeChatId || document.hidden || root.closest('.hidden')) return;
        const now = Date.now();
        const next = store.messages().reduce((soonest, message) => {
            const at = Date.parse(message.history_expires_at);
            return message.kind !== 'memento' && Number.isFinite(at) && at < soonest ? at : soonest;
        }, Infinity);
        if (!Number.isFinite(next)) return;
        historySweepTimer = setTimeout(() => {
            historySweepTimer = null;
            if (store.state.activeChatId && store.messages().some(message => !historyVisible(message))) renderMessages(false, { preservePosition: true });
            else scheduleHistorySweep();
        }, Math.min(2_147_000_000, Math.max(250, next - now + 50)));
    }

    // The shell forwards this to the service worker so an open, visible room
    // does not also raise a notification for its own messages.
    let reportedChatId;
    function reportActiveChat() {
        const roomVisible = !document.hidden && !root.closest('.hidden') && !$('[data-chat-screen=room]').classList.contains('hidden');
        const chatId = roomVisible && store.state.activeChatId ? String(store.state.activeChatId) : null;
        if (chatId === reportedChatId) return;
        reportedChatId = chatId;
        if (chatId) document.documentElement.dataset.activeChatId = chatId;
        else delete document.documentElement.dataset.activeChatId;
        window.dispatchEvent(new CustomEvent('valid:active-chat', { detail: { chatId } }));
    }
    root.addEventListener('pointerdown', event => {
        const target = event.target.closest('[data-replay]');
        if (target) delete target.dataset.haptic;
        if (!target || target.disabled || viewOnceStates.get(target.dataset.openViewOnce)?.armed) return;
        replaySuppressClick = false; replayHoldTarget = target;
        replayHoldTimer = setTimeout(() => {
            if (!target.isConnected) return;
            viewOnceStates.set(target.dataset.openViewOnce, { armed: true });
            target.classList.add('armed'); target.querySelector('strong').textContent = 'Tap to replay';
            target.setAttribute('aria-label', `${target.classList.contains('video') ? 'Video' : 'Photo'} · Tap to replay`);
            // The release opens nothing, so its click adds no tick.
            replaySuppressClick = true; target.dataset.haptic = 'manual'; feedback('heavy');
        }, 450);
    });
    for (const event of ['pointerup', 'pointercancel', 'pointerleave']) root.addEventListener(event, () => {
        clearTimeout(replayHoldTimer); replayHoldTimer = null; replayHoldTarget = null;
    });
    root.addEventListener("click", handleClick);
    overlayHost.addEventListener("click", handleClick);
    root.addEventListener("dblclick", handleMessageDoubleClick);
    // The room pops like a detail screen: it follows the finger over the chat
    // list and, when released past the threshold, leaves exactly like Back.
    installSwipeBack?.($(".chat-room-screen"), backFromRoom, {
        onTrack: () => $(".chat-shell").classList.add("chat-swipe-reveal"),
        onSettle: () => $(".chat-shell").classList.remove("chat-swipe-reveal"),
    });
    const messageActions = bindMessageActions(root, { tick: () => softHaptic?.('selection'), onOpen: dialog => { softHaptic?.('medium'); stickerReactions.openRow(dialog); } });
    // Looked up once: these are read on every scroll frame of a room.
    const timelineElement = $('.chat-timeline');
    bindOpenedTimes(timelineElement);
    const watchRoomClock = createRoomClock(() => { if (store.state.activeChatId && activation?.isCurrent()) renderMessages(false); });
    const jumpLatest = $('[data-jump-latest]');
    const jumpLatestText = $('[data-jump-latest] span');
    const timelineScroll = createTimelineScroll(timelineElement, {
        onEdge: direction => void advanceHistory(direction),
        onPosition: updateLatestButton,
    });
    // ChatRoomNewMessagesPill floats 12px above whatever sits under the
    // timeline (composer, reply draft, notification card), however tall the
    // composer grows; a fixed offset let a 3-line draft cover it at 320x568.
    const roomScreen = $(".chat-room-screen"), roomTimeline = $(".chat-timeline");
    const placeJumpPill = () => {
        if (roomScreen.classList.contains("hidden")) return;
        const below = roomScreen.getBoundingClientRect().bottom - roomTimeline.getBoundingClientRect().bottom;
        setRuntimeStyles(roomScreen, { "--chat-below-timeline": `${Math.max(0, Math.round(below))}px` });
    };
    if (typeof ResizeObserver === "function") new ResizeObserver(placeJumpPill).observe(roomTimeline);
    $(".chat-composer").addEventListener("submit", sendMessage);
    $(".chat-search-form").addEventListener("submit", searchChats);
    $(".chat-composer textarea").addEventListener("input", () => { handleTypingInput(); resizeComposer(); });
    $(".chat-composer textarea").addEventListener("keydown", (event) => {
        // Hardware keyboards send with Enter (Shift+Enter adds a line); touch keyboards keep Return as a newline.
        if (event.key !== "Enter" || event.shiftKey || event.isComposing || !matchMedia("(hover: hover) and (pointer: fine)").matches) return;
        event.preventDefault();
        $(".chat-composer").requestSubmit();
    });
    // Tapping Send must not move focus off the composer (the keyboard stays up).
    $(".chat-send-button").addEventListener("mousedown", (event) => {
        if (document.activeElement === $(".chat-composer textarea")) event.preventDefault();
    });
    // Expired signed URLs (~15 minutes) fail every route; fetch fresh ones once per message.
    $(".chat-timeline").addEventListener("error", (event) => {
        const image = event.target;
        if (!(image instanceof HTMLImageElement) || !image.dataset.messageMedia || !image.classList.contains("media-placeholder")) return;
        const message = store.messages().find((item) => item.id === image.dataset.messageMedia);
        if (message) void refreshMessageMedia(message);
    }, true);
    $(".chat-person-search input").addEventListener("input", () => { if (creation && !creation.loading) renderCreationPeople(); });
    $(".chat-create-screen").addEventListener("input", event => {
        if (!creation) return;
        if (event.target.matches('[data-group-name]')) { creation.groupName = event.target.value; renderCreationBar(); }
        if (event.target.matches('[data-separate-message]')) creation.message = event.target.value;
    });
    $(".chat-create-screen").addEventListener("change", event => {
        if (!creation || !event.target.matches('[data-group-photo]')) return;
        const [file] = event.target.files || [];
        if (!file) return;
        if (creation.groupPhotoURL) URL.revokeObjectURL(creation.groupPhotoURL);
        creation.groupPhoto = file;
        creation.groupPhotoURL = URL.createObjectURL(file);
        renderGroupDetails();
    });
    $(".memento-form").addEventListener("submit", publishMemento);
    $("[data-memento-dialog]").addEventListener("close", resetMementoComposer);
    $('[data-memento-gallery-dialog]').addEventListener('close', () => {
        store.state.displayedDailyRow = store.state.dailyRow;
    });
    $("[data-memento-dialog]").addEventListener("cancel", (event) => {
        if (mementoPublishing) event.preventDefault();
    });
    $(".chat-media-file-input").addEventListener("change", selectChatMedia);
    $(".chat-sticker-file-input").addEventListener("change", selectStickerSource);
    $(".chat-media-form").addEventListener("submit", publishChatMedia);
    $("[data-chat-media-dialog]").addEventListener("close", resetChatMediaComposer);
    $("[data-chat-media-dialog]").addEventListener("close", () => finishCaptureFlow("snap"));
    $("[data-memento-dialog]").addEventListener("close", () => finishCaptureFlow("memento"));
    $('[data-chat-media-dialog]').addEventListener('cancel', event => { if (chatMediaPublishing) event.preventDefault(); });
    $("[data-chat-view-once]").addEventListener("click", () => {
        if (chatMediaPublishing) return;
        setChatViewOnce(!chatViewOnce, { hint: true });
        resetChatMediaRequestIds();
        feedback('light');
    });
    $('.chat-composer textarea').addEventListener('focus', () => $('.chat-room-screen').classList.add('composer-focused'));
    $('.chat-composer textarea').addEventListener('blur', () => $('.chat-room-screen').classList.remove('composer-focused'));
    $("[data-chat-media-viewer]").addEventListener("close", () => { if (!$("[data-chat-media-viewer]").open) { mediaOpenGeneration++; resetMediaViewerContents(); } });
    window.addEventListener("valid:capture-sent", (event) => { if (activation && event.detail?.chatId) scheduleChatRowRefresh(String(event.detail.chatId)); });
    window.addEventListener("online", () => {
        if (!activation) return resumeFeedWave();
        social?.resumeMatches();
        void retryPendingMessages(null);
        void retryPendingMediaUploads();
    });
    navigator.serviceWorker?.addEventListener?.("message", (event) => {
        if (event.data?.type === "valid-media-outbox-sync") void retryPendingMediaUploads();
    });

    const visiblePresenceNodes = new Set();
    const presenceObserver = new IntersectionObserver(entries => {
        for (const entry of entries) {
            if (entry.isIntersecting) visiblePresenceNodes.add(entry.target);
            else visiblePresenceNodes.delete(entry.target);
        }
        updatePresenceAudience();
    }, { threshold: 0.1 });
    const isGroupChat = chat => chat?.name != null || Number(chat?.accepted_count) + Number(chat?.pending_count) >= 3;
    function eligibleForPresence(chat) {
        return chat?.membership_status === 'accepted' && chat.status === 'active' && chat.has_viewer_blocked_member !== true;
    }
    function updatePresenceAudience() {
        if (!activation?.isCurrent?.()) return;
        const ids = [];
        const chat = store.state.detail?.chat;
        if (!$("[data-chat-screen=room]").classList.contains('hidden') && eligibleForPresence(chat)) ids.push(chat.id);
        for (const node of visiblePresenceNodes) {
            if (node.isConnected && node.getClientRects().length) ids.push(node.dataset.presenceWatch);
        }
        presence?.setWatched(ids);
    }
    function observePresence() {
        presenceObserver.disconnect();
        visiblePresenceNodes.clear();
        $$('[data-presence-watch]').forEach(node => presenceObserver.observe(node));
        updatePresenceAudience();
        renderPresence();
    }
    function renderPresence() {
        if (!presence) return;
        $$('[data-presence-dot]').forEach(node => {
            const active = presence.status(node.dataset.presenceDot).active;
            if (node.hidden === active) node.hidden = !active;
        });
        $$('[data-presence-label]').forEach(node => {
            const chat = store.state.chats.find(chat => chat.id === node.dataset.presenceLabel);
            const value = eligibleForPresence(chat) ? presence.status(chat.id, isGroupChat(chat)) : { label: '', active: false };
            if (node.textContent !== value.label) node.textContent = value.label;
            if (node.hidden === !!value.label) node.hidden = !value.label;
            if (node.classList.contains('is-active') !== value.active) node.classList.toggle('is-active', value.active);
        });
        if (store.state.detail?.chat) renderRoomPresence(store.state.detail.chat);
        $$('[data-presence-member]').forEach(node => {
            const member = presence.members(store.state.activeChatId).find(member => String(member.user_id) === node.dataset.presenceMember);
            const label = presenceLabel(member, presence.serverNow());
            const text = label || node.dataset.presenceFallback;
            if (node.textContent !== text) node.textContent = text;
            if (node.classList.contains('is-active') !== (label === 'Active now')) node.classList.toggle('is-active', label === 'Active now');
        });
    }
    presence?.subscribe(renderPresence);

    // The route keeps one view for the page's lifetime; a different account
    // must never see the previous account's inbox, rooms or timers.
    // A row menu or its Leave step open across a sign-out goes with it (ChatInboxRowMenu).
    // With them, the in-place Block sheet and the report steps a row menu opened.
    const closeRowMenus = () => document.querySelectorAll("dialog.chat-row-menu, dialog.chat-block-sheet, dialog.report-flow").forEach((dialog) => dialog.open ? dialog.close() : dialog.remove());

    let listGeneration = 0;
    // ChatNotificationBadgeStore, and the server's chat_badge_total_sql: unread
    // messages plus one for each waiting invitation. app.js counts it so at launch.
    const mainUnread = () => store.state.chats.reduce((total, chat) => total + (chat.membership_status === "invited" ? 1 : Number(chat.unread_count || 0)), 0);
    let social;
    let socialEpoch = 0;
    function resetSocial() {
        socialEpoch++;
        social?.reset();
        social = null;
    }
    async function syncSocial(refresh = false, visit) {
        const config = getConfig();
        if (!userId() || !activation || !config?.enable_chats || !config.enable_web_chats ||
            !(config.for_you_chat_enabled || config.plans_enabled || config.repeat_pick_connect_enabled)) {
            resetSocial();
            return;
        }
        const epoch = socialEpoch;
        try {
            const { createChatSocial } = await import("./social.js");
            if (epoch !== socialEpoch) return;
            social ||= createChatSocial({ $, api, userId, getProfile, mainUnread, isBlocked, ensureBlocks, getConfig, getForYou, softHaptic, openChat, demoMode, contactsHost,
                openChatFromElsewhere, openDetailScreen, closeDetailScreen, store, showToast,
                refreshRecent: renderRecentConversations, renderChatList,
                listVisible: () => activation?.isCurrent?.() && !store.state.activeChatId &&
                    !new URLSearchParams(location.search).has("chat") && !$(".chat-list-screen").classList.contains("hidden") });
            if (visit?.chatAccount && activation === visit) {
                void social.restoreAccount(() => activation === visit && visit.chatAccount());
            }
            // A For You message push for the profile Chats shows (routes/push-links.js).
            const push = activation === visit && visit?.forYouChat;
            if (push) {
                visit.forYouChat = null;
                if (store.state.activeChatId) leaveRoom();
                showScreen("list");
                void social.openInbox(push.identityId, push.wanted, { ...push.target, inboxBehind: true }).then(push.opened, () => push.opened(false));
            }
            await social.sync(refresh);
        } catch { /* A failed optional module must leave ordinary chats usable. */ }
    }
    window.addEventListener("valid:signed-out", () => {
        waveLogin = null;
        sayHi.reset();
        renderSayHi();
        resetChatPages();
        reviewedPlans.clear();
        photoPaste.clear();
        photoGroups?.reset();
        closeCreation();
        requestsView?.reset();
        resetSearch();
        clearInvitation();
        closeGroupFriends();
        activation = null;
        resetSocial();
    });
    window.addEventListener("valid:for-you-profiles", () => void syncSocial());
    window.addEventListener("valid:config-refreshed", () => {
        if (sayHiActive()) { renderSayHi(); void loadSayHi(); }
        void syncSocial(true);
    });

    function resetForUser() {
        reviewedPlans.clear();
        closeGroupFriends();
        clearInvitation();
        resetSearch();
        resetSocial();
        listGeneration += 1;
        store.state.loadingList = false;
        resetChatPages();
        closeRowMenus();
        // A's answered requests never hide B's (ChatRequestsModel is per account).
        closeCreation();
        requestsView?.reset();
        closeDraft();
        friendshipEndedHere.clear();
        requestedAfterEndHere.clear();
        closePhoneNumberWarning();
        clearTyping();
        if (store.state.activeChatId) leaveRoom();
        // Opening the new account's drafts removes anyone else's.
        drafts.get(userId(), "");
        photoGroups?.reset();
        viewUserId = userId() ? String(userId()) : null;
        store.replaceChats([]);
        store.state.messagesByChat.clear();
        store.state.messagePageByChat.clear();
        for (const pendingId of mediaPreviews.keys()) releasePreview(pendingId);
        store.state.lastEventId = null;
        clearTimeout(outboxRetryTimer); outboxRetryTimer = null;
        clearTimeout(mediaOutboxRetryTimer); mediaOutboxRetryTimer = null;
        clearTimeout(listRefreshTimer); listRefreshTimer = null;
        for (const timer of chatRefreshTimers.values()) clearTimeout(timer);
        chatRefreshTimers.clear();
        refreshedMediaMessages.clear();
        readWatermark = { chatId: null, sequence: 0 };
        resetChatRows();
        $(".chat-list").innerHTML = "";
        $(".chat-recent-rail").innerHTML = "";
        $(".chat-recent").classList.add("hidden");
    }

    async function activate(context) {
        if ((userId() ? String(userId()) : null) !== viewUserId) resetForUser();
        if (searchSession) searchCurrent();
        social?.cancelRecent();
        ensureHistoryReceipts();
        activation = context;
        waveLogin = null;
        photoPaste.revalidate();
        photoGroups?.revalidate();
        if (chatDestinations && !linkHandler) {
            void Promise.all([import("./valid-link.js"), import("./link-cards.js")]).then(async ([{ createLinkHandler, renderLinkCard }, cards]) => {
                await cards.ensureCardStyles();
                if (!linkCard) linkCards = cards.createLinkCards({ api, timeline: roomTimeline, room: () => store.state.activeChatId, forYou: () => chatDestinations.forYouMayShow() ? getForYou() : null });
                linkCard = renderLinkCard;
                storyCard = cards.storyCardMarkup;
                linkHandler ||= createLinkHandler({
                    api, chatDestinations, getForYou, showToast, softHaptic, closeMessageActions,
                    room: () => store.state.activeChatId, visit: () => activation, generation: () => roomGeneration,
                    refreshCard: (kind, value) => linkCards.refresh(kind, value),
                });
            }).catch(() => {}); // Ordinary anchors still work when offline.
        }
        const inviteToken = context.takePlanInvite?.();
        if (inviteToken) void openPlanInvite(inviteToken, context);
        else void syncSocial(false, context);
        if (!(getConfig()?.enable_chats === true && getConfig()?.enable_web_chats === true)) {
            $(".chat-list-status").textContent = "Chats are not available yet.";
            return;
        }
        realtime.start();
        if (context.requestReview?.account()) {
            void startFriendsRequests({ fromFriends: true });
            requestsFromRequests = false;
            const { chat, card } = context.requestReview;
            delete context.requestReview;
            openInvitation({ ...chat, invitation_preview: null }, { friendsCard: card });
            return;
        }
        if (invitation?.fromFriends && sameInvitation(invitation) && history.state?.friendReview) return;
        // Back from a person held in New Chat restores the existing picker
        // (including search and selection). Explicit chat routes still win.
        if (currentCreation(creation) && creation.profileOpen) {
            creation.profileOpen = false;
            const route = new URLSearchParams(location.search);
            if (!inviteToken && !route.get("chat") && route.get("requests") !== "1") return;
        }
        // A new visit at the top of the page starts from the first rows again.
        // Never on the way back from a room: that returns to its place, also
        // when the browser put the page back at the top while the room was open.
        if (chatListPlaceIsFresh()) {
            if (!store.state.activeChatId && !new URLSearchParams(location.search).get("chat")) restoreChatListPlace();
        } else if (chatListDrawn > CHAT_LIST_FIRST && !store.state.activeChatId && window.scrollY < 1) {
            chatListDrawn = CHAT_LIST_FIRST;
            if (store.state.chats.length) drawChatRows();
        }
        const delivery = textSession();
        if (!store.state.chats.length || Date.now() - lastListLoad > REFRESH_MS) await loadChats();
        if (!delivery.current()) return;
        void retryPendingMediaUploads();
        void retryPendingMessages(null);
        // A photo saved while offline still tells its chat (save-to-phone.js).
        try {
            if (localStorage.getItem("valid:chat-save-notices")) void import("./save-to-phone.js").then(({ sendNotices }) => sendNotices({ api })).catch(() => null);
        } catch (_) { /* Storage is off: nothing was kept. */ }
        void startFriendsRequests();
        warmSheets();
        const requestedChatId = new URLSearchParams(location.search).get("chat");
        if (!requestedChatId && new URLSearchParams(location.search).get("requests") === "1") return void openRequests({ updateHistory: false });
        if (requestedChatId) await openChat(requestedChatId, { updateHistory: false });
        else {
            // Browser Back from a room lands here: run the same cleanup as the in-app back button.
            if (store.state.activeChatId) leaveRoom();
            store.state.detail = null;
            store.state.dailyRow = null;
            store.state.displayedDailyRow = null;
            store.state.dailyRowsByDate.clear();
            showScreen("list");
        }
    }

    async function refresh() {
        if (store.state.activeChatId) await openChat(store.state.activeChatId, { updateHistory: false, force: true });
        else {
            social?.refreshDiscovery(true);
            social?.resumeMatches();
            await loadChats();
        }
    }

    function showScreen(name) {
        if (name !== "room") { photoPaste.clear(); photoGroups?.clear(); roomCall?.clear(); pendingCall?.clear(); }
        if (name !== 'create') closeCreation();
        if (name !== 'room' && voiceMode) resetChatMediaComposer();
        // Leaving a friend request (Back) takes its open "…" sheet with it, unanswered.
        if (name !== 'invite' && invitation?.actionsOpen) document.querySelectorAll('dialog.safety-action-sheet[open]').forEach((dialog) => dialog.close());
        if (name !== "invite" && invitation) clearInvitation();
        // Leaving the list remembers where it was read; coming back returns there.
        const listScreen = $('[data-chat-screen=list]');
        const listWasShown = !listScreen.classList.contains("hidden");
        if (name !== "list" && listWasShown && listScreen.getClientRects().length) chatListPlace = { top: window.scrollY, list: window.scrollY - chatListTop(), drawn: chatListDrawn, at: 0 };
        $$('[data-chat-screen]').forEach((screen) => screen.classList.toggle("hidden", screen.dataset.chatScreen !== name));
        if (name === "list") {
            renderSayHi();
            void loadSayHi();
            social?.refreshDiscovery();
            social?.resumeMatches();
        }
        if (name === "list" && !listWasShown && chatListPlace) {
            chatListPlace.at = performance.now();
            restoreChatListPlace();
        }
        root.closest(".panel")?.classList.toggle("chat-room-open", name === "room");
        // A room's card is shown again on every open (openChat); leaving hides it.
        if (name !== "room") notificationNudge.roomHidden();
        notificationNudge.setInboxVisible(name === "list");
        if (name === "room") syncVoiceComposer();
        observePresence();
        reportActiveChat();
    }

    // Rows whose text the outbox could not deliver read "Didn't send · Tap to retry".
    async function refreshFailedChats() {
        const { owner, current } = textSession();
        const records = await listChatTextOutbox(owner).catch(() => []);
        if (!current()) return;
        failedChatIds.clear();
        for (const record of records) if (Number(record.attempts || 0) > 0) failedChatIds.add(String(record.chat_id));
    }

    // The server pages by raw offset. The lazy DOM below only draws a
    // window of the loaded rows, excluding hidden chats and invitations.
    const CHAT_PAGE_SIZE = 100;
    const pageSlot = $(".chat-list-page");
    const pageButton = $("[data-more-chats]");
    const moreObserver = new IntersectionObserver(entries => {
        if (entries.at(-1)?.isIntersecting && !pages.failed && !pages.manual) void loadMoreChats();
    }, { rootMargin: "0px 0px 600px" });
    let pages, reconcileAfterLoad, reconcileScheduled;
    function resetChatPages() {
        reconcileAfterLoad = reconcileScheduled = false;
        lastListLoad = 0;
        pages = { offset: 0, more: false, head: new Set() };
        syncChatPage();
    }
    resetChatPages();

    function syncChatPage() {
        moreObserver.disconnect();
        pageSlot.hidden = !pages.more;
        if (!pages.more) return;
        pageButton.disabled = !!pages.pending || store.state.loadingList;
        pageButton.textContent = pages.failed ? "Try again" : pages.pending ? "Loading chats…" : "Show more chats";
        pageSlot.querySelector("span").textContent = pages.failed ? "Could not load more chats." : "";
        if (!pageButton.disabled && !pages.failed && !pages.manual) moreObserver.observe(pageButton);
    }

    // `anyTab`: the list also feeds the tab's unread number, so a reconnect refreshes it from another tab.
    function sameInbox({ anyTab = false } = {}) {
        const generation = listGeneration, viewer = userId(), revision = api.sessionRevision;
        return () => viewer && viewer === userId() && String(viewer) === viewUserId && generation === listGeneration &&
            revision === api.sessionRevision && activation && (anyTab || activation.isCurrent()) && chatsEnabled();
    }

    function loadHead(rows) {
        const full = rows.length === CHAT_PAGE_SIZE;
        const head = new Set(rows.map(row => String(row.id)));
        const prior = store.state.chats;
        if (!full || pages.offset < CHAT_PAGE_SIZE) {
            pages = { offset: rows.length, more: full, head };
            store.replaceChats(rows);
            return;
        }
        // A full refresh is only the head. Keep displaced conversations
        // and pages already read. If an old tail row moved into the head,
        // overlap the next offset so a removal cannot skip a conversation.
        const promoted = prior.filter(row => head.has(row.id) && !pages.head.has(row.id)).length;
        const offset = Math.max(CHAT_PAGE_SIZE, pages.offset - promoted);
        const changed = rows.some(row => !pages.head.has(String(row.id)));
        // A new arrival can push the old end past the boundary. A gap
        // inside the refreshed range, however, is no longer in the inbox.
        const previous = [...pages.head];
        // A previously low row promoted to the very top isn't the boundary.
        const boundary = previous.indexOf(String(rows.at(-1).id));
        const lastShared = boundary >= 0 ? boundary : previous.findLastIndex(id => head.has(id));
        const dropped = new Set(previous.slice(0, lastShared + 1));
        const tail = prior.filter(row => !head.has(row.id) && !dropped.has(row.id));
        // Keep the in-flight offset read through an unchanged refresh;
        // changing its identity would discard and refetch the same page.
        if (changed) pages = { offset, head, more: true, failed: pages.failed };
        else pages.head = head;
        store.replaceChats([...rows, ...tail]);
    }

    async function loadMoreChats() {
        if (!pages.more || pages.pending || store.state.loadingList || store.state.activeChatId ||
            $(".chat-list-screen").classList.contains("hidden") || $(".chat-list").classList.contains("hidden")) return;
        const current = sameInbox();
        if (!current()) return;
        const cursor = pages;
        cursor.failed = cursor.manual = cursor.dirty = false;
        cursor.pending = true;
        syncChatPage();
        const known = new Set(store.state.chats.map(chat => chat.id));
        try {
            const response = await api.getChats(userId(), CHAT_PAGE_SIZE, cursor.offset);
            if (!current() || pages !== cursor || cursor.dirty) return;
            const rows = response.items || response;
            // Keep local changes and real-time summaries made during the
            // request, including invitations just declined or accepted.
            for (const chat of store.state.chats) known.add(chat.id);
            const added = rows.filter(row => !known.has(String(row.id)));
            cursor.offset += rows.length;
            cursor.more = rows.length === CHAT_PAGE_SIZE;
            cursor.manual = !added.length;
            store.replaceChats([...store.state.chats, ...added]);
            hiddenChats.reconcile(userId(), store.state.chats);
            onChatsLoaded?.(store.state.chats);
            renderChatList();
        } catch {
            if (current() && pages === cursor && !cursor.dirty) cursor.failed = true;
        } finally {
            cursor.pending = false;
            if (pages === cursor) syncChatPage();
        }
    }

    // An explicit refresh or reconnect can follow missed removals on any
    // loaded page. Rebuild only that range, never walk the entire inbox.
    async function reconcileChatPages(first, current) {
        const known = new Set(store.state.chats.map(chat => chat.id));
        const head = new Set(first.map(row => String(row.id)));
        const displaced = first.filter(row => !known.has(String(row.id))).length;
        const through = Math.max(pages.offset, known.size) + displaced;
        const rows = first.slice();
        let more = first.length === CHAT_PAGE_SIZE, failed = false;
        while (more && rows.length < through) {
            const limit = Math.min(CHAT_PAGE_SIZE, through - rows.length);
            try {
                const result = await api.getChats(userId(), limit, rows.length);
                if (!current()) return;
                const page = result.items || result;
                rows.push(...page);
                more = page.length === limit;
            } catch {
                if (!current()) return;
                // Only publish the verified prefix. Retry at its boundary.
                failed = true;
                break;
            }
        }
        const live = new Set(store.state.chats.map(chat => chat.id));
        const kept = rows.filter(row => !known.has(String(row.id)) || live.has(String(row.id)));
        pages = { head, offset: kept.length, more, failed };
        store.replaceChats(kept);
    }

    async function loadChats({ quiet = false, reconcile = !quiet } = {}) {
        if (!userId()) return;
        if (store.state.loadingList) {
            if (reconcile) reconcileAfterLoad = true;
            return;
        }
        const current = sameInbox({ anyTab: true });
        if (!current()) return;
        const generation = listGeneration;
        store.state.loadingList = true;
        syncChatPage();
        if (!quiet) $(".chat-list-status").textContent = store.state.chats.length ? "Refreshing…" : "Loading chats…";
        try {
            const response = await api.getChats(userId(), CHAT_PAGE_SIZE, 0);
            if (!current()) return;
            const first = response.items || response || [];
            if (reconcile && pages.offset > CHAT_PAGE_SIZE) await reconcileChatPages(first, current);
            else loadHead(first);
            if (!current()) return;
            hiddenChats.reconcile(userId(), store.state.chats);
            lastListLoad = Date.now();
            onChatsLoaded?.(store.state.chats);
            await refreshFailedChats();
            if (!current()) return;
            renderChatList();
            void loadSayHi();
            void syncSocial(true);
            if (store.state.activeChatId) renderMementoToolbar();
        } catch (error) {
            if (!current()) return;
            $(".chat-list-status").textContent = userMessage(error, "Could not load chats.");
        } finally {
            if (generation === listGeneration) {
                store.state.loadingList = false;
                syncChatPage();
                if (reconcileAfterLoad && current()) {
                    reconcileAfterLoad = false;
                    scheduleListRefresh(0, true);
                }
            }
        }
    }

    const callsEnabledForRows = () => getConfig()?.enable_calls === true && getConfig()?.enable_web_calls === true;

    // ---- Chat list rows (ChatListView is a lazy list) ------------------------
    // Only the leading rows of the inbox are drawn: enough for the first
    // screens, then more as the last drawn row nears the screen. The rows not
    // drawn yet keep their room as bottom padding, so the page height, the
    // scroll position and whatever sits under the list stay put while rows
    // arrive. Rows are never recycled while the list is being read; everything
    // else (search, unread totals, deep links, ordering) reads the store.
    const CHAT_LIST_FIRST = 12;
    const CHAT_LIST_AHEAD = 1200;
    let chatListDrawn = CHAT_LIST_FIRST;
    let chatListPitch = 94;
    let chatListTail = null;
    // The top margin counts a tail row that is already above the screen (a jump
    // far down the page) as near, so that case draws up to the screen as well.
    const chatListObserver = new IntersectionObserver(entries => {
        const entry = entries.at(-1);
        if (entry.target !== chatListTail || !entry.isIntersecting) return;
        growChatRows(entry.boundingClientRect.bottom, entry.rootBounds ? entry.rootBounds.bottom : window.innerHeight + CHAT_LIST_AHEAD);
    }, { rootMargin: `100000px 0px ${CHAT_LIST_AHEAD}px 0px` });
    // The observer answers a frame after the scroll. A jump past the drawn rows
    // (the scrollbar, End, a restored position) would show that frame empty, so
    // the scroll event itself draws the rows for where the page landed.
    window.addEventListener("scroll", () => {
        if (!chatListTail?.isConnected || !chatListTail.getClientRects().length) return;
        const bottom = chatListTail.getBoundingClientRect().bottom;
        if (bottom < window.innerHeight) growChatRows(bottom, window.innerHeight + CHAT_LIST_AHEAD);
    }, { passive: true });

    // Draws rows from the last drawn one (its bottom edge, in screen pixels)
    // down to `wantedBottom`, and learns the real row pitch on the way.
    function growChatRows(tailBottom, wantedBottom) {
        const list = $(".chat-list");
        const drawn = list.childElementCount;
        // The first two rows have been on screen, so their distance is the real
        // pitch (rows never shown yet only have their placeholder height).
        const pitch = drawn > 1 ? list.children[1].getBoundingClientRect().top - list.children[0].getBoundingClientRect().top : 0;
        if (pitch > 0) chatListPitch = pitch;
        chatListDrawn = drawn + Math.max(CHAT_LIST_FIRST, Math.ceil((wantedBottom - tailBottom) / chatListPitch) + 4);
        drawChatRows();
        observePresence();
    }

    // Invitations live in Requests (ChatListView.visibleChats: accepted only).
    const listedChats = () => store.state.chats.filter((chat) => chat.membership_status !== "invited");

    // The list leaves out chats this account hid on this device (Hide chat).
    const visibleListChats = () => listedChats().filter((chat) => !hiddenChats.isHidden(userId(), chat.id));

    function drawChatRows() {
        const list = $(".chat-list");
        const chats = visibleListChats();
        const drawn = Math.min(chats.length, chatListDrawn);
        reconcileKeyedElements(list, chats.slice(0, drawn).map((chat) => ({ key: chat.id, html: chatRowMarkup(chat) })), { keepElements: true });
        setRuntimeStyles(list, { "padding-bottom": drawn < chats.length ? `${Math.round((chats.length - drawn) * chatListPitch)}px` : null });
        const tail = drawn < chats.length ? list.lastElementChild : null;
        if (tail === chatListTail) return;
        chatListObserver.disconnect();
        chatListTail = tail;
        if (tail) chatListObserver.observe(tail);
    }

    function resetChatRows() {
        chatListObserver.disconnect();
        chatListTail = null;
        chatListDrawn = CHAT_LIST_FIRST;
        chatListPlace = null;
        setRuntimeStyles($(".chat-list"), { "padding-bottom": null });
    }

    // Where the list was when a room (or New Chat, or an invitation) covered
    // it: the page's scroll position and how many rows were drawn. Some
    // browsers put the page back at the top while the list is hidden, or when
    // they go back in history just after, so the place is put back by hand:
    // first the rows that cover it, then the scroll position. That position
    // is measured from the list, so the Say hi card or the Recent strip
    // changing height meanwhile moves no row; the top of the page stays the top.
    const chatListPlaceIsFresh = () => !!chatListPlace && (chatListPlace.at === 0 || performance.now() - chatListPlace.at < 2_000);
    function chatListTop() { return $(".chat-list").getBoundingClientRect().top + window.scrollY; }
    function restoreChatListPlace() {
        const place = chatListPlace;
        if (!place || !$('[data-chat-screen=list]').getClientRects().length) return;
        if (place.drawn > chatListDrawn || $(".chat-list").childElementCount < Math.min(place.drawn, store.state.chats.length)) {
            chatListDrawn = Math.max(chatListDrawn, place.drawn);
            if (store.state.chats.length) drawChatRows();
        }
        const top = place.top < 1 ? 0 : Math.max(0, chatListTop() + place.list);
        if (Math.abs(window.scrollY - top) > 1) window.scrollTo(0, top);
    }

    function renderChatList() {
        if (creation?.groups.length && currentCreation(creation)) {
            const available = new Set(creationGroups().map(chat => chat.id));
            const retained = creation.groups.filter(id => available.has(id));
            if (retained.length !== creation.groups.length) {
                creation.groups = retained;
                if (creation.message && creationRecipientCount()) creation.messagingEach = true;
                renderCreation();
            }
        }
        renderRecentConversations();
        renderSayHi();
        const list = $(".chat-list");
        $(".chat-list-status").textContent = "";
        renderRequestsRow();
        if (!$('[data-chat-screen="requests"]').classList.contains("hidden")) requestsView?.render();
        if (!visibleListChats().length) {
            resetChatRows();
            // Hidden while the Say hi card has someone to wave at (ChatListView).
            list.innerHTML = sayHi.visible().length || requestCount() ? "" : `<article class="chat-empty"><span class="chat-empty-icon" aria-hidden="true">${uiIcon("chat-pair-filled")}</span><h2>No chats yet</h2><button class="primary-button" type="button" data-new-chat>${uiIcon("compose")}<span>Start a chat</span></button></article>`;
        } else {
            drawChatRows();
        }
        onUnreadChange?.(mainUnread());
        observePresence();
        scheduleStreakTicker();
    }

    // The hourglass and countdowns move with the clock: redraw once a minute
    // while some chat's streak is at risk, never on a standing interval.
    function scheduleStreakTicker() {
        clearTimeout(streakTicker);
        streakTicker = null;
        const now = new Date();
        const room = store.state.detail?.chat;
        const atRisk = store.state.chats.some(chat => streakAtRisk(chat)) || streakAtRisk(room);
        if (!atRisk || !activation || document.hidden) return;
        const left = streakTimeLeft(true, now);
        const delay = left == null ? Math.max(1_000, nextMidnightWindowStart(now) - now) : 60_000 - (now.getSeconds() * 1000 + now.getMilliseconds()) + 50;
        streakTicker = setTimeout(() => {
            streakTicker = null;
            if (!$('[data-chat-screen=list]').classList.contains('hidden') && store.state.chats.length) drawChatRows();
            if (store.state.activeChatId) renderMementoToolbar();
            scheduleStreakTicker();
        }, Math.min(delay, 2_147_000_000));
    }

    function nextMidnightWindowStart(now) {
        const end = new Date(now);
        end.setHours(24, 0, 0, 0);
        return end.getTime() - 4 * 60 * 60_000;
    }

    function conversationAvatarMarkup(chat) {
        const isGroup = chat.name != null || chat.accepted_count + chat.pending_count >= 3;
        const photo = safeMediaURL(isGroup ? chat.chat_photo_url : chat.pair_profile_picture_url || chat.member_previews?.[0]?.profile_picture_url, api);
        const initial = String(chat.display_name || "").slice(0, 1).toUpperCase();
        if (photo) return mediaImageMarkup(photo, { initials: initial || "V" });
        if (!isGroup) return `<span>${escapeChatHTML(chat.display_name.slice(0, 1).toUpperCase())}</span>`;
        const members = (chat.member_previews || []).slice(0, 4);
        return `<span class="chat-avatar-mosaic" data-member-count="${members.length}" aria-hidden="true">${members.length ? members.map(member => {
            const image = safeMediaURL(member.profile_picture_url, api);
            const initial = displayMember(member).slice(0, 1).toUpperCase();
            return `<i class="chat-avatar-member">${image ? mediaImageMarkup(image, { initials: initial }) : escapeChatHTML(initial)}</i>`;
        }).join('') : uiIcon('group')}</span>`;
    }

    // ChatRecentStripOrder: active now first, then most recently active, then
    // inbox order. Decided when the list renders, never on a presence tick.
    function recentStripOrder(chats) {
        if (!presence) return chats;
        const now = presence.serverNow?.();
        const rank = chat => {
            if (!eligibleForPresence(chat) || now == null) return { tier: 2, at: 0 };
            const peers = presence.members(chat.id).filter(member => String(member.user_id) !== String(userId()));
            if (peers.some(member => Number.isFinite(member.active_until) && member.active_until > now)) return { tier: 0, at: 0 };
            const at = Math.max(0, ...peers.map(member => Number(member.last_active_at) || 0));
            return at > 0 ? { tier: 1, at } : { tier: 2, at: 0 };
        };
        const ranked = chats.map((chat, index) => ({ chat, index, ...rank(chat) }));
        return ranked.sort((a, b) => a.tier - b.tier || b.at - a.at || a.index - b.index).map(item => item.chat);
    }

    function renderRecentConversations() {
        const chats = recentStripOrder(recentConversations(store.state.chats));
        const down = social?.recentItems() || [];
        $(".chat-recent").classList.toggle("hidden", (!chats.length && !down.length) || !$(".chat-search-results").classList.contains("hidden"));
        const entries = chats.map(chat => {
            const isGroup = isGroupChatSummary(chat);
            const name = isGroup ? chat.display_name : (chat.pair_display_name || chat.display_name).split(/\s+/)[0];
            const unread = Math.max(0, Number(chat.unread_count) || 0);
            const hint = unread ? `${unread} unread` : "";
            const url = new URL(location.href);
            url.search = "";
            // Preserve the local demo context; deployed URLs only contain the route.
            const current = new URLSearchParams(location.search);
            if (current.get('demo') === '1') url.searchParams.set('demo', '1');
            url.searchParams.set('tab', 'chats');
            url.searchParams.set('chat', chat.id);
            const html = `<a data-haptic="light" class="chat-recent-link ${attentionPriority(chat) > 1 ? "attention" : ""}" aria-describedby="chat-presence-${escapeChatHTML(chat.id)}" data-presence-watch="${escapeChatHTML(chat.id)}" data-list-key="${escapeChatHTML(chat.id)}" data-open-chat="${escapeChatHTML(chat.id)}" href="${escapeChatHTML(url.pathname + url.search)}" aria-label="${escapeChatHTML(chat.display_name)}${hint ? `, ${escapeChatHTML(hint)}` : ""}"><span class="chat-recent-avatar">${conversationAvatarMarkup(chat)}<i class="chat-presence-dot" role="img" data-presence-dot="${escapeChatHTML(chat.id)}" aria-label="Active now" hidden></i>${unread ? '<i class="chat-recent-unread" aria-hidden="true"></i>' : ''}</span><span class="chat-recent-name">${escapeChatHTML(name)}</span><small id="chat-presence-${escapeChatHTML(chat.id)}" class="chat-presence-label" data-presence-label="${escapeChatHTML(chat.id)}" hidden></small></a>`;
            return { key: chat.id, html };
        });
        reconcileKeyedElements($(".chat-recent-rail"), [...down,...entries]);
    }

    // ---- Say hi (SayHiInboxCard / SayHiModel) -----------------------------
    const sayHiActive = () => activation?.isCurrent?.() && !document.hidden && !$(".chat-list-screen").classList.contains("hidden");
    const sayHi = createSayHi({
        api, userId, getConfig, isBlocked, active: sayHiActive, render: renderChatList, deliver: deliverWave, feedback,
    });

    // A first wave can create this view without ever opening the Chats tab.
    function resumeFeedWave() {
        if (waveLogin?.current() && chatsEnabled()) void retryPendingMessages(null);
    }

    async function deliverWave(entry) {
        if (!entry.current() || !await queueSeparateText(entry) || !entry.current()) return false;
        lastListLoad = 0;
        if (!activation) waveLogin = textSession();
        void retryPendingMessages(entry.chatId);
        return true;
    }

    async function loadSayHi() {
        if (!sayHiActive() || !chatsEnabled()) return;
        if (ensureBlocks && !await ensureBlocks()) return;
        await sayHi.load();
    }

    function renderSayHi() {
        const section = $(".chat-say-hi");
        const friends = sayHi.visible();
        const searching = !$(".chat-search-results").classList.contains("hidden");
        section.classList.toggle("hidden", !friends.length || searching);
        if (!friends.length) { section.innerHTML = ""; return; }
        section.innerHTML = `<header><h2 id="chatSayHiTitle">Say hi to friends on Valid</h2>${dismissSayHiButton}</header>${friends.map(sayHi.row).join("")}`;
    }

    async function sendSayHi(id) {
        const chat = await sayHi.send(id);
        if (!chat || !sayHiActive()) return;
        store.upsertChat(chat);
        renderChatList();
        scheduleChatRowRefresh(String(chat.id));
    }

    // ---- Search (ChatSearchResultsView) ------------------------------------
    let searchSubmitted = false;
    let searchResponse = null;
    let searchError = '';
    let searchLoading = false;

    function localSearchChats(query) {
        const terms = query.toLowerCase().split(/\s+/).filter(Boolean);
        if (!terms.length) return [];
        return store.state.chats.filter(chat => {
            const members = (chat.member_previews || []).flatMap(member => [displayMember(member), member.username || ""]);
            const corpus = [chat.display_name, chat.pair_display_name || "", chat.last_message_body || "", ...members].join(" ").toLowerCase();
            return terms.every(term => corpus.includes(term));
        });
    }

    // The inbox view survives sign-out. A late page must not redraw a
    // previous viewer's search, even on re-login to the same account.
    function searchCurrent(generation = searchGeneration) {
        if (generation !== searchGeneration || !searchSession) return false;
        if (searchSession.owner && searchSession.owner === userId() && searchSession.revision === api.sessionRevision) return true;
        resetSearch();
        return false;
    }

    const resultRow = (item, messageId = null) => `<article class="chat-row chat-search-row"><button class="chat-row-main" type="button" data-search-chat="${escapeChatHTML(item.chat_id)}" ${messageId ? `data-search-message="${escapeChatHTML(messageId)}"` : ''}><span class="chat-avatar-wrap"><span class="chat-avatar"><span>${escapeChatHTML(String(item.title || "C").slice(0, 1).toUpperCase())}</span></span></span><span class="chat-row-copy"><span class="chat-row-title"><strong>${escapeChatHTML(item.title || "Chat")}</strong></span><span class="chat-status-line plain"><span class="chat-status-text">${escapeChatHTML(item.snippet || item.subtitle || "")}</span></span></span></button></article>`;

    function nextSearchButton(type) {
        if (!searchResponse?.[type]?.next_cursor) return "";
        return `<button type="button" data-search-more="${type}" aria-describedby="chat-search-${type}">Show more</button>`;
    }

    function renderSearchResults() {
        const query = $(".chat-search-form input").value.trim();
        const results = $(".chat-search-results");
        $('[data-clear-chat-search]').hidden = !query;
        if ($(".chat-search-form").classList.contains("hidden")) {
            results.replaceChildren();
            results.classList.add("hidden");
            $(".chat-list").classList.remove("hidden");
            renderRecentConversations();
            renderSayHi();
            $(".chat-list-status").textContent = '';
            return;
        }
        const local = localSearchChats(query);
        const localIds = new Set(local.map(chat => chat.id));
        const remoteChats = (searchResponse?.chats?.items || []).filter(item => !localIds.has(String(item.chat_id || item.id)));
        const remoteMessages = searchResponse?.messages?.items || [];
        const hasChats = local.length || remoteChats.length || searchResponse?.chats?.next_cursor;
        const hasMessages = remoteMessages.length || searchResponse?.messages?.next_cursor;
        let html = '';
        if (hasChats) html += `<h2 id="chat-search-chats">Chats</h2>${local.map(chatRowMarkup).join('')}${remoteChats.map(item => resultRow(item)).join('')}${nextSearchButton("chats")}`;
        if (hasMessages) html += `<h2 id="chat-search-messages">Messages</h2>${remoteMessages.map(item => resultRow(item, item.id)).join('')}${nextSearchButton("messages")}`;
        if (!searchSubmitted && query.length >= 2) html += `<button type="button" class="chat-search-all" data-search-all><span class="chat-search-all-icon" aria-hidden="true">${uiIcon('text-search')}</span><span><strong>Search all chats &amp; messages</strong><small>Look through older message history for “${escapeChatHTML(query)}”</small></span>${uiIcon('arrow-right')}</button>`;
        if (searchError) html += `<p class="chat-search-loading" role="status">${escapeChatHTML(searchError)}</p><button type="button" data-search-all>Try again</button>`;
        else if (!hasChats && !hasMessages && (searchSubmitted || query.length < 2)) {
            html += searchLoading
                ? `<div class="chat-search-state" role="status"><p>Searching all chats and messages…</p></div>`
                : `<div class="chat-search-state" role="status"><span aria-hidden="true">${uiIcon('search')}</span><h3>${query.length < 2 ? "Keep typing" : "No results found"}</h3><p>${escapeChatHTML(query.length < 2 ? "Type at least two characters to search message history." : `No chats or messages matched “${query}”.`)}</p></div>`;
        } else if (searchLoading) html += `<p class="chat-search-loading" role="status">Searching all chats and messages…</p>`;
        results.innerHTML = html;
        results.classList.remove("hidden");
        $(".chat-list").classList.add("hidden");
        $(".chat-recent").classList.add("hidden");
        $(".chat-say-hi").classList.add("hidden");
        $(".chat-list-status").textContent = '';
    }

    async function startPeopleSearch(session) {
        const current = () => searchSession === session && searchCurrent() && activation?.isCurrent() && chatsEnabled();
        try {
            const friends = await getFriends();
            if (!friends?.enabled() || !current()) return;
            const { peopleSearch } = await import("./people-search.js");
            if (!current()) return;
            session.people = peopleSearch({
                current, api, owner: session.owner, signal: session.controller.signal, friends,
                input: $(".chat-search-form input"), host: $(".chat-search-people"),
                isBlocked, ensureBlocks, openProfile, feedback, showToast,
            });
        } catch { /* History search still works without the optional directory. */ }
    }

    function searchInput() {
        if (!searchCurrent()) return;
        searchSession.people?.update();
        searchGeneration++;
        searchSubmitted = false;
        searchResponse = null;
        searchError = '';
        searchLoading = false;
        renderSearchResults();
    }

    async function searchChats(event) {
        event?.preventDefault?.();
        if (!searchCurrent()) return;
        const query = $(".chat-search-form input").value.trim();
        if (query.length < 2) { searchSubmitted = true; renderSearchResults(); return; }
        const generation = ++searchGeneration;
        searchSession.query = query;
        searchSubmitted = true;
        searchResponse = null;
        searchLoading = true;
        searchError = '';
        renderSearchResults();
        try {
            const response = await api.searchChats(userId(), query, 8);
            if (!searchCurrent(generation)) return;
            searchResponse = response;
        } catch (error) {
            if (!searchCurrent(generation)) return;
            searchError = userMessage(error, "Could not search chats.");
        } finally {
            if (searchCurrent(generation)) { searchLoading = false; renderSearchResults(); }
        }
    }

    async function moreSearchResults(button) {
        const type = button.dataset.searchMore;
        const cursor = searchResponse?.[type]?.next_cursor;
        if (!cursor || button.disabled || !searchCurrent() || !["chats", "messages"].includes(type)) return;
        const generation = searchGeneration;
        const query = searchSession.query;
        button.disabled = true;
        button.textContent = "Loading…";
        try {
            const page = await api.searchContent(userId(), requestBody({
                query, scope: "personal", types: [type], cursorType: type, cursor,
                timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
            }));
            if (!searchCurrent(generation) || !button.isConnected) return;
            if (!Array.isArray(page?.[type]?.items)) throw new Error();
            const start = searchResponse[type].items.length;
            const next = appendPage(searchResponse, page, type);
            // Append in place: the other section may be loading or under a tap.
            const local = type === "chats" ? new Set(Array.from($$(".chat-search-results [data-open-chat]"), row => row.dataset.openChat)) : null;
            const rows = next[type].items.slice(start).filter(item => !local?.has(item.chat_id));
            button.insertAdjacentHTML("beforebegin", rows.map(item => resultRow(item, type === "messages" ? item.id : null)).join(""));
            searchResponse = next;
            if (!next[type].next_cursor || next[type].next_cursor === cursor) button.remove();
            else button.textContent = "Show more";
        } catch {
            if (searchCurrent(generation)) button.textContent = "Try again";
        } finally {
            button.disabled = false;
        }
    }

    async function openSearchResult(chatId, messageId = null) {
        if (!searchCurrent()) return;
        const url = new URL(location.href);
        url.searchParams.set("tab", "chats");
        url.searchParams.set("chat", chatId);
        if (messageId) url.searchParams.set("message", messageId);
        else url.searchParams.delete("message");
        history.pushState({ validApp: true, panel: "chats", chatId }, "", `${url.pathname}${url.search}`);
        await openChat(chatId, { updateHistory: false, force: Boolean(messageId) });
    }

    // ChatInboxListRow: avatar with the CHAT badge, name and streak, then the
    // status line; the right column keeps the unread capsule or a row button.
    // ChatTypingPresenceStore: who types where, each for 6 s after their last
    // event unless they stop first. Rows say it; the room names them.
    const TYPING_TIMEOUT_MS = 6_000;
    const typingByChat = new Map();

    function noteTyping(chatId, actorId, started) {
        const people = typingByChat.get(chatId) || new Map();
        clearTimeout(people.get(actorId));
        if (started) people.set(actorId, setTimeout(() => noteTyping(chatId, actorId, false), TYPING_TIMEOUT_MS));
        else people.delete(actorId);
        if (people.size) typingByChat.set(chatId, people); else typingByChat.delete(chatId);
        if (chatId === store.state.activeChatId) {
            if (started) store.state.typingUserIds.add(actorId); else store.state.typingUserIds.delete(actorId);
            renderRoomHeader(store.state.detail?.chat);
        }
        if (store.state.chats.some((chat) => chat.id === chatId)) drawChatRows();
    }

    function clearTyping() {
        for (const people of typingByChat.values()) for (const timer of people.values()) clearTimeout(timer);
        typingByChat.clear();
    }

    function rowTyping(chat, status) {
        if (status?.kind === "failed") return "";
        const text = typingPreviewText(chat, typingByChat.get(chat.id)?.keys());
        return text ? typingRowMarkup(text) : "";
    }

    function renderRoomTyping() {
        const indicator = $(".chat-typing");
        const members = new Map((store.state.detail?.members || []).map((member) => [String(member.user_id), displayMember(member)]));
        const text = roomTypingText([...store.state.typingUserIds].map((id) => members.get(String(id)) || "Someone"));
        indicator.querySelector(".chat-typing-text").textContent = text || "";
        indicator.classList.toggle("hidden", !text);
    }

    function chatRowMarkup(chat) {
        const avatar = conversationAvatarMarkup(chat);
        const invited = chat.membership_status === "invited";
        const callsEnabled = callsEnabledForRows();
        const sending = (sendingChatCounts.get(chat.id) || 0) > 0;
        const status = chatInboxStatus(chat, { callsEnabled, hasSendFailure: failedChatIds.has(chat.id) || photoGroups?.hasFailed(chat.id), isSending: sending, hidesHistoryPreview: !sending && clearedHistory.hidesPreview(userId(), chat) });
        const pending = !invited && Number(chat.unopened_view_once_count) > 0 && chat.next_view_once_room_sequence != null;
        const missed = !invited && callsEnabled && chat.unacknowledged_missed_call_id;
        const count = Number(chat.unopened_view_once_count);
        const trailing = missed ? `<button type="button" class="chat-inbox-action missed" data-return-missed-call="${escapeChatHTML(chat.id)}">${uiIcon(chat.unacknowledged_missed_call_media_type === 'video' ? 'video' : 'phone')} Call back</button>`
            : pending ? `<button type="button" class="chat-inbox-action" data-pending-media="${escapeChatHTML(chat.id)}" aria-label="View ${count} unopened ${count === 1 ? 'snap' : 'snaps'}"><i class="${chat.next_view_once_kind === 'video' ? 'video' : 'photo'}"></i>View ${count}</button>` : '';
        const unread = Math.max(0, Number(chat.regular_unread_count) || 0);
        const badge = trailing ? '' : unread ? `<b class="chat-unread" aria-label="${unread} unread messages">${unread > 99 ? '99+' : unread}</b>`
            : invited && chat.has_viewer_blocked_member === true ? `<span class="chat-row-warning" role="img" aria-label="Invitation includes a blocked person">${uiIcon("warning-filled")}</span>` : '';
        const attention = attentionPriority(chat) > 1;
        const presenceAttributes = eligibleForPresence(chat) ? `data-presence-watch="${escapeChatHTML(chat.id)}"` : "";
        return `<article class="chat-row ${attention ? "attention" : ""} ${invited ? "invitation" : ""} ${trailing ? 'has-inbox-action' : ''}" data-list-key="${escapeChatHTML(chat.id)}"><button class="chat-row-main" type="button" data-open-chat="${escapeChatHTML(chat.id)}"><span class="chat-avatar-wrap" ${presenceAttributes}><span class="chat-avatar">${avatar}</span>${eligibleForPresence(chat) ? `<i class="chat-presence-dot" role="img" data-presence-dot="${escapeChatHTML(chat.id)}" aria-label="Active now" hidden></i>` : ""}</span><span class="chat-row-copy"><span class="chat-row-title"><strong>${escapeChatHTML(chat.display_name)}</strong>${streakLabelMarkup(chat)}</span>${rowTyping(chat, status) || inboxStatusLineMarkup(status, chat)}</span><span class="chat-row-trailing">${badge}</span></button>${trailing}${chat.membership_status !== "accepted" ? "" : `<button class="chat-row-more" type="button" data-row-more="${escapeChatHTML(chat.id)}">More actions</button>`}</article>`;
    }

    async function openChat(chatId, { updateHistory = true, force = false, latest = false } = {}) {
        // Warm the camera module (precached) so the camera button opens at once.
        if (!cameraWarmed) {
            cameraWarmed = true;
            setTimeout(() => { void loadLiveCamera().then((module) => module.ensureCameraStyles()).catch(() => { cameraWarmed = false; }); }, 600);
        }
        // A push or a profile's Chat over Chat details goes to the room itself.
        if (store.state.activeChatId !== String(chatId)) detailsDialog.close();
        const chat = store.state.chats.find((item) => item.id === String(chatId));
        // A hidden chat opened again (search, a push) is back in the list.
        if (hiddenChats.isHidden(userId(), chatId)) { hiddenChats.unhide(userId(), chatId); renderChatList(); }
        // An invitation opens its review screen (ChatInvitationReviewView).
        if (chat?.membership_status === "invited") return openInvitation(chat, { updateHistory, overFriends: history.state?.fromFriends === true });
        const savedPosition = store.state.activeChatId === String(chatId) && !latest ? timelineScroll.capture() : null;
        const savedAnchor = savedPosition && !savedPosition.bottom
            ? savedPosition.anchors.map(anchor => rowFor(store.messages(), anchor.key)).find(Boolean) : null;
        if (store.state.activeChatId !== String(chatId)) {
            reactions.reset();
            photoPaste.clear();
            photoGroups?.clear();
            schoolOffer?.abort();
            store.state.typingUserIds.clear();
            // Someone already typing there (seen from the list) shows at once.
            for (const id of typingByChat.get(String(chatId))?.keys() || []) store.state.typingUserIds.add(id);
            $(".chat-typing").classList.add("hidden");
            void historyReceipts?.leave(store.state.activeChatId);
            // A room the server refused before may be asked again on a new visit.
            historyReceipts?.entered(String(chatId));
            viewOnceSessionByMessage.clear(); viewOnceStates.clear();
            closeMediaViewer();
            resetChatMediaComposer();
            $('[data-chat-media-dialog]').close();
            stopTyping();
            clearSharedMementoDraft();
            openDraft(String(chatId));
            store.state.detail = null;
            store.state.dailyRow = null;
            store.state.displayedDailyRow = null;
            store.state.dailyRowsByDate.clear();
            $('[data-memento-gallery-dialog]').close();
        }
        closeGroupFriends();
        messageReactors.close();
        messageReaders.close();
        cancelTimelineGestures?.();
        roomCall?.clear();
        const generation = ++roomGeneration;
        void loadRoomTools();
        if (photoGroupsEnabled(getConfig())) void loadPhotoGroups();
        historyLoading = null;
        historyError = null;
        historyHasNewer = false;
        messagesRevision++;
        timelineScroll.reset();
        store.state.activeChatId = String(chatId);
        store.state.loadingRoom = true;
        renderDailyRow();
        applyChatAppearance();
        store.state.typingUserIds.clear();
        showScreen("room");
        // A draft can only be measured once the room is on screen.
        resizeComposer();
        notificationNudge.roomShown();
        $(".chat-room-status").textContent = "";
        renderRoomHeader(chat || { display_name: "Chat", accepted_count: 0 });
        if (updateHistory) setRoomHistory(chatId);
        const fromFriends = history.state?.fromFriends && history.state.chatId === chatId;
        $(".chat-room-screen [data-chat-list]").setAttribute("aria-label", fromFriends ? "Back to Friends" : "Back to chats");
        // Fixed for the visit: the viewer's read position when the room opened.
        if (!savedAnchor && unreadAnchor.chatId !== String(chatId)) {
            const boundary = Number(chat?.last_read_sequence || 0);
            const unseen = chat && Number(chat.last_room_sequence || 0) > boundary && !latest && !new URLSearchParams(location.search).get('message');
            unreadAnchor = { chatId: String(chatId), boundary, dividerId: null, anchored: false, active: Boolean(unseen), farBack: unseen && Number(chat.last_room_sequence) - boundary > 45 };
        }
        const unreadPage = !savedAnchor && unreadAnchor.chatId === String(chatId) && unreadAnchor.active && unreadAnchor.farBack && !unreadAnchor.decided;
        // Establish the initial viewport synchronously before the first paint.
        // Only an already-open room being refreshed retains a reading anchor.
        renderMessages(!savedAnchor);
        if (savedAnchor) timelineScroll.restore(savedPosition);
        const delivery = textSession();
        const [detailResult, messagesResult, dailyResult] = await Promise.allSettled([
            api.getChat(userId(), chatId, { activeCall: calls.enabled() }),
            api.getChatMessages(userId(), chatId, savedAnchor ? { limit: 100, afterSequence: Math.max(0, Math.floor(savedAnchor.room_sequence) - 1) }
                : unreadPage ? { limit: 100, afterSequence: Math.max(0, unreadAnchor.boundary - 3) } : { limit: 50 }),
            dailyLedgerEnabled() ? api.getChatDailyRow(userId(), chatId) : Promise.resolve(null),
        ]);
        if (!delivery.current() || generation !== roomGeneration || store.state.activeChatId !== String(chatId)) return;
        if (detailResult.status === "fulfilled") {
            verifiedTitleVisit = generation;
            store.state.detail = detailResult.value;
            store.upsertChat(detailResult.value.chat);
            renderRoomHeader(detailResult.value.chat);
            void showRoomCall(detailResult.value);
        }
        const previousDailyRow = store.state.dailyRow;
        if (dailyResult.status === "fulfilled") {
            store.state.dailyRow = dailyResult.value;
            store.state.displayedDailyRow = dailyResult.value;
            rememberDailyRow(dailyResult.value);
        } else {
            store.state.dailyRow = null;
            store.state.displayedDailyRow = null;
        }
        if (messagesResult.status === "fulfilled") {
            store.replaceMessages(chatId, withUnsent(messagesResult.value.items || [], store.messages(chatId), userId()), messagesResult.value);
            if (savedAnchor || unreadPage) {
                historyHasNewer = (messagesResult.value.items || []).length >= 100;
                store.state.messagePageByChat.set(String(chatId), { next_before_sequence: store.messages()[0]?.room_sequence > 1 ? store.messages()[0].room_sequence : null });
            }
            $(".chat-room-status").textContent = "";
        } else {
            if ([401, 403, 404].includes(messagesResult.reason?.status)) store.replaceMessages(chatId, []);
            const locked = messagesResult.reason?.status === 403 && /memento/i.test(messagesResult.reason?.message || "");
            $(".chat-room-status").textContent = locked ? "Take today's Memento to open this chat." : (userMessage(messagesResult.reason, "Could not load messages."));
        }
        await restorePendingMessages(chatId, delivery);
        if (!delivery.current() || generation !== roomGeneration || store.state.activeChatId !== String(chatId)) return;
        restoreDraftReply(chatId, { loaded: messagesResult.status === "fulfilled" });
        store.state.loadingRoom = false;
        void refreshSharedHistory();
        renderDailyRow();
        renderMessages(!savedAnchor);
        offerSchoolPost(previousDailyRow);
        if (savedAnchor) timelineScroll.restore(savedPosition);
        const anchoredAtUnread = !savedAnchor && anchorAtFirstUnread(String(chatId));
        focusDeepLinkedMessage(chatId);
        renderSettings();
        updatePresenceAudience();
        if (!savedAnchor && !anchoredAtUnread) await markRoomRead();
        if (!delivery.current()) return;
        scheduleChatRowRefresh(String(chatId), 0);
        if (!chatAccessUnavailable()) void retryPendingMessages(chatId);
        void restorePhotoGroups(chatId);
        const deepLink = new URLSearchParams(location.search);
        const requestedCallId = deepLink.get("call");
        if (requestedCallId) {
            void answeredOnNotification(requestedCallId).then((answer) => calls.open(requestedCallId, { answer })).catch(() => null);
        }
    }

    let groupVisit;
    function closeGroupFriends() {
        groupVisit?.controls?.close();
        groupVisit = null;
    }

    function syncGroupFriends() {
        const chat = store.state.detail?.chat;
        if (!chat?.name?.trim() || chat.status !== "active" || chat.membership_status !== "accepted"
            || chat.id !== store.state.activeChatId || !friendsInstance?.enabled()) return closeGroupFriends();
        if (groupVisit) return groupVisit.controls?.paint();
        const viewer = userId(), revision = api.sessionRevision;
        const visit = groupVisit = {};
        const current = () => groupVisit === visit && activation?.isCurrent() && userId() === viewer
            && api.sessionRevision === revision && chat.id === store.state.activeChatId && friendsInstance.enabled();
        void Promise.all([import("./group-friends.js"), ensureBlocks?.()]).then(([module, ready]) => {
            if (!current() || ready === false) return;
            visit.controls = module.showGroupFriends({
                viewer, chatId: chat.id, current, members: () => store.state.detail?.members || [],
                friends: friendsInstance.store, slot: $(".group-friends-slot"), scroll: timelineScroll,
                blocked: id => isBlocked?.(viewer, id), refresh: () => void loadChats({ quiet: true }), haptic: softHaptic,
            });
        }).catch(() => { /* An unavailable graph never offers a group request. */ });
    }
    window.addEventListener("valid:config-refreshed", syncGroupFriends);

    // ChatRoomView.profileTitleAction uses the pair preview, never the
    // inviter, the room owner or a guessed member from a partial group list.
    function titlePeer(chat) {
        if (!openProfile || !friendsEnabled() || chat?.status !== "active" || chat.membership_status !== "accepted"
            || chat.has_viewer_blocked_member || chat.id !== store.state.activeChatId) return null;
        const person = rowMenuPerson(chat);
        if (!person || person.is_blocked_by_viewer) return null;
        return {
            ...person, rowPreview: true,
            first_name: person.first_name?.trim() || chat.pair_first_name || displayMember(person),
            profile_picture_url: person.profile_picture_url || chat.pair_profile_picture_url,
        };
    }

    const titleChat = () => store.state.detail?.chat || store.state.chats.find(chat => chat.id === store.state.activeChatId);
    function updateTitleHint(chat) {
        const button = $(".chat-room-title");
        const peer = titlePeer(chat);
        // An old inbox row is enough to draw a name, never to authorize
        // a profile lookup after leaving a chat or losing access to it.
        button.disabled = Boolean(peer && verifiedTitleVisit !== roomGeneration);
        button.setAttribute("aria-description", peer ? "Opens their profile" : "Opens chat details and members");
        button.dataset.haptic = peer ? "selection" : "light";
    }
    window.addEventListener("valid:config-refreshed", () => updateTitleHint(titleChat()));

    async function openRoomPeer(person) {
        const visit = activation, generation = roomGeneration, viewer = userId(), revision = api.sessionRevision;
        if (verifiedTitleVisit !== generation) return;
        const ready = await ensureBlocks({ feed: true });
        if (verifiedTitleVisit !== generation || !visit?.isCurrent() || visit !== activation || generation !== roomGeneration || viewer !== userId()
            || revision !== api.sessionRevision || !chatsEnabled() || document.hidden
            || document.querySelector("dialog[open], .detail-screen:not(.hidden)")) return;
        const current = titlePeer(titleChat());
        if (current?.user_id !== person.user_id) return;
        if (!ready) return showToast("Couldn’t load the profile. Try again.");
        if (isBlocked(viewer, person.user_id)) return showToast("Profile unavailable");
        return openProfile(current);
    }

    let roomCall;
    const roomCallCurrent = v => {
        const chat = store.state.detail?.chat;
        return v.viewer && v.viewer === userId() && v.revision === api.sessionRevision
            && v.generation === roomGeneration && verifiedTitleVisit === roomGeneration && activation?.isCurrent()
            && !roomScreen.classList.contains("hidden") && calls.enabled() && chat?.id === v.chat.id
            && store.state.activeChatId === chat.id && chat.status === "active" && chat.membership_status === "accepted"
            && !chat.is_for_you_profile_chat && !requestBlocksMedia(chat)
            && (!chat.has_viewer_blocked_member || isGroupChat(chat));
    };
    async function showRoomCall(detail) {
        const visit = { viewer: userId(), revision: api.sessionRevision, generation: roomGeneration, chat: store.state.detail?.chat };
        if (!visit.chat || !roomCallCurrent(visit) || document.hidden) return roomCall?.clear();
        const module = await import("./active-call.js").catch(() => null);
        if (!module || !roomCallCurrent(visit)) return;
        roomCall ||= module.roomCallBanner({
            host: $("[data-active-chat-call]"), api, calls, realtime, current: roomCallCurrent,
            beforeJoin() { if (voiceMode) resetChatMediaComposer(); document.activeElement?.blur(); },
        });
        roomCall.open(visit, detail);
    }
    window.addEventListener("valid:config-refreshed", () => void showRoomCall());

    // ChatRoomView+Calls.requestOutgoingCall: people still invited are not
    // called, so the room says so first (pending-call.js).
    let pendingCall;
    const invitedNames = () => (store.state.detail?.members || [])
        .filter(item => item.status === 'invited' && String(item.user_id) !== String(userId())).map(displayMember);
    function startRoomCall(mediaType) {
        if (voiceMode) resetChatMediaComposer();
        document.activeElement?.blur();
        return calls.start(mediaType, store.state.detail?.chat);
    }
    async function requestRoomCall(mediaType) {
        const chat = store.state.detail?.chat;
        const generation = roomGeneration;
        if (!(Number(chat?.pending_count) > 0) || calls.isActive() || !$("[data-active-chat-call]").hidden) return startRoomCall(mediaType);
        const module = await import("./pending-call.js").catch(() => null);
        if (generation !== roomGeneration || store.state.detail?.chat?.id !== chat.id) return;
        if (!module) return startRoomCall(mediaType);
        pendingCall ||= module.pendingCallCard({ host: $("[data-pending-call-slot]"), call: startRoomCall });
        pendingCall.ask(mediaType, store.state.detail.chat, invitedNames());
    }

    const schoolEmailBadges = () => getConfig()?.school_email_badge_enabled === true;

    function renderRoomHeader(chat) {
        recap?.sync();
        syncGroupFriends();
        renderFriendshipState();
        renderRoomTyping();
        const title = $(".chat-room-title strong");
        title.textContent = chat?.display_name || "Chat";
        const verified = schoolEmailBadges() && chat?.pair_school_email_verified === true && !isGroupChat(chat);
        if (verified || title.dataset.schoolEmailVerified) void import("../settings/school-email-badge.js").then((badge) => badge.syncMark(title, verified)).catch(() => null);
        updateTitleHint(chat);
        const acceptedCount = Number(chat?.accepted_count || 0);
        renderRoomPresence(chat);
        const callsAvailable = calls.enabled()
            && acceptedCount >= 2
            && chat?.membership_status !== "invited"
            && chat?.has_viewer_blocked_member !== true;
        $(".chat-call-actions").classList.toggle("hidden", !callsAvailable);
        if (callsAvailable) calls.preload();
        pendingCall?.sync(callsAvailable ? chat : null, invitedNames());
    }

    // ChatRoomView+Chrome.pendingHeaderText: "Waiting on Maya" / "N invited".
    function pendingHeaderText(chat) {
        const pending = Number(chat?.pending_count || 0);
        if (pending <= 0) return null;
        if (pending === 1) {
            const member = (store.state.detail?.members || []).find(item => item.status === 'invited' && String(item.user_id) !== String(userId()));
            const first = member ? (member.first_name || displayMember(member).split(/\s+/)[0]) : '';
            return first ? `Waiting on ${first}` : "1 person invited";
        }
        return `${pending} invited`;
    }

    function renderRoomPresence(chat) {
        const subtitle = $(".chat-room-title small");
        const pending = pendingHeaderText(chat);
        const activity = !pending && eligibleForPresence(chat) ? presence?.status(chat.id, isGroupChat(chat)) : null;
        const members = Number(chat?.accepted_count || 0);
        // ChatHeaderPresence: "5 members · 2 active now" for a group.
        const label = store.state.typingUserIds.size ? 'typing…' : pending
            || (isGroupChat(chat) ? `${members} members${activity?.label ? ` · ${activity.label}` : ''}` : activity?.label || '');
        if (subtitle.textContent !== label) subtitle.textContent = label;
        subtitle.classList.toggle('is-pending', Boolean(pending) && !store.state.typingUserIds.size);
        const active = !!activity?.active && !store.state.typingUserIds.size;
        if (subtitle.classList.contains('is-active') !== active) subtitle.classList.toggle('is-active', active);
    }

    // The room's Memento chrome: the compact "Take a Memento" card above the
    // composer (ChatMementoCaptureCard), the invite reminder under the header
    // and the toolbar pill. Nothing here ever locks the room.
    function offersMementoCapture() {
        const chat = store.state.chats.find(item => item.id === store.state.activeChatId) || store.state.detail?.chat;
        if (!dailyLedgerEnabled() || !chat || chat.membership_status !== 'accepted' || requestBlocksMedia(chat)) return false;
        const row = store.state.dailyRow;
        const eligible = row ? row.viewer_is_eligible !== false : chat.is_memento_eligible_today !== false;
        if (!eligible) return false;
        if (mementoSentToday.get(String(chat.id)) === localLedgerDate()) return false;
        return !(row ? row.viewer_has_shared === true : chat.has_posted_today_memento === true);
    }

    function renderDailyRow() {
        const card = $('.chat-memento-capture');
        card.classList.toggle('hidden', !offersMementoCapture() || mementoPublishing);
        renderPlanPrompt();
        renderInviteReminder();
        renderMementoToolbar();
        if ($('[data-memento-gallery-dialog]').open) renderMementoGallery();
    }

    // "Waiting for Maya to accept" with a way to nudge them. The web has no
    // contact numbers, so the share sheet (or a copied invite) stands in for Text.
    function renderInviteReminder() {
        const node = $('.chat-invite-reminder');
        const chat = store.state.detail?.chat;
        const member = (store.state.detail?.members || []).find(item => item.status === 'invited' && String(item.user_id) !== String(userId()) && item.is_blocked_by_viewer !== true);
        const show = Boolean(chat && member && Number(chat.pending_count) > 0);
        node.classList.toggle('hidden', !show);
        if (!show) { node.innerHTML = ''; return; }
        const first = member.first_name || displayMember(member).split(/\s+/)[0];
        node.innerHTML = `<span>Waiting for ${escapeChatHTML(first)} to accept</span><button type="button" data-remind-invite>${uiIcon('message-fill')}<span>Text ${escapeChatHTML(first)}</span></button>`;
    }

    async function remindInvite() {
        const chat = store.state.detail?.chat;
        if (!chat) return;
        const text = `I invited you to ${chat.display_name} on Valid — open Chats and accept my invite so we can chat!`;
        const url = new URL('/app/?tab=chats', location.origin).href;
        try {
            if (navigator.share) await navigator.share({ text, url });
            else { await navigator.clipboard.writeText(`${text} ${url}`); showToast?.('Invite copied'); }
        } catch (_) { /* The person closed the share sheet. */ }
    }

    // ChatRoomMementoToolbarLabel: always there while Mementos are on. The left
    // slot is the countdown while the streak is at risk, "Save streak" while it
    // is broken, otherwise today's posted / eligible.
    function renderMementoToolbar() {
        const row = store.state.dailyRow;
        const button = $('[data-open-memento-gallery]');
        const chat = store.state.chats.find(c => c.id === store.state.activeChatId) || store.state.detail?.chat;
        const visible = dailyLedgerEnabled() && Boolean(chat) && chat.membership_status === 'accepted';
        button.classList.toggle('hidden', !visible);
        if (!visible) { button.innerHTML = ''; return; }
        const sentHere = mementoSentToday.get(String(chat.id)) === localLedgerDate();
        const eligible = Math.max(0, Math.floor(Number(row ? row.eligible_count : chat.today_memento_eligible_count) || 0));
        const postedRaw = Math.max(0, Math.floor(Number(row ? row.posted_count : chat.today_memento_count) || 0)) + (sentHere && !(row?.viewer_has_shared) ? 1 : 0);
        const posted = Math.min(eligible, postedRaw);
        const streak = Math.max(0, Number(chat.moment_streak) || 0);
        const viewerPosted = sentHere || row?.viewer_has_shared === true || chat.has_posted_today_memento === true;
        const atRisk = streakAtRisk(chat) && !viewerPosted;
        const broken = streakBroken(chat) && !viewerPosted;
        const left = streakTimeLeft(atRisk);
        const leading = left != null
            ? `<span class="streak-risk${streakIsFinalHour(left) ? ' final-hour' : ''}">${hourglassMarkup(left, 13)}<b>${escapeChatHTML(streakCountdown(left))}</b></span>`
            : broken ? `<b class="chat-save-streak">Save streak</b>`
            : `${uiIcon('memento')}<b>${posted}/${eligible}</b>`;
        button.innerHTML = `<span class="chat-memento-toolbar-pill">${leading}<i class="chat-memento-toolbar-rule" aria-hidden="true"></i><span class="chat-moment-streak${broken ? ' broken' : ''}">${uiIcon('fire')}<b>${streak}</b></span></span>`;
        button.classList.toggle('complete', eligible > 0 && posted === eligible);
        const waiting = (row?.entries || []).filter(entry => !entry.has_posted).map(entry => entry.first_name || 'a member').join(', ');
        const streakText = streak > 0 ? streakAccessibilityLabel(streak, { broken, atRisk }) : '';
        const parts = [`Mementos, ${posted} of ${eligible} captured`, waiting ? `Waiting for ${waiting}` : '', left != null ? `${streakCountdown(left)} left` : '', streakText];
        button.setAttribute('aria-label', parts.filter(Boolean).join('. '));
    }

    // The Mementos page (OurDaysView) is its own module: memento/days.js.
    let mementoDays = null;
    async function openMementoGallery() {
        if (!dailyLedgerEnabled() || !store.state.dailyRow) return;
        const chatId = String(store.state.activeChatId);
        const generation = roomGeneration, viewer = userId(), revision = api.sessionRevision;
        const isCurrent = () => generation === roomGeneration && String(store.state.activeChatId) === chatId
            && viewer === userId() && revision === api.sessionRevision && dailyLedgerEnabled();
        softHaptic?.();
        mementoDays = await import("../memento/days.js");
        if (!isCurrent()) return;
        await mementoDays.open($('[data-memento-gallery-dialog]'), {
            api, userId: userId(), chatId, isCurrent, userMessage,
            alert: async (options) => (await import("../ui-dialogs.js")).alertSheet(options),
            share: { enabled: getConfig()?.memento_share_card_enabled === true, username: getUser()?.username || null },
            chat: () => store.state.chats.find((chat) => String(chat.id) === chatId) || store.state.detail?.chat || null,
            todayRow: () => store.state.dailyRow,
            rows: store.state.dailyRowsByDate,
            remember: rememberDailyRow,
            localSend: (ledgerDate) => mementoLocalSend(chatId, ledgerDate),
            sentHere: (ledgerDate) => mementoSentToday.get(chatId) === ledgerDate,
            displayName: displayMember,
            mediaURL: (value) => safeMediaURL(value, api),
            takeMemento: () => openMementoComposer(),
            // ChatRoomView actions.shareMemento: the Memento rides on the next message.
            reply: (entry) => {
                if (requestBlocksMedia()) return showToast?.(mediaHeldMessage);
                sharedMementoDraft = { entryId: String(entry.entry_id), imageURL: safeMediaURL(entry.image_url, api), owner: displayMember(entry) };
                renderSharedMementoDraft();
                $(".chat-composer textarea").focus({ preventScroll: true });
            },
        });
    }

    // MementoPageLocalSend: the viewer's own Memento for that day still on its way.
    function mementoLocalSend(chatId, ledgerDate) {
        const own = store.messages(chatId).findLast((message) => message.kind === "memento" && message.viewer_is_sender && !message.reply_to_message_id
            && (message.memento_ledger_date || localLedgerDate(new Date(message.created_at))) === ledgerDate && ["sending", "failed"].includes(message.delivery_state));
        if (own) return { phase: own.delivery_state, previewURL: safeMediaURL(own.memento_image_url, api) || null };
        return mementoSentToday.get(chatId) === ledgerDate ? { phase: "sent", previewURL: null } : null;
    }

    function renderMementoGallery() {
        mementoDays?.refresh();
    }

    function rememberDailyRow(row) {
        const earliest = new Date();
        earliest.setDate(earliest.getDate() - 6);
        const first = localLedgerDate(earliest);
        const last = localLedgerDate();
        for (const date of store.state.dailyRowsByDate.keys()) {
            if (date < first || date > last) store.state.dailyRowsByDate.delete(date);
        }
        if (row?.ledger_date >= first && row.ledger_date <= last) store.state.dailyRowsByDate.set(row.ledger_date, row);
        // View receipts the server held back for today's Memento go out once it is posted.
        if (row?.ledger_date === last && (row.viewer_has_shared === true || row.viewer_is_eligible === false) && store.state.activeChatId) historyReceipts?.unlocked(store.state.activeChatId);
    }

    function renderMessages(scrollToBottom = false, { focusMessageId = null, focusAlignment = "center", preservePosition = false } = {}) {
        const timeline = timelineElement;
        const position = timelineScroll.capture();
        renderPlanPrompt();
        recap?.sync();
        messageReactors.sync();
        messageReaders.sync();
        if (viewedMessageId) {
            const viewed = store.messages().find(message => message.id === viewedMessageId);
            if (!viewed || viewed.status !== 'active' || !historyVisible(viewed)) closeMediaViewer();
            else if (viewerSave) {
                syncViewerSave();
                syncPhotoPages();
            }
        }
        // Expired content cannot survive in a mounted room while offline.
        const visibleHistory = store.messages().filter(message => historyVisible(message));
        if (visibleHistory.length !== store.messages().length) store.replaceMessages(store.state.activeChatId, visibleHistory, store.state.messagePageByChat.get(store.state.activeChatId));
        photoGroups?.keep(store.state.activeChatId);
        const byId = new Map(store.messages().map((message) => [message.id, message]));
        // From here on a block of photos is one row (./photo-groups.js).
        const items = roomRows(store.messages());
        const visible = messageWindow.range(store.state.activeChatId, items, {
            toEnd: scrollToBottom,
            focusId: rowFor(store.messages(), focusMessageId || (!scrollToBottom && (preservePosition || !position.bottom) ? position.anchors[0]?.key : null))?.id,
            focusAlignment,
        });
        const entries = [];
        const page = store.state.messagePageByChat.get(String(store.state.activeChatId));
        if (visible.hiddenBefore || page?.next_before_sequence) entries.push({
            key: "window:earlier",
            html: historyEdgeMarkup('older'),
        });
        // Computed once per render: the receipt row belongs to the latest sent message.
        const mineMessage = item => item.viewer_is_sender || String(item.sender_user_id) === String(userId());
        const latestOutgoing = items.findLast(item => mineMessage(item) && item.kind !== 'system' && item.delivery_state === 'sent');
        const context = { latestOutgoingId: latestOutgoing?.id || null, revealsToday: mementosRevealedToday(), today: localLedgerDate() };
        context.planCards = roomPlanCards(items, visible.items);
        const dividerId = unreadDividerId(items, mineMessage);
        visible.items.forEach((message, visibleIndex) => {
            const index = visible.start + visibleIndex;
            const header = dayHeaderMarkup(message, items[index - 1], page && !page.next_before_sequence, `sep:${rowKey(message)}`);
            if (header) entries.push({ key: `sep:${rowKey(message)}`, html: header });
            if (message.id === dividerId) entries.push({
                key: "unread:divider",
                html: `<div class="chat-unread-divider" role="separator" aria-label="New messages" data-list-key="unread:divider"><span>New messages</span></div>`,
            });
            entries.push({
                key: rowKey(message),
                html: messageMarkup(displayRow(message, reactions.display), byId.get(String(message.reply_to_message_id)), items[index - 1], items[index + 1], index, visible.total, context),
            });
        });
        if (visible.hiddenAfter || historyHasNewer) entries.push({
            key: "window:newer",
            html: historyEdgeMarkup('newer'),
        });
        reconcileKeyedElements(timeline, entries, { preserveMedia: "img[data-media-key]" });
        stickerReactions.paint(timeline);
        stickerReactions.prepare();
        // A message's position is its room sequence, which never changes, so
        // trimming or refilling the stored page rewrites no row. The total is
        // unknown (-1): the list is loaded in pages and has gaps from removed or
        // cleared messages. Pending and failed messages carry a fractional local
        // sequence and get no position until the server assigns one.
        const positionOf = (message) => {
            const sequence = Number(message.room_sequence);
            return Number.isInteger(sequence) && sequence > 0 ? String(sequence) : null;
        };
        const positions = new Map(visible.items.map((message) => [String(rowKey(message)), positionOf(message)]));
        for (const row of timeline.children) {
            if (!positions.has(row.dataset.listKey)) continue;
            // Reserve the final recap height before the lazy stylesheet arrives.
            const card = row.firstElementChild;
            if (card?.dataset.planRecap && !card.style.height) setRuntimeStyles(card, { height: "6rem" });
            const position = positions.get(row.dataset.listKey);
            if (row.getAttribute("aria-setsize") !== "-1") row.setAttribute("aria-setsize", "-1");
            if (position === null) {
                if (row.hasAttribute("aria-posinset")) row.removeAttribute("aria-posinset");
            } else if (row.getAttribute("aria-posinset") !== position) row.setAttribute("aria-posinset", position);
        }
        $$(".chat-media-text[data-overlay-x]").forEach((overlay) => setRuntimeStyles(overlay, {
            left: `${Number(overlay.dataset.overlayX) * 100}%`,
            top: `${Number(overlay.dataset.overlayY) * 100}%`,
        }));
        // ChatRoomEmptyConversation: a new chat opens on words, not a camera.
        if (!items.length && store.state.loadingRoom) timeline.innerHTML = `<div class="chat-room-empty"><p>Loading messages…</p></div>`;
        else if (!items.length) {
            const cleared = clearedHistory.clearedAt(userId(), store.state.activeChatId) > 0;
            timeline.innerHTML = `<div class="chat-room-empty"><span class="chat-room-empty-icon" aria-hidden="true">${uiIcon('chat')}</span><strong>${cleared ? "History cleared" : `Say hi ${SAY_HI_WAVE}`}</strong><p>${cleared ? "You\u2019re still in the chat. Send a message to keep talking." : "Your conversation starts here."}</p></div>`;
        }
        renderReplyDraft();
        timelineScroll.restore(position, { bottom: scrollToBottom || (!preservePosition && !focusMessageId && position.bottom && !visible.hiddenAfter && !historyHasNewer) });
        timelineScroll.observe();
        scheduleVisibleHistory();
        scheduleVideoRefreshes();
        scheduleHistorySweep();
        watchRoomClock(items);
    }

    // ChatMementoRevealPolicy.revealsToday: the viewer's own post today
    // (counted from Send) reveals friends' Mementos; a cached row can reveal
    // but the chat summary decides until today's row arrives.
    function mementosRevealedToday(chatId = store.state.activeChatId) {
        if (!dailyLedgerEnabled()) return true;
        if (mementoSentToday.get(String(chatId)) === localLedgerDate()) return true;
        const row = store.state.dailyRow;
        if (row && row.ledger_date === localLedgerDate()) return row.viewer_has_shared === true || row.viewer_is_eligible === false;
        const chat = store.state.chats.find(item => item.id === String(chatId)) || store.state.detail?.chat;
        return chat?.has_posted_today_memento === true || chat?.is_memento_eligible_today === false;
    }

    // The row the "New messages" divider sits above: the first message after
    // the read position when the room opened, never the viewer's own.
    function unreadDividerId(items, mine) {
        if (unreadAnchor.chatId !== store.state.activeChatId || !unreadAnchor.active) return null;
        if (unreadAnchor.dividerId && items.some(item => item.id === unreadAnchor.dividerId)) return unreadAnchor.dividerId;
        const first = items.find(item => rowSequence(item) > unreadAnchor.boundary && !mine(item) && item.kind !== 'system' && item.status === 'active' && !String(item.id).startsWith('pending:'));
        unreadAnchor.dividerId = first?.id || null;
        return unreadAnchor.dividerId;
    }

    // ChatRoomUnreadAnchorPolicy: when the unread rows fill more than a screen,
    // open at the first of them instead of the latest message.
    function anchorAtFirstUnread(chatId) {
        if (unreadAnchor.chatId !== chatId || !unreadAnchor.active || unreadAnchor.decided) return false;
        unreadAnchor.decided = true;
        const divider = $('.chat-unread-divider');
        const timeline = $('.chat-timeline');
        if (!divider || !timeline.clientHeight) return false;
        const top = divider.getBoundingClientRect().top - timeline.getBoundingClientRect().top + timeline.scrollTop;
        if (timeline.scrollHeight - top <= timeline.clientHeight) return false;
        timeline.scrollTop = Math.max(0, top - 8);
        timelineScroll.restore(timelineScroll.capture());
        unreadAnchor.anchored = true;
        updateLatestButton();
        return true;
    }

    function videoBadgeMarkup(message) {
        const state = videoPlaybackState(message);
        if (state === "processing") return `<span class="chat-video-status" role="status"><span class="chat-video-spinner" aria-hidden="true"></span>Processing…</span>`;
        if (state === "unavailable") return `<span class="chat-video-status unavailable">Open in the app to watch</span>`;
        return `<span class="chat-video-play" aria-hidden="true">${uiIcon("play")}</span>`;
    }

    // A processing video is re-read with backoff until its rendition is ready,
    // then plays like any other. After a few minutes it stops; opening the
    // video asks once more.
    const videoRefreshes = new Map();

    function scheduleVideoRefreshes() {
        const chatId = store.state.activeChatId;
        for (const [key, refresh] of videoRefreshes) {
            if (refresh.chatId !== chatId) {
                clearTimeout(refresh.timer);
                videoRefreshes.delete(key);
            }
        }
        if (!chatId) return;
        for (const message of store.messages(chatId)) {
            if (videoPlaybackState(message) !== "processing" || String(message.id).startsWith("pending:")) continue;
            const key = `${chatId}:${message.id}`;
            if (videoRefreshes.has(key)) continue;
            const refresh = { chatId, messageId: message.id, attempt: 0, startedAt: Date.now(), timer: null };
            videoRefreshes.set(key, refresh);
            queueVideoRefresh(key, refresh);
        }
    }

    function queueVideoRefresh(key, refresh) {
        const delay = videoRefreshDelay(refresh.attempt, Date.now() - refresh.startedAt);
        refresh.timer = delay === null ? null : setTimeout(() => void refreshVideoMessage(key, refresh), delay);
    }

    // A note's link lasts about 15 minutes, however long the room stays open. A tap
    // on one that will not play asks for a fresh link, once for that tap.
    async function renewVoiceMessage(id, current) {
        const message = store.messages().find(item => String(item.id) === String(id));
        return message ? refreshMessageMedia(message, current, { again: true }) : false;
    }

    async function refreshMessageMedia(message, current = () => true, { again = false } = {}) {
        const chatId = store.state.activeChatId;
        const key = `${chatId}:${message.id}`;
        if (!chatId || (!again && refreshedMediaMessages.has(key)) || String(message.id).startsWith("pending:") || message.view_once) return false;
        refreshedMediaMessages.add(key);
        if (refreshedMediaMessages.size > 200) refreshedMediaMessages.delete(refreshedMediaMessages.values().next().value);
        const latest = await fetchVideoMessage(chatId, message);
        if (!latest || chatId !== store.state.activeChatId || !current()) return false;
        store.updateMessage(chatId, { ...withServerReactions(message, latest), ...latest });
        renderMessages(false, { preservePosition: true });
        return true;
    }

    async function readMediaMessage(chatId, message) {
        const response = await api.getChatMessages(userId(), chatId, {
            limit: 1,
            afterSequence: Math.max(0, Number(message.room_sequence) - 1),
        });
        return (response.items || []).find(item => String(item.id) === String(message.id)) || null;
    }

    function fetchVideoMessage(chatId, message) {
        return readMediaMessage(chatId, message).catch(() => null);
    }

    // Returns the updated message once it is no longer processing.
    function applyVideoMessage(chatId, current, latest) {
        if (!latest || videoPlaybackState(latest) === "processing") return null;
        const key = `${chatId}:${current.id}`;
        clearTimeout(videoRefreshes.get(key)?.timer);
        videoRefreshes.delete(key);
        store.updateMessage(chatId, { ...withServerReactions(current, latest), ...latest });
        if (store.state.activeChatId === chatId) renderMessages(false, { preservePosition: true });
        return store.messages(chatId).find((item) => item.id === current.id) || null;
    }

    async function refreshVideoMessage(key, refresh) {
        if (videoRefreshes.get(key) !== refresh) return;
        if (store.state.activeChatId !== refresh.chatId) {
            videoRefreshes.delete(key);
            return;
        }
        const current = store.messages(refresh.chatId).find((item) => item.id === refresh.messageId);
        if (!current || videoPlaybackState(current) !== "processing") {
            videoRefreshes.delete(key);
            return;
        }
        const latest = await fetchVideoMessage(refresh.chatId, current);
        if (videoRefreshes.get(key) !== refresh) return;
        if (store.state.activeChatId !== refresh.chatId) {
            videoRefreshes.delete(key);
            return;
        }
        if (applyVideoMessage(refresh.chatId, current, latest)) return;
        refresh.attempt += 1;
        queueVideoRefresh(key, refresh);
    }

    async function openProcessingVideo(message, openId = message.id) {
        const chatId = store.state.activeChatId;
        const updated = applyVideoMessage(chatId, message, await fetchVideoMessage(chatId, message));
        if (updated && videoPlaybackState(updated) === "ready") return openPersistentChatMedia(openId);
        if (updated) return void showToast?.(VIDEO_UNAVAILABLE_MESSAGE);
        showToast?.(VIDEO_PROCESSING_MESSAGE);
        // A refresh that already gave up starts over now someone is waiting.
        const key = `${chatId}:${message.id}`;
        if (videoRefreshes.has(key) && !videoRefreshes.get(key).timer) videoRefreshes.delete(key);
        scheduleVideoRefreshes();
    }

    function historyEdgeMarkup(direction) {
        const failed = historyError === direction;
        return `<div class="chat-history-edge ${failed ? 'failed' : ''}" role="presentation" data-list-key="window:${direction === 'older' ? 'earlier' : 'newer'}"><span role="status">${historyLoading?.direction === direction ? 'Loading…' : failed ? 'Couldn’t load messages.' : ''}</span><button type="button" data-history-direction="${direction}" ${historyLoading ? 'disabled' : ''}>${failed ? 'Retry' : direction === 'older' ? 'Earlier messages' : 'Newer messages'}</button></div>`;
    }

    function updateLatestButton() {
        scheduleVisibleHistory();
        const visible = messageWindow.range(store.state.activeChatId, roomRows(store.messages()));
        const read = Math.max(unreadAnchor.chatId === store.state.activeChatId ? unreadAnchor.boundary : 0, readWatermark.chatId === store.state.activeChatId ? readWatermark.sequence : 0);
        const fresh = roomRows(store.messages()).filter(item => rowSequence(item) > read && !(item.viewer_is_sender || String(item.sender_user_id) === String(userId())) && item.kind !== 'system').length;
        // ChatRoomPills: "New message" / "3 new messages" for what came in
        // meanwhile, else a plain arrow more than a few rows from the newest.
        const beyond = historyHasNewer || visible.hiddenAfter > 0;
        jumpLatest.classList.toggle('hidden', !store.state.activeChatId || chatAccessUnavailable()
            || !(beyond || (fresh ? !timelineScroll.atBottom() : timelineScroll.gap() > 240)));
        const label = fresh === 1 ? 'New message' : fresh ? `${fresh} new messages` : '';
        if (jumpLatestText.textContent !== label) {
            jumpLatestText.textContent = label;
            jumpLatest.setAttribute('aria-label', fresh ? `${fresh === 1 ? 'One new message' : label}. Jump to latest.` : 'Jump to the latest message');
        }
        // Reads wait for the unread anchor's decision (ChatUnreadAnchorState.holdsReadPosition).
        const deciding = unreadAnchor.chatId === store.state.activeChatId && unreadAnchor.active && !unreadAnchor.decided;
        if (!store.state.loadingRoom && !deciding && !historyHasNewer && !visible.hiddenAfter && timelineScroll.atBottom()) void markRoomRead();
    }

    // A page starting to load changes the edges only (their status line and
    // disabled buttons): the window, every message row and the scroll position
    // stay as they are until the page arrives and renderMessages runs.
    // An edge showing Retry, or one whose button has keyboard focus, is taller
    // than a loading edge, and it sits above the reader. Its replacement keeps
    // that height while the page loads, so the reader does not move (near the
    // top there is no scroll room left to make up for a shorter edge), and it
    // takes the focus; loadHistory hands the focus on to the edge's button
    // when the page is in.
    function renderHistoryEdges() {
        const timeline = timelineElement;
        for (const [key, direction] of [["window:earlier", "older"], ["window:newer", "newer"]]) {
            const edge = [timeline.firstElementChild, timeline.lastElementChild].find(row => row?.dataset.listKey === key);
            const markup = historyEdgeMarkup(direction);
            if (!edge || edge.__validListMarkup === markup) continue;
            const focused = edge.contains(document.activeElement);
            const height = focused || edge.classList.contains("failed") ? edge.getBoundingClientRect().height : 0;
            const template = document.createElement("template");
            template.innerHTML = markup;
            const next = template.content.firstElementChild;
            next.dataset.listKey = key;
            next.__validListMarkup = markup;
            if (height) setRuntimeStyles(next, { "min-height": `${height}px` });
            edge.replaceWith(next);
            if (focused) {
                next.tabIndex = -1;
                next.focus({ preventScroll: true });
                historyEdgeFocus = direction;
            }
        }
    }

    async function advanceHistory(direction, { retry = false } = {}) {
        if (!store.state.activeChatId || store.state.loadingRoom || chatAccessUnavailable() || historyLoading || (historyError && !retry)) return;
        if (retry) historyError = null;
        const visible = messageWindow.range(store.state.activeChatId, roomRows(store.messages()));
        if (direction === 'older' ? visible.hiddenBefore : visible.hiddenAfter) {
            shiftMessageWindow(direction);
            return;
        }
        await loadHistory(direction);
    }

    function mediaBoxMarkup(message, mediaURL, mementoSwappedURL, mediaOverlay) {
        const kind = ['memento', 'story', 'sticker', 'video'].includes(message.kind) ? message.kind : 'photo';
        const alt = kind === "memento" ? "Memento" : kind === "video" ? "Video thumbnail" : kind === "sticker" ? "Sticker" : "Photo";
        // The preview loads first; the full photo is its fallback when the preview never landed.
        const preview = kind === 'photo' ? safeMediaURL(message.photo_thumbnail_url, api) : '';
        const hash = kind === 'sticker' ? '' : thumbHashDataURL(message.preview_hash);
        const image = mediaImageMarkup(preview && preview !== mediaURL ? [preview, mediaURL] : [mediaURL], {
            alt, className: 'chat-media-image', attributes: `data-message-media="${escapeChatHTML(message.id)}" data-media-key="${escapeChatHTML(message.id)}:${escapeChatHTML(kind)}"`,
        });
        const open = kind === "memento"
            ? `data-view-memento="${escapeChatHTML(mediaURL)}" ${mementoSwappedURL ? `data-memento-swapped="${escapeChatHTML(mementoSwappedURL)}"` : ""} data-memento-owner="${escapeChatHTML(message.sender_first_name || "Memento")}" data-memento-entry="${escapeChatHTML(message.daily_entry_id || "")}"`
            : `data-open-chat-media-message="${escapeChatHTML(message.id)}"`;
        if (kind === "story" && storyCard) return storyCard(message, mediaURL, { api, image });
        return `<button class="chat-message-media ${kind}" type="button" ${open}>${hash ? `<img class="chat-media-hash" src="${escapeChatHTML(hash)}" alt="" aria-hidden="true" decoding="async">` : ''}${image}${mediaOverlay}${kind === "video" ? videoBadgeMarkup(message) : ""}</button>`;
    }

    // A friend's Memento from today, blurred until the viewer posts theirs
    // (ChatMessageBubble+Content hiddenMementoImage). Drawn from the ThumbHash
    // or the small rendition, never the photo itself.
    function hiddenMementoMarkup(message) {
        const backdrop = thumbHashDataURL(message.preview_hash) || safeMediaURL(message.memento_thumbnail_url, api);
        const whose = message.sender_first_name ? `${message.sender_first_name}\u2019s` : "their";
        return `<button class="chat-message-media memento hidden-memento" type="button" data-open-memento aria-label="${escapeChatHTML(`Post yours to see ${whose} Memento`)}">${backdrop ? `<img class="hidden-memento-backdrop" src="${escapeChatHTML(backdrop)}" alt="" aria-hidden="true" decoding="async">` : ""}<span class="hidden-memento-copy" aria-hidden="true">${uiIcon('eye-slash')}<span>Post yours to see ${escapeChatHTML(whose)} Memento</span><b>${uiIcon('camera-filled')}Take Memento</b></span></button>`;
    }

    function voiceMessageMarkup(message) {
        const audioURL = safeMediaURL(message.audio_url, api);
        if (!audioURL) return `<div class="chat-audio-message unavailable">Voice message unavailable</div>`;
        const seconds = Math.max(1, Math.round(Number(message.audio_duration_ms || 0) / 1000));
        return `<div class="chat-audio-message" data-voice-message="${escapeChatHTML(message.id)}"><button type="button" class="chat-voice-toggle" data-voice-toggle aria-label="Play voice message">${uiIcon('play')}</button>${voiceWaveMarkup(voicePlaceholder(message.id), '<input type="range" min="0" max="100" value="0" step="0.1" data-voice-seek aria-label="Voice message position">')}<small class="chat-voice-clock" data-voice-clock data-duration="${seconds}">0:00 · −${formatClock(seconds)}</small><button type="button" class="chat-voice-speed" data-voice-speed aria-label="Playback speed 1×">1×</button><audio src="${escapeChatHTML(audioURL)}" preload="metadata" aria-label="Voice message" hidden></audio></div>`;
    }

    // A shared link's card stands alone under the message's other words.
    function bodyMarkup(message) {
        const html = linkifyChatText(message.body, message.kind === "text" ? linkCard : null);
        const card = html.includes("data-link-card") ? html.indexOf('<a class="chat-valid-card"') : -1;
        if (card < 0) return `<p>${html}</p>`;
        return `${card ? `<p>${html.slice(0, card)}</p>` : ""}<p class="chat-card-link">${html.slice(card)}</p>`;
    }

    function messageMarkup(message, reply, previous, next, index = 0, total = 1, context = {}) {
        // aria-posinset/setsize are set after reconciling (renderMessages): they
        // change for every row on each send and would force every bubble, and
        // its images, to be rebuilt.
        const position = `role="listitem"`;
        if (message.kind === "tombstone" || message.status !== "active") return `<article class="chat-system-message removed" ${position} data-list-key="${escapeChatHTML(message.id)}"><span>Message removed</span></article>`;
        if (!message.call_id && !KNOWN_MESSAGE_KINDS.has(message.kind)) return `<article class="chat-system-message unsupported" ${position} data-list-key="${escapeChatHTML(message.id)}"><span>Update Valid to see this message</span></article>`;
        if (message.call_id) {
            const call = callHistoryPresentation(message, userId());
            return `<article class="chat-call-history ${call.mine ? 'mine' : ''} ${call.attention ? 'attention' : ''}" ${position} data-list-key="${escapeChatHTML(message.id)}"><div class="chat-call-history-icon">${uiIcon(call.icon)}</div><div><strong>${escapeChatHTML(call.title)}</strong><small>${escapeChatHTML(call.detail)}</small></div><time>${escapeChatHTML(messageTime(message.created_at))}</time></article>`;
        }
        if (message.kind === "system" && message.plan_id && getConfig()?.plans_enabled === true) {
            if (planVersionAllowed(message) && recapAvailable(message, store.state.activeChatId, userId())) {
                const button = recapButton(message, userId(), id => isBlocked(userId(), id));
                return `<article class="chat-system-message" ${position} data-list-key="${escapeChatHTML(message.id)}">${button}</article>`;
            }
            const card = context.planCards?.get(message.id);
            if (card?.plan) return `<article class="chat-system-message" ${position} data-list-key="${escapeChatHTML(message.id)}">${planCardMarkup(card, api, cardHangout(card.plan.id))}</article>`;
            if (card?.legacy) return `<article class="chat-system-message" ${position} data-list-key="${escapeChatHTML(message.id)}"><button type="button" class="chat-plan-card" data-open-plan="${escapeChatHTML(message.plan_id)}"><strong>${escapeChatHTML(message.body || "Plans")}</strong><span>View plan</span></button></article>`;
        }
        if (message.kind === "system") return `<article class="chat-system-message" ${position} data-list-key="${escapeChatHTML(message.id)}"><span>${escapeChatHTML(message.body || "Chat updated")}</span></article>`;
        const mine = message.viewer_is_sender || String(message.sender_user_id) === String(userId());
        const sharesSequence = (other) => other && other.kind !== "system" && other.status === "active" && String(other.sender_user_id) === String(message.sender_user_id) && Math.abs(new Date(other.created_at) - new Date(message.created_at)) <= 5 * 60 * 1000
            && !startsNewDay(message.created_at, other.created_at) && !startsNewDay(other.created_at, message.created_at); // Midnight splits a run.
        const startsSequence = !sharesSequence(previous);
        const endsSequence = !sharesSequence(next);
        const replyMarkup = quoteMarkup(message, reply, quoteStates.get(String(message.reply_to_message_id)), userId());
        const mediaURL = safeMediaURL(message.kind === "memento" ? message.memento_image_url : message.kind === "story" ? message.story_thumbnail_url || message.story_media_url : message.sticker_image_url || message.photo_image_url || message.video_thumbnail_url, api);
        const mementoSwappedURL = message.kind === "memento" ? safeMediaURL(message.memento_swapped_image_url, api) : null;
        const overlay = message.kind === "story" ? { text: message.story_text_overlay, x: message.story_text_overlay_x, y: message.story_text_overlay_y } : message.media_text_overlay;
        const mediaOverlay = overlay?.text ? `<span class="chat-media-text" data-overlay-x="${Number(overlay.x || 0.5)}" data-overlay-y="${Number(overlay.y || 0.5)}">${escapeChatHTML(overlay.text)}</span>` : "";
        const hiddenMemento = message.kind === "memento" && mementoIsHidden(message, { today: context.today || localLedgerDate(), revealsToday: context.revealsToday ?? mementosRevealedToday() });
        const persistentMedia = message.group_photos ? groupMarkup(message, api) : hiddenMemento ? hiddenMementoMarkup(message) : mediaURL || (message.kind === "story" && storyCard) ? mediaBoxMarkup(message, mediaURL, mementoSwappedURL, mediaOverlay) : "";
        const audioMedia = message.kind === "audio" ? voiceMessageMarkup(message) : "";
        const once = viewOncePresentation(message, { canReplay: viewOnceSessionByMessage.has(message.id), ...viewOnceStates.get(message.id) });
        const marker = once.mine ? `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m3 3 19 9-19 9 4-9Z"/></svg>`
            : once.expired ? uiIcon('clock-x') : `<span>${once.kind === 'video' ? uiIcon('play') : ''}</span>`;
        const viewOnceMedia = message.view_once ? `<button class="chat-view-once-card ${once.kind} ${once.hollow ? 'opened' : ''} ${once.mine ? 'outgoing' : ''} ${once.label.length > 16 ? 'compact-label' : ''} ${viewOnceStates.get(message.id)?.armed ? 'armed' : ''}" type="button" data-open-view-once="${escapeChatHTML(message.id)}" ${once.replay ? 'data-replay="true"' : ''} ${once.disabled ? 'disabled' : ''} aria-label="${escapeChatHTML(`${once.kind === 'video' ? 'Video' : 'Photo'} · ${once.label}`)}"><i class="chat-media-marker" aria-hidden="true">${marker}</i><strong>${escapeChatHTML(once.label)}</strong></button>` : '';
        const media = audioMedia || (message.view_once ? viewOnceMedia : persistentMedia);
        const body = !hiddenMemento && message.body && message.body !== "Sent a Memento" ? bodyMarkup(message) : "";
        const hasCard = (message.kind === "story" && storyCard) || body.includes("data-link-card");
        const reactionCount = Number(message.reaction_count || Object.values(message.reaction_summary || {}).reduce((total, count) => total + Number(count || 0), 0));
        const reactions = reactionCount > 0 ? `<span class="chat-reaction-cluster" aria-hidden="true">${stickerReactions.clusterMarkup(message)}</span> <span class="chat-reaction-count">${reactionCount}</span>` : '';
        const latestOutgoingId = context.latestOutgoingId ?? null;
        const readers = mine && message.delivery_state === "sent" ? readReceiptMembers(message) : [];
        const status = message.delivery_state === "sending" && !message.group_photos ? sendingStatusMarkup(message) : !mine || message.delivery_state !== "sent" ? ""
            : (message.view_once && openedStatusMarkup(message, person => person.user_id && !person.is_blocked_by_viewer && !isBlocked(userId(), person.user_id), api))
            || (message.id === latestOutgoingId ? readStatusMarkup(message, readers, api) : "");
        const mediaOnly = persistentMedia && !body && !message.saved_in_chat && ["photo", "video", "sticker"].includes(message.kind) && (message.delivery_state === "sent" || Boolean(message.group_photos));
        return `<article class="chat-message ${mine ? "mine" : "theirs"} ${mediaOnly ? "media-only" : ""} ${hasCard ? "has-card" : ""} ${startsSequence ? "starts-sequence" : ""} ${endsSequence ? "ends-sequence" : ""} ${message.delivery_state || ""} ${message.view_once ? "ephemeral" : ""}" ${position} data-list-key="${escapeChatHTML(message.id)}" data-message-id="${escapeChatHTML(message.id)}"><div class="chat-message-meta">${!mine && startsSequence ? `<strong>${escapeChatHTML(message.sender_first_name || "Student")}</strong>` : ""}</div>${replyMarkup}${mine || !endsSequence ? "" : senderAvatarMarkup(message, api)}<div class="chat-bubble" data-message-bubble="${escapeChatHTML(message.id)}">${media}${message.saved_in_chat ? `<small class="chat-saved-label">Saved by ${escapeChatHTML(message.saved_by?.first_name || "a member")}</small>` : ""}${message.kind === "memento" ? `<small class="memento-label">Memento</small>` : message.kind === "story" && !storyCard ? `<small class="memento-label">${message.story_share_context === "reply" ? "Story reply" : "Shared Story"}</small>` : ""}${body}${phoneNumberNoticeMarkup(message, mine)}${message.group_photos || message.delivery_state === "sending" || (message.delivery_state === "failed" && (message.retry_media || message.photo_group_id || (["text", "memento"].includes(message.kind) && message.client_request_id && !message.follows_group))) ? "" : `<time>${escapeChatHTML(message.delivery_state === "failed" ? "Not sent" : messageTime(message.created_at))}</time>`}<button class="chat-message-menu-button" type="button" data-message-menu="${escapeChatHTML(message.id)}" aria-label="Message actions" aria-expanded="false">${uiIcon("more")}</button></div>${message.delivery_state === 'sent' ? `<time class="chat-reveal-time" datetime="${escapeChatHTML(message.created_at || '')}">${escapeChatHTML(messageTime(message.created_at))}</time>` : ''}${message.group_photos || (message.photo_group_id && message.delivery_state === "failed") ? groupStatusMarkup(message) : message.delivery_state === "failed" && !message.follows_group ? (message.refused_reason && message.client_request_id ? `<div class="chat-send-failure refused"><span class="chat-retry" role="status">${uiIcon("alert-circle-filled")}${escapeChatHTML(`Can't send · ${message.refused_reason}`)}</span></div>` : ["text", "memento"].includes(message.kind) && message.client_request_id ? `<div class="chat-send-failure"><button class="chat-retry" type="button" data-retry-message="${escapeChatHTML(message.client_request_id)}" aria-label="Not sent. Tap to retry">${uiIcon("alert-circle-filled")}Not sent · Tap to retry</button></div>` : `<div class="chat-send-failure">${message.retry_media ? `<button class="chat-retry" type="button" data-retry-media="${escapeChatHTML(message.id)}" aria-label="Not sent. Tap to retry">${uiIcon("alert-circle-filled")}Not sent · Tap to retry</button>` : `<span class="chat-retry" role="status">${uiIcon("alert-circle-filled")}${escapeChatHTML(message.error_message || "Not sent")}</span>`}<button class="chat-discard" type="button" data-discard-pending="${escapeChatHTML(message.id)}" aria-label="Remove unsent media">Delete</button></div>`) : ""}${messageActionsMarkup(message, { mine, hasLink: body.includes("<a "), olderReaders: readers.length && message.id !== latestOutgoingId && !message.view_once })}${reactions ? `<button type="button" class="chat-reaction-summary ${message.current_user_reaction ? 'has-own-reaction' : ''}" data-view-reactions="${escapeChatHTML(message.id)}" aria-label="View reactions" aria-description="${stickerReactions.pillLabel(message, reactionCount)}">${reactions}</button>` : ""}${status}</article>`;
    }

    function readReceiptMembers(message) {
        const viewer = userId();
        return (store.state.detail?.members || []).filter((member) => member.status === "accepted"
            && member.user_id && String(member.user_id) !== String(viewer)
            && !member.is_blocked_by_viewer && !isBlocked(viewer, member.user_id)
            && Number(member.last_read_sequence || 0) >= Number(message.room_sequence || 0));
    }

    // Delivery can outlive the room, but never the login that started it.
    function textSession() {
        const owner = userId(), revision = api.sessionRevision;
        return { owner, current: () => owner && owner === userId() && revision === api.sessionRevision };
    }

    async function restorePendingMessages(chatId, { owner, current }) {
        const [records, media] = await Promise.all([listChatTextOutbox(owner).catch(() => []), listChatMediaOutbox(owner).catch(() => [])]);
        if (!current()) return;
        for (const record of records.filter((item) => item.chat_id === String(chatId))) {
            if (store.messages(chatId).some((message) => message.client_request_id === record.client_request_id)) continue;
            store.mergeMessages(chatId, [normalizeMessage({
                id: `pending:${record.client_request_id}`,
                client_request_id: record.client_request_id,
                chat_id: record.chat_id,
                room_sequence: unsentPlace(store.messages(chatId)),
                sender_user_id: owner,
                sender_first_name: getUser()?.first_name,
                kind: record.daily_entry_id ? "memento" : "text",
                body: record.body,
                daily_entry_id: record.daily_entry_id || null,
                reply_to_message_id: record.reply_to_message_id,
                status: "active",
                viewer_is_sender: true,
                created_at: new Date(record.created_at).toISOString(),
                delivery_state: "failed",
            })]);
        }
        // Send To retries its own, and a Memento for several chats has no bubble.
        const unsent = media.filter((record) => record.chat_id === String(chatId) && record.source !== "send_to" && !settledMedia.has(pendingMediaId(record))
            && (record.kind === "chat_media" || (record.kind === "memento" && record.chat_ids?.length === 1 && record.ledger_date === localLedgerDate())));
        if (!unsent.length) return;
        for (const record of unsent) if (record.kind === "memento") mementoSentToday.set(String(chatId), record.ledger_date);
        const bubbles = unsent.map((record) => ({ ...mediaBubble(record), retry_media: true, delivery_state: deliveringRecordIds.has(record.id) ? "sending" : "failed" }));
        store.replaceMessages(chatId, withUnsent(store.messages(chatId), bubbles, owner), store.state.messagePageByChat.get(String(chatId)) || {});
    }

    function scheduleOutboxRetry(records, session) {
        if (!session.current()) return;
        clearTimeout(outboxRetryTimer);
        outboxRetryTimer = null;
        const next = records
            .filter((record) => Number(record.attempts || 0) < MAX_AUTOMATIC_ATTEMPTS)
            .reduce((earliest, record) => Math.min(earliest, Number(record.next_attempt_at || 0)), Infinity);
        if (!Number.isFinite(next)) return;
        outboxRetryTimer = setTimeout(
            () => { if (session.current()) void retryPendingMessages(null); },
            Math.max(1_000, Math.min(5 * 60_000, next - Date.now())),
        );
    }

    // `chatId` null retries every chat's pending texts (reconnect, back online, visible again).
    async function retryPendingMessages(chatId) {
        if (!userId() || outboxRetrying?.current() || navigator.onLine === false || document.hidden) return;
        const session = textSession();
        outboxRetrying = session;
        try {
            const records = await listChatTextOutbox(session.owner).catch(() => []);
            if (!session.current()) return;
            const due = records.filter(record => (!chatId || record.chat_id === String(chatId)) && retryDue(record)).slice(0, 10);
            for (const record of due) {
                await sendMessage(null, record.client_request_id, { automatic: true, session });
                if (!session.current()) return;
            }
            scheduleOutboxRetry(await listChatTextOutbox(session.owner).catch(() => []), session);
        } finally {
            if (outboxRetrying === session) outboxRetrying = null;
        }
    }

    function retryDue(record) {
        return record && !(record.chat_id === store.state.activeChatId && chatAccessUnavailable())
            && Number(record.attempts || 0) < MAX_AUTOMATIC_ATTEMPTS
            && Number(record.next_attempt_at || 0) <= Date.now();
    }

    function scheduleMediaOutboxRetry(records) {
        clearTimeout(mediaOutboxRetryTimer);
        mediaOutboxRetryTimer = null;
        const next = records
            .filter((record) => ["memento", "chat_media", "chat_photo_group"].includes(record.kind)
                && Number(record.attempts || 0) < MAX_MEDIA_AUTOMATIC_ATTEMPTS)
            .reduce((earliest, record) => Math.min(earliest, Number(record.next_attempt_at || 0)), Infinity);
        if (!Number.isFinite(next)) return;
        mediaOutboxRetryTimer = setTimeout(
            () => void retryPendingMediaUploads(),
            Math.max(2_000, Math.min(5 * 60_000, next - Date.now())),
        );
    }

    // Delete stops a running upload. Once one is deleted or sent, a retry still
    // holding a copy never starts it (settledMedia, by its bubble's id).
    const mediaDeliveries = new Map();
    const settledMedia = new Set();
    async function deliverMediaRecord(record, options) {
        const id = pendingMediaId(record), stop = new AbortController();
        if (settledMedia.has(id)) stop.abort();
        mediaDeliveries.set(id, stop);
        try {
            stop.signal.throwIfAborted();
            return await deliverSavedMedia(record, { ...options, signal: stop.signal });
        } finally {
            if (mediaDeliveries.get(id) === stop) mediaDeliveries.delete(id);
        }
    }

    async function deliverSavedMedia(record, { onProgress, onStatus, signal } = {}) {
        if (record.kind === "memento") {
            return deliverMementoRecord(api, userId(), record, { onProgress, signal });
        }
        if (record.kind !== "chat_media") throw new Error("This saved upload is not supported.");
        const owner = userId(), revision = api.sessionRevision;
        const { deliverChatMedia } = await import("../media-delivery.js");
        if (record.user_id !== owner || userId() !== owner || api.sessionRevision !== revision) throw new Error("Media selection changed. Try again.");
        return deliverChatMedia(api, owner, record, { onProgress, onStatus, signal });
    }

    // A send the server refused goes. True when it stays, for the sign-out sheet to list.
    async function dropRefusedMedia(record) {
        const stays = refusedSendsStay();
        await (stays ? patchChatMediaOutbox(record.id, { attempts: MAX_MEDIA_AUTOMATIC_ATTEMPTS }) : removeChatMediaOutbox(record.id)).catch(() => null);
        return stays;
    }

    // `everything`: due or not (the sign-out sheet's Try again).
    async function retryPendingMediaUploads({ everything = false } = {}) {
        while (everything && mediaOutboxRetrying) await new Promise((resolve) => setTimeout(resolve, 250));
        if (!userId() || mediaOutboxRetrying || navigator.onLine === false) return;
        mediaOutboxRetrying = true;
        // An upload can take minutes: once someone else is signed in, the rest wait for their owner.
        const owner = userId(), revision = api.sessionRevision;
        const current = () => userId() === owner && api.sessionRevision === revision;
        let completed = 0;
        let refreshActiveChat = false;
        try {
            const records = await listChatMediaOutbox(userId()).catch(() => []);
            const due = records.filter((record) => ["memento", "chat_media", "chat_photo_group"].includes(record.kind)
                && record.source !== "send_to"
                && !deliveringRecordIds.has(record.id)
                && (everything || (Number(record.attempts || 0) < MAX_MEDIA_AUTOMATIC_ATTEMPTS
                    && Number(record.next_attempt_at || 0) <= Date.now()))).slice(0, everything ? undefined : 2);
            for (const record of due) {
                if (!current()) return;
                // Tapped or deleted while the one before it uploaded.
                if (deliveringRecordIds.has(record.id) || settledMedia.has(pendingMediaId(record))) continue;
                if (record.kind === "memento" && record.ledger_date !== localLedgerDate()) {
                    // It can't be sent any more, and stays on the sign-out sheet's list.
                    if (!everything) await expireMemento(record);
                    continue;
                }
                // A block shows its own state in its room.
                if (record.kind === "chat_photo_group") { await (await loadPhotoGroups())?.resume(record); continue; }
                deliveringRecordIds.add(record.id);
                try {
                    await deliverMediaRecord(record);
                    await removeChatMediaOutbox(record.id);
                    dropPendingMessage(record.chat_id, pendingMediaId(record));
                    completed += 1;
                    refreshActiveChat ||= record.chat_id === store.state.activeChatId
                        || record.chat_ids?.includes(store.state.activeChatId);
                } catch (error) {
                    if (!current()) return;
                    if (chatTextSendIsRetryable(error)) {
                        await markChatMediaOutboxAttempt(record.id);
                        updatePendingMedia(record, { delivery_state: "failed" });
                    } else {
                        const text = userMessage(error, "A saved media upload could not be sent.");
                        const stays = await dropRefusedMedia(record);
                        if (record.kind === "memento" && !stays) for (const chatId of record.chat_ids || []) mementoSentToday.delete(chatId);
                        updatePendingMedia(record, { delivery_state: "failed", retry_media: stays, error_message: text });
                        showToast?.(text);
                    }
                } finally {
                    deliveringRecordIds.delete(record.id);
                }
            }
            if (!current()) return;
            const remaining = await listChatMediaOutbox(userId()).catch(() => []);
            scheduleMediaOutboxRetry(remaining);
            if (completed) {
                showToast?.(`${completed} saved upload${completed === 1 ? "" : "s"} sent`);
                await loadChats({ quiet: true });
                if (refreshActiveChat) await openChat(store.state.activeChatId, { updateHistory: false, force: true });
            }
        } finally {
            mediaOutboxRetrying = false;
            // Whoever signed in meanwhile was turned away at the top.
            if (userId() && !current()) void retryPendingMediaUploads();
        }
    }

    // The sign-out sheet (settings/sign-out-sheet.js) lists what hasn't gone out
    // yet, and its Try again sends all of it, as each "Tap to retry" would.
    const unsentText = (record) => store.messages(record.chat_id).find((message) => message.client_request_id === record.client_request_id)?.delivery_state || null;

    /** SignOutChatName: a group by its name, a 1:1 by the other person's first name. */
    function unsentChatName(chatId) {
        const chat = store.state.chats.find((item) => item.id === String(chatId));
        if (!chat) return null;
        const isGroup = isGroupChatSummary(chat);
        return { isGroup, title: isGroup ? chat.name || chat.display_name : firstWord(chat.pair_display_name || chat.display_name) };
    }

    async function retryUnsent() {
        const session = textSession();
        async function retryTexts() {
            for (const record of await listChatTextOutbox(session.owner).catch(() => [])) {
                if (!session.current()) return;
                if (unsentText(record) !== "sending") await sendMessage(null, record.client_request_id, { session });
            }
        }
        await Promise.all([retryTexts(), retryPendingMediaUploads({ everything: true })]);
    }

    function resizeComposer() {
        const textarea = $(".chat-composer textarea");
        if (!textarea.value) { setRuntimeStyles(textarea, { height: null, "overflow-y": null }); return; }
        // Grow with the text up to five lines, then scroll (iOS ChatComposerTextView).
        setRuntimeStyles(textarea, { height: "auto" });
        const style = getComputedStyle(textarea);
        const line = Number.parseFloat(style.lineHeight) || Number.parseFloat(style.fontSize) * 1.25 || 20;
        const chrome = Number.parseFloat(style.paddingTop) + Number.parseFloat(style.paddingBottom);
        const limit = Math.ceil(line * 5 + chrome);
        setRuntimeStyles(textarea, { height: `${Math.min(textarea.scrollHeight, limit)}px`, "overflow-y": textarea.scrollHeight > limit ? "auto" : "hidden" });
    }

    // The composer belongs to the room it was typed in, and to that account.
    let draftRoom = null;
    function keepDraft() {
        if (!draftRoom || draftRoom.owner !== userId()) return;
        drafts.set(draftRoom.owner, draftRoom.chatId, { text: $(".chat-composer textarea").value, replyId: store.state.replyToMessageId || draftRoom.replyId });
    }

    // Leaving a room (`chatId` null) empties the composer and, as on iPhone,
    // forgets what was typed there. Opening one after a reload fills it again.
    function openDraft(chatId) {
        const owner = userId();
        if (draftRoom?.owner === owner && draftRoom.chatId !== chatId) drafts.set(owner, draftRoom.chatId);
        else keepDraft();
        const draft = chatId ? drafts.get(owner, chatId) : null;
        draftRoom = chatId && owner ? { owner, chatId, replyId: draft?.replyId || null } : null;
        $(".chat-composer textarea").value = draft?.text || "";
        resizeComposer();
        store.state.replyToMessageId = null;
        restoreDraftReply(chatId);
        renderReplyDraft();
    }

    // A reply is only kept while the message it answers can be shown.
    function restoreDraftReply(chatId, { loaded = false } = {}) {
        const replyId = draftRoom?.chatId === String(chatId) ? draftRoom.replyId : null;
        if (!replyId) return;
        const found = store.messages(chatId).some((message) => message.id === replyId);
        if (found && !store.state.replyToMessageId) store.state.replyToMessageId = replyId;
        if (found || loaded) draftRoom.replyId = null;
    }

    async function sendMessage(event, retryRequestId = null, { automatic = false, sendAnyway = null, session = textSession() } = {}) {
        event?.preventDefault?.();
        const { owner, current } = session;
        if (!current() || (automatic && !retryRequestId)) return;
        if (!retryRequestId && !automatic && chatAccessUnavailable()) return;
        const textarea = $(".chat-composer textarea");
        if (!retryRequestId && !automatic && !sendAnyway && textarea.value.trim().toLowerCase() === '/play') {
            // Match iOS: a local command never enters the outbox or clears replies/media.
            textarea.value = '';
            keepDraft();
            textarea.blur();
            stopTyping();
            closeMessageActions();
            if (onPlay) await onPlay();
            else showToast?.('The weekly game is unavailable. Please reopen Valid.');
            return;
        }
        if (!retryRequestId && !automatic && !sendAnyway && photoGroups?.active()) return photoGroups.submit();
        if (!retryRequestId && !automatic && !sendAnyway && photoPaste.active()) return photoPaste.submit();
        let body, dailyEntryId, replyToMessageId, draftImageURL = null, chatId, phoneNumberConfirmed = null;
        if (sendAnyway) {
            // Send anyway (ChatSendController.sendPhoneNumberAnyway): the same
            // text as a new send the server won't ask about again. The composer
            // is cleared when it still holds that text.
            ({ chatId, body, replyToMessageId } = sendAnyway);
            dailyEntryId = null;
            phoneNumberConfirmed = true;
            if (!body || !chatId) return;
            if (chatId === store.state.activeChatId && textarea.value.trim() === body) {
                textarea.value = "";
                resizeComposer();
                if (store.state.replyToMessageId === replyToMessageId) {
                    store.state.replyToMessageId = null;
                    renderReplyDraft();
                }
                keepDraft();
            }
        } else if (!retryRequestId) {
            // Capture and clear the composer before the first await, so a second
            // tap (or Enter) while the outbox write runs finds nothing to send.
            chatId = store.state.activeChatId;
            body = textarea.value.trim();
            dailyEntryId = sharedMementoDraft?.entryId || null;
            if ((!body && !dailyEntryId) || !chatId) return;
            // One light, at the tap (ChatComposerInputBar.send): with the button's own tick, not a second one after the save.
            softHaptic?.();
            replyToMessageId = store.state.replyToMessageId;
            draftImageURL = sharedMementoDraft?.imageURL || null;
            // Typed here, so the server may warn about a phone number first.
            phoneNumberConfirmed = dailyEntryId ? null : false;
            textarea.value = "";
            resizeComposer();
            store.state.replyToMessageId = null;
            if (draftRoom) draftRoom.replyId = null;
            keepDraft();
            clearSharedMementoDraft();
            renderReplyDraft();
            stopTyping();
            // iOS keeps the keyboard up after sending.
            textarea.focus({ preventScroll: true });
        } else {
            const pendingRecords = await listChatTextOutbox(owner).catch(() => []);
            if (!current()) return;
            const persisted = pendingRecords.find((record) => record.client_request_id === retryRequestId);
            // Another tab may have delivered, removed or held it since the
            // drain took its snapshot. Only a manual tap can retry a bubble.
            if (automatic && !retryDue(persisted)) return;
            chatId = persisted?.chat_id || store.state.activeChatId;
            const existing = persisted ? null : store.messages(chatId).find(message => message.client_request_id === retryRequestId && String(message.sender_user_id) === String(owner));
            body = String(persisted?.body ?? existing?.body ?? "").trim();
            dailyEntryId = persisted?.daily_entry_id || existing?.daily_entry_id || null;
            replyToMessageId = persisted?.reply_to_message_id || existing?.reply_to_message_id || null;
            phoneNumberConfirmed = typeof persisted?.phone_number_confirmed === "boolean" ? persisted.phone_number_confirmed : null;
            if ((!body && !dailyEntryId) || !chatId) return;
            if (chatId === store.state.activeChatId && chatAccessUnavailable()) return;
        }
        const clientRequestId = retryRequestId || crypto.randomUUID();
        if (!automatic) await putChatTextOutbox({
            userId: owner, chatId, clientRequestId,
            body, replyToMessageId, dailyEntryId, phoneNumberConfirmed,
        }).catch(() => null);
        if (!current()) return;
        const optimistic = normalizeMessage({
            id: `pending:${clientRequestId}`, client_request_id: clientRequestId,
            chat_id: chatId, room_sequence: unsentPlace(store.messages(chatId)),
            sender_user_id: owner, sender_first_name: getUser()?.first_name,
            kind: dailyEntryId ? "memento" : "text", body,
            daily_entry_id: dailyEntryId,
            memento_image_url: draftImageURL,
            reply_to_message_id: replyToMessageId,
            status: "active", viewer_is_sender: true, created_at: new Date().toISOString(),
            delivery_state: "sending",
        });
        store.updateMessage(chatId, optimistic);
        if (store.state.activeChatId === chatId) renderMessages(!automatic);
        try {
            const message = await api.sendChatMessage(owner, chatId, {
                ...(body ? { body } : {}),
                ...(dailyEntryId ? { daily_entry_id: dailyEntryId } : {}),
                reply_to_message_id: replyToMessageId,
                client_request_id: clientRequestId,
                ...(typeof phoneNumberConfirmed === "boolean" ? { confirm_phone_number: phoneNumberConfirmed } : {}),
            });
            if (!current()) return;
            await removeChatTextOutbox(owner, clientRequestId).catch(() => null);
            if (!current()) return;
            // A message in an unfriended 1:1 asks them to follow back (FriendsCopy.requestedAfterEnd).
            if (["ended"].includes(friendshipMode(store.state.chats.find((item) => item.id === chatId) || (chatId === store.state.activeChatId ? store.state.detail?.chat : null)).kind)) {
                requestedAfterEndHere.add(String(chatId));
                if (chatId === store.state.activeChatId) renderFriendshipState();
            }
            if (!automatic && historyHasNewer && store.state.activeChatId === chatId) await openChat(chatId, { updateHistory: false, force: true, latest: true });
            if (!current()) return;
            store.updateMessage(chatId, { ...message, delivery_state: "sent" });
            if (store.state.activeChatId === chatId) renderMessages(!automatic);
            if (!automatic && store.state.activeChatId === chatId) notificationNudge.sendConfirmed();
            scheduleChatRowRefresh(chatId);
        } catch (error) {
            if (!current()) return;
            if (isPhoneNumberWarning(error)) {
                // An automatic retry never waits on the sheet, so the outbox
                // keeps delivering other rooms' texts while it is open.
                const asking = askAboutPhoneNumberFor({ chatId, clientRequestId, body, replyToMessageId, session });
                if (automatic) void asking; else await asking;
                return;
            }
            if (error?.status === 409 && error?.detail?.code === "friendship_ended") {
                // An unfriended pair that can't be asked again (a block): the room says so.
                friendshipEndedHere.add(String(chatId));
                if (chatId === store.state.activeChatId) renderFriendshipState();
            }
            if (isPhoneNumberHeld(error)) {
                if (chatId !== store.state.activeChatId) {
                    // Its room isn't open (a background retry): kept, as iOS's
                    // outbox keeps a permanent failure ("Not sent"); a retry in
                    // the room gets the held answer again.
                    await holdChatTextOutbox(owner, clientRequestId).catch(() => null);
                    if (!current()) return;
                    store.updateMessage(chatId, { ...optimistic, delivery_state: "failed" });
                    return;
                }
                // Not delivered and never retried; the bubble says why and
                // long-press Remove takes it away (ChatSendController.holdForPhoneNumber).
                await removeChatTextOutbox(owner, clientRequestId).catch(() => null);
                if (!current()) return;
                store.updateMessage(chatId, { ...optimistic, delivery_state: "failed", refused_reason: PHONE_HELD_REASON });
                renderMessages(false);
                return;
            }
            // A background retry for a room that is Memento-locked right now keeps
            // its text for the person to retry or delete, rather than dropping it.
            const keep = chatTextSendIsRetryable(error) || (automatic && error?.status === 403 && chatId !== store.state.activeChatId);
            if (keep) {
                await markChatTextOutboxAttempt(owner, clientRequestId).catch(() => null);
            } else {
                await removeChatTextOutbox(owner, clientRequestId).catch(() => null);
            }
            if (!current()) return;
            const reason = userMessage(error, "Not delivered.");
            store.updateMessage(chatId, { ...optimistic, delivery_state: "failed", error_message: reason, refused_reason: !keep && chatTextSendIsRefused(error) ? reason : null });
            if (store.state.activeChatId === chatId) renderMessages(false);
            if (!automatic) feedback("error");
            if (!automatic && chatTextSendIsRetryable(error)) scheduleOutboxRetry(await listChatTextOutbox(owner).catch(() => []), session);
        }
    }

    // 409 `phone_number_warning` (ChatSendController.askAboutPhoneNumber):
    // nothing was sent. The bubble and its outbox record go, the text returns
    // to an empty composer, and the sheet asks Edit or Send anyway.
    async function askAboutPhoneNumberFor({ chatId, clientRequestId, body, replyToMessageId, session }) {
        const { owner, current } = session;
        const sameRoom = () => current() && store.state.activeChatId === chatId;
        const dropBubble = () => store.replaceMessages(chatId, store.messages(chatId).filter((message) => message.client_request_id !== clientRequestId || !String(message.id).startsWith('pending:')), store.state.messagePageByChat.get(String(chatId)) || {});
        if (chatId !== store.state.activeChatId) {
            // Asked while its room is closed (a background retry): kept as
            // "Not sent · Tap to retry", which asks once the room is open.
            await holdChatTextOutbox(owner, clientRequestId).catch(() => null);
            if (!current()) return;
            const pending = store.messages(chatId).find((message) => message.client_request_id === clientRequestId);
            if (pending) store.updateMessage(chatId, { ...pending, delivery_state: "failed" });
            return;
        }
        await removeChatTextOutbox(owner, clientRequestId).catch(() => null);
        if (!current()) return;
        dropBubble();
        if (!sameRoom()) return;
        renderMessages(false, { preservePosition: true });
        const textarea = $(".chat-composer textarea");
        if (textarea && !textarea.value.trim()) {
            textarea.value = body;
            resizeComposer();
            if (!store.state.replyToMessageId && replyToMessageId && store.messages(chatId).some((message) => String(message.id) === String(replyToMessageId))) {
                store.state.replyToMessageId = replyToMessageId;
                renderReplyDraft();
            }
        }
        // The sheet loads only now: the server has just answered, so the app is online.
        const choice = await import('./phone-warning.js').then(sheet => sameRoom() && sheet.askAboutPhoneNumber()).catch(() => 'edit');
        // The sheet belongs to this account's open room: a sign-out, another
        // account or leaving the room drops the answer (closePhoneNumberWarning).
        if (!sameRoom()) return;
        if (choice === "send") {
            await sendMessage(null, null, { sendAnyway: { chatId, body, replyToMessageId } });
            return;
        }
        // Edit: the text is already back in the composer.
        if (chatId === store.state.activeChatId) $(".chat-composer textarea")?.focus({ preventScroll: true });
    }

    async function discardFailedMessage(clientRequestId) {
        if (!clientRequestId) return;
        closeMessageActions();
        feedback('medium');
        const chatId = store.state.activeChatId;
        await removeChatTextOutbox(userId(), clientRequestId).catch(() => null);
        if (!chatId) return;
        store.replaceMessages(chatId, store.messages(chatId).filter((message) => message.client_request_id !== clientRequestId || !String(message.id).startsWith('pending:')), store.state.messagePageByChat.get(String(chatId)) || {});
        renderMessages(false, { preservePosition: true });
    }

    async function markRoomRead() {
        if (chatAccessUnavailable()) return;
        const latest = latestSequence(store.messages());
        if (!latest || !store.state.activeChatId || document.visibilityState === "hidden") return;
        const chatId = store.state.activeChatId;
        const sequence = Math.floor(latest);
        if (readWatermark.chatId === chatId && readWatermark.sequence >= sequence) return;
        const token = { chatId, sequence };
        readWatermark = token;
        await api.markChatRead(userId(), chatId, sequence).catch(() => {
            if (readWatermark === token) readWatermark = { chatId: null, sequence: 0 };
        });
    }

    async function loadHistory(direction) {
        const chatId = store.state.activeChatId;
        const page = store.state.messagePageByChat.get(String(chatId)) || {};
        const older = direction === 'older';
        const cursor = older ? page.next_before_sequence : latestSequence(store.messages());
        if (older ? !cursor : !historyHasNewer) return;
        const token = { direction, generation: roomGeneration, revision: messagesRevision };
        historyLoading = token;
        renderHistoryEdges();
        try {
            const response = await api.getChatMessages(userId(), chatId, { limit: 50, ...(older ? { beforeSequence: cursor } : { afterSequence: cursor }) });
            if (token.generation !== roomGeneration || chatId !== store.state.activeChatId || token.revision !== messagesRevision) return;
            const items = response.items || [];
            // Never loop on a repeated cursor or a response that makes no progress.
            const progress = items.filter(item => older ? item.room_sequence < cursor : item.room_sequence > cursor);
            if (!progress.length && items.length) throw new Error('History did not advance');
            const before = store.messages();
            const merged = store.mergeMessages(chatId, progress, { prepend: older });
            const evicted = before.some(item => !merged.some(next => next.id === item.id));
            // A page never ends inside a block of photos, so it can be longer than asked for.
            historyHasNewer = older ? historyHasNewer || evicted : progress.length >= 50;
            const nextBefore = older ? response.next_before_sequence : evicted ? merged[0]?.room_sequence : page.next_before_sequence;
            if (older && nextBefore && nextBefore >= cursor) {
                historyError = direction;
            }
            store.state.messagePageByChat.set(String(chatId), { ...page, next_before_sequence: older && !progress.length ? null : nextBefore });
            messagesRevision++;
        } catch (error) {
            if (token.generation === roomGeneration && chatId === store.state.activeChatId) {
                historyError = direction;
                if ([401, 403, 404].includes(error.status)) {
                    messagesRevision++;
                    store.replaceMessages(chatId, []);
                    if (dailyLedgerEnabled()) store.state.dailyRow = null;
                }
            }
        } finally {
            if (historyLoading === token) {
                historyLoading = null;
                renderMessages(false, { preservePosition: true });
                // Focus that was on the edge goes to its button again, if there is
                // still one. A focused button makes its edge taller: the reader stays put.
                const button = historyEdgeFocus === direction && (!document.activeElement || document.activeElement === document.body)
                    ? timelineElement.querySelector(`:scope > .chat-history-edge [data-history-direction="${direction}"]`) : null;
                if (button) {
                    const position = timelineScroll.capture();
                    button.focus({ preventScroll: true });
                    timelineScroll.restore(position, { bottom: position.bottom });
                }
            }
            if (historyEdgeFocus === direction) historyEdgeFocus = null;
        }
    }

    async function jumpToLatest() {
        if (historyHasNewer) await openChat(store.state.activeChatId, { updateHistory: false, force: true, latest: true });
        else {
            softHaptic?.();
            renderMessages(true);
            await markRoomRead();
        }
    }

    // ---- New Chat (ChatCreationView / ChatCreationModel) --------------------
    // New Chat makes one-to-one chats: several people get one message each,
    // in their own chats. Groups come only from the New Group row. "Add
    // people" (from chat details) keeps its own simple picker.
    const inviteLimit = () => Math.max(1, Math.min(49, Number(getConfig()?.chat_max_members || 50) - 1));

    function closeCreation() {
        if (!creation) return;
        creation.controller.abort();
        if (creation.groupPhotoURL) URL.revokeObjectURL(creation.groupPhotoURL);
        creation = null;
        inviteMode = false;
        $(".chat-person-search input").value = "";
        $(".chat-create-status").textContent = "";
        for (const part of $$(".chat-people-list, .chat-create-bar, .chat-group-details")) part.replaceChildren();
    }

    function currentCreation(current) {
        return current && current === creation && current.owner === userId() && current.revision === api.sessionRevision
            && (current.mode !== 'add' || current.chatId === store.state.activeChatId);
    }

    async function openCreateChat({ addToCurrent = false } = {}) {
        closeCreation();
        inviteMode = addToCurrent;
        creation = { controller: new AbortController(), owner: userId(), revision: api.sessionRevision, chatId: store.state.activeChatId,
            mode: addToCurrent ? 'add' : 'direct', step: 'people', people: [], loading: true, selected: [], groups: [], message: '', working: false,
            groupName: '', groupPhoto: null, groupPhotoURL: null, blocked: new Set(), contactsKnown: false, requestIds: new Map(), textIds: new Map(), clientRequestId: crypto.randomUUID() };
        showScreen("create");
        $(".chat-person-search input").value = "";
        renderCreation();
        const current = creation;
        // Keep delivery available if connectivity drops while composing.
        if (!addToCurrent && friendsDraftsOn()) void import("./creation-delivery.js").catch(() => {});
        try {
            const { loadPeople } = await import("./creation-people.js");
            if (!currentCreation(current)) return;
            const loaded = await loadPeople(api, current.owner, current.controller.signal);
            if (!currentCreation(current)) return;
            Object.assign(current, loaded);
            current.loading = false;
            renderCreation();
            if (!addToCurrent && getFriends) {
                const active = () => currentCreation(current) && activation?.isCurrent() && chatsEnabled();
                current.friendsReady = Promise.all([import("./creation-friends.js"), getFriends()])
                    .then(([{ connectFriends }, friends]) => connectFriends(current, friends, {
                        current: active, isBlocked, ensureBlocks, render: () => { renderCreationPeople(); renderCreationQuota(); }, renderSelection: renderCreation,
                        showToast, openProfile, feedback,
                    })).catch(() => { /* Keep the chat picker available without Friends. */ });
            }
        } catch {
            if (!currentCreation(current)) return;
            $(".chat-create-status").textContent = "Couldn't load people.";
            $(".chat-people-list").innerHTML = retryPeopleButton();
        }
    }

    // Friends picked over New Chat (contacts/) join its people; the selection stays.
    window.addEventListener("valid:contacts-changed", async () => {
        const current = creation;
        if (!currentCreation(current) || current.loading) return;
        const { loadPeople } = await import("./creation-people.js");
        const loaded = await loadPeople(api, current.owner, current.controller.signal).catch(() => null);
        if (!loaded || !currentCreation(current)) return;
        Object.assign(current, loaded);
        renderCreationPeople();
    });

    const retryPeopleButton = () => `<button type="button" class="secondary-button" data-create-reload>${uiIcon('refresh')}<span>Check again</span></button>`;

    function creationGroups() {
        return store.state.chats.filter(chat => isGroupChatSummary(chat) && chat.membership_status === 'accepted' && !chat.read_only && !chat.has_viewer_blocked_member);
    }

    function directPartnerIds() {
        return new Set(store.state.chats.filter(chat => !isGroupChatSummary(chat) && chat.membership_status === 'accepted')
            .map(chat => String((chat.member_previews || []).find(member => String(member.user_id) !== String(userId()))?.user_id || '')).filter(Boolean));
    }

    function selectedCreationPeople() {
        const byId = new Map(creation.people.map(person => [person.id, person]));
        return creation.selected.map(id => byId.get(id)).filter(Boolean);
    }

    function selectedCreationGroups() {
        const byId = new Map(store.state.chats.map(chat => [chat.id, chat]));
        return creation.groups.map(id => byId.get(id)).filter(Boolean);
    }

    function creationRecipientCount() { return creation.selected.length + creation.groups.length; }
    function creationSendsSeparately() {
        const count = creationRecipientCount();
        return creation.mode === "direct" && (count > 1 || (creation.messagingEach && count > 0));
    }

    function clearSendSummary() {
        creation.results = null;
        creation.expanded = false;
        if (!creationRecipientCount()) creation.messagingEach = false;
    }

    // ChatCreationModel.localExistingChat: the chat with exactly these people.
    function existingCreationChat() {
        const ids = new Set(creation.selected);
        const looks = creation.mode === 'direct' ? creation.selected.length === 1 && !creation.groups.length : creation.mode === 'group' && creation.selected.length >= 2;
        if (!looks) return null;
        return store.state.chats.find(chat => {
            const previews = (chat.member_previews || []).map(member => String(member.user_id)).filter(id => id !== String(userId()));
            return chat.membership_status === 'accepted' && Number(chat.accepted_count || 0) + Number(chat.pending_count || 0) === ids.size + 1
                && previews.length === ids.size && previews.every(id => ids.has(id));
        }) || null;
    }

    function renderCreation() {
        if (!creation) return;
        const { mode, step } = creation;
        const header = $('[data-chat-screen="create"] .chat-create-header');
        header.querySelector('strong').textContent = mode === 'add' ? 'Add people' : step === 'details' ? 'Group Details' : mode === 'group' ? 'New Group' : 'New Chat';
        header.querySelector('[data-create-back]').textContent = step === 'people' && mode !== 'group' ? (mode === 'add' ? 'Cancel' : 'Close') : 'Back';
        $('.chat-person-search').classList.toggle('hidden', step !== 'people' || creation.loading || !creation.people.length);
        $('.chat-people-list').classList.toggle('hidden', step !== 'people');
        $('.chat-group-details').classList.toggle('hidden', step !== 'details');
        if (creation.loading) {
            $('.chat-people-list').innerHTML = `<div class="chat-create-loading" role="status"><span class="chat-say-hi-progress" aria-hidden="true"></span><p>Loading people…</p></div>`;
            $('.chat-create-bar').classList.add('hidden');
            return;
        }
        if (step === 'people') renderCreationPeople();
        else renderGroupDetails();
        renderCreationBar();
    }

    function renderCreationPeople() {
        const query = $(".chat-person-search input").value.trim();
        const existingMembers = new Set(creation.mode === 'add' ? (store.state.detail?.members || []).map(member => String(member.user_id)) : []);
        const partners = directPartnerIds();
        creation.renderPeople({
            list: $('.chat-people-list'), query, members: existingMembers,
            groups: creation.mode === 'direct' ? creationGroups() : [],
            api, partners, conversationAvatarMarkup, streakLabelMarkup, retry: retryPeopleButton(),
        });
    }

    function renderGroupDetails() {
        const people = selectedCreationPeople();
        const existing = existingCreationChat();
        const photo = creation.groupPhotoURL ? `<img src="${escapeChatHTML(creation.groupPhotoURL)}" alt="">` : uiIcon('camera-filled');
        $('.chat-group-details').innerHTML = `<div class="chat-group-details-head"><h2>Finish your group</h2><p>You and ${people.length} friends</p></div>${existing ? `<div class="chat-existing-group">${uiIcon('chat-pair-filled')}<span><strong>This group already exists</strong><small>Open ${escapeChatHTML(existing.display_name)} instead of making a duplicate.</small></span></div>` : `<div class="chat-group-setup"><label class="chat-group-photo"><span class="chat-group-photo-circle">${photo}</span><span><strong>Group photo</strong><small>Tap to add or change</small></span><input type="file" accept="image/*" class="visually-hidden" data-group-photo></label><label class="chat-group-name"><span class="visually-hidden">Group name</span><input type="text" maxlength="40" placeholder="Group name (optional)" value="${escapeChatHTML(creation.groupName)}" data-group-name></label><small>Leave it blank and we'll use everyone's first names.</small></div>`}<section class="chat-group-people"><h3>People</h3><div>${people.map(person => {
            const image = safeMediaURL(person.avatar, api);
            return `<span class="chat-group-person"><span class="chat-avatar">${image ? mediaImageMarkup(image, { initials: person.first.slice(0, 1) }) : `<span>${escapeChatHTML(person.first.slice(0, 1))}</span>`}</span><small>${escapeChatHTML(person.first)}</small></span>`;
        }).join('')}</div></section>`;
    }

    // Quota updates can arrive while typing. Keep the textarea and its focus.
    function renderCreationQuota() {
        const field = $('.chat-create-bar .chat-separate-message');
        if (!field) return;
        const message = creation.friendActions?.quotaNotice(store.state.chats);
        const notice = $('.chat-create-quota');
        if (!message) return notice?.remove();
        if (!notice) field.insertAdjacentHTML('beforebegin', `<div class="chat-create-quota" role="status">${uiIcon('person-badge-clock-filled')}<span></span></div>`);
        const label = $('.chat-create-quota span');
        if (label.textContent !== message) label.textContent = message;
    }

    // A group can only contain people. Existing group chats are destinations
    // for separate sends, so they don't count toward the two-person minimum.
    function canMakeGroup() {
        return currentCreation(creation) && creation.step === "people" && creation.mode === "direct"
            && creation.selected.length >= 2 && friendsInstance?.enabled() && chatsEnabled();
    }

    function renderMakeGroup() {
        if (!creation) return;
        const bar = $(".chat-create-bar");
        const button = bar.querySelector("[data-make-group]");
        if (!canMakeGroup() || !bar.querySelector("[data-create-send]")) return button?.remove();
        if (!button) bar.insertAdjacentHTML("beforeend", '<button type="button" class="chat-make-group" data-make-group>Make a group instead</button>');
        bar.querySelector("[data-make-group]").disabled = creation.working;
    }
    window.addEventListener("valid:config-refreshed", () => {
        // An unfinished delivery has IDs tied to one protocol. Do not let
        // a config refresh replay accepted recipients through the other.
        if (creation?.sendProtocol != null && creation.sendProtocol !== friendsDraftsOn()) {
            closeCreation();
            showChatList();
            return;
        }
        renderMakeGroup();
    });

    function enterGroupMode() {
        if (!currentCreation(creation) || creation.mode !== "direct" || creation.working || creation.step !== "people"
            || !activation?.isCurrent() || !chatsEnabled()) return;
        feedback("selection");
        $(".chat-person-search input").blur();
        $("[data-separate-message]")?.blur();
        clearSendSummary();
        creation.mode = "group";
        creation.groups = [];
        renderCreation();
    }

    function renderCreationBar() {
        const bar = $('.chat-create-bar');
        const count = creationRecipientCount();
        const { mode, step, working } = creation;
        if (mode === "direct" && !count) creation.messagingEach = false;
        const results = mode === "direct" && creation.results
            ? creation.delivery.resultsMarkup(creation.results, { done: !count, expanded: creation.expanded }) : "";
        if (step === "people" && !count) {
            bar.classList.toggle("hidden", !results);
            bar.innerHTML = results;
            return;
        }
        bar.classList.remove('hidden');
        const people = selectedCreationPeople();
        const names = [...selectedCreationGroups().map(chat => chat.display_name), ...people.map(person =>
            people.some(other => other !== person && other.first === person.first) ? person.name : person.first)];
        const hint = mode !== 'group' ? 'Each gets it in their own chat' : count < 2 ? 'Pick at least 2 people for a group' : '';
        const summary = step === 'people' && (creationSendsSeparately() || mode === 'group')
            ? `<div class="chat-send-summary"><strong>${escapeChatHTML(names.join(', '))}</strong>${hint ? `<small>${hint}</small>` : ''}</div>` : '';
        if (mode === 'add') {
            bar.innerHTML = `<button type="button" class="send-pill chat-create-start" data-create-start ${working ? 'disabled' : ''}><span class="send-pill-title">${working ? 'Adding…' : `Add ${count}`}</span>${uiIcon('arrow-right')}</button>`;
            return;
        }
        if (step === 'people' && creationSendsSeparately()) {
            const draft = bar.querySelector('[data-separate-message]')?.value ?? creation.message;
            bar.innerHTML = `${results}${summary}<label class="chat-separate-message"><span class="visually-hidden">Message each of them</span><textarea rows="1" maxlength="2000" placeholder="${escapeChatHTML(SEPARATE_MESSAGE_PLACEHOLDER)}" data-separate-message ${working ? "readonly" : ""}>${escapeChatHTML(draft)}</textarea></label><button type="button" class="send-pill chat-create-start" data-haptic="medium" data-create-send ${working ? 'disabled' : ''}><span class="send-pill-title">${working ? 'Sending…' : names.length === 1 ? `Send to ${escapeChatHTML(names[0])}` : `Send to ${names.length}`}</span>${uiIcon('send')}</button>`;
            renderCreationQuota();
            renderMakeGroup();
            return;
        }
        const soleGroup = mode === 'direct' && !creation.selected.length && creation.groups.length === 1 ? selectedCreationGroups()[0] : null;
        const existing = existingCreationChat();
        let title, icon = 'arrow-right', enabled = true;
        if (soleGroup) { title = `Open ${soleGroup.display_name}`; icon = 'next'; }
        else if (step === 'details') title = existing ? 'Open Group' : 'Create Group';
        else if (mode === 'group') { const missing = 2 - creation.selected.length; title = missing > 0 ? `Add ${missing} more` : 'Next'; enabled = missing <= 0; }
        else title = `Chat with ${selectedCreationPeople()[0]?.first || 'them'}`;
        if (existing && !soleGroup) icon = 'next';
        const workingTitle = step === 'details' ? 'Creating group…' : 'Starting chat…';
        bar.innerHTML = `${summary}<button type="button" class="send-pill chat-create-start" data-haptic="medium" data-create-start ${working || !enabled ? 'disabled' : ''}><span class="send-pill-title">${escapeChatHTML(working ? workingTitle : title)}</span>${uiIcon(icon)}</button>`;
    }

    function togglePerson(id) {
        if (!creation || creation.working) return;
        const index = creation.selected.indexOf(id);
        if (index >= 0) creation.selected.splice(index, 1);
        else if (creation.selected.length < inviteLimit()) creation.selected.push(id);
        feedback('selection');
        clearSendSummary();
        renderCreationPeople();
        renderCreationBar();
    }

    function toggleGroup(id) {
        if (!creation || creation.working || creation.mode !== 'direct') return;
        const index = creation.groups.indexOf(id);
        if (index >= 0) creation.groups.splice(index, 1); else creation.groups.push(id);
        feedback('selection');
        clearSendSummary();
        renderCreationPeople();
        renderCreationBar();
    }

    function creationBack() {
        if (!creation) return backFromRoom();
        if (creation.step === 'details') { creation.step = 'people'; return renderCreation(); }
        if (creation.mode === 'group') { creation.mode = 'direct'; return renderCreation(); }
        return backFromRoom();
    }

    // The safety checks before starting anything (ChatInviteReview.decide):
    // blocked people first, then anyone not in the viewer's contacts.
    async function reviewCreationPeople(current, blocksOnly = false) {
        const people = selectedCreationPeople();
        const blocked = people.filter(person => creation.blocked.has(person.id));
        if (blocked.length) {
            feedback('warning');
            const names = new Intl.ListFormat(undefined, { type: 'conjunction' }).format(blocked.map(person => person.name));
            const ok = await confirmSheet({
                mark: "hand-filled",
                title: blocked.length === 1 ? "You blocked this person" : "You blocked some people",
                message: creation.mode === 'direct' && creationSendsSeparately() ? `You blocked ${names}. Unblock them before sending these invites?` : `You blocked ${names}. Unblock them before inviting them to chat?`,
                confirmLabel: current.mode === "add" ? "Unblock & Invite" : "Unblock & Start",
            });
            if (!ok || !currentCreation(current) || people.some(person => !current.selected.includes(person.id))) return false;
            current.working = true;
            try {
                for (const person of blocked) {
                    await api.unblockUser(current.owner, person.id);
                    if (!currentCreation(current)) return false;
                    current.blocked.delete(person.id);
                }
            } catch (error) {
                if (currentCreation(current)) showToast?.(`Couldn't unblock everyone. ${userMessage(error, 'Try again.')}`);
                return false;
            } finally {
                current.working = false;
                if (currentCreation(current)) renderCreation();
            }
        }
        if (blocksOnly) return true;
        const unknown = people.filter(person => !person.contact).map(person => person.name);
        if (!people.length || (creation.contactsKnown && !unknown.length)) return true;
        feedback('warning');
        const unavailable = !creation.contactsKnown;
        const confirmed = await confirmSheet({
            mark: "person-question",
            title: unavailable || unknown.length !== 1 ? "Do you know everyone here?" : `Do you know ${unknown[0]}?`,
            message: unavailable ? "Valid couldn't verify these people against your contacts. Only continue if you know everyone."
                : unknown.length === 1 ? `${unknown[0]} isn't in your contacts. Only continue if you know them.`
                : `${new Intl.ListFormat(undefined, { type: 'conjunction' }).format(unknown)} aren't in your contacts. Only continue if you know them.`,
            confirmLabel: creation.mode === 'group' ? "Create anyway" : current.mode === "add" || creationSendsSeparately() ? "Send anyway" : "Start anyway",
            cancelLabel: "Go back",
        });
        return confirmed && currentCreation(current) && people.every(person => current.selected.includes(person.id));
    }

    async function startCreation() {
        const current = creation;
        if (!currentCreation(current) || current.working || current.loading) return;
        if (current.mode === 'add') {
            if (await reviewCreationPeople(current) && currentCreation(current)) return addPeopleToCurrent();
            return;
        }
        // Existing chats and drafts can open before the invitation review.
        if (current.selected.some(id => current.blocked.has(id)) && (current.mode === 'direct' || existingCreationChat())) {
            if (!await reviewCreationPeople(current, true) || !currentCreation(current)) return;
        }
        const soleGroup = creation.mode === 'direct' && !creation.selected.length && creation.groups.length === 1 ? selectedCreationGroups()[0] : null;
        const existing = existingCreationChat();
        if (soleGroup || existing) return finishCreation(soleGroup || existing);
        if (creation.mode === 'group' && creation.step === 'people') {
            if (creation.selected.length < 2) return;
            creation.step = 'details';
            return renderCreation();
        }
        // Friends v2: one person in a new 1:1 opens what the server says
        // (NewChatOpener): their room, or a draft until the first send.
        if (creation.mode === 'direct' && creation.selected.length === 1 && !creation.groups.length && friendsDraftsOn()) {
            const person = selectedCreationPeople()[0];
            if (!person || await openDirect({ user_id: person.id, first_name: person.first, display_name: person.name, username: person.username, school_name: person.school, profile_picture_url: person.avatar }, { fromCreation: true })) return;
            if (!current.selected.includes(person.id)) return;
        }
        if (!currentCreation(current) || !await reviewCreationPeople(current) || !currentCreation(current)) return;
        current.working = true;
        renderCreationBar();
        try {
            const people = selectedCreationPeople();
            const typed = current.groupName.trim();
            const name = current.mode === 'group' ? (typed || `${people.slice(0, 3).map(person => person.first).join(', ')}${people.length > 3 ? ` +${people.length - 3}` : ''}`.slice(0, 40)) : null;
            let chat = await api.createChat(userId(), [...current.selected], name, current.clientRequestId, current.mode === 'group' ? 'new_group' : 'new_chat');
            if (!currentCreation(current)) return;
            if (current.mode === 'group' && current.groupPhoto) chat = await api.uploadChatPhoto(userId(), chat.id, current.groupPhoto).catch(() => chat);
            if (!currentCreation(current)) return;
            successHaptic?.();
            await finishCreation(chat);
        } catch (error) {
            current.working = false;
            if (!currentCreation(current)) return;
            renderCreationBar();
            showToast?.(userMessage(error, "Couldn't create chat. Try again."));
        }
    }

    // ---- Draft chat (ChatDraftView) -----------------------------------------
    const friendsDraftsOn = () => getConfig()?.friends_enabled === true;
    let draftView = null;
    let draftOpening = false;

    // A draft and its typed text never outlive the account (sign-out, a switch).
    function closeDraft() {
        if (!draftView) return;
        void draftView.then(({ view }) => view.close()).catch(() => null);
        if (!$('[data-chat-screen="draft"]').classList.contains("hidden")) showScreen("list");
    }

    function loadDraftView() {
        draftView ||= import('./draft.js').then(({ createChatDraft, draftRoute }) => ({
            route: draftRoute,
            view: createChatDraft({
                screen: $('[data-chat-screen="draft"]'), api, getUserId: userId, feedback,
                onOpened: async (chat) => {
                    store.upsertChat(chat);
                    renderChatList();
                    await openChat(chat.id, { updateHistory: false, force: true });
                },
                onBack: () => showChatList(),
                onOpenProfile: (person) => openProfile?.(person),
            }),
        })).catch((error) => { draftView = null; throw error; });
        return draftView;
    }

    /**
     * NewChatOpener.open for someone who may not be a friend: asks the server
     * (GET /direct-chats/{id}) and opens their room or a draft. False when
     * the server has no such route or says they are friends: the caller goes
     * on as before (their 1:1).
     */
    async function openDirect(person, { fromCreation = false } = {}) {
        if (draftOpening || !person?.user_id) return true;
        const source = fromCreation ? creation : null;
        draftOpening = true;
        if (fromCreation && creation) { creation.working = true; renderCreationBar(); }
        try {
            let preview;
            try {
                preview = await api.request(`/users/${encodeURIComponent(userId())}/direct-chats/${encodeURIComponent(person.user_id)}`);
            } catch (error) {
                if (error?.status === 404 && error?.detail?.code !== 'friends_reach_unavailable') return false;
                throw error;
            }
            const { route, view } = await loadDraftView();
            if (fromCreation && (!currentCreation(source) || !source.selected.includes(person.user_id))) return true;
            const next = route(preview);
            if (next.kind === 'friendChat') return false;
            if (next.kind === 'room') {
                closeCreation();
                await openChat(next.chatId, { updateHistory: true, force: true });
                return true;
            }
            if (next.kind === 'unavailable') {
                showToast?.(next.message);
                return true;
            }
            closeCreation();
            showScreen('draft');
            view.open(person, next.mode);
            return true;
        } catch (error) {
            showToast?.(userMessage(error, "Couldn't open the chat. Try again."));
            return true;
        } finally {
            draftOpening = false;
            if (fromCreation && currentCreation(source)) { creation.working = false; renderCreationBar(); }
        }
    }

    async function finishCreation(chat) {
        store.upsertChat(chat);
        closeCreation();
        renderChatList();
        await openChat(chat.id, { updateHistory: true, force: true });
    }

    // One message to each, in their own chats (ChatCreationModel.sendSeparately).
    async function sendCreationSeparately() {
        const current = creation;
        if (!currentCreation(current) || current.working || current.reviewing || !creationSendsSeparately()) return;
        current.reviewing = true;
        const friendsOn = friendsDraftsOn();
        const selection = [...current.selected];
        const groups = [...current.groups];
        current.message = $('[data-separate-message]')?.value || '';
        const body = current.message.trim() || SAY_HI_WAVE;
        try {
            if (!await reviewCreationPeople(current) || !currentCreation(current) || !creationSendsSeparately()
                || friendsOn !== friendsDraftsOn() || !activation?.isCurrent() || !chatsEnabled()
                || selection.length !== current.selected.length || !selection.every(id => current.selected.includes(id))
                || groups.length !== current.groups.length || !groups.every(id => current.groups.includes(id))) return;
        } finally { current.reviewing = false; }
        clearSendSummary();
        current.working = true;
        current.messagingEach = true;
        current.sendProtocol = friendsOn;
        renderCreationBar();
        if (friendsOn) return sendEachWithFriends(current, body);
        return sendLegacySeparately(current, body);
    }

    async function sendEachWithFriends(current, body) {
        const visit = activation;
        const sameSession = () => current.owner === userId() && current.revision === api.sessionRevision
            && visit === activation && visit?.isCurrent() && chatsEnabled() && friendsDraftsOn();
        const active = () => sameSession() && currentCreation(current) && current.mode === "direct";
        try {
            const [delivery, friends, ready] = await Promise.all([
                import("./creation-delivery.js"), getFriends(), ensureBlocks({ feed: true }), current.friendsReady,
            ]);
            if (!active() || !ready || !friends?.enabled()) throw new Error();
            current.delivery = delivery;
            const graph = friends.store;
            const eligible = target => {
                if (!active() || !friends.enabled()) return false;
                if (target.group) return current.groups.includes(target.id) && creationGroups().some(row => row.id === target.id);
                return current.selected.includes(target.id) && !current.blocked.has(target.id)
                    && !isBlocked(current.owner, target.id) && !graph.isForgotten(target.id);
            };
            const people = selectedCreationPeople();
            const groups = selectedCreationGroups();
            if (people.length !== current.selected.length || groups.length !== current.groups.length) throw new Error();
            const results = await delivery.sendEach({
                people, groups, liveChats: () => store.state.chats, owner: current.owner, body, api, store: graph,
                eligible, attempts: current.attempts ??= new Map(), queue: queueSeparateText,
            });
            if (!sameSession()) return;
            void retryPendingMessages(null);
            void loadChats({ quiet: true });
            if (people.length && graph.canAddPeople()) void graph.loadAddQuota();
            if (!active()) {
                const notice = delivery.noticeAfterClose(results);
                if (notice && !creation) showToast?.(notice);
                return;
            }
            const visible = results.filter(result => (result.group ? current.groups : current.selected).includes(result.id));
            const retry = new Set(visible.filter(row => row.retryable).map(row => row.id));
            current.selected = current.selected.filter(id => retry.has(id));
            current.groups = current.groups.filter(id => retry.has(id));
            if (visible.length && visible.every(row => row.outcome === "sent")) {
                successHaptic?.();
                closeCreation();
                showChatList();
                return;
            }
            current.results = visible;
            if (!creationRecipientCount()) current.message = "";
            feedback("warning");
        } catch {
            if (sameSession() && (!creation || active())) showToast?.("Couldn't send. Try again.");
        } finally {
            current.working = false;
            if (currentCreation(current)) renderCreation();
        }
    }

    async function sendLegacySeparately(current, body) {
        const started = new Map();
        await Promise.all(current.selected.map(async personId => {
            const requestId = current.requestIds.get(personId) || crypto.randomUUID();
            current.requestIds.set(personId, requestId);
            try { started.set(personId, (await api.createChat(userId(), [personId], null, requestId, 'new_chat')).id); } catch (_) { /* reported below */ }
        }));
        const groupIds = new Set(creationGroups().map(chat => chat.id));
        const deliveries = [...[...started].map(([personId, chatId]) => ({ chatId, personId })), ...current.groups.filter(id => groupIds.has(id)).map(groupId => ({ chatId: groupId, groupId }))];
        const reached = new Set();
        for (const delivery of deliveries) {
            if (!currentCreation(current)) return;
            if (delivery.personId && !current.selected.includes(delivery.personId)) continue;
            const textId = current.textIds.get(delivery.chatId) || crypto.randomUUID();
            current.textIds.set(delivery.chatId, textId);
            try {
                await api.sendChatMessage(userId(), delivery.chatId, { body, client_request_id: textId, reply_to_message_id: null });
                reached.add(delivery.personId || delivery.groupId);
            } catch (_) { /* reported below */ }
        }
        if (!currentCreation(current)) return;
        current.selected = current.selected.filter(id => !reached.has(id));
        current.groups = current.groups.filter(id => !reached.has(id));
        current.working = false;
        void loadChats({ quiet: true });
        if (creationRecipientCount()) {
            const missed = [...selectedCreationPeople().map(person => person.first), ...selectedCreationGroups().map(chat => chat.display_name)];
            renderCreation();
            return showToast?.(`Couldn't send to ${missed.length ? new Intl.ListFormat(undefined, { type: 'conjunction' }).format(missed) : 'everyone'}. Try again.`);
        }
        successHaptic?.();
        closeCreation();
        showChatList();
    }

    async function addPeopleToCurrent() {
        const current = creation;
        if (!current.selected.length) return;
        current.working = true;
        renderCreationBar();
        try {
            const chat = await api.inviteChatMembers(current.owner, current.chatId, [...current.selected]);
            if (!currentCreation(current)) return;
            store.upsertChat(chat);
            successHaptic?.();
            closeCreation();
            await openChat(current.chatId, { updateHistory: false, force: true });
        } catch (error) {
            current.working = false;
            if (!currentCreation(current)) return;
            renderCreationBar();
            showToast?.(userMessage(error, "Could not add people."));
        }
    }

    // ---- Requests (ChatRequestsInboxRow, ChatRequestsView) -----------------
    // The Friends store (add requests) loads after the list; the screen's
    // code loads when Requests opens.
    let friendsInstance = null;
    let requestsView = null;
    let requestsViewPromise = null;
    let requestsFromRequests = false;

    const isWaitingFrom = (chat, card) => chat?.membership_status === "invited" && chat.membership_id && chat.owner_user_id === card.user_id &&
        chat.owner_user_id !== userId() && (!card.chat_id || chat.id === card.chat_id) && !chat.has_viewer_blocked_member;
    const canReviewRequest = (chat, card) => isWaitingFrom(chat, card) && invitationIsFriendRequest(chat);

    const requestCards = viewer => api.request(`/users/${encodeURIComponent(viewer)}/people/requests`, { cache: "no-store" });

    // Outside Chats there is no live inbox to match against. The single
    // summary also works for requests below the first page of the inbox.
    async function prepareFriendReview(card) {
        const viewer = userId(), revision = api.sessionRevision;
        void loadInvitationReview().catch(() => null);
        const [detail, answer] = await Promise.all([
            api.getChat(viewer, card.chat_id), requestCards(viewer), ensureBlocks?.({ feed: true }),
        ]);
        if (viewer !== userId() || revision !== api.sessionRevision || isBlocked?.(viewer, card.user_id) ||
            answer?.can_add_people === false || !canReviewRequest(detail?.chat, card)) return null;
        const match = answer?.incoming?.find(item => item.chat_id === card.chat_id && item.user_id === card.user_id);
        return match ? { chat: detail.chat, card: match } : null;
    }

    async function startFriendsRequests({ fromFriends = false } = {}) {
        if (friendsInstance || !getFriends) return;
        try {
            const friends = await getFriends();
            if (!friends || friendsInstance) return;
            friendsInstance = friends;
            renderMakeGroup();
            friends.setRequestReviewer?.(card => {
                const config = getConfig();
                if (!activation?.isCurrent?.() || !userId() || String(userId()) !== viewUserId ||
                    config?.enable_chats !== true || config.enable_web_chats !== true || store.state.activeChatId) return false;
                // Resolve at tap time. A stale chat ID must never open a joined room or a different sender.
                const chat = currentRequestEntries().find(entry => entry.card === card)?.chat;
                if (!isWaitingFrom(chat, card)) return false;
                requestsFromRequests = false;
                // Only the current request card may preview an add request's message, never an
                // older wave; a friend's plain invitation keeps its own ("said hi", Wave back).
                const plain = !invitationIsFriendRequest(chat) && !card.held && !card.messages_held;
                openInvitation(plain ? chat : { ...chat, invitation_preview: null }, { overFriends: true });
                return true;
            });
            friends.setRequestSource?.({
                load: async () => { const view = await loadRequestsView(); return view.joined ? view : null; },
                open(chat) {
                    if (!activation?.isCurrent?.() || store.state.activeChatId) return false;
                    requestsFromRequests = false;
                    openInvitation(chat, { overFriends: true });
                    return true;
                },
                answered: requestAnswered, feedback,
            });
            friends.store?.events?.addEventListener("change", () => { renderRequestsRow(); requestsView?.render(); });
            // Friends is already running and prepareFriendReview just rechecked the card.
            // A second snapshot could arrive after the answer and restore the request.
            if (!fromFriends) await friends.start?.();
            syncGroupFriends();
            renderRequestsRow();
        } catch (_) { /* Requests then counts the invitations alone. */ }
    }

    // The list outlives a sign-out until Chats opens again; the Friends page can draw before that.
    const accountChats = () => viewUserId && String(userId()) === viewUserId ? store.state.chats : [];

    function currentRequestEntries() {
        if (requestsView) return requestsView.entries();
        const store2 = friendsInstance?.store;
        const incoming = (store2?.incoming?.() || []).filter((card) => !store2.isForgotten?.(card.user_id));
        const chats = accountChats();
        return requestEntries({
            invitedChats: chats.filter((chat) => chat.membership_status === "invited"),
            incoming,
            addedIds: new Set((store2?.friendItems?.() || []).map((item) => String(item.user_id))),
            joinedChatIds: new Set(chats.filter((chat) => chat.membership_status === "accepted").map((chat) => String(chat.id))),
        });
    }
    const requestCount = () => currentRequestEntries().length;
    const friendsEnabled = () => friendsInstance?.enabled?.() ?? getConfig()?.friends_enabled === true;

    // ChatRequestsInboxRow: the list's top row while requests wait.
    function renderRequestsRow() {
        friendsInstance?.requestsChanged?.();
        const slot = $(".chat-requests-slot");
        if (!slot) return;
        const entries = currentRequestEntries();
        // A public account's new followers: named when nothing else waits, never in the badge.
        const fans = friendsInstance?.store?.state?.requests;
        if (!entries.length && !fans?.fan_count) { if (slot.innerHTML) slot.innerHTML = ""; return; }
        const first = entries[0] || {};
        const photo = safeMediaURL(first.card?.profile_picture_url
            || (first.chat && (isGroupChatSummary(first.chat) ? first.chat.chat_photo_url : first.chat.pair_profile_picture_url)), api);
        const subtitle = entries.length ? requestsRowSubtitle(entries.length, friendsEnabled()) : newFollowersLine(fans.fan_count, fans.fans_while_public);
        const count = entries.length > 99 ? "99+" : String(entries.length);
        const inner = `<span class="chat-requests-avatar">${photo ? mediaImageMarkup(photo, { initials: "R" }) : uiIcon("person-circle-plus")}</span><span class="chat-requests-text"><strong>Requests</strong><small>${escapeChatHTML(subtitle)}</small></span>${entries.length ? `<b class="chat-requests-count" aria-hidden="true">${count}</b>` : ""}<span class="chat-requests-chevron" aria-hidden="true">${uiIcon("next")}</span>`;
        // One element for the row's life: a count change updates it in place.
        let button = slot.querySelector("[data-open-requests]");
        if (!button) {
            slot.innerHTML = `<button class="chat-requests-row" type="button" data-open-requests aria-description="Shows people who want to chat"></button>`;
            button = slot.firstElementChild;
        }
        button.setAttribute("aria-label", `Requests, ${subtitle}`);
        if (button.__requestsMarkup !== inner) { button.innerHTML = inner; button.__requestsMarkup = inner; }
    }

    function requestAnswered(chatId, accepted, chat) {
        if (chatId && !accepted) removeChatRow(String(chatId));
        else {
            if (accepted && chat) store.upsertChat(chat);
            renderChatList();
        }
        const current = sameInbox();
        void loadChats({ quiet: true }).then(() => {
            // Follow back can return only the room ID, outside page one.
            if (current() && accepted && !chat && chatId) void refreshChatRow(String(chatId));
        });
    }

    function loadRequestsView() {
        requestsViewPromise ||= import("./requests.js").then(({ createChatRequests }) => {
            requestsView = createChatRequests({
                screen: $('[data-chat-screen="requests"]'), api, getUserId: userId, getConfig,
                friends: friendsInstance, chats: accountChats,
                faceURL: (path) => safeMediaURL(path, api), inviterName: invitedByDisplayName,
                openInvitation: (chat) => { requestsFromRequests = true; openInvitation(chat); },
                openProfile: (card) => openProfile?.(card),
                onAnswered: requestAnswered,
                onChange: () => friendsInstance?.requestsChanged?.(),
                onBlocked: (personId) => {
                    removeChatRows(item => !isGroupChatSummary(item) && String(item.owner_user_id) === String(personId) && item.membership_status === "invited");
                },
                showToast, feedback, safety: safety || (() => import("../safety/index.js")),
            });
            return requestsView;
        }).catch((error) => { requestsViewPromise = null; throw error; });
        return requestsViewPromise;
    }

    async function openRequests({ updateHistory = true } = {}) {
        if (store.state.activeChatId) leaveRoom();
        feedback("selection");
        // With Friends on, every request waits at the top of the Friends page (FriendsView);
        // the screen below is the invitations' own without it.
        await startFriendsRequests();
        if (!activation?.isCurrent?.()) return;
        if (friendsInstance?.enabled?.()) {
            if (!updateHistory) {
                const url = new URL(location.href);
                url.searchParams.delete("requests");
                history.replaceState({ validApp: true, panel: "chats" }, "", `${url.pathname}${url.search}`);
                showScreen("list");
            }
            return friendsInstance.open();
        }
        if (updateHistory) {
            const url = new URL(location.href);
            url.searchParams.set("tab", "chats");
            url.searchParams.set("requests", "1");
            url.searchParams.delete("chat");
            history.pushState({ validApp: true, panel: "chats", requests: true }, "", `${url.pathname}${url.search}`);
        }
        showScreen("requests");
        try {
            // Its rows are the Friends page's, and so is their look.
            const [view] = await Promise.all([loadRequestsView(), friendsInstance?.styled?.()]);
            view.render();
            void view.refresh();
        } catch (_) {
            $('.chat-requests-body').innerHTML = `<p class="chat-requests-explainer" role="status">${escapeChatHTML(SAFETY_FLOWS_UNAVAILABLE)}</p>`;
        }
    }

    function closeRequests() {
        if (history.state?.requests === true) history.back();
        else {
            const url = new URL(location.href);
            url.searchParams.delete("requests");
            history.replaceState({ validApp: true, panel: "chats" }, "", `${url.pathname}${url.search}`);
        }
        showScreen("list");
        renderChatList();
    }

    // ---- Chat invite (ChatInvitationReviewView) ----------------------------
    let invitation = null, blockRetry = 0;
    function clearInvitation() {
        invitation = null;
        $(".chat-invite-body").replaceChildren();
    }
    function sameInvitationSession(item) {
        return item && item.viewer === userId() && item.revision === api.sessionRevision;
    }
    function sameInvitation(item) {
        return sameInvitationSession(item) && invitation === item &&
            (!item.fromFriends || (activation?.isCurrent() && chatsEnabled() && previewEnabled()));
    }
    window.addEventListener("popstate", () => {
        if (invitation?.fromFriends && !activation?.isCurrent()) clearInvitation();
    });
    function senderUnavailable(item) {
        return invitationIsFriendRequest(item.chat) && (item.chat.has_viewer_blocked_member
            || isBlocked?.(item.viewer, item.chat.owner_user_id));
    }
    window.addEventListener("valid:blocked-people-updated", () => {
        if (sayHiActive()) renderSayHi();
        // A block can change the latest receipt before chat membership syncs.
        if (activation?.isCurrent() && store.state.activeChatId && store.messages().some(m =>
            m.plan_message_role === "card" || m.viewer_is_sender || m.sender_user_id === userId())) {
            renderMessages(false, { preservePosition: true });
        }
        if (!sameInvitation(invitation) || !invitationIsFriendRequest(invitation.chat)) return;
        if (senderUnavailable(invitation)) {
            invitation.preview = { count: 0 };
            invitation.cardLoaded = false;
            renderInvitation();
            // A failed read looks like a block and keeps Follow back off: ask
            // again until one answers (this event follows each failure).
            clearTimeout(blockRetry);
            blockRetry = setTimeout(() => {
                if (sameInvitation(invitation) && senderUnavailable(invitation)) void ensureBlocks?.({ feed: true });
            }, 5_000);
        } else if (!invitation.cardLoaded && !invitation.cardLoading) {
            void loadInvitationRequestCard();
        }
    });
    function previewEnabled() {
        return friendsEnabled() || (demoMode && getConfig()?.friends_enabled !== false);
    }
    window.addEventListener("valid:config-refreshed", () => {
        if (invitation?.fromFriends && (!chatsEnabled() || !previewEnabled())) {
            clearInvitation();
            if (history.state?.friendReview) history.back();
        } else if (invitation?.preview && !previewEnabled()) {
            invitation.preview = { count: 0 };
            renderInvitation();
        }
    });

    function openInvitation(chat, { updateHistory = true, friendsCard = null, overFriends = false } = {}) {
        const fromFriends = Boolean(friendsCard);
        if (store.state.activeChatId) leaveRoom();
        invitation = { chat, fromFriends, overFriends, viewer: userId(), revision: api.sessionRevision, detail: null, loadingPeople: false, peopleError: '', working: false, card: null, cardLoaded: false, friends: null };
        if (fromFriends) {
            const url = new URL(location.href);
            url.searchParams.set("tab", "chats");
            url.searchParams.delete("chat");
            history.pushState({ validApp: true, panel: "chats", friendReview: true }, "", url.pathname + url.search);
        } else if (updateHistory) setRoomHistory(chat.id);
        showScreen('invite');
        renderInvitation();
        if (isGroupChatSummary(chat)) void loadInvitationPeople();
        if (invitationIsFriendRequest(chat)) void loadInvitationRequestCard(friendsCard);
    }

    // A friend request's card from the requests list (iOS reads
    // `people.pendingIncomingCards` by chat): its first message, whether their
    // messages are held, the warning when the viewer has no connection with
    // them, and whether the server counts them as known.
    async function loadInvitationRequestCard(friendsCard = null) {
        const item = invitation;
        const current = () => sameInvitation(item) && activation?.isCurrent() && !senderUnavailable(item);
        if (!sameInvitation(item)) return;
        item.cardLoading = true;
        try {
            const [friends, answer] = await Promise.all([
                import("../friends/model.js"),
                friendsCard ? { incoming: [friendsCard] } : requestCards(item.viewer),
                ensureBlocks?.({ feed: true }),
            ]);
            if (!current()) return;
            const incoming = Array.isArray(answer?.incoming) ? answer.incoming : [];
            item.friends = friends;
            const sender = item.chat.owner_user_id;
            const match = incoming.find(card => card.chat_id === item.chat.id)
                || incoming.find(card => card.user_id === sender);
            item.card = match?.user_id === sender && (!match.chat_id || match.chat_id === item.chat.id) ? match : null;
            item.cardFailed = false;
            item.cardReady = true;
            renderInvitation();
            item.preview = null;
            if (match && !item.card) item.preview = { count: 0 };
            else if (previewEnabled()) {
                const { readRequestPreview } = await import("./request-preview.js");
                const preview = await readRequestPreview({ api, chat: item.chat, viewer: item.viewer,
                    card: item.card, current: () => current() && previewEnabled() });
                if (current() && previewEnabled()) item.preview = preview;
            }
        } catch {
            // Never show a stale opener from an unverified request.
            item.preview = { count: 0 };
            item.cardFailed = true;
            item.cardFailedAt = Date.now();
        } finally {
            item.cardLoading = false;
            if (current()) {
                item.cardReady = true;
                item.cardLoaded = true;
                renderInvitation();
            }
        }
    }

    function retryInvitationCard() {
        const current = invitation;
        if (!current?.cardFailed || current.cardLoading || !invitationIsFriendRequest(current.chat)) return;
        void loadInvitationRequestCard();
    }
    window.addEventListener("online", () => {
        // A failed block read looks like a blocked sender until a fresh
        // snapshot arrives. Its update event resumes only eligible requests.
        if (sameInvitation(invitation) && senderUnavailable(invitation)) {
            void ensureBlocks?.({ feed: true });
        } else retryInvitationCard();
    });

    async function loadInvitationPeople() {
        const current = invitation;
        if (!current || current.loadingPeople) return;
        current.loadingPeople = true; current.peopleError = '';
        renderInvitation();
        try {
            current.detail = await api.getChat(userId(), current.chat.id);
        } catch (_) {
            current.peopleError = "Couldn't load the people in this group.";
        } finally {
            current.loadingPeople = false;
            if (invitation === current) renderInvitation();
        }
    }

    // ChatInvitationReviewModel.isFriendRequest: a 1:1 that is a pending
    // friend (people) request to the viewer.
    function invitationIsFriendRequest(chat) {
        return !isGroupChatSummary(chat) && (chat?.friend_request === 'incoming' || chat?.people_request === 'added_you');
    }

    // Its card, the check before accepting and the "…" menu (invitation.js), loaded ahead (warmSheets).
    let invitationReview = null, invitationReviewLoad = null;
    function loadInvitationReview() {
        return invitationReviewLoad ||= import("./invitation.js").then(({ createInvitationReview }) => {
            return invitationReview = createInvitationReview({
                api, userId, getConfig, feedback, showToast, friends: () => friendsInstance,
                currentInvitation: () => invitation, sameInvitation, sameInvitationSession, senderUnavailable, invitationIsFriendRequest,
                conversationAvatarMarkup, loadInvitationPeople, acceptInvitation, blockInSheet,
                clearInvitation, renderInvitation, leaveInvitationScreen, removeChatRow, loadChats,
            });
        }).catch((error) => { invitationReviewLoad = null; throw error; });
    }

    function renderInvitation() {
        if (invitation?.cardFailed && !invitation.cardLoading && navigator.onLine !== false && Date.now() - (invitation.cardFailedAt || 0) > 10_000) queueMicrotask(retryInvitationCard);
        const body = $('.chat-invite-body');
        $(".chat-invite-screen [data-chat-list]").setAttribute("aria-label", invitation?.fromFriends || invitation?.overFriends ? "Back to Friends" : "Back to chats");
        const friendRequest = Boolean(invitation) && invitationIsFriendRequest(invitation.chat);
        // The toolbar: "Friend request" with its "…" (Report, Block), else "Chat invite".
        $('[data-invite-title]').textContent = friendRequest ? 'Friend request' : 'Chat invite';
        $('[data-invite-more]').classList.toggle('hidden', !friendRequest);
        $('[data-invite-more]').disabled = Boolean(invitation?.working || invitation?.actionsOpen);
        if (!invitation) { body.innerHTML = ''; return; }
        if (invitationReview) return invitationReview.draw(body, invitation);
        const current = invitation;
        const waiting = () => invitation === current && sameInvitationSession(current);
        void loadInvitationReview().then(() => { if (waiting()) renderInvitation(); }).catch((error) => {
            if (waiting()) body.innerHTML = `<p class="chat-invite-no-message" role="status">${escapeChatHTML(userMessage(error))}</p>`;
        });
    }

    // Accept → the room appears in place. With a wave, the wave goes first.
    async function acceptInvitation({ wave = false } = {}) {
        const current = invitation;
        if (!sameInvitation(current) || current.working || senderUnavailable(current)) return;
        current.working = true;
        renderInvitation();
        try {
            const chat = await api.acceptChatInvitation(userId(), current.chat.membership_id);
            // Back cancels navigation, not a confirmed answer for the same account.
            if (!sameInvitationSession(current) || chat.id !== current.chat.id) return;
            friendsInstance?.store.noteRequestAnswer(current.chat, true);
            if (!sameInvitation(current)) return;
            // A fast answer can beat the Back that closes the safety confirmation.
            // Replace the review itself, never the sheet above it.
            if (current.fromFriends && history.state?.sheet) {
                await new Promise(resolve => window.addEventListener("popstate", resolve, { once: true }));
                if (!sameInvitation(current) || !history.state?.friendReview) return;
            }
            if (wave) await api.sendChatMessage(userId(), chat.id, { body: SAY_HI_WAVE, client_request_id: current.waveRequestId ||= crypto.randomUUID(), reply_to_message_id: null }).catch(() => null);
            if (!sameInvitation(current)) return;
            store.upsertChat(chat);
            successHaptic?.();
            clearInvitation();
            requestsFromRequests = false;
            renderChatList();
            if (current.fromFriends) setRoomHistory(chat.id, { replaceReview: true });
            await openChat(chat.id, { updateHistory: false, force: true, latest: Boolean(current.preview?.count) });
        } catch (error) {
            current.working = false;
            if (current.fromFriends && !sameInvitation(current)) return;
            if (invitation === current) renderInvitation();
            showToast?.(userMessage(error, "Couldn't update invitation. Try again."));
        }
    }

    // The Friends page is under this request (its navigation stack on iOS).
    async function backToFriends() {
        showScreen("list");
        // A sheet that just closed may still own the top entry.
        if (history.state?.sheet) await new Promise((resolve) => window.addEventListener("popstate", resolve, { once: true }));
        if (history.state?.chatId != null && !store.state.activeChatId) history.back();
    }

    // Answered or closed: back to Requests when it came from there (its
    // navigation stack on iOS), else to the list.
    function leaveInvitationScreen(current) {
        if (current.fromFriends && history.state?.friendReview) {
            return history.back();
        }
        if (current.overFriends) return backToFriends();
        if (requestsFromRequests) {
            requestsFromRequests = false;
            // The request's entry becomes Requests again (a sheet may have
            // added its own entry since, so never a blind history.back()).
            const url = new URL(location.href);
            url.searchParams.set("tab", "chats");
            url.searchParams.set("requests", "1");
            url.searchParams.delete("chat");
            history.replaceState({ validApp: true, panel: "chats", requests: true }, "", `${url.pathname}${url.search}`);
            showScreen("requests");
            requestsView?.render();
            return;
        }
        showChatList();
    }

    // "Block {first}?" that blocks in place and says a failure in the sheet
    // (PersonActionsSheet's confirm step). True once blocked.
    async function blockInSheet(firstName, personId) {
        let sheet;
        try { sheet = await import("./block-sheet.js"); } catch (_) { showToast?.(SAFETY_FLOWS_UNAVAILABLE); return false; }
        return sheet.confirmAndBlock({
            firstName,
            perform: async () => {
                presence?.invalidate();
                await api.blockUser(userId(), personId);
                presence?.invalidate();
            },
        });
    }

    // Decline is immediate and goes back, as on iOS.
    async function declineInvitation() {
        const current = invitation;
        if (!sameInvitation(current) || current.working) return;
        current.working = true;
        renderInvitation();
        try {
            await api.declineChatInvitation(userId(), current.chat.membership_id);
            if (!sameInvitationSession(current)) return;
            friendsInstance?.store.noteRequestAnswer(current.chat, false);
            if (!sameInvitation(current)) return;
            clearInvitation();
            removeChatRow(current.chat.id);
            renderInvitation();
            leaveInvitationScreen(current);
            await loadChats({ quiet: true });
        } catch (error) {
            current.working = false;
            if (current.fromFriends && !sameInvitation(current)) return;
            if (invitation === current) renderInvitation();
            showToast?.(userMessage(error, "Couldn't update invitation. Try again."));
        }
    }

    function openMementoComposer({ showExisting = false } = {}) {
        const row = store.state.dailyRow;
        if (showExisting || row?.viewer_has_shared || row?.viewer_is_eligible === false) {
            const first = (row?.entries || []).find(entry => entry.image_url && (!row.view_gate_locked || entry.user_id === userId()));
            if (first) return viewMemento(
                safeMediaURL(first.image_url, api),
                displayMember(first),
                first.entry_id || null,
                safeMediaURL(first.swapped_image_url, api),
            );
            return showToast?.(row?.viewer_is_eligible === false ? "You can start posting Mementos tomorrow." : "No Mementos are available yet.");
        }
        if (!store.state.activeChatId || mementoPublishing) return;
        if (requestBlocksMedia()) return showToast?.(mediaHeldMessage);
        mementoFromTab = null;
        renderCameraModeBars(null);
        renderMementoAudience();
        $("[data-memento-dialog]").showModal();
        startMementoCamera();
    }

    // ReviewSendTitle.toChat: "Send to Crew" from a chat, "Send" without a name.
    function renderMementoAudience() {
        $("[data-memento-more]").hidden = Boolean(mementoFromTab);
        // Sending is felt at the tap. From the Camera tab it opens Send to, whose own Send is.
        $(".memento-publish").dataset.haptic = mementoFromTab ? "light" : "success";
        // The Camera tab has no home chat: "Send" opens Send to (MementoReviewFlow).
        if (mementoFromTab) {
            $(".memento-publish .send-pill-title").textContent = mementoPublishing ? "Sending…" : "Send";
            $(".memento-publish").setAttribute("aria-description", "Choose who gets it");
            return;
        }
        $(".memento-publish").removeAttribute("aria-description");
        const activeChat = store.state.chats.find((chat) => String(chat.id) === String(store.state.activeChatId));
        const destination = String(activeChat?.display_name || store.state.detail?.chat?.display_name || "").trim();
        $(".memento-publish .send-pill-title").textContent = mementoPublishing ? "Sending…" : destination ? `Send to ${destination}` : "Send";
    }

    const setMementoSendable = (on) => $$(".memento-publish, [data-memento-more]").forEach((button) => { button.disabled = !on; });

    async function prepareSelectedMemento(file) {
        const generation = ++mementoPreparationGeneration;
        $(".memento-status").textContent = "Preparing photo…";
        setMementoSendable(false);
        mementoRequestId = null;
        try {
            const prepared = await prepareMementoImages(file, selectedMementoSecondarySourceFile);
            if (generation !== mementoPreparationGeneration) return;
            selectedMementoFile = mementoFrontIsPrimary && prepared.swapped ? prepared.swapped : prepared.primary;
            selectedMementoSecondaryFile = mementoFrontIsPrimary && prepared.swapped ? prepared.primary : prepared.swapped;
            renderSelectedMementoPreview();
            $(".memento-status").textContent = "";
            $(".memento-swap-hint").hidden = !selectedMementoSecondaryFile;
            mementoSaved = false;
            renderMementoSave();
            setMementoSendable(true);
        } catch (error) {
            if (generation !== mementoPreparationGeneration) return;
            selectedMementoFile = null;
            selectedMementoSecondaryFile = null;
            $(".memento-status").textContent = userMessage(error, "Could not prepare that photo.");
        }
    }

    function renderSelectedMementoPreview() {
        if (selectedMementoPreview) URL.revokeObjectURL(selectedMementoPreview);
        selectedMementoPreview = selectedMementoFile ? URL.createObjectURL(selectedMementoFile) : null;
        $(".memento-preview").innerHTML = selectedMementoPreview
            ? `<img src="${escapeChatHTML(selectedMementoPreview)}" alt="Memento preview">${selectedMementoSecondaryFile ? '<button class="memento-preview-swap" type="button" data-swap-memento-capture aria-label="Swap front and back photos"></button>' : ""}`
            : `<span aria-hidden="true">${uiIcon("camera")}</span><p>Capture one real moment from today.</p>`;
    }

    function swapSelectedMementoViews() {
        if (mementoPublishing) return;
        if (!selectedMementoFile || !selectedMementoSecondaryFile) return;
        [selectedMementoFile, selectedMementoSecondaryFile] = [selectedMementoSecondaryFile, selectedMementoFile];
        mementoFrontIsPrimary = !mementoFrontIsPrimary;
        mementoRequestId = null;
        renderSelectedMementoPreview();
        $(".memento-status").textContent = "";
    }

    let mementoPublishing = false;
    // The capture is queued and the review closes at once; the chat shows the
    // Memento sending in its bubble (MainTabPresentations). A failure says so there.
    async function publishMemento(event) {
        event.preventDefault();
        if (mementoPublishing) return;
        if (mementoFromTab) return publishMementoToAudience();
        // To this chat only, whatever Send to held (MementoReviewFlow).
        return sendRoomMemento([store.state.activeChatId]);
    }

    // "Send to more…" (DailyHighlightComposerView.openSendToMore): Send to with
    // this chat ticked for good and nothing else ticked.
    let choosingMementoAudience = false;
    async function sendMementoToMore() {
        const chat = store.state.chats.find((item) => item.id === store.state.activeChatId) || store.state.detail?.chat;
        const file = selectedMementoFile;
        if (!chat || !file || mementoFromTab || mementoPublishing || choosingMementoAudience || requestBlocksMedia()) return;
        choosingMementoAudience = true;
        const choice = await loadSendTo().then(({ openSendTo }) => openSendTo({
            api, userId: userId(), config: getConfig(), mode: "memento", keptChat: chat,
            postedChatIds: mementoChatsSentToday(), allowsChats: true, haptic: feedback,
            inviteNumbers: () => (contactsHost?.hasNumbers() ? { size: 1, get: contactsHost.numberOf } : null),
        })).finally(() => { choosingMementoAudience = false; });
        if (!choice || selectedMementoFile !== file || store.state.activeChatId !== chat.id) return;
        await sendRoomMemento(choice.chatIds);
    }

    const mementoChatsSentToday = () => new Set([...mementoSentToday].filter(([, date]) => date === localLedgerDate()).map(([chatId]) => chatId));

    async function sendRoomMemento(audience) {
        if (mementoPublishing || requestBlocksMedia()) return;
        if (!selectedMementoFile || !store.state.activeChatId) {
            $(".memento-status").textContent = "Take a photo before sending your Memento.";
            return;
        }
        mementoPublishing = true;
        // The bubble shows in this chat, whichever others get it too.
        const chatId = String(store.state.activeChatId);
        const chatIds = audience.map(String);
        setMementoSendable(false);
        renderMementoAudience();
        mementoRequestId ||= crypto.randomUUID();
        const requestId = mementoRequestId;
        const record = {
            id: `${userId()}:memento:${requestId}`,
            user_id: userId(),
            kind: "memento",
            file: selectedMementoFile,
            secondary: selectedMementoSecondaryFile,
            // Whether the selfie is big, for share cards. Unknown stays unsaid:
            // a wrong answer would check the wrong photo for faces.
            front_is_primary: selectedMementoSecondaryFile && mementoFirstSide ? (mementoFirstSide === "user") !== mementoFrontIsPrimary : null,
            chat_id: chatId,
            chat_ids: chatIds,
            caption: null,
            ledger_date: localLedgerDate(),
            request_id: requestId,
        };
        try {
            await putChatMediaOutbox(record);
        } catch (_) {
            mementoPublishing = false;
            renderMementoAudience();
            setMementoSendable(true);
            $(".memento-status").textContent = "This Memento could not be saved for a safe retry. Free some device storage and try again.";
            return;
        }
        mementoRequestId = null;
        mementoPublishing = false;
        $("[data-memento-dialog]").close();
        return showQueuedMemento(record);
    }

    async function showQueuedMemento(record) {
        const chatId = record.chat_id, chatIds = record.chat_ids, pendingId = pendingMediaId(record);
        store.updateMessage(chatId, mediaBubble(record));
        for (const id of chatIds) mementoSentToday.set(id, localLedgerDate());
        bumpSending(chatIds, 1);
        if (store.state.activeChatId === chatId) { renderDailyRow(); renderMessages(true); }
        deliveringRecordIds.add(record.id);
        try {
            const result = await deliverMediaRecord(record);
            await removeChatMediaOutbox(record.id);
            reportSkippedMementoChats(result);
            dropPendingMessage(chatId, pendingId);
            if (chatIds.includes(store.state.activeChatId)) await openChat(store.state.activeChatId, { updateHistory: false, force: true });
            if (chatIds.length > 1) await loadChats({ quiet: true });
        } catch (error) {
            let stays = chatTextSendIsRetryable(error);
            if (stays) await markChatMediaOutboxAttempt(record.id).catch(() => null);
            else if (await dropRefusedMedia(record)) stays = true;
            else for (const id of chatIds) mementoSentToday.delete(id);
            markPendingFailed(chatId, pendingId, chatTextSendIsRetryable(error) ? "Memento didn't send. It will retry while Valid is open." : userMessage(error, "Memento didn't send"), stays);
            if (chatIds.includes(store.state.activeChatId)) renderDailyRow();
        } finally {
            deliveringRecordIds.delete(record.id);
            bumpSending(chatIds, -1);
        }
    }

    // One closed chat doesn't cost the others theirs: the server leaves it out
    // and says so (ChatMementoSends.performPendingMemento).
    function reportSkippedMementoChats(result) {
        const skipped = result?.skipped_chat_ids || [];
        if (!skipped.length) return;
        for (const id of skipped) mementoSentToday.delete(String(id));
        const chats = (count) => `${count} ${count === 1 ? "chat" : "chats"}`;
        showToast?.(`Sent to ${chats(result.shared_chat_ids?.length || 0)}. ${chats(skipped.length)} couldn’t receive it — it may have closed or already have today’s Memento.`);
    }

    // From the Camera tab: Send to picks the chats (MementoAudiencePicker),
    // then one Memento goes to all of them and the camera closes.
    async function publishMementoToAudience() {
        if (!selectedMementoFile) {
            $(".memento-status").textContent = "Take a photo before sending your Memento.";
            return;
        }
        const context = mementoFromTab;
        const { openSendTo } = await loadSendTo();
        const choice = await openSendTo({
            api, userId: userId(), config: getConfig(), mode: "memento",
            postedChatIds: new Set([...(context.postedChatIds?.() || []), ...mementoChatsSentToday()]),
            allowsChats: true, haptic: feedback,
            // The day-one step (memento/day-one.js): its picks ticked.
            picks: context.day1?.picks || null, onShown: () => context.day1?.phase?.("send-to", $("[data-memento-dialog]")),
            // Contacts not on Valid: only numbers picked in this tab (memento/README in send-to.js).
            inviteNumbers: context.inviteNumbers, isDay1: Boolean(context.day1),
        });
        if (!choice?.chatIds.length || mementoFromTab !== context || !selectedMementoFile) return;
        mementoPublishing = true;
        renderMementoAudience();
        setMementoSendable(false);
        mementoRequestId ||= crypto.randomUUID();
        const requestId = mementoRequestId;
        const chatIds = choice.chatIds.map(String);
        const record = {
            id: `${userId()}:memento:${requestId}`, user_id: userId(), kind: "memento",
            file: selectedMementoFile, secondary: selectedMementoSecondaryFile,
            chat_id: chatIds[0], chat_ids: chatIds, caption: null, ledger_date: localLedgerDate(), request_id: requestId,
        };
        try {
            await putChatMediaOutbox(record);
        } catch (_) {
            mementoPublishing = false;
            renderMementoAudience();
            setMementoSendable(true);
            $(".memento-status").textContent = "This Memento could not be saved for a safe retry. Free some device storage and try again.";
            return;
        }
        for (const chatId of chatIds) mementoSentToday.set(chatId, localLedgerDate());
        context.onMementoSent?.(chatIds, choice);
        mementoRequestId = null;
        mementoPublishing = false;
        $("[data-memento-dialog]").close();
        deliveringRecordIds.add(record.id);
        try {
            await deliverMediaRecord(record);
            await removeChatMediaOutbox(record.id);
            await loadChats({ quiet: true }).catch(() => null);
            if (chatIds.includes(String(store.state.activeChatId))) await openChat(store.state.activeChatId, { updateHistory: false, force: true });
        } catch (error) {
            if (chatTextSendIsRetryable(error)) await markChatMediaOutboxAttempt(record.id).catch(() => null);
            else if (!await dropRefusedMedia(record)) for (const chatId of chatIds) mementoSentToday.delete(chatId);
            feedback('error');
            showToast?.(chatTextSendIsRetryable(error) ? "Memento didn't send. It will retry while Valid is open." : userMessage(error, "Memento didn't send"));
        } finally {
            deliveringRecordIds.delete(record.id);
        }
    }

    // The Camera tab (CameraTabCover): the Memento camera while one is due,
    // otherwise the shoot-first camera; the Story rail's + opens the latter
    // with My Story ticked in Send to. `forYou`: opened for a hashtag challenge,
    // so what is taken starts as a For You post with its caption (forYouEntry).
    function openCaptureFlow({ mode = "snap", startsWithStory = false, mementoAvailable = false, postedChatIds = null, mementoDay = null, onClose = null, onMementoSent = null, day1 = null, inviteNumbers = null, filter = null, video = null, forYou = video?.forYou || null } = {}) {
        if (chatMediaPublishing || mementoPublishing) return false;
        const context = { startsWithStory, mementoAvailable, postedChatIds, mementoDay, onClose, onMementoSent, day1, inviteNumbers, forYou };
        document.activeElement?.blur();
        renderCameraFriends(!startsWithStory);
        if (mode === "memento") {
            mementoFromTab = context;
            shootFirst = null;
            renderMementoAudience();
            renderCameraModeBars("memento");
            $("[data-memento-dialog]").showModal();
            void startMementoCamera();
        } else {
            shootFirst = context;
            mementoFromTab = null;
            waitingFilter = filter;
            if (voiceMode) resetChatMediaComposer();
            renderCameraModeBars("snap");
            $(".chat-media-file-input").accept = ingestEnabled(getConfig()) ? "image/*,video/*" : "image/*,video/mp4";
            $(".chat-media-file-input").multiple = false;
            $("[data-chat-media-dialog]").classList.add("is-shoot-first");
            $("[data-chat-media-dialog]").showModal();
            // A finished game: straight to the review, and Retake is the camera.
            if (video) {
                void prepareSelectedChatMedia(video.file, { durationMsHint: video.durationMs, poster: video.poster })
                    .then(() => { if (video.challenge && selectedChatMedia) selectedChatMedia.cameraChallenge = { game: video.challenge }; });
                return true;
            }
            void startChatCamera();
            $('[data-chat-camera]').focus({ preventScroll: true });
        }
        return true;
    }

    // MEMENTO · CAMERA under the shutter, only while a Memento is still available.
    function renderCameraModeBars(selected) {
        const available = Boolean((shootFirst || mementoFromTab)?.mementoAvailable);
        for (const bar of $$(".camera-mode-bar")) {
            bar.hidden = !available;
            for (const button of bar.querySelectorAll("[data-camera-mode]")) {
                const on = button.dataset.cameraMode === selected;
                button.classList.toggle("selected", on);
                button.setAttribute("aria-pressed", String(on));
            }
        }
    }

    // The Camera tab's own cameras have Add friends (CameraTabHost), not the
    // Story rail's + nor a chat's.
    function renderCameraFriends(fromTab) {
        const sheets = [$("[data-chat-media-dialog]"), $("[data-memento-dialog]")];
        const friends = fromTab ? getFriends?.() : null;
        for (const sheet of sheets) {
            sheet.classList.toggle("is-camera-tab", fromTab);
            if (!friends) sheet.querySelector(".camera-friends")?.setAttribute("hidden", "");
        }
        if (friends) Promise.all([friends, loadLiveCamera().then(camera => camera.ensureCameraStyles())])
            .then(([people]) => sheets.forEach(sheet => people.mountCamera(sheet, () => openCameraFriends(people)))).catch(() => null);
    }

    // The Friends page takes the camera's place; Back brings the same camera
    // back. Leaving it for a chat ends the visit.
    function openCameraFriends(people) {
        const context = shootFirst || mementoFromTab;
        if (!context || !people.enabled() || chatMediaPublishing || mementoPublishing) return;
        const mode = shootFirst ? "snap" : "memento";
        const sheet = $(shootFirst ? "[data-chat-media-dialog]" : "[data-memento-dialog]");
        // Without its context, the closing sheet's close event does not end the flow.
        shootFirst = mementoFromTab = null;
        void people.open({ onClosed: ({ left }) => left ? endCaptureFlow(context) : openCaptureFlow({ ...context, mode }) });
        sheet.close();
    }

    function switchCameraMode(mode) {
        const context = shootFirst || mementoFromTab;
        if (!context || chatMediaPublishing || mementoPublishing) return;
        const from = shootFirst ? "snap" : "memento";
        if (mode === from) return;
        feedback("selection");
        // The other camera takes over the context first, so the closing
        // sheet's close event does not end the flow.
        if (from === "snap") { chatCameraToken++; chatCamera?.close(); } else { mementoCameraToken++; mementoCamera?.close(); }
        $(from === "snap" ? "[data-chat-media-dialog]" : "[data-memento-dialog]").close();
        openCaptureFlow({ ...context, mode });
    }

    function finishCaptureFlow(kind) {
        const context = kind === "snap" ? shootFirst : mementoFromTab;
        if (!context) return;
        if (kind === "snap") shootFirst = null;
        else mementoFromTab = null;
        endCaptureFlow(context);
    }

    function endCaptureFlow(context) {
        $("[data-chat-media-dialog]").classList.remove("is-shoot-first");
        renderCameraModeBars(null);
        renderCameraFriends(false);
        context.onClose?.();
    }

    // A pending bubble the server's own message replaces.
    function dropPendingMessage(chatId, pendingId) {
        settledMedia.add(pendingId);
        releasePreview(pendingId);
        const kept = store.messages(chatId).filter(message => message.id !== pendingId);
        if (kept.length === store.messages(chatId).length) return;
        store.replaceMessages(chatId, kept, store.state.messagePageByChat.get(String(chatId)) || {});
        // Keeps following the latest message when the room was there.
        if (store.state.activeChatId === chatId) renderMessages(false);
    }

    async function discardPendingMedia(chatId, pendingId) {
        const owner = userId();
        mediaDeliveries.get(pendingId)?.abort();
        dropPendingMessage(chatId, pendingId);
        // Nothing was posted, so today's Memento can be taken again.
        if (pendingId.startsWith("pending:memento:")) { mementoSentToday.delete(chatId); renderDailyRow(); }
        for (const record of await listChatMediaOutbox(owner).catch(() => [])) {
            if (pendingMediaId(record) !== pendingId) continue;
            for (const id of record.chat_ids || []) mementoSentToday.delete(id);
            await removeChatMediaOutbox(record.id).catch(() => null);
        }
    }

    // The outbox's own retry has no other way to say how its bubble is doing.
    function updatePendingMedia(record, change) {
        const message = store.messages(record.chat_id).find((item) => item.id === pendingMediaId(record));
        if (!message) return;
        store.updateMessage(record.chat_id, { ...message, ...change });
        if (store.state.activeChatId === record.chat_id) renderMessages(false);
    }

    async function expireMemento(record) {
        await removeChatMediaOutbox(record.id);
        dropPendingMessage(record.chat_id, pendingMediaId(record));
        showToast?.("An unsent Memento expired at the end of its day.");
    }

    async function retryPendingMedia(pendingId) {
        const chatId = store.state.activeChatId, { owner, current } = textSession();
        if (chatAccessUnavailable()) return;
        const records = await listChatMediaOutbox(owner).catch(() => null);
        if (!records || !current() || store.messages(chatId).find((message) => message.id === pendingId)?.delivery_state !== "failed") return;
        const record = records.find((item) => pendingMediaId(item) === pendingId);
        // Saved uploads are kept for a day; after that only Delete is left.
        if (!record) return markPendingFailed(chatId, pendingId, "Couldn't send");
        if (deliveringRecordIds.has(record.id)) return updatePendingMedia(record, { delivery_state: "sending", sending_since: Date.now() });
        if (record.kind !== "memento") return showQueuedChatMedia(record);
        return record.ledger_date === localLedgerDate() ? showQueuedMemento(record) : expireMemento(record);
    }

    function markPendingFailed(chatId, pendingId, text, retry = false) {
        const message = store.messages(chatId).find(item => item.id === pendingId);
        if (message) store.updateMessage(chatId, { ...message, delivery_state: "failed", error_message: text, retry_media: retry });
        if (store.state.activeChatId === chatId) renderMessages(false);
        feedback('error');
        showToast?.(text);
    }

    // One chat, or every chat a Memento goes to.
    function bumpSending(chatIds, delta) {
        const ids = [].concat(chatIds);
        for (const id of ids) {
            const next = Math.max(0, (sendingChatCounts.get(id) || 0) + delta);
            if (next) sendingChatCounts.set(id, next); else sendingChatCounts.delete(id);
        }
        if (store.state.chats.some(chat => ids.includes(chat.id))) drawChatRows();
    }

    function renderMementoSave() {
        const button = $('[data-save-memento]');
        button.classList.toggle('saved', mementoSaved);
        button.querySelector('.review-save-circle').innerHTML = uiIcon(mementoSaved ? 'check' : 'save-down');
        button.querySelector('small').textContent = mementoSaved ? 'Saved' : 'Save';
        button.setAttribute('aria-label', mementoSaved ? 'Saved' : 'Save');
        button.disabled = mementoSaved || !selectedMementoFile || mementoPublishing;
    }

    // Save (CameraReviewSaveButton): a copy on the device, through the share
    // sheet where there is one, and in Memories where the account has them
    // (CaptureReviewSaves.saveReviewToMemoriesAndPhotos). With Memories the tap
    // is answered at once, and taken back only when neither copy was made.
    async function saveCapture(media, name, { isCurrent, mark, status }) {
        const page = memories?.(), file = new File([media.file], name, { type: media.file.type || "image/jpeg" });
        if (page) mark(true);
        let failed = Boolean(page);
        const copied = import("../media-save.js").then(({ saveFiles }) => saveFiles([file], { video: media.kind === "video" }))
            .catch((error) => { failed ||= error?.name !== "AbortError"; return false; });
        const saved = await page?.then((vault) => vault?.keep(media, isCurrent)).catch(() => false) || await copied;
        if (!isCurrent() || (saved && page)) return saved;
        mark(saved);
        if (failed && !saved) status.textContent = "Couldn't save this. Try again.";
        return saved;
    }

    async function saveMemento() {
        const file = selectedMementoFile;
        if (!file || mementoSaved) return;
        await saveCapture({ file }, `memento-${localLedgerDate()}.jpg`, {
            isCurrent: () => file === selectedMementoFile, status: $('.memento-status'),
            mark(saved) { mementoSaved = saved; renderMementoSave(); if (saved) feedback('success'); },
        });
    }

    function resetMementoComposer() {
        mementoCameraToken++;
        mementoCamera?.close();
        for (const source of [selectedMementoSourceFile, selectedMementoSecondarySourceFile]) if (source instanceof Blob === false) source?.close?.();
        setMementoSendable(false);
        $('[data-memento-dialog]').classList.remove('is-capturing');
        mementoPreparationGeneration += 1;
        selectedMementoFile = null;
        selectedMementoSecondaryFile = null;
        selectedMementoSourceFile = null;
        selectedMementoSecondarySourceFile = null;
        mementoFrontIsPrimary = false;
        mementoRequestId = null;
        if (selectedMementoPreview) URL.revokeObjectURL(selectedMementoPreview);
        selectedMementoPreview = null;
        $(".memento-swap-hint").hidden = true;
        mementoSaved = false;
        renderMementoSave();
        $(".memento-preview").innerHTML = `${uiIcon('camera')}<p>Capture one real moment from today.</p>`;
        $(".memento-status").textContent = "";
        $(".memento-progress").classList.add("hidden");
        setRuntimeStyles($(".memento-progress span"), { transform: "scaleX(0)" });
    }

    // ①/∞ on the tool column, with its hint card for a moment (ViewOnceHintCard).
    function setChatViewOnce(value, { hint = false } = {}) {
        chatViewOnce = Boolean(value);
        const toggle = $('[data-chat-view-once]');
        toggle.setAttribute('aria-checked', String(chatViewOnce));
        toggle.querySelector('.view-once-glyph').innerHTML = chatViewOnce ? '<b>1</b>' : uiIcon('infinity');
        toggle.classList.toggle('keep', !chatViewOnce);
        $('.chat-media-publish .send-pill-subtitle').textContent = chatViewOnce ? 'View once' : 'Keep in chat';
        const card = $('.view-once-hint');
        clearTimeout(viewOnceHintTimer);
        if (!hint) { card.hidden = true; return; }
        card.innerHTML = `<span class="view-once-glyph large" aria-hidden="true">${chatViewOnce ? '<b>1</b>' : uiIcon('infinity')}</span><strong>${chatViewOnce ? 'View once' : 'Keep in chat'}</strong><small>${chatViewOnce ? 'Opens one time, then it\u2019s gone' : 'Stays in the chat after it\u2019s opened'}</small>`;
        card.hidden = false;
        viewOnceHintTimer = setTimeout(() => { card.hidden = true; }, 1600);
    }

    // The review's chip says who it goes to (CameraReviewControls.sendToChip).
    function renderSendToChip() {
        // Shoot-first: no delivery control, just Save and "Send" (CameraReviewControls).
        const chat = shootFirst ? null : store.state.chats.find(item => item.id === store.state.activeChatId) || store.state.detail?.chat;
        const chip = $('[data-send-to-chip]');
        chip.hidden = !chat;
        // The ①/∞ toggle stays on every camera, so a shoot-first send can keep in chat too.
        $('.chat-media-publish .send-pill-subtitle').hidden = false;
        $('[data-chat-view-once]').hidden = false;
        if (!chat) return;
        chip.querySelector('strong').textContent = chat.display_name;
        chip.querySelector('.review-chip-avatar').innerHTML = conversationAvatarMarkup(chat);
        chip.setAttribute('aria-label', `Sending to ${chat.display_name}`);
    }

    function renderChatMediaSave() {
        const button = $('[data-save-chat-media]');
        button.classList.toggle('saved', chatMediaSaved);
        button.querySelector('.review-save-circle').innerHTML = uiIcon(chatMediaSaved ? 'check' : 'save-down');
        button.querySelector('small').textContent = chatMediaSaved ? 'Saved' : 'Save';
        button.setAttribute('aria-label', chatMediaSaved ? 'Saved' : 'Save');
        button.disabled = chatMediaSaved || !selectedChatMedia || selectedChatMedia.kind === 'audio' || chatMediaPublishing;
        filterPhoto?.setSaved(chatMediaSaved);
    }

    // A copy with the edits on screen, as it would be sent.
    async function saveChatMedia() {
        const media = selectedChatMedia;
        if (!media || chatMediaSaved || chatMediaPublishing) return;
        try {
            let file = media.file;
            if (media.kind === 'photo') {
                const pipeline = await photoPipeline();
                const composed = reviewEditor.compose({ drawExtras: (context, width, height) => photoStickers.draw(context, width, height) });
                try { file = await pipeline.canvasBlob(composed, 0.92); } finally { composed.width = composed.height = 0; }
            }
            if (!file || media !== selectedChatMedia) return;
            const extension = media.kind === 'video' ? (String(file.type).includes('mp4') ? 'mp4' : 'webm') : 'jpg';
            media.captureId ||= crypto.randomUUID();
            const overlay = reviewEditor?.textOverlay();
            const textOverlays = (overlay?.overlays || (overlay ? [overlay] : [])).map(({ text, x, y }) => ({ text, x, y }));
            const contentType = media.ingest ? media.contentType : file.type;
            const saved = await saveCapture({ ...media, file, contentType, textOverlays }, `valid-${Date.now()}.${extension}`, {
                isCurrent: () => media === selectedChatMedia, status: $('.chat-media-status'),
                mark(saved) { chatMediaSaved = saved; renderChatMediaSave(); if (saved) feedback('success'); },
            });
            if (saved) countFilterUse(media, ['saved']);
        } catch (error) {
            $(".chat-media-status").textContent = userMessage(error, "Couldn't save that.");
        }
    }

    function openChatMediaComposer() {
        if (!store.state.activeChatId || requestBlocksMedia() || chatAccessUnavailable() || chatMediaPublishing) return;
        photoPaste.clear();
        shootFirst = null;
        $("[data-chat-media-dialog]").classList.remove("is-shoot-first");
        renderCameraModeBars(null);
        if (voiceMode) resetChatMediaComposer();
        document.activeElement?.blur();
        $(".chat-media-file-input").accept = ingestEnabled(getConfig()) ? "image/*,video/*" : "image/*,video/mp4";
        // Only this chat's own camera picks several (ChatPhotoGroupPick).
        $(".chat-media-file-input").multiple = photoGroupsEnabled(getConfig());
        $("[data-chat-media-dialog]").showModal();
        void startChatCamera();
        $('[data-chat-camera]').focus({ preventScroll: true });
    }

    function openStickerLibrary({ photo = false, reactTo = null } = {}) {
        // Stickers on a photo need no open chat (the Camera tab has none).
        if ((!photo && !store.state.activeChatId) || chatAccessUnavailable()) return;
        photoStickerMode = photo;
        stickerReactionFor = reactTo;
        const title = photo ? 'My Stickers' : reactTo ? 'React with a Sticker' : 'Send a Sticker';
        $('[data-sticker-library-dialog] > section > header strong').textContent = title;
        $('[data-sticker-library-dialog]').setAttribute('aria-label', photo || reactTo ? title : 'Send a sticker');
        $('[data-sticker-library-dialog] > section > p').textContent = photo ? 'Choose a sticker to add to this photo.' : reactTo ? 'Tap a sticker to react with it.' : 'Tap a sticker to send it in this chat.';
        $('.chat-sticker-status').textContent = '';
        $('[data-sticker-library-dialog]').classList.remove('is-editing');
        $('[data-edit-stickers]').textContent = 'Edit';
        $('[data-edit-stickers]').setAttribute('aria-pressed', 'false');
        $('[data-sticker-library-dialog]').showModal();
        void loadStickerLibrary();
        softHaptic?.();
    }

    async function loadStickerLibrary() {
        const generation = ++stickerLibraryGeneration;
        const container = $(".chat-sticker-library div");
        container.innerHTML = `<small>Loading…</small>`;
        try {
            const response = await api.getStickers();
            if (generation !== stickerLibraryGeneration) return;
            const stickers = (response.stickers || []).slice(0, 50);
            stickerReactions.setOwn(stickers);
            container.innerHTML = stickers.map((sticker) => {
                const url = safeMediaURL(sticker.image_url, api);
                return url ? `<span class="chat-sticker-item"><button type="button" data-send-sticker="${escapeChatHTML(sticker.id)}" aria-label="Send saved sticker"><img src="${escapeChatHTML(url)}" alt="" loading="lazy"></button><button type="button" data-delete-sticker="${escapeChatHTML(sticker.id)}" aria-label="Remove saved sticker">Remove</button></span>` : "";
            }).join("") || `<small>No saved stickers yet. Make one from a photo.</small>`;
            container.insertAdjacentHTML('beforeend', `<button class="chat-sticker-new" type="button" data-make-sticker aria-label="Make a sticker"><span>${uiIcon('plus')}</span><small>New</small></button>`);
        } catch (error) {
            if (generation !== stickerLibraryGeneration) return;
            container.innerHTML = `<small>${escapeChatHTML(userMessage(error, "Could not load stickers."))}</small><button type="button" data-retry-stickers>Try again</button>`;
        }
    }

    async function selectStickerSource(event) {
        const input = event.currentTarget;
        const [file] = input.files || [];
        input.value = "";
        if (!file) return;
        $("[data-sticker-library-dialog]").close();
        try {
            await openStickerMaker(file);
        } catch (error) {
            $("[data-sticker-library-dialog]").showModal();
            $(".chat-sticker-status").textContent = userMessage(error, "That photo could not be opened.");
        }
    }

    async function deleteSticker(stickerId) {
        if (!stickerId || !await confirmSheet({
            title: "Remove from My Stickers?",
            message: "Messages you already sent keep this sticker.",
            confirmLabel: "Remove", destructive: true,
        })) return;
        const item = $("[data-delete-sticker=\"" + CSS.escape(stickerId) + "\"]")?.closest(".chat-sticker-item");
        item?.querySelectorAll("button").forEach((button) => { button.disabled = true; });
        try {
            await api.deleteSticker(stickerId);
            await loadStickerLibrary();
            showToast?.("Sticker removed");
        } catch (error) {
            item?.querySelectorAll("button").forEach((button) => { button.disabled = false; });
            $(".chat-sticker-status").textContent = userMessage(error, "Could not remove that sticker.");
        }
    }

    function reactWithSticker(sticker_id, image_url) {
        const messageId = stickerReactionFor;
        stickerReactionFor = null;
        $('[data-sticker-library-dialog]').close();
        reactToMessage(messageId, { sticker_id, image_url });
    }

    async function sendSticker(stickerId) {
        if (!stickerId || !store.state.activeChatId || stickerSending || chatAccessUnavailable()) return;
        stickerSending = true;
        const chatId = store.state.activeChatId;
        const requestKey = `${chatId}:${stickerId}`;
        const clientRequestId = stickerRequestById.get(requestKey) || crypto.randomUUID();
        if (stickerRequestById.size >= 50 && !stickerRequestById.has(requestKey)) {
            stickerSending = false;
            $('.chat-sticker-status').textContent = 'Too many pending sticker sends. Retry an existing one first.';
            return;
        }
        stickerRequestById.set(requestKey, clientRequestId);
        $$("[data-send-sticker]").forEach((button) => { button.disabled = true; });
        try {
            const message = await api.sendChatMessage(userId(), chatId, {
                sticker_id: stickerId,
                reply_to_message_id: store.state.replyToMessageId || null,
                client_request_id: clientRequestId,
            });
            stickerRequestById.delete(requestKey);
            store.updateMessage(chatId, message);
            if (chatId === store.state.activeChatId) {
                store.state.replyToMessageId = null;
                $("[data-sticker-library-dialog]").close();
                renderMessages(true);
                notificationNudge.sendConfirmed();
            }
            scheduleChatRowRefresh(chatId);
        } catch (error) {
            if (chatId !== store.state.activeChatId) {
                showToast?.('Sticker not confirmed. Reopen that chat and tap the same sticker to retry.');
                return;
            }
            if (!$("[data-sticker-library-dialog]").open) $("[data-sticker-library-dialog]").showModal();
            await loadStickerLibrary();
            $$("[data-send-sticker]").forEach((button) => { button.disabled = false; });
            $(".chat-sticker-status").textContent = `${userMessage(error, "Could not send that sticker.")} Tap the same sticker to retry safely.`;
        } finally {
            stickerSending = false;
        }
    }

    function resetChatMediaRequestIds() {
        chatMediaUploadRequestId = null;
        chatMediaSendRequestId = null;
    }

    // An edit changes the pixels: encode again (with new request ids) on send.
    function chatMediaEdited() {
        resetChatMediaRequestIds();
        chatMediaEncoded = null;
    }

    async function prepareSelectedChatMedia(file, { durationMsHint = null, poster = null, prepared: preparedMedia = null, fromLibrary = false } = {}) {
        if (!file || chatMediaPublishing) return;
        showChatMediaReview();
        const isPhotoSource = !(file instanceof Blob) || file.type.startsWith("image/") || /\.hei[cf]$/i.test(file.name || "");
        // A photo from the library stays in the chat; one just taken, and every
        // video, opens once (CaptureReviewItem.startsViewOnce). Each starts from
        // its own default, and the sender's switch holds from here on.
        setChatViewOnce(!(isPhotoSource && fromLibrary));
        // Its Cut out button is one tap away, also where Chats was never opened (the camera).
        if (isPhotoSource) void loadStickerMaker().catch(() => null);
        photoStickers.reset();
        releaseSelectedChatMedia();
        selectedChatMediaSourceFile = null;
        const generation = ++chatMediaPreparationGeneration;
        $(".chat-media-status").textContent = "Preparing media…";
        $(".chat-media-publish").disabled = true;
        $(".chat-media-send-count").hidden = true;
        resetChatMediaRequestIds();
        try {
            let prepared;
            if (isPhotoSource) {
                const [pipeline, editor] = await Promise.all([photoPipeline(), ensureReviewEditor()]);
                const decoded = await pipeline.decodePhoto(file);
                const profile = pipeline.chatPhotoProfile(getConfig());
                try {
                    prepared = { kind: "photo", canvas: pipeline.renderPhoto(decoded.image, { maxDimension: profile.maxDimension }), profile, file: null, thumbnail: null, durationMs: null };
                } finally {
                    decoded.release();
                    if (!(file instanceof Blob)) file.close?.();
                }
                if (generation !== chatMediaPreparationGeneration) { prepared.canvas.width = prepared.canvas.height = 0; return; }
                selectedChatMedia = prepared;
                selectedChatMediaSourceFile = file instanceof Blob ? file : null;
                await editor.loadPhoto(prepared.canvas);
            } else {
                prepared = preparedMedia || await prepareChatMedia(file, { durationMsHint, poster, config: getConfig() });
                const editor = prepared.kind === "video" ? await ensureReviewEditor() : null;
                if (generation !== chatMediaPreparationGeneration) return;
                selectedChatMedia = prepared;
                selectedChatMediaPreview = URL.createObjectURL(selectedChatMedia.file);
                if (editor) editor.loadVideo(selectedChatMediaPreview, { durationMs: prepared.durationMs, file: prepared.file });
                else $(".chat-media-preview").innerHTML = `<audio src="${escapeChatHTML(selectedChatMediaPreview)}" controls aria-label="Voice message preview"></audio>`;
            }
            if (generation !== chatMediaPreparationGeneration) return;
            const isAudio = selectedChatMedia.kind === "audio";
            $("[data-chat-view-once]").disabled = isAudio;
            chatMediaSaved = false;
            renderChatMediaSave();
            renderSendToChip();
            $("[data-review-tools]").hidden = isAudio;
            photoStickers.mount();
            $(".chat-media-status").textContent = '';
            $$('[data-photo-cutout], [data-photo-stickers]').forEach(button => { button.hidden = selectedChatMedia.kind !== 'photo'; });
            $('[data-photo-sound]').hidden = !offersSound();
            const clips = selectedChatMedia.ingest && selectedChatMedia.kind === "video" ? ingestSegmentCount(selectedChatMedia.durationMs) : 1;
            $(".chat-media-send-count").textContent = `Sends as ${clips} videos`;
            $(".chat-media-send-count").hidden = clips < 2;
            $(".chat-media-publish").disabled = false;
            syncVoiceComposer();
        } catch (error) {
            if (generation !== chatMediaPreparationGeneration) return;
            selectedChatMedia = null;
            // Photo editing is loaded on first use; offline, that load can fail.
            $(".chat-media-status").textContent = /dynamically imported module|module script failed/i.test(error?.message || "")
                ? "Photo editing needs a connection to load. Reconnect and try again."
                : userMessage(error, "Could not prepare that media.");
        }
    }

    // Add sound (CaptureReviewSound.offersSound): a clip only. The copy with the
    // sound is recorded here, so it takes a browser that records and a server
    // that converts what browsers record.
    function offersSound() {
        return selectedChatMedia?.kind === 'video' && ingestEnabled(getConfig())
            && typeof MediaRecorder === 'function' && typeof HTMLCanvasElement.prototype.captureStream === 'function';
    }

    // The clip that comes back is the one shown, saved and sent from now on.
    async function editChatSound() {
        const media = selectedChatMedia;
        if (!offersSound() || chatMediaPublishing || $('[data-photo-sound]').disabled) return;
        const isCurrent = () => media === selectedChatMedia && $('[data-chat-media-dialog]').open;
        reviewEditor.finishCaption();
        feedback('light');
        $('[data-photo-sound]').disabled = true;
        reviewEditor.holdVideo(true);
        let next = null;
        try {
            const { editReviewSound } = await loadReviewSound();
            if (isCurrent()) next = await editReviewSound(media, { api, userId: userId(), config: getConfig(), haptic: feedback });
        } catch (error) {
            showToast?.(userMessage(error));
        }
        $('[data-photo-sound]').disabled = false;
        if (!isCurrent()) return;
        reviewEditor.holdVideo(false);
        if (!next) return;
        selectedChatMedia = next;
        const url = URL.createObjectURL(next.file);
        reviewEditor.replaceVideo(url, { sounded: Boolean(next.sound) });
        URL.revokeObjectURL(selectedChatMediaPreview);
        selectedChatMediaPreview = url;
        chatMediaEdited();
        chatMediaSaved = false;
        renderChatMediaSave();
    }

    // Frees the decoded photo and any preview URL of the current selection.
    function releaseSelectedChatMedia() {
        reviewEditor?.reset();
        if (selectedChatMedia?.canvas) selectedChatMedia.canvas.width = selectedChatMedia.canvas.height = 0;
        selectedChatMedia = null;
        chatMediaEncoded = null;
        if (selectedChatMediaPreview) URL.revokeObjectURL(selectedChatMediaPreview);
        selectedChatMediaPreview = null;
    }

    // Sticker cut-outs need a file; camera captures only exist as pixels.
    async function selectedPhotoSourceFile() {
        if (selectedChatMediaSourceFile) return selectedChatMediaSourceFile;
        if (!selectedChatMedia?.canvas) return null;
        const pipeline = await photoPipeline();
        const blob = await pipeline.canvasBlob(selectedChatMedia.canvas, 0.92);
        selectedChatMediaSourceFile = new File([blob], "chat-photo.jpg", { type: "image/jpeg", lastModified: Date.now() });
        return selectedChatMediaSourceFile;
    }

    async function selectChatMedia(event) {
        const files = [...event.target.files || []], file = files[0];
        if (file) memoriesPage?.close();
        // Several photos and videos, or a photo for the ones already picked, wait
        // above the keyboard. A single one opens in the editor.
        if (event.target.multiple && !shootFirst && (files.length > 1 || (file && photoGroups?.active() && !isVideoFile(file)))) {
            const current = groupScope(), groups = await loadPhotoGroups();
            if (!current()) return;
            if (groups) {
                $("[data-chat-media-dialog]").close();
                // Whatever else the composer held gives way.
                photoPaste.clear();
                clearSharedMementoDraft();
                return groups.add(files);
            }
        }
        // The library is for photos and videos; voice notes are recorded here.
        if (file && (/^audio\//.test(file.type) || /\.(m4a|mp3|wav|aac|ogg|opus)$/i.test(file.name || ""))) {
            event.target.value = "";
            showChatMediaReview();
            $(".chat-media-status").textContent = "Choose a photo or video.";
            return;
        }
        // Without our camera the phone's menu offers its own: a photo made
        // since then was just taken, so it opens once like any other shot.
        const justTaken = phoneCameraSince > 0 && Number(file?.lastModified) >= phoneCameraSince;
        await prepareSelectedChatMedia(file, { fromLibrary: !justTaken });
    }

    function voiceRecordingElapsed() {
        return Math.max(1, Math.min(MAX_VOICE_RECORDING_MS, Date.now() - voiceRecordingStartedAt));
    }

    function updateVoiceRecordingButton() {
        const elapsedSeconds = Math.floor(voiceRecordingElapsed() / 1000);
        $("[data-record-voice]").innerHTML = uiIcon("stop");
        $("[data-record-voice]").setAttribute('aria-label', 'Stop recording and preview');
        $('.chat-voice-status').textContent = `${Math.floor(elapsedSeconds / 60)}:${String(elapsedSeconds % 60).padStart(2, "0")}`;
        syncVoiceComposer();
    }

    function clearVoiceRecordingState() {
        voiceWaveform.stop();
        $('.chat-voice-hint').textContent = '';
        clearInterval(voiceRecordingTimer);
        voiceRecordingTimer = null;
        voiceRecordingStartedAt = 0;
        voiceRecorder = null;
        const button = $("[data-record-voice]");
        button.innerHTML = VOICE_GLYPH;
        button.setAttribute('aria-label', 'Record voice message');
        button.classList.remove("recording");
        button.disabled = false;
    }

    function stopVoiceRecorder({ discard = false } = {}) {
        if (!voiceRecorder) return;
        discardVoiceRecording = discard;
        const recorder = voiceRecorder;
        if (recorder.state !== "inactive") recorder.stop();
        recorder.stream?.getTracks().forEach((track) => track.stop());
    }

    async function toggleVoiceRecording() {
        if (requestBlocksMedia() || chatMediaPublishing || chatAccessUnavailable()) return;
        if (calls.isActive()) return showToast?.('End your call before recording a voice message.');
        if (voiceRecorder) {
            stopVoiceRecorder();
            return;
        }
        const format = voiceRecordingFormat(ingestEnabled(getConfig()));
        if (!format) return syncVoiceComposer(); // no recording path: the mic hides
        pauseRoomAudio();
        resetChatMediaComposer({ keepGesture: true }); voiceMode = true; syncVoiceComposer();
        const { mimeType } = format;
        // M4A uses the direct 4 MB path; Opus goes through the ingest (10 MB).
        const maxBytes = format.ingest ? 10 * 1024 * 1024 : 4 * 1024 * 1024;
        const button = $("[data-record-voice]");
        button.disabled = true;
        const recordingGeneration = chatMediaPreparationGeneration;
        const recordingChat = store.state.activeChatId;
        $(".chat-media-status").textContent = "Requesting microphone access…";
        let stream = null;
        voicePermissionPending = true;
        try {
            stream = await navigator.mediaDevices.getUserMedia({ audio: true });
            if (recordingGeneration === chatMediaPreparationGeneration) voicePermissionPending = false;
            if (!voiceMode || requestBlocksMedia() || document.hidden || recordingGeneration !== chatMediaPreparationGeneration || recordingChat !== store.state.activeChatId) {
                stream.getTracks().forEach((track) => track.stop());
                return;
            }
            const recorder = new MediaRecorder(stream, { mimeType, audioBitsPerSecond: 64000 });
            const chunks = []; let recordedBytes = 0;
            voiceRecorder = recorder;
            voiceWaveform.start(stream);
            discardVoiceRecording = false;
            recorder.addEventListener("dataavailable", (event) => {
                if (!event.data?.size) return;
                recordedBytes += event.data.size;
                if (recordedBytes > maxBytes || chunks.length >= 600) {
                    $('.chat-media-status').textContent = 'Recording limit reached. Record a shorter message.';
                    stopVoiceRecorder({ discard: true }); return;
                }
                chunks.push(event.data);
            });
            recorder.addEventListener("error", () => {
                $(".chat-media-status").textContent = "Voice recording stopped unexpectedly. Try again.";
                recorder.stream.getTracks().forEach((track) => track.stop());
                clearVoiceRecordingState();
            }, { once: true });
            recorder.addEventListener("stop", async () => {
                if (recordingGeneration !== chatMediaPreparationGeneration || recordingChat !== store.state.activeChatId || voiceRecorder !== recorder) {
                    recorder.stream.getTracks().forEach((track) => track.stop());
                    if (voiceRecorder === recorder) clearVoiceRecordingState();
                    return;
                }
                const durationMs = voiceRecordingElapsed();
                const discarded = discardVoiceRecording;
                recorder.stream.getTracks().forEach((track) => track.stop());
                clearVoiceRecordingState();
                if (discarded || !chunks.length) return;
                if (format.ingest) {
                    const type = (recorder.mimeType || mimeType).split(";")[0] || "audio/webm";
                    const extension = type === "audio/ogg" ? "ogg" : type === "audio/mp4" ? "m4a" : "webm";
                    const file = new File(chunks, `voice.${extension}`, { type: recorder.mimeType || mimeType, lastModified: Date.now() });
                    await prepareSelectedChatMedia(file, { prepared: { kind: "audio", file, thumbnail: null, durationMs, ingest: true } });
                    return;
                }
                const file = new File(chunks, "voice.m4a", { type: "audio/mp4", lastModified: Date.now() });
                await prepareSelectedChatMedia(file, { durationMsHint: durationMs });
            }, { once: true });
            recorder.start(1000);
            // A tap records hands-free, already locked (ChatVoiceComposerButton).
            if (!$('.chat-voice-hint').textContent) $('.chat-voice-hint').textContent = VOICE_LOCKED_HINT;
            voiceRecordingStartedAt = Date.now();
            button.disabled = false;
            button.classList.add("recording");
            updateVoiceRecordingButton();
            voiceRecordingTimer = setInterval(() => {
                updateVoiceRecordingButton();
                if (voiceRecordingElapsed() >= MAX_VOICE_RECORDING_MS) stopVoiceRecorder();
            }, 250);
            $(".chat-media-status").textContent = '';
        } catch (error) {
            stream?.getTracks().forEach((track) => track.stop());
            // Another attempt, or another room, has the composer now.
            if (recordingGeneration !== chatMediaPreparationGeneration) return;
            voicePermissionPending = false;
            clearVoiceRecordingState();
            $(".chat-media-status").textContent = error?.name === "NotAllowedError"
                ? "Microphone access was not allowed. Allow it in your browser settings, then try again."
                : userMessage(error, "Could not start voice recording. Try again.");
        }
    }

    // The capture is queued (the outbox) and the camera closes at once, with
    // the pending bubble in the chat (CameraFirstFlowView.queue). No toast.
    // The bytes that go up: edits, stickers and the filter are burned in and
    // the JPEG is encoded exactly once, so a retry and every destination
    // (Send to) reuse the same file.
    async function encodedChatMedia(media) {
        let file = media.file;
        let thumbnail = media.thumbnail || null;
        let previewHash = null;
        if (media.kind === "photo") {
            if (!chatMediaEncoded) {
                const pipeline = await photoPipeline();
                const composed = reviewEditor.compose({ drawExtras: (context, width, height) => photoStickers.draw(context, width, height) });
                try { chatMediaEncoded = await pipeline.encodeChatPhoto(composed, media.profile); }
                finally { composed.width = composed.height = 0; }
            }
            ({ file, preview: thumbnail, previewHash } = chatMediaEncoded);
        }
        return {
            kind: media.kind, file, thumbnail, previewHash,
            contentType: media.ingest ? (media.contentType || file.type) : file.type,
            ingest: Boolean(media.ingest), durationMs: media.durationMs, captureId: media.captureId || null,
        };
    }

    function setChatMediaWorking(working) {
        const button = $(".chat-media-publish");
        button.disabled = working || !selectedChatMedia;
        button.querySelector('.send-pill-title').textContent = working ? "Sending…" : "Send";
        $$('[data-retake-chat-photo], [data-record-voice], [data-chat-view-once], [data-photo-sound], [data-send-to-chip], [data-save-chat-media]').forEach(control => { control.disabled = working; });
        if (!working) renderChatMediaSave();
        filterPhoto?.setWorking(working);
    }

    // Post to For You (CaptureSendSheet): the same flattened file chats get;
    // the camera's text is not carried there, as on the iPhone.
    function forYouMediaOf(payload, media) {
        if (!["photo", "video"].includes(payload?.kind) || !payload.file) return null;
        return { blob: payload.file, kind: payload.kind, durationMs: payload.durationMs, poster: payload.thumbnail || null, cameraFilterId: media?.cameraFilterId || null, cameraChallenge: media?.cameraChallenge || null, sound: media?.sound || null, start: shootFirst?.forYou || null };
    }

    // Shoot-first "Send" (CameraFirstFlowView): pick in Send to, queue every
    // destination, close the camera. Chats open once or keep it, as ①/∞ says.
    /** The photo or video as it is sent; null once it isn't the one on screen, or couldn't be made (said in the review). */
    async function shootFirstPayload(context, media) {
        if (!context || !media || chatMediaPublishing) return null;
        chatMediaPublishing = true;
        setChatMediaWorking(true);
        let payload;
        try {
            payload = { ...await encodedChatMedia(media), overlay: reviewEditor?.textOverlay() || null };
        } catch (error) {
            $(".chat-media-status").textContent = userMessage(error, "Could not prepare that media.");
        }
        chatMediaPublishing = false;
        setChatMediaWorking(false);
        return payload && media === selectedChatMedia && shootFirst === context ? payload : null;
    }
    async function sendShootFirst() {
        const context = shootFirst, media = selectedChatMedia;
        const payload = await shootFirstPayload(context, media);
        if (!payload) return;
        const { openSendTo } = await loadSendTo();
        const choice = await openSendTo({
            api, userId: userId(), config: getConfig(), mode: "capture", chatsViewOnce: chatViewOnce, showsChatsCaption: true,
            startsWithStory: context.startsWithStory, allowsStory: storiesEnabled(), allowsChats: chatsEnabled(), haptic: feedback,
            forYouMedia: forYouMediaOf(payload, media),
        });
        if (!choice || media !== selectedChatMedia || shootFirst !== context) return;
        await queueShootFirst(media, payload, choice);
    }
    /** Send photo, after a photo taken with a made filter: friends only (filters/share.js); Post it is Send to. */
    async function sendFilterPhoto(filter) {
        const context = shootFirst, media = selectedChatMedia;
        const payload = await shootFirstPayload(context, media);
        if (!payload) return;
        madeFilter((filters) => filters.photoShare({
            host: $('.chat-media-editor'), photo: { blob: payload.file, thumbnail: payload.thumbnail }, filter,
            send: ({ chatIds }) => { if (media === selectedChatMedia && shootFirst === context && !chatMediaPublishing) void queueShootFirst(media, payload, { chatIds, story: false, tags: [] }); },
        }))();
    }
    async function queueShootFirst(media, payload, choice) {
        chatMediaPublishing = true;
        setChatMediaWorking(true);
        const { queueCapture, queueFailureMessage } = await loadCaptureQueue();
        const failed = await queueCapture({ api, userId: userId(), media: payload, story: choice.story, tags: choice.story && reviewEditor ? reviewEditor.storyTags(choice.tags) : choice.tags, chatIds: choice.chatIds, viewOnce: chatViewOnce, showToast });
        chatMediaPublishing = false;
        countFilterUse(media, [choice.chatIds.length && !failed.chats && 'chat', choice.story && !failed.story && 'story', choice.forYou && 'post'].filter(Boolean));
        if (failed.story || failed.chats) {
            const { alertSheet } = await import("../ui-dialogs.js");
            await alertSheet({ title: "Couldn't send", message: queueFailureMessage(failed), confirmLabel: "Close" });
        }
        $("[data-chat-media-dialog]").close();
    }

    // The chip's + (sendToChip): this chat stays ticked; My Story and other
    // chats go through the queue, this chat through the room as usual.
    async function sendToMore() {
        const chat = store.state.chats.find(item => item.id === store.state.activeChatId) || store.state.detail?.chat;
        const media = selectedChatMedia;
        if (shootFirst || !chat || !media || media.kind === "audio" || chatMediaPublishing) return;
        chatMediaPublishing = true;
        setChatMediaWorking(true);
        let payload;
        try {
            payload = { ...await encodedChatMedia(media), overlay: reviewEditor?.textOverlay() || null };
        } catch (error) {
            $(".chat-media-status").textContent = userMessage(error, "Could not prepare that media.");
        }
        chatMediaPublishing = false;
        setChatMediaWorking(false);
        if (!payload || media !== selectedChatMedia) return;
        const { openSendTo } = await loadSendTo();
        const choice = await openSendTo({
            api, userId: userId(), config: getConfig(), mode: "capture", keptChat: chat, chatsViewOnce: chatViewOnce,
            allowsStory: storiesEnabled(), allowsChats: true, haptic: feedback,
            forYouMedia: forYouMediaOf(payload, media),
        });
        if (!choice || media !== selectedChatMedia || store.state.activeChatId !== chat.id) return;
        const others = choice.chatIds.filter(chatId => String(chatId) !== String(chat.id));
        const places = choice.forYou ? ['post'] : [];
        if (choice.story || others.length) {
            const { queueCapture } = await loadCaptureQueue();
            const failed = await queueCapture({ api, userId: userId(), media: payload, story: choice.story, tags: choice.story && reviewEditor ? reviewEditor.storyTags(choice.tags) : choice.tags, chatIds: others, viewOnce: chatViewOnce, showToast });
            if (choice.story && !failed.story) places.push('story');
            if (failed.story || failed.chats) {
                showToast?.(failed.story && failed.chats ? "This didn't send to your other chats or Story. It still sent here."
                    : failed.story ? "This wasn't added to your Story. It still sent here." : "This didn't send to your other chats. It still sent here.");
            }
        }
        countFilterUse(media, places);
        await publishChatMedia();
    }

    async function publishChatMedia(event) {
        event?.preventDefault();
        if (shootFirst && event?.type === "submit") return sendShootFirst();
        if (!selectedChatMedia || !store.state.activeChatId || chatMediaPublishing || requestBlocksMedia()) return;
        chatMediaPublishing = true;
        const chatId = store.state.activeChatId;
        const media = selectedChatMedia;
        const button = $(".chat-media-publish");
        const viewOnce = media.kind !== "audio" && chatViewOnce;
        const textOverlay = media.kind === "audio" ? null : reviewEditor?.textOverlay() || null;
        chatMediaUploadRequestId ||= crypto.randomUUID();
        chatMediaSendRequestId ||= crypto.randomUUID();
        const uploadRequestId = chatMediaUploadRequestId, sendRequestId = chatMediaSendRequestId;
        const preparationGeneration = chatMediaPreparationGeneration;
        const senderId = userId(), replyId = store.state.replyToMessageId || null;
        const recordId = `${senderId}:chat-media:${uploadRequestId}`;
        button.disabled = true;
        button.querySelector('.send-pill-title').textContent = "Sending…";
        $$('[data-retake-chat-photo], [data-record-voice], [data-chat-view-once], [data-photo-sound], [data-send-to-chip]').forEach(control => { control.disabled = true; });
        let record;
        try {
            const { file: uploadFile, thumbnail, previewHash } = await encodedChatMedia(media);
            if (preparationGeneration !== chatMediaPreparationGeneration || senderId !== userId() || chatId !== store.state.activeChatId || requestBlocksMedia()) throw new Error('Media selection changed. Try again.');
            record = {
                id: recordId, user_id: senderId, kind: "chat_media", file: uploadFile, thumbnail, preview_hash: previewHash, chat_id: chatId,
                content_type: media.ingest ? (media.contentType || uploadFile.type) : uploadFile.type,
                ingest: Boolean(media.ingest), duration_ms: media.durationMs, view_once: viewOnce, overlay: textOverlay,
                reply_to_message_id: replyId, upload_request_id: uploadRequestId, send_request_id: sendRequestId,
            };
            await putChatMediaOutbox(record);
        } catch (error) {
            chatMediaPublishing = false;
            button.querySelector('.send-pill-title').textContent = "Send";
            button.disabled = !selectedChatMedia;
            $$('[data-retake-chat-photo], [data-record-voice], [data-chat-view-once], [data-photo-sound], [data-send-to-chip]').forEach(control => { control.disabled = false; });
            $(".chat-media-status").textContent = /Media selection changed/.test(error?.message || '') ? error.message
                : "This media could not be saved for a safe retry. Free some device storage and try again.";
            return;
        }
        countFilterUse(media, ['chat']);
        chatMediaUploadRequestId = chatMediaSendRequestId = null;
        chatMediaPublishing = false;
        chatMediaEncoded = null;
        $("[data-chat-media-dialog]").close();
        resetChatMediaComposer();
        // A capture takes the place of the photos picked before it.
        photoGroups?.clear();
        return showQueuedChatMedia(record);
    }

    async function sendPastedPhoto(item) {
        const chatId = store.state.activeChatId, senderId = userId();
        const uploadId = item.uploadId ||= crypto.randomUUID();
        const sendId = item.sendId ||= crypto.randomUUID();
        const current = () => item.current() && item.isDraft();
        const { file, thumbnail, previewHash } = item.photo;
        const record = {
            id: `${senderId}:chat-media:${uploadId}`, user_id: senderId, kind: "chat_media", chat_id: chatId,
            file, thumbnail, preview_hash: previewHash, content_type: file.type, view_once: false,
            reply_to_message_id: store.state.replyToMessageId || null, upload_request_id: uploadId, send_request_id: sendId,
        };
        const saved = await putChatMediaOutbox(record, { authorize: current }).catch(() => null);
        if (!saved || !current()) {
            await removeChatMediaOutbox(record.id).catch(() => null);
            if (current()) showToast?.("This media could not be saved for a safe retry. Free some device storage and try again.");
            return false;
        }
        item.queued = true;
        return showQueuedChatMedia(record);
    }

    // An unsent photo, video, voice note or Memento, drawn from this device's own copy.
    const mediaPreviews = new Map();
    function mediaBubble(record) {
        const id = pendingMediaId(record), { chat_id: chatId, view_once: viewOnce } = record;
        const kind = record.kind === "memento" ? "memento" : /^(audio|video)\//.exec(record.content_type)?.[1] || "photo";
        if (!mediaPreviews.has(id)) mediaPreviews.set(id, URL.createObjectURL(record.thumbnail || record.file));
        const previewURL = mediaPreviews.get(id);
        return normalizeMessage({
            id, client_request_id: record.send_request_id, chat_id: chatId, room_sequence: unsentPlace(store.messages(chatId)),
            sender_user_id: record.user_id, sender_first_name: getUser()?.first_name, kind, body: null,
            ...(kind === "memento" ? { memento_image_url: previewURL, memento_ledger_date: record.ledger_date } : {
                photo_image_url: kind === 'photo' && !viewOnce ? previewURL : null,
                video_thumbnail_url: kind === 'video' && !viewOnce && record.thumbnail ? previewURL : null,
                audio_url: kind === 'audio' ? previewURL : null, audio_duration_ms: record.duration_ms,
                view_once: viewOnce, view_once_opened_count: 0, view_once_recipient_count: 0, media_text_overlay: record.overlay,
                reply_to_message_id: record.reply_to_message_id,
            }),
            status: "active", viewer_is_sender: true, created_at: new Date(record.created_at || Date.now()).toISOString(), delivery_state: "sending", sending_since: Date.now(),
        });
    }

    function releasePreview(pendingId) {
        const url = mediaPreviews.get(pendingId);
        mediaPreviews.delete(pendingId);
        if (url) setTimeout(() => URL.revokeObjectURL(url), 60_000);
    }

    async function showQueuedChatMedia(record) {
        const { chat_id: chatId, user_id: senderId, reply_to_message_id: replyId } = record;
        const revision = api.sessionRevision;
        const sameAccount = () => userId() === senderId && api.sessionRevision === revision;
        const pendingId = pendingMediaId(record);
        const retried = store.messages(chatId).some((message) => message.id === pendingId);
        store.updateMessage(chatId, mediaBubble(record));
        if (!retried && store.state.replyToMessageId === replyId) store.state.replyToMessageId = null;
        renderReplyDraft();
        renderMessages(true);
        bumpSending(chatId, 1);
        deliveringRecordIds.add(record.id);
        try {
            const result = await deliverMediaRecord(record);
            await removeChatMediaOutbox(record.id);
            if (!sameAccount()) return false;
            const sent = [].concat(result || []);
            dropPendingMessage(chatId, pendingId);
            for (const message of sent) store.updateMessage(chatId, { ...message, delivery_state: "sent" });
            if (store.state.activeChatId === chatId) { renderMessages(true); notificationNudge.sendConfirmed(); }
            scheduleChatRowRefresh(chatId);
            return true;
        } catch (error) {
            if (!sameAccount()) return false;
            if (chatTextSendIsRetryable(error)) {
                await markChatMediaOutboxAttempt(record.id).catch(() => null);
                scheduleMediaOutboxRetry(await listChatMediaOutbox(userId()).catch(() => []));
                markPendingFailed(chatId, pendingId, "Couldn't send. It will retry while Valid is open.", true);
            } else {
                const stays = await dropRefusedMedia(record);
                markPendingFailed(chatId, pendingId, userMessage(error, "Couldn't send"), stays);
            }
        } finally {
            deliveringRecordIds.delete(record.id);
            bumpSending(chatId, -1);
        }
    }

    function resetChatMediaComposer({ keepGesture = false } = {}) {
        voicePermissionPending = false;
        if (!keepGesture) voiceGesture.reset();
        voiceWaveform.reset();
        voiceMode = false;
        photoStickerMode = false;
        photoStickers.reset();
        endFilterPhoto();
        chatCameraToken++;
        chatCamera?.close();
        $('[data-chat-media-dialog]').classList.remove('is-capturing');
        chatMediaPreparationGeneration += 1;
        stopVoiceRecorder({ discard: true });
        if (!voiceRecorder) clearVoiceRecordingState();
        releaseSelectedChatMedia();
        selectedChatMediaSourceFile = null;
        resetChatMediaRequestIds();
        $(".chat-media-file-input").value = "";
        $(".chat-media-file-input").disabled = false;
        setChatViewOnce(true);
        $("[data-chat-view-once]").disabled = false;
        chatMediaSaved = false;
        renderChatMediaSave();
        $("[data-review-tools]").hidden = true;
        $(".chat-media-send-count").hidden = true;
        $(".chat-media-preview").innerHTML = `<span aria-hidden="true">${uiIcon("plus")}</span><p>Choose a photo or video.</p>`;
        $(".chat-media-status").textContent = "";
        $(".chat-media-progress").classList.add("hidden");
        setRuntimeStyles($(".chat-media-progress span"), { transform: "scaleX(0)" });
        $(".chat-media-publish").disabled = true;
        $(".chat-media-publish .send-pill-title").textContent = "Send";
        $$('[data-retake-chat-photo], [data-record-voice], [data-chat-view-once], [data-photo-sound], [data-send-to-chip]').forEach(control => { control.disabled = false; });
        syncVoiceComposer();
    }

    const viewerImage = () => $("[data-chat-media-viewer] img:not(.chat-viewer-placeholder)");

    function syncPhotoPages() {
        if (viewerSave?.pages) void viewerGestures?.then(gestures => gestures?.syncPages());
    }
    window.addEventListener("valid:blocked-people-updated", syncPhotoPages);

    function readPhotoRoom() {
        if (!viewerSave?.pages) return null;
        const { id, current } = viewerSave;
        const chatId = store.state.activeChatId;
        const chat = store.state.detail?.chat || store.state.chats.find(item => item.id === chatId);
        const members = store.state.detail?.members || [];
        const viewer = userId();
        const blockedMembers = new Set(members.filter(member => member.is_blocked_by_viewer).map(member => member.user_id));
        const blocked = sender => sender !== viewer && (blockedMembers.has(sender) || isBlocked(viewer, sender));
        const messages = store.messages();
        const selected = messages.find(message => message.id === id);
        if (!current() || chat?.id !== chatId || chat.membership_status !== "accepted"
            || !selected || !canSaveMessage(selected) || !historyVisible(selected) || selected.deleted_at
            || blocked(selected.sender_user_id)) {
            closeMediaViewer();
            return null;
        }
        if (requestBlocksMedia(chat)) return null;
        return { id, chatId, api, messages, blocked };
    }

    function ensureViewerGestures() {
        if (viewerGestures) return viewerGestures;
        viewerGestures = import("./viewer-gestures.js").then(({ bindViewerGestures }) => bindViewerGestures({
            dialog: mediaViewer,
            stage: $(".chat-viewer-stage"),
            readRoom: readPhotoRoom,
            openPhoto: id => openPersistentChatMedia(id, { paged: true }),
            showOverlay: showViewerOverlay,
            target: () => $(".chat-viewer-media"),
            onDismiss: () => { softHaptic?.(); closeMediaViewer(); },
            // View-once media keeps hold-to-pause and tap-to-advance; it does not zoom.
            canZoom: () => !ephemeralTimer && $("[data-chat-media-viewer] video").hidden,
            canDismiss: () => true,
            onDismissStart: () => setEphemeralPaused(true),
        })).catch(() => null);
        return viewerGestures;
    }

    function showViewerOverlay(overlayNode, overlay) {
        overlayNode.hidden = !overlay?.text;
        overlayNode.textContent = overlay?.text || "";
        if (overlay?.text) {
            setRuntimeStyles(overlayNode, {
                left: `${Number(overlay.x || 0.5) * 100}%`,
                top: `${Number(overlay.y || 0.5) * 100}%`,
            });
        }
    }

    // Never show a black frame: the thumbnail/ThumbHash (or video poster) stays
    // under the media until it has decoded something to draw.
    async function showMediaViewer(url, { kind = "photo", label = "Media", overlay = null, poster = null, placeholder = null, limit = 10_000 } = {}) {
        if (!url) throw new Error("That media is no longer available.");
        const dialog = $("[data-chat-media-viewer]");
        const image = viewerImage();
        const video = dialog.querySelector("video");
        const still = dialog.querySelector(".chat-viewer-placeholder");
        const target = kind === "video" ? video : image;
        video.onended = video.onerror = null;
        // From a block's video to the photo beside it: its sound stops with it.
        if (kind !== "video" && video.hasAttribute("src")) { video.pause(); video.removeAttribute("src"); video.load(); }
        image.hidden = kind === "video";
        video.hidden = kind !== "video";
        image.removeAttribute("src");
        video.removeAttribute("src");
        video.removeAttribute("poster");
        const preview = kind === "video" ? poster : placeholder;
        still.hidden = !preview;
        if (preview) still.src = preview;
        else still.removeAttribute("src");
        if (kind === "video" && poster) video.poster = poster;
        // Kept videos loop like iOS (ChatMediaPlayback AVPlayerLooper); view once plays once.
        video.loop = kind === "video";
        dialog.classList.add("is-loading");
        const settle = () => { if (target.getAttribute("src") === url) { dialog.classList.remove("is-loading"); still.hidden = true; } };
        if (kind === "video") video.addEventListener("loadeddata", settle, { once: true });
        else image.addEventListener("load", settle, { once: true });
        target.src = url;
        image.alt = kind === "video" ? "" : label;
        if (kind === "video") video.setAttribute("aria-label", label);
        else video.removeAttribute("aria-label");
        dialog.querySelector("p").textContent = label;
        showViewerOverlay(dialog.querySelector(".chat-viewer-overlay"), overlay);
        if (!dialog.open) dialog.showModal();
        void ensureViewerGestures().then((gestures) => gestures?.reset());
        await Promise.race([
            kind === "video" ? new Promise((resolve, reject) => {
                video.addEventListener("loadedmetadata", resolve, { once: true });
                video.addEventListener("error", () => reject(Object.assign(new Error("That video could not be opened."), { mediaFailed: true })), { once: true });
            }) : image.decode().catch(() => { throw Object.assign(new Error("That photo could not be opened."), { mediaFailed: true }); }),
            new Promise((_, reject) => setTimeout(() => reject(Object.assign(new Error("That media took too long to open."), { timedOut: true })), limit)),
        ]);
        if (kind === "photo") settle();
    }

    const mementoSide = createMementoSide({ layer: $("[data-memento-side]"), line: $("[data-memento-line]") });
    // As on the iPhone, a side that didn't load is asked for again once there is a connection.
    window.addEventListener("online", () => viewedMementoSide?.online());
    function viewMemento(url, owner, entryId = null, swappedURL = null, messageId = null) {
        const generation = ++mediaOpenGeneration, chatId = store.state.activeChatId;
        const viewer = userId(), revision = api.sessionRevision;
        const dailyDate = store.state.dailyRow?.ledger_date;
        const dialog = $("[data-chat-media-viewer]");
        const current = () => generation === mediaOpenGeneration && dialog.open && viewer === userId()
            && revision === api.sessionRevision && chatId === store.state.activeChatId;
        viewedMementoEntryId = entryId ? String(entryId) : null;
        viewedMementoOwner = owner || "Student";
        viewedMessageId = messageId || (entryId ? store.messages().find(message => String(message.daily_entry_id) === String(entryId))?.id : null);
        viewedMementoPrimaryURL = url;
        viewedMementoSwappedURL = swappedURL && swappedURL !== url ? swappedURL : null;
        const swapButton = $("[data-swap-viewed-memento]");
        const tray = $("[data-viewer-memento-share]");
        mementoSide.open(viewedMessageId && timelineElement.querySelector(`[data-message-media="${CSS.escape(viewedMessageId)}"]`));
        $("[data-share-viewed-memento]").hidden = !viewedMementoEntryId || requestBlocksMedia();
        $("[data-reply-viewed-media]").hidden = !viewedMessageId;
        $("[data-react-viewed-media]").hidden = !viewedMessageId;

        // The bubble, day and composer can retain the same signed pair.
        // Update them together so reopening cannot resurrect a withdrawn side.
        function replaceSources(message, primary = null, alternate = null) {
            viewedMementoPrimaryURL = primary;
            viewedMementoSwappedURL = primary && alternate && alternate !== primary ? alternate : null;
            if (message) {
                // The timeline normally carries a decoded bitmap across URL
                // changes. A renewed pair must not inherit that old image.
                if (primary !== message.memento_image_url) {
                    timelineElement.querySelector(`[data-message-media="${CSS.escape(message.id)}"]`)?.removeAttribute("data-media-key");
                }
                store.updateMessage(chatId, { ...message, memento_image_url: primary,
                    memento_swapped_image_url: viewedMementoSwappedURL });
                renderMessages(false, { preservePosition: true });
            }
            if (!entryId) return;
            const date = message?.memento_ledger_date || dailyDate;
            for (const row of [store.state.dailyRow, store.state.dailyRowsByDate.get(date)]) {
                if (row?.ledger_date !== date) continue;
                const entry = row?.entries?.find(item => item.entry_id === entryId);
                if (entry && (!primary || !row.view_gate_locked || entry.user_id === viewer)) {
                    entry.image_url = primary;
                    entry.swapped_image_url = viewedMementoSwappedURL;
                }
            }
            if (sharedMementoDraft?.entryId === entryId) {
                if (!primary) clearSharedMementoDraft();
                else { sharedMementoDraft.imageURL = primary; renderSharedMementoDraft(); }
            }
        }

        const liveMessage = () => store.messages().find(item => item.id === viewedMessageId);
        const mayView = message => message?.chat_id === chatId && message.kind === "memento"
            && message.status === "active" && !message.view_once && message.memento_image_url
            && !mementoIsHidden(message, { today: localLedgerDate(), revealsToday: mementosRevealedToday() });

        function revoke(message) {
            const latest = liveMessage();
            if (!message || latest?.daily_entry_id === message.daily_entry_id) replaceSources(latest);
            closeMediaViewer();
        }

        // A slow photo can be swapped away from; only a renewal is waited for.
        let swapped = false, renewing = false, attempt = 0;
        async function showSide(refresh = false) {
            if (renewing) return;
            const turn = ++attempt;
            const wanted = () => turn === attempt && current();
            swapButton.disabled = renewing = refresh;
            mementoSide.begin(swapped ? "swapped" : "primary", viewerImage());
            swapButton.innerHTML = `${uiIcon("swap")}<span>${swapped ? "Primary view" : "Alternate view"}</span>`;
            swapButton.setAttribute("aria-label", swapped ? "Show primary Memento view" : "Show alternate Memento view");
            tray.hidden = true;
            let message = liveMessage();
            try {
                if (viewedMessageId && !mayView(message)) return closeMediaViewer();
                if (refresh) {
                    // While access is unknown, neither the previous side nor
                    // an in-flight save from its tray may complete.
                    clearViewedMementoShare();
                    mementoSide.forget();
                    viewedMementoPrimaryURL = viewedMementoSwappedURL = null;
                    swapButton.hidden = $("[data-share-viewed-memento]").hidden = true;
                    viewerImage().removeAttribute("src");
                    if (message) {
                        const fresh = await readMediaMessage(chatId, message);
                        if (!current()) return;
                        const latest = liveMessage();
                        if (!mayView(latest) || latest.daily_entry_id !== message.daily_entry_id) return closeMediaViewer();
                        message = latest;
                        // Renew only the same visible entry, never a replacement or a withdrawn photo.
                        if (!mayView(fresh) || fresh.daily_entry_id !== message.daily_entry_id
                            || fresh.sender_user_id !== message.sender_user_id
                            || fresh.memento_ledger_date !== message.memento_ledger_date) return revoke(message);
                        replaceSources(message, safeMediaURL(fresh.memento_image_url, api), safeMediaURL(fresh.memento_swapped_image_url, api));
                    } else if (entryId && dailyDate && dailyLedgerEnabled()) {
                        const row = await api.getChatDailyRow(viewer, chatId, dailyDate);
                        if (!current()) return;
                        const entry = row?.entries?.find(item => item.entry_id === entryId);
                        if (!entry || row.chat_id !== chatId || row.ledger_date !== dailyDate
                            || (row.view_gate_locked && entry.user_id !== viewer)) return revoke(null);
                        replaceSources(null, safeMediaURL(entry.image_url, api), safeMediaURL(entry.swapped_image_url, api));
                    }
                    swapButton.disabled = renewing = false;
                }
                if (!viewedMementoPrimaryURL || (swapped && !viewedMementoSwappedURL)) return closeMediaViewer();
                $("[data-share-viewed-memento]").hidden = !viewedMementoEntryId || requestBlocksMedia();
                swapButton.hidden = !viewedMementoSwappedURL;
                const opened = showMediaViewer(swapped ? viewedMementoSwappedURL : viewedMementoPrimaryURL,
                    { label: `${owner || "Memento"} · preserved in this chat`, limit: SIDE_LOAD_LIMIT_MS });
                if (!viewerImage().complete) mementoSide.tile(safeMediaURL(message?.memento_thumbnail_url, api));
                await opened;
                if (!wanted()) return;
                mementoSide.loaded();
                tray.hidden = false;
                if (!viewedMementoShare) mountViewedMementoShare(message, () => current() && mayView(liveMessage()), () => swapped);
                else viewedMementoShare.then(row => row?.refresh());
            } catch (error) {
                if (!wanted()) return;
                if (refresh && [401, 403, 404, 410].includes(error?.status)) return revoke(message);
                // Hidden, and no longer downloading: Retry starts over.
                viewerImage().hidden = true;
                viewerImage().removeAttribute("src");
                dialog.classList.remove("is-loading");
                mementoSide.fail(error);
            } finally {
                if (turn === attempt) swapButton.disabled = renewing = false;
            }
        }
        const again = () => !renewing && current() && mementoSide.failed();
        viewedMementoSide = {
            swap() { if (!renewing && current() && viewedMementoSwappedURL) { swapped = !swapped; void showSide(); } },
            // Nothing can be renewed offline: the same photo is asked for again and its preview stays.
            retry() { if (again()) { softHaptic?.(); void showSide(navigator.onLine !== false || !viewedMementoPrimaryURL); } },
            online() { if (again()) void showSide(!viewedMementoPrimaryURL); },
        };
        void showSide();
    }

    // ViewerMementoShareBar on a Memento opened from its chat bubble
    // (MementoShareSource(message:)): memento/share.js draws the row.
    let viewedMementoShare = null;
    function clearViewedMementoShare() {
        viewedMementoShare?.then(row => row?.destroy());
        viewedMementoShare = null;
        $("[data-viewer-memento-share]").replaceChildren();
    }
    function mountViewedMementoShare(message, current, showsSwapped) {
        const host = $("[data-viewer-memento-share]");
        clearViewedMementoShare();
        const ownerId = message?.sender_user_id || (message?.viewer_is_sender ? userId() : null);
        if (getConfig()?.memento_share_card_enabled !== true || !message || message.kind !== "memento" || message.view_once || message.status !== "active"
            || message.delivery_state !== "sent" || !message.memento_ledger_date || !ownerId || !viewedMementoPrimaryURL) return;
        const mounting = import("../memento/share.js").then(({ mountShareRow }) => (!current() || viewedMementoShare !== mounting ? null : mountShareRow({
            host, api, userId: userId(), username: getUser()?.username || null,
            showsSwapped,
            isCurrent: () => current() && viewedMementoShare === mounting && getConfig()?.memento_share_card_enabled === true,
            source: {
                ownerId: String(ownerId), ledgerDate: message.memento_ledger_date,
                primaryURL: viewedMementoPrimaryURL, swappedURL: viewedMementoSwappedURL,
                postedAt: message.created_at || null, tag: null,
            },
        }))).catch(() => null);
        viewedMementoShare = mounting;
    }

    function closeMediaViewer() {
        recap?.close();
        mediaOpenGeneration++;
        for (const [id, state] of viewOnceStates) if (state.loading) viewOnceStates.delete(id);
        const dialog = $("[data-chat-media-viewer]");
        dialog.close();
        resetMediaViewerContents();
    }

    function resetMediaViewerContents() {
        clearInterval(ephemeralTimer); ephemeralTimer = null; ephemeralPaused = false;
        $('[data-pause-ephemeral]').hidden = true;
        $('.chat-ephemeral-progress').hidden = true;
        $('.chat-capture-note').hidden = true;
        const dialog = $("[data-chat-media-viewer]");
        const video = dialog.querySelector("video");
        video.pause();
        video.controls = true;
        video.loop = false;
        video.onended = video.onerror = null;
        video.removeAttribute("src");
        video.removeAttribute("poster");
        video.load();
        const image = viewerImage();
        image.removeAttribute("src");
        image.alt = "";
        const still = dialog.querySelector(".chat-viewer-placeholder");
        still.hidden = true;
        still.removeAttribute("src");
        dialog.classList.remove("is-loading");
        void viewerGestures?.then((gestures) => gestures?.reset());
        video.removeAttribute("aria-label");
        dialog.querySelector(".chat-viewer-overlay").textContent = "";
        viewedMessageId = null;
        viewerSave = null;
        $("[data-viewer-save]").hidden = $("[data-viewer-phone]").hidden = true;
        $("[data-viewer-save-error]").hidden = true;
        viewedMementoEntryId = null;
        viewedMementoOwner = null;
        viewedMementoPrimaryURL = null;
        viewedMementoSwappedURL = null;
        viewedMementoSide = null;
        mementoSide.close();
        $("[data-swap-viewed-memento]").hidden = true;
        $("[data-share-viewed-memento]").hidden = true;
        $("[data-reply-viewed-media]").hidden = true;
        $("[data-react-viewed-media]").hidden = true;
        clearViewedMementoShare();
    }

    function replyToViewedMedia() {
        if (!viewedMessageId) return;
        const message = store.messages().find((item) => item.id === viewedMessageId);
        if (!message) return;
        store.state.replyToMessageId = groupOf(store.messages(), viewedMessageId)[0].id;
        closeMediaViewer();
        $('[data-memento-gallery-dialog]').close();
        renderReplyDraft();
        $(".chat-composer textarea").focus({ preventScroll: true });
    }

    async function reactToViewedMedia() {
        if (!viewedMessageId) return;
        const messageId = viewedMessageId;
        closeMediaViewer();
        $('[data-memento-gallery-dialog]').close();
        await reactToMessage(messageId, "love");
    }

    function shareViewedMemento() {
        if (!viewedMementoEntryId || !store.state.activeChatId || requestBlocksMedia()) return;
        photoGroups?.clear();
        sharedMementoDraft = {
            entryId: viewedMementoEntryId,
            imageURL: viewedMementoPrimaryURL,
            owner: viewedMementoOwner || "Student",
        };
        closeMediaViewer();
        renderSharedMementoDraft();
        $('[data-memento-gallery-dialog]').close();
        $(".chat-composer textarea").focus({ preventScroll: true });
        showToast?.("Memento added to message");
    }

    // Only a fully loaded, kept photo or video gets a shared save control.
    // The same dialog also hosts private previews, Stories and timed snaps.
    function syncViewerSave() {
        if (!viewerSave) return;
        const { id, kind, current, ready } = viewerSave;
        const message = store.messages().find(item => item.id === id);
        const chat = store.state.detail?.chat || store.state.chats.find(item => item.id === store.state.activeChatId);
        if (!current() || !message || message.chat_id !== chat?.id || chat?.membership_status !== "accepted"
            || message.kind !== kind || message.deleted_at || !historyVisible(message) || !canSaveMessage(message)
            || (kind === "photo" && !safeMediaURL(message.photo_image_url, api))) {
            closeMediaViewer();
            return;
        }
        const button = $("[data-viewer-save]");
        const write = savingMessages.get(id);
        const pending = write?.current() ? write : null;
        const saved = pending?.saved ?? Boolean(message.saved_in_chat);
        button.hidden = !ready;
        button.disabled = Boolean(pending);
        button.setAttribute("aria-pressed", String(saved));
        button.setAttribute("aria-description", saved ? "Unsave this for everyone in the chat" : "Keep this in the chat for everyone");
        button.innerHTML = `${uiIcon(saved ? "bookmark-filled" : "bookmark")}<span>${saved ? "Saved in chat" : "Save in chat"}</span>`;
        // Save to Photos, under it (ChatViewerCapsuleLabel). Only an iPhone or
        // iPad has Photos: elsewhere it says Save, as in Memories.
        const phone = $("[data-viewer-phone]"), copy = viewerSave.copy;
        phone.hidden = !ready;
        phone.disabled = Boolean(copy);
        phone.innerHTML = `${copy === "saving" ? '<span class="group-friends-spinner" aria-hidden="true"></span>' : uiIcon(copy ? "check" : "download")}<span>${copy === "saved" ? "Saved" : contactsHost?.apple ? "Save to Photos" : "Save"}</span>`;
    }

    async function saveViewedToPhone() {
        const source = viewerSave, find = () => store.messages().find(item => item.id === source.id);
        if (!source?.ready || source.copy || !find()) return;
        const failed = $("[data-viewer-save-error]");
        failed.hidden = true;
        source.copy = "saving";
        syncViewerSave();
        softHaptic?.();
        try {
            const { saveToPhone } = await import("./save-to-phone.js");
            let saved = false;
            // A block's long video is several files, one after the other.
            for (const { id } of clipsOf(store.messages(), source.id)) {
                const find = () => store.messages().find(item => item.id === id);
                saved = await saveToPhone({ api, find, refresh: () => refreshMessageMedia(find(), source.current, { again: true }) });
                if (!saved) break;
            }
            source.copy = saved ? "saved" : null;
            if (saved) feedback("success");
        } catch (_) {
            source.copy = null;
            if (viewerSave === source) {
                failed.textContent = source.kind === "video" ? "Couldn't save this video. Try again." : "Couldn't save this photo. Open the photo fully and try again.";
                failed.hidden = false;
            }
        }
        if (viewerSave === source) syncViewerSave();
    }

    // A block's long video plays its clips as one, then starts over.
    function playClips(ids, current) {
        const video = $("[data-chat-media-viewer] video");
        let at = 0;
        const clip = () => store.messages().find(item => item.id === ids[at]);
        const play = () => {
            const url = safeMediaURL(clip()?.video_url, api);
            if (!url) return;
            video.poster = safeMediaURL(clip().video_thumbnail_url, api) || "";
            video.src = url;
            void video.play().catch(() => null);
        };
        video.loop = false;
        video.onended = () => { if (current()) { at = (at + 1) % ids.length; play(); } };
        // Its link ran out while the clips before it played.
        video.onerror = async () => { if (current() && clip() && await refreshMessageMedia(clip(), current)) play(); };
    }

    async function openPersistentChatMedia(messageId, { retried = false, paged = false } = {}) {
        let message = store.messages().find((item) => item.id === messageId);
        const viewer = userId(), revision = api.sessionRevision, chatId = store.state.activeChatId;
        const isPage = message?.kind === "photo" || isGroupVideo(message), clips = clipsOf(store.messages(), messageId);
        if (isPage && canSaveMessage(message) && message.sender_user_id !== viewer) {
            const sender = message.sender_user_id;
            // The shared block check also returns true while the first read is pending.
            if (isBlocked(viewer, sender) && !paged && !retried) {
                const attempt = ++mediaOpenGeneration, visit = roomGeneration;
                await ensureBlocks({ feed: true });
                if (attempt !== mediaOpenGeneration || visit !== roomGeneration || !activation?.isCurrent()
                    || viewer !== userId() || revision !== api.sessionRevision || chatId !== store.state.activeChatId) return;
                message = store.messages().find(item => item.id === messageId);
                if (message?.sender_user_id !== sender || message.chat_id !== chatId || !canSaveMessage(message)) return;
            }
            if (isBlocked(viewer, sender) || store.state.detail?.members?.some(member => member.user_id === sender && member.is_blocked_by_viewer)) {
                if (paged || retried) closeMediaViewer();
                return showToast?.("That media could not be opened.");
            }
        }
        if (!message || message.view_once || message.status !== "active" || !historyVisible(message)) return;
        const waiting = clips.find(clip => videoPlaybackState(clip) !== "ready") || message;
        const videoState = videoPlaybackState(waiting);
        if (videoState === "processing") return void openProcessingVideo(waiting, messageId);
        if (videoState === "unavailable") return void showToast?.(VIDEO_UNAVAILABLE_MESSAGE);
        const isStory = message.kind === "story";
        // On iOS a shared Story opens in the Story viewer at that person's run:
        // the Stories view cancels this event when it handled it.
        if (isStory && !window.dispatchEvent(new CustomEvent("valid:open-story-message", { cancelable: true, detail: { message } }))) return;
        const kind = isStory ? message.story_media_type : message.kind === "video" ? "video" : "photo";
        const url = safeMediaURL(isStory ? (message.story_is_available === false ? null : message.story_media_url) : kind === "video" ? message.video_url : message.sticker_image_url || message.photo_image_url, api);
        const overlay = isStory ? { text: message.story_text_overlay, x: message.story_text_overlay_x, y: message.story_text_overlay_y } : message.media_text_overlay;
        const poster = safeMediaURL(isStory ? message.story_thumbnail_url : message.video_thumbnail_url, api) || null;
        const placeholder = safeMediaURL(message.photo_thumbnail_url, api) || thumbHashDataURL(message.preview_hash) || null;
        const generation = ++mediaOpenGeneration;
        const current = () => generation === mediaOpenGeneration && mediaViewer.open && viewer && viewer === userId()
            && revision === api.sessionRevision && chatId === store.state.activeChatId && activation?.isCurrent();
        if (url && ["photo", "video"].includes(message.kind) && message.chat_id === chatId && canSaveMessage(message)) {
            viewedMessageId = messageId;
            viewerSave = { id: messageId, kind, current, ready: false, pages: isPage };
            $("[data-viewer-save]").hidden = $("[data-viewer-phone]").hidden = true;
            $("[data-viewer-save-error]").hidden = true;
            if (isPage && message.sender_user_id === viewer && !paged && !retried) void ensureBlocks?.();
        }
        void showMediaViewer(url, { kind, label: isStory ? `${message.story_owner_first_name || "Student"} · Story` : `${message.sender_first_name || "Student"} · ${kind}`, overlay, poster, placeholder })
            .then(() => {
                if (viewerSave?.current !== current) return;
                viewerSave.ready = true;
                syncViewerSave();
                if (clips.length > 1) playClips(clips.map(clip => clip.id), current);
            })
            .catch(async (error) => {
                if (url && !current()) return;
                // A dismissed viewer must never reopen on a late signed URL.
                if (error.mediaFailed && !retried && (await Promise.all(clips.map(clip => refreshMessageMedia(clip, current)))).some(Boolean) && current()) return openPersistentChatMedia(messageId, { retried: true, paged });
                if (url && !current()) return;
                if (paged) closeMediaViewer();
                showToast?.(userMessage(error, "That media could not be opened."));
            });
    }

    // InboxPendingMediaViewer: the next unopened snap, full screen over the
    // inbox. Closing it lands back on the list with the row refreshed.
    async function viewPendingFromInbox(chatId) {
        const chat = store.state.chats.find(item => item.id === chatId);
        const sequence = Number(chat?.next_view_once_room_sequence);
        if (!chat || !Number.isFinite(sequence) || sequence <= 0) return;
        const uid = userId(), generation = ++mediaOpenGeneration;
        const current = () => generation === mediaOpenGeneration && uid === userId() && !store.state.activeChatId;
        try {
            const response = await api.getChatMessages(uid, chatId, { afterSequence: Math.max(0, sequence - 1), limit: 1 });
            const message = (response?.items || []).find(item => Number(item.room_sequence) === sequence);
            if (!current()) return;
            if (!message) return openChat(chatId);
            const session = await api.beginChatMediaViewSession(uid, chatId, { messageId: message.id, replayOfSessionId: null, clientRequestId: crypto.randomUUID() });
            if (!current()) return;
            const revealed = session.message;
            const kind = revealed.kind === 'video' ? 'video' : 'photo';
            const videoState = videoPlaybackState(revealed);
            if (videoState === 'processing' || videoState === 'unavailable') return void showToast?.(videoState === 'processing' ? VIDEO_PROCESSING_MESSAGE : VIDEO_UNAVAILABLE_MESSAGE);
            await showMediaViewer(safeMediaURL(kind === 'video' ? revealed.video_url : revealed.photo_image_url, api), {
                kind, label: `${chat.display_name} · ${kind === 'video' ? 'Video' : 'Photo'} · View once`, overlay: revealed.media_text_overlay,
                poster: safeMediaURL(revealed.video_thumbnail_url, api) || null,
                placeholder: safeMediaURL(revealed.photo_thumbnail_url, api) || thumbHashDataURL(revealed.preview_hash) || null,
            });
            if (!current() || !$('[data-chat-media-viewer]').open) return;
            if (kind === 'video') {
                const video = $('[data-chat-media-viewer] video');
                video.controls = false;
                await video.play();
                if (!current()) return;
            }
            await api.startChatMediaViewSession(uid, chatId, session.session_id);
            if (!current()) return;
            beginEphemeralPlayback(kind);
            $('[data-chat-media-viewer]').addEventListener('close', () => scheduleChatRowRefresh(chatId, 0), { once: true });
        } catch (error) {
            if (!current()) return;
            closeMediaViewer();
            feedback('error');
            showToast?.(userMessage(error, 'That view-once media is no longer available.'));
        }
    }

    async function openViewOnceMessage(messageId, { accessible = false } = {}) {
        const message = store.messages().find(item => item.id === messageId);
        if (!message) return;
        const state = viewOnceStates.get(messageId) || {};
        const once = viewOncePresentation(message, { canReplay: viewOnceSessionByMessage.has(messageId), ...state });
        if (once.disabled || (once.replay && !state.armed && !accessible)) return;
        if (replaySuppressClick && !accessible) { replaySuppressClick = false; return; }
        const chatId = store.state.activeChatId, uid = userId(), generation = ++mediaOpenGeneration;
        const current = () => generation === mediaOpenGeneration && chatId === store.state.activeChatId && uid === userId();
        viewOnceStates.set(messageId, { loading: true }); renderMessages(false);
        try {
            const replayOfSessionId = viewOnceSessionByMessage.get(messageId);
            const clientRequestId = viewOnceRequestByMessage.get(messageId) || crypto.randomUUID();
            viewOnceRequestByMessage.set(messageId, clientRequestId);
            const session = await api.beginChatMediaViewSession(uid, chatId, {
                messageId: replayOfSessionId ? null : messageId, replayOfSessionId, clientRequestId,
            });
            if (!current()) return;
            const revealed = session.message;
            const kind = revealed.kind === 'video' ? 'video' : 'photo';
            // A video with no playable file yet: leave the session unstarted,
            // so no view is used up, and let the viewer try again.
            const videoState = videoPlaybackState(revealed);
            if (videoState === 'processing' || videoState === 'unavailable') {
                viewOnceStates.delete(messageId); renderMessages(false);
                showToast?.(videoState === 'processing' ? VIDEO_PROCESSING_MESSAGE : VIDEO_UNAVAILABLE_MESSAGE);
                return;
            }
            viewedMessageId = messageId;
            const url = safeMediaURL(kind === 'video' ? revealed.video_url : revealed.photo_image_url, api);
            await showMediaViewer(url, {
                kind, label: kind === 'video' ? 'Video · View once' : 'Photo · View once', overlay: revealed.media_text_overlay,
                poster: safeMediaURL(revealed.video_thumbnail_url, api) || null,
                placeholder: safeMediaURL(revealed.photo_thumbnail_url, api) || thumbHashDataURL(revealed.preview_hash) || null,
            });
            if (!current() || !$('[data-chat-media-viewer]').open) return;
            if (kind === 'video') {
                const video = $('[data-chat-media-viewer] video');
                video.controls = false;
                await video.play();
                if (!current()) return;
            }
            await api.startChatMediaViewSession(uid, chatId, session.session_id);
            if (!current()) return;
            viewOnceRequestByMessage.delete(messageId);
            viewOnceSessionByMessage.set(messageId, session.session_id);
            const remaining = Math.max(0, Number(revealed.view_once_remaining_views ?? message.view_once_remaining_views ?? 2) - 1);
            // Keep no revealed media URLs in the message store.
            store.updateMessage(chatId, { ...message, view_once_remaining_views: remaining, view_once_available: true, view_once_consumed: remaining === 0 });
            viewOnceStates.delete(messageId);
            beginEphemeralPlayback(kind);
            renderMessages(false);
            scheduleChatRowRefresh(chatId);
        } catch (error) {
            if (!current()) return;
            closeMediaViewer();
            viewOnceStates.set(messageId, { failed: true }); renderMessages(false);
            showToast?.(userMessage(error, 'That view-once media is no longer available.'));
        }
    }

    function setEphemeralPaused(paused) {
        if (!ephemeralTimer) return;
        ephemeralPaused = paused;
        const button = $('[data-pause-ephemeral]');
        button.setAttribute('aria-label', paused ? 'Resume media' : 'Pause media');
        button.innerHTML = uiIcon(paused ? 'play' : 'pause');
        const video = $('[data-chat-media-viewer] video');
        if (!video.hidden) { if (paused) video.pause(); else void video.play().catch(() => setEphemeralPaused(true)); }
    }

    function beginEphemeralPlayback(kind) {
        clearInterval(ephemeralTimer); ephemeralPaused = false;
        const progress = $('.chat-ephemeral-progress'), video = $('[data-chat-media-viewer] video');
        progress.hidden = false; progress.value = 0;
        // iOS logs view-once screenshots in the chat; a browser can't see them.
        $('.chat-capture-note').hidden = false;
        $('[data-pause-ephemeral]').hidden = false;
        $('[data-pause-ephemeral]').setAttribute('aria-label', 'Pause media');
        $('[data-pause-ephemeral]').innerHTML = uiIcon('pause');
        video.loop = false;
        video.onended = kind === 'video' ? closeMediaViewer : null;
        if (kind === 'video' && video.ended) { closeMediaViewer(); return; }
        let elapsed = 0, previous = performance.now();
        ephemeralTimer = setInterval(() => {
            const now = performance.now();
            if (!ephemeralPaused) elapsed += now - previous;
            previous = now;
            progress.value = kind === 'video' ? (video.duration > 0 ? video.currentTime / video.duration : 0) : elapsed / 5000;
            if (kind === 'photo' && elapsed >= 5000) closeMediaViewer();
        }, 50);
    }

    function ensureHistoryReceipts() {
        if (receiptUser === userId() && historyReceipts) return;
        void historyReceipts?.close();
        receiptUser = userId();
        historyReceipts = receiptUser ? createHistoryReceipts({ api, userId: receiptUser,
            onChange: chatId => {
                if (chatId === store.state.activeChatId) void handleRealtimeEvent({ type: 'chat_history_changed', chat_id: chatId });
                else void noteClearedOnLeaving(chatId);
            },
        }) : null;
    }

    function noteClearedHistory(uid, chatId, items, first = true) {
        if (clearedHistory.note(uid, chatId, items, { first }) && uid === userId() && store.state.chats.length) drawChatRows();
    }

    // Leaving cleared something ("Clear after leaving"), and the room is no
    // longer open to say so. The newest hundred rows hold the newest cleared one.
    async function noteClearedOnLeaving(chatId) {
        const uid = userId();
        const last = Number(store.state.chats.find(chat => chat.id === chatId)?.last_room_sequence) || 0;
        const page = await api.getChatHistory(uid, chatId, Math.max(0, last - 100)).catch(() => null);
        if (Array.isArray(page?.items)) noteClearedHistory(uid, chatId, page.items);
    }

    // One pass per frame, however many scroll, resize and render callbacks ask.
    let visibleHistoryFrame = 0;
    function scheduleVisibleHistory() {
        if (visibleHistoryFrame) return;
        visibleHistoryFrame = requestAnimationFrame(() => {
            visibleHistoryFrame = 0;
            recordVisibleHistory();
        });
    }

    function recordVisibleHistory() {
        if (!store.state.activeChatId || store.state.loadingRoom || document.hidden || root.closest('.hidden') || chatAccessUnavailable()) return;
        // Only an accepted member's views count: the server refuses anyone
        // else's. The room's details say so; when they did not load (a timeout,
        // opening offline from the cached list) the inbox row does, so a visit
        // without details still reports its views.
        const membership = store.state.detail?.chat ?? store.state.chats.find(chat => chat.id === store.state.activeChatId);
        if (membership?.membership_status !== 'accepted') return;
        ensureHistoryReceipts();
        const bounds = timelineElement.getBoundingClientRect();
        if (bounds.height <= 0) return;
        const messages = new Map(roomRows(store.messages()).map(m => [m.id, m]));
        // Rows run top to bottom: stop measuring at the first one under the screen.
        const limit = Math.min(bounds.bottom, innerHeight);
        const onScreen = [];
        for (const node of timelineElement.querySelectorAll('[data-message-id]')) {
            const box = node.getBoundingClientRect();
            if (box.top >= limit) break;
            if (box.bottom > bounds.top && box.bottom > 0) onScreen.push(node);
        }
        // A block's row shows every photo in it, so seeing it is seeing them all.
        const sequences = onScreen.flatMap(node => messages.get(node.dataset.messageId)?.group_photos || messages.get(node.dataset.messageId) || []).filter(m => m.kind !== 'memento'
            && m.status === 'active' && m.delivery_state === 'sent' && historyVisible(m)).map(m => m.room_sequence);
        if (sequences.length) historyReceipts?.viewed(store.state.activeChatId, sequences);
    }

    async function refreshSharedHistory() {
        const chatId = store.state.activeChatId, uid = userId(), generation = roomGeneration;
        if (!chatId || !uid || store.state.detail?.chat.membership_status !== 'accepted') return;
        const revision = ++sharedHistoryRevision;
        const current = () => revision === sharedHistoryRevision && generation === roomGeneration && chatId === store.state.activeChatId && uid === userId();
        sharedHistoryLoading = true; sharedHistoryError = ''; renderHistorySettings();
        try {
            const messages = store.messages(chatId).filter(m => Number.isSafeInteger(m.room_sequence));
            const capturedIds = new Set(messages.map(m => m.id));
            const max = Math.max(0, ...messages.map(m => m.room_sequence));
            // A room with everything cleared has no message to start from: its newest hundred rows.
            const start = messages.length ? Math.min(...messages.map(m => m.room_sequence)) - 1 : Number(store.state.detail.chat.last_room_sequence || 0) - 100;
            let after = Math.max(0, start), first = true;
            const metadata = new Map();
            let mode;
            do {
                const page = await api.getChatHistory(uid, chatId, after);
                if (Array.isArray(page.items)) noteClearedHistory(uid, chatId, page.items, first);
                first = false;
                if (!current()) return;
                if (!HISTORY_MODES.some(item => item.value === page.mode) || !Array.isArray(page.items)) throw new Error('Invalid chat history response');
                mode = page.mode;
                for (const item of page.items) if (item.room_sequence <= max) metadata.set(item.room_sequence, item);
                const next = page.next_after_sequence;
                if (next == null || next >= max) break;
                if (!Number.isSafeInteger(next) || next <= after) throw new Error('Chat history did not advance');
                after = next;
            } while (true);
            store.state.detail.chat.history_mode = mode;
            store.state.detail.chat.history_loaded = true;
            store.replaceMessages(chatId, store.messages(chatId).map(message => {
                if (message.kind === 'memento' || !capturedIds.has(message.id)) return message;
                const meta = metadata.get(message.room_sequence);
                if (!meta) return { ...message, history_expires_at: null, saved_in_chat: false, saved_by: null };
                if (meta.cleared) return { id: message.id, chat_id: chatId, room_sequence: message.room_sequence,
                    kind: message.kind, status: 'history_cleared', history_cleared_at: new Date().toISOString(), created_at: message.created_at };
                return { ...message, history_expires_at: meta.history_expires_at, saved_in_chat: meta.saved_in_chat, saved_by: meta.saved_by };
            }), store.state.messagePageByChat.get(chatId));
            renderMessages(false, { preservePosition: true });
        } catch (_) {
            if (current()) sharedHistoryError = 'Chat history settings couldn’t be loaded. Try again.';
        } finally {
            if (current()) { sharedHistoryLoading = false; renderHistorySettings(); }
        }
    }

    function renderHistorySettings() {
        const options = $('[data-history-options]');
        if (!options) return;
        const chat = store.state.detail?.chat;
        const disabled = !chat?.history_loaded || !!sharedHistoryError || sharedHistoryLoading || sharedHistorySaving || chat.membership_status !== 'accepted';
        options.innerHTML = HISTORY_MODES.map(mode => `<button type="button" class="chat-history-choice ${chat?.history_mode === mode.value ? 'selected' : ''}" data-history-mode="${mode.value}" aria-pressed="${chat?.history_mode === mode.value}" ${disabled ? 'disabled' : ''}><i>${uiIcon(mode.icon)}</i><span><strong>${mode.title}</strong><small>${mode.subtitle}</small></span><span class="chat-choice-check" aria-hidden="true">${uiIcon(chat?.history_mode === mode.value ? 'checkmark-circle-filled' : 'circle-outline')}</span></button>`).join('');
        $('[data-history-status]').textContent = sharedHistorySaving ? 'Saving…' : sharedHistoryLoading ? 'Loading…' : sharedHistoryError;
        $('[data-retry-history]').hidden = !sharedHistoryError;
    }

    async function changeHistoryMode(mode) {
        const chatId = store.state.activeChatId, uid = userId(), chat = store.state.detail?.chat;
        if (sharedHistorySaving || !chat?.history_loaded || !HISTORY_MODES.some(item => item.value === mode) || chat.history_mode === mode) return;
        // iOS ChatHistoryConfirmation copy.
        const message = {
            after24Hours: 'Unsaved messages clear 24 hours after everyone opens the chat, or after 30 days if someone never does. Saved messages and Mementos stay.',
            afterLeaving: 'Unsaved messages clear once everyone has opened the chat and left, or after 30 days if someone never does. Saved messages and Mementos stay.',
            save: 'Messages stay in this chat.',
        }[mode];
        if (!await confirmSheet({ title: 'Change history for everyone?', message, confirmLabel: 'Change history', destructive: mode !== 'save' })) return;
        if (sharedHistorySaving || chatId !== store.state.activeChatId || store.state.detail?.chat?.history_mode === mode) return;
        sharedHistorySaving = true; sharedHistoryError = ''; renderHistorySettings();
        try {
            await api.setChatHistory(uid, chatId, mode);
            if (chatId !== store.state.activeChatId || uid !== userId()) return;
            await refreshSharedHistory();
            void handleRealtimeEvent({ type: 'chat_history_changed', chat_id: chatId });
        } catch (_) {
            if (chatId === store.state.activeChatId && uid === userId()) {
                await refreshSharedHistory();
                sharedHistoryError = 'The change couldn’t be confirmed. Check the current setting and try again.';
            }
        } finally { sharedHistorySaving = false; renderHistorySettings(); }
    }

    async function toggleSavedMessage(messageId) {
        const chatId = store.state.activeChatId, uid = userId();
        const message = store.messages().find(m => m.id === messageId);
        if (!message || !canSaveMessage(message) || !historyVisible(message)) return;
        const generation = roomGeneration, revision = api.sessionRevision;
        const current = () => uid === userId() && revision === api.sessionRevision && generation === roomGeneration && chatId === store.state.activeChatId;
        const button = $(`[data-save-message="${CSS.escape(messageId)}"]`);
        if (button?.disabled || savingMessages.get(messageId)?.current()) return;
        feedback('light');
        const pending = { saved: !message.saved_in_chat, current };
        savingMessages.set(messageId, pending);
        const source = viewerSave?.id === messageId ? viewerSave : null;
        if (source) {
            $("[data-viewer-save-error]").hidden = true;
            syncViewerSave();
        }
        if (button) button.disabled = true;
        try {
            const updated = await api.saveChatMessage(uid, chatId, messageId, pending.saved);
            if (!current()) return;
            if (updated?.id !== messageId || updated.chat_id !== chatId || typeof updated.saved_in_chat !== "boolean") throw new Error("Invalid save response");
            const latest = store.messages().find(m => m.id === messageId);
            if (!latest || !historyVisible(latest) || !canSaveMessage(latest)) return;
            const { saved_in_chat, saved_by, history_expires_at } = updated;
            // One request saves the whole block; the history read below settles each photo.
            for (const part of groupOf(store.messages(), messageId)) store.updateMessage(chatId, { ...part, saved_in_chat, saved_by, history_expires_at });
            renderMessages(false);
            void refreshSharedHistory();
        } catch (_) {
            if (!current()) return;
            if (!source) showToast?.("Could not change the saved message. Try again.");
            else if (viewerSave?.id === messageId && viewerSave.current()) {
                const error = $("[data-viewer-save-error]");
                error.textContent = pending.saved ? "Couldn't save this in chat. Try again." : "Couldn't unsave this. Try again.";
                error.hidden = false;
            }
        } finally {
            if (savingMessages.get(messageId) === pending) savingMessages.delete(messageId);
            if (button?.isConnected) button.disabled = false;
            if (viewerSave?.id === messageId) syncViewerSave();
        }
    }

    // Chat details (details.js) loads the first time it opens; until then, and
    // while it is closed, there is nothing to redraw.
    let details, detailsOpening = false;
    const detailsDialog = $("[data-chat-settings-dialog]");
    // Details own a history entry while open (app.js trackSheetHistory), above
    // the room's. Back is asynchronous: whatever leaves the room or opens
    // another screen waits for the entry, and a confirmation's above it, to go.
    async function closeDetails() {
        if (!detailsDialog.open) return;
        const settle = async (done) => {
            for (let turn = 0; turn < 5 && !done(); turn++) await new Promise((resolve) => {
                const timer = setTimeout(resolve, 100);
                window.addEventListener("popstate", () => { clearTimeout(timer); resolve(); }, { once: true });
            });
        };
        await settle(() => !history.state?.sheet || history.state.sheet === detailsDialog.id);
        detailsDialog.close();
        await settle(() => !history.state?.sheet);
    }
    const renderSettings = () => details?.render();
    async function openDetails() {
        if (detailsOpening || !titleChat()) return;
        const generation = roomGeneration;
        detailsOpening = true;
        try {
            const module = await import("./details.js");
            await module.prepareDetails();
            if (generation !== roomGeneration || !activation?.isCurrent()) return;
            details ||= module.createChatDetails({
                dialog: detailsDialog, closeDialog: closeDetails, api, store, userId, getConfig, presence, showToast, feedback,
                isGroupChat, friends: () => friendsInstance, friendsEnabled, openProfile, blockInSheet,
                isShown: () => activation?.isCurrent() && !roomScreen.classList.contains("hidden"),
                notificationSaving: () => notificationSaving, canPlan: chat => getConfig()?.plans_enabled && eligibleForPresence(chat),
                appearance: currentChatAppearance, setAppearance: updateChatAppearance,
                afterRender() { applyChatAppearance(); renderPresence(); renderHistorySettings(); },
                updated(chat) {
                    store.upsertChat(chat);
                    if (store.state.detail) store.state.detail.chat = { ...store.state.detail.chat, ...chat };
                    renderRoomHeader(chat);
                },
                reload: () => openChat(store.state.activeChatId, { updateHistory: false, force: true }),
                loadChats: () => loadChats({ quiet: true }), leave: leaveCurrentChat,
            });
            void refreshSharedHistory();
            details.open();
        } catch (error) {
            if (generation === roomGeneration) showToast?.(userMessage(error, "Try again."));
        } finally { detailsOpening = false; }
    }

    let notificationSaving = false;

    async function updateNotificationLevel(level) {
        const chatId = store.state.activeChatId, uid = userId();
        const chat = store.state.detail?.chat;
        if (!chat || notificationSaving || (chat.notification_level || "all") === level) return;
        notificationSaving = true;
        feedback("light");
        const before = chat.notification_level;
        chat.notification_level = level;
        renderSettings();
        try {
            const updated = await api.updateChatNotificationLevel(uid, chatId, level);
            if (uid !== userId() || chatId !== store.state.activeChatId) return;
            store.upsertChat(updated);
            if (store.state.detail) store.state.detail.chat = { ...store.state.detail.chat, ...updated };
        } catch (error) {
            if (store.state.detail?.chat) store.state.detail.chat.notification_level = before;
            // ChatDetailsView.saveNotificationLevel: the details' "Couldn't update chat" alert.
            const { alertSheet } = await import("../ui-dialogs.js");
            void alertSheet({ title: "Couldn't update chat", message: userMessage(error, "Try again.") });
        } finally {
            notificationSaving = false;
            renderSettings();
        }
    }

    // Chat history: Clear unsaved history (for everyone) and Hide chat (this
    // device), each confirmed with ChatHistoryConfirmation's words.
    async function clearUnsavedHistory() {
        const chatId = store.state.activeChatId, uid = userId();
        if (!chatId || sharedHistorySaving) return;
        if (!await confirmSheet({ title: "Clear chat history?", message: "Unsaved messages clear for everyone and can't be restored. Saved messages and Mementos stay.", confirmLabel: "Clear for everyone", destructive: true })) return;
        if (chatId !== store.state.activeChatId || uid !== userId()) return;
        const through = Math.max(Number(store.state.detail?.chat?.last_room_sequence || 0), latestSequence(store.messages(chatId)));
        sharedHistorySaving = true; renderHistorySettings();
        try {
            await api.request(`/users/${encodeURIComponent(uid)}/chats/${encodeURIComponent(chatId)}/history/clear`, { method: "POST", body: JSON.stringify({ through_sequence: through }) });
            if (chatId !== store.state.activeChatId || uid !== userId()) return;
            await refreshSharedHistory();
            void handleRealtimeEvent({ type: "chat_history_changed", chat_id: chatId });
        } catch (_) {
            showToast?.("Couldn't clear history. Try again.");
        } finally { sharedHistorySaving = false; renderHistorySettings(); }
    }

    async function hideCurrentChat() {
        const chatId = store.state.activeChatId, uid = userId();
        if (!chatId) return;
        if (!await confirmSheet({ title: "Hide this chat?", message: "You'll stay in the chat. Search to bring it back.", confirmLabel: "Hide chat", destructive: true })) return;
        if (chatId !== store.state.activeChatId || uid !== userId()) return;
        const through = Math.max(Number(store.state.detail?.chat?.last_room_sequence || 0), latestSequence(store.messages(chatId)));
        if (!hiddenChats.hide(uid, chatId, through)) return void showToast?.("Couldn't hide chat. Try again.");
        await closeDetails();
        if (chatId !== store.state.activeChatId || uid !== userId()) return;
        showChatList({ forgetRoom: true });
        renderChatList();
    }

    const reactions = createChatReactions({
        api, store, userId, haptic: softHaptic, showToast, render: () => renderMessages(false),
        active: () => activation?.isCurrent() && chatsEnabled() && store.state.detail?.chat?.membership_status === "accepted",
    });

    function reactToMessage(messageId, type) {
        const photos = groupOf(store.messages(), messageId);
        reactions.choose(photos.length > 1 ? reactionTarget(photos.map(reactions.display)).id : messageId, type);
    }

    function showMessageReactors(id) {
        const messageId = reactedPhoto(groupOf(store.messages(), id))?.id || id;
        const viewer = userId(), chatId = store.state.activeChatId, generation = roomGeneration, revision = api.sessionRevision;
        const current = () => viewer && viewer === userId() && revision === api.sessionRevision && generation === roomGeneration
            && chatId === store.state.activeChatId && activation?.isCurrent()
            && store.messages().some(message => message.id === messageId && message.status === "active" && historyVisible(message));
        messageReactors.show({ kind: "reactions", viewer, chatId, messageId, current });
    }

    function showMessageReaders(messageId) {
        const viewer = userId(), chatId = store.state.activeChatId, generation = roomGeneration, revision = api.sessionRevision;
        const message = () => store.messages().find(row => row.id === messageId);
        const current = () => {
            const chat = store.state.detail?.chat, row = message();
            return viewer && viewer === userId() && revision === api.sessionRevision && generation === roomGeneration
                && chatId === store.state.activeChatId && activation?.isCurrent() && chatsEnabled()
                && verifiedTitleVisit === generation && chat?.id === chatId && chat.status === "active" && chat.membership_status === "accepted"
                && row?.chat_id === chatId && row.status === "active" && row.delivery_state === "sent" && historyVisible(row)
                && (row.viewer_is_sender || row.sender_user_id === viewer);
        };
        const eligible = id => id !== viewer && store.state.detail?.members?.some(member => member.user_id === id
            && member.status === "accepted" && !member.is_blocked_by_viewer
            && Number(member.last_read_sequence || 0) >= Number(message()?.room_sequence));
        messageReaders.show({ kind: "readers", viewer, chatId, messageId, current, eligible, readers: () => readReceiptMembers(message()) });
    }

    async function unsendMessage(messageId) {
        closeMessageActions();
        if (!await confirmSheet({ title: "Unsend this message?", message: "It will be removed for everyone in this chat.", confirmLabel: "Unsend", destructive: true })) return;
        try {
            const chatId = store.state.activeChatId, photos = groupOf(store.messages(), messageId);
            const updated = await api.unsendChatMessage(userId(), chatId, messageId);
            // The server takes the whole block with any one of its photos.
            for (const photo of photos) if (photo.id !== messageId) store.updateMessage(chatId, { ...photo, kind: "tombstone", status: updated.status, body: null, photo_image_url: null, photo_thumbnail_url: null, preview_hash: null, video_url: null, video_thumbnail_url: null, video_state: null });
            store.updateMessage(chatId, updated);
            renderMessages(false);
        } catch (error) { showToast?.(userMessage(error, "Could not unsend that message.")); }
    }

    async function deleteMessageForMe(messageId) {
        closeMessageActions();
        if (!await confirmSheet({ title: "Delete for you?", message: "This hides the message from your chat. Other people still see it.", confirmLabel: "Delete", destructive: true })) return;
        try {
            await api.deleteChatMessageForMe(userId(), store.state.activeChatId, messageId);
            const gone = new Set(groupOf(store.messages(), messageId).map(photo => photo.id)).add(messageId);
            const remaining = store.messages().filter((message) => !gone.has(message.id));
            store.replaceMessages(store.state.activeChatId, remaining, store.state.messagePageByChat.get(String(store.state.activeChatId)) || {});
            renderMessages(false);
        } catch (error) { showToast?.(userMessage(error, "Could not hide that message.")); }
    }

    async function copyMessage(messageId) {
        const body = store.messages().find((message) => message.id === messageId)?.body;
        if (!body) return;
        try {
            await navigator.clipboard.writeText(body);
            closeMessageActions();
            showToast?.("Message copied");
        } catch {
            showToast?.("Could not copy that message.");
        }
    }

    function closeMessageActions() { messageActions.close(); }

    function scrollMessageWithinTimeline(message, behavior = "auto") {
        const timeline = $(".chat-timeline");
        if (!message || !timeline) return;
        const timelineRect = timeline.getBoundingClientRect();
        const messageRect = message.getBoundingClientRect();
        const delta = messageRect.top + messageRect.height / 2 - (timelineRect.top + timelineRect.height / 2);
        timeline.scrollTo({ top: timeline.scrollTop + delta, behavior });
    }

    // Where the search for each quote's original stands (./quote-jump.js).
    const quoteStates = new Map();
    let quoteJump = null;

    async function openQuote(messageId) {
        const generation = roomGeneration;
        const { createQuoteJumps } = await import("./quote-jump.js").catch(() => ({}));
        if (!createQuoteJumps || generation !== roomGeneration) return;
        quoteJump ||= createQuoteJumps({
            timeline: timelineElement, states: quoteStates,
            scope: () => `${userId()}:${api.sessionRevision}:${roomGeneration}:${store.state.activeChatId}`,
            busy: () => Boolean(historyLoading || store.state.loadingRoom),
            has: id => Boolean(rowFor(store.messages(), id)),
            cursor: () => store.state.messagePageByChat.get(String(store.state.activeChatId))?.next_before_sequence || null,
            fetchOlder: beforeSequence => api.getChatMessages(userId(), store.state.activeChatId, { limit: 50, beforeSequence }),
            denied: () => loadHistory('older'), // Asks again, and clears the room if it is refused again.
            merge(items, next) {
                const chatId = store.state.activeChatId, before = store.messages();
                const merged = new Set(store.mergeMessages(chatId, items, { prepend: true }).map(item => item.id));
                historyHasNewer ||= before.some(item => !merged.has(item.id));
                store.state.messagePageByChat.set(String(chatId), { ...store.state.messagePageByChat.get(String(chatId)), next_before_sequence: next });
                messagesRevision++;
            },
            rowOf(id) {
                const row = rowFor(store.messages(), id);
                const element = () => row && timelineElement.querySelector(`:scope > [data-list-key="${CSS.escape(String(rowKey(row)))}"]`);
                if (row && !element()) renderMessages(false, { focusMessageId: String(row.id) });
                return element();
            },
            settle: () => timelineScroll.restore(timelineScroll.capture()),
            describe(id) {
                const message = store.messages().find(item => String(item.id) === id);
                return message ? `${quoteAuthor(message, userId())}: ${quotePreview(message)}` : "";
            },
            render: () => { if (store.state.activeChatId) renderMessages(false); },
        });
        await quoteJump(messageId);
    }

    function shiftMessageWindow(direction) {
        const items = roomRows(store.messages());
        if (direction === "older") messageWindow.previous(store.state.activeChatId, items);
        else messageWindow.next(store.state.activeChatId, items);
        renderMessages(false, { preservePosition: true });
    }

    function toggleMessageActions(messageId, forceOpen = null) { messageActions.toggle(messageId, forceOpen); }

    function beginReply(messageId) {
        // A reply to a block goes on its first photo.
        const message = groupOf(store.messages(), messageId)[0], id = message?.id;
        const field = $(".chat-composer textarea");
        if (!message || message.status !== "active" || message.delivery_state !== "sent" || message.kind === "system"
            || !historyVisible(message) || field.disabled || field.closest(".hidden")) return;
        feedback('light');
        closeMessageActions();
        store.state.replyToMessageId = id;
        renderReplyDraft();
        field.focus({ preventScroll: true });
    }

    function messageGestures(row) {
        const id = row.dataset.messageId, generation = roomGeneration, revision = api.sessionRevision;
        const uid = userId(), chatId = store.state.activeChatId;
        const message = store.messages().find(m => m.id === id);
        if (!message || message.status !== "active" || message.delivery_state !== "sent" || message.kind === "system") return;
        // The save timer can outlive a visit. A replacement row, account or room
        // must never inherit a gesture from the previous one.
        const current = () => generation === roomGeneration && uid === userId() && revision === api.sessionRevision
            && chatId === store.state.activeChatId && row.isConnected && !document.hidden
            && !row.closest(".hidden,.chat-content-locked,.actions-open") && historyVisible(message);
        const save = canSaveMessage(message) ? () => current() && toggleSavedMessage(id) : null;
        const tap = save && (message.kind === "sticker" || (message.kind === "text" && !row.querySelector("a")));
        return { tap, save, reply: () => current() && beginReply(id), love: () => current() && reactToMessage(id, "love") };
    }

    function handleMessageDoubleClick(event) {
        if (event.target.closest("button, a")) return;
        const row = event.target.closest("[data-message-bubble]")?.closest("[data-message-id]");
        const actions = row && messageGestures(row);
        if (actions && !actions.tap) void actions.love();
    }

    function renderReplyDraft() {
        const draft = $(".chat-reply-draft");
        const message = store.messages().find((item) => item.id === store.state.replyToMessageId);
        draft.classList.toggle("hidden", !message);
        if (!message) return;
        const mine = message.viewer_is_sender || String(message.sender_user_id) === String(userId());
        const name = [message.sender_first_name, message.sender_last_name].filter(Boolean).join(" ").trim() || "Deleted user";
        draft.querySelector("strong").textContent = mine ? "Replying to yourself" : "Replying to " + name;
        const labels = { memento: "Memento", photo: "Photo", video: "Video", audio: "Voice message", sticker: "Sticker", story: "Story" };
        draft.querySelector("span").textContent = message.status !== "active" ? "Message unavailable" :
            labels[message.kind] || message.body?.trim() || "Message unavailable";
    }

    function renderSharedMementoDraft() {
        const draft = $(".chat-memento-draft");
        draft.classList.toggle("hidden", !sharedMementoDraft);
        if (!sharedMementoDraft) {
            draft.querySelector("img").removeAttribute("src");
            draft.querySelector("strong").textContent = "";
            return;
        }
        draft.querySelector("img").src = sharedMementoDraft.imageURL;
        draft.querySelector("img").alt = `${sharedMementoDraft.owner}'s Memento`;
        draft.querySelector("strong").textContent = `Sharing ${sharedMementoDraft.owner}'s Memento`;
    }

    function clearSharedMementoDraft() {
        sharedMementoDraft = null;
        renderSharedMementoDraft();
    }

    function handleTypingInput() {
        if (!$(".chat-composer textarea").value.trim()) return stopTyping();
        if (!typingSent && store.state.activeChatId) {
            typingSent = String(store.state.activeChatId);
            void api.setChatTyping(userId(), typingSent, true).catch(() => null);
        }
        clearTimeout(typingTimer);
        typingTimer = setTimeout(stopTyping, 1800);
    }

    function stopTyping() {
        clearTimeout(typingTimer);
        typingTimer = null;
        if (typingSent && userId()) void api.setChatTyping(userId(), typingSent, false).catch(() => null);
        typingSent = false;
    }

    // Hints about other chats update only that row (one GET), coalesced per
    // chat. Unknown chats, reconnects and bursts fall back to one list reload.
    function scheduleListRefresh(delay = 400, reconcile = false) {
        reconcileScheduled ||= reconcile;
        clearTimeout(listRefreshTimer);
        listRefreshTimer = setTimeout(() => {
            listRefreshTimer = null;
            const repair = reconcileScheduled;
            reconcileScheduled = false;
            void loadChats({ quiet: true, reconcile: repair });
        }, delay);
    }

    function scheduleChatRowRefresh(chatId, delay = 300) {
        if (!chatId) return;
        if (!store.state.chats.some(chat => chat.id === chatId)) {
            // The unknown room can belong to the in-flight page. Its snapshot
            // predates the hint, so retry that offset if it is still visible.
            if (pages.pending) pages.dirty = true;
            return scheduleListRefresh();
        }
        if (chatRefreshTimers.size >= 8) return scheduleListRefresh();
        clearTimeout(chatRefreshTimers.get(chatId));
        chatRefreshTimers.set(chatId, setTimeout(() => {
            chatRefreshTimers.delete(chatId);
            void refreshChatRow(chatId);
        }, delay));
    }

    async function refreshChatRow(chatId) {
        const uid = userId(), revision = api.sessionRevision, visit = roomGeneration;
        const stillInRoom = () => uid === userId() && revision === api.sessionRevision && visit === roomGeneration
            && chatId === store.state.activeChatId;
        const revokeTitle = () => {
            if (!stillInRoom()) return;
            verifiedTitleVisit = null;
            roomCall?.clear();
            messageReaders.close();
            updateTitleHint(titleChat());
        };
        if (!uid) return;
        try {
            const detail = await api.getChat(uid, chatId);
            if (uid !== userId() || api.sessionRevision !== revision || detail?.chat?.id !== chatId) return;
            if (!['accepted', 'invited'].includes(detail.chat.membership_status || 'accepted')) {
                revokeTitle();
                removeChatRow(chatId);
                return scheduleListRefresh(0);
            }
            store.upsertChat(detail.chat);
            if (stillInRoom() && store.state.detail) {
                const wasRestricted = requestBlocksMedia();
                const previouslyVerified = verifiedTitleVisit === visit && store.state.detail.chat?.membership_status === "accepted";
                store.state.detail = { ...store.state.detail, ...detail };
                verifiedTitleVisit = visit;
                // Row refreshes also run after every send. Only rediscover
                // after a change in access, not on every message.
                if (!previouslyVerified || wasRestricted) void showRoomCall(detail);
                else roomCall?.paint();
                messageReaders.sync();
                updateTitleHint(detail.chat);
                if (wasRestricted || requestBlocksMedia()) {
                    renderFriendshipState();
                    renderDailyRow();
                }
            }
            renderChatList();
            if (store.state.activeChatId) renderMementoToolbar();
        } catch (error) {
            if (uid !== userId() || api.sessionRevision !== revision) return;
            if ([401, 403, 404].includes(error?.status)) revokeTitle();
            if ([403, 404].includes(error?.status)) removeChatRow(chatId);
            scheduleListRefresh();
        }
    }

    async function handleRealtimeEvent(event) {
        if (event.type === 'presence_snapshot' || event.for_you_chat_id) return;
        store.state.lastEventId = event.id || store.state.lastEventId;
        // A (re)connection or server resync without a room means events may have
        // been missed while the stream was closed: repair the open room and the list.
        if (!event.chat_id && ['ready', 'resync'].includes(event.type)) {
            if (pages.pending) pages.dirty = true;
            if (event.type === "resync" || pages.pending || pages.offset > CHAT_PAGE_SIZE || Date.now() - lastListLoad > 5_000) {
                scheduleListRefresh(0, true);
            }
            if (store.state.activeChatId) void handleRealtimeEvent({ ...event, type: 'resync', chat_id: store.state.activeChatId });
            void retryPendingMessages(null);
            return;
        }
        const chatId = String(event.chat_id || "");
        if (event.type === 'chat_history_changed' && chatId === store.state.activeChatId) void refreshSharedHistory();
        const callHistoryChanged = ['call_started', 'call_updated', 'call_answered', 'call_declined', 'call_ended', 'call_history_changed'].includes(event.type);
        if (callHistoryChanged || event.type === "resync") {
            if (chatId && chatId === store.state.activeChatId) void roomCall?.refresh();
            else roomCall?.paint();
        }
        if (["typing_started", "typing_stopped"].includes(event.type)) {
            if (!chatId || String(event.actor_user_id) === String(userId())) return;
            noteTyping(chatId, String(event.actor_user_id), event.type === "typing_started");
            return;
        }
        if (chatId && chatId === store.state.activeChatId && event.type === "message_reaction_changed") {
            // A repair under way may have read the room just before it.
            if (realtimeRefreshing) lateReactions.add(String(event.message_id));
            else void refreshReactions(chatId, String(event.message_id));
        }
        if (chatId && chatId === store.state.activeChatId && ["read_advanced", "message_media_viewed"].includes(event.type)
            && String(event.actor_user_id) !== String(userId())) void refreshMessageStatus(event, chatId);
        if (chatId && chatId === store.state.activeChatId && (callHistoryChanged || ["message_created", "message_updated", "message_deleted", "memento_created", "chat_history_changed", "resync", "ready"].includes(event.type))) {
            // One active repair and one coalesced hint, never a growing SSE queue.
            if (realtimeRefreshing) {
                pendingRealtimeEvent = { ...event, type: 'resync' };
                return;
            }
            realtimeRefreshing = true;
            const generation = roomGeneration;
            const revision = messagesRevision;
            const latest = latestSequence(store.messages(chatId));
            const position = timelineScroll.capture();
            const away = historyHasNewer || messageWindow.range(chatId, roomRows(store.messages())).hiddenAfter > 0 || !position.bottom;
            const anchor = away ? position.anchors.map(item => rowFor(store.messages(), item.key)).find(Boolean) : null;
            const needsFullResync = !!anchor || callHistoryChanged || ["resync", "ready", "message_updated", "message_deleted", "chat_history_changed"].includes(event.type);
            try {
                const response = await api.getChatMessages(userId(), chatId, { limit: 100, afterSequence: anchor ? Math.max(0, Math.floor(anchor.room_sequence) - 1) : needsFullResync ? null : latest });
                if (generation !== roomGeneration || chatId !== store.state.activeChatId) return;
                const current = timelineScroll.capture();
                if (revision !== messagesRevision || (anchor && current.anchors[0]?.key !== position.anchors[0]?.key) || (!away && !current.bottom)) {
                    pendingRealtimeEvent = { ...event, type: 'resync' };
                    return;
                }
                if (needsFullResync) {
                    // Replace, never merge a safety repair: hidden/deleted content
                    // outside the authoritative response must not survive reconnect.
                    // The viewer's own unsent messages were never in it.
                    store.replaceMessages(chatId, withUnsent(response.items || [], store.messages(chatId), userId()), response);
                    historyHasNewer = !!anchor && ((response.items || []).length >= 100 || latest > latestSequence(store.messages()));
                    if (anchor) store.state.messagePageByChat.set(chatId, { next_before_sequence: store.messages()[0]?.room_sequence > 1 ? store.messages()[0].room_sequence : null });
                } else {
                    const oldest = store.messages()[0]?.id;
                    store.mergeMessages(chatId, response.items || []);
                    if (oldest && !store.messages().some(item => item.id === oldest)) store.state.messagePageByChat.set(chatId, { next_before_sequence: store.messages()[0]?.room_sequence });
                    historyHasNewer = (response.items || []).length >= 100;
                }
                messagesRevision++;
                renderMessages(!away && !historyHasNewer);
                if (!away) await markRoomRead();
                if (event.type === 'memento_created' || event.type === 'resync') {
                    const row = dailyLedgerEnabled() ? await api.getChatDailyRow(userId(), chatId) : null;
                    if (generation !== roomGeneration || chatId !== store.state.activeChatId) return;
                    const previous = store.state.dailyRow;
                    store.state.dailyRow = row;
                    rememberDailyRow(row);
                    if (!store.state.displayedDailyRow || store.state.displayedDailyRow.ledger_date === localLedgerDate()) store.state.displayedDailyRow = row;
                    renderDailyRow();
                    renderMessages(false);
                    offerSchoolPost(previous);
                }
            } catch (error) {
                if (generation === roomGeneration && chatId === store.state.activeChatId && [401, 403, 404].includes(error.status)) {
                    messagesRevision++;
                    store.replaceMessages(chatId, []);
                    if (dailyLedgerEnabled()) store.state.dailyRow = null;
                    renderMessages(false);
                }
            } finally {
                realtimeRefreshing = false;
                const pending = pendingRealtimeEvent;
                pendingRealtimeEvent = null;
                const late = [...lateReactions];
                lateReactions.clear();
                if (pending?.chat_id === store.state.activeChatId) void handleRealtimeEvent(pending);
                else for (const id of late) void refreshReactions(store.state.activeChatId, id);
            }
        }
        if (chatId) scheduleChatRowRefresh(chatId);
        else if (!event.type?.startsWith('call_')) scheduleListRefresh();
    }

    // Someone reacted: that message alone is read again, and only if it is
    // loaded, so the rest of the room and the reading place stay as they are.
    async function refreshReactions(chatId, messageId) {
        const viewer = userId(), generation = roomGeneration, revision = api.sessionRevision;
        const running = reactionReads.get(messageId);
        if (running?.generation === generation) { running.again = true; return; }
        const row = () => viewer === userId() && revision === api.sessionRevision && generation === roomGeneration
            ? store.messages(chatId).find(item => item.id === messageId) : null;
        const read = { generation, again: true };
        reactionReads.set(messageId, read);
        try {
            while (read.again && row()) {
                read.again = false;
                const latest = await readMediaMessage(chatId, row());
                if (!row() || latest?.status !== "active") return;
                store.updateMessage(chatId, withServerReactions(row(), latest));
                renderMessages(false);
            }
        } catch (_) { /* The next reaction or repair shows it. */ }
        finally { if (reactionReads.get(messageId) === read) reactionReads.delete(messageId); }
    }

    // Someone read the room or opened view-once media: only the status line changes.
    async function refreshMessageStatus(event, chatId) {
        if (event.type === "read_advanced") {
            const member = store.state.detail?.members?.find(item => String(item.user_id) === String(event.actor_user_id));
            const through = Number(event.read_through_sequence || 0);
            if (!member || through <= Number(member.last_read_sequence || 0)) return;
            member.last_read_sequence = through;
            return renderMessages(false);
        }
        const viewer = userId(), generation = roomGeneration, revision = api.sessionRevision;
        const message = () => store.messages(chatId).find(item => item.id === String(event.message_id));
        if (!message()?.view_once || !message().viewer_is_sender) return;
        const receipts = await api.getChatViewOnceReceipts(viewer, chatId, event.message_id).catch(() => null);
        if (viewer !== userId() || revision !== api.sessionRevision || generation !== roomGeneration || !message()) return;
        store.updateMessage(chatId, receipts?.message_id === message().id && Array.isArray(receipts.members)
            ? withViewOnceReceipts(message(), receipts) : { ...message(), view_once_consumed: true });
        renderMessages(false);
    }

    function setRoomHistory(chatId, { replaceReview = false } = {}) {
        const url = new URL(location.href);
        url.searchParams.set("tab", "chats");
        url.searchParams.set("chat", chatId);
        url.searchParams.delete("message");
        url.searchParams.delete("call");
        url.searchParams.delete("answer");
        const state = { validApp: true, panel: "chats", chatId };
        const path = url.pathname + url.search;
        if (replaceReview && history.state?.friendReview) history.replaceState({ ...state, fromFriends: true }, "", path);
        else history.pushState(state, "", path);
    }

    function focusDeepLinkedMessage(chatId) {
        const params = new URLSearchParams(location.search);
        if (String(params.get("chat") || "") !== String(chatId)) return;
        const messageId = rowFor(store.messages(), params.get("message"))?.id;
        if (!messageId) return;
        renderMessages(false, { focusMessageId: messageId });
        const message = $(`[data-message-id="${CSS.escape(messageId)}"]`);
        if (!message) return;
        message.classList.add("deep-linked");
        requestAnimationFrame(() => scrollMessageWithinTimeline(message));
    }

    // Every way out of a room (back button, browser Back, tab switch, account
    // change) runs this, so typing, receipts and timers always stop.
    function leaveRoom() {
        pauseRoomAudio();
        cancelTimelineGestures?.();
        reactions.reset();
        schoolOffer?.abort();
        closeGroupFriends();
        const chatId = store.state.activeChatId;
        detailsDialog.close();
        closeRowMenus();
        closePhoneNumberWarning();
        closeMessageActions();
        messageReactors.close();
        messageReaders.close();
        void historyReceipts?.leave(chatId);
        viewOnceSessionByMessage.clear(); viewOnceStates.clear();
        closeMediaViewer();
        stopTyping();
        clearSharedMementoDraft();
        if (voiceMode) resetChatMediaComposer();
        photoPaste.clear();
        photoGroups?.clear();
        roomGeneration += 1;
        historyLoading = null;
        pendingRealtimeEvent = null;
        timelineScroll.reset();
        roomCall?.clear();
        store.state.activeChatId = null;
        store.state.detail = null;
        store.state.dailyRow = null;
        store.state.displayedDailyRow = null;
        store.state.dailyRowsByDate.clear();
        store.state.typingUserIds.clear();
        openDraft(null);
        $(".chat-typing").classList.add("hidden");
        clearTimeout(historySweepTimer); historySweepTimer = null;
        $('[data-memento-gallery-dialog]').close();
        $('[data-sticker-library-dialog]').close();
        reportActiveChat();
        return chatId;
    }

    // The Back button and the interactive edge swipe share this path.
    function backFromRoom() {
        if (invitation?.fromFriends && history.state?.friendReview) {
            clearInvitation();
            return history.back();
        }
        if (invitation?.overFriends) return void backToFriends();
        if (requestsFromRequests && invitation) {
            requestsFromRequests = false;
            invitation = null;
            renderInvitation();
            if (history.state?.chatId != null) history.back();
            showScreen("requests");
            return void requestsView?.render();
        }
        if (inviteMode && store.state.activeChatId) {
            inviteMode = false;
            return showScreen("room");
        }
        return showChatList();
    }

    function showChatList({ forgetRoom = false } = {}) {
        if (detailsDialog.open) {
            const leaving = store.state.activeChatId;
            return void closeDetails().then(() => { if (leaving === store.state.activeChatId) showChatList({ forgetRoom }); });
        }
        // Only this view pushes entries with a chatId: pop that entry instead of
        // stacking a second list entry on top of it.
        // The confirmation may still own the top entry when its close
        // promise resolves. Traverse it together with the room.
        const popConfirmation = forgetRoom && history.state?.sheet;
        const popRoomEntry = history.state?.validApp === true && history.state.chatId != null && String(history.state.chatId) === String(store.state.activeChatId);
        const chatId = leaveRoom();
        showScreen("list");
        // Back is asynchronous. Reload or Forward must not reopen a hidden
        // room from the old URL and immediately reverse the privacy action.
        if (!popRoomEntry || forgetRoom) {
            const url = new URL(location.href);
            url.searchParams.set("tab", "chats");
            url.searchParams.delete("chat");
            url.searchParams.delete("message");
            url.searchParams.delete("call");
            history.replaceState({ validApp: true, panel: "chats" }, "", `${url.pathname}${url.search}`);
            // The strip only reads once the room has left the URL (listVisible).
            social?.refreshDiscovery();
        }
        if (popRoomEntry) history.go(popConfirmation ? -2 : -1);
        if (chatId) scheduleChatRowRefresh(chatId, 0);
        else void loadChats({ quiet: true });
    }

    async function openPlanInvite(inviteToken, visit) {
        const room = store.state.activeChatId;
        const isCurrent = () => visit && visit === activation && visit.isCurrent() &&
            store.state.activeChatId === room && getConfig()?.plans_enabled === true;
        await syncSocial();
        if (!isCurrent()) return;
        if (!social) return showToast("Couldn’t load. Try again.");
        return social.openPlans({ inviteToken, isCurrent });
    }

    async function handleClick(event) {
        const link = event.target.closest(".chat-bubble a[href]");
        if (link && !event.defaultPrevented && !event.metaKey && !event.ctrlKey && !event.shiftKey &&
            !event.altKey && event.button === 0 && activation) {
            const token = getConfig()?.plans_enabled && planTokenFromURL(link.href);
            if (token) {
                event.preventDefault();
                closeMessageActions();
                softHaptic();
                return openPlanInvite(token, activation);
            }
            if (linkHandler?.(event, link)) return;
        }
        let target = event.target.closest("button, a[data-open-chat], [data-view-memento]");
        // A finger over a message's hidden menu button tapped the message (message-lift.js).
        if (event.pointerType === "touch" && target?.matches("[data-message-menu]")) target = null;
        if (!target) {
            if (!event.target.closest(".chat-message-actions")) closeMessageActions();
            // A failed message's own bubble retries it, not just the line under it.
            const failed = !event.target.closest("a") && event.target.closest(".chat-message.failed [data-message-bubble]")?.parentElement.querySelector("[data-retry-message]");
            if (failed) { softHaptic?.(); await sendMessage(null, failed.dataset.retryMessage); }
            return;
        }
        if (!target.matches("[data-message-menu]")) closeMessageActions();
        if (target.matches("[data-more-chats]")) return loadMoreChats();
        if (target.matches("[data-new-chat]")) return openCreateChat();
        if (target.matches("[data-create-back]")) return creationBack();
        if (target.matches("[data-chat-list]")) return backFromRoom();
        if (target.matches("[data-new-group]")) return enterGroupMode();
        if (target.matches("[data-make-group]") && canMakeGroup()) return enterGroupMode();
        if (target.dataset.createFriend) return creation?.friendActions?.act(target.dataset.personId, target.dataset.createFriend);
        if (target.dataset.pickPerson) return togglePerson(target.dataset.pickPerson);
        if (target.dataset.pickGroup) return toggleGroup(target.dataset.pickGroup);
        if (target.matches("[data-create-start]")) return startCreation();
        if (target.matches("[data-create-results]") && creation?.results) {
            creation.expanded = !creation.expanded;
            renderCreationBar();
            $("[data-create-results]")?.focus({ preventScroll: true });
            return;
        }
        if (target.matches("[data-create-results-done]") && creation?.results) return creationBack();
        if (target.matches("[data-create-send]")) return sendCreationSeparately();
        if (target.matches("[data-create-reload]")) return openCreateChat({ addToCurrent: inviteMode });
        if (target.matches("[data-create-more]") && currentCreation(creation)) {
            creation.limit += 50;
            return renderCreationPeople();
        }
        if (target.dataset.sayHi) return sendSayHi(target.dataset.sayHi);
        if (target.dataset.openSayHi) {
            const chat = sayHi.chat(target.dataset.openSayHi);
            const current = chat && (store.state.chats.find(item => item.id === String(chat.id)) || chat);
            return current ? openChat(String(current.id)) : undefined;
        }
        if (target.matches("[data-dismiss-say-hi]")) return sayHi.dismiss();
        if (target.matches("[data-search-all]")) return searchChats();
        if (target.matches("[data-search-more]")) return moreSearchResults(target);
        if (target.matches("[data-wave-back]")) return acceptInvitation({ wave: true });
        if (target.matches("[data-invite-open]")) return acceptInvitation();
        if (target.matches("[data-invite-accept]")) return invitationReview?.accept();
        if (target.matches("[data-invite-decline]")) return declineInvitation();
        if (target.matches("[data-invite-more]")) {
            const current = invitation;
            return loadInvitationReview().then((review) => invitation === current && review.more(), () => null);
        }
        if (target.matches("[data-invite-retry-people]")) return loadInvitationPeople();
        if (target.matches("[data-open-requests]")) return openRequests();
        if (target.matches("[data-requests-back]")) return closeRequests();
        // ChatInboxListRow's "More actions" accessibility action: keyboard users reach the menu here.
        if (target.dataset.rowMore) return openRowMenu(target.dataset.rowMore);
        if (target.matches("[data-remind-invite]")) return remindInvite();
        if (target.dataset.searchChat) return openSearchResult(target.dataset.searchChat, target.dataset.searchMessage || null);
        // Call back starts the call from the inbox, without opening the room.
        if (target.dataset.returnMissedCall) {
            const chat = store.state.chats.find(item => item.id === target.dataset.returnMissedCall);
            if (!chat) return;
            feedback('medium');
            const callId = chat.unacknowledged_missed_call_id;
            // Web calls are voice calls.
            const mediaType = 'audio';
            store.upsertChat({ ...chat, unacknowledged_missed_call_id: null });
            renderChatList();
            if (callId && api.acknowledgeMissedCall) void api.acknowledgeMissedCall(userId(), callId).catch(() => null);
            return calls.start(mediaType, chat);
        }
        // View N opens the snap full screen over the inbox.
        if (target.dataset.pendingMedia) return viewPendingFromInbox(target.dataset.pendingMedia);
        if (target.dataset.openChat) {
            if (target.tagName === 'A') {
                if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
                event.preventDefault();
            }
            return openChat(target.dataset.openChat);
        }
        if (target.matches("[data-history-direction]")) return advanceHistory(target.dataset.historyDirection, { retry: true });
        if (target.matches("[data-jump-latest]")) return jumpToLatest();
        if (target.dataset.startCall) return requestRoomCall(target.dataset.startCall);
        if (target.matches('[data-open-memento-gallery]')) return openMementoGallery();
        if (target.matches('[data-open-stickers]')) return openStickerLibrary();
        if (target.matches('[data-close-stickers]')) return $('[data-sticker-library-dialog]').close();
        if (target.matches('[data-edit-stickers]')) {
            const editing = $('[data-sticker-library-dialog]').classList.toggle('is-editing');
            target.textContent = editing ? 'Done' : 'Edit';
            target.setAttribute('aria-pressed', String(editing));
            return;
        }
        if (target.matches("[data-open-memento]")) return openMementoComposer({ showExisting: target.hasAttribute("data-show-mementos") });
        if (target.matches("[data-open-chat-media]")) return openChatMediaComposer();
        if (target.dataset.cameraMode) return switchCameraMode(target.dataset.cameraMode);
        if (target.matches("[data-send-to-chip]")) return void sendToMore();
        if (target.matches("[data-close-chat-media]")) { if (!chatMediaPublishing) $('[data-chat-media-dialog]').close(); return; }
        if (target.matches("[data-make-sticker]")) { $('[data-save-sticker]').textContent = photoStickerMode || stickerReactionFor ? 'Save and add' : 'Save and send'; return $(".chat-sticker-file-input").click(); }
        if (target.matches('[data-retry-stickers]')) return loadStickerLibrary();
        if (target.matches("[data-voice-play], [data-voice-toggle]")) return loadRoomTools().then((tools) => tools?.voice.toggle(target));
        if (target.matches("[data-voice-speed]")) return loadRoomTools().then((tools) => tools?.voice.cycleSpeed(target));
        if (target.matches("[data-record-voice]")) return void toggleVoiceRecording();
        if (target.matches('[data-record-again]')) return void toggleVoiceRecording();
        if (target.matches('[data-stop-voice]')) return stopVoiceRecorder();
        if (target.matches('[data-cancel-voice]')) return resetChatMediaComposer();
        if (target.matches('[data-send-voice]')) return publishChatMedia(event);
        if (target.matches('[data-photo-text]')) {
            if (!chatMediaPublishing) reviewEditor?.beginCaption(undefined, { viaKeyboard: event.detail === 0 });
            return;
        }
        if (target.matches('[data-photo-sound]')) return void editChatSound();
        if (target.matches('[data-photo-stickers]')) { if (!chatMediaPublishing) return openStickerLibrary({ photo: true }); return; }
        if (target.matches('[data-photo-cutout]')) {
            if (chatMediaPublishing || selectedChatMedia?.kind !== 'photo') return;
            photoStickerMode = true;
            stickerReactionFor = null;
            $('[data-save-sticker]').textContent = 'Save and add';
            return selectedPhotoSourceFile().then(openStickerMaker).catch(error => { $('.chat-media-status').textContent = userMessage(error, "That photo could not be cut out."); });
        }
        if (target.matches("[data-close-memento]")) return $("[data-memento-dialog]").close();
        if (target.matches("[data-save-chat-media]")) return saveChatMedia();
        if (target.matches("[data-save-memento]")) return saveMemento();
        if (target.matches("[data-memento-more]")) return void sendMementoToMore();
        if (target.matches("[data-delete-voice]")) return resetChatMediaComposer();
        if (target.matches("[data-swap-memento-capture]")) return swapSelectedMementoViews();
        if (target.dataset.viewMemento) return viewMemento(target.dataset.viewMemento, target.dataset.mementoOwner, target.dataset.mementoEntry || null, target.dataset.mementoSwapped || null, target.closest("[data-message-id]")?.dataset.messageId);
        if (target.dataset.openChatMediaMessage) return openPersistentChatMedia(target.dataset.openChatMediaMessage);
        if (target.dataset.sendSticker) {
            if (stickerReactionFor) return reactWithSticker(target.dataset.sendSticker, target.querySelector('img')?.src);
            if (!photoStickerMode) return sendSticker(target.dataset.sendSticker);
            const url = target.querySelector('img')?.src;
            if (url) {
                feedback('medium');
                target.disabled = true;
                return photoStickers.add(url).then(() => $('[data-sticker-library-dialog]').close())
                    .catch(error => { $('.chat-sticker-status').textContent = userMessage(error, "Could not add that sticker."); }).finally(() => { target.disabled = false; });
            }
            return;
        }
        if (target.dataset.deleteSticker) return deleteSticker(target.dataset.deleteSticker);
        if (target.dataset.openViewOnce) return openViewOnceMessage(target.dataset.openViewOnce, { accessible: event.detail === 0 });
        if (target.dataset.historyMode) return changeHistoryMode(target.dataset.historyMode);
        if (target.matches('[data-retry-history]')) return refreshSharedHistory();
        if (target.matches("[data-viewer-save]")) {
            if (!viewerSave?.ready || target.disabled) return;
            syncViewerSave();
            if (!viewerSave) return;
            softHaptic?.();
            return toggleSavedMessage(viewerSave.id);
        }
        if (target.matches("[data-viewer-phone]")) return saveViewedToPhone();
        if (target.dataset.saveMessage) return toggleSavedMessage(target.dataset.saveMessage);
        if (target.matches('[data-pause-ephemeral]')) return setEphemeralPaused(!ephemeralPaused);
        if (target.matches("[data-share-viewed-memento]")) return shareViewedMemento();
        if (target.matches("[data-swap-viewed-memento]")) return viewedMementoSide?.swap();
        if (target.matches("[data-retry-viewed-memento]")) return viewedMementoSide?.retry();
        if (target.matches("[data-reply-viewed-media]")) return replyToViewedMedia();
        if (target.matches("[data-react-viewed-media]")) return reactToViewedMedia();
        if (target.matches("[data-close-media]")) return closeMediaViewer();
        if (target.matches("[data-room-title], [data-chat-settings]")) {
            const person = target.hasAttribute("data-room-title") && titlePeer(titleChat());
            if (person) return openRoomPeer(person);
            return openDetails();
        }
        if (target.dataset.chatAppearanceColor) return updateChatAppearance({ color: target.dataset.chatAppearanceColor });
        if (target.dataset.chatPlanAction) return openChatPlan(target);
        if (target.matches("[data-chat-plan-tip]")) { explainedIn = null; return renderMessages(false, { preservePosition: true }); }
        if (target.dataset.planRecap) return openPlanRecap(target);
        if (target.dataset.openPlan) {
            await syncSocial();
            const id = target.dataset.openPlan;
            if (target.isConnected) return social?.openPlans({ planId: id });
            return;
        }
        if (target.matches("[data-chat-plan]")) {
            await closeDetails();
            return social?.openPlans({ chatId: store.state.activeChatId });
        }
        if (target.matches("[data-close-settings]")) return closeDetails();
        if (target.matches("[data-add-current-chat]")) {
            await closeDetails();
            return openCreateChat({ addToCurrent: true });
        }
        if (target.matches("[data-cancel-reply]")) { store.state.replyToMessageId = null; return renderReplyDraft(); }
        if (target.matches("[data-remove-memento-draft]")) return clearSharedMementoDraft();
        if (target.dataset.messageMenu) return toggleMessageActions(target.dataset.messageMenu);
        if (target.dataset.replyMessage) return beginReply(target.dataset.replyMessage);
        if (target.dataset.reactMessage) return reactToMessage(target.dataset.reactMessage, target.dataset.reactionSticker ? stickerReactions.sticker(target.dataset.reactionSticker) : target.dataset.reaction);
        if (target.dataset.moreReactions) { closeMessageActions(); return openStickerLibrary({ reactTo: target.dataset.moreReactions }); }
        if (target.dataset.viewReactions) return showMessageReactors(target.dataset.viewReactions);
        if (target.dataset.viewReaders) return showMessageReaders(target.dataset.viewReaders);
        if (target.dataset.copyMessage) return copyMessage(target.dataset.copyMessage);
        if (target.dataset.deleteMessage) return deleteMessageForMe(target.dataset.deleteMessage);
        if (target.dataset.unsendMessage) return unsendMessage(target.dataset.unsendMessage);
        if (target.dataset.retryMessage) return sendMessage(null, target.dataset.retryMessage);
        if (target.dataset.discardMessage) return discardFailedMessage(target.dataset.discardMessage);
        if (target.dataset.retryMedia) return retryPendingMedia(target.dataset.retryMedia);
        if (target.dataset.retryPhotoGroup) return photoGroups?.retry(target.dataset.retryPhotoGroup);
        if (target.dataset.discardPhotoGroup || target.dataset.discardPending) feedback('medium');
        if (target.dataset.discardPhotoGroup) return photoGroups?.discard(target.dataset.discardPhotoGroup);
        if (target.dataset.discardPending) return discardPendingMedia(store.state.activeChatId, target.dataset.discardPending);
        if (target.dataset.scrollMessage) return openQuote(target.dataset.scrollMessage);
        if (target.matches("[data-report-current-chat]")) return reportCurrentChat();
        if (target.dataset.notificationLevel) return updateNotificationLevel(target.dataset.notificationLevel);
        if (target.matches("[data-clear-history]")) return clearUnsavedHistory();
        if (target.matches("[data-hide-chat]")) return hideCurrentChat();
        if (target.matches("[data-follow-back-after-end]")) return followBackAfterEnd();
        if (target.matches("[data-leave-current-chat]")) {
            const group = isGroupChat(store.state.detail?.chat);
            if (!await confirmSheet(group ? {
                title: "Leave this group?", card: true,
                message: "It leaves your Chats and you stop getting its messages. Everyone else stays in it.",
                confirmLabel: "Leave Group", destructive: true,
            } : {
                title: "Leave & delete this chat?", card: true,
                message: "This removes the chat from your Chats. Other people keep their copy.",
                confirmLabel: "Leave & Delete", destructive: true,
            })) return;
            return leaveCurrentChat();
        }
    }

    async function leaveCurrentChat() {
        const chatId = store.state.activeChatId;
        if (!chatId) return;
        presence?.invalidate();
        // The exit receipts go while this account is still a member; after
        // leaving, the server refuses them. Never wait long for them.
        await Promise.race([Promise.resolve(historyReceipts?.leave(chatId)).catch(() => null), new Promise(resolve => setTimeout(resolve, 3_000))]);
        await api.leaveChat(userId(), chatId).then(async () => {
            // Nothing more is recorded or sent for a room this account has left.
            historyReceipts?.forget(chatId);
            presence?.invalidate();
            await closeDetails();
            await loadChats({ quiet: true });
            if (store.state.activeChatId === chatId) showChatList();
        }).catch((error) => showToast?.(userMessage(error, "Could not leave this chat.")));
    }

    async function reportCurrentChat() {
        const chatId = store.state.activeChatId;
        const chat = store.state.detail?.chat;
        if (!chatId || reportingChat) return;
        reportingChat = true;
        try {
            const tools = await loadRoomTools();
            if (!tools) return void showToast?.(SAFETY_FLOWS_UNAVAILABLE);
            await tools.reportChatFlow({
                chatName: chat?.display_name || "this chat",
                isGroup: isGroupChat(chat),
                api, viewerId: userId(), photosEnabled: getConfig()?.enable_report_photos === true,
                submit: async (reason, extra) => chatId === store.state.activeChatId && api.reportChat(userId(), chatId, reason, extra),
                leave: () => chatId === store.state.activeChatId && leaveCurrentChat(),
                showToast, haptic: feedback,
            });
        } finally {
            reportingChat = false;
        }
    }

    return { activate, refresh, openChat, openDirect, prepareFriendReview, store, deliverWave, openCaptureFlow,
        unsent: { textState: unsentText, chatName: unsentChatName, retry: retryUnsent }, beforeSessionEnd: async () => {
        waveLogin = null;
        resetChatPages();
        closeCreation();
        resetSearch();
        clearInvitation();
        closeGroupFriends();
        activation = null;
        resetSocial();
        closeRowMenus();
        closeDraft();
        stopTyping();
        if (store.state.activeChatId) leaveRoom();
        drafts.clear();
        realtime.stop();
        activation = null;
        reactions.reset(); closeMessageActions(); await historyReceipts?.close(); historyReceipts = null; receiptUser = null; closeMediaViewer(); roomGeneration++; historyLoading = null; pendingRealtimeEvent = null; timelineScroll.reset(); mementoCamera?.close(); resetChatMediaComposer(); $('[data-chat-media-dialog]').close();
        reportActiveChat();
        return calls.beforeSessionEnd();
    } };
}
