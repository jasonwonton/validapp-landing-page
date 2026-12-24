// This sheet belongs only to an explicit sign-in or signup, never session restoration.
import { personCard } from "../chat/creation-friends.js";
import { inviteByText } from "../contacts/invite.js";
import { COPY, countsLine, friendsOnValid } from "../contacts/model.js";
import { mediaImageMarkup } from "../media-url.js";

export async function openFriendsClassmatesSheet({
    api, state, current, $, demoMode, rememberContactAccounts, escapeHTML, initials, avatarMarkup, displayName,
    createTrackedInvite, setButtonLoading, showToast, userMessage, apple, android, contactsHost, retryUpload, friends: friendsPage,
}) {
    const inviteLabel = apple ? "Invite via iMessage" : "Invite via text";
    const canInvite = button => current() && dialog.open && !signal.aborted
        && button.isConnected && !button.closest(".hidden");

    // iOS opens the Messages composer with the invite link; the web opens the
    // phone's texting app the same way, and shares the link on a computer.
    async function inviteFromOnboarding(button) {
        const label = button.textContent;
        setButtonLoading(button, true, "Opening…");
        try {
            if (apple || android) {
                const { opened } = await inviteByText(contactsHost, { phone: null, surface: null, current: () => canInvite(button) });
                if (!await opened) return;
            } else {
                const invite = await createTrackedInvite("other");
                if (!canInvite(button)) return;
                const link = invite?.share_url;
                if (!link) throw new Error("Couldn't create your invite link. Please try again.");
                if (navigator.share) await navigator.share({ title: "Join me on Valid", url: link });
                else await navigator.clipboard.writeText(link);
                void invite.sent();
                if (!navigator.share && canInvite(button)) showToast("Invite link copied");
            }
        } catch (error) {
            if (canInvite(button) && error.name !== "AbortError") showToast(userMessage(error, "Couldn't create your invite link. Please try again."));
        } finally {
            if (button.isConnected && !signal.aborted) {
                setButtonLoading(button, false);
                button.textContent = label;
            }
        }
    }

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

    const userId = api.user?.id;
    if (!userId || !current()) return;
    const dialog = $("#friendsClassmatesDialog");
    $("#friendsClassmatesPanel").classList.remove("hidden");
    $("#howToPlayPanel").classList.add("hidden");
    $("#friendsClassmatesDialog").classList.remove("how-to-play-step");
    $("#friendsClassmatesTitle").textContent = "Friends & Classmates";
    $("#friendsClassmatesTitle").classList.add("hidden");
    const controls = new AbortController();
    const { signal } = controls;
    dialog.addEventListener("cancel", event => event.preventDefault(), { signal });
    dialog.addEventListener("click", event => {
        const invite = event.target.closest("[data-onboarding-invite]");
        if (invite) void inviteFromOnboarding(invite);
        if (event.target.closest("[data-onboarding-retry]")) {
            state.signupContactUpload = retryUpload();
            void fill();
        }
        const add = event.target.closest("[data-quick-add]");
        if (add) void quickAdd(known.find((person) => person.user_id === add.dataset.quickAdd));
        if (event.target.closest("[data-quick-add-all]")) void quickAddAll();
    }, { signal });
    $("#friendsClassmatesContinue").addEventListener("click", showHowToPlayPanel, { signal });
    $("#howToPlayGetStarted").addEventListener("click", () => dialog.close(), { signal });
    const closed = new Promise(resolve => dialog.addEventListener("close", () => {
        controls.abort();
        resolve();
    }, { once: true }));
    let adds = null, friends = [], classmates = [], contacts = null, classmatesResult = null, uploadFailed = false;
    let store = null, known = [], addingAll = false;
    const added = new Set();
    dialog.showModal();
    await fill();
    await closed;
    // Play may already have counted an earlier list, before the upload was processed.
    if (current() && (Array.isArray(contacts) || Array.isArray(classmatesResult?.classmates))) {
        return { contacts, classmates: classmatesResult?.classmates };
    }

    async function fill() {
        $("#friendsClassmatesStatus").textContent = COPY.checking;
        $("#friendsClassmatesList").replaceChildren();
        $("#friendsClassmatesContinue").classList.add("hidden");
        const upload = await state.signupContactUpload;
        // More than the server matches before it answers (contacts/index.js).
        if (state.signupPickedContacts.length > 250) await new Promise((resolve) => setTimeout(resolve, demoMode ? 0 : 1200));
        if (!current() || !dialog.open) return;
        void loadKnown();
        [contacts, classmatesResult] = await Promise.all([
            api.getAllContacts(userId).catch(() => null),
            api.getClassmatesWithMetadata(userId, "", 500).catch(() => null),
            contactsHost.loadBlocks(),
        ]);
        if (!current() || !dialog.open) return;
        state.signupContactUpload = null;
        if (Array.isArray(contacts)) {
            state.playContacts = contacts;
            rememberContactAccounts(contacts);
        }
        if (classmatesResult?.classmates) {
            state.classmateDirectory = classmatesResult.classmates;
            state.classmates = classmatesResult.classmates;
        }
        friends = friendsOnValid(contacts, { userId, isBlocked: (id) => contactsHost.blockedIds().includes(String(id)) });
        classmates = (classmatesResult?.classmates || []).filter((classmate) => String(classmate.user_id) !== String(userId));
        uploadFailed = upload?.failed === true;
        $("#friendsClassmatesStatus").textContent = "";
        $("#friendsClassmatesContinue").classList.remove("hidden");
        draw();
        if (adds || (!friends.length && !classmates.length)) return;
        adds = await contactsHost.offerAdds({
            root: $("#friendsClassmatesList"), noticesAfter: $("#friendsClassmatesList"), signal, current: () => current() && dialog.open,
            find: findPerson,
        }).catch(() => null);
    }

    /** The lists, less anyone listed with Add at the top: each person once. */
    function draw() {
        // Still finding friends and classmates.
        if ($("#friendsClassmatesContinue").classList.contains("hidden")) return;
        const list = $("#friendsClassmatesList");
        const focused = list.contains(document.activeElement);
        const listed = new Set(known.map((person) => String(person.user_id)));
        const friendsShown = friends.filter((friend) => !listed.has(friend.id));
        const classmatesShown = classmates.filter((classmate) => !listed.has(String(classmate.user_id)));
        const schoolName = state.profile?.school_name || "";
        $("#friendsClassmatesTitle").textContent = contacts?.length || state.signupPickedContacts.length ? "Friends & Classmates" : "Classmates";
        $("#friendsClassmatesTitle").classList.remove("hidden");
        const parts = [];
        if (uploadFailed) parts.push(`<div class="friends-classmates-card"><small>${COPY.failed}</small><button class="primary-button" type="button" data-onboarding-retry>${COPY.tryAgain}</button></div>`);
        if (known.length) {
            parts.push(friendsSectionHeader("People you know on Valid"));
            parts.push(...known.map((person) => `<div class="friends-classmates-row">${avatarMarkup(person, "friends-classmates-avatar")}<span class="friends-classmates-copy"><strong>${escapeHTML(displayName(person))}</strong>${person.username ? `<small>@${escapeHTML(person.username)}</small>` : ""}</span><button class="friends-classmates-add" type="button" data-quick-add="${escapeHTML(person.user_id)}" aria-label="Add ${escapeHTML(displayName(person))}">Add</button></div>`));
            parts.push(`<button class="friends-classmates-add" type="button" data-quick-add-all${addingAll ? " disabled" : ""}>Add all</button>`);
        }
        if (friendsShown.length) {
            parts.push(friendsSectionHeader(`Friends on Valid (${friendsShown.length})`));
            parts.push(...friendsShown.map((friend) => {
                const letters = initials({ first_name: friend.first, last_name: friend.name.split(/\s+/)[1] || "" });
                const photo = friend.avatar && mediaImageMarkup([api.assetURL(friend.avatar)], { initials: letters });
                return `<div class="friends-classmates-row"><span class="friends-classmates-avatar" aria-hidden="true">${photo || escapeHTML(letters)}</span><span class="friends-classmates-copy"><strong>${escapeHTML(friend.name)}</strong><small>${escapeHTML(countsLine(friend) || friend.school || "Friend on Valid")}</small></span>${addSlot(friend.id)}</div>`;
            }));
        }
        if (classmatesShown.length) {
            parts.push(friendsSectionHeader(`Classmates on Valid (${classmatesShown.length})`));
            parts.push(...classmatesShown.map((classmate) => `<div class="friends-classmates-row">${avatarMarkup(classmate, "friends-classmates-avatar")}<span class="friends-classmates-copy"><strong>${escapeHTML(displayName(classmate))}</strong><small>${escapeHTML(classmate.username || "")}</small>${schoolName ? `<em>${escapeHTML(schoolName)}</em>` : ""}</span>${addSlot(classmate.user_id)}</div>`));
        } else if (friends.length) {
            parts.push(friendsSectionHeader("Classmates on Valid"));
            parts.push(friendsInviteCard("No classmates yet", "Invite your classmates to join!"));
        }
        if (!friends.length && !classmates.length && !known.length) {
            parts.push(friendsInviteCard(contacts?.length ? "No friends or classmates found yet" : "No classmates found yet", "Invite your friends to join!"));
        }
        list.innerHTML = parts.join("");
        if (focused) (list.querySelector("[data-quick-add]") || $("#friendsClassmatesContinue")).focus({ preventScroll: true });
        adds?.fill();
    }

    // "People you know on Valid" (iOS MutualContactsQuickAdd): the section shows
    // when there is somebody, and says nothing when there isn't.
    async function loadKnown() {
        store = (await Promise.resolve(friendsPage()).catch(() => null))?.store || null;
        const people = await store?.mutualContacts() || [];
        if (!people.length || !current() || !dialog.open) return;
        known = people.filter((person) => !added.has(person.user_id));
        draw();
    }

    /** Add takes the row away; a request that didn't go puts it back where it was. */
    async function quickAdd(person) {
        const index = known.indexOf(person);
        if (index < 0) return;
        known.splice(index, 1);
        added.add(person.user_id);
        draw();
        const { message } = await store.add(person);
        if (!current() || !dialog.open) return;
        // Requested, friends, or they had asked first: it went.
        const went = !["none", null].includes(store.relation(person.user_id));
        if (!went) {
            added.delete(person.user_id);
            known.splice(Math.min(index, known.length), 0, person);
            draw();
        }
        adds?.say(went ? null : message);
    }

    /** One after another, as tapping each would. */
    async function quickAddAll() {
        if (addingAll) return;
        addingAll = true;
        for (const person of [...known]) if (!signal.aborted) await quickAdd(person);
        addingAll = false;
        if (current() && dialog.open) draw();
    }

    /** Add on everyone found (friends/rows.js); a friend from the viewer's own contacts is known already. */
    function findPerson(id) {
        const friend = friends.find((item) => item.id === id);
        if (friend) return { person: personCard(friend), isContact: true };
        const classmate = classmates.find((item) => String(item.user_id) === id);
        return classmate ? { person: classmate } : null;
    }

    function addSlot(id) {
        return `<span class="add-slot" data-add-slot="${escapeHTML(id)}" hidden></span>`;
    }
}
