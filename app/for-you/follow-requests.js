// A private For You profile's follow requests (six7 ios
// Views/Profile/ForYouPrivateProfileViews.swift ForYouFollowRequestsRow,
// ForYouFollowRequestsScreen, ForYouFollowRequestsSheet; ViewModels/Profile/
// ForYouFollowRequestsModel.swift): each requester's photo and handle open
// their profile, with Approve and Remove under them. Approve and Remove leave
// the list at once and come back if the server says no. Opened from your
// Followers ("Follow requests", with the count) or from a push (Done).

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
    const model = {
        requests: [], cursor: null, loaded: false, loading: false, moreFailed: false, error: null, approvals: 0, listeners: new Set(),
        changed(reason) { for (const listener of model.listeners) listener(reason); },
        async refresh() {
            if (model.loading) return;
            model.loading = true;
            model.changed();
            try {
                const page = await setupAPI.followRequests(identityId);
                model.requests = page?.requests || [];
                model.cursor = page?.next_cursor || null;
                model.loaded = true;
                model.error = null;
            } catch (_) {
                if (!model.loaded) model.error = REQUESTS_COPY.loadFailed;
            } finally {
                model.loading = false;
            }
            model.changed();
        },
        async loadMore() {
            if (model.loading || !model.cursor || model.moreFailed) return;
            model.loading = true;
            try {
                const page = await setupAPI.followRequests(identityId, { cursor: model.cursor });
                const fresh = (page?.requests || []).filter((item) => !model.requests.some((have) => have.id === item.id));
                model.requests = [...model.requests, ...fresh];
                model.cursor = page?.next_cursor || null;
                model.moreFailed = false;
            } catch (_) {
                // As the iPhone: nothing is said, and the list asks again only
                // when it is scrolled (the last row coming back into view),
                // never by itself (a visible loading row would ask forever).
                model.moreFailed = true;
            } finally {
                model.loading = false;
            }
            model.changed();
        },
        async answer(request, approve) {
            const index = model.requests.findIndex((item) => item.id === request.id);
            if (index < 0) return false;
            model.requests = model.requests.filter((item) => item.id !== request.id);
            model.error = null;
            model.changed();
            try {
                if (approve) await setupAPI.approveRequest(identityId, request.id);
                else await setupAPI.removeRequest(identityId, request.id);
                if (approve) {
                    model.approvals += 1;
                    model.changed("approved");
                }
                return true;
            } catch (error) {
                // Gone already (withdrawn, or answered elsewhere): done.
                if (error?.status === 404) return false;
                model.requests.splice(Math.min(index, model.requests.length), 0, request);
                model.error = approve ? `Couldn’t approve @${request.username}. Try again.` : `Couldn’t remove @${request.username}’s request. Try again.`;
                model.changed();
                return false;
            }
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
export async function openFollowRequests({ identityId, setupAPI, model = null, mediaKeys, openScreen, closeScreen, openProfile, fromPush = false }) {
    await ensureSetupStyles();
    const requests = model || createRequestsModel(setupAPI, identityId);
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
            <strong></strong><span></span>
        </header>
        <div class="fy-follows-body">
            <h2 class="fy-setup-title fy-follows-title">${esc(REQUESTS_COPY.title)}</h2>
            <p class="fy-setup-detail">${esc(REQUESTS_COPY.explainer)}</p>
            <div data-requests-content></div>
        </div>`;
    document.body.append(screen);
    const content = screen.querySelector("[data-requests-content]");
    let observer = null;

    function photo(request) {
        if (!request.avatar_url) return `<span class="fy-setup-avatar" data-size="44" aria-hidden="true">${ICONS.person}</span>`;
        mediaKeys?.handHeaders?.(request.avatar_url, request.avatar_request_headers);
        return `<span class="fy-setup-avatar" data-size="44" aria-hidden="true"><img src="${esc(request.avatar_url)}" alt="" decoding="async" loading="lazy" referrerpolicy="no-referrer"></span>`;
    }

    function render() {
        const rows = requests.requests.map((request) => `<li class="fy-setup-card fy-requests-item">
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
        if (requests.loaded && !requests.requests.length) footer = `<p class="fy-requests-none">${esc(REQUESTS_COPY.none)}</p>`;
        else if ((!requests.loaded && requests.loading) || (requests.cursor && !requests.moreFailed)) footer = '<div class="fy-setup-loading" data-requests-more aria-busy="true"><span class="fy-setup-spinner" aria-hidden="true"></span></div>';
        content.innerHTML = `${noticeMarkup(requests.error)}<ul class="fy-follows-list">${rows}</ul>${footer}`;
        observer?.disconnect();
        const more = content.querySelector("[data-requests-more]");
        if (more && requests.cursor) {
            observer = new IntersectionObserver((entries) => { if (entries.some((entry) => entry.isIntersecting)) void requests.loadMore(); }, { root: screen, rootMargin: "0px 0px 300px 0px" });
            observer.observe(more);
        }
    }

    // The row left on tap. Replacing the remaining buttons on acknowledgement
    // would cancel a second tap or move keyboard focus away from the next row.
    const listener = reason => { if (reason !== "approved") render(); };
    // A failed later page is asked for again once the list is scrolled.
    screen.addEventListener("scroll", () => {
        if (!requests.moreFailed) return;
        requests.moreFailed = false;
        render();
    }, { passive: true });
    requests.listeners.add(listener);
    screen.addEventListener("click", (event) => {
        if (event.target.closest("[data-requests=close]")) return closeScreen(screen);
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
    requests.listeners.delete(listener);
    screen.remove();
}
