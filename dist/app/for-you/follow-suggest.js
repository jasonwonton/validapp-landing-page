// People to follow (six7 ios ViewModels/Feed/FollowSuggestModel.swift,
// Views/Feed/ForYou/FollowSuggestCard.swift): one full-screen page right after
// the first For You post, loaded only while /config sends
// for_you_follow_suggest_enabled.
//
// A preflight asks whether there is a card; it can never name anyone. The
// server releases the handles once, when the viewer lands on the page. Leaving
// the page, passing it, hiding For You or changing profile takes it away, and
// a session (this visit, renewed after a minute away, as on the iPhone) asks once.

import { esc, avatarMarkup } from "./view.js";
import { hasForYouProfile } from "./setup-model.js";

export const SUGGEST_COPY = Object.freeze({
    loading: "Loading",
    follow: "Follow",
    request: "Request",
    following: "Following",
    requested: "Requested",
    failed: "Couldn’t follow. Try again.",
});

export const KIND = "follow-suggest";
const AWAY_MS = 60_000;
const REST_MS = 160;
const dismissalKey = (user) => `valid:forYou.followSuggest.dismiss.${String(user).toLowerCase()}`;

const stored = {
    has(user) { try { return localStorage.getItem(dismissalKey(user)) === "1"; } catch (_) { return false; } },
    set(user) { try { localStorage.setItem(dismissalKey(user), "1"); } catch (_) { /* this visit only */ } },
    clear(user) { try { localStorage.removeItem(dismissalKey(user)); } catch (_) { /* nothing kept */ } },
};

/**
 * @param {object} options
 * @param {object} options.api request() and userId()
 * @param {object} options.player the For You feed's player
 * @param {HTMLElement} options.root its scroll container
 * @param {() => object[]} options.posts the feed's posts, first one first
 * @param {() => object} options.selection
 * @param {() => boolean} options.on /config offers the card and For You is on screen
 * @param {(profileId: string, state: object) => void} options.followed
 */
export function createFollowSuggest({ api, player, root, posts, selection, on, followed }) {
    const { pager } = player;
    let start = Math.round(performance.timeOrigin);
    let hiddenAt = null;
    let entry = null;
    let session = null;
    let checked = null;
    let opener = null;
    let inserted = false;
    let profiles = [];
    let results = new Map();
    let working = null;
    let failed = null;
    let landing = null;
    let revealed = false;
    let lastScroll = -Infinity;
    let restTimer = null;

    const node = () => root.querySelector(`[data-fy-card="${KIND}"]`);
    const still = () => performance.now() - lastScroll >= REST_MS;
    // Every page is one screen tall, and a held drag can rest between two.
    const aligned = () => Math.abs(root.scrollTop - Math.round(root.scrollTop / root.clientHeight) * root.clientHeight) < 2;
    const near = (top) => Math.abs(root.scrollTop - top) < root.clientHeight * .4;
    // A replay card can come before the opening post.
    const atPost = (id) => near(pager.page(id)?.offsetTop ?? -Infinity);
    const base = (user) => `/users/${encodeURIComponent(user)}/for-you-follow-suggest`;
    const body = (extra) => ({ session_ms: session.start, ...(session.actor ? { actor: session.actor } : {}), ...extra });

    /** FeedModeContainer.followSuggestSession: a profile, or watching without one because of age. */
    function wanted() {
        const user = api.userId(), mine = selection();
        if (!user || !on() || !mine) return null;
        const actor = hasForYouProfile(mine) ? mine.identity_id : null;
        if (!actor && !(mine.for_you_mode === "watch_only" && mine.for_you_mode_reason === "age")) return null;
        return { user, actor, start };
    }

    /** The feed's cards with this one first: directly after the opening post. */
    function cards(others) {
        const [first, next] = posts();
        return inserted && first?.id === opener && next ? new Map([[KIND, next.id], ...others]) : others;
    }

    function clear() {
        landing?.disconnect();
        landing = null;
        inserted = revealed = false;
        profiles = [];
        results = new Map();
        working = failed = session = opener = null;
    }

    /** Takes the page out; on it, the next one takes its place. */
    function remove() {
        const shown = Boolean(node());
        clear();
        if (!shown) return;
        pager.setPosts(player.posts);
        // A page above the one on screen has gone: keep that one where it is.
        pager.scrollToIndex(pager.activeIndex(), { smooth: false });
    }

    /** Once the feed stops on a page: whether this one is still wanted. */
    function rest() {
        clearTimeout(restTimer);
        restTimer = setTimeout(() => {
            if (!inserted || !aligned()) return;
            const card = node();
            if (!card) return clear();
            const left = revealed && !near(card.offsetTop);
            // Revealed but with nobody to show, left behind, or passed without landing.
            if (left || (revealed && revealed !== "asking" && !profiles.length) || (!near(card.offsetTop) && !atPost(opener))) remove();
        }, REST_MS);
    }
    root.addEventListener("scroll", () => {
        lastScroll = performance.now();
        if (inserted) rest();
    }, { passive: true });

    async function prepare(next, first) {
        remove();
        if (!next) return;
        session = next;
        if (stored.has(next.user)) return void sendDismissal(next.user);
        const key = `${next.user} ${next.actor} ${next.start}`;
        const atOpener = () => session === next && player.isShown() && pager.activePost()?.id === first && posts()[0]?.id === first && posts().length > 1 && atPost(first) && still();
        if (!atOpener() || checked === key) return;
        checked = key;
        const page = await api.request(`${base(next.user)}/card`, { method: "POST", body: body({ show: false }) }).catch(() => null);
        if (page?.ready !== true || !atOpener()) return;
        opener = first;
        inserted = true;
        pager.setPosts(player.posts);
        const card = node();
        if (!card) return clear();
        card.addEventListener("click", clicked);
        draw();
        landing = new IntersectionObserver((entries) => {
            if (entries.some((item) => item.isIntersecting && item.intersectionRatio >= .6)) void reveal();
        }, { root, threshold: [.6] });
        landing.observe(card);
    }

    async function reveal() {
        if (!inserted || revealed) return;
        revealed = "asking";
        const asked = session;
        const page = await api.request(`${base(asked.user)}/card`, { method: "POST", body: body({ show: true }) }).catch(() => null);
        if (session !== asked || !inserted) return;
        revealed = true;
        profiles = page?.profiles || [];
        if (profiles.length) draw();
        else if (still() && aligned()) remove();
        else rest();
    }

    async function follow(profile) {
        if (!inserted || working || !profile || results.has(profile.ticket)) return;
        const asked = session;
        working = profile.ticket;
        failed = null;
        paint();
        try {
            const state = await api.request(`${base(asked.user)}/follow`, { method: "PUT", body: body({ ticket: profile.ticket }) });
            const next = { following: Boolean(state?.following), requested: Boolean(state?.requested) };
            // A confirmed follow also updates the posts already loaded behind the card.
            if (asked.actor && profile.profile_id && selection()?.identity_id === asked.actor) followed(profile.profile_id, next);
            if (session !== asked || !inserted) return;
            working = null;
            if (next.following || next.requested) results.set(profile.ticket, next);
            else {
                // The receipt is spent even if the request was denied or the follow removed.
                profiles = profiles.filter((item) => item !== profile);
                if (!profiles.length) return remove();
                return draw();
            }
        } catch (error) {
            if (session !== asked || !inserted) return;
            working = null;
            if (error?.status === 403 || error?.status === 404) return remove();
            failed = profile.ticket;
        }
        paint();
    }

    function dismiss() {
        if (!session) return;
        const { user } = session;
        stored.set(user);
        remove();
        void sendDismissal(user);
    }

    /** Kept until the server has the account-wide choice. */
    async function sendDismissal(user) {
        try {
            await api.request(`${base(user)}/dismiss`, { method: "PUT" });
            stored.clear(user);
        } catch (_) { /* sent again on the next visit */ }
    }

    function clicked(event) {
        const button = event.target.closest("[data-fy-suggest]");
        if (button) return void follow(profiles[Number(button.dataset.fySuggest)]);
        if (event.target.closest("[data-fy-suggest-dismiss]")) dismiss();
    }

    // ---- drawing -----------------------------------------------------------------
    function draw() {
        const host = node()?.querySelector("[data-fy-suggest-list]");
        if (!host) return;
        host.innerHTML = profiles.length ? profiles.map((profile, index) => `<div class="fy-suggest-row">
                <span class="fy-suggest-handle">${avatarMarkup(null, { size: "suggest" })}<span>@${esc(profile.username)}</span></span>
                <button class="fy-follow-button is-primary" type="button" data-fy-suggest="${index}"></button>
            </div>
            <p class="fy-suggest-error" data-fy-suggest-error="${index}" role="alert" hidden></p>`).join("")
            : `<span class="fy-spinner fy-spinner-dark" role="status" aria-label="${SUGGEST_COPY.loading}"></span>`;
        paint();
    }

    function paint() {
        const card = node();
        if (!card) return;
        profiles.forEach((profile, index) => {
            const result = results.get(profile.ticket);
            const label = result?.requested ? SUGGEST_COPY.requested : result?.following ? SUGGEST_COPY.following
                : profile.private_profile ? SUGGEST_COPY.request : SUGGEST_COPY.follow;
            const button = card.querySelector(`[data-fy-suggest="${index}"]`);
            button.textContent = label;
            button.setAttribute("aria-label", `${label} @${profile.username}`);
            button.disabled = Boolean(result || working);
            button.classList.toggle("is-working", working === profile.ticket);
            const error = card.querySelector(`[data-fy-suggest-error="${index}"]`);
            error.hidden = failed !== profile.ticket;
            error.textContent = error.hidden ? "" : SUGGEST_COPY.failed;
        });
    }

    return {
        cards,
        /** The account, profile, opening post or session may have changed (FollowSuggestLifecycle). */
        sync() {
            const next = wanted(), first = posts()[0]?.id;
            const key = next && first ? `${next.user} ${next.actor} ${next.start} ${first}` : null;
            if (key === entry) return;
            entry = key;
            void prepare(key ? next : null, first);
        },
        /** For You left the screen. */
        leave() {
            entry = null;
            remove();
        },
        /** The app left the screen, or came back: over a minute away is a new session. */
        visibility(hidden) {
            if (hidden) hiddenAt = Date.now();
            else if (hiddenAt !== null) {
                if (Date.now() - hiddenAt > AWAY_MS) start = Date.now();
                hiddenAt = null;
            }
        },
    };
}
