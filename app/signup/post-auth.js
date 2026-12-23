// This sheet belongs only to an explicit sign-in or signup, never session restoration.
export async function openFriendsClassmatesSheet({
    api, state, current, demoMode, rememberContactAccounts, escapeHTML, initials, avatarMarkup, displayName, formatSignupPhone, inviteLabel,
}) {
    const $ = selector => document.querySelector(selector);
    function friendsSectionHeader(title) {
        return `<h3 class="friends-classmates-header">${escapeHTML(title)}</h3>`;
    }

    function friendsInviteCard(title, subtitle) {
        return `<div class="friends-classmates-card friends-classmates-empty">
            <strong>${escapeHTML(title)}</strong>
            <small>${escapeHTML(subtitle)}</small>
            <button class="primary-button" type="button" data-onboarding-invite>${inviteLabel}</button>
        </div>`;
    }

    // FriendsAndClassmatesView step 1: EducationView ("How to Play"), then Get Started! closes it.
    function showHowToPlayPanel() {
        $("#friendsClassmatesPanel").classList.add("hidden");
        $("#friendsClassmatesDialog").classList.add("how-to-play-step");
        $("#howToPlayPanel").classList.remove("hidden");
        $("#howToPlayGetStarted").focus({ preventScroll: true });
    }

    // InviteFriendsView, after Friends & Classmates when contacts were picked.
    function showInviteFriendsPanel() {
        $("#howToPlayPanel").classList.add("hidden");
        $("#friendsClassmatesDialog").classList.remove("how-to-play-step");
        const picked = state.signupPickedContacts.filter((contact) => {
            const hash = state.signupContactHashes?.get(String(contact.phone_number));
            return !hash || !state.onboardingFriendsOnValid?.has(hash);
        });
        if (!picked.length) {
            $("#friendsClassmatesDialog").close();
            return;
        }
        $("#friendsClassmatesPanel").classList.add("hidden");
        $("#inviteFriendsPanel").classList.remove("hidden");
        $("#inviteFriendsList").innerHTML = picked.map((contact) => `<div class="friends-classmates-row"><span class="friends-classmates-avatar" aria-hidden="true">${escapeHTML(initials({ first_name: String(contact.name || "").split(/\s+/)[0], last_name: String(contact.name || "").split(/\s+/)[1] || "" }))}</span><span class="friends-classmates-copy"><strong>${escapeHTML(contact.name || formatSignupPhone(contact.phone_number))}</strong></span><button class="friends-classmates-invite" type="button" data-onboarding-invite="${escapeHTML(contact.phone_number)}">Invite</button></div>`).join("");
    }

    const userId = api.user?.id;
    if (!userId || !current()) return;
    const dialog = $("#friendsClassmatesDialog");
    $("#friendsClassmatesPanel").classList.remove("hidden");
    $("#howToPlayPanel").classList.add("hidden");
    $("#friendsClassmatesDialog").classList.remove("how-to-play-step");
    $("#inviteFriendsPanel").classList.add("hidden");
    $("#friendsClassmatesTitle").textContent = "Friends & Classmates";
    $("#friendsClassmatesTitle").classList.add("hidden");
    $("#friendsClassmatesStatus").textContent = "Finding friends and classmates...";
    $("#friendsClassmatesList").replaceChildren();
    $("#friendsClassmatesContinue").classList.add("hidden");
    const controls = new AbortController();
    const { signal } = controls;
    $("#friendsClassmatesContinue").addEventListener("click", showHowToPlayPanel, { signal });
    $("#howToPlayGetStarted").addEventListener("click", showInviteFriendsPanel, { signal });
    const closed = new Promise(resolve => dialog.addEventListener("close", () => {
        controls.abort();
        resolve();
    }, { once: true }));
    dialog.showModal();
    await (state.signupContactUpload || Promise.resolve());
    // The upload is processed in the background; matches show up on GET.
    if (state.signupContactUpload) await new Promise((resolve) => setTimeout(resolve, demoMode ? 0 : 1200));
    if (!current() || !dialog.open) return closed;
    const [contacts, classmatesResult] = await Promise.all([
        api.getAllContacts(userId).catch(() => null),
        api.getClassmatesWithMetadata(userId, "", 500).catch(() => null),
    ]);
    if (!current() || !dialog.open) return closed;
    state.signupContactUpload = null;
    if (Array.isArray(contacts)) {
        state.playContacts = contacts;
        rememberContactAccounts(contacts);
    }
    if (classmatesResult?.classmates) {
        state.classmateDirectory = classmatesResult.classmates;
        state.classmates = classmatesResult.classmates;
    }
    const contactRows = Array.isArray(contacts) ? contacts : [];
    const friends = contactRows.filter((contact) => contact?.is_six7_user && contact.user_id && String(contact.user_id) !== String(userId));
    const classmates = (classmatesResult?.classmates || []).filter((classmate) => String(classmate.user_id) !== String(userId));
    const hasContactAccess = contactRows.length > 0 || state.signupPickedContacts.length > 0;
    state.onboardingFriendsOnValid = new Set(friends.map((friend) => String(friend.phone_number || "").toLowerCase()));
    const schoolName = state.profile?.school_name || "";
    $("#friendsClassmatesTitle").textContent = hasContactAccess ? "Friends & Classmates" : "Classmates";
    $("#friendsClassmatesTitle").classList.remove("hidden");
    $("#friendsClassmatesStatus").textContent = "";
    const parts = [];
    if (friends.length) {
        parts.push(friendsSectionHeader(`Friends on Valid (${friends.length})`));
        parts.push(...friends.map((friend) => {
            const votes = Math.max(0, Number(friend.vote_count || 0));
            const mutuals = Math.max(0, Number(friend.recommendation_strength || 0));
            const details = [mutuals ? `${mutuals} mutual${mutuals === 1 ? "" : "s"}` : "", votes ? `${votes} vote${votes === 1 ? "" : "s"}` : ""].filter(Boolean).join(" · ") || "Friend on Valid";
            return `<div class="friends-classmates-row"><span class="friends-classmates-avatar" aria-hidden="true">${escapeHTML(initials({ first_name: String(friend.name || "").split(/\s+/)[0], last_name: String(friend.name || "").split(/\s+/)[1] || "" }))}</span><span class="friends-classmates-copy"><strong>${escapeHTML(friend.name || "Friend")}</strong><small>${escapeHTML(details)}</small></span><span class="friends-classmates-pill">On Valid</span></div>`;
        }));
    }
    if (classmates.length) {
        parts.push(friendsSectionHeader(`Classmates on Valid (${classmates.length})`));
        parts.push(...classmates.map((classmate) => `<div class="friends-classmates-row">${avatarMarkup(classmate, "friends-classmates-avatar")}<span class="friends-classmates-copy"><strong>${escapeHTML(displayName(classmate))}</strong><small>${escapeHTML(classmate.username || "")}</small>${schoolName ? `<em>${escapeHTML(schoolName)}</em>` : ""}</span></div>`));
    } else if (friends.length) {
        parts.push(friendsSectionHeader("Classmates on Valid"));
        parts.push(friendsInviteCard("No classmates yet", "Invite your classmates to join!"));
    }
    if (!friends.length && !classmates.length) {
        parts.push(friendsInviteCard(hasContactAccess ? "No friends or classmates found yet" : "No classmates found yet", "Invite your friends to join!"));
    }
    $("#friendsClassmatesList").innerHTML = parts.join("");
    $("#friendsClassmatesContinue").classList.remove("hidden");
    return closed;
}
