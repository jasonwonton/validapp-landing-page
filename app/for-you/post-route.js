// One For You post opened on its own (six7 ios Views/Feed/ForYou/
// ForYouPostRouteScreen.swift): from a link (`open=for_you_post&post_id=…`,
// `validapp.lol/v/<id>`), a notification or a shared post. Read fresh
// (`GET /users/{u}/posts/{p}`) and shown in the feed's own full-screen page;
// a post that is gone or private says so (ForYouPostMissing). The words are
// the iPhone's.

import { COPY } from "./model.js";
import { ICONS, esc } from "./view.js";
import { createPostPlayer } from "./controller.js";
import { isWebOff } from "./contract.js";
import { screenElement, whenHidden } from "./profile.js";
import { needsAccess } from "./reply-access.js";

export const POST_ROUTE_COPY = Object.freeze({
    loading: "Loading post",
    failed: "Couldn't load this post",
    tryAgain: "Try again",
    privateTitle: "This post is private",
    privateDetail: "Only people its creator chose can see it.",
    unavailableTitle: "This post isn't available",
});

const ICON_EYE_SLASH = '<svg class="fy-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M12 5.5c4.6 0 8.3 3.3 9.5 6.5-.5 1.3-1.4 2.6-2.6 3.8M6.2 7.3C4.5 8.5 3.2 10.2 2.5 12c1.2 3.2 4.9 6.5 9.5 6.5 1.6 0 3.1-.4 4.4-1.1" fill="none" stroke="currentColor" stroke-width="2"/><path d="M4 4l16 16" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/></svg>';

/** The state for a failed read: `{ title, detail, icon, retry }`. */
export function postMissing(error) {
    const code = error?.detail?.code;
    if (error?.status === 404 || error?.status === 410 || error?.status === 403) {
        return code === "post_private"
            ? { title: POST_ROUTE_COPY.privateTitle, detail: POST_ROUTE_COPY.privateDetail, icon: ICONS.lock, retry: false }
            : { title: POST_ROUTE_COPY.unavailableTitle, detail: null, icon: ICON_EYE_SLASH, retry: false };
    }
    return { title: POST_ROUTE_COPY.failed, detail: null, icon: ICONS.wifiOff, retry: true };
}

export function createPostRoute({ api, mediaKeys, outbox, selection, sound, hooks, playable, openScreen, closeScreen, getUserId }) {
    const live = new Set();
    const replyChecks = new Set();
    function recheckReplies() {
        for (const check of replyChecks) check();
    }
    async function open(postId, { reply, onShown = () => {} } = {}) {
        const screen = screenElement("fy-list-screen fy-post-route", POST_ROUTE_COPY.loading);
        screen.innerHTML = `<div class="fy-pager" data-fy-pager role="feed" aria-label="${COPY.forYou}" tabindex="-1"></div>
            <div class="fy-post-route-state" data-fy-route-state></div>
            <header class="fy-list-bar">
                <button class="fy-icon-button" type="button" data-fy-close aria-label="${COPY.back}">${ICONS.back}</button>
                <strong></strong><span></span>
            </header>`;
        const root = screen.querySelector("[data-fy-pager]");
        const state = screen.querySelector("[data-fy-route-state]");
        const player = createPostPlayer({
            root, api, mediaKeys, outbox, selection, visits: null, sound,
            hooks: { ...hooks, nearEnd: () => null, retryEnd: () => null },
        });
        player.screen = screen;
        live.add(player);
        const owner = getUserId();
        const read = new AbortController();
        // A comment chip names only an ID. Recheck the actual owner and the
        // originating profile while the request is in flight and during playback.
        let card, expiryTimer;
        function current() {
            if (!live.has(player) || screen.classList.contains("hidden")) return false;
            if (!reply) return getUserId() === owner;
            const until = Math.min(reply.expires || Infinity,
                card?.reply_access_expires_at == null ? Infinity : card.reply_access_expires_at * 1000);
            if (getUserId() !== owner || !reply.current() || !(until > Date.now())
                || (card !== undefined && (card?.id !== postId || hooks.denies(card)))) {
                closeScreen(screen);
                return false;
            }
            clearTimeout(expiryTimer);
            if (Number.isFinite(until)) expiryTimer = setTimeout(current, Math.min(Math.max(0, until - Date.now()), 2147483647));
            return true;
        }
        if (reply) {
            replyChecks.add(current);
            document.addEventListener("visibilitychange", current, { signal: read.signal });
            window.addEventListener("valid:config-refreshed", current, { signal: read.signal });
        } else replyChecks.add(gone);
        // A video reply that isn't given again when its minute ends says so here.
        function gone() {
            if (current() && needsAccess(card) && hooks.denies(card)) showMissing({ status: 404 });
        }
        function showMissing(error) {
            const missing = postMissing(error);
            state.innerHTML = `<div class="fy-post-route-message" role="status">
                <span class="fy-post-route-icon">${missing.icon}</span>
                <strong>${esc(missing.title)}</strong>
                ${missing.detail ? `<p>${esc(missing.detail)}</p>` : ""}
                ${missing.retry ? `<button class="fy-state-button" type="button" data-fy-route-retry>${POST_ROUTE_COPY.tryAgain}</button>` : ""}
            </div>`;
        }
        async function load() {
            if (!current()) return;
            state.innerHTML = `<span class="fy-spinner" role="status" aria-label="${POST_ROUTE_COPY.loading}"></span>`;
            try {
                const post = await api.post(postId, { signal: read.signal });
                card = post ?? null;
                if (!current()) return;
                const keep = await playable({ posts: [post] }, read.signal);
                if (!current()) return;
                state.innerHTML = "";
                // A post whose video has no web file yet stays as its poster; a tap retries (the page's own label).
                if (!keep(post) && !(post?.media?.length)) throw Object.assign(new Error("gone"), { status: 404 });
                player.setPosts([post], { end: null });
                requestAnimationFrame(() => {
                    if (!current()) return;
                    player.show();
                    root.focus({ preventScroll: true });
                    onShown(post);
                });
            } catch (error) {
                if (!current() || error?.staleAccount) return;
                if (isWebOff(error)) { hooks.turnOff(); closeScreen(screen); return; }
                showMissing(error);
            }
        }
        screen.addEventListener("click", (event) => {
            if (event.target.closest("[data-fy-close]")) closeScreen(screen);
            if (event.target.closest("[data-fy-route-retry]")) void load();
        });
        openScreen(screen);
        const closed = whenHidden(screen);
        void load();
        await closed;
        replyChecks.delete(current);
        replyChecks.delete(gone);
        clearTimeout(expiryTimer);
        live.delete(player);
        read.abort();
        player.destroy();
        screen.remove();
    }
    // The open route's player: index.js counts it with the others (sound, leaving the app, blocks, a push's comments).
    return { open, recheckReplies, players: () => [...live] };
}
