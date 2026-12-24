// Ask Me Received / Sent on the Feed Inbox's "Ask Me" filter, the Sent
// details, Ask Me paging, and Settings > Blocked's Hidden askers, at parity
// with the iOS app (AskClassmatesEntry, AnonymousQuestionInboxSection,
// AskSentItem, FeedCoordinator, HiddenAskersSection). The received question
// detail and its reply flow stay in app.js.
//
// The inbox itself (questions, answers, sent) is one object that app.js keeps
// in state.anonymousInbox: this module fetches it (one request per inbox
// load, `include_sent=true`), pages it, and draws the Sent rows from it.
// Switching Received / Sent is a client-side filter and makes no request.

import { createFeatureRequest } from "../feature-request.js";
import { alertSheet, confirmSheet } from "../ui-dialogs.js";
import { userMessage } from "../user-message.js";
import { loadHiddenAskers, loadInbox, loadInboxPage, loadReply, unblockHiddenAsker } from "./api.js";
import {
    COPY, PAGE_SIZE, appendPage, emptyMessage, hiddenAskerBlocks, hiddenAskerRow,
    normalizeInbox, pageHasMore, sentItems, sentTimestamp, sortSent, upsertAnswer,
} from "./model.js";
import { createAskCard } from "./inbox-card.js";
import { createMessageShare } from "./message-share.js";
import { cardShown } from "./inbox-card-model.js";
import { mountProfileAsk } from "./picture-card.js";
import { createStoryPicture } from "./story-picture.js";
import { askClassmateMarkup, hiddenAskersMarkup, loadMoreMarkup, segmentMarkup, sentDetailMarkup, sentRowMarkup } from "./view.js";

/** Loaded with this module, on demand, so neither joins the startup shell. */
function ensureStylesheet() {
    const existing = document.querySelector("link[data-asks-styles]");
    if (existing) return existing.sheet ? Promise.resolve() : new Promise((resolve) => existing.addEventListener("load", resolve, { once: true }));
    const link = document.createElement("link");
    link.rel = "stylesheet";
    link.href = new URL("./styles.css", import.meta.url).href;
    link.dataset.asksStyles = "";
    const loaded = new Promise((resolve) => {
        link.addEventListener("load", resolve, { once: true });
        link.addEventListener("error", resolve, { once: true });
    });
    document.head.append(link);
    return loaded;
}

await ensureStylesheet();

const SCREEN_ID = "askSentDetailScreen";

/**
 * @param {object} options
 * @param {() => object} options.getAPI ValidAPI, or DemoAPI on the localhost demo
 * @param {boolean} options.demoMode
 * @param {() => string|null} options.getUserId
 * @param {() => object|null} options.getInbox the loaded inbox (app.js state.anonymousInbox)
 * @param {() => { personal: boolean, filter: string, searching: boolean, loaded: boolean }} options.getInboxView
 * @param {() => void} options.renderFeed redraws the Feed list
 * @param {(value: unknown) => string} options.escapeHTML
 * @param {(profile: object, className?: string) => string} options.avatarMarkup
 * @param {(timestamp: string) => string} options.relativeTime
 * @param {(screen: HTMLElement) => void} options.openScreen
 * @param {(screen: HTMLElement) => void} options.closeScreen
 * @param {(userId: string, preview?: object) => void} options.openProfile the Feed rows' classmate profile opener
 * @param {() => object|null} [options.getProfile] the signed-in profile (the composer's own grade-and-gender badge)
 * @param {() => void} [options.openPlay] the classmates unlock card's Vote now
 * @param {(amount: number, source: HTMLElement) => void} [options.onAuraEarned] a sent ask's aura
 * @param {() => void} [options.onAskSent] a sent ask: the Sent list reloads
 * @param {() => object|null} [options.getConfig] /config (the Ask Me card's switches)
 * @param {(platform: string, share: object) => Promise<void>} [options.shareStory] app.js startAskStoryShare
 * @param {(prompt: string, scale: number) => Promise<HTMLCanvasElement>} [options.drawStory] share-cards.js askStoryCanvas
 * @param {(text: string) => Promise<boolean>} [options.copyText]
 * @param {(link: object) => void} [options.onLinkChange] app.js keeps state.askLink
 * @param {() => object|null} [options.getLink] state.askLink
 * @param {(kind: string) => void} [options.haptic]
 * @param {() => void} [options.openLinkSettings] the Ask Me settings sheet (AskLinkSheet)
 * @param {(platform: string) => string} [options.shareIconMarkup]
 */
export function createAsks({
    getAPI, demoMode, getUserId, getInbox, getInboxView, renderFeed,
    escapeHTML, avatarMarkup, relativeTime, openScreen, closeScreen, openProfile,
    getProfile = () => null, openPlay = () => {}, onAuraEarned = () => {}, onAskSent = () => {},
    getConfig = () => null, shareStory = async () => {}, drawStory = async () => null, copyText = async () => false, onLinkChange = () => {},
    openLinkSettings = () => {}, shareIconMarkup = () => "", getLink = () => null, haptic = () => {},
}) {
    const request = createFeatureRequest({ getAPI, demoMode, loadDemo: () => import("./demo.js") });
    /** Paging per loaded inbox object, so a stale page never lands in a newer inbox. */
    const pages = new WeakMap();
    const helpers = { escapeHTML, avatarMarkup, relativeTime };
    let segment = "received";
    let segmentHost = null;
    let sentinel = null;
    let observer = null;
    let screen = null;
    let selectedId = null;
    let listBound = false;
    /** Bumped by reset() (sign-out): any answer that arrives later is dropped. */
    let session = 0;
    let previewHost = null;
    /** All has loaded and holds nothing (the Feed's last render). */
    let allEmpty = false;
    const picture = createStoryPicture({ draw: drawStory, getUsername: () => getProfile()?.username || "", openScreen, closeScreen, shareIconMarkup });
    const askCard = createAskCard({
        request, getUserId, shareIconMarkup, shareStory, copyText, onLinkChange,
        openSettings: openLinkSettings, picture, redraw: () => drawCard(),
    });

    // Ask a classmate (classmates.js): loaded on the first tap or School row.
    let classmatesPromise = null;
    let classmatesView = null;
    function classmates() {
        classmatesPromise ||= import("./classmates.js").then(({ createAskClassmates }) => (classmatesView = createAskClassmates({
            getAPI, demoMode, getUserId, getProfile, escapeHTML, avatarMarkup, openScreen, closeScreen, openProfile,
            openPlay, onAuraEarned, onSent: onAskSent,
        }))).catch((error) => {
            classmatesPromise = null;
            throw error;
        });
        return classmatesPromise;
    }

    // MARK: - Loading

    /** The first page (questions, answers and sent). app.js stores what this returns. */
    async function load() {
        const userId = getUserId();
        if (!userId) return null;
        const started = session;
        const inbox = normalizeInbox(await loadInbox(request, userId));
        // Signed out (or another account signed in) while it loaded: never show it.
        if (started !== session || getUserId() !== userId) return null;
        pages.set(inbox, { userId, offset: PAGE_SIZE, hasMore: pageHasMore(inbox), loading: false });
        bindList();
        return inbox;
    }

    async function loadMore() {
        const inbox = getInbox();
        const page = inbox && pages.get(inbox);
        if (!page?.hasMore || page.loading || getUserId() !== page.userId) return;
        page.loading = true;
        renderChrome();
        try {
            const next = normalizeInbox(await loadInboxPage(request, page.userId, inbox, page.offset));
            if (getInbox() !== inbox || getUserId() !== page.userId) return;
            appendPage(inbox, next);
            page.offset += PAGE_SIZE;
            page.hasMore = pageHasMore(next);
        } catch (_) {
            // iOS logs and stops; the next inbox load starts paging again.
            page.hasMore = false;
        } finally {
            page.loading = false;
        }
        if (getInbox() !== inbox) return;
        renderFeed();
        requestAnimationFrame(maybeLoadMore);
    }

    function maybeLoadMore() {
        if (!sentinel || sentinel.hidden || sentinel.classList.contains("loading")) return;
        if (sentinel.getBoundingClientRect().top > window.innerHeight + 600) return;
        void loadMore();
    }

    // MARK: - The Feed's Ask Me list

    function items() {
        return sortSent(sentItems(getInbox()));
    }

    /** Rows for the Feed list (`renderFeed` sorts them with the rest). */
    function sentRows() {
        if (!getInbox()) return [];
        return items().map((item) => ({ key: `ask-sent:${item.id}`, timestamp: sentTimestamp(item), html: sentRowMarkup(item, helpers) }));
    }

    function askFilterShown() {
        const view = getInboxView();
        return view.personal && !view.searching && view.filter === "ask_me";
    }

    /** AskLinkInboxSlot: the Ask Me card on the Ask Me filter, and on All while it's empty. */
    function cardOn() {
        const view = getInboxView();
        return cardShown({
            config: getConfig(), hasProfile: Boolean(getProfile()), filter: view.filter, personal: view.personal, searching: view.searching,
            empty: allEmpty && view.loaded,
        });
    }

    /**
     * The Ask Me card above the list (on the Ask Me filter its last line is
     * Received | Sent and Ask a classmate) and the load-more row below it.
     * `empty`: the list this render draws has no rows.
     */
    function renderChrome({ empty = allEmpty } = {}) {
        allEmpty = empty;
        const shown = cardOn();
        const controls = document.getElementById("personalInboxControls");
        if (!segmentHost && controls && shown) {
            segmentHost = document.createElement("div");
            segmentHost.className = "ask-segment-host";
            segmentHost.hidden = true;
            segmentHost.addEventListener("click", onSegmentClick);
            controls.after(segmentHost);
        }
        if (segmentHost) {
            segmentHost.hidden = !shown;
            segmentHost.dataset.filter = shown ? getInboxView().filter : "";
            if (shown) drawCard();
        }
        renderSentinel();
        renderPreview();
    }

    function drawCard() {
        if (!segmentHost || segmentHost.hidden || !cardOn()) return;
        // AskInboxControls on the Ask Me filter (Received | Sent once the inbox is loaded); none on All.
        const footer = askFilterShown() ? `<div class="ask-inbox-controls">${getInbox() ? segmentMarkup(segment) : ""}${askClassmateMarkup()}</div>` : "";
        askCard.draw(segmentHost, { footer });
    }

    /**
     * FeedView+SchoolFeed: the School list's first row (Ask Me on, School on
     * All, a profile with a school): classmates with Ask Me on, if any.
     */
    function renderPreview() {
        const view = getInboxView();
        const shown = Boolean(view.schoolAll && view.askMeOn && view.hasSchool && getUserId());
        const list = document.getElementById("feedList");
        if (!previewHost && list && shown) {
            previewHost = document.createElement("div");
            previewHost.className = "ask-preview-host";
            previewHost.hidden = true;
            previewHost.addEventListener("click", (event) => {
                void classmates().then((module) => module.onPreviewClick(event, drawPreview)).catch(() => null);
            });
            list.before(previewHost);
        }
        if (!previewHost) return;
        previewHost.dataset.shown = shown ? "1" : "";
        if (!shown) {
            previewHost.hidden = true;
            return;
        }
        drawPreview();
        void classmates().then((module) => module.loadPreview()).then((changed) => { if (changed) drawPreview(); }).catch(() => null);
    }

    function drawPreview() {
        if (!previewHost) return;
        const html = previewHost.dataset.shown && classmatesView ? classmatesView.previewMarkup() : "";
        if (previewHost.innerHTML !== html) previewHost.innerHTML = html;
        previewHost.hidden = !html;
    }

    /** The profile's "Ask anonymously", or a link, straight into the composer. */
    function openComposer(target, current) {
        return classmates().then((module) => (!current || current()) && module.openComposer(target));
    }

    function openDirectory() {
        return classmates().then((module) => module.openDirectory());
    }

    function renderSentinel() {
        const feedMore = document.getElementById("loadMoreFeed");
        const inbox = getInbox();
        const page = inbox && pages.get(inbox);
        const view = getInboxView();
        // On All the polls page first (their own row); then the Ask Me pages.
        const place = view.personal && !view.searching && (view.filter === "ask_me" || (view.filter === "all" && feedMore?.classList.contains("hidden")));
        const shown = Boolean(page?.hasMore && place);
        if (!sentinel && feedMore && shown) {
            sentinel = document.createElement("div");
            sentinel.className = "feed-load-more ask-load-more";
            sentinel.setAttribute("aria-live", "polite");
            sentinel.dataset.askLoadMore = "";
            sentinel.innerHTML = loadMoreMarkup();
            feedMore.before(sentinel);
            if ("IntersectionObserver" in window) {
                observer = new IntersectionObserver((entries) => {
                    if (entries.some((entry) => entry.isIntersecting)) maybeLoadMore();
                }, { rootMargin: "0px 0px 600px 0px" });
                observer.observe(sentinel);
            }
        }
        if (!sentinel) return;
        sentinel.hidden = !shown;
        sentinel.classList.toggle("loading", Boolean(page?.loading));
        if (shown) requestAnimationFrame(maybeLoadMore);
    }

    function onSegmentClick(event) {
        if (askCard.onClick(event)) return;
        if (event.target.closest("[data-ask-classmates-open]")) return void openDirectory().catch(() => null);
        const button = event.target.closest("[data-ask-segment]");
        if (!button || button.dataset.askSegment === segment) return;
        setSegment(button.dataset.askSegment);
        window.ValidPreferences?.haptic?.("selection");
    }

    function setSegment(next) {
        segment = next === "sent" ? "sent" : "received";
        renderFeed();
    }

    /** The name and photo a sent row already shows, for its profile until that loads. */
    function sentProfilePreview(userId) {
        const item = sentItems(getInbox()).find((candidate) => String(candidate.recipientUserId) === String(userId));
        return item ? { first_name: item.name || "", username: item.username || undefined, profile_picture_url: item.photo || null } : null;
    }

    /** Row taps, bound once on the Feed list (app.js handles the other rows). */
    function bindList() {
        if (listBound) return;
        const list = document.getElementById("feedList");
        if (!list) return;
        listBound = true;
        list.addEventListener("click", (event) => {
            const profile = event.target.closest("[data-ask-sent-profile]");
            if (profile) return void openProfile(profile.dataset.askSentProfile, sentProfilePreview(profile.dataset.askSentProfile));
            const open = event.target.closest("[data-ask-sent]");
            if (open) openSent(open.dataset.askSent);
        });
    }

    // MARK: - Sent details

    function ensureScreen() {
        if (screen) return screen;
        screen = document.createElement("section");
        screen.id = SCREEN_ID;
        screen.className = "detail-screen ask-sent-detail-screen hidden";
        screen.setAttribute("role", "dialog");
        screen.setAttribute("aria-modal", "true");
        screen.addEventListener("click", (event) => {
            if (event.target.closest("[data-ask-sent-close]")) return void closeScreen(screen);
            const profile = event.target.closest("[data-ask-sent-profile]");
            if (profile) openProfile(profile.dataset.askSentProfile, sentProfilePreview(profile.dataset.askSentProfile));
        });
        // Below the classmate profile, which opens over it.
        const profileScreen = document.getElementById("classmateProfileDialog");
        if (profileScreen) profileScreen.before(screen);
        else document.body.append(screen);
        return screen;
    }

    /** No request: the row's own data. */
    function openSent(id) {
        const item = items().find((entry) => entry.id === String(id));
        if (!item) return false;
        selectedId = item.id;
        const root = ensureScreen();
        root.setAttribute("aria-label", item.answer != null ? COPY.replyTitle : (item.available ? COPY.youAsked(item.name) : COPY.accountUnavailable));
        root.innerHTML = sentDetailMarkup(item, helpers);
        openScreen(root);
        return true;
    }

    /** A reply push: the Sent list, then that reply (fetched when the page lacks it). */
    /**
     * A reply push (FeedCoordinator+Routes.swift:202-224): the Sent list, then
     * that reply. A loaded row already holding the reply opens at once; else
     * the reply is fetched (the row may predate it), merged into the list so
     * the row agrees, and opened.
     */
    async function openReplyFromPush(questionId) {
        segment = "sent";
        renderFeed();
        if (!questionId) return;
        const id = String(questionId);
        if (items().find((entry) => entry.id === id)?.answer != null) return void openSent(id);
        const inbox = getInbox();
        const userId = getUserId();
        const started = session;
        if (!inbox || !userId) return;
        try {
            const reply = await loadReply(request, userId, id);
            if (started !== session || getInbox() !== inbox || getUserId() !== userId || !reply?.id) return;
            upsertAnswer(inbox, reply);
            renderFeed();
            openSent(reply.id);
        } catch (_) {
            // The reply is gone (removed, or the recipient is unavailable): show the ask as it is.
            if (started === session && getInbox() === inbox) openSent(id);
        }
    }

    // MARK: - Hidden askers (Settings > Blocked)

    /**
     * Fills `root` (a section under the named blocked people) once the list
     * loads. An unavailable list (404) stays hidden. Other load failures
     * reach the Blocked screen so it can offer a read-only retry.
     */
    async function mountHiddenAskers({ root, onChange = () => {}, onLoadError = () => {}, isCurrent = () => true }) {
        if (!isCurrent()) return;
        const userId = getUserId();
        let blocks = [];
        let busy = false;
        root.classList.add("hidden-askers-section");
        root.dataset.hiddenAskers = "";
        root.hidden = true;
        const current = () => root.isConnected && isCurrent() && getUserId() === userId;
        const draw = () => {
            const rows = blocks.map((block) => hiddenAskerRow(block));
            root.innerHTML = hiddenAskersMarkup(rows, { escapeHTML, busy });
            root.hidden = rows.length === 0;
            onChange();
        };
        const fetchList = async () => {
            try {
                const result = await loadHiddenAskers(request, userId);
                if (!Array.isArray(result?.blocked_senders)) throw new Error("Invalid hidden askers response");
                if (current()) blocks = hiddenAskerBlocks(result);
            } catch (error) {
                if (error?.status !== 404) throw error;
                if (current()) blocks = [];
            }
        };
        await fetchList();
        if (!current()) return;
        draw();
        // A retry can remount this section. Replace its previous handler.
        root.onclick = async (event) => {
            if (!current()) return;
            const button = event.target.closest("[data-unblock-hidden-asker]");
            const block = button && blocks.find((entry) => entry.handle === button.dataset.unblockHiddenAsker);
            if (!block || busy || block.can_unblock !== true) return;
            const confirmed = await confirmSheet({ title: COPY.unblockTitle, message: COPY.unblockMessage, confirmLabel: COPY.unblock, cancelLabel: COPY.cancel });
            if (!confirmed || busy || !current()) return;
            busy = true;
            draw();
            let failure = null;
            try {
                await unblockHiddenAsker(request, userId, block.handle);
                if (!current()) return;
                blocks = blocks.filter((entry) => entry.handle !== block.handle);
                window.ValidPreferences?.haptic?.("success");
            } catch (error) {
                failure = error;
                // The server refused it (now a safety case, or the list is off): show the rows as they are.
                if (current() && error?.status === 404) {
                    try { await fetchList(); }
                    catch {
                        // The old list may still permit an unsafe unblock.
                        blocks = [];
                        onLoadError();
                    }
                }
            }
            busy = false;
            if (!current()) return;
            draw();
            if (failure) {
                const message = failure.status === 404 ? COPY.tryAgain : userMessage(failure, COPY.tryAgain);
                await alertSheet({ title: COPY.unblockFailedTitle, message });
            }
        };
    }

    // MARK: - Lifecycle

    function reset() {
        session += 1;
        segment = "received";
        selectedId = null;
        allEmpty = false;
        picture.reset();
        askCard.reset();
        if (segmentHost) {
            segmentHost.hidden = true;
            segmentHost.innerHTML = "";
        }
        if (sentinel) sentinel.hidden = true;
        if (previewHost) {
            previewHost.hidden = true;
            previewHost.innerHTML = "";
        }
        classmatesView?.reset();
        if (screen && !screen.classList.contains("hidden")) {
            screen.classList.add("hidden");
            if (!document.querySelector(".detail-screen:not(.hidden)")) document.body.classList.remove("detail-screen-open");
        }
        if (screen) screen.innerHTML = "";
    }

    return {
        load,
        loadMore,
        sentRows,
        renderChrome,
        segment: () => segment,
        setSegment,
        emptyMessage: () => emptyMessage(segment),
        openSent,
        openReplyFromPush,
        openComposer,
        openDirectory,
        messageShare: createMessageShare({ getAPI, getUserId, getLink, copyText, haptic }),
        mountProfileAsk: (host, card) => mountProfileAsk(host, { ...card, picture }),
        syncAskLink: (link) => askCard.syncLink(link),
        mountHiddenAskers,
        reset,
        selectedSent: () => selectedId,
    };
}
