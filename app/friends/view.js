// Friends and Add: the markup (styles in ./styles.css). Pure functions of the
// state index.js hands over; every word comes from model.js (the iOS copy).
// No inline styles (the CSP allows none).
//
// Hooks the controllers listen for:
//   Chats header   [data-open-friends], its count [data-friends-badge]
//   Friends page   [data-friends-action] close | dismiss-error | open-list | see-all | retry |
//                  see-suggestions | more-friends | clear-search | more-matches | retry-directory
//                  input [data-friends-search]
//                  [data-friends-act] follow | follow-back | remove-request | more | chat | dismiss
//                  (with data-person-id); [data-friends-person] opens a profile
//                  [data-friends-contacts] an empty place between Added you and Find friends
//                  for the contacts row (contacts/). page.js never draws in it or replaces it.
//   Friends list   [data-friends-list-action] close | retry | more; input [data-friends-list-search];
//                  [data-friends-list-act="unfriend"]; [data-friends-person]
//   Quick Add      [data-quick-add-act] hide | see-all | follow | follow-back | dismiss | open
//   Profile        [data-friend-profile-act] add | cancel | unfollow | remove | accept | chat

import { uiIcon } from "../ui-icons.js";
import { mediaImageMarkup } from "../media-url.js";
import { ACTION_ICONS } from "../safety/action-sheet-view.js";
import { PERSON_SAFETY_COPY } from "../safety/person-safety.js";
import {
    COPY, badgeText, cardName, compactTime, displayName, firstName, friendsTitle, handle,
    mutualFriends, profileLabel, profileTitle, quickAddLines, reasonText, requestDetails,
    requestPreview, requestsLayout, warningLines,
} from "./model.js";

export function escapeHTML(value) {
    return String(value ?? "").replace(/[&<>"']/g, (character) => ({
        "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
    })[character]);
}

const attr = escapeHTML;

// The iPhone's symbols for this page that the shared set (ui-icons.js, in the
// first load) has no match for: heavier, filled, or thinner than its own.
const ICONS = {
    // person.badge.plus: an outlined person, a filled disc with the plus cut out.
    add: [2.7, '<circle cx="9.7" cy="6" r="4"/><path d="M10.6 20.6H3.7c-1 0-1.6-.8-1.3-1.7 1-3.2 4-5.2 7.3-5.2.9 0 1.8.1 2.6.4"/><path fill="currentColor" fill-rule="evenodd" stroke="none" d="M18 11.6a5.8 5.8 0 1 1 0 11.6 5.8 5.8 0 0 1 0-11.6Zm-1 2.6v2.2h-2.2v2H17v2.2h2v-2.2h2.2v-2H19v-2.2Z"/>'],
    remove: [2.3, '<path d="m1.8 1.8 20.4 20.4M1.8 22.2 22.2 1.8"/>'],
    addBack: [2.3, '<path d="M1.6 13.6 8.6 22.4 22.4 1.8"/>'],
    expand: [3.6, '<path d="m2.2 6.6 9.8 9.8 9.8-9.8"/>'],
    again: [2.8, '<path d="M20.5 12a8.5 8.5 0 1 1-2.6-6.1L20.5 8.4M20.7 3v5.6h-5.6"/>'],
    clear: [0, '<path fill="currentColor" fill-rule="evenodd" d="M12 2a10 10 0 1 1 0 20 10 10 0 0 1 0-20ZM8.6 7.2 7.2 8.6l3.4 3.4-3.4 3.4 1.4 1.4 3.4-3.4 3.4 3.4 1.4-1.4-3.4-3.4 3.4-3.4-1.4-1.4-3.4 3.4Z"/>'],
    clock: [0, '<path fill="currentColor" fill-rule="evenodd" d="M12 2a10 10 0 1 1 0 20 10 10 0 0 1 0-20Zm-1 4v6.6l4.4 2.6 1-1.7-3.4-2V6Z"/>'],
};

export function icon(name) {
    const [width, paths] = ICONS[name];
    return `<svg class="ui-icon" data-ui-icon="friends-${name}" viewBox="0 0 24 24" fill="none" stroke="${width ? "currentColor" : "none"}" stroke-width="${width}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${paths}</svg>`;
}

/** A round face: the photo, or the first letter. */
export function faceMarkup(person, { url = null, size = "row", name = null } = {}) {
    const label = name ?? displayName(person);
    const letter = Array.from(String(label).replace(/^@/, ""))[0]?.toLocaleUpperCase() || "?";
    const image = url ? mediaImageMarkup([url], { alt: "", initials: letter }) : "";
    return `<span class="friends-face friends-face-${size}" aria-hidden="true">${image || `<span>${escapeHTML(letter)}</span>`}</span>`;
}

// MARK: - Chats header

/** The Chats header's Add friends button (ChatsTopBar), its red count hidden at 0. */
export function headerButtonMarkup({ label, count }) {
    const text = badgeText(count);
    return `<button class="chat-icon-button friends-header-button" type="button" data-open-friends aria-label="${attr(label)}" title="${attr(COPY.addFriendsHint)}">
        <span class="nav-icon-wrap">${uiIcon("person-badge-plus")}<span class="tab-badge friends-header-badge${text ? "" : " hidden"}" data-friends-badge aria-hidden="true">${escapeHTML(text)}</span></span>
    </button>`;
}

// MARK: - Pills

/** A row's pill (FriendAddButton). `act` is the data-*-act attribute name; `compact` where there is little room (a Story's header). */
export function pillMarkup(pill, { personId, act = "data-friends-act", busy = false, compact = false } = {}) {
    if (!pill || pill.kind === "none") return "";
    const size = compact ? " friends-pill-compact" : "";
    if (busy) return `<span class="friends-pill friends-pill-busy${size}" role="status" aria-label="${attr(COPY.loading)}"><span class="friends-spinner" aria-hidden="true"></span></span>`;
    const id = attr(personId);
    switch (pill.kind) {
    case "follow":
        return `<button class="friends-pill friends-pill-follow${size}" type="button" ${act}="follow" data-person-id="${id}" aria-label="${attr(pill.ariaLabel)}"${pill.disabled ? ` disabled aria-description="${attr(pill.ariaValue || "")}"` : ""}>${icon("add")}<span>${escapeHTML(pill.label)}</span></button>`;
    case "follow_back":
        return `<button class="friends-pill friends-pill-accept${size}" type="button" ${act}="follow-back" data-person-id="${id}" aria-label="${attr(pill.ariaLabel)}">${uiIcon("check")}<span>${escapeHTML(pill.label)}</span></button>`;
    default:
        return `<span class="friends-pill friends-pill-quiet${pill.kind === "unavailable" ? " friends-pill-unavailable" : ""}">${escapeHTML(pill.label)}</span>`;
    }
}

// MARK: - The Friends page

export function pageFrameMarkup() {
    return `<header class="detail-screen-header friends-screen-header">
        <button class="detail-back-button friends-back" type="button" data-friends-action="close" aria-label="Back" data-focus-on-open>${uiIcon("back")}</button>
        <h1 id="friendsScreenTitle">${escapeHTML(COPY.title)}</h1>
        <span aria-hidden="true"></span>
    </header>
    <div class="friends-page">
        <label class="friends-search"><span aria-hidden="true">${uiIcon("search")}</span><input type="search" data-friends-search placeholder="${attr(COPY.searchPrompt)}" aria-label="${attr(COPY.searchPrompt)}" autocomplete="off" autocapitalize="none" spellcheck="false" maxlength="64" enterkeyhint="search"><button class="friends-search-clear" type="button" data-friends-action="clear-search" aria-label="${attr(COPY.clearSearch)}" hidden>${icon("clear")}</button></label>
        <div class="friends-notices" data-friends-notices></div>
        <div class="friends-content" data-friends-content aria-live="polite"></div>
    </div>`;
}

/** The add-limit notice (clock) and the dismissible error banner. */
export function noticesMarkup({ limit, error }) {
    const limitMarkup = limit
        ? `<p class="friends-limit" data-friends-limit>${icon("clock")}<span>${escapeHTML(limit)}</span></p>` : "";
    const errorMarkup = error && error !== limit
        ? `<button class="friends-error" type="button" data-friends-action="dismiss-error" aria-description="${attr(COPY.dismissesMessage)}"><span class="friends-error-mark" aria-hidden="true">!</span><span>${escapeHTML(error)}</span>${uiIcon("close")}</button>` : "";
    return limitMarkup + errorMarkup;
}

export function spinnerMarkup() {
    return `<div class="friends-loading" role="status" aria-label="${attr(COPY.loading)}"><span class="friends-spinner" aria-hidden="true"></span></div>`;
}

export function emptyCardMarkup({ icon, title, detail = null, retry = false }) {
    return `<div class="friends-empty-card">
        <span class="friends-empty-icon" aria-hidden="true">${uiIcon(icon)}</span>
        <strong>${escapeHTML(title)}</strong>
        ${detail ? `<p>${escapeHTML(detail)}</p>` : ""}
        ${retry ? `<button class="secondary-button friends-retry" type="button" data-friends-action="retry">${escapeHTML(COPY.tryAgain)}</button>` : ""}
    </div>`;
}

function sectionTitle(text, count = null, { red = false, label = null } = {}) {
    const badge = count == null ? "" : red
        ? `<span class="tab-badge friends-count-badge" aria-hidden="true">${escapeHTML(badgeText(count))}</span>`
        : `<span class="friends-count-plain" aria-hidden="true">${escapeHTML(String(count))}</span>`;
    return `<h2 class="friends-section-title"${label ? ` aria-label="${attr(label)}"` : ""}>${escapeHTML(text)}${badge}</h2>`;
}

function warningBox(lines) {
    if (!lines.length) return "";
    return `<div class="friends-warning" role="note">${lines.map((line) => `<p>${escapeHTML(line)}</p>`).join("")}</div>`;
}

/**
 * One incoming request (ChatRequestRow): face, name, details, preview, warning, Remove / Add back, …
 * `badge`: the school email mark after the name, already markup.
 * A new follower's row says Follow back, and warns only when they are an adult (`warns`).
 */
export function requestRowMarkup(card, { face, busy = false, now = new Date(), badge = "", acceptLabel = COPY.addBack, warns = true }) {
    const id = attr(card.user_id);
    const name = cardName(card);
    const preview = requestPreview(card);
    const time = preview && card.latest_message_at ? compactTime(card.latest_message_at, now) : null;
    return `<article class="friends-card friends-request" data-friends-request="${id}">
        <button class="friends-request-person" type="button" data-friends-person="${id}">
            ${faceMarkup(card, { url: face, size: "large", name })}
            <span class="friends-person-text">
                <strong class="friends-name">${escapeHTML(name)}${badge}</strong>
                ${requestDetails(card).map((line) => `<small>${escapeHTML(line)}</small>`).join("")}
                ${preview ? `<span class="friends-preview"><span class="friends-preview-text">${escapeHTML(preview)}</span>${time ? `<span class="friends-preview-time"> · ${escapeHTML(time)}</span>` : ""}</span>` : ""}
            </span>
        </button>
        ${warningBox(warns ? warningLines(card) : [])}
        <div class="friends-request-actions">
            <button class="friends-decision friends-decision-remove" type="button" data-friends-act="remove-request" data-person-id="${id}" aria-label="${attr(`${COPY.remove} ${name}`)}" ${busy ? "disabled" : ""}>${icon("remove")}<span>${escapeHTML(COPY.remove)}</span></button>
            <button class="friends-decision friends-decision-accept" type="button" data-friends-act="follow-back" data-person-id="${id}" aria-label="${attr(`${acceptLabel} ${name}`)}" ${busy ? 'disabled aria-busy="true"' : ""}>${busy ? '<span class="friends-spinner" aria-hidden="true"></span>' : `${icon("addBack")}<span>${escapeHTML(acceptLabel)}</span>`}</button>
            <button class="friends-more" type="button" data-friends-act="more" data-person-id="${id}" aria-label="${attr(COPY.moreFor(name))}">${uiIcon("more")}</button>
        </div>
    </article>`;
}

/**
 * What waits on the viewer, three rows until See all. `rows`: how each is drawn
 * (requestRowMarkup, or a chat invitation's, chat/requests.js). `mixed`: a chat
 * invitation is among them, so "Added you" isn't true of all.
 */
export function requestsSectionMarkup({ rows, mixed = false, expanded }) {
    const layout = requestsLayout(rows.length, expanded);
    if (!layout.shown) return "";
    const title = mixed ? COPY.requestsMixedTitle : COPY.requestsTitle;
    return `<section class="friends-section friends-requests" aria-label="${attr(title)}">
        ${sectionTitle(title, rows.length, { red: true, label: COPY.requestsLabel(title, rows.length) })}
        ${rows.slice(0, layout.shown).map((draw) => draw()).join("")}
        ${layout.seeAll ? `<button class="friends-see-all" type="button" data-haptic="selection" data-friends-action="see-all"><span>${escapeHTML(COPY.seeAll(layout.seeAll))}</span>${icon("expand")}</button>` : ""}
    </section>`;
}

/** "Find friends": people to add, three of them until See all when you have friends. */
export function suggestionsSectionMarkup(rows, count) {
    return `<section class="friends-section friends-suggestions" aria-label="${attr(COPY.findFriends)}">
        ${sectionTitle(COPY.findFriends)}${rows}
        ${count ? `<button class="friends-see-all" type="button" data-haptic="selection" data-friends-action="see-suggestions"><span>${escapeHTML(COPY.seeAll(count))}</span>${icon("expand")}</button>` : ""}
    </section>`;
}

/** Where the contacts row goes (contacts/ fills it); it takes no room while empty. */
export const contactsSlotMarkup = () => '<div class="friends-contacts-slot" data-friends-contacts></div>';

/**
 * "Friends · 4" and every friend, a page at a time as the end comes into view.
 * `opensList`: the title is also the way to Followers and Following, for an
 * account that has them (it looks the same).
 */
export function inlineFriendsMarkup({ friends, total, faceOf, busyOf, openingId, chatAvailable, more, failed, opensList = false }) {
    const title = escapeHTML(friendsTitle(total));
    return `<section class="friends-section friends-inline">
        <h2 class="friends-section-title">${opensList ? `<button type="button" class="friends-inline-title" data-friends-action="open-list" aria-description="${attr(COPY.opensFriendsList)}">${title}</button>` : title}</h2>
        ${friends.map(friend => friendRowMarkup(friend, { face: faceOf(friend), busy: busyOf(friend), chatAvailable, opening: openingId === friend.user_id })).join("")}
        ${!more ? "" : failed
            ? `<button class="friends-see-all" type="button" data-friends-action="more-friends"><span>${escapeHTML(`${COPY.loadMoreFailed} ${COPY.tryAgain}`)}</span>${icon("again")}</button>`
            : `<div class="friends-loading" data-friends-more role="status" aria-label="${attr(COPY.loading)}"><span class="friends-spinner" aria-hidden="true"></span></div>`}
    </section>`;
}

/** A plain person row (PeoplePersonRow): face, name, @handle or school, then a trailing slot. */
export function personRowMarkup(person, { face, subtitle = null, trailing = "", opens = true, extraClass = "" }) {
    const id = attr(person.user_id);
    const name = displayName(person);
    const school = String(person.school_name || "").trim();
    const sub = subtitle ?? handle(person) ?? school;
    const body = `${faceMarkup(person, { url: face })}<span class="friends-person-text"><strong class="friends-name">${escapeHTML(name)}</strong>${sub ? `<small>${escapeHTML(sub)}</small>` : ""}${!subtitle && school && school !== sub ? `<small class="friends-school">${escapeHTML(school)}</small>` : ""}</span>`;
    return `<div class="friends-card friends-row ${extraClass}" data-friends-row="${id}">
        ${opens ? `<button class="friends-row-person" type="button" data-friends-person="${id}" aria-description="${attr(COPY.opensTheirProfile)}">${body}</button>` : `<span class="friends-row-person">${body}</span>`}
        <span class="friends-row-trailing">${trailing}</span>
    </div>`;
}

export function sentSectionMarkup({ people, faceOf }) {
    if (!people.length) return "";
    return `<section class="friends-section friends-sent" aria-label="${attr(`${COPY.sentRequestsTitle}, ${people.length}`)}">
        ${sectionTitle(COPY.sentRequestsTitle, people.length)}
        ${people.map((person) => personRowMarkup(person, {
            face: faceOf(person),
            trailing: `<span class="friends-pill friends-pill-quiet">${escapeHTML(COPY.requested)}</span>`,
        })).join("")}
    </section>`;
}

/** One suggestion (FriendSuggestionRow): reason, mutual friends, school, the pill and the X. */
export function suggestionRowMarkup(suggestion, { face, pill, busy }) {
    const id = attr(suggestion.user_id);
    const name = displayName(suggestion);
    const reason = reasonText(suggestion);
    const mutual = mutualFriends(suggestion.mutual_count);
    const school = String(suggestion.school_name || "").trim();
    return `<div class="friends-card friends-row friends-suggestion" data-friends-row="${id}">
        <button class="friends-row-person" type="button" data-friends-person="${id}" aria-description="${attr(COPY.opensTheirProfile)}">
            ${faceMarkup(suggestion, { url: face })}
            <span class="friends-person-text">
                <strong class="friends-name">${escapeHTML(name)}</strong>
                ${mutual || reason ? `<small>${escapeHTML(mutual || reason)}</small>` : ""}
                ${school ? `<small class="friends-school">${escapeHTML(school)}</small>` : ""}
            </span>
        </button>
        <span class="friends-row-trailing">
            ${pillMarkup(pill, { personId: suggestion.user_id, busy })}
            ${busy ? "" : `<button class="friends-dismiss" type="button" data-friends-act="dismiss" data-person-id="${id}" aria-label="${attr(COPY.hideSuggestion(name))}">${uiIcon("close")}</button>`}
        </span>
    </div>`;
}

/** A friend in the list or search (FriendRow): the Chat pill and the … */
function friendRowMarkup(friend, { face, busy, opening, chatAvailable }) {
    const name = displayName(friend);
    const id = attr(friend.user_id);
    const chat = `<button class="friends-pill friends-pill-chat" type="button" data-friends-act="chat" data-person-id="${id}" aria-label="${attr(COPY.chatWith(name))}" ${opening ? 'disabled aria-busy="true"' : ""}>${opening ? '<span class="friends-spinner" aria-hidden="true"></span>' : `${uiIcon("message-fill")}<span>${escapeHTML(COPY.chat)}</span>`}</button>`;
    const more = busy
        ? '<span class="friends-more-busy" role="status"><span class="friends-spinner" aria-hidden="true"></span></span>'
        : `<button class="friends-more" type="button" data-friends-act="more" data-person-id="${id}" aria-label="${attr(COPY.moreFor(name))}">${uiIcon("more")}</button>`;
    return personRowMarkup(friend, { face, trailing: (chatAvailable ? chat : "") + more });
}

export function searchResultsMarkup({ friends, people, loading, hasMore, directoryFailed, query, usernameNotFound, faceOf, pillOf, busyOf, openingId, chatAvailable }) {
    let html = "";
    if (friends.length) {
        html += sectionTitle(COPY.friendsSection);
        html += friends.map((friend) => friendRowMarkup(friend, { face: faceOf(friend), busy: busyOf(friend), chatAvailable, opening: openingId != null && String(openingId) === String(friend.user_id) })).join("");
    }
    if (people.length) {
        html += sectionTitle(COPY.peopleSection);
        html += people.map((person) => personRowMarkup(person, {
            face: faceOf(person), subtitle: handle(person) ?? (String(person.school_name || "").trim() || null),
            trailing: pillMarkup(pillOf(person), { personId: person.user_id, busy: busyOf(person) }), extraClass: "friends-found",
        })).join("");
    }
    if (hasMore) html += '<button class="secondary-button friends-retry" type="button" data-friends-action="more-matches">Load more</button>';
    if (directoryFailed) html += `<button class="secondary-button friends-retry" type="button" data-friends-action="retry-directory">${escapeHTML(COPY.tryAgain)}</button>`;
    if (!friends.length && !people.length && !directoryFailed) {
        html += loading ? spinnerMarkup() : emptyCardMarkup({
            icon: "search", title: COPY.noMatches,
            detail: usernameNotFound ? COPY.usernameNotFound(usernameNotFound) : COPY.noFriendsMatch(query),
        });
    }
    return `<div class="friends-search-results">${html}</div>`;
}

// MARK: - The friends list (MyFollowsScreen, Friends)

export function listFrameMarkup() {
    return `<header class="detail-screen-header friends-screen-header">
        <button class="detail-back-button friends-back" type="button" data-friends-list-action="close" aria-label="Back" data-focus-on-open>${uiIcon("back")}</button>
        <h1>${escapeHTML(COPY.title)}</h1>
        <span aria-hidden="true"></span>
    </header>
    <div class="friends-page friends-list-page">
        <div class="friends-segments friends-follow-tabs" role="tablist" aria-label="${attr(COPY.title)}" data-friends-list-tabs hidden></div>
        <p class="friends-explainer" data-friends-list-explainer>${escapeHTML(COPY.friendsExplainer)}</p>
        <label class="friends-search"><span aria-hidden="true">${uiIcon("search")}</span><input type="search" data-friends-list-search placeholder="${attr(COPY.listSearchPrompt)}" aria-label="${attr(COPY.listSearchPrompt)}" autocomplete="off" autocapitalize="none" spellcheck="false" maxlength="64" enterkeyhint="search"></label>
        <div class="friends-notices" data-friends-list-notices></div>
        <div class="friends-content" data-friends-list-content aria-live="polite"></div>
    </div>`;
}

// MARK: - Quick Add (QuickAddStrip)

export function quickAddCard(suggestion, { faceOf, pillOf, busyOf, intro = false }) {
    const id = attr(suggestion.user_id);
    const [first, second] = quickAddLines(suggestion);
    const pill = pillOf(suggestion);
    return `<article class="quick-add-card" data-quick-add-card="${id}">
        ${intro ? '<div class="quick-add-person">' : `<button class="quick-add-person" type="button" data-quick-add-act="open" data-person-id="${id}" aria-description="${attr(COPY.opensTheirProfile)}">`}
            ${faceMarkup(suggestion, { url: faceOf(suggestion), size: "quick" })}
            <strong class="friends-name">${escapeHTML(firstName(suggestion))}</strong>
            <small>${escapeHTML(first)}</small>
            <small class="quick-add-second">${escapeHTML(second)}</small>
        ${intro ? "</div>" : "</button>"}
        ${pillMarkup(pill, { personId: suggestion.user_id, act: "data-quick-add-act", busy: busyOf(suggestion) })}
        ${intro ? "" : `<button class="quick-add-dismiss" type="button" data-quick-add-act="dismiss" data-person-id="${id}" aria-label="${attr(COPY.hideSuggestion(displayName(suggestion)))}">${uiIcon("close")}</button>`}
    </article>`;
}

export function quickAddMarkup({ cards, limit, error, faceOf, pillOf, busyOf }) {
    const cardMarkup = suggestion => quickAddCard(suggestion, { faceOf, pillOf, busyOf });
    return `<header class="quick-add-header">
            <h2>${escapeHTML(COPY.quickAdd)}</h2>
            <button class="quick-add-hide" type="button" data-quick-add-act="hide" aria-label="${attr(COPY.hideQuickAdd)}" aria-description="${attr(COPY.hidesForAWeek)}">${escapeHTML(COPY.hide)}</button>
        </header>
        ${limit ? `<p class="quick-add-limit">${icon("clock")}<span>${escapeHTML(limit)}</span></p>` : ""}
        ${error ? `<p class="quick-add-error" role="status">${escapeHTML(error)}</p>` : ""}
        <div class="quick-add-rail">
            ${cards.map(cardMarkup).join("")}
            <button class="quick-add-card quick-add-see-all" type="button" data-quick-add-act="see-all" aria-label="${attr(COPY.seeAllSuggestions)}">
                <span class="quick-add-see-all-icon" aria-hidden="true">${uiIcon("group")}</span>
                <span>${escapeHTML(COPY.seeAllShort)}</span>
            </button>
        </div>`;
}

// MARK: - The profile's friend action

/** The button row under the profile header (ProfileFriendActions, classic layout). */
export function profileActionMarkup({ action, request, name, isPublic = false, busy = false, chatAvailable = false, opening = false, error = null }) {
    const title = profileTitle(action, { isPublic });
    const spinner = '<span class="friends-spinner" aria-hidden="true"></span>';
    const errorLine = error ? `<p class="friend-profile-error" role="status">${escapeHTML(error)}</p>` : "";
    switch (action) {
    case "loading":
        return `<div class="friend-profile-actions"><span class="friend-profile-placeholder" role="status" aria-label="${attr(COPY.loading)}">${spinner}</span></div>`;
    case "add":
        return `<div class="friend-profile-actions"><button class="primary-button friend-profile-button is-add" type="button" data-friend-profile-act="add" aria-label="${attr(profileLabel(action, name, { isPublic }))}" ${busy ? 'disabled aria-busy="true"' : ""}>${busy ? spinner : `${uiIcon(isPublic ? "plus" : "person-badge-plus")}<span>${escapeHTML(title)}</span>`}</button></div>${errorLine}`;
    case "requested":
    case "following":
        return `<div class="friend-profile-actions"><button class="secondary-button friend-profile-button is-quiet" type="button" data-friend-profile-act="${action === "following" ? "unfollow" : "cancel"}" aria-description="${attr(action === "following" ? COPY.unfollow : COPY.cancelYourRequest)}" ${busy ? 'disabled aria-busy="true"' : ""}>${busy ? spinner : `${uiIcon(action === "following" ? "check" : "clock")}<span>${escapeHTML(title)}</span>`}</button></div>${errorLine}`;
    case "accept":
        return `${request ? warningBox(warningLines(request)) : ""}<div class="friend-profile-actions is-pair">
            <button class="secondary-button friend-profile-button is-remove" type="button" data-friend-profile-act="remove" aria-label="${attr(COPY.removeLabel(name))}" ${busy ? "disabled" : ""}>${escapeHTML(COPY.remove)}</button>
            <button class="primary-button friend-profile-button is-accept" type="button" data-friend-profile-act="accept" aria-label="${attr(profileLabel(action, name))}" ${busy ? 'disabled aria-busy="true"' : ""}>${busy ? spinner : `${uiIcon("check")}<span>${escapeHTML(title)}</span>`}</button>
        </div>${errorLine}`;
    case "friends":
        return `<div class="friend-profile-actions is-friends">
            <span class="friend-profile-badge">${uiIcon("check")}<span>${escapeHTML(COPY.friendsBadge)}</span></span>
            ${chatAvailable ? `<button class="secondary-button friend-profile-button is-quiet" type="button" data-friend-profile-act="chat" aria-label="${attr(COPY.chatWith(name))}" ${opening ? 'disabled aria-busy="true"' : ""}>${opening ? spinner : `${uiIcon("message-fill")}<span>${escapeHTML(COPY.chat)}</span>`}</button>` : ""}
        </div>${errorLine}`;
    // Someone the viewer blocked: in place of Add and Chat (app.js asks, then unblocks).
    case "unblock":
        return `<div class="friend-profile-actions"><button class="secondary-button friend-profile-button is-quiet" type="button" data-block-classmate>${ACTION_ICONS.unblock}<span>${PERSON_SAFETY_COPY.unblock}</span></button></div>`;
    case "unavailable":
        return `<div class="friend-profile-actions"><span class="friend-profile-button is-unavailable" aria-disabled="true">${escapeHTML(title)}</span></div>`;
    default:
        return "";
    }
}

/** VisitorProfileLines: "✓ Friends · 3 mutual friends · Same school". */
export function relationLineMarkup({ isFriend, connection }) {
    const lines = [mutualFriends(connection?.mutual_count), connection?.same_school === true ? "Same school" : null].filter(Boolean);
    return [isFriend && `<b>✓ ${escapeHTML(COPY.friendsBadge)}</b>`, ...lines.map(escapeHTML)].filter(Boolean).join(" · ");
}

// MARK: - Followers | Following | Friends (MyFollowsScreen)

/** The switch at the top: "12 Followers", "Following", "4 Friends"… */
export function followTabsMarkup({ tabs, selected }) {
    return tabs.map(({ tab, title }) => `<button class="friends-segment${tab === selected ? " is-selected" : ""}" type="button" role="tab" aria-selected="${tab === selected}" data-friends-list-tab="${attr(tab)}">${escapeHTML(title)}</button>`).join("");
}

/**
 * One person (MyFollowPersonRow): photo, name and "· Follow back" for an add
 * you haven't answered, @username or why they're here, and the one button.
 */
export function followRowMarkup(row, { face, detail, label, busy, followBack }) {
    const person = row.person;
    const id = attr(person.user_id);
    const name = displayName(person);
    const sub = detail ?? handle(person) ?? (String(person.school_name || "").trim() || null);
    const back = followBack
        ? `<button class="friends-name-link" type="button" data-friends-list-act="follow-back" data-person-id="${id}" aria-label="${attr(COPY.followBackLabel(name))}">· ${escapeHTML(COPY.followBack)}</button>` : "";
    const trailing = busy
        ? '<span class="friends-spinner" aria-hidden="true"></span>'
        : label ? `<button class="friends-pill friends-pill-quiet friends-pill-button" type="button" data-friends-list-act="row" data-person-id="${id}" aria-label="${attr(`${label}, ${name}`)}">${escapeHTML(label)}</button>` : "";
    return `<div class="friends-card friends-row friends-follow-row" data-friends-row="${id}" data-follow-kind="${attr(row.kind)}">
        <button class="friends-row-person" type="button" data-friends-person="${id}" aria-description="${attr(COPY.opensTheirProfile)}">${faceMarkup(person, { url: face })}<span class="friends-person-text"><strong class="friends-name">${escapeHTML(name)}</strong>${sub ? `<small>${escapeHTML(sub)}</small>` : ""}</span></button>
        ${back ? `<span class="friends-follow-back">${back}</span>` : ""}
        <span class="friends-row-trailing">${trailing}</span>
    </div>`;
}

export function followContentMarkup({ phase, rows, empty, failedText, query, noMatchesText, rowOf, hasMore, moreFailed, loadingMore }) {
    if (phase === "loading" && !rows.length) return spinnerMarkup();
    if (phase === "failed" && !rows.length) {
        return `<div class="friends-empty-card">
            <span class="friends-empty-icon" aria-hidden="true">${uiIcon("person")}</span>
            <strong>${escapeHTML(failedText)}</strong>
            <button class="secondary-button friends-retry" type="button" data-friends-list-action="retry">${escapeHTML(COPY.tryAgain)}</button>
        </div>`;
    }
    if (!rows.length) {
        if (query && hasMore && !moreFailed) return spinnerMarkup();
        return query
            ? emptyCardMarkup({ icon: "search", title: COPY.noMatches, detail: noMatchesText })
            : emptyCardMarkup(empty);
    }
    const more = hasMore && !query
        ? loadingMore ? spinnerMarkup()
            : moreFailed ? `<p class="friends-more-failed">${escapeHTML(COPY.loadMoreFailed)} <button class="friends-link-button" type="button" data-friends-list-action="more">${escapeHTML(COPY.tryAgain)}</button></p>`
                : '<div class="friends-sentinel" data-friends-list-sentinel aria-hidden="true"></div>'
        : "";
    return `<div class="friends-list friends-follows-list">${rows.map(rowOf).join("")}</div>${more}`;
}
