// Contacts on the web, the pure part: who was picked, what the server says
// about each of them, and the words. No DOM, so every rule is a unit test.
//
// Phone numbers live in the values here for this tab only. They are never
// stored, logged, or written into the page or an address.

/** A number as the server echoes it: its last ten digits. */
export const phoneKey = (phone) => String(phone ?? "").replace(/\D/g, "").slice(-10);

/** The iPhone's words where it has them (ContactsAccessDisclosureSheet, ConnectionsView, FriendsAndClassmatesView). */
export const COPY = Object.freeze({
    askTitle: "Find your friends",
    askBody: "Valid uses your contacts to show which friends are here and get them in your polls.",
    // For when the server sends no contacts_upload_disclosure_text: the sentence the
    // iPhone app shows. index.html has the same words for sign-up.
    note: "🔒 Valid uploads your contacts to our servers to match you with friends. We will never spam your contacts.",
    choose: "Choose Friends",
    chooseMore: "Choose More Friends",
    notNow: "Not now",
    selected: "Friends Selected!",
    checking: "Finding friends and classmates...",
    onValid: "Friends on Valid",
    invite: "Invite",
    invited: "Invited",
    done: "Done",
    failed: "Your contacts didn't sync. Check your connection and try again.",
    tryAgain: "Try again",
    noNumbers: "None of those contacts can be added. Choose friends with a US phone number.",
    noPicker: "This browser can't open your contacts. Share your invite so friends can join you.",
    useChrome: "Open Valid in Chrome to add friends from your contacts, or share your invite.",
    signInAgain: "You'll sign in again there.",
    openInChrome: "Open in Chrome",
    inviteFriends: "Invite Friends",
    // ConnectionsView
    title: "Contacts",
    loading: "Loading contacts...",
    loadFailed: "Couldn't load your contacts.",
    empty: "Valid uses your contacts to find friends you already know. You can choose a few to share.",
    noneOnValid: "No classmates on Valid yet",
    noneOnValidDetail: "Invite your friends to join!",
    allOnValid: "All Contacts on Valid!",
    allOnValidDetail: "Great! All your contacts are already using Valid.",
    morePeople: "Add more contacts to play with more classmates!",
    switchTitle: "Show all my contacts",
    switchDetail: "Everyone you've shared with Valid, from any device.",
    offTitle: "Turn this off?",
    offMessage: "This empties your contacts on the web, including the friends you picked.",
    offConfirm: "Turn off",
    cancel: "Cancel",
    switchFailed: "Couldn't save your change. Try again.",
    showMore: "Show more",
    // Valid texts the people picked (valid-texts.js)
    inviteMany: (count) => `Invite ${count} people?`,
    // To one of them, when the words aren't the same for everybody.
    willText: (name) => `Valid will text ${name ? name.trim().split(/\s+/)[0] : "them"} this:`,
    morning: "They'll get it in the morning.",
    send: "Send",
    notSent: "Couldn't send. Try again.",
    notTexted: (count) => `Couldn't text ${count === 1 ? "1 person" : `${count} people`}. Tap Invite to text them yourself.`,
    // The Chrome card
    chromeTitle: "Valid works best in Chrome",
});

export function initials(name) {
    return String(name || "").trim().split(/\s+/).slice(0, 2).map((part) => Array.from(part)[0] || "").join("").toUpperCase();
}

/**
 * Adds a picker answer (play-choices contactUploadPayload) to the people
 * already picked in this sheet. A number picked twice is one person and says
 * nothing about it. The newest picks lead.
 */
export function addPicks(people, { contacts, owners }) {
    const known = new Map(people.flatMap((person) => person.phones.map((phone) => [phone, person])));
    const added = new Map();
    for (const { phone_number: phone, name } of contacts) {
        const owner = owners.get(phone);
        const same = known.get(phone) || added.get(owner);
        if (same) {
            if (!same.phones.includes(phone)) same.phones.push(phone);
            known.set(phone, same);
            continue;
        }
        const person = { id: `pick-${people.length + added.size + 1}`, name, phones: [phone] };
        added.set(owner, person);
        known.set(phone, person);
    }
    return [...added.values(), ...people];
}

/** The rows of POST /contacts for these people, leaving out numbers the server already has. */
export function pendingRows(people, hashes) {
    return people.flatMap((person) => person.phones
        .filter((phone) => !hashes.has(phoneKey(phone)))
        .map((phone) => ({ phone_number: phone, name: person.name })));
}

/** POST /contacts echoes each stored number (10 digits) with its hash: number → hash. */
export function acceptedHashes(rows) {
    return (Array.isArray(rows) ? rows : [])
        .filter((row) => row?.hashed_phone_number)
        .map((row) => [phoneKey(row.phone_number), String(row.hashed_phone_number).toLowerCase()])
        .filter(([phone]) => phone);
}

const hashOf = (row) => String(row?.hashed_phone_number || row?.phone_number || "").toLowerCase();

/** A contact row that is somebody's account (never the viewer's own, or someone they blocked). */
const isFriend = (row, { userId, isBlocked }) => row?.is_six7_user === true && Boolean(row.user_id)
    && String(row.user_id) !== String(userId) && !isBlocked(row.user_id);

/**
 * The picked people on Valid, and everyone else in the order they were picked.
 * The server leaves out somebody who blocked the viewer, so nothing may tell
 * the others apart: not on Valid, left out and not checked are one list, and a
 * person there carries nothing to show but the name they were picked with.
 */
export function sortPicks({ people, hashes, rows, userId, isBlocked = () => false }) {
    const byHash = new Map((Array.isArray(rows) ? rows : []).map((row) => [hashOf(row), row]));
    const onValid = [], others = [];
    const seen = new Set();
    for (const person of people) {
        const found = person.phones.map((phone) => hashes.get(phoneKey(phone))).map((hash) => hash && byHash.get(hash)).filter(Boolean);
        const friend = found.find((row) => isFriend(row, { userId, isBlocked }));
        // `row` only keeps the next suggested invite from naming them again.
        if (!friend) others.push({ ...person, row: found.find((row) => row.is_six7_user !== true) });
        else if (!seen.has(String(friend.user_id))) {
            seen.add(String(friend.user_id));
            onValid.push(friendOf(friend));
        }
    }
    return { onValid, others };
}

/** The person card the shared Add button takes (chat/creation-friends.js personActions). */
export function friendOf(row) {
    const name = String(row.name || "").trim() || "Friend";
    return {
        id: String(row.user_id), name, first: name.split(/\s+/)[0], username: null, avatar: row.profile_picture_url || null,
        school: row.school_name || null, grade: null, mutuals: count(row.recommendation_strength), votes: count(row.vote_count),
    };
}

/** GET /contacts for the Contacts screen's On Valid tab: most mutuals first, then by name. */
export function friendsOnValid(rows, { userId, isBlocked = () => false }) {
    const seen = new Set();
    return (Array.isArray(rows) ? rows : [])
        .filter((row) => isFriend(row, { userId, isBlocked }) && !seen.has(String(row.user_id)) && seen.add(String(row.user_id)))
        .map(friendOf)
        .sort((a, b) => b.mutuals - a.mutuals || a.name.localeCompare(b.name, undefined, { sensitivity: "base" }));
}

const count = (value) => Math.max(0, Math.floor(Number(value) || 0));
const some = (value, word) => `${value.toLocaleString("en-US")} ${word}${value === 1 ? "" : "s"}`;

/** ConnectionsView's row lines: "3 mutuals · 5 votes". */
export function countsLine({ mutuals = 0, votes = 0 } = {}) {
    return [mutuals && some(mutuals, "mutual"), votes && some(votes, "vote")].filter(Boolean).join(" · ");
}

export const rowCounts = (row) => ({ mutuals: count(row?.recommendation_strength), votes: count(row?.vote_count) });

/** The screen's Not on Valid: most mutuals first, then votes, then by name (iOS ContactsListViewModel). */
export function byMutuals(first, second) {
    const a = rowCounts(first), b = rowCounts(second);
    return b.mutuals - a.mutuals || b.votes - a.votes || String(first.name).localeCompare(String(second.name), undefined, { sensitivity: "base" });
}

/**
 * GET/PUT contact-settings, or null (an older server: no switch). Off, a
 * browser gets only the people picked in one; on, everybody on the account.
 */
export function readSettings(answer) {
    if (typeof answer?.web_contacts_enabled !== "boolean") return null;
    return { enabled: answer.web_contacts_enabled, count: count(answer.contact_count), picked: count(answer.picked_contact_count) };
}

/**
 * Only with contacts for it to show or hide: off, more than the picks; on, any.
 * Once used it stays for that visit, so turning it off can be taken back.
 */
export const showsSwitch = (settings, used = false) => Boolean(settings && (used || (settings.count > 0 && (settings.enabled || settings.count > settings.picked))));
