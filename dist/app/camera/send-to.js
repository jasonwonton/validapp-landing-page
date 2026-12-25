// Send To: where a capture goes after review (CaptureSendSheet,
// SendToRecipientList) and who gets a Memento from the Camera tab
// (MementoAudiencePicker). It only picks: chats to start with people are
// started here, and the caller queues the sends once it resolves.
//
//   const choice = await openSendTo({ api, userId, config, mode: "capture", startsWithStory: true });
//   if (choice) queue(choice.story, choice.tags, choice.chatIds);
import { schoolPeople } from "../classmate-directory.js";
import { uiIcon } from "../ui-icons-more.js";
import { mediaImageMarkup } from "../media-url.js";
import { escapeChatHTML as escapeHTML, isGroupChatSummary, normalizeChat, safeMediaURL, streakAtRisk, streakBroken, streakTimeLeft } from "../chat/models.js";
import { streakLabelMarkup } from "../chat/inbox-status.js";
import { chatPersonSubtitle, mergeChatPeople } from "../chat/people.js";
import { userMessage } from "../user-message.js";

// StoryTags.limit (CaptionMention.swift).
export const STORY_TAG_LIMIT = 5;
const BEST_FRIENDS_LIMIT = 6;
const START_CHAT_CONCURRENCY = 6;
const CAPTURE_CHAT_PAGES = 5;
const MEMENTO_CHAT_PAGES = 10;
const CHAT_PAGE_SIZE = 100;
const PEOPLE_BATCH = 50;
const MORE_PEOPLE = '<button type="button" class="secondary-button" data-more-people>Load more</button>';

// MementoAudienceLimits: /config daily_entry_max_audience_chats, clamped to
// 1...500; builds before that field used 10.
export function mementoAudienceCap(config) {
    const value = Number(config?.daily_entry_max_audience_chats);
    if (!Number.isFinite(value) || value <= 0) return 10;
    return Math.max(1, Math.min(500, Math.floor(value)));
}

// The send bar of the shoot-first sheet (CaptureSendSheet.sendTitle).
export function captureSendTitle({ story, count, lastName, forYou = false }) {
    const posts = story || forYou;
    if (!posts && count === 0) return "Choose where to send";
    if (posts && count === 0) {
        if (story && forYou) return "Post";
        return story ? "Post to My Story" : "Post to For You";
    }
    const target = count === 1 && lastName ? lastName : String(count);
    return posts ? `Post + send to ${target}` : `Send to ${target}`;
}

// Post to For You inside the send sheet (CaptureSendSheet.forYouRow): the
// posting helper (for-you/post.js) draws the row, its notices and options;
// this sheet places it after My Story, counts it and posts on Send.
export function forYouAllowed(config) {
    return config?.enable_web_for_you === true && config?.for_you_enabled === true;
}

async function mountForYou(host, context, { kind, start = null }) {
    try {
        const module = await import("../for-you/post.js");
        if (typeof module?.mountSendSheetForYou !== "function") return null;
        const send = await module.mountSendSheetForYou(host, context, { kind, start });
        return send && typeof send.selected === "function" && typeof send.post === "function" ? send : null;
    } catch (_) {
        return null;
    }
}

// MementoAudiencePicker.sendTitle.
export function mementoSendTitle({ chats, people, invites = [] }) {
    if (!invites.length && chats.length === 1 && !people.length) return `Send to ${chats[0].display_name}`;
    if (!invites.length && people.length === 1 && !chats.length) return `Send to ${people[0].first || "1 friend"}`;
    if (!chats.length && !people.length && !invites.length) return "Choose where to send";
    return `Send to ${chats.length + people.length + invites.length}`;
}

// SendToInviteCopy: what Send To calls the contacts not on Valid that Valid texts.
export const INVITE_COPY = Object.freeze({
    standard: { title: "Invite to Valid", note: "Send them their first Memento.", mutualsLabel: "mutuals" },
    day1: { title: "Not on Valid yet", note: "Valid texts them a link to your Memento. It shows for 3 days.", mutualsLabel: "friends on Valid" },
});
const INVITE_LIMIT = 5;

// MementoInviteAudience.ranked: contacts not on Valid this browser holds the
// number for (picked in this tab: a browser has no address book), by
// mutuals then name, five at most. `numbers` maps a phone hash to the number.
export function rankInviteContacts(contacts, numbers) {
    const seen = new Set();
    return (Array.isArray(contacts) ? contacts : [])
        .map((contact) => ({ contact, hash: String(contact?.phone_number || "").toLowerCase() }))
        .filter(({ contact, hash }) => contact && contact.is_six7_user !== true && !contact.user_id && numbers?.get(hash) && !seen.has(hash) && seen.add(hash))
        .map(({ contact, hash }) => ({ hash, name: String(contact.name || "").trim(), strength: Math.max(0, Number(contact.recommendation_strength) || 0) }))
        .sort((a, b) => b.strength - a.strength || a.name.localeCompare(b.name, undefined, { sensitivity: "base" }) || a.hash.localeCompare(b.hash))
        .slice(0, INVITE_LIMIT);
}

// FirstMementoFriend.reasonLine: why a day-one pick is listed.
export function pickReasonLine(reason) {
    if (reason === "each_other_posted") return "Mutual contacts \u00B7 posts Mementos";
    if (reason === "each_other_active") return "Mutual contacts \u00B7 on Valid lately";
    if (reason === "your_contact_posted") return "In your contacts \u00B7 posts Mementos";
    return "In your contacts";
}

// Day1SendCounts.make: who was chosen on the tap that sent, before chats start.
export function day1SendCounts({ picked, chosenPeople, chosenChats, invites = 0 }) {
    const kept = picked.filter((id) => chosenPeople.has(id)).length;
    return {
        picked: kept,
        unticked: picked.length - kept,
        added: [...chosenPeople].filter((id) => !picked.includes(id)).length + chosenChats,
        invites,
    };
}

// Six7SendButton.summary: "A, B, C" or "A, B +3" over the pill.
export function sendSummary(names) {
    if (names.length < 2) return "";
    return names.length <= 3 ? names.join(", ") : `${names.slice(0, 2).join(", ")} +${names.length - 2}`;
}

// SendToSelection.selectAllCeiling: the most one Select all chooses.
const SELECT_ALL_CEILING = 100;

// MementoAudienceMemory: the chats the last Memento sent from Send To went to,
// chat ids only, per account on this browser.
const lastTimeKey = (userId) => `valid:memento-last-audience:${userId}`;
export function rememberAudience(userId, chatIds) {
    try { localStorage.setItem(lastTimeKey(userId), JSON.stringify([...chatIds].map(String))); } catch (_) { /* No row next time. */ }
}
export function recallAudience(userId) {
    try {
        const ids = JSON.parse(localStorage.getItem(lastTimeKey(userId)) || "[]");
        return new Set(Array.isArray(ids) ? ids.map(String) : []);
    } catch (_) { return new Set(); }
}

// SendToLastTime.subtitle: "Crew, Ana, Ben and 20 more".
export function lastTimeSubtitle(names) {
    const head = names.slice(0, 3).join(", ");
    return names.length > 3 ? `${head} and ${names.length - 3} more` : head;
}

const activity = (chat) => Math.max(...[chat.last_message_at, chat.unacknowledged_missed_call_at].map((value) => Date.parse(value) || 0))
    || Date.parse(chat.updated_at) || 0;
const normalizedQuery = (value) => String(value || "").trim().toLowerCase().replace(/^@/, "");

let sheetSequence = 0;

/**
 * @param {object} options
 * @param {"capture"|"memento"} options.mode capture: My Story + chats + people; memento: chats only, today's rules.
 * @param {object|null} options.keptChat the chat camera's own chat: pre-ticked, cannot be unticked.
 * @param {boolean} options.chatsViewOnce the caption under the bar: "Chats open once" or "Stays in the chats".
 * @param {boolean} options.showsChatsCaption shows that caption once a chat is chosen (keptChat always shows it).
 * @param {boolean} options.startsWithStory My Story starts ticked (the Story rail's +).
 * @param {boolean} options.allowsStory /config allows Stories.
 * @param {boolean} options.allowsChats /config allows chats.
 * @param {Set<string>} options.postedChatIds chats this device already sent today's Memento to.
 * @param {object[]|null} options.picks the day-one step's picks (FirstMementoFriend): listed first, ticked.
 * @param {() => void} [options.onShown] called once the sheet is up.
 * @param {() => Map<string, string> | null} [options.inviteNumbers] memento: phone hash → number for
 *   contacts picked in this tab; only those can be offered as invites (held in memory, never stored).
 * @param {boolean} [options.isDay1] the day-one step or the Camera tab's "Start a streak".
 * @param {{ blob: Blob, kind: "photo" | "video", durationMs?: number, poster?: Blob, cameraFilterId?: string | null, cameraChallenge?: { game: string } | null, sound?: object | null, start?: { caption: string, challengeId: string } | null } | null} [options.forYouMedia]
 *   capture: the final file (the one chats get) for Post to For You; without it the row is not offered.
 *   `start`: the camera was opened for a hashtag challenge, so the row starts chosen, with its caption.
 * @returns {Promise<{ story: boolean, tags: string[], chatIds: string[], chats: object[], started: object[], counts: object | null, forYou: boolean } | null>}
 */
export function openSendTo({
    api, userId, config = null, mode = "capture", keptChat = null, chatsViewOnce = true, startsWithStory = false,
    allowsStory = false, allowsChats = true, postedChatIds = new Set(), haptic = null, showsChatsCaption = false,
    picks = null, onShown = null, inviteNumbers = null, isDay1 = false,
    forYouMedia = null,
} = {}) {
    const read = new AbortController();
    const revision = api.sessionRevision;
    const current = () => !read.signal.aborted && api.sessionRevision === revision && String(api.user?.id) === String(userId);
    const memento = mode === "memento";
    const id = `send-to-${++sheetSequence}`;
    const cap = memento ? mementoAudienceCap(config) : Infinity;
    const kept = keptChat ? normalizeChat(keptChat) : null;
    const remembered = memento ? recallAudience(userId) : new Set();
    const state = {
        loading: true, error: "", query: "", working: false, limit: PEOPLE_BATCH, peopleFailed: false,
        chats: kept ? [kept] : [], people: [], classmates: [], blocked: new Set(),
        // GET contacts and the school as they were last read, for when one can't be read again.
        lastRead: { contacts: [], classmates: [] },
        story: !memento && allowsStory && startsWithStory, tags: [],
        chosenChats: new Set(kept ? [kept.id] : []), chosenPeople: new Set(),
        // Pick order, for "Send to Maya" (the last name chosen).
        order: kept ? [`chat:${kept.id}`] : [],
        // Chats started for people on an earlier attempt, kept for a retry.
        started: new Map(), requestIds: new Map(),
        // MementoSendToView.picks: the day-one picks with no chat yet, and why each is listed.
        picked: [], pickReasons: new Map(),
        // MementoSendToView.inviteContacts: contacts not on Valid, chosen by hash.
        invites: [], chosenInvites: new Set(), inviteRequestId: crypto.randomUUID(), invitesSent: 0,
    };
    const inviteCopy = !picks?.length && !isDay1 ? INVITE_COPY.standard : INVITE_COPY.day1;
    const dialog = document.createElement("dialog");
    dialog.className = "send-to-sheet";
    dialog.setAttribute("aria-labelledby", `${id}-title`);
    dialog.innerHTML = `
        <div class="send-to-content">
            <header class="send-to-header"><button type="button" class="send-to-cancel" data-send-to-cancel>Cancel</button><h2 id="${id}-title">Send to</h2><span aria-hidden="true"></span></header>
            <div class="send-to-scroll">
                <div class="send-to-story-slot"></div>
                <div class="send-to-foryou-slot" hidden></div>
                <label class="send-to-search"><span aria-hidden="true">${uiIcon("search")}</span><input type="search" placeholder="Search chats and people" aria-label="Search chats and people" autocomplete="off" enterkeyhint="search"><button type="button" data-send-to-clear aria-label="Clear search" hidden>${uiIcon("close")}</button></label>
                <div class="send-to-list" aria-live="polite"></div>
            </div>
            <footer class="send-to-bar">
                <p class="send-to-summary" hidden></p>
                <button type="button" class="send-to-send" data-haptic="manual" data-send-to-confirm disabled><span class="send-to-send-title"></span><span class="send-to-send-disc" aria-hidden="true">${uiIcon("send")}</span></button>
                <p class="send-to-caption" hidden></p>
            </footer>
        </div>`;
    const $ = (selector) => dialog.querySelector(selector);
    const search = $(".send-to-search input");

    const chatById = () => new Map(state.chats.map((chat) => [chat.id, chat]));
    const personById = () => new Map(state.people.map((person) => [person.id, person]));
    const isKept = (chat) => Boolean(kept) && chat.id === kept.id;
    // MementoAudience: a chat that already has today's Memento stays listed, disabled.
    const unavailableReason = (chat) => (memento && !isKept(chat) && (chat.has_posted_today_memento || postedChatIds.has(chat.id)) ? "Already shared today" : "");
    const selectable = (chat) => !unavailableReason(chat);
    const chosenCount = () => state.chosenChats.size + state.chosenPeople.size + state.chosenInvites.size;
    const full = () => chosenCount() >= cap;

    function sections() {
        const query = normalizedQuery(state.query);
        const chats = state.chats;
        // SendToRecipientList: the picks lead, as "Friends on Valid", while nothing is searched.
        const pickedPeople = query ? [] : state.picked.map((personId) => personById().get(personId)).filter(Boolean);
        const picked = new Set(pickedPeople.map((person) => person.id));
        if (query) {
            const chatMatches = chats.filter((chat) => chat.display_name.toLowerCase().includes(query));
            const peopleMatches = state.people.filter((person) => [person.name, person.username, person.school].some((value) => String(value || "").toLowerCase().includes(query)));
            return [
                { key: "invites", title: inviteCopy.title, note: inviteCopy.note, invites: state.invites.filter((invite) => invite.name.toLowerCase().includes(query)) },
                { key: "recent", title: "Recent chats", chats: orderRecent(chatMatches) },
                { key: "people", title: chatMatches.length ? "Start a chat with" : "People", people: peopleMatches },
            ];
        }
        const now = new Date();
        // SendToOrdering.endingTonight: broken, or at risk inside the last four hours.
        const streaks = chats.filter((chat) => !isKept(chat) && selectable(chat)
            && (streakBroken(chat) || (streakAtRisk(chat) && streakTimeLeft(true, now) != null)))
            .sort((a, b) => Number(b.moment_streak || 0) - Number(a.moment_streak || 0));
        const inStreaks = new Set(streaks.map((chat) => chat.id));
        const best = chats.filter((chat) => !isKept(chat) && selectable(chat) && !inStreaks.has(chat.id)
            && Number(chat.accepted_count) >= 2 && Number(chat.moment_streak || 0) >= 3)
            .sort((a, b) => Number(b.moment_streak || 0) - Number(a.moment_streak || 0) || activity(b) - activity(a))
            .slice(0, BEST_FRIENDS_LIMIT);
        const listed = new Set([...inStreaks, ...best.map((chat) => chat.id)]);
        const recent = orderRecent(chats.filter((chat) => !listed.has(chat.id)));
        return [
            { key: "picks", title: "Friends on Valid", note: "Picked for you: friends in your contacts who are on Valid.", people: pickedPeople },
            { key: "invites", title: inviteCopy.title, note: inviteCopy.note, invites: state.invites },
            { key: "streaks", title: "Save your streaks", chats: streaks },
            { key: "best", title: "Best friends", chats: best },
            { key: "recent", title: "Recent chats", chats: recent },
            { key: "people", title: recent.length ? "Start a chat with" : "People", people: state.people.filter((person) => !picked.has(person.id)) },
        ];
    }

    function orderRecent(chats) {
        return [...chats].sort((a, b) => Number(isKept(b)) - Number(isKept(a))
            || Number(selectable(b)) - Number(selectable(a))
            || activity(b) - activity(a)
            || String(a.id).localeCompare(String(b.id)));
    }

    // Select all covers Save your streaks, Best friends and Recent chats, in list order.
    function selectAllIds() {
        return sections().filter((section) => section.chats).flatMap((section) => section.chats).filter(selectable).map((chat) => chat.id);
    }

    // MementoAudienceMemory.lastTime: only chats still offered today, and up to
    // the cap; the row shows for a send that went to several chats.
    function lastTimeIds() {
        if (normalizedQuery(state.query)) return [];
        // The home chat counts as one of the several, but is ticked already (SendToLastTime.showsRow).
        const ids = selectAllIds().filter((chatId) => remembered.has(chatId)).slice(0, cap);
        return ids.length > 1 ? ids.filter((chatId) => chatId !== kept?.id) : [];
    }

    const selectAllLimit = Math.min(cap, SELECT_ALL_CEILING);
    // SendToSelection.allSelected: everything covered is chosen, or as many as one tap chooses.
    const allSelected = (ids) => ids.length > 0 && (ids.every((chatId) => state.chosenChats.has(chatId))
        || (chosenCount() >= selectAllLimit && ids.some((chatId) => state.chosenChats.has(chatId))));

    // SendToRecipientList.groupRow.
    function groupRow(kind, title, subtitle, icon, on) {
        return `<button type="button" class="send-to-row send-to-group ${on ? "is-on" : ""}" data-send-to-group="${kind}" aria-pressed="${on}" aria-label="${title}" aria-description="${escapeHTML(subtitle)}"><span class="send-to-avatar send-to-group-icon" aria-hidden="true">${uiIcon(icon)}</span><span class="send-to-row-copy"><strong>${title}</strong><small>${escapeHTML(subtitle)}</small></span>${mark(on)}</button>`;
    }

    // Contacts on the web (contacts/index.js): shown where Choose Friends can open.
    function findFriendsRow() {
        if (!allowsChats || state.query.trim()) return "";
        return `<button type="button" class="send-to-row" data-choose-friends><span class="send-to-avatar send-to-group-icon" aria-hidden="true">${uiIcon("person-2-fill")}</span><span class="send-to-row-copy"><strong>Find your friends</strong><small>Choose from your contacts</small></span>${uiIcon("next")}</button>`;
    }

    function quickRows() {
        const all = selectAllIds(), last = lastTimeIds();
        let rows = "";
        if (last.length) {
            const chats = chatById();
            rows += groupRow("last", "Same as last time", lastTimeSubtitle(last.map((chatId) => chats.get(chatId).display_name)), "clock-back", allSelected(last));
        }
        if (all.length > 1) {
            const on = allSelected(all);
            const cutOff = chosenCount() >= selectAllLimit && all.some((chatId) => !state.chosenChats.has(chatId));
            const friends = config?.friends_enabled === true && state.chats.some((chat) => !isGroupChatSummary(chat) && chat.friendship === "friends");
            rows += groupRow("all", on ? "Deselect all" : "Select all",
                !cutOff ? `All ${all.length} ${friends ? "friends and chats" : "chats"}`
                    : cap <= SELECT_ALL_CEILING ? `Selected ${selectAllLimit} \u2014 the most per send`
                        : `Selected the first ${selectAllLimit} \u2014 tap anyone else to add them`,
                "group", on);
        }
        return rows;
    }

    function avatar(name, url) {
        const image = safeMediaURL(url, api);
        const initial = escapeHTML(String(name || "?").slice(0, 1).toUpperCase());
        return `<span class="send-to-avatar" aria-hidden="true">${image ? mediaImageMarkup(image, { initials: initial }) : `<span>${initial}</span>`}</span>`;
    }

    function chatAvatar(chat) {
        const member = chat.member_previews?.[0];
        return avatar(chat.display_name, chat.chat_photo_url || chat.pair_profile_picture_url || member?.profile_picture_url);
    }

    const mark = (selected) => `<span class="send-to-mark ${selected ? "selected" : ""}" aria-hidden="true">${uiIcon(selected ? "checkmark-circle-filled" : "circle-outline")}</span>`;

    function chatRow(chat) {
        const selected = state.chosenChats.has(chat.id);
        const reason = unavailableReason(chat);
        const subtitle = reason || (isKept(chat) ? "You’re here" : isGroupChatSummary(chat) ? "Group" : "");
        const disabled = Boolean(reason) || (!selected && full());
        return `<button type="button" class="send-to-row ${selected ? "selected" : ""}" data-send-to-chat="${escapeHTML(chat.id)}" aria-pressed="${selected}" aria-label="${escapeHTML(chat.display_name)}" aria-description="${selected ? "Selected" : "Not selected"}"${disabled ? " disabled" : ""}>${chatAvatar(chat)}<span class="send-to-row-copy"><strong>${escapeHTML(chat.display_name)}</strong>${subtitle ? `<small>${escapeHTML(subtitle)}</small>` : ""}</span>${streakLabelMarkup(chat)}${mark(selected)}</button>`;
    }

    function personRow(person) {
        const selected = state.chosenPeople.has(person.id);
        const disabled = !selected && full();
        return `<button type="button" class="send-to-row ${selected ? "selected" : ""}" data-send-to-person="${escapeHTML(person.id)}" aria-pressed="${selected}" aria-label="${escapeHTML(person.name)}" aria-description="${selected ? "Selected" : "Not selected"}"${disabled ? " disabled" : ""}>${avatar(person.name, person.avatar)}<span class="send-to-row-copy"><strong>${escapeHTML(person.name)}</strong><small>${escapeHTML(state.pickReasons.get(person.id) || chatPersonSubtitle(person, true))}</small></span>${mark(selected)}</button>`;
    }

    // SendToRecipientList.invitationRow: "N mutuals" / "N friends on Valid", five at most.
    function inviteRow(invite) {
        const selected = state.chosenInvites.has(invite.hash);
        const disabled = !selected && (state.chosenInvites.size >= INVITE_LIMIT || full());
        const name = invite.name || "Contact";
        return `<button type="button" class="send-to-row ${selected ? "selected" : ""}" data-send-to-invite="${escapeHTML(invite.hash)}" aria-pressed="${selected}" aria-label="${escapeHTML(name)}" aria-description="${selected ? "Selected" : "Not selected"}"${disabled ? " disabled" : ""}>${avatar(name, null)}<span class="send-to-row-copy"><strong>${escapeHTML(name)}</strong><small>${escapeHTML(`${invite.strength} ${inviteCopy.mutualsLabel}`)}</small></span>${mark(selected)}</button>`;
    }

    function renderStory() {
        const slot = $(".send-to-story-slot");
        if (memento || !allowsStory) { slot.innerHTML = ""; return; }
        const tags = state.tags.length;
        slot.innerHTML = `<button type="button" class="send-to-row send-to-story ${state.story ? "selected" : ""}" data-send-to-story aria-pressed="${state.story}" aria-label="My Story" aria-description="${state.story ? "Selected" : "Not selected"}"><span class="send-to-avatar send-to-story-icon" aria-hidden="true">${uiIcon("circle-dashed")}</span><span class="send-to-row-copy"><strong>My Story</strong><small>Your school sees it for 24 hours</small></span>${mark(state.story)}</button>${state.story ? `<button type="button" class="send-to-tag-row" data-send-to-tags${state.loading || state.peopleFailed ? " disabled" : ""}>${uiIcon("person-circle-plus")}<span>${tags ? `Tagged ${tags}` : "Tag classmates"}</span>${uiIcon("next")}</button>` : ""}`;
    }

    function renderList() {
        const list = $(".send-to-list");
        if (state.loading && !state.chats.length && !state.people.length) {
            list.innerHTML = `<p class="send-to-empty">Loading…</p>`;
            return;
        }
        const groups = sections().filter((section) => (section.chats || section.people || section.invites).length);
        const retry = state.peopleFailed ? `<p class="send-to-empty">Couldn't load people.</p><button type="button" class="secondary-button" data-retry-people>Try again</button>` : "";
        if (!groups.length) {
            if (retry) { list.innerHTML = retry; return; }
            list.innerHTML = `<p class="send-to-empty">${state.error ? escapeHTML(state.error) : state.query.trim() ? "No matches." : "No one to send to yet."}</p>` + findFriendsRow();
            return;
        }
        const find = findFriendsRow();
        list.innerHTML = retry + quickRows() + groups.map((section) => {
            const rows = section.chats ? section.chats.map(chatRow) : section.invites ? section.invites.map(inviteRow) : section.people.slice(0, state.limit).map(personRow);
            if (section.people?.length > state.limit) rows.push(MORE_PEOPLE);
            const note = section.note ? `<p class="send-to-section-note">${escapeHTML(section.note)}</p>` : "";
            return `${section.key === "people" ? find : ""}<section class="send-to-section" aria-label="${escapeHTML(section.title)}"><header><h3>${escapeHTML(section.title)}</h3></header>${note}${rows.join("")}</section>`;
        }).join("") + (groups.some((section) => section.key === "people") ? "" : find) + (Number.isFinite(cap) && full() ? `<p class="send-to-cap">You can send to ${cap} at a time.</p>` : "");
    }

    function chosen() {
        const chats = chatById(), people = personById();
        return {
            chats: [...state.chosenChats].map((chatId) => chats.get(chatId)).filter(Boolean),
            people: [...state.chosenPeople].map((personId) => people.get(personId)).filter(Boolean),
            invites: state.invites.filter((invite) => state.chosenInvites.has(invite.hash)),
        };
    }

    function chosenNames() {
        const chats = chatById(), people = personById();
        return state.order.map((key) => {
            const [kind, value] = [key.slice(0, key.indexOf(":")), key.slice(key.indexOf(":") + 1)];
            if (kind === "chat") return state.chosenChats.has(value) ? chats.get(value)?.display_name : null;
            if (kind === "invite") return state.chosenInvites.has(value) ? (state.invites.find((invite) => invite.hash === value)?.name || "Contact") : null;
            return state.chosenPeople.has(value) ? (memento ? people.get(value)?.first : people.get(value)?.name) : null;
        }).filter(Boolean);
    }

    function renderBar() {
        const { chats, people, invites } = chosen();
        const count = chats.length + people.length + invites.length;
        const names = chosenNames();
        const forYou = Boolean(state.forYou?.selected());
        const title = state.working
            ? (memento ? "Starting chats…" : "Sending…")
            : memento ? mementoSendTitle({ chats, people, invites }) : captureSendTitle({ story: state.story, count, lastName: names.at(-1), forYou });
        $(".send-to-send-title").textContent = title;
        // CaptureSendSheet.canSend: For You alone can send, once it is ready.
        $("[data-send-to-confirm]").disabled = state.working || !(state.story || forYou || count > 0) || (forYou && !state.forYou.ready());
        $("[data-send-to-confirm]").setAttribute("aria-busy", String(state.working));
        const summary = sendSummary([...(state.story ? ["My Story"] : []), ...(forYou ? ["For You"] : []), ...names]);
        $(".send-to-summary").textContent = summary;
        $(".send-to-summary").hidden = !summary;
        const caption = $(".send-to-caption");
        caption.hidden = memento || !(kept || (showsChatsCaption && count > 0));
        caption.textContent = chatsViewOnce ? "Chats open once" : "Stays in the chats";
        $("[data-send-to-cancel]").disabled = state.working;
    }

    function render() {
        renderStory();
        renderList();
        renderBar();
        $("[data-send-to-clear]").hidden = !state.query;
    }

    function toggleChat(chatId) {
        const chat = chatById().get(chatId);
        if (!chat || !selectable(chat) || state.working) return;
        if (isKept(chat)) { haptic?.("light"); return; }
        if (state.chosenChats.has(chatId)) state.chosenChats.delete(chatId);
        else if (!full()) { state.chosenChats.add(chatId); state.order.push(`chat:${chatId}`); }
        haptic?.("selection");
        render();
    }

    function toggleInvite(hash) {
        if (state.working || !state.invites.some((invite) => invite.hash === hash)) return;
        if (state.chosenInvites.has(hash)) state.chosenInvites.delete(hash);
        else if (state.chosenInvites.size < INVITE_LIMIT && !full()) { state.chosenInvites.add(hash); state.order.push(`invite:${hash}`); }
        haptic?.("selection");
        render();
    }

    function togglePerson(personId) {
        if (state.working || !state.people.some(person => person.id === personId)) return;
        if (state.chosenPeople.has(personId)) state.chosenPeople.delete(personId);
        else if (!full()) { state.chosenPeople.add(personId); state.order.push(`person:${personId}`); }
        haptic?.("selection");
        render();
    }

    // SendToSelection.toggleAll: from the top of the list up to the limit; again, untick them.
    function toggleGroup(kind) {
        if (state.working) return;
        const ids = kind === "last" ? lastTimeIds() : selectAllIds();
        if (allSelected(ids)) {
            for (const chatId of ids) if (chatId !== kept?.id) state.chosenChats.delete(chatId);
        } else {
            for (const chatId of ids) {
                if (chosenCount() >= selectAllLimit) break;
                if (!state.chosenChats.has(chatId)) { state.chosenChats.add(chatId); state.order.push(`chat:${chatId}`); }
            }
        }
        haptic?.("selection");
        render();
        $(`[data-send-to-group="${kind}"]`)?.focus({ preventScroll: true });
    }

    async function load() {
        const pages = memento ? MEMENTO_CHAT_PAGES : CAPTURE_CHAT_PAGES;
        const loadChats = async () => {
            if (!allowsChats) return [];
            const rows = [];
            for (let page = 0; page < pages; page++) {
                if (!current()) return [];
                const result = await api.getChats(userId, CHAT_PAGE_SIZE, page * CHAT_PAGE_SIZE);
                const items = Array.isArray(result) ? result : result?.items || [];
                rows.push(...items);
                if (items.length < CHAT_PAGE_SIZE) break;
            }
            return rows;
        };
        const [chats, people] = await Promise.allSettled([loadChats(), readPeople()]);
        if (!current()) return dialog.close();
        const chatRows = (chats.status === "fulfilled" ? chats.value : []).map(normalizeChat)
            // CaptureFlowModel: accepted chats with nobody the viewer blocked;
            // MementoAudience.eligible: active chats that take a Memento today.
            .filter((chat) => chat.membership_status === "accepted" && chat.has_viewer_blocked_member !== true)
            .filter((chat) => !memento || (chat.status === "active" && chat.is_memento_eligible_today !== false));
        if (kept && !chatRows.some((chat) => chat.id === kept.id)) chatRows.unshift(kept);
        state.chats = chatRows;
        if (people.status === "fulfilled") applyPeople(people.value);
        else state.peopleFailed = true;
        await loadInvites();
        if (!current()) return dialog.close();
        state.loading = false;
        if (chats.status === "rejected" && !state.chats.length && !state.people.length) state.error = userMessage(chats.reason, "Couldn't load your chats.");
        render();
    }

    async function readPeople() {
        const [classmates, contacts, blocked] = await Promise.allSettled([
            allowsChats || allowsStory ? schoolPeople(api, userId, read.signal) : [],
            allowsChats && api.getAllContacts ? api.getAllContacts(userId) : [],
            api.getBlockedUsers?.(userId),
        ]);
        return { classmates, contacts, blocked };
    }

    function applyPeople({ classmates, contacts, blocked }, retry = false) {
        // Unlike accepted chats, raw contacts and day-one picks have no server block marker,
        // so nobody new is offered without the block list. What was here stays, chosen people too.
        const blockedId = person => person?.user_id || person?.id || person?.blocked_user_id;
        if (!Array.isArray(blocked.value) || blocked.value.some(person => !blockedId(person))) {
            state.peopleFailed = true;
            return;
        }
        state.picked = [];
        state.pickReasons.clear();
        state.people = [];
        state.blocked = new Set(blocked.value.map(person => String(blockedId(person))));
        const chatRows = state.chats;
        state.peopleFailed = classmates.status === "rejected";
        if (classmates.status === "fulfilled") state.lastRead.classmates = (classmates.value || []).filter(person => person?.user_id || person?.id);
        if (contacts.status === "fulfilled") state.lastRead.contacts = Array.isArray(contacts.value) ? contacts.value : [];
        const { classmates: classmateRows, contacts: contactRows } = state.lastRead;
        state.classmates = classmateRows.filter(person => !state.blocked.has(String(person.user_id || person.id)));
        if (allowsChats) {
            const partners = new Set(chatRows.filter((chat) => !isGroupChatSummary(chat))
                .map((chat) => String((chat.member_previews || []).find((member) => String(member.user_id) !== String(userId))?.user_id || "")).filter(Boolean));
            // People with no one-to-one chat yet: contacts first, then classmates, then mutuals.
            state.people = mergeChatPeople(classmateRows, contactRows, userId)
                .filter((person) => !partners.has(person.id) && !state.blocked.has(person.id))
                .sort((a, b) => Number(b.contact) - Number(a.contact) || Number(b.school_mate) - Number(a.school_mate)
                    || b.mutual - a.mutual || a.name.localeCompare(b.name));
        }
        if (picks?.length) applyPicks(picks, !retry);
        if (retry) {
            const available = personById();
            for (const id of state.chosenPeople) if (!available.has(id)) state.chosenPeople.delete(id);
        }
    }

    async function retryPeople() {
        if (!state.peopleFailed || state.loading || state.working) return;
        state.peopleFailed = false;
        state.loading = true;
        render();
        const directory = await readPeople();
        if (!current()) return dialog.close();
        if (state.working) { state.peopleFailed = true; state.loading = false; return; }
        applyPeople(directory, true);
        state.loading = false;
        render();
    }

    // Friends picked over this sheet join it; everyone already chosen stays chosen.
    window.addEventListener("valid:contacts-changed", async () => {
        if (!allowsChats || state.loading || state.working) return;
        const directory = await readPeople();
        if (!current() || state.loading || state.working) return;
        applyPeople(directory, true);
        await loadInvites();
        if (current() && !state.working) render();
    }, { signal: read.signal });

    // GET memento-invite-contacts, matched to the numbers this tab holds.
    // Nothing is asked when the tab holds none (no address book here).
    async function loadInvites() {
        const numbers = memento ? inviteNumbers?.() : null;
        if (!numbers?.size || !api.getMementoInviteContacts) return;
        try {
            state.invites = rankInviteContacts(await api.getMementoInviteContacts(userId), numbers);
        } catch (_) { /* The list read before stays. */ }
    }

    // DailyHighlightComposerView.startChatsThenSend: the chosen contacts get a
    // waiting chat each and Valid texts them once the Memento is in it.
    async function inviteContacts() {
        const numbers = inviteNumbers?.();
        const phones = [...state.chosenInvites].map((hash) => numbers?.get(hash)).filter(Boolean);
        if (!phones.length) return { ok: false, message: "Couldn't invite your contacts. Please try again." };
        try {
            const result = await api.prepareMementoContactInvites(userId, {
                recipient_phone_numbers: phones,
                client_request_id: state.inviteRequestId,
                timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC",
            });
            const prepared = (result?.prepared || []).filter((row) => row?.chat_id);
            for (const row of prepared) {
                const chatId = String(row.chat_id);
                const name = state.invites.find((invite) => invite.hash === String(row.phone_hash || "").toLowerCase())?.name || "Contact";
                if (!state.chats.some((chat) => chat.id === chatId)) state.chats.push(normalizeChat({ id: chatId, display_name: name, membership_status: "accepted", status: "active", accepted_count: 1, pending_count: 1 }));
                state.chosenChats.add(chatId);
            }
            if (!prepared.length && !state.chosenChats.size && !state.chosenPeople.size) {
                return { ok: false, message: "These contacts have already been texted or aren't eligible for an invitation. Choose someone else." };
            }
            state.invitesSent = phones.length;
            state.chosenInvites.clear();
            state.order = state.order.filter((key) => !key.startsWith("invite:"));
            return { ok: true };
        } catch (error) {
            return { ok: false, message: userMessage(error, "Couldn't invite your contacts. Please try again.") };
        }
    }

    // DailyHighlightComposerView.applyPicks: each pick with no one-to-one chat
    // joins the people (first, with why) and is chosen; someone the viewer
    // already has a chat with is left to that chat's row.
    function applyPicks(list, select) {
        const partners = new Set(state.chats.filter((chat) => !isGroupChatSummary(chat))
            .map((chat) => String((chat.member_previews || []).find((member) => String(member.user_id) !== String(userId))?.user_id || "")).filter(Boolean));
        for (const pick of list.slice(0, 5)) {
            const id = String(pick.user_id);
            if (partners.has(id) || state.blocked.has(id)) continue;
            if (!state.people.some((person) => person.id === id)) {
                const name = [pick.first_name, pick.last_name].filter(Boolean).join(" ").trim() || pick.first_name || "Valid User";
                state.people.unshift({ id, name, first: pick.first_name || name.split(/\s+/)[0], username: pick.username || null, grade: null, school: null, avatar: null, school_mate: false, contact: true, mutual: 0 });
            }
            state.pickReasons.set(id, pickReasonLine(pick.reason));
            state.picked.push(id);
            if (select && !full() && !state.chosenPeople.has(id)) { state.chosenPeople.add(id); state.order.push(`person:${id}`); }
        }
    }

    // CaptureSendSheet.startChats: one chat per person, six at a time. The
    // server reuses an existing one-to-one chat; started chats are kept.
    async function startChats(people) {
        const failed = [];
        const queue = [...people];
        const worker = async () => {
            while (queue.length && current()) {
                const person = queue.shift();
                if (state.started.has(person.id)) continue;
                if (!state.requestIds.has(person.id)) state.requestIds.set(person.id, crypto.randomUUID());
                try {
                    const chat = normalizeChat(await api.createChat(userId, [person.id], null, state.requestIds.get(person.id)));
                    state.started.set(person.id, chat);
                } catch (_) {
                    failed.push(person);
                }
            }
        };
        await Promise.all(Array.from({ length: Math.min(START_CHAT_CONCURRENCY, people.length) }, worker));
        // Started chats join the chosen chats, so a retry only starts the rest.
        for (const [personId, chat] of state.started) {
            if (!state.chosenPeople.has(personId)) continue;
            state.chosenPeople.delete(personId);
            if (!state.chats.some((item) => item.id === chat.id)) state.chats.push(chat);
            state.chosenChats.add(chat.id);
            state.order = state.order.map((key) => (key === `person:${personId}` ? `chat:${chat.id}` : key));
            state.people = state.people.filter((person) => person.id !== personId);
        }
        return failed;
    }

    function startFailureMessage(failed) {
        if (memento) {
            const names = new Intl.ListFormat(undefined, { style: "long", type: "conjunction" }).format(failed.map((person) => person.first || person.name));
            return { title: "Couldn't start every chat", message: `Couldn't start a chat with ${names}. Check your connection and try again.` };
        }
        return {
            title: "Couldn't send",
            message: failed.length === 1
                ? "Couldn't start a chat with 1 person. Check your connection and try again."
                : `Couldn't start chats with ${failed.length} people. Check your connection and try again.`,
        };
    }

    return new Promise((resolve) => {
        let settled = false;
        const finish = (value) => {
            if (settled) return;
            settled = true;
            read.abort();
            resolve(value);
            dialog.close();
        };
        async function confirm() {
            if (state.working) return;
            const { people } = chosen();
            const forYou = Boolean(state.forYou?.selected());
            if (!state.story && !forYou && !chosenCount()) return;
            if (forYou && !state.forYou.ready()) return;
            if (state.chosenInvites.size) {
                // MementoInviteConfirmation.
                const { confirmSheet } = await import("../ui-dialogs.js");
                const yes = await confirmSheet({
                    title: "Do you want to invite them to Valid to see your Memento?",
                    message: "Valid will text them an invitation with your name.",
                    confirmLabel: "Invite & send",
                    cancelLabel: "Cancel",
                });
                if (!current()) return finish(null);
                if (!yes) return;
            }
            const counts = picks || isDay1 ? day1SendCounts({ picked: state.picked, chosenPeople: state.chosenPeople, chosenChats: state.chosenChats.size, invites: state.chosenInvites.size }) : null;
            state.working = true;
            renderBar();
            if (state.chosenInvites.size) {
                const invited = await inviteContacts();
                if (!current()) return finish(null);
                if (!invited.ok) {
                    state.working = false;
                    render();
                    const { alertSheet } = await import("../ui-dialogs.js");
                    await alertSheet({ title: "Couldn't start every chat", message: invited.message });
                    return;
                }
            }
            renderBar();
            const failed = people.length ? await startChats(people) : [];
            if (!current()) return finish(null);
            state.working = false;
            if (failed.length) {
                render();
                const { alertSheet } = await import("../ui-dialogs.js");
                await alertSheet(startFailureMessage(failed));
                return;
            }
            // The one Send posts to For You too (CaptureSendSheet.confirm); the
            // composer never opens. The posting helper reports its own errors.
            if (forYou && !state.forYouPosted) {
                state.working = true;
                renderBar();
                try {
                    // CaptureFlowModel.deliver: the flattened file and the worn filter; the
                    // camera's text stays with chats and the Story, as on the iPhone.
                    const post = { blob: forYouMedia.blob, kind: forYouMedia.kind };
                    if (forYouMedia.kind === "video") Object.assign(post, { durationMs: forYouMedia.durationMs, poster: forYouMedia.poster });
                    if (forYouMedia.cameraFilterId) post.cameraFilterId = forYouMedia.cameraFilterId;
                    if (forYouMedia.cameraChallenge) post.cameraChallenge = forYouMedia.cameraChallenge;
                    if (forYouMedia.sound) post.sound = forYouMedia.sound;
                    if (!(await state.forYou.post(post))) throw new Error("post_declined");
                    state.forYouPosted = true;
                } catch (error) {
                    state.working = false;
                    render();
                    const { alertSheet } = await import("../ui-dialogs.js");
                    await alertSheet({ title: "Couldn't send", message: userMessage(error, "Couldn't post to For You. Try again.") });
                    return;
                }
                state.working = false;
            }
            if (!current()) return finish(null);
            const list = sections().filter((section) => section.chats).flatMap((section) => section.chats);
            const order = new Map(list.map((chat, index) => [chat.id, index]));
            const chats = chosen().chats.sort((a, b) => Number(isKept(b)) - Number(isKept(a)) || (order.get(a.id) ?? 1e9) - (order.get(b.id) ?? 1e9));
            // The home chat alone is a plain "Send to Crew": it would replace a wide list.
            if (memento && chats.some((chat) => !isKept(chat))) rememberAudience(userId, chats.map((chat) => chat.id));
            haptic?.("success");
            const chosenIds = new Set(chats.map((chat) => chat.id));
            const started = [...state.started.values()].filter((chat) => chosenIds.has(chat.id));
            finish({ story: state.story, tags: state.story ? [...state.tags] : [], chatIds: chats.map((chat) => chat.id), chats, started, counts, invites: state.invitesSent, forYou: Boolean(state.forYouPosted) });
        }

        dialog.addEventListener("click", (event) => {
            const target = event.target.closest("button");
            if (!target || target.disabled) return;
            if (!current()) return finish(null);
            if (target.matches("[data-retry-people]")) return void retryPeople();
            if (target.matches("[data-more-people]")) { state.limit += PEOPLE_BATCH; return renderList(); }
            if (target.matches("[data-send-to-cancel]")) return finish(null);
            if (target.matches("[data-send-to-confirm]")) return void confirm();
            if (target.matches("[data-send-to-story]")) { state.story = !state.story; haptic?.("selection"); return render(); }
            if (target.matches("[data-send-to-tags]")) return void openTags();
            if (target.matches("[data-send-to-clear]")) { search.value = ""; state.query = ""; state.limit = PEOPLE_BATCH; render(); return search.focus(); }
            if (target.dataset.sendToGroup) return toggleGroup(target.dataset.sendToGroup);
            if (target.dataset.sendToChat) return toggleChat(target.dataset.sendToChat);
            if (target.dataset.sendToPerson) return togglePerson(target.dataset.sendToPerson);
            if (target.dataset.sendToInvite) return toggleInvite(target.dataset.sendToInvite);
        });
        search.addEventListener("input", () => { state.query = search.value; state.limit = PEOPLE_BATCH; render(); });
        // No dismissing while chats are being started (interactiveDismissDisabled).
        dialog.addEventListener("cancel", (event) => { event.preventDefault(); if (!state.working) finish(null); });
        // A session that ends in place takes the sheet (and the row) with it.
        const onSessionEnd = () => { state.working = false; finish(null); };
        window.addEventListener("valid:session-expired", onSessionEnd);
        dialog.addEventListener("close", () => {
            read.abort();
            window.removeEventListener("valid:session-expired", onSessionEnd);
            state.forYou?.destroy?.();
            state.forYou = null;
            if (!settled) { settled = true; resolve(null); }
            dialog.remove();
        }, { once: true });

        async function openTags() {
            const tags = await openStoryTags({ api, classmates: state.classmates, signal: read.signal, selected: state.tags });
            if (!current()) return finish(null);
            if (tags) state.tags = tags;
            render();
        }

        document.body.append(dialog);
        dialog.showModal();
        render();
        $("[data-send-to-confirm]").focus({ preventScroll: true });
        onShown?.();
        void load().catch((error) => { state.loading = false; state.error = userMessage(error, "Couldn't load your chats."); render(); });
        // Post to For You, right after My Story; hidden if the module or its mount fails.
        if (!memento && forYouMedia?.blob && forYouAllowed(config)) {
            const host = $(".send-to-foryou-slot");
            void mountForYou(host, { api, userId, config }, forYouMedia).then((send) => {
                if (settled) { send?.destroy?.(); return; }
                if (!send) { host.hidden = true; host.innerHTML = ""; return; }
                state.forYou = send;
                host.hidden = false;
                // The row's own taps (toggle, options) change what Send says.
                host.addEventListener("click", () => queueMicrotask(renderBar));
                host.addEventListener("input", () => queueMicrotask(renderBar));
                host.addEventListener("change", () => queueMicrotask(renderBar));
                renderBar();
            });
        }
    });
}

// StoryTagPeopleView: classmates to notify when the Story posts.
export function openStoryTags({ api, classmates = [], signal, selected = [] } = {}) {
    const dialog = document.createElement("dialog");
    const id = `story-tags-${++sheetSequence}`;
    dialog.className = "send-to-sheet story-tags-sheet";
    dialog.setAttribute("aria-labelledby", `${id}-title`);
    let limit = PEOPLE_BATCH;
    const chosen = [...selected];
    let query = "";
    dialog.innerHTML = `
        <div class="send-to-content">
            <header class="send-to-header"><button type="button" class="send-to-cancel" data-tags-cancel>Cancel</button><h2 id="${id}-title">Tag classmates</h2><span aria-hidden="true"></span></header>
            <div class="send-to-scroll">
                <p class="story-tags-prompt">They'll get a notification when your Story posts.</p>
                <label class="send-to-search"><span aria-hidden="true">${uiIcon("search")}</span><input type="search" placeholder="Search classmates" aria-label="Search classmates" autocomplete="off"></label>
                <div class="send-to-list"></div>
            </div>
            <footer class="send-to-bar"><button type="button" class="send-to-send" data-tags-confirm><span class="send-to-send-title"></span><span class="send-to-send-disc" aria-hidden="true">${uiIcon("check")}</span></button></footer>
        </div>`;
    const $ = (selector) => dialog.querySelector(selector);
    const people = classmates.map((person) => ({ id: String(person.user_id || person.id), name: [person.first_name, person.last_name].filter(Boolean).join(" ") || person.username || "Classmate", username: person.username, avatar: person.profile_picture_url, grade: person.grade }));
    function render() {
        const q = normalizedQuery(query);
        const rows = people.filter((person) => !q || [person.name, person.username].some((value) => String(value || "").toLowerCase().includes(q)));
        $(".send-to-list").innerHTML = rows.length ? rows.slice(0, limit).map((person) => {
                const on = chosen.includes(person.id);
                const disabled = !on && chosen.length >= STORY_TAG_LIMIT;
                const image = safeMediaURL(person.avatar, api);
                const initial = escapeHTML(person.name.slice(0, 1));
                return `<button type="button" class="send-to-row ${on ? "selected" : ""}" data-tag-person="${escapeHTML(person.id)}" aria-pressed="${on}"${disabled ? " disabled" : ""}><span class="send-to-avatar" aria-hidden="true">${image ? mediaImageMarkup(image, { initials: initial }) : `<span>${initial}</span>`}</span><span class="send-to-row-copy"><strong>${escapeHTML(person.name)}</strong>${person.username ? `<small>@${escapeHTML(person.username)}</small>` : ""}</span><span class="send-to-mark ${on ? "selected" : ""}" aria-hidden="true">${uiIcon(on ? "checkmark-circle-filled" : "circle-outline")}</span></button>`;
            }).join("") + (rows.length > limit ? MORE_PEOPLE : "") : `<p class="send-to-empty">${q ? "No matches." : "No classmates yet."}</p>`;
        $(".send-to-send-title").textContent = chosen.length ? `Tag ${chosen.length}` : "No tags";
    }
    return new Promise((resolve) => {
        let result = null;
        dialog.addEventListener("click", (event) => {
            const target = event.target.closest("button");
            if (!target || target.disabled) return;
            if (target.matches("[data-more-people]")) { limit += PEOPLE_BATCH; return render(); }
            if (target.matches("[data-tags-cancel]")) return dialog.close();
            if (target.matches("[data-tags-confirm]")) { result = [...chosen]; return dialog.close(); }
            const personId = target.dataset.tagPerson;
            if (!personId) return;
            const index = chosen.indexOf(personId);
            if (index >= 0) chosen.splice(index, 1);
            else if (chosen.length < STORY_TAG_LIMIT) chosen.push(personId);
            render();
        });
        $(".send-to-search input").addEventListener("input", (event) => { query = event.target.value; limit = PEOPLE_BATCH; render(); });
        const dismiss = () => dialog.close();
        signal?.addEventListener("abort", dismiss, { once: true });
        dialog.addEventListener("close", () => {
            signal?.removeEventListener("abort", dismiss);
            resolve(result);
            dialog.remove();
        }, { once: true });
        document.body.append(dialog);
        dialog.showModal();
        render();
    });
}
