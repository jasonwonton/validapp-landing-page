// The people suggested for the God Mode card's empty invite slots
// (ProfileInviteTracker, ProfileInviteTrackerView). Loaded by app.js with the
// account's contacts; a slot carries a contact's key, never a number.

const TINTS = 5;

/**
 * ProfileGodModeModel.suggestions: the invite list's own order, without anyone
 * invited from a suggestion before. Someone invited from this card keeps the slot.
 */
export function suggestions(ranked, { keyOf, invitedBefore, invitedHere, limit }) {
    return ranked.filter((contact) => invitedHere.has(keyOf(contact)) || !invitedBefore.has(keyOf(contact))).slice(0, limit);
}

/** ProfileInviteSlotView.tint: a colour per contact, the same on every draw. */
export function tint(key) {
    let sum = 0;
    for (const character of String(key)) sum = (sum * 31 + character.codePointAt(0)) & 0xFFFF;
    return sum % TINTS;
}

/** "Maya Lopez" is Maya, ML. */
export function slotName(name) {
    const words = String(name).split(" ").filter(Boolean);
    return { first: words[0] || "", initials: words.slice(0, 2).map((word) => Array.from(word)[0]).join("").toUpperCase() };
}

/** ProfileInviteSlotView.suggested; `name` as shown (cleaned). */
export function slotMarkup({ key, name, invited }, escapeHTML) {
    const { first, initials } = slotName(name);
    return `<button type="button" class="invite-suggested" data-profile-invite-contact="${escapeHTML(key)}" aria-label="${escapeHTML(invited ? `${first}, Invited` : `Invite ${first}`)}" ${invited ? "disabled" : ""}><i data-tint="${tint(key)}">${escapeHTML(initials)}</i><em>${escapeHTML(first)}</em><em${invited ? ">Invited" : ' class="invite-pill">Invite'}</em></button>`;
}

/** ProfileInvitePickLink, for an account with contacts. */
export function pickLinkMarkup(suggested) {
    return `<button type="button" class="invite-pick" data-profile-invite-list>${suggested ? "pick someone else" : "pick from your contacts"}</button>`;
}
