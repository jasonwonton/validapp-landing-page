// Chat details, full screen, as iOS draws it (ChatRoomDetailsViews.swift and
// ChatDetailsView+Settings/+Sections/+Safety/+Actions): the photo, name and
// people count, then Group name, People, Chat history, Appearance,
// Notifications and the safety rows. Loaded the first time it opens. The room
// (index.js) keeps the history, appearance and notification saves; what is
// only on this screen (name, photo, people, person rows) is here.
import { ACTION_ICONS } from "../safety/action-sheet-view.js";
import { SAFETY_FLOWS_UNAVAILABLE, PERSON_SAFETY_COPY, confirmUnblock } from "../safety/person-safety.js";
import { ensureSafetyStylesheet } from "../safety/stylesheet.js";
import { COPY as FRIENDS_COPY } from "../friends/model.js";
import { alertSheet, confirmSheet } from "../ui-dialogs.js";
import { mediaImageMarkup } from "../media-url.js";
import { uiIcon } from "../ui-icons.js";
import { userMessage } from "../user-message.js";
import { CHAT_COLOR_STYLES, CHAT_FONT_STYLES } from "./appearance.js";
import { prepareChatMedia } from "./media.js";
import { displayMember, escapeChatHTML as esc, safeMediaURL } from "./models.js";

const glyph = (body) => `<svg class="ui-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${body}</svg>`;
// SF Symbols eraser, bell.slash.fill, exclamationmark.bubble.fill, person.badge.minus, chevron.up.
const ICONS = {
    ...ACTION_ICONS,
    eraser: glyph('<path d="m8 20-4.6-4.6a2 2 0 0 1 0-2.8l9.2-9.2a2 2 0 0 1 2.8 0l5.2 5.2a2 2 0 0 1 0 2.8L12 20Z"/><path d="m8 8 8 8M8 20h12"/>'),
    "bell-slash": glyph('<path d="m3 3 18 18"/><path d="M8.4 4.6A6 6 0 0 1 18 9.2V14l.9 1.3M16 18H5.05a.9.9 0 0 1-.75-1.4L6 14V9.2c0-.6.1-1.2.3-1.8M9.7 20.5a2.4 2.4 0 0 0 4.6 0"/>'),
    "report-chat": glyph('<path fill="currentColor" d="M5.5 4h13A2.5 2.5 0 0 1 21 6.5v8a2.5 2.5 0 0 1-2.5 2.5H12l-4.5 4v-4h-2A2.5 2.5 0 0 1 3 14.5v-8A2.5 2.5 0 0 1 5.5 4Z"/><path stroke="var(--white)" d="M12 7.5v3.5M12 13.900v.1"/>'),
    "person-minus": glyph('<circle cx="10" cy="7.5" r="3.5"/><path d="M3.5 20v-1.5a5 5 0 0 1 5-5h3M15.5 17h6"/>'),
    up: glyph('<path d="m6 15 6-6 6 6"/>'),
};
const PEOPLE_SHOWN = 4;

// ChatSettingsChoice rows: every new message, Mementos only, or none.
const NOTIFICATION_CHOICES = [
    { value: "all", label: "All messages", subtitle: "Every new message", icon: uiIcon("bell-badge"), accent: "blue" },
    { value: "daily_only", label: "Mementos only", subtitle: "Only daily Memento posts", icon: uiIcon("camera-filled"), accent: "pink" },
    { value: "muted", label: "Muted", subtitle: "No push notifications", icon: ICONS["bell-slash"], accent: "teal" },
];

let stylesheet;
function ensureStylesheet() {
    if (stylesheet) return stylesheet;
    const link = document.createElement("link");
    link.rel = "stylesheet";
    link.href = new URL("./details.css", import.meta.url).href;
    stylesheet = new Promise(resolve => {
        link.addEventListener("load", resolve, { once: true });
        link.addEventListener("error", resolve, { once: true });
    });
    document.head.append(link);
    return stylesheet;
}

/** Everything the screen needs before it can be shown. */
export const prepareDetails = () => Promise.all([ensureStylesheet(), ensureSafetyStylesheet()]);

function row({ act, id = "", label, subtitle = "", icon, tone = "" }) {
    return `<button type="button" class="safety-action-row chat-details-row ${tone}" ${act}="${esc(id)}">
        <span class="safety-action-icon">${icon}</span><span class="safety-action-label">${esc(label)}${subtitle ? `<small>${esc(subtitle)}</small>` : ""}</span></button>`;
}

export function createChatDetails(room) {
    const { dialog, api, store, userId, getConfig, showToast, feedback } = room;
    const content = dialog.querySelector(".chat-settings-content");
    // One visit's own state: the name being typed, the whole list, what is saving.
    let view = null;

    const chatNow = () => store.state.detail?.chat || store.state.chats.find(chat => chat.id === store.state.activeChatId) || null;
    const membersNow = () => store.state.detail?.members || null;
    const memberFor = id => (membersNow() || []).find(member => String(member.user_id) === String(id));
    const self = member => String(member.user_id) === String(userId());
    const firstName = member => member?.first_name?.trim() || (member ? displayMember(member) : "");
    const friendsStore = () => (room.friendsEnabled() ? room.friends()?.store : null);

    // Every answer belongs to the account and room it was asked in.
    function visitCheck() {
        const viewer = userId(), revision = api.sessionRevision, chatId = store.state.activeChatId;
        return () => Boolean(viewer) && viewer === userId() && revision === api.sessionRevision && chatId === store.state.activeChatId;
    }
    const failed = (error, fallback = "Try again.") => alertSheet({ title: "Couldn't update chat", message: userMessage(error, fallback) });

    // ChatDetailsView.canRemove.
    function canRemove(chat, member) {
        if (!room.isGroupChat(chat) || self(member) || member.role === "owner") return false;
        return chat.role === "owner" || (chat.role === "admin" && member.role === "member");
    }

    // ChatDetailsView.pairRelation: the Friends store's once it knows, else the chat's.
    function relationOf(member, chat = null) {
        const known = friendsStore()?.relation?.(member.user_id);
        if (known) return known;
        if (!chat) return null;
        if (chat.friendship === "friends") return "added";
        if (chat.friendship === "requested" || chat.friend_request === "outgoing") return "requested";
        if (chat.friendship === "incoming" || chat.friend_request === "incoming") return "added_you";
        return "none";
    }

    function avatar(source, title, className) {
        const initial = (Array.from(String(title || "").trim())[0] || "V").toUpperCase();
        const image = safeMediaURL(source, api);
        return `<span class="chat-avatar ${className}" aria-hidden="true">${image ? mediaImageMarkup(image, { initials: initial }) : esc(initial)}</span>`;
    }

    function profileMarkup(chat, group) {
        const count = membersNow()?.length ?? Number(chat.accepted_count || 0) + Number(chat.pending_count || 0);
        const peer = (membersNow() || chat.member_previews || []).find(member => !self(member));
        const photo = view.photoPreview || (group ? chat.chat_photo_url : chat.pair_profile_picture_url || peer?.profile_picture_url);
        const editable = group && ["owner", "admin"].includes(chat.role);
        return `<section class="chat-details-profile">${avatar(photo, chat.display_name, "chat-details-photo")}
            <h2>${esc(chat.display_name)}</h2><p>${count} ${count === 1 ? "person" : "people"}</p>
            ${editable ? `<label class="chat-details-photo-pill">${uiIcon("camera-filled")}<span>${photo ? "Change photo" : "Add photo"}</span><input class="visually-hidden" type="file" accept="image/*" aria-label="Choose group photo" ${view.savingPhoto ? "disabled" : ""}></label>` : ""}
            ${view.savingPhoto ? `<small role="status">Saving…</small>` : ""}</section>`;
    }

    function nameMarkup(chat) {
        const saved = chat.display_name || "";
        return `<section><h3>Group name</h3><div class="chat-details-card">${chat.membership_status === "accepted"
            ? `<label class="chat-name-setting"><input maxlength="40" aria-label="Group name" placeholder="Group name" autocapitalize="words" enterkeyhint="done" value="${esc(view.name ?? (chat.name || saved))}"><button type="button" data-details-save-name ${canSaveName(chat) ? "" : "hidden"} ${view.savingName ? "disabled" : ""}>Save</button></label>`
            : `<p>${esc(saved)}</p>`}</div></section>`;
    }
    function canSaveName(chat) {
        const typed = (view.name ?? "").trim();
        return Boolean(typed) && typed !== chat.display_name;
    }

    function memberMarkup(member) {
        const mine = self(member);
        const name = displayMember(member);
        const role = member.status !== "accepted" ? "Invite pending" : member.role === "owner" ? "Owner" : member.role === "admin" ? "Admin" : "Member";
        const presence = !mine && member.status === "accepted" && member.is_blocked_by_viewer !== true
            ? `data-presence-member="${esc(member.user_id)}" data-presence-fallback="${role}"` : "";
        const badge = getConfig()?.school_email_badge_enabled === true && member.school_email_verified === true
            ? `<span class="chat-details-badge" role="img" aria-label="School email verified">${uiIcon("seal-check")}</span>` : "";
        const identity = `${avatar(member.profile_picture_url_thumb || member.profile_picture_url, name, "")}<span class="chat-details-names"><strong>${esc(name)}${mine ? " (you)" : ""}${badge}</strong><small ${presence}>${role}</small></span>`;
        const opens = room.openProfile && room.friendsEnabled() && !mine;
        return `<div class="chat-settings-member">${opens
            ? `<button type="button" class="chat-details-person" data-details-profile="${esc(member.user_id)}" aria-description="Opens their profile">${identity}</button>`
            : `<div class="chat-details-person">${identity}</div>`}${mine ? "" : `<button type="button" class="chat-details-more" data-details-member="${esc(member.user_id)}" aria-label="Actions for ${esc(name)}">${uiIcon("more")}</button>`}</div>`;
    }

    function peopleMarkup(chat) {
        const members = membersNow();
        const canInvite = members && chat.membership_status === "accepted" && members.length < Number(chat.member_cap || 50);
        const rows = members ? members.slice(0, view.allPeople ? members.length : PEOPLE_SHOWN).map(memberMarkup).join("")
            : `<p class="chat-details-loading" role="status">Loading people…</p>`;
        return `<section><h3>People</h3><div class="chat-details-card chat-details-people">${rows}
            ${members?.length > PEOPLE_SHOWN ? `<button type="button" class="chat-details-all" data-details-all><span>${view.allPeople ? "Show fewer people" : `See all ${members.length} people`}</span>${view.allPeople ? ICONS.up : uiIcon("down")}</button>` : ""}
            ${canInvite ? `<button class="chat-details-add" type="button" data-add-current-chat>${uiIcon("person-badge-plus")}Add people</button>` : ""}
            ${room.canPlan(chat) ? `<button class="chat-details-add" type="button" data-chat-plan>${uiIcon("calendar-plus")}Make a plan</button>` : ""}</div></section>`;
    }

    function historyMarkup() {
        return `<section class="chat-history-setting"><h3>Chat history</h3><div class="chat-details-card"><div data-history-options></div><p data-history-status role="status"></p><button type="button" class="chat-details-retry" data-retry-history hidden>Try again</button><button type="button" class="chat-details-line" data-clear-history>${ICONS.eraser}<span>Clear unsaved history</span></button><button type="button" class="chat-details-line" data-hide-chat>${uiIcon("eye-slash")}<span>Hide chat</span></button></div><small>Hold a message, then tap Save in chat.</small></section>`;
    }

    function appearanceMarkup(appearance) {
        return `<section class="chat-appearance-setting"><h3>Appearance</h3><div class="chat-details-card">
            <label class="chat-details-font"><span>Chat font</span><select aria-label="Chat font">${CHAT_FONT_STYLES.map(({ value, label }) => `<option value="${value}" ${appearance.font === value ? "selected" : ""}>${label}</option>`).join("")}</select></label>
            <div class="chat-color-options" role="group" aria-label="Chat color">${CHAT_COLOR_STYLES.map(({ value, label }) => `<button type="button" data-chat-appearance-color="${value}" aria-label="${label} chat color" aria-pressed="${appearance.color === value}" class="${appearance.color === value ? "selected" : ""}"><span>${appearance.color === value ? uiIcon("check") : ""}</span></button>`).join("")}</div>
            <p class="chat-appearance-preview">This is how your chat will look.</p></div>
            <small>Only you see these choices. They are stored on this device and never sent to the chat.</small></section>`;
    }

    function notificationsMarkup(chat) {
        const level = chat.notification_level || "all";
        return `<section class="chat-notification-setting"><h3>Notifications</h3><div class="chat-details-card chat-notification-options" role="radiogroup" aria-label="Notifications">${NOTIFICATION_CHOICES.map(({ value, label, subtitle, icon, accent }) => `<button type="button" role="radio" class="chat-history-choice chat-notification-choice ${accent} ${level === value ? "selected" : ""}" data-notification-level="${value}" aria-checked="${level === value}" ${room.notificationSaving() ? "disabled" : ""}><i>${icon}</i><span><strong>${label}</strong><small>${subtitle}</small></span><span class="chat-choice-check" aria-hidden="true">${level === value ? uiIcon("check") : ""}</span></button>`).join("")}</div><small>This setting applies to your account, not the other people in this chat.</small></section>`;
    }

    // ChatDetailsView+Safety.pairRows / chatRows.
    function safetyMarkup(chat, group) {
        const pair = group ? null : (membersNow() || []).find(member => !self(member));
        let person = "";
        if (pair) {
            const id = pair.user_id, first = firstName(pair), blocked = pair.is_blocked_by_viewer === true;
            const friendsOn = Boolean(friendsStore());
            const relation = relationOf(pair, chat);
            person = `<section class="chat-details-safety"><h3>${esc(displayMember(pair))}</h3>
                ${friendsOn && !blocked && relation === "none" && friendsStore().canAddPeople?.() ? row({ act: "data-details-add", id, label: `Add ${first}`, icon: uiIcon("person-badge-plus") }) : ""}
                ${friendsOn && !blocked && relation === "added_you" ? row({ act: "data-details-accept", id, label: `Accept ${first}`, icon: uiIcon("check"), tone: "is-accept" }) : ""}
                ${friendsOn && !blocked && relation === "added" ? row({ act: "data-details-unfriend", id, label: FRIENDS_COPY.removeFriend, icon: ICONS["person-minus"] }) : ""}
                ${row({ act: "data-details-report", id, label: `Report ${first}`, subtitle: "Their account. Blocks them too.", icon: ICONS.flag })}
                ${blocked ? row({ act: "data-details-unblock", id, label: PERSON_SAFETY_COPY.unblock, icon: ICONS.unblock })
                    : row({ act: "data-details-block", id, label: PERSON_SAFETY_COPY.block, icon: ICONS.block, tone: "is-destructive" })}</section>`;
        }
        return `${person}<section class="chat-details-safety"><h3>${group ? "This group" : "This chat"}</h3>
            ${row({ act: "data-report-current-chat", label: group ? "Report group" : "Report chat", subtitle: group ? "" : "Messages in this chat. Doesn't block.", icon: ICONS["report-chat"] })}
            ${row({ act: "data-leave-current-chat", label: group ? "Leave group" : "Leave and delete chat", icon: uiIcon("leave"), tone: "is-destructive" })}
            ${group ? `<small>Blocking or unfriending someone doesn't take either of you out of this group. To report or block one person, tap More on their row.</small>` : ""}</section>`;
    }

    function render() {
        const chat = chatNow();
        if (!view || !chat) return;
        if (view.chatId !== chat.id) return close();
        const group = room.isGroupChat(chat);
        const accepted = chat.membership_status === "accepted";
        if (!content.querySelector(".chat-details-body")) {
            content.innerHTML = `<header><span></span><strong>Chat details</strong><button type="button" data-close-settings>Done</button></header><div class="chat-details-body safety-action-sheet"></div>`;
        }
        const body = content.querySelector(".chat-details-body");
        const typing = document.activeElement?.matches?.(".chat-name-setting input") && body.contains(document.activeElement);
        body.innerHTML = [
            profileMarkup(chat, group), group ? nameMarkup(chat) : "", peopleMarkup(chat), accepted ? historyMarkup() : "",
            appearanceMarkup(room.appearance()), accepted ? notificationsMarkup(chat) : "", safetyMarkup(chat, group),
        ].join("");
        if (typing) body.querySelector(".chat-name-setting input")?.focus({ preventScroll: true });
        room.afterRender();
    }

    // MARK: Opening and closing

    function open() {
        view = { chatId: chatNow()?.id, name: null, allPeople: false, savingName: false, savingPhoto: false, photoPreview: "" };
        if (!view.chatId) return;
        content.replaceChildren();
        render();
        dialog.showModal();
        content.querySelector(".chat-details-body").scrollTop = 0;
        content.querySelector("[data-close-settings]").focus({ preventScroll: true, focusVisible: false });
        void loadPair();
    }
    function close() {
        view = null;
        void room.closeDialog();
    }

    // loadPairSafety: whether you're friends, for a 1:1's Add, Accept or Remove friend.
    async function loadPair() {
        const chat = chatNow(), friends = friendsStore();
        const pair = !room.isGroupChat(chat) && (membersNow() || []).find(member => !self(member));
        if (!pair || !friends || view.pairAsked || chat.friendship || friends.relation(pair.user_id)) return;
        view.pairAsked = true;
        const current = visitCheck();
        await lookup(pair);
        if (current()) render();
    }
    async function lookup(member) {
        const friends = friendsStore();
        if (!friends || friends.relation(member.user_id)) return;
        try {
            if (friends.canAddPeople() && member.username) await friends.lookup(member.username, { personId: member.user_id });
            else await friends.loadAllFriends();
        } catch (_) { /* Not known: no friend row. */ }
    }

    // The member's profile covers this screen; closing it comes back here.
    async function openProfile(member) {
        const screen = document.getElementById("classmateProfileDialog");
        const current = visitCheck();
        const kept = view, top = content.querySelector(".chat-details-body").scrollTop;
        feedback("selection");
        await room.closeDialog();
        if (!current()) return;
        void room.openProfile({
            user_id: member.user_id, first_name: member.first_name, last_name: member.last_name, username: member.username,
            profile_picture_url: safeMediaURL(member.profile_picture_url, api), profile_picture_url_thumb: safeMediaURL(member.profile_picture_url_thumb, api),
        }, { unavailableToast: true });
        if (!screen || screen.classList.contains("hidden")) return;
        // Its Chat button leaves for the room: then details stay closed.
        let chatting = false;
        const leaves = event => { chatting ||= Boolean(event.target.closest("[data-friend-profile-act=chat]")); };
        screen.addEventListener("click", leaves, true);
        const back = new MutationObserver(async () => {
            if (!screen.classList.contains("hidden")) return;
            back.disconnect();
            screen.removeEventListener("click", leaves, true);
            // Its own Back button is still stepping off its history entry.
            if (history.state?.detail === screen.id) await new Promise(resolve => window.addEventListener("popstate", resolve, { once: true }));
            if (chatting || !current() || !room.isShown() || dialog.open) return;
            view = kept;
            render();
            dialog.showModal();
            content.querySelector(".chat-details-body").scrollTop = top;
        });
        back.observe(screen, { attributes: true, attributeFilter: ["class"] });
    }

    // MARK: A person's rows

    /** PersonActionsSheet's list: this group's rows, then Remove friend, Report, Block. */
    async function memberMenu(member) {
        const chat = chatNow();
        const current = visitCheck();
        const name = displayMember(member), blocked = member.is_blocked_by_viewer === true;
        const sheet = document.createElement("dialog");
        sheet.className = "ui-sheet safety-action-sheet chat-details-person-sheet";
        sheet.setAttribute("aria-label", name);
        const act = "data-sheet-action";
        const extras = [
            room.openProfile && room.friendsEnabled() ? row({ act, id: "profile", label: "View profile", icon: uiIcon("person-circle") }) : "",
            canRemove(chat, member) ? row({ act, id: "remove", label: member.status === "invited" ? "Cancel invite" : "Remove from group", icon: ICONS["person-minus"], tone: "is-destructive" }) : "",
        ].join("");
        const draw = () => {
            const friend = !blocked && friendsStore() && relationOf(member) === "added";
            sheet.innerHTML = `<div class="safety-action-content"><header class="chat-details-person-head">${avatar(member.profile_picture_url_thumb || member.profile_picture_url, name, "")}<h2 tabindex="-1">${esc(name)}</h2></header>
                <div class="safety-action-list">${extras}${extras ? `<hr>` : ""}${friend ? row({ act, id: "unfriend", label: FRIENDS_COPY.removeFriend, icon: ICONS["person-minus"] }) : ""}
                ${row({ act, id: "report", label: PERSON_SAFETY_COPY.report, icon: ICONS.flag })}
                ${blocked ? row({ act, id: "unblock", label: PERSON_SAFETY_COPY.unblock, icon: ICONS.unblock }) : row({ act, id: "block", label: PERSON_SAFETY_COPY.block, icon: ICONS.block, tone: "is-destructive" })}</div>
                <button class="secondary-button safety-action-cancel" type="button" ${act}="">Cancel</button></div>`;
        };
        draw();
        const choice = await new Promise(resolve => {
            let picked = "";
            sheet.addEventListener("click", event => {
                const button = event.target.closest(`[${act}]`);
                const box = sheet.getBoundingClientRect();
                const outside = event.target === sheet && (event.clientX < box.left || event.clientX > box.right || event.clientY < box.top || event.clientY > box.bottom);
                if (!button && !outside) return;
                picked = button?.dataset.sheetAction || "";
                sheet.close();
            });
            sheet.addEventListener("close", () => { sheet.remove(); resolve(picked); }, { once: true });
            document.body.append(sheet);
            sheet.showModal();
            sheet.querySelector("h2").focus({ preventScroll: true });
            if (friendsStore() && !relationOf(member)) void lookup(member).then(() => { if (sheet.open && current() && relationOf(member) === "added") draw(); });
        });
        if (!choice || !current() || !view) return;
        if (choice === "profile") return openProfile(member);
        return personActions[choice]?.(member);
    }

    async function friendAction(run) {
        const current = visitCheck();
        const result = await run();
        if (!current()) return;
        render();
        if (result && !result.ok && !result.cancelled && result.message) await alertSheet({ title: "Couldn't update chat", message: result.message });
    }

    const personActions = {
        add: member => friendAction(() => friendsStore()?.add(member)),
        accept: member => friendAction(() => friendsStore()?.accept(member)),
        unfriend: member => friendAction(() => room.friends()?.flows.unfriend(member, { name: firstName(member) })),
        async remove(member) {
            const invited = member.status === "invited", name = displayMember(member);
            if (!await confirmSheet(invited ? {
                title: "Cancel invite?", message: "They won't be able to join this group unless an admin invites them again.",
                confirmLabel: "Cancel Invite", destructive: true,
            } : {
                title: `Remove ${name}?`, message: "They'll immediately lose access and stop receiving new messages. Mementos they already shared stay in the group.",
                confirmLabel: "Remove", destructive: true,
            })) return;
            const current = visitCheck(), detail = store.state.detail;
            if (!detail || !view) return;
            const before = detail.members;
            detail.members = before.filter(item => item !== member);
            render();
            try {
                room.presence?.invalidate();
                await api.removeChatMember(userId(), detail.chat.id, member.user_id);
                room.presence?.invalidate();
                if (!current()) return;
                feedback("success");
            } catch (error) {
                if (!current()) return;
                detail.members = before;
                render();
                return failed({ message: `${name} couldn't be removed. ${userMessage(error, "Try again.")}` }, `${name} couldn't be removed. ${userMessage(error, "Try again.")}`);
            }
            await room.reload().catch(() => null);
        },
        async block(member) {
            const current = visitCheck();
            if (!await room.blockInSheet(firstName(member), member.user_id) || !current()) return;
            showToast?.("Person blocked");
            if (!room.isGroupChat(chatNow())) close();
            else member.is_blocked_by_viewer = true;
            await room.loadChats();
            if (current()) render();
        },
        async unblock(member) {
            const current = visitCheck();
            if (!await confirmUnblock({ firstName: firstName(member) }) || !current()) return;
            try {
                room.presence?.invalidate();
                await api.unblockUser(userId(), member.user_id);
                room.presence?.invalidate();
                if (current()) await room.reload();
            } catch (error) {
                if (current()) showToast?.(userMessage(error, "Couldn’t unblock this person. Please try again."));
            }
        },
        // The user report, which blocks them too; you both stay in the group.
        async report(member) {
            const current = visitCheck();
            try {
                const { reportPerson } = await import("../safety/index.js");
                const sent = await reportPerson({
                    api, viewerId: userId(), reportedUserId: member.user_id, firstName: firstName(member),
                    photosEnabled: getConfig()?.enable_report_photos === true, userMessage,
                });
                if (!sent || !current()) return;
                if (!room.isGroupChat(chatNow())) { close(); return await room.reload(); }
                await room.reload();
            } catch (_) { return void showToast?.(SAFETY_FLOWS_UNAVAILABLE); }
            // personActionFinished: a report from a group offers to leave.
            if (!current() || !view) return;
            if (await confirmSheet({
                title: "Report submitted", message: `Your report about ${displayMember(member)} was sent for review. Would you also like to leave this group?`,
                confirmLabel: "Leave Group", cancelLabel: "Stay", destructive: true,
            }) && current()) await room.leave();
        },
    };

    // MARK: Name and photo

    async function saveName() {
        const chat = chatNow();
        if (!view || view.savingName || !canSaveName(chat)) return;
        const current = visitCheck(), visit = view;
        visit.savingName = true;
        render();
        try {
            const updated = await api.updateChatName(userId(), chat.id, visit.name.trim());
            if (!current()) return;
            visit.name = null;
            room.updated(updated);
        } catch (error) {
            if (current()) void failed(error);
        } finally {
            visit.savingName = false;
            if (current() && visit === view) render();
        }
    }

    async function savePhoto(input) {
        const file = input.files?.[0];
        if (!file || !view || view.savingPhoto) return;
        const current = visitCheck(), visit = view, chatId = chatNow().id;
        visit.savingPhoto = true;
        visit.photoPreview = URL.createObjectURL(file);
        render();
        try {
            const prepared = await prepareChatMedia(file);
            if (prepared.kind !== "photo") throw new Error("That photo couldn't be opened");
            const updated = await api.uploadChatPhoto(userId(), chatId, prepared.file);
            if (!current()) return;
            room.updated(updated);
        } catch (error) {
            if (current()) void failed(error);
        } finally {
            URL.revokeObjectURL(visit.photoPreview);
            visit.photoPreview = "";
            visit.savingPhoto = false;
            if (current() && visit === view) render();
        }
    }

    content.addEventListener("click", event => {
        const button = event.target.closest("button");
        if (!button || !view) return;
        const data = button.dataset;
        if (button.hasAttribute("data-details-save-name")) return void saveName();
        if (button.hasAttribute("data-details-all")) { view.allPeople = !view.allPeople; return render(); }
        const [key, id] = Object.entries(data).find(([name]) => name.startsWith("details")) || [];
        const member = key && memberFor(id);
        if (!member) return;
        if (key === "detailsProfile") return openProfile(member);
        if (key === "detailsMember") { feedback("light"); return void memberMenu(member); }
        void personActions[key.slice("details".length).toLowerCase()]?.(member);
    });
    content.addEventListener("input", event => {
        if (!view || !event.target.matches(".chat-name-setting input")) return;
        view.name = event.target.value;
        content.querySelector("[data-details-save-name]").hidden = !canSaveName(chatNow());
    });
    content.addEventListener("keydown", event => {
        if (event.key !== "Enter" || !event.target.matches(".chat-name-setting input")) return;
        event.preventDefault();
        void saveName();
    });
    content.addEventListener("change", event => {
        if (event.target.matches(".chat-details-photo-pill input")) void savePhoto(event.target);
        else if (event.target.matches(".chat-details-font select")) room.setAppearance({ font: event.target.value });
    });

    return { open, close, render() {
        if (!view || !dialog.open) return;
        render();
        void loadPair();
    } };
}
