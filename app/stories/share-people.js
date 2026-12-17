// Who a Story can be sent to: classmates, plus registered contacts when the
// sender owns the Story, minus anyone blocked. iOS:
// Services/Stories/StorySharePerson.swift (`candidates`, `closeness`,
// `subtitle`) and ChatPersonCandidate.Closeness (the order every picker uses).

const idOf = (person) => String(person?.user_id ?? person?.id ?? "");

function profileName(profile) {
    return `${profile.first_name || ""} ${profile.last_name || ""}`.trim();
}

/** StorySharePerson(profile:isContact:). */
function fromProfile(profile, isContact) {
    return {
        id: idOf(profile),
        displayName: profileName(profile),
        username: profile.username || null,
        avatarURL: profile.profile_picture_url_thumb || profile.profile_picture_url || null,
        schoolName: profile.school_name || null,
        isContact,
        savedYou: false,
    };
}

/** StorySharePerson(contact:): only a contact on Valid; "Contact" when it has no name. */
function fromContact(contact) {
    if (!contact?.is_six7_user || !contact.user_id) return null;
    const name = String(contact.name || "").trim();
    return {
        id: String(contact.user_id),
        displayName: name || "Contact",
        username: null,
        avatarURL: contact.profile_picture_url || null,
        schoolName: contact.school_name || null,
        isContact: true,
        savedYou: false,
    };
}

// ChatPersonCandidate.Closeness: both saved, you saved, saved you, classmate.
function closeness(person) {
    if (person.isContact && person.savedYou) return 0;
    if (person.isContact) return 1;
    if (person.savedYou) return 2;
    return 3;
}

/** "@username", else the school, else "In your contacts". */
export function sharePersonSubtitle(person) {
    if (person.username) return `@${person.username}`;
    return person.schoolName || "In your contacts";
}

export function sharePersonSearchText(person) {
    return `${person.displayName} ${person.username || ""} ${person.schoolName || ""}`.toLowerCase();
}

/**
 * The people a Story can go to, in the pickers' order. The four lists load in
 * parallel; only the classmates are required (a failure there throws).
 * @param {{ classmates: Promise<any>, contacts: Promise<any[]>, blocked: Promise<any[]>, savedYou: Promise<string[]>,
 *           userId: string, storyOwnerUserId: string, includesContacts?: boolean }} sources
 */
export async function storyShareCandidates({ classmates, contacts, blocked, savedYou, userId, storyOwnerUserId, includesContacts = true }) {
    const [classmateResult, contactRows, blockedRows, savedYouIds] = await Promise.all([
        classmates,
        Promise.resolve(contacts).catch(() => []),
        // Blocked people must never be offered: no block list, no list (StorySharePerson.candidates
        // falls back to the phone's saved list; the web has no saved list to fall back on).
        Promise.resolve(blocked),
        Promise.resolve(savedYou).catch(() => []),
    ]);
    const classmateRows = Array.isArray(classmateResult) ? classmateResult : classmateResult?.items || classmateResult?.classmates || [];
    const contactList = Array.isArray(contactRows) ? contactRows : [];
    const blockedIds = new Set((Array.isArray(blockedRows) ? blockedRows : []).map((row) => (typeof row === "object" ? idOf(row) : String(row))));
    const contactIds = new Set(contactList.filter((contact) => contact?.user_id).map((contact) => String(contact.user_id)));
    const me = String(userId);
    const owner = String(storyOwnerUserId);
    const candidates = classmateRows
        .filter((profile) => {
            const id = idOf(profile);
            return id && id !== me && id !== owner && !blockedIds.has(id);
        })
        .map((profile) => fromProfile(profile, contactIds.has(idOf(profile))));
    // Forwarding someone else's Story stays inside its school; the poster can
    // also send their own to registered contacts.
    if (includesContacts && owner === me) {
        const classmateIds = new Set(candidates.map((person) => person.id));
        for (const contact of contactList) {
            const person = fromContact(contact);
            if (!person || person.id === me || classmateIds.has(person.id) || blockedIds.has(person.id)) continue;
            classmateIds.add(person.id);
            candidates.push(person);
        }
    }
    const saved = new Set((Array.isArray(savedYouIds) ? savedYouIds : []).map(String));
    for (const person of candidates) person.savedYou = saved.has(person.id);
    return candidates.sort((left, right) => closeness(left) - closeness(right)
        || left.displayName.localeCompare(right.displayName, undefined, { sensitivity: "base" }));
}

/** GET /users/{id}/contacts/saved-you: ids of people who saved your number; [] on a 404 (older server). */
export async function fetchSavedYou(api, userId) {
    if (typeof api.getContactsSavedYou === "function") return api.getContactsSavedYou(userId);
    if (typeof api.request !== "function") return [];
    try {
        const result = await api.request(`/users/${userId}/contacts/saved-you`);
        return Array.isArray(result?.user_ids) ? result.user_ids.map(String) : [];
    } catch (error) {
        if (error?.status === 404) return [];
        throw error;
    }
}
