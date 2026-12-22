// "The votes are in" on the web (six7 docs/votes-are-in.md), at parity with
// the iOS app: the Profile entry, the two-page recap screen, the one-time
// open on its own, the shares and the counts. Shows only what the server's
// payload gives (bot-safe): no voter data is fetched or derived here.

import {
    COPY, chatWith, envelopeFace, eventBody, isAutoOpenDue, markSeen, pickedYou,
    readReveal, recapCard, revealAfterOpen, shareCardFile, shareMethods,
} from "./model.js";
import { entryMarkup, screenMarkup } from "./view.js";

const AUTO_OPEN_DELAY_MS = 3_000;

/** Loaded with this module, on demand, so neither joins the startup shell. */
function ensureStylesheet() {
    const existing = document.querySelector("link[data-votes-are-in-styles]");
    if (existing) return existing.sheet ? Promise.resolve() : new Promise((resolve) => existing.addEventListener("load", resolve, { once: true }));
    const link = document.createElement("link");
    link.rel = "stylesheet";
    link.href = new URL("./styles.css", import.meta.url).href;
    link.dataset.votesAreInStyles = "";
    const loaded = new Promise((resolve) => {
        link.addEventListener("load", resolve, { once: true });
        link.addEventListener("error", resolve, { once: true });
    });
    document.head.append(link);
    return loaded;
}
const SCREEN_ID = "votesAreInScreen";

function downloadFile(file) {
    const url = URL.createObjectURL(file);
    const link = document.createElement("a");
    link.href = url;
    link.download = file.name;
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/**
 * @param {object} options
 * @param {() => object} options.getAPI ValidAPI or DemoAPI (the demo one loads later)
 * @param {() => string|null} options.getUserId
 * @param {() => object|null} options.getConfig the /config answer
 * @param {() => string} options.getInstallId the web install's random id
 * @param {(screen: HTMLElement) => void} options.openScreen
 * @param {(screen: HTMLElement, options?: object) => void} options.closeScreen
 * @param {(chatId: string) => void} options.openChat leaves the recap for the chat
 * @param {() => boolean} options.chatsEnabled
 * @param {() => Promise<object>} options.shareCards the on-demand share-cards.js
 *   module (createVotesAreInCardFile, createVotesAreInRevealFile)
 */
export function createVotesAreIn({ getAPI, getUserId, getConfig, getInstallId, openScreen, closeScreen, openChat, chatsEnabled, shareCards, storage = globalThis.localStorage }) {
    const entry = { recap: null, key: null, imageURL: null, generation: 0 };
    let screen = null;
    let view = null;

    const enabled = () => getConfig?.()?.votes_are_in_enabled !== false;

    /** Fire and forget, like VotesAreInEventSender: a count never blocks the screen. */
    function record(name, step = null) {
        try {
            const body = eventBody(name, step, getInstallId?.());
            if (body) Promise.resolve(getAPI().sendOnboardingEvents?.(body)).catch(() => null);
        } catch (_) { /* No install id without storage: nothing is counted. */ }
    }

    /** The card image for the screen and the entry, drawn once per card. */
    async function cardImage(card) {
        const key = JSON.stringify(card);
        if (entry.key === key && entry.imageURL) return { url: entry.imageURL, file: entry.file };
        const file = await (await shareCards()).createVotesAreInCardFile(card);
        if (entry.imageURL) URL.revokeObjectURL(entry.imageURL);
        Object.assign(entry, { key, file, imageURL: URL.createObjectURL(file) });
        return { url: entry.imageURL, file };
    }

    // MARK: - The Profile entry

    /**
     * Reads the recap and shows the entry only while it is available. A
     * failed read keeps what showed; off on the server (404) hides it.
     */
    async function refreshEntry(container) {
        if (!container) return;
        const generation = ++entry.generation;
        const userId = getUserId();
        if (!enabled() || !userId) {
            entry.recap = null;
            await renderEntry(container);
            return;
        }
        try {
            const payload = await getAPI().getVotesAreIn(userId);
            if (generation !== entry.generation) return;
            entry.recap = payload;
        } catch (error) {
            if (generation !== entry.generation) return;
            if (error?.status === 404) entry.recap = null;
        }
        await renderEntry(container);
    }

    async function renderEntry(container) {
        const generation = entry.generation;
        const card = recapCard(entry.recap);
        if (!card) {
            container.replaceChildren();
            container.hidden = true;
            return;
        }
        let imageURL = null;
        try { imageURL = (await cardImage(card)).url; } catch (_) { /* The entry stands without its thumbnail. */ }
        if (generation !== entry.generation) return;
        await ensureStylesheet();
        if (generation !== entry.generation) return;
        container.hidden = false;
        container.innerHTML = entryMarkup({
            title: COPY.entryTitle(card.year),
            subtitle: COPY.entrySubtitle,
            expiry: COPY.entryExpiry,
            share: COPY.share,
            imageURL,
        });
    }

    // MARK: - The screen

    function ensureScreen() {
        if (screen) return screen;
        screen = document.createElement("section");
        screen.id = SCREEN_ID;
        screen.className = "detail-screen votes-are-in-screen hidden";
        screen.setAttribute("role", "dialog");
        screen.setAttribute("aria-modal", "true");
        screen.setAttribute("aria-label", COPY.cardTitle);
        screen.addEventListener("click", onScreenClick);
        document.body.append(screen);
        return screen;
    }

    function freshView(initial, source) {
        const card = recapCard(initial);
        return {
            source,
            phase: card ? "loaded" : "loading",
            page: "card",
            recap: card ? initial : null,
            reveal: card ? readReveal(initial.reveal) : null,
            cardImageURL: null,
            cardFile: null,
            revealFile: null,
            revealFileKey: null,
            sharing: null,
            sharingReveal: false,
            isRevealing: false,
            isOpeningChat: false,
            sharedCard: false,
            sharedReveal: false,
            note: null,
            notePlace: "shares",
        };
    }

    /** Opens the recap (`settings` from the entry, `auto` on its own). */
    async function open({ source = "settings", initial = entry.recap } = {}) {
        const userId = getUserId();
        if (!userId) return;
        await ensureStylesheet();
        if (getUserId() !== userId) return;
        view = freshView(initial, source);
        ensureScreen();
        render();
        openScreen(screen);
        record("votes_are_in.opened", source);
        // On screen once from any source: it won't open on its own.
        markSeen(storage, userId);
        void load();
    }

    function close() {
        if (screen && !screen.classList.contains("hidden")) closeScreen(screen);
    }

    async function load() {
        const current = view;
        if (!current.recap) current.phase = "loading";
        render();
        try {
            const payload = await getAPI().getVotesAreIn(getUserId());
            if (current !== view) return;
            if (!recapCard(payload)) {
                if (!current.recap) current.phase = "unavailable";
            } else {
                current.recap = payload;
                // A reveal made here stays opened whatever an older read says.
                if (current.reveal?.state !== "used") current.reveal = readReveal(payload.reveal);
                current.phase = "loaded";
            }
        } catch (error) {
            if (current !== view || current.recap) return;
            current.phase = error?.status === 404 ? "unavailable" : "failed";
        }
        render();
        void prepareCardFile();
    }

    async function prepareCardFile() {
        const current = view;
        const card = recapCard(current?.recap);
        if (!card) return;
        try {
            const { url, file } = await cardImage(card);
            if (current !== view) return;
            current.cardImageURL = url;
            current.cardFile = file;
            render();
        } catch (_) { /* Sharing renders again on tap. */ }
    }

    /** The reveal's card, drawn as soon as the envelope is open on a voter. */
    async function prepareRevealFile() {
        const current = view;
        const card = recapCard(current?.recap);
        const face = envelopeFace(current?.reveal);
        if (!card || face.kind !== "opened") return null;
        const key = JSON.stringify([card, face.voter, face.picks]);
        if (current.revealFileKey === key && current.revealFile) return current.revealFile;
        const photoURL = face.voter.profilePictureURL ? getAPI().assetURL(face.voter.profilePictureURL) : null;
        const file = await (await shareCards()).createVotesAreInRevealFile(card, { voterName: face.voter.fullName, photoURL, picks: face.picks });
        if (current === view) Object.assign(current, { revealFile: file, revealFileKey: key });
        return file;
    }

    // MARK: - Actions

    /**
     * One share: the server's share mark goes first, without waiting, so the
     * share sheet still opens inside the tap (browsers refuse it once the tap
     * is spent); the card carries no link.
     */
    async function share(reveal, method) {
        const current = view;
        if (!current || current.sharing) return;
        current.sharing = method;
        current.sharingReveal = reveal;
        current.note = null;
        current.notePlace = reveal ? "envelope" : "shares";
        render();
        const userId = getUserId();
        const marked = getAPI().shareVotesAreIn(userId);
        marked.catch(() => null);
        try {
            const file = reveal
                ? (current.revealFile && current.revealFileKey ? current.revealFile : await prepareRevealFile())
                : (current.cardFile || (await cardImage(recapCard(current.recap))).file);
            if (!file) throw new Error("Could not render image.");
            const outcome = await shareCardFile(file, { method, save: downloadFile });
            // Counted once the sheet finished (a cancel or a refusal is not a share),
            // and only while the same recap and account are on screen (no count after a sign-out).
            const stillHere = current === view && getUserId() === userId;
            if (stillHere && (outcome === "saved" || outcome === "shared")) record(reveal ? "votes_are_in.reveal_share" : "votes_are_in.card_share", outcome === "saved" ? "save" : "share");
            if (outcome !== "cancelled") {
                current.note = outcome === "saved" ? COPY.saved : COPY.sharedNote;
                if (reveal) current.sharedReveal = true;
                else current.sharedCard = true;
                // The public page shows the card only after the mark: retry it once.
                await marked.catch(() => getAPI().shareVotesAreIn(getUserId()).catch(() => null));
            }
        } catch (_) {
            current.note = COPY.shareFailed;
        } finally {
            current.sharing = null;
            current.sharingReveal = false;
            if (current === view) render();
        }
    }

    async function openEnvelope() {
        const current = view;
        if (!current || current.isRevealing || envelopeFace(current.reveal).kind !== "sealed") return;
        current.isRevealing = true;
        current.note = null;
        current.notePlace = "envelope";
        render();
        try {
            current.reveal = revealAfterOpen(await getAPI().revealVotesAreIn(getUserId()));
            if (envelopeFace(current.reveal).kind === "opened") {
                record("votes_are_in.reveal_opened");
                void prepareRevealFile().catch(() => null);
            }
        } catch (error) {
            if (error?.status === 409 || error?.detail?.code === "no_real_voter") {
                // No real voter after all: the envelope goes.
                current.reveal = { state: "unavailable", voter: null, picks: null };
            } else {
                current.note = COPY.revealFailed;
            }
        } finally {
            current.isRevealing = false;
            if (current === view) render();
        }
    }

    async function startChat() {
        const current = view;
        const face = envelopeFace(current?.reveal);
        if (!current || current.isOpeningChat || face.kind !== "opened") return;
        current.isOpeningChat = true;
        current.note = null;
        current.notePlace = "envelope";
        render();
        try {
            const chat = await getAPI().createChat(getUserId(), [face.voter.userId]);
            const chatId = chat?.chat?.id || chat?.id;
            if (!chatId) throw new Error("No chat.");
            record("votes_are_in.chat_opened");
            current.isOpeningChat = false;
            closeScreen(screen, { leaving: true });
            openChat(chatId);
            return;
        } catch (_) {
            current.note = COPY.chatFailed;
        }
        current.isOpeningChat = false;
        if (current === view) render();
    }

    function onScreenClick(event) {
        const button = event.target.closest("[data-votes-action]");
        if (!button || button.disabled || !view) return;
        const action = button.dataset.votesAction;
        if (action === "close" || action === "done") close();
        else if (action === "back") { view.page = "card"; view.note = null; render(); }
        else if (action === "next") {
            if (envelopeFace(view.reveal).kind === "hidden") return;
            view.page = "reveal";
            view.note = null;
            render();
            if (envelopeFace(view.reveal).kind === "opened") void prepareRevealFile().catch(() => null);
        }
        else if (action === "retry") void load();
        else if (action === "share-card") void share(false, button.dataset.method);
        else if (action === "share-reveal") void share(true, button.dataset.method);
        else if (action === "open") void openEnvelope();
        else if (action === "chat") void startChat();
    }

    function render() {
        if (!screen || !view) return;
        const card = recapCard(view.recap);
        const face = envelopeFace(view.reveal);
        // Before the file exists, offer what this browser can do with an image file.
        const probe = view.cardFile || new File([new Blob()], "card.png", { type: "image/png" });
        const methods = shareMethods(globalThis.navigator, probe);
        const year = card?.year ?? 2026;
        screen.innerHTML = screenMarkup({
            copy: COPY,
            phase: view.phase,
            page: face.kind === "hidden" ? "card" : view.page,
            card,
            cardImageURL: view.cardImageURL,
            hasRevealPage: face.kind !== "hidden",
            envelope: face.kind === "opened"
                ? {
                    kind: "opened",
                    voterName: face.voter.fullName,
                    photoURL: face.voter.profilePictureURL ? getAPI().assetURL(face.voter.profilePictureURL) : null,
                    pickedLine: pickedYou(face.picks, year),
                    chatLabel: chatWith(face.voter.fullName),
                }
                : { kind: face.kind },
            shareMethods: methods,
            sharing: view.sharing,
            sharingReveal: view.sharingReveal,
            sharedCard: view.sharedCard,
            sharedReveal: view.sharedReveal,
            isRevealing: view.isRevealing,
            isOpeningChat: view.isOpeningChat,
            chatAvailable: chatsEnabled?.() === true,
            note: view.note,
            notePlace: view.notePlace,
        });
    }

    // MARK: - Once per account, on its own

    /**
     * At an app open: after the open's own prompts settle, and only when
     * nothing else is up (`isBusy`), as VotesAreInLaunchHost does. Otherwise
     * it waits for the next open.
     */
    async function maybeAutoOpen({ isBusy = () => false, delayMs = AUTO_OPEN_DELAY_MS } = {}) {
        const userId = getUserId();
        if (!userId || !enabled() || !isAutoOpenDue(storage, userId)) return false;
        await new Promise((resolve) => setTimeout(resolve, delayMs));
        let payload;
        try { payload = await getAPI().getVotesAreIn(userId); } catch (_) { return false; }
        if (!recapCard(payload) || getUserId() !== userId || !enabled()
            || !isAutoOpenDue(storage, userId) || isBusy()) return false;
        entry.recap = payload;
        await open({ source: "auto", initial: payload });
        return true;
    }

    function reset() {
        entry.generation++;
        entry.recap = null;
        view = null;
        if (screen && !screen.classList.contains("hidden")) closeScreen(screen, { leaving: true });
    }

    return { refreshEntry, open, close, maybeAutoOpen, reset, get screen() { return screen; } };
}
