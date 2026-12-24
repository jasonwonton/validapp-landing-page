// For You's sheets: the post's options (Not interested, Report), the report
// sheet with the iPhone's reasons and its thank-you (the comments: comments.js).
// Each is a <dialog class="ui-sheet"> so the app's Back handling closes it.

import { COPY, REPORT_DETAILS_MAX, REPORT_REASONS } from "./model.js";
import { ICONS, avatarMarkup, esc, onAvatarError } from "./view.js";
import { uiIcon } from "../ui-icons-more.js";

export function openSheet({ className = "", label, html, onReady = () => {} }) {
    const dialog = document.createElement("dialog");
    dialog.className = `ui-sheet fy-sheet ${className}`.trim();
    dialog.setAttribute("aria-label", label);
    dialog.innerHTML = html;
    const previousFocus = document.activeElement;
    return new Promise((resolve) => {
        let result = null;
        const done = (value) => { result = value; if (dialog.open) dialog.close(); };
        dialog.addEventListener("click", (event) => {
            if (event.target !== dialog) return;
            const box = dialog.getBoundingClientRect();
            if (event.clientX < box.left || event.clientX > box.right || event.clientY < box.top || event.clientY > box.bottom) done(null);
        });
        dialog.addEventListener("close", () => {
            dialog.remove();
            if (previousFocus instanceof HTMLElement && previousFocus.isConnected) previousFocus.focus({ preventScroll: true });
            resolve(result);
        }, { once: true });
        document.body.append(dialog);
        dialog.showModal();
        // Focus the sheet itself, not its first row, so every row looks the
        // same at rest; rows show a ring only for keyboard focus.
        dialog.tabIndex = -1;
        dialog.focus({ preventScroll: true });
        onReady({ dialog, done });
    });
}

/**
 * ForYouReportSheet: a reason sends at once; "Something else" asks for
 * details first. Errors show inline and the sheet stays open.
 * @param {(reason: string, details: string) => Promise<void>} submit
 * @returns {Promise<string|null>} the reason sent, or null
 */
export function reportSheet({ submit }) {
    const reasons = REPORT_REASONS.map((reason) => `<button class="fy-sheet-row fy-report-reason" type="button" data-fy-reason="${reason.value}">${uiIcon(reason.icon)}<span>${esc(reason.label)}</span><i class="fy-row-spinner" aria-hidden="true"></i>${reason.value === "other" ? uiIcon("next") : ""}</button>`).join("");
    return openSheet({
        className: "fy-report-sheet",
        label: COPY.reportTitle,
        html: `<div class="fy-sheet-body" data-fy-step="reasons">
            <header class="fy-report-heading">
                <div>
                    <h2>${COPY.reportTitle}</h2>
                    <p class="fy-sheet-subtitle">${COPY.reportSubtitle}</p>
                </div>
                <button class="fy-sheet-text-button" type="button" data-fy-close>${COPY.cancel}</button>
            </header>
            <div class="fy-report-reasons">${reasons}</div>
            <p class="fy-sheet-error" data-fy-error role="alert" hidden></p>
        </div>
        <form class="fy-sheet-body" data-fy-step="details" hidden>
            <div class="fy-sheet-header">
                <button class="fy-icon-button" type="button" data-fy-back aria-label="${COPY.reportBack}">${ICONS.back}</button>
                <h2>${esc(REPORT_REASONS.at(-1).label)}</h2>
                <span></span>
            </div>
            <textarea class="fy-report-details" maxlength="${REPORT_DETAILS_MAX}" rows="4" placeholder="${COPY.reportDetailsPlaceholder}" aria-label="${COPY.reportDetailsPlaceholder}"></textarea>
            <p class="fy-sheet-error" data-fy-error role="alert" hidden></p>
            <button class="danger-button fy-report-send" type="submit">${COPY.reportSend}</button>
        </form>`,
        onReady: ({ dialog, done }) => {
            const [reasonsStep, detailsStep] = dialog.querySelectorAll("[data-fy-step]");
            let busy = false;
            const showError = (step, message) => {
                const error = step.querySelector("[data-fy-error]");
                error.textContent = message || "";
                error.hidden = !message;
            };
            const send = async (reason, details, row) => {
                if (busy) return;
                busy = true;
                row?.classList.add("is-sending");
                showError(reasonsStep, "");
                showError(detailsStep, "");
                try {
                    await submit(reason, details);
                    done(reason);
                } catch (error) {
                    showError(reason === "other" ? detailsStep : reasonsStep, error?.userMessage || COPY.reportFailed);
                } finally {
                    busy = false;
                    row?.classList.remove("is-sending");
                }
            };
            dialog.addEventListener("click", (event) => {
                if (event.target.closest("[data-fy-close]")) return done(null);
                if (event.target.closest("[data-fy-back]")) {
                    detailsStep.hidden = true;
                    reasonsStep.hidden = false;
                    return reasonsStep.querySelector("[data-fy-reason]")?.focus({ preventScroll: true });
                }
                const row = event.target.closest("[data-fy-reason]");
                if (!row) return;
                if (row.dataset.fyReason === "other") {
                    reasonsStep.hidden = true;
                    detailsStep.hidden = false;
                    detailsStep.querySelector("textarea").focus({ preventScroll: true });
                    return;
                }
                void send(row.dataset.fyReason, "", row);
            });
            detailsStep.addEventListener("submit", (event) => {
                event.preventDefault();
                void send("other", detailsStep.querySelector("textarea").value, detailsStep.querySelector("button[type=submit]"));
            });
        },
    });
}

/** "Thanks. We'll review it." with the main account's block, as iOS. */
export function reportThanksSheet({ reason, blockLabel = null }) {
    return openSheet({
        className: "fy-thanks-sheet",
        label: COPY.reportThanks,
        html: `<div class="fy-sheet-body">
            <span class="fy-grabber" aria-hidden="true"></span>
            <h2>${COPY.reportThanks}</h2>
            ${reason === "self_harm" ? `<p class="fy-sheet-subtitle">${COPY.reportSelfHarm}</p>` : ""}
            ${blockLabel ? `<button class="fy-sheet-row is-destructive" type="button" data-fy-choice="block">${ICONS.hand}<span>${esc(blockLabel)}</span></button>` : ""}
            <button class="secondary-button fy-sheet-cancel" type="button" data-fy-choice="">${blockLabel ? COPY.cancel : COPY.ok}</button>
        </div>`,
        onReady: ({ dialog, done }) => {
            dialog.addEventListener("click", (event) => {
                const choice = event.target.closest("[data-fy-choice]");
                if (choice) done(choice.dataset.fyChoice || null);
            });
        },
    });
}

/** The author or a profile switch, never an automatic follow, switch or retry. */
export function followersOnlySheet(showing) {
    const title = "Followers only";
    return openSheet({
        className: "fy-thanks-sheet",
        label: title,
        html: `<div class="fy-sheet-body">
            <span class="fy-grabber" aria-hidden="true"></span>
            <h2>${title}</h2>
            <p class="fy-sheet-subtitle">To like this post, follow the creator from this profile or switch to one that already follows them.</p>
            <button class="primary-button" type="button" data-fy-choice="switch">Switch profile</button>
            <button class="secondary-button" type="button" data-fy-choice="creator">View creator</button>
            <button class="fy-sheet-text-button" type="button" data-fy-choice="">${COPY.cancel}</button>
        </div>`,
        onReady: ({ dialog, done }) => {
            showing.followersSheet = dialog;
            dialog.addEventListener("click", event => {
                const button = event.target.closest("[data-fy-choice]");
                if (button) done(button.dataset.fyChoice || null);
            });
        },
    }).finally(() => { showing.followersSheet = null; });
}

// The post already contains the only friends this viewer may see. A
// larger total is a count, never a reason to fetch a general likes list.
export function friendsLikedSheet(showing, { friends, total }) {
    const more = total - friends.length;
    const title = "Liked by your friends";
    return openSheet({
        className: "fy-friends-liked", label: title,
        html: `<div class="fy-sheet-body">
            <div class="fy-report-heading"><div><h2>${title}</h2>
                ${more ? `<small>and ${more} more ${more === 1 ? "friend" : "friends"}</small>` : ""}</div>
                <button type="button" class="fy-icon-button" aria-label="Close" data-close>${ICONS.close}</button>
            </div>
            ${friends.map((friend, index) => `<button type="button" class="fy-sheet-row" data-friend="${index}" data-haptic="selection">
                ${avatarMarkup(friend, { size: "liker" })}
                <span>${esc(friend.first_name || friend.username || "A friend")}
                ${friend.first_name && friend.username ? `<small>@${esc(friend.username)}</small>` : ""}</span>
                ${ICONS.heart}
            </button>`).join("")}
        </div>`,
        onReady({ dialog, done }) {
            showing.friendsSheet = dialog;
            dialog.addEventListener("error", onAvatarError, true);
            dialog.querySelector("[data-close]").onclick = () => done(null);
            dialog.addEventListener("click", event => {
                const row = event.target.closest("[data-friend]");
                if (row) done(friends[Number(row.dataset.friend)]);
            });
        },
    });
}
