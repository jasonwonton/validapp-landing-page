// Contacts on the web: the markup (styles in ./styles.css). Pure functions of
// what flow.js and screen.js hand over; every word comes from model.js. A
// phone number is never in the markup: rows carry an id made for this tab.
//
// Hooks:
//   the sheet        [data-contacts-action] choose | not-now | done | retry | invite-friends
//   the screen       [data-contacts-action] back | choose | tab (data-tab) | switch | reload | more | invite-friends
//                    invite-picked | stop-inviting
//   a friend's row   [data-add-slot] Add (friends/rows.js), [data-contacts-profile]
//   anyone else's    [data-contacts-invite], or on the screen [data-contacts-pick] with a number to text

import { uiIcon } from "../ui-icons-more.js";
import { mediaImageMarkup } from "../media-url.js";
import { COPY, countsLine, initials } from "./model.js";

export function escapeHTML(value) {
    return String(value ?? "").replace(/[&<>"']/g, (character) => ({
        "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
    })[character]);
}

/** The upload note, from the server when it has one, and the Privacy Policy (ContactsUploadDisclosure). */
export function noteMarkup(note) {
    return `${escapeHTML(String(note || "").trim() || COPY.note)} <a href="../privacy-policy.html" target="_blank">Privacy Policy</a>`;
}

const action = (name, className, label, disabled = false) => `<button class="${className}" type="button" data-contacts-action="${name}"${disabled ? " disabled" : ""}>${escapeHTML(label)}</button>`;

/** The link stays a link, so Chrome opens straight from the tap. */
const chromeButton = (href) => `<a class="primary-button contacts-chrome-link" href="${escapeHTML(href)}">${escapeHTML(COPY.openInChrome)}</a>`;

export function askMarkup({ note }) {
    return `<div class="contacts-ask">
        <span class="contacts-ask-icon" aria-hidden="true">${uiIcon("person-2-fill")}</span>
        <h2 id="contactsSheetTitle" tabindex="-1">${escapeHTML(COPY.askTitle)}</h2>
        <p>${escapeHTML(COPY.askBody)}</p>
        <p class="contacts-note">${noteMarkup(note)}</p>
        ${action("choose", "primary-button", COPY.choose)}
        ${action("not-now", "text-button contacts-quiet", COPY.notNow)}
    </div>`;
}

/** A browser with no contact picker: Chrome on Android, today's invite share elsewhere. */
export function noPickerMarkup({ chromeHref = null, reward = "" }) {
    return `<div class="contacts-ask">
        <span class="contacts-ask-icon" aria-hidden="true">${uiIcon("person-2-fill")}</span>
        <h2 id="contactsSheetTitle" tabindex="-1">${escapeHTML(COPY.askTitle)}</h2>
        <p>${escapeHTML(chromeHref ? COPY.useChrome : COPY.noPicker)}</p>
        ${reward}
        ${chromeHref ? `${chromeButton(chromeHref)}<small>${escapeHTML(COPY.signInAgain)}</small>` : ""}
        ${action("invite-friends", chromeHref ? "secondary-button" : "primary-button", COPY.inviteFriends)}
        ${action("not-now", "text-button contacts-quiet", COPY.notNow)}
    </div>`;
}

/** The picked friends' sheet: its list and status change in place, so nothing jumps. */
export function picksFrameMarkup() {
    return `<div class="contacts-picks">
        <header class="contacts-picks-header">
            <span aria-hidden="true"></span>
            <h2 id="contactsSheetTitle" tabindex="-1">${escapeHTML(COPY.selected)}</h2>
            ${action("done", "contacts-done", COPY.done)}
        </header>
        <div class="contacts-status" role="status" data-contacts-status></div>
        <div class="contacts-list" data-contacts-list></div>
        <footer class="contacts-bar">${action("choose", "secondary-button", COPY.chooseMore)}</footer>
    </div>`;
}

/** `message` is the server's (the daily limit, a suspended or paused account): trying again can't work, so it has no button. */
export function statusMarkup({ phase, message = "" }) {
    if (phase === "checking") return `<p class="contacts-checking"><span class="contacts-spinner" aria-hidden="true"></span>${escapeHTML(COPY.checking)}</p>`;
    if (phase === "failed") return `<div class="contacts-failed"><p>${escapeHTML(message || COPY.failed)}</p>${message ? "" : action("retry", "primary-button", COPY.tryAgain)}</div>`;
    return "";
}

function face(name, url) {
    const letters = initials(name) || "V";
    const image = url ? mediaImageMarkup([url], { initials: letters }) : "";
    return `<span class="contacts-face" aria-hidden="true">${image || `<span>${escapeHTML(letters)}</span>`}</span>`;
}

function rowMarkup({ name, avatar = null, lines = [], trailing = "", profile = null, pick = false, key }) {
    const copy = `${face(name, avatar)}<span class="contacts-copy"><strong>${escapeHTML(name)}</strong>${lines.filter(Boolean).map((line) => `<small>${escapeHTML(line)}</small>`).join("")}</span>`;
    // The whole row is the target. screen.js sets who is picked, so a tap redraws nothing.
    if (pick) return `<li class="contacts-row" data-key="${escapeHTML(key)}"><button class="contacts-person contacts-pick" type="button" role="checkbox" aria-checked="false" data-contacts-pick="${escapeHTML(key)}">${copy}<span class="contacts-mark" aria-hidden="true">${uiIcon("check")}</span></button></li>`;
    return `<li class="contacts-row" data-key="${escapeHTML(key)}">${profile
        ? `<button class="contacts-person" type="button" data-contacts-profile="${escapeHTML(profile)}">${copy}</button>`
        : `<span class="contacts-person">${copy}</span>`}${trailing}</li>`;
}

/** A friend on Valid: their photo, and Add (friends/rows.js). */
export function friendRowMarkup(friend, { avatar, opens = false }) {
    return rowMarkup({
        key: `friend-${friend.id}`, name: friend.name, avatar, trailing: `<span class="add-slot" data-add-slot="${escapeHTML(friend.id)}" hidden></span>`, profile: opens ? friend.id : null,
        lines: [friend.school, countsLine(friend)],
    });
}

export function invitePillMarkup({ id, name, invited }) {
    return invited
        ? `<span class="contacts-invited">${escapeHTML(COPY.invited)}</span>`
        : `<button class="contacts-invite" type="button" data-contacts-invite="${escapeHTML(id)}" aria-label="${escapeHTML(`${COPY.invite} ${name}`)}">${escapeHTML(COPY.invite)}</button>`;
}

export function inviteRowMarkup({ id, name, invited = false, invites = true, lines = [] }) {
    return rowMarkup({ key: id, name, lines, trailing: invites ? invitePillMarkup({ id, name, invited }) : "" });
}

/** Someone who can be texted from here: a circle to pick them. */
export const pickRowMarkup = ({ id, name, lines = [] }) => rowMarkup({ key: id, name, lines, pick: true });

/** "Invite 3"; once one of them has been to Messages, the next by name, and a way to stop. */
export function inviteBarMarkup({ waiting, inviting, busy }) {
    const label = `${COPY.invite} ${inviting ? waiting[0].name : waiting.length.toLocaleString()}`;
    return `<div class="contacts-invite-bar">${inviting ? action("stop-inviting", "text-button contacts-quiet", COPY.notNow) : ""}<button class="primary-button" type="button" data-contacts-action="invite-picked"${busy ? ' aria-busy="true"' : ""}><span>${escapeHTML(label)}</span></button></div>`;
}

export function sectionMarkup(title, rows) {
    if (!rows.length) return "";
    const heading = title ? `<h3>${escapeHTML(title)}</h3>` : "";
    return `<section class="contacts-section"${title ? ` aria-label="${escapeHTML(title)}"` : ""}>${heading}<ul>${rows.join("")}</ul></section>`;
}

// MARK: - Settings > Contacts (ConnectionsView)

export function screenFrameMarkup() {
    return `<header class="detail-screen-header">
        <button class="detail-back-button" type="button" data-contacts-action="back" aria-label="Back" data-focus-on-open>${uiIcon("back")}</button>
        <strong>${escapeHTML(COPY.title)}</strong>
    </header>
    <div class="contacts-page">
        <div data-contacts-switch></div>
        <div data-contacts-tabs></div>
        <div class="contacts-content" data-contacts-content aria-live="polite"></div>
    </div>
    <footer class="contacts-bar" data-contacts-bar hidden></footer>`;
}

export function switchMarkup({ enabled, saving, failed }) {
    return `<button class="contacts-switch" type="button" role="switch" aria-checked="${enabled}" data-contacts-action="switch" aria-describedby="contactsSwitchDetail"${saving ? ' aria-busy="true"' : ""}>
        <span><strong>${escapeHTML(COPY.switchTitle)}</strong><small id="contactsSwitchDetail">${escapeHTML(COPY.switchDetail)}</small></span>
        <span class="settings-switch" aria-hidden="true"><span></span></span>
    </button>${failed ? `<p class="contacts-inline-error" role="status">${escapeHTML(COPY.switchFailed)}</p>` : ""}`;
}

export function tabsMarkup({ tab, notOnValid, onValid }) {
    const button = (name, label, count) => `<button type="button" role="tab" aria-selected="${tab === name}" data-contacts-action="tab" data-tab="${name}">${escapeHTML(`${label} (${count.toLocaleString()})`)}</button>`;
    return `<div class="contacts-tabs" role="tablist">${button("on", "On Valid", onValid)}${button("not-on", "Not on Valid", notOnValid)}</div>`;
}

export const loadingMarkup = () => `<p class="contacts-empty"><span class="contacts-spinner" aria-hidden="true"></span>${escapeHTML(COPY.loading)}</p>`;

export function emptyMarkup({ icon = "person-2-fill", title = "", detail = "", buttons = "", extra = "" }) {
    return `<div class="contacts-empty">${uiIcon(icon)}${title ? `<strong>${escapeHTML(title)}</strong>` : ""}<p>${escapeHTML(detail)}</p>${buttons}${extra}</div>`;
}

export const buttonMarkup = { action, chrome: chromeButton };

/** Aura for friends who join (the web's invite card). */
export function rewardMarkup(status) {
    if (!status) return "";
    const goal = Math.max(1, Number(status.aura_reward_goal || 1));
    const progress = Math.max(0, Math.min(goal, Number(status.aura_reward_progress || 0)));
    const remaining = Math.max(0, Number(status.remaining || 0));
    return `<div id="inviteRewardCard" class="invite-reward-card" aria-live="polite"><div><span class="eyebrow">INVITE REWARDS</span><strong>${status.aura_reward_max_reached ? "Reward complete" : `Get ${goal} friends to join · +${Number(status.aura_reward_amount || 0).toLocaleString()} aura`}</strong></div>
        <progress class="invite-reward-progress" max="${goal}" value="${progress}" aria-label="Qualifying invites"></progress>
        <small>${progress} / ${goal} qualifying · ${remaining} invite ${remaining === 1 ? "unlock" : "unlocks"} left today</small></div>`;
}
