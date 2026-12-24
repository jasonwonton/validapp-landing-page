// A private For You profile's follow requests (six7 ios
// Views/Profile/ForYouPrivateProfileViews.swift ForYouFollowRequestsRow,
// ForYouFollowRequestsScreen, ForYouFollowRequestsSheet; ViewModels/Profile/
// ForYouFollowRequestsModel.swift): each requester's photo and handle open
// their profile, with Approve and Remove under them. Approve and Remove leave
// the list at once. Access denials require a fresh read. Opened from your
// Followers ("Follow requests", with the count) or from a push (Done).

import { forYouUserId } from "./profile-gate.js";
import { COPY } from "./model.js";
import { ICONS, esc } from "./view.js";
import { ensureSetupStyles, noticeMarkup } from "./setup.js";

export const REQUESTS_COPY = {
    title: "Follow requests",
    explainer: "Approve someone to let them see your posts. They aren’t told if you remove them.",
    none: "No follow requests right now.",
    approve: "Approve",
    remove: "Remove",
    done: "Done",
    loadFailed: "Couldn’t load follow requests.",
    opensProfile: "Opens profile",
};

/** The Followers row's count: "3", or "30+" while there are more. */
export function requestsCountLabel(requests, nextCursor) {
    if (!requests.length) return null;
    return nextCursor ? `${requests.length}+` : String(requests.length);
}

/** One profile's requests, shared by the Followers row and the screen. */
export function createRequestsModel(setupAPI, identityId) {
    // Keep the server order while decisions are in flight. Two successive
    // removals may both be at index zero and fail in either order.
    const owner = forYouUserId();
    const pending = new Set();
    let rows = [];
    let generation = 0;
    let denied = null;
    function clearAccess() {
        rows = [];
        model.error = null;
        model.loaded = false;
        model.cursor = null;
        model.moreFailed = false;
    }

    function failure(request, approve) {
        return approve ? `Couldn’t approve @${request.username}. Try again.` : `Couldn’t remove @${request.username}’s request. Try again.`;
    }

    async function load(cursor, retry = false) {
        if (!model.current || model.loading) return;
        if (!cursor && pending.size) return;
        if (cursor && model.moreFailed && !retry) return;
        // A decision can finish before an overlapping page arrives.
        const read = ++generation;
        const known = new Set(cursor ? rows.map(row => row.id) : []);
        model.loading = true;
        model.refreshing = !cursor;
        if (!cursor) model.error = null;
        if (retry) model.moreFailed = false;
        model.changed(cursor && !retry ? "paging" : undefined);
        try {
            const page = await setupAPI.followRequests(identityId, { cursor });
            if (!model.current || read !== generation) return;
            if (!cursor) rows = [];
            for (const row of page?.requests || []) {
                if (!known.has(row.id)) rows.push(row);
                known.add(row.id);
            }
            model.moreFailed = Boolean(cursor && page?.next_cursor === cursor);
            model.cursor = page?.next_cursor || null;
            model.loaded = true;
            // An automatic recheck can fail too. Publish concurrent approvals
            // once the first authorized page arrives, even on a later retry.
            if (!cursor && denied) {
                const remaining = rows.find(row => row.id === denied.id);
                if (remaining) model.error = failure(remaining, denied.approve);
                model.approvals += denied.approvals;
                denied = null;
            }
        } catch (error) {
            if (!model.current || read !== generation) return;
            if ([401, 403, 404].includes(error?.status)) clearAccess();
            // A short list can't scroll to retry. Require an explicit tap
            // so layout changes never cause an unbounded request loop.
            if (cursor && model.loaded) model.moreFailed = true;
            else if (!model.moreFailed) model.error = REQUESTS_COPY.loadFailed;
        } finally {
            if (read === generation) {
                model.refreshing = false;
                model.loading = false;
            }
        }
        model.changed();
    }

    const model = {
        get current() { return owner === forYouUserId(); },
        get requests() {
            if (!model.current) return [];
            return pending.size ? rows.filter(row => !pending.has(row.id)) : rows;
        },
        get canRefresh() { return model.current && !model.loading && !pending.size; },
        cursor: null, loaded: false, loading: false, refreshing: false, moreFailed: false,
        error: null, approvals: 0, listeners: new Set(),
        changed(reason) { for (const listener of model.listeners) listener(reason); },
        refresh() { return load(null); },
        loadMore(retry = false) { if (model.cursor) return load(model.cursor, retry); },
        async answer(request, approve) {
            if (!model.current || model.refreshing || pending.has(request.id) || !rows.includes(request)) return false;
            pending.add(request.id);
            model.error = null;
            model.changed();
            let accepted = false;
            try {
                if (approve) await setupAPI.approveRequest(identityId, request.id);
                else await setupAPI.removeRequest(identityId, request.id);
                accepted = true;
            } catch (error) {
                if (model.current && rows.includes(request)) {
                    if ([401, 403, 404].includes(error?.status)) {
                        // The API answers a withdrawn request idempotently. A
                        // 404 can mean the profile is no longer the owner's.
                        // Invalidate any older page before rechecking access.
                        generation += 1;
                        model.loading = false;
                        clearAccess();
                        denied = { id: request.id, approve, approvals: 0 };
                        model.refreshing = true;
                    } else {
                        model.error = failure(request, approve);
                    }
                }
            }
            pending.delete(request.id);
            if (!model.current) return false;
            if (denied) {
                // Recheck once, after every pending answer settles. Only a
                // fresh, authorized page can repopulate either private list.
                if (accepted && approve) denied.approvals += 1;
                model.changed();
                if (pending.size) return accepted;
                await model.refresh();
                return model.current && model.loaded && accepted;
            }
            if (!accepted || !rows.includes(request)) {
                model.changed();
                return false;
            }
            rows = rows.filter(row => row.id !== request.id);
            if (approve) model.approvals += 1;
            model.changed("settled");
            return accepted;
        },
    };
    return model;
}

/** The "Follow requests" row at the top of a private profile's Followers. */
export function requestsRowMarkup(model) {
    const count = model.loaded ? requestsCountLabel(model.requests, model.cursor) : null;
    return `<button class="fy-setup-card fy-requests-row" type="button" data-follows="requests">
        <span class="fy-requests-icon" aria-hidden="true">${ICONS.person}</span>
        <span class="fy-requests-title">${esc(REQUESTS_COPY.title)}</span>
        ${count ? `<span class="fy-requests-count">${esc(count)}</span>` : ""}
        <span class="fy-requests-chevron" aria-hidden="true">${ICONS.back}</span>
    </button>`;
}

let serial = 0;

/**
 * @param {object} options
 * @param {object} options.model createRequestsModel's (or one is made)
 * @param {boolean} [options.fromPush] over the tabs: Done instead of Back
 */
export async function openFollowRequests({ identityId, setupAPI, model = null, mediaKeys, openScreen, closeScreen, openProfile, fromPush = false, current, signal }) {
    const requests = model || createRequestsModel(setupAPI, identityId);
    await ensureSetupStyles();
    if (!requests.current || signal?.aborted || (current && !current())) return;
    const screen = document.createElement("section");
    screen.id = `forYouRequests${++serial}`;
    screen.className = "detail-screen fy-screen fy-follows-screen fy-requests-screen hidden";
    screen.setAttribute("role", "dialog");
    screen.setAttribute("aria-modal", "true");
    screen.setAttribute("aria-label", REQUESTS_COPY.title);
    screen.innerHTML = `<header class="fy-screen-bar">
            ${fromPush
                ? `<button class="fy-setup-text-button" type="button" data-requests="close">${esc(REQUESTS_COPY.done)}</button>`
                : `<button class="fy-icon-button" type="button" data-requests="close" aria-label="${esc(COPY.back)}">${ICONS.back}</button>`}
            <strong></strong><button class="fy-setup-text-button" type="button" data-requests="refresh">${esc(COPY.refresh)}</button>
        </header>
        <div class="fy-follows-body">
            <h2 class="fy-setup-title fy-follows-title">${esc(REQUESTS_COPY.title)}</h2>
            <p class="fy-setup-detail">${esc(REQUESTS_COPY.explainer)}</p>
            <div data-requests-content></div>
        </div>`;
    document.body.append(screen);
    const content = screen.querySelector("[data-requests-content]");
    const refresh = screen.querySelector("[data-requests=refresh]");
    let observer = null;

    function photo(request) {
        if (!request.avatar_url) return `<span class="fy-setup-avatar" data-size="44" aria-hidden="true">${ICONS.person}</span>`;
        mediaKeys?.handHeaders?.(request.avatar_url, request.avatar_request_headers);
        return `<span class="fy-setup-avatar" data-size="44" aria-hidden="true"><img src="${esc(request.avatar_url)}" alt="" decoding="async" loading="lazy" referrerpolicy="no-referrer"></span>`;
    }

    function render() {
        const visible = requests.requests;
        const rows = visible.map((request) => `<li class="fy-setup-card fy-requests-item">
            <button class="fy-follows-open" type="button" data-haptic="selection" data-requests-open="${esc(request.id)}" aria-label="${esc(`@${request.username}`)}" aria-description="${esc(REQUESTS_COPY.opensProfile)}">
                ${photo(request)}
                <span class="fy-follows-handle"><span>@${esc(request.username)}</span>${request.creator_badge ? `<span class="fy-creator-star" aria-hidden="true">${ICONS.seal}</span>` : ""}</span>
                <span class="fy-requests-chevron" aria-hidden="true">${ICONS.back}</span>
            </button>
            <div class="fy-requests-answers">
                <button class="fy-follows-action is-primary" type="button" data-requests-approve="${esc(request.id)}" aria-label="${esc(`Approve @${request.username}`)}">${esc(REQUESTS_COPY.approve)}</button>
                <button class="fy-follows-action" type="button" data-requests-remove="${esc(request.id)}" aria-label="${esc(`Remove @${request.username}’s request`)}">${esc(REQUESTS_COPY.remove)}</button>
            </div>
        </li>`).join("");
        let footer = "";
        if (requests.refreshing || (requests.cursor && !requests.moreFailed)) footer = '<div class="fy-setup-loading" data-requests-more aria-busy="true"><span class="fy-setup-spinner" aria-hidden="true"></span></div>';
        else if (requests.moreFailed) footer = noticeMarkup(REQUESTS_COPY.loadFailed, { actionLabel: COPY.tryAgain, action: "retry-more" });
        else if (requests.loaded && !visible.length) footer = `<p class="fy-requests-none">${esc(REQUESTS_COPY.none)}</p>`;
        const notice = noticeMarkup(requests.error, requests.loaded ? {} : { actionLabel: COPY.tryAgain, action: "retry" });
        content.innerHTML = `${notice}<ul class="fy-follows-list">${rows}</ul>${footer}`;
        content.querySelector("ul").inert = requests.refreshing;
        refresh.hidden = !requests.loaded;
        refresh.disabled = !requests.canRefresh;
        observer?.disconnect();
        const more = content.querySelector("[data-requests-more]");
        if (more && requests.cursor && !requests.loading) {
            observer = new IntersectionObserver((entries) => { if (more.isConnected && entries.some((entry) => entry.isIntersecting)) void requests.loadMore(); }, { root: screen, rootMargin: "0px 0px 300px 0px" });
            observer.observe(more);
        }
    }

    // The row left on tap. Replacing the remaining buttons on acknowledgement
    // would cancel a second tap or move keyboard focus away from the next row.
    const listener = reason => {
        if (reason === "settled" || reason === "paging") refresh.disabled = !requests.canRefresh;
        else render();
    };
    requests.listeners.add(listener);
    screen.addEventListener("click", (event) => {
        if (event.target.closest("[data-requests=close]")) return closeScreen(screen);
        if (!requests.current || signal?.aborted || (current && !current())) return closeScreen(screen);
        if (event.target.closest("[data-requests=refresh], [data-setup=retry]")) {
            screen.scrollTop = 0;
            return requests.refresh();
        }
        if (event.target.closest("[data-setup=retry-more]")) return requests.loadMore(true);
        const find = (id) => requests.requests.find((item) => item.id === id);
        const opened = event.target.closest("[data-requests-open]");
        if (opened) {
            const request = find(opened.dataset.requestsOpen);
            if (request) openProfile?.({ user_id: request.id, username: request.username, identity_kind: "alt", has_avatar: request.has_avatar, avatar_url: request.avatar_url, avatar_request_headers: request.avatar_request_headers, creator_badge: request.creator_badge, is_mine: false });
            return undefined;
        }
        const approve = event.target.closest("[data-requests-approve]");
        if (approve) { const request = find(approve.dataset.requestsApprove); return request ? requests.answer(request, true) : undefined; }
        const remove = event.target.closest("[data-requests-remove]");
        if (remove) { const request = find(remove.dataset.requestsRemove); return request ? requests.answer(request, false) : undefined; }
        return undefined;
    });

    // A request opened for a specific inbox belongs to that visit. In
    // particular it must be gone before another profile can act.
    const dismiss = () => {
        screen.inert = true;
        if (!screen.classList.contains("hidden")) closeScreen(screen);
    };
    signal?.addEventListener("abort", dismiss, { once: true });
    openScreen(screen);
    render();
    if (!requests.loaded) void requests.refresh();
    await new Promise((resolve) => {
        const watcher = new MutationObserver(() => {
            if (!screen.classList.contains("hidden")) return;
            watcher.disconnect();
            resolve();
        });
        watcher.observe(screen, { attributes: true, attributeFilter: ["class"] });
    });
    observer?.disconnect();
    signal?.removeEventListener("abort", dismiss);
    requests.listeners.delete(listener);
    screen.remove();
}
