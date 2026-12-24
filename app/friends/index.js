// Friends and Add on the web, at parity with the iPhone app (research
// friends.md 2a-2f): the Chats header's Add friends button and its red
// request count, the Friends page (Requests, Your friends, Sent requests,
// Suggested, search), the friends list, Quick Add on the Chats list and the
// friend button on a profile. Off unless /config friends_enabled is true.
// The server decides every rule (age, parent, block, reach); this module only
// shows its answers, in the iOS words.

import { BLOCK_CHANGE_EVENT } from "../api.js";
import { createFeatureRequest } from "../feature-request.js";
import { userMessage } from "../user-message.js";
import { createFlows } from "./flows.js";
import { createFriendsPages } from "./page.js";
import { createFriendsStore } from "./store.js";
import {
    COPY, displayName, firstName, headerLabel, hideQuickAdd, listFailureMessage, profileAction, quickAddCards, quickAddHidden,
    quickAddPlacement, rowPill, sameId, badgeText,
} from "./model.js";
import { headerButtonMarkup, profileActionMarkup, quickAddMarkup, relationLineMarkup } from "./view.js";
import { scheduleIntro } from "./intro.js";
import { createWave, sentRequest } from "./wave.js";

/** Loaded with this module, on demand, so neither joins the startup shell. */
function ensureStylesheet() {
    const existing = document.querySelector("link[data-friends-styles]");
    if (existing) return existing.sheet ? Promise.resolve() : new Promise((resolve) => existing.addEventListener("load", resolve, { once: true }));
    const link = document.createElement("link");
    link.rel = "stylesheet";
    link.href = new URL("./styles.css", import.meta.url).href;
    link.dataset.friendsStyles = "";
    const loaded = new Promise((resolve) => {
        link.addEventListener("load", resolve, { once: true });
        link.addEventListener("error", resolve, { once: true });
    });
    document.head.append(link);
    return loaded;
}

const QUICK_ADD_ERROR_MS = 3_000;

/**
 * @param {object} options
 * @param {() => object} options.getAPI ValidAPI, or DemoAPI on the localhost demo
 * @param {boolean} options.demoMode
 * @param {() => string|null} options.getUserId
 * @param {() => object|null} options.getConfig the /config answer
 * @param {(screen: HTMLElement) => void} options.openScreen
 * @param {(screen: HTMLElement, options?: { leaving?: boolean }) => void} options.closeScreen
 * @param {(chatId: string) => void} options.openChat opens a room from outside Chats
 * @param {(person: object) => void} options.openProfile the web's profile for any person card
 * @param {() => Promise<object|null>} options.safety app.js's safetyFlows (null, after a toast, offline)
 * @param {(personId: string) => void} [options.onBlocked] a block or report from a row's "…": app.js's own lists
 */
export function createFriends({
    getAPI, demoMode = false, getUserId, getConfig, openScreen, closeScreen, openChat, openProfile, safety,
    reviewOutsideChats, onBlocked = null, storage = globalThis.localStorage,
}) {
    const request = createFeatureRequest({ getAPI, demoMode, loadDemo: () => import("./demo.js") });
    const store = createFriendsStore({ request, getUserId, userMessage });
    const flows = createFlows({ store, getAPI, getUserId, safety, getConfig, userMessage, onBlocked });
    const faceURL = (path) => (path ? getAPI()?.assetURL?.(path) || path : null);
    // The Wave toast after an Add (WaveToast.swift): the wave goes into the request's room.
    const wave = createWave({
        getUserId,
        send: ({ userId, chatId, clientRequestId, body }) => request(`/users/${encodeURIComponent(userId)}/chats/${encodeURIComponent(chatId)}/messages`, {
            method: "POST",
            body: JSON.stringify({ body, client_request_id: clientRequestId, timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC" }),
        }),
    });
    /** An Add on a surface with the toast (profile, Suggested, Quick Add): Requested · Wave. */
    function offerWave(person, result) {
        const sent = result?.ok ? sentRequest({ viewerId: getUserId(), person, outcome: result.outcome }) : null;
        if (sent) wave.show(sent);
        return result;
    }

    /**
     * /config friends_enabled. The localhost demo's /config (demo-api.js)
     * carries no such field: there `?friends=off` turns it off.
     */
    function enabled() {
        const value = getConfig?.()?.friends_enabled;
        if (typeof value === "boolean") return value;
        return demoMode && new URLSearchParams(location.search).get("friends") !== "off";
    }

    /**
     * /config posting_identities_enabled (For You profiles): the friends list
     * is then Friends | Sent. The demo's /config has none: ?identities=1.
     */
    function postingIdentities() {
        const value = getConfig?.()?.posting_identities_enabled;
        if (typeof value === "boolean") return value;
        return demoMode && new URLSearchParams(location.search).get("identities") === "1";
    }

    const profileDialog = () => document.getElementById("classmateProfileDialog");

    /**
     * Leaving for a chat: every screen of ours (and a profile over them) closes first.
     * `overFriends`: a friend's Chat opens over the Friends page, so its Back
     * returns there (ChatsTabView.navigate, origin .friends).
     */
    function leaveForChat(chatId, { overFriends = false } = {}) {
        const profile = profileDialog();
        if (profile && !profile.classList.contains("hidden")) closeScreen(profile, { leaving: true });
        pages.closeAll({ leaving: true });
        if (overFriends) history.pushState(history.state, "", location.href);
        openChat(chatId);
        if (overFriends) history.replaceState({ ...history.state, chatId: String(chatId), fromFriends: true }, "", location.href);
    }

    let reviewRequest;
    const pages = createFriendsPages({
        chatsOn: () => enabled() && chatsOn(),
        openRequest: card => enabled() && reviewRequest?.(card),
        reviewOutsideChats: (card, current) => enabled() && reviewOutsideChats?.(card, () => enabled() && current()),
        store, flows, faceURL, getUserId, getAPI, openScreen, closeScreen, openProfile, leaveForChat, offerWave, postingIdentities,
        schoolEmailBadges: () => getConfig?.()?.school_email_badge_enabled === true,
    });

    let started = false;
    let headerObserver = null;
    const headerButtons = new Set();
    const quickAdd = { root: null, section: null, error: null, errorTimer: null, observer: null };
    const profile = { dialog: null, person: null, generation: 0, error: null, opening: false, source: null };
    // The profile an add link is opening (add-link/): its Add says how the link came.
    let linkOpening = null;

    // MARK: - Changes

    // Unblocked anywhere: their next card and relation are the server's again.
    window.addEventListener(BLOCK_CHANGE_EVENT, ({ detail }) => {
        if (detail?.blocked !== false || !detail.personId || !sameId(detail.viewerId, getUserId())) return;
        store.restore(detail.personId);
        if (sameId(profile.person?.user_id, detail.personId)) profile.person = null;
    });
    store.events.addEventListener("change", () => {
        // Cancelled, removed, blocked or reported while their toast is up: it goes.
        const waving = wave.nudge?.request.personId;
        if (waving && store.relation(waving) !== "requested") wave.dismissFor(waving);
        renderHeader();
        pages.refresh();
        renderQuickAdd();
        renderProfile();
    });

    function onVisibilityChange() {
        // Back in the foreground: the count (one read a minute unless forced).
        if (document.visibilityState === "visible" && enabled() && getUserId()) void store.loadRequests();
    }

    /** Right after sign-in: the request count. */
    let stopIntro;
    async function start(launch) {
        if (!getUserId() || !enabled()) return;
        if (!started) {
            started = true;
            document.addEventListener("visibilitychange", onVisibilityChange);
        }
        await ensureStylesheet();
        const requests = store.loadRequests({ force: true });
        if (!launch?.current()) return;
        stopIntro?.();
        stopIntro = scheduleIntro({
            ...launch, requests, request, store, flows, wave, storage, faceURL, openPage, viewer: getUserId(),
        });
    }

    // MARK: - Chats header (ChatsTopBar "Add friends")

    function renderHeader() {
        const count = enabled() ? store.incoming().length : 0;
        for (const button of headerButtons) {
            if (!button.isConnected) { headerButtons.delete(button); continue; }
            button.hidden = !enabled() || (button.matches(".camera-friends") && !store.canAddPeople());
            button.setAttribute("aria-label", headerLabel(count));
            const badge = button.querySelector("[data-friends-badge]");
            const text = badgeText(count);
            badge.textContent = text;
            badge.classList.toggle("hidden", !text);
        }
    }

    /**
     * Puts the button in the Chats header's right side ([data-chat-header-actions]
     * inside `root`), once, and Quick Add by the chat list; waits for the
     * header if Chats hasn't drawn it yet. Called on every Chats activation.
     */
    async function mountChats(root) {
        if (!root || !getUserId()) return;
        if (!enabled()) {
            for (const button of headerButtons) button.remove();
            headerButtons.clear();
            removeQuickAdd();
            return;
        }
        await ensureStylesheet();
        const place = () => {
            const slot = root.querySelector("[data-chat-header-actions]");
            if (!slot) return false;
            let button = slot.querySelector("[data-open-friends]");
            if (!button) {
                slot.insertAdjacentHTML("afterbegin", headerButtonMarkup({ label: headerLabel(0), count: 0 }));
                button = slot.querySelector("[data-open-friends]");
                button.addEventListener("click", () => void openPage());
            }
            headerButtons.add(button);
            renderHeader();
            mountQuickAdd(root);
            return true;
        };
        void store.loadRequests();
        void store.loadQuickAdd().then(renderQuickAdd);
        headerObserver?.disconnect();
        headerObserver = null;
        if (place()) return;
        // One observer, gone once mounted (or on sign-out), never stacked across activations.
        headerObserver = new MutationObserver(() => {
            if (!place()) return;
            headerObserver?.disconnect();
            headerObserver = null;
        });
        headerObserver.observe(root, { childList: true, subtree: true });
    }

    async function openPage({ opensAllSuggestions = false, section = null, onClosed = null } = {}) {
        if (!enabled() || !getUserId()) return;
        await ensureStylesheet();
        pages.open({ opensAllSuggestions, section, onClosed });
    }

    /**
     * The same button and count on a Camera tab camera (MainTabCamera
     * CameraAddFriendsButton), once per camera. Its look is camera.css's.
     */
    async function mountCamera(sheet, onTap) {
        if (!getUserId()) return;
        await ensureStylesheet();
        let button = sheet.querySelector(".camera-friends");
        if (!button) {
            sheet.insertAdjacentHTML("beforeend", headerButtonMarkup({ label: headerLabel(0), count: 0 }));
            button = sheet.lastElementChild;
            button.className = "camera-friends";
            delete button.dataset.openFriends;
            button.addEventListener("click", onTap);
        }
        headerButtons.add(button);
        renderHeader();
        void store.loadRequests();
    }

    // MARK: - Quick Add (QuickAddStrip, ChatListView placement)

    function mountQuickAdd(root) {
        quickAdd.root = root;
        const listScreen = root.querySelector("[data-chat-screen='list']");
        if (!listScreen) return;
        if (!quickAdd.section || !quickAdd.section.isConnected) {
            quickAdd.section = document.createElement("section");
            quickAdd.section.className = "quick-add hidden";
            quickAdd.section.dataset.quickAdd = "";
            quickAdd.section.setAttribute("aria-label", COPY.quickAdd);
            quickAdd.section.addEventListener("click", onQuickAddClick);
        }
        placeQuickAdd();
        // The first chats to arrive decide where it sits; not again while read.
        quickAdd.observer?.disconnect();
        const chatList = listScreen.querySelector(".chat-list");
        if (chatList) {
            quickAdd.observer = new MutationObserver(() => placeQuickAdd());
            quickAdd.observer.observe(chatList, { childList: true });
        }
        renderQuickAdd();
    }

    function chatCount() {
        const chatList = quickAdd.root?.querySelector("[data-chat-screen='list'] .chat-list");
        return chatList ? chatList.querySelectorAll(":scope > [data-list-key]").length : 0;
    }

    /** Under the top with fewer than 3 chats; after the chats otherwise. */
    function placeQuickAdd() {
        const listScreen = quickAdd.root?.querySelector("[data-chat-screen='list']");
        if (!listScreen || !quickAdd.section) return;
        const where = quickAddPlacement(chatCount());
        if (quickAdd.section.dataset.placement === where && quickAdd.section.isConnected) return;
        // Never move it under someone reading the list.
        if (quickAdd.section.isConnected && window.scrollY > 24) return;
        quickAdd.section.dataset.placement = where;
        if (where === "top") listScreen.querySelector(".chat-say-hi")?.before(quickAdd.section);
        else listScreen.querySelector(".chat-list")?.after(quickAdd.section);
    }

    function quickAddVisibleCards() {
        const pool = store.state.quickAddPool || [];
        return quickAddCards(pool, (id) => store.relation(id));
    }

    function renderQuickAdd() {
        const section = quickAdd.section;
        if (!section) return;
        const userId = getUserId();
        const cards = enabled() && userId && !quickAddHidden(storage, userId) ? quickAddVisibleCards() : [];
        section.classList.toggle("hidden", cards.length === 0);
        if (!cards.length) { section.innerHTML = ""; return; }
        const scroller = section.querySelector(".quick-add-rail");
        const scrollLeft = scroller?.scrollLeft || 0;
        const paused = Boolean(store.addLimitMessage());
        section.innerHTML = quickAddMarkup({
            cards,
            limit: store.addLimitMessage(),
            error: quickAdd.error,
            faceOf: (person) => (person.profile_picture_url ? faceURL(person.profile_picture_url) : null),
            // Quick Add never passes isPublic: always "Requested" (QuickAddStrip.swift:320).
            pillOf: (suggestion) => rowPill({ relation: store.relation(suggestion.user_id) || "none", showsFriendsLabel: true, addPaused: paused, name: displayName(suggestion) }),
            busyOf: (person) => store.isBusy(person.user_id),
        });
        const rail = section.querySelector(".quick-add-rail");
        if (rail) rail.scrollLeft = scrollLeft;
    }

    function showQuickAddError(message) {
        if (!message) return;
        clearTimeout(quickAdd.errorTimer);
        quickAdd.error = message;
        renderQuickAdd();
        quickAdd.errorTimer = setTimeout(() => {
            quickAdd.error = null;
            renderQuickAdd();
        }, QUICK_ADD_ERROR_MS);
    }

    async function onQuickAddClick(event) {
        const button = event.target.closest("[data-quick-add-act]");
        if (!button || button.disabled) return;
        const act = button.dataset.quickAddAct;
        if (act === "hide") {
            hideQuickAdd(storage, getUserId());
            return renderQuickAdd();
        }
        if (act === "see-all") return openPage({ opensAllSuggestions: true });
        const person = (store.state.quickAddPool || []).find((item) => sameId(item.user_id, button.dataset.personId));
        if (!person) return;
        if (act === "open") return openProfile(person);
        if (act === "dismiss") return showQuickAddError((await store.dismiss(person)).message);
        if (act === "follow") return showQuickAddError(listFailureMessage(offerWave(person, await flows.follow(person))));
        if (act === "follow-back") return showQuickAddError((await flows.followBack(person)).message);
    }

    function removeQuickAdd() {
        quickAdd.observer?.disconnect();
        quickAdd.section?.remove();
        quickAdd.section = null;
    }

    // MARK: - The profile's friend action (ProfileFriendActions, release wording)

    /** The person card for a profile, with what the lookup said about them. */
    function profilePerson(profileRecord) {
        const card = store.card(profileRecord.user_id);
        return {
            user_id: profileRecord.user_id,
            first_name: profileRecord.first_name || card?.first_name || "",
            last_name: profileRecord.last_name || card?.last_name || "",
            username: profileRecord.username || card?.username || null,
            profile_picture_url: profileRecord.profile_picture_url || card?.profile_picture_url || null,
            school_name: profileRecord.school_name || card?.school_name || null,
            connection: card?.connection || null,
            asks_before_adding: card?.asks_before_adding ?? null,
            // The lookup's own flags: Add back always warns (AddPeopleModel+Safety.swift:8-21).
            requester_is_adult: card?.requester_is_adult === true,
            requester_is_college: card?.requester_is_college === true,
        };
    }

    /**
     * Fills the profile's slot ([data-friend-profile-slot] in
     * #classmateProfileDialog) for `profileRecord`, the /profile answer or
     * its preview. Called each time app.js draws the profile.
     */
    async function renderProfileAction(dialog, profileRecord) {
        if (!dialog || !profileRecord?.user_id) return;
        bindProfileDialog(dialog);
        const changed = !sameId(profile.person?.user_id, profileRecord.user_id);
        profile.dialog = dialog;
        profile.record = profileRecord;
        if (changed) {
            profile.error = null;
            profile.opening = false;
            profile.generation++;
            // Labelled only on the profile the link opened (AddLinkModels.swift:131-143), never on a later one.
            profile.source = linkOpening && sameId(linkOpening.personId, profileRecord.user_id) ? linkOpening.origin : null;
            linkOpening = null;
        }
        if (!enabled() || !getUserId() || sameId(profileRecord.user_id, getUserId())) {
            profile.person = null;
            clearProfile(dialog);
            return;
        }
        profile.person = profilePerson(profileRecord);
        await ensureStylesheet();
        renderProfile();
        if (changed) void resolveProfile(profileRecord);
    }

    /** The relation from the lists, else the card's lookup (13+ with a username), else every friends page. */
    async function resolveProfile(profileRecord) {
        const generation = profile.generation;
        await Promise.all([store.loadRequests(), store.state.friends ? null : store.loadFriends()]);
        if (generation !== profile.generation) return;
        const id = profileRecord.user_id;
        const known = store.relation(id);
        if (known) renderProfile();
        // The redesigned card also says how you know a friend (their card's connection).
        if (known && (store.card(id) || !profile.dialog?.querySelector("[data-friend-relation]"))) return;
        if (store.canAddPeople() && profileRecord.username) {
            try { await store.lookup(profileRecord.username, { personId: id }); } catch (_) { /* The card says what failed. */ }
        } else if (!known) {
            await store.loadAllFriends();
        }
        if (generation === profile.generation) {
            profile.person = profilePerson(profileRecord);
            renderProfile();
        }
    }

    function profileState() {
        const record = profile.record;
        const id = record.user_id;
        const card = store.card(id);
        const looked = card && !card.notFound && !card.failed ? card : null;
        let relation = store.relation(id);
        let resolved = store.isResolved(id);
        // A lookup that found no card, or failed, leaves them not added (as iOS's lookedUp).
        if (!relation && card) { relation = "none"; resolved = true; }
        if (!relation && resolved) relation = "none";
        const canAdd = record.can_add !== false && looked?.can_add !== false;
        const blocked = record.blocked_by_viewer === true || looked?.blocked_by_viewer === true;
        const isPublic = store.isPublic(id);
        return {
            relation, isPublic,
            action: profileAction({ relation, resolved, canAdd, blockedByViewer: blocked, canAddPeople: store.canAddPeople(), friendsEnabled: enabled(), isPublic }),
        };
    }

    function renderProfile() {
        const dialog = profile.dialog;
        if (!dialog || !profile.person || !profile.record) return;
        const slot = dialog.querySelector("[data-friend-profile-slot]");
        const { action, isPublic } = enabled() ? profileState() : { action: "none", isPublic: false };
        if (slot) {
            slot.innerHTML = profileActionMarkup({
                action, name: displayName(profile.person), isPublic,
                request: action === "accept" ? flows.requestCard(profile.person) : null,
                busy: store.isBusy(profile.person.user_id), chatAvailable: chatsOn(), opening: profile.opening, error: profile.error,
            });
            slot.hidden = !slot.innerHTML.trim();
        }
        syncProfileMenu(dialog, action === "friends");
        const relation = dialog.querySelector("[data-friend-relation]");
        if (relation) {
            relation.innerHTML = enabled() ? relationLineMarkup({ isFriend: action === "friends", connection: action === "none" ? null : store.card(profile.person.user_id)?.connection }) : "";
            relation.hidden = !relation.innerHTML;
        }
    }

    const chatsOn = () => getConfig?.()?.enable_chats === true && getConfig?.()?.enable_web_chats === true || demoMode;

    /** "Remove friend" as the first row of the profile's "…" menu, only for a friend. */
    function syncProfileMenu(dialog, isFriend) {
        const menu = dialog.querySelector(".detail-overflow-menu");
        if (!menu) return;
        let row = menu.querySelector("[data-friend-profile-act='unfriend']");
        if (isFriend && !row) {
            row = document.createElement("button");
            row.type = "button";
            row.setAttribute("role", "menuitem");
            row.dataset.friendProfileAct = "unfriend";
            row.textContent = COPY.removeFriend;
            menu.prepend(row);
        } else if (!isFriend && row) {
            row.remove();
        }
    }

    function clearProfile(dialog) {
        const slot = dialog.querySelector("[data-friend-profile-slot]");
        if (slot) { slot.innerHTML = ""; slot.hidden = true; }
        syncProfileMenu(dialog, false);
    }

    function bindProfileDialog(dialog) {
        if (dialog.dataset.friendsBound === "1") return;
        dialog.dataset.friendsBound = "1";
        // Closed: the next open of anyone's profile is not the add link's (its Add is unlabelled).
        new MutationObserver(() => {
            if (dialog.classList.contains("hidden")) profile.source = null;
        }).observe(dialog, { attributes: true, attributeFilter: ["class"] });
        dialog.addEventListener("click", (event) => {
            const button = event.target.closest("[data-friend-profile-act]");
            if (!button || button.disabled || !profile.person) return;
            void onProfileAction(button.dataset.friendProfileAct, dialog);
        });
    }

    function closeProfileMenu(dialog) {
        dialog.querySelectorAll(".detail-overflow-menu").forEach((menu) => menu.classList.add("hidden"));
        dialog.querySelectorAll(".detail-overflow-button").forEach((button) => button.setAttribute("aria-expanded", "false"));
    }

    async function onProfileAction(act, dialog) {
        const person = profile.person;
        const generation = profile.generation;
        profile.error = null;
        let result = null;
        if (act === "add") {
            const { isPublic } = profileState();
            result = offerWave(person, await flows.follow(person, { confirmLabel: isPublic ? COPY.follow : COPY.add, source: profile.source }));
            // Sent: a later Add (after a cancel, or from elsewhere) is not the link's.
            if (result?.ok) profile.source = null;
        } else if (act === "accept") {
            result = await flows.followBack(person, { confirmLabel: COPY.addBack });
        } else if (act === "remove") {
            result = await flows.removeRequest(person);
        } else if (act === "cancel") {
            result = await flows.cancelRequest(person);
        } else if (act === "unfollow") {
            result = await flows.unfollow(person);
        } else if (act === "unfriend") {
            closeProfileMenu(dialog);
            result = await flows.unfriend(person, { name: firstName(person), via: "links" });
        } else if (act === "chat") {
            if (profile.opening) return;
            profile.opening = true;
            renderProfile();
            result = await flows.chatRoom(person);
            profile.opening = false;
            if (result.ok && generation === profile.generation) return leaveForChat(result.chatId);
        }
        if (generation !== profile.generation) return;
        if (result?.message) profile.error = result.message;
        renderProfile();
    }

    // MARK: - Sign-out

    function reset() {
        stopIntro?.();
        stopIntro = null;
        headerObserver?.disconnect();
        headerObserver = null;
        store.reset();
        pages.reset();
        clearTimeout(quickAdd.errorTimer);
        quickAdd.error = null;
        removeQuickAdd();
        for (const button of headerButtons) button.remove();
        headerButtons.clear();
        if (profile.dialog) clearProfile(profile.dialog);
        Object.assign(profile, { person: null, record: null, error: null, opening: false, source: null, generation: profile.generation + 1 });
        linkOpening = null;
        wave.reset();
    }

    return {
        async count() {
            if (!enabled() || !getUserId()) return null;
            return (store.state.friends || await store.loadFriends())?.total;
        },
        start, mountChats, mountCamera, open: openPage, renderProfileAction, reset, enabled, offerWave, styled: ensureStylesheet,
        setRequestReviewer(review) { reviewRequest = review; },
        /** Chats' invitations for the page's top, and where an answer to one goes (chat/index.js). */
        setRequestSource: pages.setRequestSource,
        requestsChanged: () => pages.refresh(),
        /** Someone blocked or reported elsewhere (the safety pack): off every list. */
        forget: (personId) => store.forget(personId),
        /** Add me links (add-link/): the card an opened link names, and the account's own link. */
        resolveAddLink: (username) => store.resolveLink(username),
        myAddLink: (options) => store.myLink(options),
        /** Their profile from an add link: its Add is sent labelled `origin` ("link" | "qr"). */
        openPerson: async (person, origin = null) => {
            await ensureStylesheet();
            linkOpening = origin ? { personId: person.user_id, origin: origin === "qr" ? "qr" : "link" } : null;
            // The same person's profile drawn last: it isn't "changed", so it is labelled here.
            if (linkOpening && sameId(profile.person?.user_id, person.user_id)) {
                profile.source = linkOpening.origin;
                linkOpening = null;
            }
            openProfile(person);
        },
        get store() { return store; },
        get flows() { return flows; },
    };
}
