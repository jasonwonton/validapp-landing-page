// The parent view's Profile (ParentProfileView.swift, ParentForYouProfilesSection.swift):
// the child's profile as they see their own, their For You profiles, and
// posts in the profile grid. A tapped post plays in a plain viewer with
// nothing to like, try, share or comment.

import { pickVideo } from "../for-you/contract.js";
import { PROFILE_COPY as COPY, VIEW_COPY } from "./copy.js";
import { avatar, button, errorLine, h, icon, loadPhoto, present, spinner } from "./dom.js";
import { audienceLine, compactCount, countsLine, errorText, gridImage, isCarousel, isVideoMedia, newPosts, profileDetails } from "./model.js";
import { isStale } from "./client.js";

export function profileTab(ctx) {
    const { client, childId, media } = ctx;
    const name = ctx.child().first_name;
    const state = { profile: null, profileError: "", identities: [], identitiesError: "", grid: null };
    const top = h("div", { class: "parents-profile-top" });
    const audience = h("p", { class: "parents-muted parents-centered", data: { parentAudience: "" } });
    const forYou = h("div", {});
    const posts = h("div", {});
    const body = h("div", { class: "parents-profile" }, top, audience, forYou, posts);
    const usable = () => ctx.alive() && body.isConnected;

    async function readProfile() {
        try {
            state.profile = await client.profile(childId);
            state.profileError = "";
        } catch (error) {
            if (isStale(error)) return;
            state.profileError = errorText(error, COPY.loadFailed(name));
            if (error.status === 403) ctx.lost();
        }
        if (usable()) renderTop();
    }

    async function readIdentities() {
        try {
            state.identities = (await client.forYouProfiles(childId)).profiles || [];
            state.identitiesError = "";
        } catch (error) {
            if (isStale(error)) return;
            // What was shown stays; it says why it can't be read again.
            state.identitiesError = errorText(error, COPY.forYouFailed(name));
        }
        if (usable()) renderIdentities();
    }

    const load = ({ again = false } = {}) => Promise.all([readProfile(), readIdentities(), syncPosts({ again })]);

    /** With For You profiles on, the main profile has no posts of its own. */
    function syncPosts({ again = false } = {}) {
        if (ctx.profilesOn()) {
            state.grid?.destroy();
            state.grid = null;
            posts.replaceChildren();
            return null;
        }
        if (!state.grid) {
            state.grid = postsGrid({ ctx, read: (cursor) => client.posts(childId, cursor), emptyMessage: COPY.noPostsMessage(name) });
            posts.replaceChildren(state.grid.element);
        } else if (!again) return null;
        return state.grid.refresh();
    }

    function renderTop() {
        const child = ctx.child();
        if (!child) return;
        const shown = { ...child, ...Object.fromEntries(Object.entries(state.profile || {}).filter(([, value]) => value !== null && value !== undefined)) };
        const details = profileDetails(shown.school_name, shown.grade);
        const friends = state.profile?.friends_count;
        top.replaceChildren(...[
            avatar({ api: ctx.api, url: shown.profile_picture_url, title: `${shown.first_name} ${shown.last_name}`, size: "profile" }),
            h("h3", { dir: "auto", text: `${shown.first_name} ${shown.last_name}`.trim() }),
            h("p", { class: "parents-muted", text: `@${shown.username}` }),
            details && h("p", { class: "parents-muted", text: details }),
            state.profile?.bio && h("p", { class: "parents-bio", dir: "auto", data: { parentBio: "" }, text: state.profile.bio }),
            Number.isFinite(friends) && h("p", { class: "parents-muted", text: COPY.friends(friends) }),
            state.profileError && errorLine(state.profileError),
        ].filter(Boolean));
        audience.textContent = audienceLine(child, { mainPosts: !ctx.profilesOn() }) || "";
    }

    function renderIdentities() {
        if (!state.identities.length && !state.identitiesError) return void forYou.replaceChildren();
        forYou.replaceChildren(h("section", { class: "parents-identities", "aria-labelledby": "parentsIdentities" },
            h("h3", { id: "parentsIdentities", text: COPY.forYouTitle }),
            h("p", { class: "parents-muted", text: COPY.forYouSubtitle(name) }),
            state.identitiesError && h("div", { class: "parents-notice" }, errorLine(state.identitiesError), button({ class: "secondary-button", text: VIEW_COPY.tryAgain, on: { click: () => void readIdentities() } })),
            h("ul", { class: "parents-list", role: "list" }, state.identities.map((profile) => h("li", {}, button({
                class: "parents-row", data: { forYouProfile: profile.id },
                on: { click: () => ctx.push(identityScreen(ctx, profile, name)) },
            }, media.profilePhoto(childId, profile, "identity"),
            h("span", { class: "parents-row-copy" }, h("strong", { text: `@${profile.username}` }), profile.bio && h("small", { dir: "auto", text: profile.bio }), h("small", { text: countsLine(profile) })),
            h("span", { class: "parents-row-chevron" }, icon("chevron"))))))));
    }

    renderTop();
    return {
        title: COPY.title(name), body,
        shown: () => void load(), refresh: () => load({ again: true }),
        redraw() {
            renderTop();
            // The switch arrived after this tab was opened.
            if (state.grid && ctx.profilesOn()) syncPosts();
        },
        destroy: () => state.grid?.destroy(),
    };
}

/** One of the child’s For You profiles: its card and its posts. */
function identityScreen(ctx, profile, name) {
    const grid = postsGrid({ ctx, read: (cursor) => ctx.client.forYouPosts(ctx.childId, profile.id, cursor), emptyMessage: COPY.forYouNoPosts(profile.username) });
    return {
        title: `@${profile.username}`,
        build() {
            void grid.refresh();
            return h("div", { class: "parents-profile" },
                h("div", { class: "parents-profile-top parents-card" },
                    h("p", { class: "parents-muted", text: COPY.forYouProfile(name) }),
                    ctx.media.profilePhoto(ctx.childId, profile, "profile"),
                    h("h3", { text: `@${profile.username}` }),
                    profile.bio && h("p", { class: "parents-bio", dir: "auto", text: profile.bio }),
                    h("p", { class: "parents-muted", text: countsLine(profile) })),
                grid.element);
        },
        onClose: () => grid.destroy(),
    };
}

/** ProfilePostsGrid: three across, the next page two rows before the end. */
function postsGrid({ ctx, read, emptyMessage }) {
    const state = { posts: [], cursor: null, loading: false, loaded: false, failed: false, moreFailed: false, generation: 0 };
    const element = h("div", { class: "parents-posts" });
    const grid = h("ul", { class: "parents-grid", role: "list" });
    const watcher = new IntersectionObserver((entries) => {
        for (const entry of entries) {
            const { target } = entry;
            if (!entry.isIntersecting) continue;
            const picture = pictures.get(target);
            pictures.delete(target);
            if (picture) void draw(target, picture);
            if (target.dataset.pageMark) void more();
            else watcher.unobserve(target);
        }
    }, { rootMargin: "400px" });
    const pictures = new WeakMap();

    async function draw(tile, picture) {
        // A picture that fails keeps the plain tile.
        const image = await ctx.media.source(picture).then((source) => (source ? loadPhoto(source) : null)).catch(() => null);
        if (image && ctx.alive()) tile.querySelector(".parents-tile-art").replaceChildren(image);
    }

    async function refresh() {
        state.generation += 1;
        const { generation } = state;
        state.moreFailed = false;
        if (!state.loaded) state.loading = true;
        render();
        try {
            const page = await read(null);
            if (generation !== state.generation) return;
            Object.assign(state, { posts: newPosts(page), cursor: page.next_cursor || null, loaded: true, failed: false });
            grid.replaceChildren(...state.posts.map(tile));
        } catch (error) {
            if (isStale(error) || generation !== state.generation) return;
            // A failed refresh keeps the grid it had.
            state.failed = !state.posts.length;
        }
        state.loading = false;
        render();
        if (!state.posts.length && state.cursor) await more();
    }

    async function more() {
        if (!state.cursor || state.loading) return;
        const { generation } = state;
        Object.assign(state, { loading: true, moreFailed: false });
        render();
        try {
            // A page the server filtered empty is followed on, a few at most.
            for (let empty = 0; state.cursor && empty < 5; empty += 1) {
                const page = await read(state.cursor);
                if (generation !== state.generation) return;
                const fresh = newPosts(page, state.posts);
                state.posts.push(...fresh);
                state.cursor = page.next_cursor || null;
                grid.append(...fresh.map(tile));
                if (fresh.length) break;
            }
        } catch (error) {
            if (isStale(error) || generation !== state.generation) return;
            state.moreFailed = true;
        }
        state.loading = false;
        render();
    }

    function render() {
        const loading = state.loading && spinner(VIEW_COPY.loading);
        if (state.failed && !state.loading) {
            element.replaceChildren(h("div", { class: "parents-card parents-grid-state" }, icon("offline"), h("strong", { text: COPY.postsFailed }), h("p", { class: "parents-muted", text: COPY.postsFailedDetail }),
                button({ class: "primary-button parents-small-button", text: VIEW_COPY.tryAgain, on: { click: () => void refresh() } })));
        } else if (state.loaded && !state.posts.length && !state.loading) {
            element.replaceChildren(h("div", { class: "parents-card parents-grid-state" }, icon("grid"), h("strong", { text: COPY.noPosts }), h("p", { class: "parents-muted", text: emptyMessage })));
        } else {
            element.replaceChildren(...[
                state.posts.length > 0 && grid, loading,
                state.moreFailed && button({ class: "text-button parents-more", text: COPY.loadMore, on: { click: () => void more() } }),
            ].filter(Boolean));
        }
        grid.querySelector("[data-page-mark]")?.removeAttribute("data-page-mark");
        const mark = grid.children[Math.max(0, grid.children.length - 6)];
        if (state.cursor && mark && !state.loading && !state.moreFailed) {
            mark.dataset.pageMark = "1";
            watcher.unobserve(mark);
            watcher.observe(mark);
        }
    }

    function tile(post) {
        const picture = gridImage(post);
        const views = Number(post.counts?.views) || 0;
        const marks = [post.pinned ? COPY.pinned : post.audience === "only_me" ? COPY.onlyMe : "", isCarousel(post) ? COPY.several : "", COPY.views(views)].filter(Boolean);
        const element = h("li", { data: { post: post.id } }, button({ class: "parents-tile", "aria-label": [post.caption, ...marks].filter(Boolean).join(". "), on: { click: () => void openPost({ ctx, post }) } },
            h("span", { class: "parents-tile-art" }, icon(post.kind === "video" ? "contentAudience" : "grid")),
            post.pinned ? h("span", { class: "parents-tile-pinned", text: COPY.pinned }) : post.audience === "only_me" && h("span", { class: "parents-tile-lock" }, icon("lock")),
            isCarousel(post) && h("span", { class: "parents-tile-stack" }, icon("stack")),
            h("span", { class: "parents-tile-views" }, icon("play"), compactCount(views))));
        if (picture) {
            pictures.set(element, picture);
            watcher.observe(element);
        }
        return element;
    }

    return { element, refresh, destroy: () => { state.generation += 1; watcher.disconnect(); } };
}

/** ParentPostViewer: the video or photos, caption, who it was shared with, views and likes. */
function openPost({ ctx, post }) {
    const items = post.media || [];
    const name = ctx.child()?.first_name || "";
    const pages = items.map((item, index) => h("div", { class: "parents-post-page", role: items.length > 1 ? "group" : null, "aria-label": items.length > 1 ? COPY.page(index + 1, items.length) : null }, spinner(VIEW_COPY.loading)));
    const track = h("div", { class: "parents-post-track", tabindex: items.length > 1 ? 0 : null }, pages);
    const dots = items.length > 1 && h("div", { class: "parents-post-dots", "aria-hidden": "true" }, items.map(() => h("span")));
    const shared = COPY.sharedWith(post.audience);
    const views = Number(post.counts?.views) || 0;
    const likes = Number(post.counts?.likes) || 0;
    const dialog = h("dialog", { class: "parents-post", "aria-label": COPY.postLabel(name) },
        button({ class: "parents-post-back", "aria-label": VIEW_COPY.back, "data-first-focus": true, on: { click: () => dialog.close() } }, icon("back")),
        track, dots,
        h("div", { class: "parents-post-foot" },
            post.caption && h("p", { dir: "auto", text: post.caption }),
            h("p", { class: "parents-post-facts" },
                shared && h("span", { text: shared }),
                h("span", { role: "img", "aria-label": COPY.views(views) }, icon("play"), compactCount(views)),
                h("span", { role: "img", "aria-label": COPY.likes(likes) }, icon("heart"), compactCount(likes)))));
    let current = -1;

    async function fill(index) {
        const page = pages[index];
        if (!page || page.dataset.filled) return;
        page.dataset.filled = "1";
        const item = items[index];
        const video = isVideoMedia(item);
        const headers = item.request_headers || {};
        const url = video ? pickVideo(item)?.url : item.url || item.thumbnail_url;
        try {
            const source = await ctx.media.source({ url, headers });
            if (!source) throw new Error("media");
            const shown = video
                ? h("video", { src: source, controls: true, playsinline: true, loop: true, preload: "auto", controlslist: "nodownload", "aria-label": COPY.postLabel(name) })
                : await loadPhoto(source, { alt: COPY.postLabel(name) });
            if (!dialog.isConnected) return;
            page.replaceChildren(shown);
            if (index === current) page.querySelector("video")?.play().catch(() => null);
        } catch {
            delete page.dataset.filled;
            page.replaceChildren(h("p", { class: "parents-post-failed", role: "alert", text: COPY.postsFailedDetail }), button({ class: "secondary-button parents-small-button", text: VIEW_COPY.tryAgain, on: { click: () => { page.replaceChildren(spinner(VIEW_COPY.loading)); void fill(index); } } }));
        }
    }

    function showPage(index) {
        if (index === current) return;
        current = index;
        pages.forEach((page, at) => {
            const video = page.querySelector("video");
            if (at === index) void video?.play().catch(() => null);
            else video?.pause();
        });
        if (dots) [...dots.children].forEach((dot, at) => dot.classList.toggle("active", at === index));
        void fill(index);
        void fill(index + 1);
    }

    track.addEventListener("scroll", () => showPage(Math.max(0, Math.min(items.length - 1, Math.round(track.scrollLeft / Math.max(1, track.clientWidth))))), { passive: true });
    const shown = present(dialog, { onClose: () => pages.forEach((page) => { page.querySelector("video")?.pause(); page.replaceChildren(); }) });
    showPage(0);
    return shown;
}
