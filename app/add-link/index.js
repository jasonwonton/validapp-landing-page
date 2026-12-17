// Add me links on the web, at parity with the iPhone's current release
// (ios/Six7/Six7/Views/People/AddLink/*, docs/add-links-api.md):
//
// - Opening someone's link: /app/?add=<username>[&s=qr] (the server's
//   validapp.lol/add/<username> page sends browsers here) is remembered for
//   a day (PendingAddLinkStore), so a link opened before signing in, through
//   the Android install step or sign-up, still opens afterwards. Once someone
//   is signed in it opens their profile with Add (sent labelled "link" or
//   "qr"), or says why not: "This link isn't active", "Can't add from links",
//   "Couldn't open that link" with Try again (AddLinkProfileSheet).
// - Share on the own profile's header (AddLinkHeaderButtons): the link
//   alone; a completed share turns an off link on (MyCodeModel.finishShare).
//
// My code, the QR code and Scan are hidden on the iPhone (the owner's call,
// 2026-10-16: AddLinkShareButton.swift), so the web has none of them either.

import { alertSheet } from "../ui-dialogs.js";
import { showToast } from "../toast.js";
import { userMessage } from "../user-message.js";
import {
    COPY, clearPending, readPending, sameTarget, savePending, searchWithoutLink, shareURL, showsShare, stateForError,
    targetFromSearch,
} from "./model.js";

function ensureStylesheet() {
    const existing = document.querySelector("link[data-add-link-styles]");
    if (existing) return existing.sheet ? Promise.resolve() : new Promise((resolve) => existing.addEventListener("load", resolve, { once: true }));
    const link = document.createElement("link");
    link.rel = "stylesheet";
    link.href = new URL("./styles.css", import.meta.url).href;
    link.dataset.addLinkStyles = "";
    const loaded = new Promise((resolve) => {
        link.addEventListener("load", resolve, { once: true });
        link.addEventListener("error", resolve, { once: true });
    });
    document.head.append(link);
    return loaded;
}

// SF Symbols look-alikes: link, person.crop.circle.badge.xmark, wifi.exclamationmark, square.and.arrow.up.
const ICONS = {
    link: '<path d="M10 14a4.5 4.5 0 0 0 6.4 0l3.2-3.2a4.5 4.5 0 0 0-6.4-6.4l-1.2 1.2"/><path d="M14 10a4.5 4.5 0 0 0-6.4 0l-3.2 3.2a4.5 4.5 0 0 0 6.4 6.4l1.2-1.2"/>',
    unavailable: '<circle cx="11" cy="11" r="8.5"/><circle cx="11" cy="9" r="3"/><path d="M5.4 17.2c1.3-2 3.2-3 5.6-3 1.1 0 2.1.2 3 .6"/><path d="m17.5 17.5 4 4m0-4-4 4"/>',
    failed: '<path d="M2.5 9a14 14 0 0 1 14.5-3"/><path d="M5.8 12.5a9 9 0 0 1 8.6-2.4"/><path d="M9.2 16a4 4 0 0 1 4-1"/><circle cx="12" cy="19.5" r="1" fill="currentColor" stroke="none"/><path d="M20 8v7"/><circle cx="20" cy="19" r="1" fill="currentColor" stroke="none"/>',
    share: '<path d="M12 3v12M7.5 7.5 12 3l4.5 4.5"/><path d="M8 10.5H6a1.5 1.5 0 0 0-1.5 1.5v7.5A1.5 1.5 0 0 0 6 21h12a1.5 1.5 0 0 0 1.5-1.5V12a1.5 1.5 0 0 0-1.5-1.5h-2"/>',
};
const icon = (name, className = "add-link-icon") => `<svg class="${className}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[name]}</svg>`;

const PRESENT_ATTEMPTS = 6;
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * @param {object} options
 * @param {() => Promise<object>} options.getFriends the friends module (friends/index.js): resolveAddLink, myAddLink, openPerson
 * @param {() => string|null} options.getUserId
 * @param {() => object|null} options.getConfig the /config answer (add_links_enabled)
 * @param {boolean} [options.demoMode]
 */
export function createAddLinks({
    getFriends, getUserId, getConfig, demoMode = false, storage = globalThis.localStorage,
    location: place = globalThis.location, history: pageHistory = globalThis.history,
}) {
    // The link this page was opened with, and whether an account has signed in since.
    let capturedNow = false;
    let offeredToAccount = false;
    // Kept at once (before any sign-in or install step).
    capture();

    let sheet = null;
    let presenting = null;
    let presenterRun = 0;
    let shareBusy = false;

    /** /config add_links_enabled (it is false whenever friends are off). The demo's /config has none: ?addlinks=off. */
    function enabled() {
        const value = getConfig?.()?.add_links_enabled;
        if (typeof value === "boolean") return value;
        return demoMode && new URLSearchParams(place.search).get("addlinks") !== "off";
    }

    function capture() {
        const target = targetFromSearch(place.search);
        if (!new URLSearchParams(place.search).has("add")) return;
        if (target) {
            savePending(storage, target);
            capturedNow = true;
            offeredToAccount = false;
        }
        // The address keeps no username (a reload or a shared screenshot shows none).
        try { pageHistory.replaceState(pageHistory.state, "", `${place.pathname}${searchWithoutLink(place.search)}${place.hash}`); }
        catch (_) { /* The address keeps it; the link still opens once. */ }
    }

    // MARK: - Opening a link (AddLinkPresenter)

    /** Another sheet or dialog is up, the app is behind, or nobody is signed in: not now. */
    function busy() {
        const other = [...document.querySelectorAll("dialog[open]")].some((dialog) => dialog !== sheet);
        return other || document.hidden || !document.body.classList.contains("authenticated");
    }

    /**
     * Opens the waiting link once someone is signed in, add links are on and
     * nothing else is on screen. Retries a few times (another sheet was up)
     * and drops the link once its sheet shows. Called after each sign-in.
     */
    async function openPending() {
        const run = ++presenterRun;
        const userId = getUserId();
        if (userId) offeredToAccount = true;
        const target = readPending(storage);
        if (!target || !userId || !enabled()) return;
        for (let attempt = 0; attempt < PRESENT_ATTEMPTS; attempt++) {
            // Let the first render, onboarding's last screen or another sheet settle.
            await wait(attempt === 0 ? 700 : 2_500);
            if (run !== presenterRun || getUserId() !== userId || !sameTarget(readPending(storage), target)) return;
            if (!busy()) return present(target);
        }
    }

    /** The sheet for `target`: loading, then their profile or why not. */
    async function present(target) {
        const userId = getUserId();
        if (!userId) return;
        await ensureStylesheet();
        clearPending(storage);
        presenting = target;
        showSheet({ loading: true });
        let friends;
        let card = null;
        try {
            friends = await getFriends();
            card = await friends.resolveAddLink(target.username, target.origin);
        } catch (error) {
            if (presenting !== target || getUserId() !== userId) return;
            return showState(target, stateForError(error));
        }
        if (presenting !== target || getUserId() !== userId) return;
        if (!card?.user_id) return showState(target, { kind: "inactive" });
        closeSheet();
        presenting = null;
        await friends.openPerson(card);
    }

    function showState(target, state) {
        if (state.kind === "inactive") return showSheet({ icon: "link", title: COPY.inactive, detail: COPY.inactiveDetail });
        if (state.kind === "unavailable") return showSheet({ icon: "unavailable", title: COPY.unavailableTitle, detail: COPY.unavailableDetail });
        return showSheet({ icon: "failed", title: COPY.failedTitle, detail: state.message, action: { label: COPY.tryAgain, run: () => present(target) } });
    }

    function showSheet({ loading = false, icon: iconName, title, detail, action = null }) {
        if (!sheet) {
            sheet = document.createElement("dialog");
            sheet.className = "add-link-sheet";
            sheet.addEventListener("click", (event) => {
                if (event.target.closest("[data-add-link-action]")) return void sheet.actionRun?.();
                if (event.target !== sheet) return;
                // A tap on the dimmed backdrop, outside the sheet's box.
                const box = sheet.getBoundingClientRect();
                const inside = event.clientX >= box.left && event.clientX <= box.right && event.clientY >= box.top && event.clientY <= box.bottom;
                if (!inside) closeSheet();
            });
            sheet.addEventListener("close", () => {
                presenting = null;
                sheet?.remove();
                sheet = null;
            });
            document.body.append(sheet);
        }
        sheet.actionRun = action?.run || null;
        sheet.setAttribute("aria-busy", String(loading));
        sheet.removeAttribute("aria-labelledby");
        sheet.innerHTML = loading
            ? `<span class="add-link-grabber" aria-hidden="true"></span><div class="add-link-message"><span class="add-link-spinner" role="progressbar" aria-label="Loading"></span></div>`
            : `<span class="add-link-grabber" aria-hidden="true"></span>
                <div class="add-link-message">
                    ${icon(iconName)}
                    <h2 id="addLinkSheetTitle">${escapeText(title)}</h2>
                    <p>${escapeText(detail)}</p>
                    ${action ? `<button class="primary-button add-link-action" type="button" data-add-link-action>${escapeText(action.label)}</button>` : ""}
                </div>`;
        if (!loading) sheet.setAttribute("aria-labelledby", "addLinkSheetTitle");
        if (!sheet.open) sheet.showModal();
        (sheet.querySelector("[data-add-link-action]") || sheet).focus?.({ preventScroll: true });
    }

    function closeSheet() {
        if (sheet?.open) sheet.close();
    }

    // MARK: - Share (AddLinkShareButton, the profile header's round button)

    /**
     * Puts the round Share button in the own profile card's top-right corner
     * (`card`: #profileCard's article), or takes it away. Called each time
     * the profile card is drawn.
     */
    async function mountShare(card, profile) {
        if (!card) return;
        const shows = Boolean(getUserId()) && enabled() && showsShare({ addLinksEnabled: true, dateOfBirth: profile?.date_of_birth || null });
        let button = card.querySelector("[data-add-link-share]");
        if (!shows) return void button?.remove();
        await ensureStylesheet();
        if (!card.isConnected) return;
        button = card.querySelector("[data-add-link-share]");
        if (!button) {
            card.insertAdjacentHTML("afterbegin", `<button class="add-link-share" type="button" data-add-link-share aria-label="${COPY.share}" aria-description="${COPY.shareHint}">${icon("share", "add-link-share-icon")}<span class="add-link-share-spinner" aria-hidden="true"></span></button>`);
            button = card.querySelector("[data-add-link-share]");
            button.addEventListener("click", () => void share(button));
        }
        setShareBusy(button, shareBusy);
    }

    function setShareBusy(button, value) {
        button.disabled = value;
        button.classList.toggle("is-working", value);
        if (value) button.setAttribute("aria-busy", "true");
        else button.removeAttribute("aria-busy");
    }

    /**
     * The link read fresh (made the first time), then the share sheet with
     * the link alone. Nothing is switched before: a share can be cancelled,
     * so only a completed one turns an off link on.
     */
    async function share(button) {
        if (shareBusy) return;
        const userId = getUserId();
        if (!userId) return;
        shareBusy = true;
        setShareBusy(button, true);
        let info = null;
        let failure = null;
        try {
            const friends = await getFriends();
            info = await friends.myAddLink();
            if (getUserId() !== userId) return;
            if (!info?.available || !shareURL(info.username)) failure = COPY.shareUnavailable;
        } catch (error) {
            failure = userMessage(error, COPY.loadFailed);
        } finally {
            shareBusy = false;
            if (button.isConnected) setShareBusy(button, false);
        }
        if (getUserId() !== userId) return;
        if (failure) return void alertSheet({ title: COPY.alertTitle, message: failure });
        const url = shareURL(info.username);
        const completed = await sendLink(url);
        if (!completed || info.enabled || getUserId() !== userId) return;
        // Sharing the link is choosing to be added by it: an off link goes on.
        try {
            const friends = await getFriends();
            await friends.myAddLink({ enabled: true });
        } catch (error) {
            if (getUserId() === userId) void alertSheet({ title: COPY.alertTitle, message: userMessage(error, COPY.changeFailed) });
        }
    }

    /** The system share sheet with the link alone; without one, the link is copied. True when it went somewhere. */
    async function sendLink(url) {
        if (typeof navigator.share === "function") {
            try {
                await navigator.share({ url });
                return true;
            } catch (error) {
                if (error?.name === "AbortError") return false;
                // A refused share (no user gesture left, a policy): copy instead.
            }
        }
        try {
            await navigator.clipboard.writeText(url);
            showToast(COPY.copied);
            return true;
        } catch (_) {
            return false;
        }
    }

    // MARK: - Sign-out

    /**
     * An account left (sign-out, expiry, deletion, Use another account, or a
     * different account signing in): any sheet goes, and so does the waiting
     * link, so it never opens for someone else. Only a link this very page
     * was opened with, before any account signed in here, stays for whoever
     * signs in next (the person who opened it).
     */
    function forgetAccount() {
        reset({ keepFreshLink: true });
    }

    /** Sign out: everything goes. */
    function reset({ keepFreshLink = false } = {}) {
        presenterRun++;
        presenting = null;
        if (!(keepFreshLink && capturedNow && !offeredToAccount)) {
            clearPending(storage);
            capturedNow = false;
        }
        closeSheet();
        document.querySelectorAll("[data-add-link-share]").forEach((button) => button.remove());
    }

    return { enabled, capture, openPending, present, mountShare, forgetAccount, reset };
}

function escapeText(value) {
    return String(value ?? "").replace(/[&<>"']/g, (character) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[character]);
}
