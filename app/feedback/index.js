// The feedback sheet (iOS BoostFeedbackSheet.swift) and the check-in that asks
// for it after a boost, a school question or God Mode (BoostSentimentModal.swift,
// FeedbackPromptManager.swift). Loaded on demand.

import { uiIcon } from "../ui-icons.js";
import { userMessage } from "../user-message.js";
import { markRepliesSeen } from "./seen.js";

const CHECKED_IN_KEY = "valid:feedback:checked-in";
const PHOTO_MAX_SIDE = 1600;
const HISTORY_CARDS = 20;
const HISTORY_REPLIES = 5;
const BAD_PHOTO = "We couldn't use that photo. Please choose another one.";

export const escapeHTML = (value) => String(value ?? "").replace(/[&<>"']/g, (character) => `&#${character.charCodeAt(0)};`);
const chevron = '<svg class="ui-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m9 5 7 7-7 7"/></svg>';
const spinner = '<span class="play-spinner" aria-hidden="true"></span>';

let stylesheet = null;
export function ensureStylesheet() {
    if (stylesheet) return stylesheet;
    const link = document.createElement("link");
    link.rel = "stylesheet";
    link.href = new URL("./styles.css", import.meta.url).href;
    link.dataset.feedbackStyles = "";
    stylesheet = new Promise((resolve) => { link.onload = link.onerror = resolve; });
    document.head.append(link);
    return stylesheet;
}

export function shortDate(value) {
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? "" : date.toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
}

/** BoostFeedbackSheet.preparePhotoForUpload: at most 1600 px, on white, JPEG .82. */
async function preparePhoto(file) {
    const url = URL.createObjectURL(file);
    try {
        const image = new Image();
        image.src = url;
        await image.decode();
        const scale = Math.min(1, PHOTO_MAX_SIDE / Math.max(image.naturalWidth, image.naturalHeight));
        const canvas = document.createElement("canvas");
        canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
        canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
        const context = canvas.getContext("2d");
        context.fillStyle = "#fff";
        context.fillRect(0, 0, canvas.width, canvas.height);
        context.drawImage(image, 0, 0, canvas.width, canvas.height);
        const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", .82));
        if (!blob) throw new Error(BAD_PHOTO);
        return new File([blob], "feedback.jpg", { type: "image/jpeg" });
    } finally { URL.revokeObjectURL(url); }
}

function historyCard(item, highlighted) {
    const responses = Array.isArray(item.responses) ? item.responses.slice(-HISTORY_REPLIES) : [];
    const target = String(item.id) === String(highlighted);
    return `<article class="feedback-history-card ${target ? "notification-target" : ""}" data-feedback-history="${escapeHTML(item.id)}" tabindex="-1">
        <header><time datetime="${escapeHTML(item.created_at)}">${escapeHTML(shortDate(item.created_at))}</time>${item.notice_type === "question_report_moderation" ? "<span>Report update</span>" : responses.length ? "" : `<span>${uiIcon("check")}Sent</span>`}</header>
        <p>${escapeHTML(item.feedback_text)}</p>
        ${item.photo_url ? `<img src="${escapeHTML(item.photo_url)}" loading="lazy" decoding="async" alt="">` : ""}
        ${responses.map((response) => `<div class="feedback-team-response"><header><strong>${uiIcon("seal-check")}Valid team</strong><time datetime="${escapeHTML(response.created_at)}">${escapeHTML(shortDate(response.created_at))}</time></header><p>${escapeHTML(response.response_text)}</p></div>`).join("")}
    </article>`;
}

export function openFeedbackSheet({ getAPI, current, feedbackId = null }) {
    ensureStylesheet();
    document.querySelector("#feedbackDialog")?.close();
    const dialog = document.createElement("dialog");
    dialog.id = "feedbackDialog";
    dialog.className = "feedback-sheet";
    dialog.setAttribute("aria-labelledby", "feedbackDialogTitle");
    dialog.innerHTML = `<form novalidate>
        <header class="feedback-toolbar"><button type="button" data-feedback-close>Close</button><h2 id="feedbackDialogTitle">Feedback</h2><button type="submit" data-feedback-send disabled>Send</button></header>
        <div class="feedback-scroll">
            <p class="feedback-intro" id="feedbackIntro">We read every note. Tell us what could be better and the team will jump on it.</p>
            <textarea id="feedbackText" maxlength="2000" aria-labelledby="feedbackIntro"></textarea>
            <div class="feedback-photo"><span>Photo (optional)</span><div data-feedback-photo></div><input id="feedbackPhoto" type="file" accept="image/*" aria-label="Add a photo" hidden></div>
            <p class="feedback-contact">Want a quicker response? DM us at <a href="https://www.instagram.com/play_valid/" target="_blank" rel="noopener">@play_valid</a> on Instagram or email <a href="mailto:support@validapp.lol">support@validapp.lol</a>.</p>
            <a class="feedback-support" href="mailto:support@validapp.lol?subject=Valid%20Safety%20and%20Support">${uiIcon("shield-check")}<span><strong>Safety &amp; Support</strong><small>Report a safety issue or get help with your account</small></span>${chevron}</a>
            <p class="feedback-error" role="alert" hidden></p>
            <section class="feedback-history" aria-labelledby="feedbackHistoryTitle"><h3 id="feedbackHistoryTitle">Your feedback</h3><div data-feedback-list></div></section>
        </div>
    </form>`;
    const find = (selector) => dialog.querySelector(selector);
    const text = find("#feedbackText"), send = find("[data-feedback-send]"), picker = find("#feedbackPhoto");
    const photoHost = find("[data-feedback-photo]"), errorLine = find(".feedback-error"), list = find("[data-feedback-list]");
    let photo = null, photoURL = null, loadingPhoto = false, sending = false, historyRead = 0;
    const open = () => dialog.open && current();

    const setError = (message = "") => {
        errorLine.textContent = message;
        errorLine.hidden = !message;
        if (message) errorLine.scrollIntoView({ block: "nearest" });
    };
    function render() {
        send.disabled = sending || loadingPhoto || !text.value.trim();
        send.innerHTML = sending ? spinner : "Send";
        send.setAttribute("aria-label", "Send");
        find("[data-feedback-close]").disabled = sending;
    }
    function renderPhoto() {
        URL.revokeObjectURL(photoURL);
        photoURL = photo ? URL.createObjectURL(photo) : null;
        photoHost.innerHTML = photo
            ? `<div class="feedback-photo-attached"><img src="${photoURL}" width="72" height="72" decoding="async" alt=""><span><strong>Photo attached</strong><button type="button" data-feedback-remove-photo>Remove photo</button></span></div>`
            : `<button class="feedback-add-photo" type="button" data-feedback-add-photo ${loadingPhoto ? "disabled" : ""}>${loadingPhoto ? `${spinner}Adding photo…` : `${uiIcon("photo")}Add a photo`}</button>`;
        render();
    }
    async function choosePhoto() {
        const file = picker.files[0];
        picker.value = "";
        if (!file) return;
        loadingPhoto = true;
        setError();
        renderPhoto();
        const prepared = await preparePhoto(file).catch(() => null);
        if (!open()) return;
        loadingPhoto = false;
        photo = prepared;
        if (!prepared) setError(BAD_PHOTO);
        renderPhoto();
    }
    async function loadHistory() {
        const read = ++historyRead;
        list.innerHTML = `<p class="feedback-loading" role="status">${spinner}Loading your feedback…</p>`;
        try {
            const answer = await getAPI().getFeedbackHistory(feedbackId);
            if (read !== historyRead || !open()) return;
            const history = Array.isArray(answer?.feedback) ? answer.feedback : [];
            const target = history.find((item) => String(item.id) === String(feedbackId));
            const shown = history.slice(0, HISTORY_CARDS);
            if (target && !shown.includes(target)) shown[shown.length - 1] = target;
            list.innerHTML = shown.length ? shown.map((item) => historyCard(item, feedbackId)).join("")
                : `<p class="feedback-history-note">Nothing here yet. Your notes and our replies will stay here.</p>`;
            // Read here: no "We got back to you" card for these.
            markRepliesSeen(getAPI().user?.id, shown.flatMap((item) => (item.responses || []).slice(-HISTORY_REPLIES).map((reply) => reply.id)));
            const card = target && list.querySelector(".notification-target");
            if (card) requestAnimationFrame(() => {
                card.scrollIntoView({ block: "nearest" });
                card.focus({ preventScroll: true });
            });
        } catch (error) {
            if (read !== historyRead || !open()) return;
            list.innerHTML = `<div class="feedback-history-note"><strong>Couldn't load your feedback</strong><small>${escapeHTML(userMessage(error))}</small><button type="button" data-feedback-retry>Try again</button></div>`;
        }
    }

    text.addEventListener("input", () => { setError(); render(); });
    picker.addEventListener("change", choosePhoto);
    dialog.addEventListener("cancel", (event) => { if (event.target === dialog && sending) event.preventDefault(); });
    dialog.addEventListener("click", (event) => {
        if (event.target.closest("[data-feedback-close]")) dialog.close();
        if (event.target.closest("[data-feedback-add-photo]")) picker.click();
        if (event.target.closest("[data-feedback-remove-photo]") && !sending) { photo = null; renderPhoto(); }
        if (event.target.closest("[data-feedback-retry]")) void loadHistory();
    });
    dialog.addEventListener("submit", async (event) => {
        event.preventDefault();
        const note = text.value.trim();
        if (sending || loadingPhoto || !note) return;
        sending = true;
        setError();
        render();
        try {
            await getAPI().submitFeedback(note, photo);
            dialog.close();
        } catch (error) {
            if (!open()) return;
            sending = false;
            render();
            setError(userMessage(error));
        }
    });
    const signedOut = () => dialog.close();
    addEventListener("valid:signed-out", signedOut);
    dialog.addEventListener("close", () => {
        removeEventListener("valid:signed-out", signedOut);
        URL.revokeObjectURL(photoURL);
        dialog.remove();
    }, { once: true });
    renderPhoto();
    document.body.append(dialog);
    dialog.showModal();
    // The Close button takes first focus otherwise, with its ring; the keyboard waits for a tap, as on iPhone.
    dialog.tabIndex = -1;
    dialog.focus({ preventScroll: true });
    void loadHistory();
}

/** FeedbackPromptManager.registerPurchase: once answered it never returns on this browser. */
export function checkIn({ getAPI, current }) {
    try { if (localStorage.getItem(CHECKED_IN_KEY)) return; } catch (_) { return; }
    if (!current() || document.querySelector(".feedback-checkin")) return;
    ensureStylesheet();
    const dialog = document.createElement("dialog");
    dialog.className = "ui-sheet feedback-checkin";
    dialog.setAttribute("aria-labelledby", "feedbackCheckinTitle");
    dialog.innerHTML = `<div>
        <img src="../assets/valid-logo.webp" width="96" height="96" decoding="async" alt="">
        <h2 id="feedbackCheckinTitle">How are we doing?</h2>
        <p>Give us a quick vibe check so we can keep leveling up Valid.</p>
        <div class="feedback-checkin-actions"><button type="button" data-checkin="done">Loving it 😍</button><button type="button" data-checkin="done">Needs work</button><button type="button" data-checkin="later">Maybe later</button></div>
    </div>`;
    dialog.addEventListener("click", (event) => {
        const answer = event.target.closest("[data-checkin]")?.dataset.checkin;
        if (!answer && event.target !== dialog) return;
        dialog.close();
        if (answer !== "done" || !current()) return;
        try { localStorage.setItem(CHECKED_IN_KEY, "1"); } catch (_) { /* asked again */ }
        // "Loving it" opens the App Store's rating on iPhone the first time and
        // this sheet afterwards; a browser has no store rating to open.
        openFeedbackSheet({ getAPI, current });
    });
    const signedOut = () => dialog.close();
    addEventListener("valid:signed-out", signedOut);
    dialog.addEventListener("close", () => { removeEventListener("valid:signed-out", signedOut); dialog.remove(); }, { once: true });
    document.body.append(dialog);
    dialog.showModal();
}
