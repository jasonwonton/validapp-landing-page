// A For You profile's Followers | Following, opened from its counts (six7 ios
// Views/Profile/ForYouPublicFollowListsScreen.swift, ForYouFollowListsScreen
// .swift, ForYouFollowListParts.swift; ViewModels/Profile/
// ForYouPublicFollowListModel.swift, ForYouFollowListModel.swift,
// ForYouFollowListPager.swift; Services/Networking/
// PostingIdentityFollowsAPI.swift). Someone else's lists: search, Sort by,
// People you know first, "Followed by …", and Follow / Requested / Following
// on each row as your selected profile; Block in ⋯. Your own: Follow back,
// Requested, Following, and Remove follower / Unfollow and Block in ⋯. The
// server leaves out anyone you couldn't otherwise see, and tells us when
// Message can replace Following (or appear beside a mutual follower).

import { alertSheet, confirmSheet } from "../ui-dialogs.js";
import { currentForYouSelection, forYouScreens, forYouUserId, PROFILES_CHANGED } from "./profile-gate.js";
import { COPY, canFollow } from "./model.js";
import { publicListPhotos } from "./follow-photos.js";
import { ICONS, SCHOOL_MARK, esc } from "./view.js";
import { ensureSetupStyles, noticeMarkup } from "./setup.js";
import {
    ACTION_TITLE, LIST_COPY, closedHidden, closedReason, initialSort, knownLine, newPostsLabel, othersAction, ownAction,
    sectionHeader, sortOptions,
} from "./follow-lists-model.js";

let serial = 0;

export function unfollowConfirm(row, requested) {
    return requested
        ? confirmSheet({ title: `Cancel your request to follow @${row.username}?`, message: COPY.unfollowPublic, confirmLabel: LIST_COPY.cancelRequest, cancelLabel: COPY.cancel, destructive: true })
        : confirmSheet({ title: `Unfollow @${row.username}?`, message: row.is_private ? `If you change your mind, you’ll have to request to follow @${row.username} again.` : COPY.unfollowPublic, confirmLabel: LIST_COPY.unfollow, cancelLabel: COPY.cancel, destructive: true });
}

/**
 * @param {object} options
 * @param {string} options.identityId whose lists
 * @param {string} options.handle its handle
 * @param {"followers"|"following"} options.list the tab tapped
 * @param {boolean} [options.own] one of your profiles
 * @param {boolean} [options.isPrivate] your profile is private (unfollowing asks again)
 * @param {string|null} options.actingIdentityId your selected profile (someone else's lists); null shows no Follow
 */
export async function openFollowLists({
    identityId, handle, list, own = false, isPrivate = false, actingIdentityId = null, setupAPI, mediaKeys,
    openScreen, closeScreen, openProfile, onBlocked, onFollowChanged, blockMessage,
}) {
    const owner = forYouUserId();
    const host = forYouScreens();
    const actor = own ? identityId : actingIdentityId;
    await ensureSetupStyles();
    if (owner !== forYouUserId() || host !== forYouScreens()) return;
    const screen = document.createElement("section");
    screen.id = `forYouFollows${++serial}`;
    screen.className = "detail-screen fy-screen fy-follows-screen hidden";
    screen.setAttribute("role", "dialog");
    screen.setAttribute("aria-modal", "true");
    screen.setAttribute("aria-label", `@${handle}`);
    screen.innerHTML = `<header class="fy-screen-bar">
            <button class="fy-icon-button" type="button" data-follows="back" aria-label="${esc(COPY.back)}">${ICONS.back}</button>
            <strong></strong><button class="fy-setup-text-button" type="button" data-follows="refresh">${esc(COPY.refresh)}</button>
        </header>
        <div class="fy-follows-body">
            <h2 class="fy-setup-title fy-follows-title">@${esc(handle)}</h2>
            <div class="fy-follows-tabs" role="tablist">
                ${["followers", "following"].map((name) => `<button class="fy-follows-tab" type="button" role="tab" data-follows-tab="${name}">${esc(LIST_COPY[name])}</button>`).join("")}
            </div>
            <div data-follows-content></div>
        </div>`;
    document.body.append(screen);
    const content = screen.querySelector("[data-follows-content]");
    const refresh = screen.querySelector("[data-follows=refresh]");
    const sameSession = () => owner && owner === forYouUserId() && host === forYouScreens();
    const active = () => screen.isConnected && !screen.classList.contains("hidden") && sameSession();

    const photos = own ? null : publicListPhotos({
        screen, setupAPI, active, blocked: host.blocked, sameSession: host.api.shareSession(owner),
    });

    const makeList = (name) => ({
        name, rows: [], cursor: null, loadedOnce: false, loading: false, refreshing: false, failed: null, closed: null, reload: false,
        sort: initialSort(name, own), query: "", known: null, error: null, working: new Set(), generation: 0,
    });
    const lists = { followers: makeList("followers"), following: makeList("following") };
    let selected = list;
    // Only a private profile takes follow requests: its row heads Followers.
    let requests = null;
    let approvalsSeen = 0;
    let requestsRowHTML = () => "";
    if (own && isPrivate) {
        const { createRequestsModel, requestsRowMarkup } = await import("./follow-requests.js");
        requests = createRequestsModel(setupAPI, identityId);
        requestsRowHTML = () => requestsRowMarkup(requests);
        requests.listeners.add(() => {
            if (requests.approvals !== approvalsSeen) {
                approvalsSeen = requests.approvals;
                void load(lists.followers);
            }
            if (selected === "followers" && content.querySelector("[data-follows-rows]")) render();
        });
    }
    let searchTimer = null;
    let observer = null;
    const current = () => lists[selected];
    const activeQuery = (model) => model.query.trim() || null;
    const showsFollow = (row) => Boolean(actingIdentityId) && !row.is_self && row.id !== actingIdentityId;

    // Manage profiles can show an inactive profile's lists. Only the selected
    // profile can open a room, and a switch must never repurpose old rows.
    const chatOn = () => sameSession() && host?.chatEnabled?.();
    const matchesActor = selection => selection && canFollow(selection) && (selection.identity_id ?? null) === actor;
    const requestIds = new WeakMap();
    let selectedActor = false, chatRead = 0, opening = null;
    async function syncActor(event) {
        const turn = ++chatRead;
        if (event?.detail?.reset) return;
        const selection = !own || (actor && chatOn()) ? await currentForYouSelection() : null;
        if (turn !== chatRead || !active()) return;
        // Public pages use the server's selection. Never mix their refreshed
        // rows with writes addressed to the profile that opened the list.
        if (!own && !matchesActor(selection)) return closeScreen(screen);
        const matches = selection?.for_you_mode === "profile" && selection.identity_id === actor;
        if (matches === selectedActor) return;
        selectedActor = matches;
        if (current().loadedOnce) render();
    }

    function rowAction(row, model) {
        const chat = selectedActor && row.id && row.id !== actor && chatOn();
        return own ? ownAction(row, model.name, chat) : othersAction(row, showsFollow(row), chat);
    }

    async function message(row, model, button) {
        if (opening || model.working.has(row.id) || rowAction(row, model) !== "message") return;
        const visit = chatRead;
        const stillOpen = () => screen.isConnected && !screen.classList.contains("hidden") &&
            visit === chatRead && current() === model && model.rows.includes(row) && rowAction(row, model) === "message";
        opening = row.id;
        refresh.disabled = true;
        button.disabled = true;
        button.setAttribute("aria-busy", "true");
        try {
            const requestId = requestIds.get(row) || crypto.randomUUID();
            requestIds.set(row, requestId);
            await host.openChat({ identityId: actor, peerId: row.id, peerHandle: row.username,
                opensAsRequest: row.message_request ?? (row.is_mutual === true ? false : undefined), requestId, stillOpen });
        } catch (_) {
            if (button.isConnected && stillOpen()) await alertSheet({ title: "Couldn't open this chat." });
        } finally {
            opening = null;
            if (button.isConnected) {
                refresh.disabled = model.loading || Boolean(model.working.size);
                button.disabled = false;
                button.removeAttribute("aria-busy");
            } else if (screen.isConnected) render();
        }
    }

    async function load(model, { more = false, retry = false } = {}) {
        if (!active()) return;
        if (more && (model.loading || !model.cursor || (model.failed && !retry))) return;
        // An approval, search or sort can request a fresh list while a
        // removal is still optimistic. Read once after the last write settles.
        if (model.working.size) {
            if (!more) model.reload = true;
            return;
        }
        if (!more) model.generation += 1;
        const mine = model.generation;
        model.loading = true;
        model.refreshing = !more;
        model.failed = null;
        if (!more) model.error = null;
        if (model === current()) render();
        try {
            // A removal can finish before an overlapping page arrives.
            const known = new Set(more ? model.rows.map(row => row.id) : []);
            const options = { cursor: more ? model.cursor : null, sort: model.sort, search: activeQuery(model) };
            const page = own ? await setupAPI.ownFollowPage(identityId, model.name, options) : await setupAPI.publicFollowPage(identityId, model.name, options);
            if (mine !== model.generation || !active()) return;
            const rows = page?.[model.name] || page?.followers || page?.following || [];
            if (!more) model.rows = [];
            for (const row of rows) {
                if (!known.has(row.id) && (own || !host.blocked(row.id))) model.rows.push(row);
                known.add(row.id);
            }
            model.cursor = page?.next_cursor || null;
            if (!more) model.known = knownLine(page);
            model.loadedOnce = true;
            if (more && model.cursor === options.cursor) model.failed = "more";
            model.closed = null;
            model.loading = model.refreshing = false;
            // Everyone on this page was skipped: read on.
            if (!model.failed && !rows.length && model.cursor) return load(model, { more: true });
        } catch (error) {
            if (mine !== model.generation || !active()) return;
            model.loading = model.refreshing = false;
            model.closed = own ? null : closedReason(error);
            if (model.closed || [401, 403, 404, 410].includes(error?.status)) {
                model.rows = [];
                model.cursor = null;
                model.loadedOnce = false;
                model.known = null;
                model.error = null;
            }
            model.failed = more && model.cursor ? "more" : "first";
        }
        if (model === current()) render();
    }

    function photo(row) {
        if (photos && row.id && row.has_avatar === true && !row.avatar_url && !host.blocked(row.id)) {
            return `<span class="fy-setup-avatar" data-size="44" aria-hidden="true" data-follow-photo="${esc(row.id)}" data-version="${esc(row.avatar_version || "")}">${ICONS.person}</span>`;
        }
        if (!row.avatar_url || (photos && row.has_avatar === false)) return `<span class="fy-setup-avatar" data-size="44" aria-hidden="true">${ICONS.person}</span>`;
        mediaKeys?.handHeaders?.(row.avatar_url, row.avatar_request_headers);
        return `<span class="fy-setup-avatar" data-size="44" aria-hidden="true"><img src="${esc(row.avatar_url)}" alt="" decoding="async" loading="lazy" referrerpolicy="no-referrer"></span>`;
    }

    function rowMarkup(row, model) {
        const action = rowAction(row, model);
        const known = LIST_COPY.known[row.known_as] || (own && row.is_mutual ? LIST_COPY.mutual : null);
        const newPosts = newPostsLabel(Number(row.new_posts) || 0);
        const label = action === "message" && row.message_request === true ? `Send @${row.username} a message request`
            : action ? `${ACTION_TITLE[action]} @${row.username}` : "";
        const working = model.working.has(row.id) || opening === row.id;
        const button = action
            ? `<button class="fy-follows-action${action === "follow" || action === "followBack" ? " is-primary" : ""}" type="button" data-haptic="${action === "message" ? "light" : "selection"}" data-follows-action="${action}" data-follows-id="${esc(row.id)}" aria-label="${esc(label)}"${action === "following" && own ? ` aria-description="${esc(LIST_COPY.unfollow)}"` : ""}${working || (own && action === "requested") ? " disabled" : ""}>${esc(ACTION_TITLE[action])}</button>`
            : !own && row.is_self ? `<span class="fy-follows-you">${esc(LIST_COPY.you)}</span>` : "";
        const menu = !own && row.is_self
            ? '<span class="fy-follows-more-space" aria-hidden="true"></span>'
            : `<button class="fy-follows-more" type="button" data-follows-more="${esc(row.id)}" aria-label="${esc(`More for @${row.username}`)}">${ICONS.more}</button>`;
        return `<li class="fy-setup-card fy-follows-row" data-follows-row="${esc(row.id)}">
            <button class="fy-follows-open" type="button" data-haptic="selection" data-follows-open="${esc(row.id)}">
                ${photo(row)}
                <span class="fy-follows-text">
                    <span class="fy-follows-handle"><span>@${esc(row.username)}</span>${row.creator_badge ? `<span class="fy-creator-star" role="img" aria-label="Verified">${ICONS.seal}</span>` : ""}${row.school_email_verified ? SCHOOL_MARK : ""}</span>
                    ${known ? `<span class="fy-follows-known">${esc(known)}</span>` : ""}
                    ${newPosts ? `<span class="fy-follows-new">${esc(newPosts)}<i aria-hidden="true"></i></span>` : ""}
                    ${row.bio ? `<span class="fy-follows-bio">${esc(row.bio)}</span>` : ""}
                </span>
            </button>
            ${button}${menu}
        </li>`;
    }

    function closedText(model) {
        if (model.closed === "hidden") return closedHidden(handle);
        if (model.closed === "privateProfile") return LIST_COPY.closedPrivate;
        if (model.closed === "unavailable") return LIST_COPY.closedUnavailable;
        return null;
    }

    function emptyText(model) {
        if (activeQuery(model)) return LIST_COPY.noMatches;
        if (own) return model.name === "followers" ? LIST_COPY.noFollowersOwn : LIST_COPY.noFollowingOwn;
        return model.name === "followers" ? LIST_COPY.noFollowersPublic : LIST_COPY.noFollowingPublic;
    }

    function render() {
        const model = current();
        for (const tab of screen.querySelectorAll("[data-follows-tab]")) {
            const on = tab.dataset.followsTab === selected;
            tab.classList.toggle("is-selected", on);
            tab.setAttribute("aria-selected", String(on));
        }
        const closed = closedText(model);
        refresh.hidden = !model.loadedOnce || Boolean(closed);
        refresh.disabled = model.loading || Boolean(model.working.size) || Boolean(opening);
        if (closed) {
            content.innerHTML = `<div class="fy-setup-card fy-follows-closed">${ICONS.lock}<p>${esc(closed)}</p></div>`;
            photos?.bind();
            return;
        }
        // The search box stays as typed: only what's under it is redrawn.
        if (!content.querySelector("[data-follows-search]")) {
            content.innerHTML = `<div class="fy-follows-controls">
                    <label class="fy-follows-search"><svg class="fy-setup-icon" viewBox="0 0 24 24" aria-hidden="true"><circle cx="10.5" cy="10.5" r="6.5" fill="none" stroke="currentColor" stroke-width="2.2"/><path d="m15.5 15.5 5 5" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/></svg>
                        <input data-follows-search type="search" placeholder="${esc(LIST_COPY.search)}" aria-label="${esc(LIST_COPY.search)}" autocapitalize="none" autocorrect="off" spellcheck="false" enterkeyhint="search">
                        <button class="fy-follows-clear" type="button" data-follows="clear" aria-label="${esc(LIST_COPY.clearSearch)}" hidden>${ICONS.close}</button>
                    </label>
                    <button class="fy-follows-sort" type="button" data-follows="sort"></button>
                </div>
                <div class="fy-follows-controls" data-follows-rows></div>`;
        }
        const search = content.querySelector("[data-follows-search]");
        if (search.value !== model.query) search.value = model.query;
        content.querySelector("[data-follows=clear]").hidden = !model.query;
        const options = sortOptions(model.name, own);
        const sort = content.querySelector("[data-follows=sort]");
        sort.hidden = Boolean(activeQuery(model)) || options.length < 2;
        sort.innerHTML = `<span><span class="fy-follows-muted">${esc(LIST_COPY.sortBy)} </span>${esc(LIST_COPY.sorts[model.sort])}</span><svg class="fy-setup-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M8 4v15m0 0-3.5-3.5M8 19l3.5-3.5M16 20V5m0 0-3.5 3.5M16 5l3.5 3.5" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" fill="none"/></svg>`;
        const rows = model.rows.map((row, index) => {
            const header = own ? null : sectionHeader(model.rows, index);
            return `${header ? `<li class="fy-follows-section" role="presentation"><h3>${esc(header)}</h3></li>` : ""}${rowMarkup(row, model)}`;
        }).join("");
        let footer = "";
        if (model.failed) footer = noticeMarkup(LIST_COPY.loadFailed, { actionLabel: LIST_COPY.tryAgain, action: "retry" });
        else if (model.loadedOnce && !model.rows.length && !model.cursor) footer = `<p class="fy-follows-empty">${esc(emptyText(model))}</p>`;
        else if (model.loading || !model.loadedOnce || model.cursor) footer = '<div class="fy-setup-loading" data-follows-more-sentinel aria-busy="true"><span class="fy-setup-spinner" aria-hidden="true"></span></div>';
        const showsRequests = requests && model.name === "followers" && (isPrivate || (requests.loaded && requests.requests.length));
        content.querySelector("[data-follows-rows]").innerHTML = `
            ${showsRequests ? requestsRowHTML() : ""}
            ${model.known && !activeQuery(model) ? `<p class="fy-follows-known-line">${esc(model.known)}</p>` : ""}
            ${noticeMarkup(model.error)}
            <ul class="fy-follows-list">${rows}</ul>
            ${footer}`;
        content.querySelector(".fy-follows-list").inert = model.refreshing;
        photos?.bind();
        const retry = content.querySelector("[data-setup=retry]");
        if (retry) retry.disabled = Boolean(model.working.size);
        observer?.disconnect();
        const sentinel = content.querySelector("[data-follows-more-sentinel]");
        if (sentinel && !model.loading && model.loadedOnce && model.cursor) {
            observer = new IntersectionObserver((entries) => { if (entries.some((entry) => entry.isIntersecting)) void load(model, { more: true }); }, { root: screen, rootMargin: "0px 0px 400px 0px" });
            observer.observe(sentinel);
        }
    }

    function show(name) {
        selected = name;
        const model = current();
        render();
        if (!model.loadedOnce && !model.loading && !model.closed) void load(model);
    }

    const canAct = (model, row) => active() && current() === model && !model.refreshing &&
        model.rows.includes(row) && !model.working.has(row.id);

    function finishWrite(model, row) {
        model.working.delete(row.id);
        if (model.reload && !model.working.size) {
            model.reload = false;
            void load(model);
        } else if (active()) render();
    }

    const rowOf = (id) => current().rows.find((row) => row.id === id);
    const update = (model, id, change) => { model.rows = model.rows.map((row) => (row.id === id ? { ...row, ...change } : row)); };

    /** Someone else's list: Follow, or (after its confirm) unfollow / cancel. Shown at once, put back on failure. */
    async function toggleFollow(model, row) {
        if (!actingIdentityId || !showsFollow(row) || !canAct(model, row)) return;
        if (!matchesActor(await currentForYouSelection()) || !canAct(model, row)) return;
        const follow = !(row.is_following || row.is_requested);
        const before = { is_following: row.is_following, is_requested: row.is_requested };
        model.working.add(row.id);
        model.error = null;
        update(model, row.id, { is_following: follow, is_requested: false });
        render();
        try {
            const state = follow ? await setupAPI.follow(row.id, actingIdentityId) : await setupAPI.unfollow(row.id, actingIdentityId);
            if (!sameSession() || !matchesActor(await currentForYouSelection())) return;
            update(model, row.id, { is_following: Boolean(state?.following), is_requested: Boolean(state?.requested) });
            onFollowChanged?.(row.id, { following: Boolean(state?.following), requested: Boolean(state?.requested) });
        } catch (_) {
            update(model, row.id, before);
            model.error = follow ? `Couldn’t follow @${row.username}. Try again.` : "Couldn’t update your follow. Try again.";
        } finally {
            finishWrite(model, row);
        }
    }

    async function followBack(model, row) {
        if (row.is_mutual || !canAct(model, row)) return;
        model.working.add(row.id);
        model.error = null;
        update(model, row.id, { is_mutual: true });
        render();
        try {
            const state = await setupAPI.follow(row.id, identityId);
            update(model, row.id, { is_mutual: Boolean(state?.following), is_requested: Boolean(state?.requested) });
        } catch (_) {
            update(model, row.id, { is_mutual: false });
            model.error = `Couldn’t follow @${row.username} back. Try again.`;
        } finally {
            finishWrite(model, row);
        }
    }

    /** Remove (own Followers) or Unfollow (own Following): the row goes, and comes back on failure. */
    async function drop(model, row, request, failure) {
        if (!canAct(model, row)) return;
        model.working.add(row.id);
        const index = model.rows.indexOf(row);
        model.rows = model.rows.filter((item) => item.id !== row.id);
        model.error = null;
        render();
        try {
            await request();
        } catch (_) {
            if (model.loadedOnce) {
                model.rows.splice(Math.min(index, model.rows.length), 0, row);
                model.error = failure;
            }
        } finally {
            finishWrite(model, row);
        }
    }

    async function block(model, row) {
        const ok = await confirmSheet({ title: LIST_COPY.blockTitle, message: blockMessage, confirmLabel: LIST_COPY.block, cancelLabel: COPY.cancel, destructive: true });
        if (!ok || !canAct(model, row)) return;
        model.working.add(row.id);
        render();
        // The account-wide block must reach Feed and Discover even after
        // Back, but a session reset retires it even if the same user returns.
        let reset = false;
        const onChange = event => { if (event.detail?.reset) reset = true; };
        window.addEventListener(PROFILES_CHANGED, onChange);
        try {
            await setupAPI.block(row.id);
            if (reset || !sameSession()) return;
            if (active()) {
                for (const each of Object.values(lists)) each.rows = each.rows.filter((item) => item.id !== row.id);
            }
        } catch (_) {
            model.error = `Couldn’t block @${row.username}. Try again.`;
            return;
        } finally {
            window.removeEventListener(PROFILES_CHANGED, onChange);
            finishWrite(model, row);
        }
        onBlocked?.(row.id);
    }

    function menuSheet(title, choices) {
        return new Promise((resolve) => {
            const dialog = document.createElement("dialog");
            dialog.className = "ui-sheet fy-sheet fy-options-sheet";
            dialog.setAttribute("aria-label", title);
            dialog.innerHTML = `<div class="fy-sheet-body"><span class="fy-grabber" aria-hidden="true"></span>
                ${choices.map((choice) => `<button class="fy-sheet-row${choice.destructive ? " is-destructive" : ""}" type="button" data-choice="${esc(choice.key)}"${choice.selected ? ' aria-current="true"' : ""}>${choice.icon || ""}<span>${esc(choice.label)}</span>${choice.selected ? `<span class="fy-follows-check">${ICONS.check}</span>` : ""}</button>`).join("")}
                <button class="secondary-button fy-sheet-cancel" type="button" data-choice="">${esc(COPY.cancel)}</button></div>`;
            let result = null;
            dialog.addEventListener("click", (event) => {
                const button = event.target.closest("[data-choice]");
                if (button) { result = button.dataset.choice || null; dialog.close(); } else if (event.target === dialog) dialog.close();
            });
            dialog.addEventListener("close", () => { dialog.remove(); resolve(result); }, { once: true });
            document.body.append(dialog);
            dialog.showModal();
            dialog.tabIndex = -1;
            dialog.focus({ preventScroll: true });
        });
    }

    async function rowMenu(model, row) {
        const choices = [];
        if (own) {
            choices.push(model.name === "followers"
                ? { key: "remove", label: LIST_COPY.removeFollower, destructive: true }
                : { key: "unfollow", label: LIST_COPY.unfollow, destructive: true });
        } else if (showsFollow(row) && (row.is_following || row.is_requested)) {
            choices.push({ key: "unfollow", label: row.is_following ? LIST_COPY.unfollow : LIST_COPY.cancelRequest, destructive: true });
        }
        choices.push({ key: "block", label: LIST_COPY.block, icon: ICONS.hand, destructive: true });
        const choice = await menuSheet(`@${row.username}`, choices);
        if (choice === "block") return block(model, row);
        if (choice === "remove") {
            const ok = await confirmSheet({ title: `Remove @${row.username} as a follower? They won’t be told.`, message: `They stop following @${handle}. They can follow again later.`, confirmLabel: LIST_COPY.remove, cancelLabel: COPY.cancel, destructive: true });
            if (ok) return drop(model, row, () => setupAPI.removeFollower(identityId, row.id), `Couldn’t remove @${row.username}. Try again.`);
        }
        if (choice === "unfollow") {
            if (own) {
                if (await unfollowConfirm(row, false)) return drop(model, row, () => setupAPI.unfollow(row.id, identityId), `Couldn’t unfollow @${row.username}. Try again.`);
            } else if (await unfollowConfirm(row, !row.is_following)) return toggleFollow(model, row);
        }
        return undefined;
    }

    async function chooseSort(model) {
        const options = sortOptions(model.name, own);
        const choice = await menuSheet(LIST_COPY.sortBy, options.map((option) => ({ key: option, label: LIST_COPY.sorts[option], selected: option === model.sort })));
        if (!choice || choice === model.sort) return;
        model.sort = choice;
        model.rows = [];
        model.loadedOnce = false;
        void load(model);
    }

    screen.addEventListener("input", (event) => {
        if (!event.target.matches("[data-follows-search]")) return;
        const model = current();
        model.query = event.target.value;
        content.querySelector("[data-follows=clear]").hidden = !model.query;
        clearTimeout(searchTimer);
        searchTimer = setTimeout(() => void load(model), 300);
    });

    screen.addEventListener("click", async (event) => {
        const model = current();
        const tab = event.target.closest("[data-follows-tab]");
        if (tab) {
            tab.dataset.haptic = tab.dataset.followsTab === selected ? "manual" : "selection";
            return show(tab.dataset.followsTab);
        }
        const control = event.target.closest("[data-follows], [data-setup]");
        if (control?.dataset.follows === "back") return closeScreen(screen);
        if (!active()) return closeScreen(screen);
        if (control?.dataset.follows === "refresh") {
            if (refresh.disabled) return;
            clearTimeout(searchTimer);
            screen.scrollTop = 0;
            return load(model);
        }
        if (control?.dataset.follows === "clear") {
            model.query = "";
            const search = content.querySelector("[data-follows-search]");
            search.value = "";
            search.focus();
            return load(model);
        }
        if (control?.dataset.follows === "sort") return chooseSort(model);
        if (control?.dataset.follows === "requests" && requests) {
            const { openFollowRequests } = await import("./follow-requests.js");
            return openFollowRequests({ identityId, setupAPI, model: requests, mediaKeys, openScreen, closeScreen, openProfile });
        }
        if (control?.dataset.setup === "retry") {
            if (!model.failed || model.loading) return;
            return load(model, { more: model.failed === "more", retry: true });
        }
        if (model.refreshing) return;
        const opened = event.target.closest("[data-follows-open]");
        if (opened) {
            const row = rowOf(opened.dataset.followsOpen);
            if (row) await openProfile?.({ user_id: row.id, username: row.username, identity_kind: "alt", has_avatar: row.has_avatar, avatar_url: row.avatar_url, avatar_request_headers: row.avatar_request_headers, creator_badge: row.creator_badge, is_mine: Boolean(row.is_self) });
            if (photos && active() && row && host.blocked(row.id)) {
                for (const each of Object.values(lists)) each.rows = each.rows.filter(item => item.id !== row.id);
                render();
            }
            return undefined;
        }
        const more = event.target.closest("[data-follows-more]");
        if (more) {
            const row = rowOf(more.dataset.followsMore);
            return row && canAct(model, row) ? rowMenu(model, row) : undefined;
        }
        const action = event.target.closest("[data-follows-action]");
        if (!action || action.disabled) return undefined;
        const row = rowOf(action.dataset.followsId);
        if (!row) return undefined;
        switch (action.dataset.followsAction) {
            case "message": return message(row, model, action);
            case "follow": return toggleFollow(model, row);
            case "followBack": return followBack(model, row);
            case "following":
                if (own) {
                    if (await unfollowConfirm(row, false)) return drop(model, row, () => setupAPI.unfollow(row.id, identityId), `Couldn’t unfollow @${row.username}. Try again.`);
                    return undefined;
                }
                return (await unfollowConfirm(row, false)) ? toggleFollow(model, row) : undefined;
            case "requested":
                return (await unfollowConfirm(row, true)) ? toggleFollow(model, row) : undefined;
            default: return undefined;
        }
    });

    openScreen(screen);
    show(list);
    window.addEventListener(PROFILES_CHANGED, syncActor);
    void syncActor();
    void requests?.refresh();
    await new Promise((resolve) => {
        const watcher = new MutationObserver(() => {
            if (!screen.classList.contains("hidden")) return;
            watcher.disconnect();
            resolve();
        });
        watcher.observe(screen, { attributes: true, attributeFilter: ["class"] });
    });
    observer?.disconnect();
    photos?.dispose();
    clearTimeout(searchTimer);
    window.removeEventListener(PROFILES_CHANGED, syncActor);
    screen.remove();
}

