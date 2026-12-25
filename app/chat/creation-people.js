// Only an open people picker needs the whole school. Contacts remain useful
// when the school can't load, but neither list can bypass a failed block read.
import { uiIcon } from "../ui-icons-more.js";
import { schoolPeople } from "../classmate-directory.js";
import { mediaImageMarkup } from "../media-url.js";
import { chatPersonSubtitle, mergeChatPeople } from "./people.js";
import { escapeChatHTML, safeMediaURL } from "./models.js";

export async function loadPeople(api, viewer, signal) {
    const [school, contacts, blocked] = await Promise.allSettled([
        schoolPeople(api, viewer, signal), api.getAllContacts(viewer), api.getBlockedUsers(viewer),
    ]);
    if (signal.aborted) return;
    if (!Array.isArray(blocked.value) || blocked.value.some(p => !(p?.user_id || p?.id || p?.blocked_user_id))) {
        throw new Error("Couldn't load people.");
    }
    const registered = Array.isArray(contacts.value) ? contacts.value : [];
    if (school.status === "rejected" && !registered.some(person => person.user_id)) throw school.reason;
    const people = mergeChatPeople(school.value || [], registered, viewer);
    people.sort((a, b) => Number(b.contact) - Number(a.contact) || b.mutual - a.mutual || a.name.localeCompare(b.name));
    return {
        people, contactsKnown: registered.some(person => person.user_id),
        blocked: new Set(blocked.value.map(p => String(p.user_id || p.id || p.blocked_user_id))),
        renderPeople,
    };
}

// Search the complete roster, attaching only the next batch of rows. Keep the
// existing chat groups reachable even in a school with thousands of people.
function renderPeople({ list, query, members, groups, api, partners, conversationAvatarMarkup, streakLabelMarkup, retry }) {
    const creation = this;
    function personRow(person) {
        const selected = creation.selected.includes(person.id);
        const image = safeMediaURL(person.avatar, api);
        const blocked = creation.blocked.has(person.id);
        const button = `<button type="button" class="chat-person-row ${selected ? 'selected' : ''}" data-pick-person="${escapeChatHTML(person.id)}" aria-pressed="${selected}"><span class="chat-avatar">${image ? mediaImageMarkup(image, { initials: person.name.slice(0, 1) }) : `<span>${escapeChatHTML(person.name.slice(0, 1))}</span>`}</span><span class="chat-person-copy"><strong>${escapeChatHTML(person.name)}</strong>${blocked ? `<small class="blocked">${uiIcon("hand-filled")}You blocked them</small>` : `<small>${escapeChatHTML(chatPersonSubtitle(person, partners.has(person.id)))}</small>`}</span><span class="chat-person-check" aria-hidden="true">${uiIcon(selected ? 'checkmark-circle-filled' : 'circle-outline')}</span></button>`;
        const action = creation.mode === "direct" && creation.friendActions?.markup(person);
        return action ? `<div class="chat-person-with-action">${button}${action}</div>` : button;
    }

    function groupRow(chat) {
        const selected = creation.groups.includes(chat.id);
        return `<button type="button" class="chat-person-row ${selected ? 'selected' : ''}" data-pick-group="${escapeChatHTML(chat.id)}" aria-pressed="${selected}"><span class="chat-avatar">${conversationAvatarMarkup(chat)}</span><span class="chat-person-copy"><span class="chat-row-title"><strong>${escapeChatHTML(chat.display_name)}</strong>${streakLabelMarkup(chat)}</span><small>${Number(chat.accepted_count || 0) + Number(chat.pending_count || 0)} people</small></span><span class="chat-person-check" aria-hidden="true">${uiIcon(selected ? 'checkmark-circle-filled' : 'circle-outline')}</span></button>`;
    }

    const newGroup = creation.mode === 'direct' && !query ? `<button type="button" class="chat-new-group-row" data-new-group><span class="chat-new-group-icon" aria-hidden="true">${uiIcon('group')}</span><span><strong>New Group</strong><small>Name it and add 2 or more people</small></span>${uiIcon('next')}</button>` : '';
    const findFriends = !query ? `<button type="button" class="chat-new-group-row" data-choose-friends><span class="chat-new-group-icon chat-find-friends-icon" aria-hidden="true">${uiIcon('person-2-fill')}</span><span><strong>Find your friends</strong><small>Choose from your contacts</small></span>${uiIcon('next')}</button>` : '';
    const empty = `<div class="chat-create-empty"><span aria-hidden="true">${uiIcon('group')}</span><h2>No one else is here yet</h2><p>People from your school and contacts who use Valid will appear here.</p>${retry}</div>${findFriends}`;

    if (this.query !== query || this.listMode !== this.mode) {
        this.query = query;
        this.listMode = this.mode;
        this.limit = 50;
    }
    const terms = query.toLowerCase().split(/\s+/).filter(Boolean);
    const matches = value => {
        const text = value.toLowerCase();
        return terms.every(term => text.includes(term));
    };
    const people = this.people.filter(person => !members.has(person.id)
        && (!terms.length || matches([person.name, person.username && "@" + person.username, person.school].join(" "))));
    const chats = groups.filter(chat => matches(chat.display_name));
    const sections = [
        ["Friends on Valid", people.filter(person => person.contact)],
        ["At your school", people.filter(person => !person.contact)],
    ];
    if (!this.people.length && !groups.length && this.mode !== "add") {
        list.innerHTML = empty;
        return;
    }
    if (!people.length && !chats.length) {
        const title = query ? `No one matches "${escapeChatHTML(query)}"` : "No one here yet";
        list.innerHTML = newGroup + findFriends + `<div class="chat-no-people"><span aria-hidden="true">${uiIcon('person-question')}</span><strong>${title}</strong>${query ? '<small>Try a first name or @username.</small>' : ''}</div>`;
        return;
    }
    let offset = 0;
    let html = newGroup + findFriends;
    for (const [title, rows] of sections) {
        const visible = rows.slice(0, this.limit - offset);
        if (visible.length) html += '<h3 class="chat-create-section">' + title + '</h3>' + visible.map(personRow).join("");
        offset += visible.length;
    }
    if (offset < people.length) html += '<button type="button" class="secondary-button" data-create-more>Show more</button>';
    if (chats.length) html += '<h3 class="chat-create-section">Your groups</h3>' + chats.map(groupRow).join("");
    list.innerHTML = html;
}
