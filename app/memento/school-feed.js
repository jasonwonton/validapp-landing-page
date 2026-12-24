import { createSchoolPhoto } from "./school-photo.js";
import { safeMediaURL } from "../chat/models.js";
import { createMediaKeys } from "../for-you/contract.js";
import { confirmSheet } from "../ui-dialogs.js";
import { uiIcon } from "../ui-icons-more.js";
import { movedHangouts, schoolFeedPage, showSchoolPosts } from "./school-feed-model.js";

let styles;
function ensureStyles() {
    return styles ||= new Promise((resolve, reject) => {
        const link = document.createElement("link");
        link.rel = "stylesheet";
        link.href = new URL("./school-feed.css", import.meta.url).href;
        link.onload = resolve;
        link.onerror = () => { styles = null; link.remove(); reject(new Error()); };
        document.head.append(link);
    });
}

export function createSchoolFeed(context, render) {
    const { $, api, state, escapeHTML: esc, avatarMarkup, relativeTime, showToast, softHaptic } = context;
    const getUserId = () => api.user?.id;
    const access = { getAPI: () => api, getConfig: () => state.config, getUserId };
    const keys = createMediaKeys();
    const photos = createSchoolPhoto(context);
    const list = $("#feedList");
    let page, revision, plans;
    const active = () => page && page.viewerId === getUserId() && revision === api.sessionRevision;
    const failure = () => showToast("Couldn’t load. Try again.");
    let reactions;
    const observer = {
        heart(id, change) {
            if (!active()) return;
            const copy = page.posts.find(item => item.post.id === id);
            if (!copy) return;
            copy.post.liked_by_me = change.liked;
            copy.post.counts = { ...copy.post.counts, likes: change.likes };
            if (showSchoolPosts(state)) render();
        },
        removed(id) {
            if (!active()) return;
            page.posts = page.posts.filter(item => item.post.id !== id);
            if (showSchoolPosts(state)) render();
        },
        refresh() {
            if (!active()) return;
            page = null;
            if (showSchoolPosts(state)) { render(); context.reloadSchool(); }
        },
    };

    async function read(args, reset, generation) {
        if (!showSchoolPosts(state)) return api.getSchoolFeed(...args);
        const [viewerId] = args, session = api.sessionRevision;
        const current = () => generation === state.feedGeneration && viewerId === getUserId() &&
            session === api.sessionRevision && showSchoolPosts(state);
        const previous = active() ? page : null;
        const items = await api.getSchoolFeed(...args, movedHangouts(previous, viewerId, reset));
        const next = schoolFeedPage(items, { previous, viewerId, reset });
        if (current() && next.posts.length) {
            for (const { post } of next.posts) keys.hand(post);
            try {
                const [view] = await Promise.all([Promise.resolve(context.getForYou()).catch(() => null), keys.ready(), ensureStyles()]);
                // Likes, comments and Report on these cards are For You's.
                if (current() && !view?.enabled()) return next.polls;
                if (current()) reactions = view.connectSchool(observer);
            }
            catch { return next.polls; }
        }
        if (current()) {
            revision = session;
            page = next;
            for (const item of page.posts) reactions?.apply(item.post);
        }
        // The poll cursor and page length exclude every interleaved card.
        return next.polls;
    }

    function visible({ post }) {
        const h = post.hangout;
        const blocked = id => context.hidesBlockedFeedRow({ contact_user_id: id });
        return !blocked(post.owner?.user_id) && post.owner?.identity_kind !== "alt" &&
            (!h || ![...h.people || [], ...h.items || [], ...h.videos || []].some(item => blocked(item.user_id)));
    }
    function rows() {
        photos.sync();
        if (!active() || !showSchoolPosts(state)) return [];
        return page.posts.filter(visible).map(({ id, timestamp, post }) => ({
            key: "school:" + id, timestamp, html: card(id, post),
        }));
    }

    const photo = url => {
        const src = safeMediaURL(url, api);
        return src ? `<img alt="" decoding="async" loading="lazy" src="${esc(src)}">` : "";
    };
    function album(h) {
        // The total includes anonymous guests. Only people from the card
        // may be named, even if this device already has the chat roster.
        const people = h.people || [];
        const total = Math.max(people.length, h.people_total || 0);
        const first = people[0]?.me ? "You" : people[0]?.first_name;
        const who = first ? first + (total > 1 ? " + " + (total - 1) : "") : total ? total + (total === 1 ? " person" : " people") : "";
        const label = [who, h.activity?.label, h.when_text].filter(Boolean).join(" · ");
        const live = h.live ?? (Date.now() - Date.parse(h.updated_at) < 7200000);
        const time = live ? "Happening now" : h.updated_at ? "Ended " + relativeTime(h.updated_at) : "";
        const images = [...h.items || [], ...h.videos || []].filter(i => i.image_url).slice(-3);
        return `<div class="sm-heading"><b>${uiIcon("person-2-fill")} Hangout</b><span>${esc(time)}</span>${more}</div>
            <button data-sm="album" data-school-hangout="${esc(h.plan_id)}" aria-label="See the Hangout">
                <span class="sm-strip">${images.map(item => photo(item.image_url)).join("")}</span>
                <span class="sm-people">${people.slice(0, 2).map(p => avatarMarkup(p)).join("")}<strong>${esc(label)}</strong>${uiIcon("next")}</span>
            </button>`;
    }
    const more = `<button data-sm="more" aria-expanded="false" aria-label="More">${uiIcon("more")}</button>`;
    function single(post) {
        const owner = post.owner || {};
        const name = [owner.first_name, owner.last_name].filter(Boolean).join(" ") || owner.username || "Student";
        return `<div class="sm-heading">${avatarMarkup({ ...owner, profile_picture_url: owner.avatar_url || owner.profile_picture_url })}
            <div><strong>${esc(name)}</strong><small class="sm-kind">${uiIcon("camera-filled")}Memento</small></div>${more}</div>
            ${photos.markup(post, name)}
            ${post.caption ? `<p>${esc(post.caption)}</p>` : ""}`;
    }
    const canPlan = h => h && state.config?.plans_enabled === true && state.config.enable_web_chats && state.config.enable_chats
        && (!h.card || (!h.viewer_in && !h.people?.some(person => person.me || person.user_id === getUserId())));
    function planButton(h) {
        if (!canPlan(h)) return "";
        const title = h.card ? "Plan one" : "Make plans with your friends";
        return `<button data-sm="plan" aria-description="Opens Make a plan">${uiIcon("calendar-plus")}${title}</button>`;
    }
    function card(id, post) {
        const liked = post.liked_by_me === true;
        const mine = post.owner?.is_mine && !post.hangout;
        const menu = mine ? '<button data-sm="remove">Remove from School</button>' :
            post.hangout ? '<button data-sm="share">Share</button>' : '<button data-sm="open">Report</button>';
        return `<article class="school-photo" data-school-post="${esc(id)}">
            ${post.hangout ? album(post.hangout) : single(post)}
            <div class="sm-menu" hidden>${menu}<button data-sm="open">Open post</button></div>
            <div class="sm-actions">
                <button data-sm="heart" aria-pressed="${liked}" aria-label="${liked ? "Unlike" : "Like"}">${uiIcon(liked ? "heart-filled" : "heart")}${Number(post.counts?.likes) || 0}</button>
                <button data-sm="comments" aria-label="Comments">${uiIcon("bubble-right")}${Number(post.counts?.comments) || 0}</button>
                ${post.hangout?.card ? planButton(post.hangout) : ""}
            </div>${post.hangout?.card ? "" : planButton(post.hangout)}</article>`;
    }
    async function act(button) {
        const row = button.closest("[data-school-post]");
        if (!row || !active() || !showSchoolPosts(state)) return;
        const item = page.posts.find(entry => entry.id === row.dataset.schoolPost);
        if (!item || !visible(item)) return;
        const { post } = item;
        const action = button.dataset.sm;
        const current = () => active() && showSchoolPosts(state) && page.posts.includes(item) && visible(item);
        softHaptic();
        const menu = row.querySelector(".sm-menu");
        menu.hidden = action !== "more" || !menu.hidden;
        row.querySelector("[data-sm=more]").setAttribute("aria-expanded", String(!menu.hidden));
        if (action === "more") return;
        if (action === "swap" || action === "expand") return photos.act(action, button, post, current);
        try {
            if (action === "remove" && post.owner?.is_mine && !post.hangout) {
                if (!await confirmSheet({ title: "Remove from School?", message: "Your Memento stays in the chat.", confirmLabel: "Remove", destructive: true }) || !current()) return;
                await api.request(`/users/${getUserId()}/memento-school-posts/${item.id}`, { method: "DELETE" });
                if (current()) reactions ? reactions.removePost(post.id) : observer.removed(post.id);
                return;
            }
            if (action === "album" || action === "plan") {
                const { createPlans } = await import("../plans/index.js");
                if (!current()) return;
                if (!state.config?.plans_enabled || !state.config.enable_web_chats || !state.config.enable_chats) return failure();
                plans ||= createPlans({ ...context, ...access });
                if (action === "plan") {
                    const eligible = () => current() && canPlan(post.hangout);
                    if (!eligible()) return;
                    return await plans.open({ compose: true, schoolActivity: post.hangout.activity?.key, isCurrent: eligible });
                }
                return await plans.open({ hangoutId: post.hangout.plan_id, isCurrent: current });
            }
            const view = await context.getForYou();
            if (!current()) return;
            if (!view?.enabled()) return failure();
            reactions ||= view.connectSchool(observer);
            if (action === "heart") return await reactions.like(post, current);
            if (action === "share") return await reactions.share(post, current);
            await view.openPost(post.id, { comments: action === "comments", current });
        } catch { if (current()) failure(); }
    }

    list.addEventListener("click", event => {
        const button = event.target.closest("[data-sm]");
        if (button) void act(button);
    });
    function reset() {
        photos.close();
        page = null;
        plans?.reset();
        keys.reset();
        reactions = null;
        for (const card of list.querySelectorAll("[data-school-post]")) card.remove();
    }
    window.addEventListener("valid:config-refreshed", () => {
        plans?.sync();
        if (!state.config?.plans_school_post_enabled) reset();
    });
    return { read, rows, reset };
}
