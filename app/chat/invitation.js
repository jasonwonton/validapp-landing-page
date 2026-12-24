// The review of a chat invitation or friend request (ChatInvitationReviewView):
// its card, the check before accepting and the "…" menu. Chats (index.js) keeps
// the open invitation, its toolbar and the answers sent to the server.
import { SAFETY_FLOWS_UNAVAILABLE } from "../safety/person-safety.js";
import { confirmSheet } from "../ui-dialogs.js";
import { mediaImageMarkup } from "../media-url.js";
import { uiIcon } from "../ui-icons-more.js";
import { userMessage } from "../user-message.js";
import { displayMember, escapeChatHTML, friendInvitationOpener, invitedByDisplayName, isGroupChatSummary, safeMediaURL, SAY_HI_WAVE } from "./models.js";

export function createInvitationReview({
    api, userId, getConfig, feedback, showToast, friends,
    currentInvitation, sameInvitation, sameInvitationSession, senderUnavailable, invitationIsFriendRequest,
    conversationAvatarMarkup, loadInvitationPeople, acceptInvitation, blockInSheet,
    clearInvitation, renderInvitation, leaveInvitationScreen, removeChatRow, loadChats,
}) {
    function invitationWarningLines(current) {
        return current?.card && current.friends ? current.friends.warningLines(current.card) : [];
    }

    function invitationAvatar(chat) {
        return `<span class="chat-avatar chat-invite-avatar">${conversationAvatarMarkup(chat)}</span>`;
    }

    function draw(body, invitation) {
        const { chat } = invitation;
        const friendRequest = invitationIsFriendRequest(chat);
        // `working`: accepting or declining (the labels say so); `busy`: also
        // while the "…" sheet is open, which only holds the buttons.
        const working = invitation.working;
        const busy = working || invitation.actionsOpen === true;
        const inviter = invitedByDisplayName(chat);
        const opener = !friendRequest && friendInvitationOpener(chat);
        if (opener) {
            body.innerHTML = `<div class="chat-invite-card friend">${invitationAvatar(chat)}<h2>${escapeChatHTML(opener === SAY_HI_WAVE ? `${inviter} said hi` : inviter)}</h2><p class="chat-invite-opener ${opener === SAY_HI_WAVE ? 'wave' : ''}">${escapeChatHTML(opener)}</p><div class="chat-invite-actions-stack"><button type="button" class="chat-invite-primary" data-wave-back ${busy ? 'disabled' : ''}>${working ? 'Waving…' : `${SAY_HI_WAVE} Wave back`}</button><button type="button" class="chat-invite-secondary" data-invite-open ${busy ? 'disabled' : ''}>Open chat</button><button type="button" class="chat-invite-decline-link" data-invite-decline ${busy ? 'disabled' : ''}>Decline</button></div></div>`;
            return;
        }
        const summary = chat.invitation_story_context === 'reply' ? `${inviter} replied to your Story`
            : chat.invitation_story_context === 'share' ? `${inviter} sent you a Story`
            : isGroupChatSummary(chat) ? `${inviter} invited you · ${Number(chat.accepted_count || 0) + Number(chat.pending_count || 0)} people`
            : friendRequest ? `${chat.invited_by_first_name || inviter} wants to be friends`
            : `${inviter} invited you to chat`;
        const detail = chat.invitation_story_context ? "Accept to see the Story and message. The usual chat safety rules still apply."
            : friendRequest ? "Accept to be friends and chat." : "Accept to start chatting.";
        // Their first message, quoted (requestCard.latestMessagePreview ??
        // invitation_preview); "No message" when there is none or their
        // messages are held (FriendsCopy.requestNoMessage).
        const card = invitation.card;
        const held = card ? (typeof card.messages_held === "boolean" ? card.messages_held : card.held === true) : chat.people_request_messages_held === true;
        const quote = friendRequest && invitation.cardLoaded && !invitation.preview && !chat.invitation_story_context && !held
            ? String((card && invitation.friends ? invitation.friends.requestPreview(card) : null) ?? chat.invitation_preview ?? '').trim() : '';
        const noMessage = !friendRequest || !invitation.cardLoaded || chat.invitation_story_context ? ''
            : quote ? `<p class="chat-invite-opener chat-invite-request-preview">${escapeChatHTML(quote)}</p>`
            : `<p class="chat-invite-no-message">No message</p>`;
        // PeopleRequestWarningBox above the buttons: no connection with them, or an adult.
        const warning = friendRequest ? invitationWarningLines(invitation) : [];
        const warningBox = warning.length ? `<div class="chat-invite-warning" role="note">${warning.map((line) => `<p>${escapeChatHTML(line)}</p>`).join('')}</div>` : '';
        // ValidDecisionButtons: Remove / Follow back for a person, Decline / Join for a group.
        const declineLabel = friendRequest ? 'Remove' : 'Decline';
        const acceptLabel = isGroupChatSummary(chat) ? 'Join' : 'Follow back';
        const members = (invitation.detail?.members || []).filter(member => String(member.user_id) !== String(userId()));
        const people = !isGroupChatSummary(chat) ? '' : `<section class="chat-invite-people"><h3>Who's in this group</h3>${invitation.loadingPeople && !invitation.detail ? `<p role="status">Loading people…</p>`
            : invitation.peopleError ? `<p role="status">${escapeChatHTML(invitation.peopleError)}</p><button type="button" data-invite-retry-people>Try again</button>`
            : members.map(member => {
                const image = safeMediaURL(member.profile_picture_url, api);
                const initial = displayMember(member).slice(0, 1).toUpperCase();
                const tag = member.is_blocked_by_viewer === true ? `<em class="blocked">Blocked</em>` : member.role === 'owner' ? `<em>Owner</em>` : '';
                return `<div class="chat-invite-person"><span class="chat-avatar">${image ? mediaImageMarkup(image, { initials: initial }) : `<span>${escapeChatHTML(initial)}</span>`}</span><span><strong>${escapeChatHTML(displayMember(member))}</strong><small>${member.status === 'accepted' ? 'In the group' : 'Invited'}</small></span>${tag}</div>`;
            }).join('')}</section>`;
        const blocked = invitationHasBlockedMembers(invitation) ? `<p class="chat-invite-blocked" role="note">${uiIcon("warning-filled")}Someone you blocked is in this group.</p>` : '';
        const decisions = `<div class="chat-invite-actions"><button type="button" class="chat-invite-decline" data-invite-decline ${busy ? 'disabled' : ''}>${uiIcon('close')}<span>${declineLabel}</span></button><button type="button" class="chat-invite-accept" data-invite-accept ${busy || (friendRequest && (!invitation.cardReady || senderUnavailable(invitation))) || (isGroupChatSummary(chat) && invitation.loadingPeople) ? 'disabled' : ''}>${working ? '<span>Accepting…</span>' : `${uiIcon('check')}<span>${acceptLabel}</span>`}</button></div>`;
        if (friendRequest && invitation.preview?.count) {
            const previous = body.querySelector(".chat-request-timeline");
            const fromBottom = previous ? previous.scrollHeight - previous.scrollTop - previous.clientHeight : 0;
            body.innerHTML = `<div class="chat-request-timeline" role="region" tabindex="0" aria-label="Messages">${invitation.preview.html}</div>
                <div class="chat-invite-card chat-request-footer">
                    <div class="chat-request-byline">${invitationAvatar(chat)}<div><strong>${escapeChatHTML(chat.invited_by_first_name || inviter)} wants to be friends</strong>
                    <p>They won't know you've seen this until you accept.</p></div></div>
                    ${warningBox}${decisions}
                </div>`;
            const timeline = body.firstElementChild;
            timeline.scrollTop = timeline.scrollHeight - timeline.clientHeight - fromBottom;
            return;
        }
        body.innerHTML = `<div class="chat-invite-card">${invitationAvatar(chat)}<h2>${escapeChatHTML(chat.display_name)}</h2><p class="chat-invite-summary">${escapeChatHTML(summary)}</p><p class="chat-invite-detail">${escapeChatHTML(detail)}</p>${noMessage}${people}${blocked}${warningBox}${decisions}</div>`;
    }

    function invitationHasBlockedMembers(invitation) {
        return invitation.chat.has_viewer_blocked_member === true
            || (invitation.detail?.members || []).some(member => String(member.user_id) !== String(userId()) && member.is_blocked_by_viewer === true);
    }

    // Whether the viewer knows everyone they would join, from the contacts
    // they uploaded (ChatInvitationReviewModel.reviewBeforeAccepting).
    async function reviewInvitationContacts(current) {
        const chat = current.chat;
        let contacts = [];
        try { contacts = await api.getAllContacts(userId()); } catch (_) { return { unavailable: true, names: [] }; }
        const known = new Set((contacts || []).filter(contact => contact.user_id).map(contact => String(contact.user_id)));
        if (!known.size) return { unavailable: true, names: [] };
        if (isGroupChatSummary(chat)) {
            const names = (current.detail?.members || []).filter(member => String(member.user_id) !== String(userId()) && !known.has(String(member.user_id))).map(displayMember);
            return { unavailable: false, names };
        }
        return { unavailable: false, names: known.has(String(chat.owner_user_id)) ? [] : [invitedByDisplayName(chat)] };
    }

    async function reviewAndAcceptInvitation() {
        const invitation = currentInvitation();
        if (!sameInvitation(invitation) || invitation.working || senderUnavailable(invitation)) return;
        const current = invitation;
        if (invitationHasBlockedMembers(current)) {
            feedback('warning');
            if (!await confirmSheet({ mark: "warning-filled", title: "Someone you blocked is here", message: `Do you still want to join ${current.chat.display_name}?`, confirmLabel: "Join anyway", cancelLabel: "Not now" })) return;
        }
        if (!sameInvitation(current)) return;
        // A known friend request accepts in one tap, unless it carries a
        // warning: then the Requests list's "Do you know them?". A stranger's
        // (held) keeps the contacts check (reviewContactAndAccept).
        if (invitationIsFriendRequest(current.chat) && current.card?.held === false) {
            const lines = invitationWarningLines(current);
            if (lines.length) {
                const { friends } = current;
                feedback('warning');
                if (!await confirmSheet({ title: friends.checkTitle(friends.firstName(current.card)), message: friends.acceptCheckMessage(lines), confirmLabel: "Follow back", cancelLabel: "Cancel" })) return;
            }
            if (!sameInvitation(current)) return;
            return acceptInvitation();
        }
        if (isGroupChatSummary(current.chat) && !current.detail) await loadInvitationPeople();
        if (!sameInvitation(current)) return;
        if (isGroupChatSummary(current.chat) && !current.detail) return showToast?.("Couldn't verify everyone in this group. Try loading the people again before accepting.");
        const review = await reviewInvitationContacts(current);
        if (!sameInvitation(current)) return;
        if (review.unavailable || review.names.length) {
            feedback('warning');
            const title = review.unavailable || review.names.length !== 1 ? "Do you know everyone here?" : `Do you know ${review.names[0]}?`;
            const message = review.unavailable ? "Valid couldn't verify these people against your contacts. Only accept invitations from people you know."
                : review.names.length === 1 ? `${review.names[0]} isn't in your contacts. Only accept invitations from people you know.`
                : `${new Intl.ListFormat(undefined, { type: 'conjunction' }).format(review.names)} aren't in your contacts. Only accept invitations from people you know.`;
            if (!await confirmSheet({ mark: "person-question", title, message, confirmLabel: "Yes, accept", cancelLabel: "No" })) return;
        }
        if (sameInvitation(current)) await acceptInvitation();
    }

    // The "…" on a friend request (ChatInvitationReviewView.showActions →
    // PersonActionsSheet, relation addedYou): Report or Block. Either ends the
    // request and closes this screen (a user report blocks them too).
    async function inviteMoreActions() {
        const current = currentInvitation();
        if (!current || current.working || current.actionsOpen || !invitationIsFriendRequest(current.chat)) return;
        const chat = current.chat;
        const personId = String(chat.owner_user_id || '');
        if (!personId) return;
        const first = chat.invited_by_first_name || invitedByDisplayName(chat);
        // Busy from the first tap until the sheet is done (PersonActionsSheet
        // isWorking): one sheet, and no Follow back racing a block.
        if (current.actionsOpen) return;
        current.actionsOpen = true;
        renderInvitation();
        const done = () => { current.actionsOpen = false; if (currentInvitation() === current) renderInvitation(); };
        let safety;
        try { safety = await import("../safety/index.js"); } catch (_) { done(); return showToast?.(SAFETY_FLOWS_UNAVAILABLE); }
        if (!sameInvitation(current)) return;
        const choice = await safety.actionSheet({
            title: invitedByDisplayName(chat),
            actions: [
                { value: "report", label: "Report", icon: "flag" },
                { value: "block", label: "Block", icon: "block", destructive: true },
            ],
        });
        if (!sameInvitation(current) || !choice) return done();
        if (choice === "report") {
            const sent = await safety.reportPerson({
                api, viewerId: userId(), reportedUserId: personId, firstName: first,
                photosEnabled: getConfig()?.enable_report_photos === true, userMessage,
            });
            if (!sent) return done();
        } else if (choice === "block") {
            if (!await blockInSheet(first, personId)) return done();
        } else return done();
        // The server withdraws a pending request on a block (and a user report blocks).
        if (sameInvitationSession(current)) friends()?.store.forget(personId);
        if (!sameInvitation(current)) return;
        clearInvitation();
        removeChatRow(chat.id);
        renderInvitation();
        leaveInvitationScreen(current);
        await loadChats({ quiet: true });
    }

    return { draw, accept: reviewAndAcceptInvitation, more: inviteMoreActions };
}
