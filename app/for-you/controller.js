// One post player on screen (the For You feed, or a profile's list player):
// the pager, what each showing reports (measure.js), the taps, the rail's
// actions and the sheets. What has to reach every list on screen at once
// (a removal, a block, a follow) goes through `hooks`, which index.js owns.

import { confirmSheet, alertSheet } from "../ui-dialogs.js";
import { clearRuntimeStyles, setRuntimeStyles } from "../runtime-style.js";
import { isWebOff, linkExpiry, needsMediaKey } from "./contract.js";
import { VideoMeasure, WatchSession } from "./measure.js";
import { COPY, canFollow, followBadge, formatShort, isVideoPost, ownerLine, spokenCount, watchOnlyLine } from "./model.js";
import { createPager } from "./player.js";
import { shareSheet } from "./share.js";
import { endPageMarkup, followBadgeMarkup, railLikeMarkup } from "./view.js";
import { requireForYouProfile } from "./profile-gate.js";
import { hasForYouProfile } from "./setup-model.js";

const TICK_MS = 250;
const DOUBLE_TAP_MS = 350;
const REFRESH_BEFORE_MS = 60_000;

/**
 * @param {object} options
 * @param {HTMLElement} options.root the scroll container
 * @param {object} options.api for-you/api.js
 * @param {object} options.mediaKeys contract.js createMediaKeys()
 * @param {() => object|null} options.outbox the events outbox
 * @param {() => object|null} options.selection the viewer's For You profile selection
 * @param {object|null} options.visits the feed's visits (null in a list player)
 * @param {object} options.hooks { removePost, blockOwner, openProfile, follow, report, turnOff, nearEnd, retryEnd }
 */
export function createPostPlayer({ root, api, mediaKeys, outbox, selection, visits = null, hooks, sound }) {
    const now = () => performance.now();
    let posts = [];
    let shown = false;
    let current = null;
    let sessions = new Map();
    const measures = new Map();
    let lastTap = null;
    let tickTimer = null;
    let lastTick = 0;
    const refreshing = new Set();
    const retried = new Set();
    let sheetsOpen = 0;
    const likeQueues = new Map();

    const pager = createPager({
        root,
        soundOn: () => sound.on,
        isShown: () => shown && !document.hidden,
        pageOptions: () => ({ watchOnlyLine: watchOnlyLine(selection()), canFollow: canFollow(selection()), discover: hooks.discoverOn === true }),
        onActive: ({ post, previous }) => {
            if (!shown) return;
            if (previous && previous.id !== post?.id) endShowing({ pagedAway: true });
            if (post && current?.post.id !== post.id) beginShowing(post);
            hooks.nearEnd?.(pager.activeIndex(), posts.length);
        },
        onSettled: ({ index }) => {
            refreshExpiring(index);
            hooks.nearEnd?.(index, posts.length);
        },
        onVideoEvent: handleVideoEvent,
        onFilled: (page, post) => {
            paintRepost(post, hooks.reposts.preview(post.id), page);
            const caption = page.querySelector("[data-fy-caption]");
            if (caption) clampObserver.observe(caption);
        },
    });

    // ---- showing ---------------------------------------------------------------
    const measured = (post) => Boolean(post?.recommendation?.token) && !post.owner?.is_mine;

    function sessionFor(post) {
        let session = sessions.get(post.id);
        if (!session) {
            session = new WatchSession(post, {
                photos: isVideoPost(post) ? 0 : (post.media || []).length,
                visit: visits?.place(post.id) || null,
            });
            sessions.set(post.id, session);
        }
        return session;
    }

    function beginShowing(post) {
        if (!shown || document.hidden) return;
        current = { post, session: measured(post) ? sessionFor(post) : null, commentsOpen: false };
        current.session?.shown(now());
        measures.get(post.id)?.discontinuity();
        const video = pager.videoFor(post.id);
        if (video && !video.paused && video.readyState >= 2) markFirstFrame(post.id, video);
    }

    function endShowing({ pagedAway = false, leftApp = false } = {}) {
        if (!current) return;
        const { session } = current;
        sample();
        current = null;
        if (!session) return;
        session.end(now(), { pagedAway, leftApp });
        record(session.event("playback", now()));
    }

    function record(event) {
        if (event?.impression_token) outbox()?.record(event);
    }

    function intent(post, type, extra = null) {
        if (!measured(post)) return;
        const event = sessionFor(post).event(type, now());
        if (extra) Object.assign(event, extra);
        record(event);
    }

    function startTicks() {
        if (tickTimer) return;
        lastTick = now();
        tickTimer = setInterval(sample, TICK_MS);
    }

    function stopTicks() {
        clearInterval(tickTimer);
        tickTimer = null;
    }

    /** One sample of the current post: the video's own progress, or a photo's dwell. */
    function sample() {
        const at = now();
        const elapsed = at - lastTick;
        lastTick = at;
        if (!current?.session || !shown || document.hidden || (sheetsOpen > 0 && !current.commentsOpen)) return;
        const { post, session } = current;
        if (isVideoPost(post)) {
            const video = pager.videoFor(post.id);
            if (!video) return;
            let measure = measures.get(post.id);
            if (!measure) measures.set(post.id, (measure = new VideoMeasure()));
            const position = video.currentTime;
            if (measure.lastPosition !== null && position + 0.5 < measure.lastPosition && measure.lastPosition > video.duration - 1) measure.loop();
            measure.advance({
                position, host: at / 1000, duration: video.duration,
                playing: !video.paused && !video.seeking && video.readyState >= 3, visible: true, rate: video.playbackRate,
            });
            session.video(measure, { rendition: video.dataset.rendition, muted: video.muted });
        } else {
            const page = pager.page(post.id);
            const index = carouselIndex(page);
            const photo = page?.querySelector(`[data-fy-photo="${index}"]`);
            if (photo?.complete && photo.naturalWidth > 0) session.dwell(Math.min(1000, elapsed), index, at);
        }
        if (session.checkpointDue) record(session.event("playback", at));
    }

    function markFirstFrame(postId, video) {
        const done = () => { if (current?.post.id === postId) current.session?.firstFrame(now()); };
        if (typeof video.requestVideoFrameCallback === "function") video.requestVideoFrameCallback(done);
        else done();
    }

    function handleVideoEvent(type, postId, video) {
        const page = pager.page(postId);
        const isCurrent = current?.post.id === postId;
        if (type === "playing") {
            page?.querySelector("[data-fy-paused]")?.setAttribute("hidden", "");
            setPill(page, null);
            if (isCurrent) {
                current.session?.stallEnded(now());
                markFirstFrame(postId, video);
            }
        } else if (type === "waiting" && isCurrent) {
            current.session?.stallStarted(now());
        } else if (type === "blocked") {
            // Autoplay refused: with sound, fall back to muted; muted, wait for a tap.
            if (!video.muted) {
                sound.set(false);
                if (isCurrent) pager.resume();
            } else page?.querySelector("[data-fy-paused]")?.removeAttribute("hidden");
        } else if (type === "error") {
            void recoverMedia(postId);
        }
    }

    // ---- media links (contract §2/§3) -----------------------------------------
    async function refreshPosts(ids) {
        const wanted = ids.filter((id) => !refreshing.has(id));
        if (!wanted.length) return [];
        wanted.forEach((id) => refreshing.add(id));
        try {
            const answer = await api.refreshPosts(wanted);
            const fresh = new Map((answer?.posts || []).map((post) => [post.id, post]));
            const updated = [];
            for (const id of wanted) {
                const post = fresh.get(id);
                if (!post) { hooks.removePost(id); continue; }
                const target = posts.find((item) => item.id === id);
                if (!target) continue;
                if (needsMediaKey(post)) {
                    mediaKeys.hand(post);
                    await mediaKeys.ready();
                    if (!posts.includes(target)) continue;
                }
                target.media = post.media;
                if (post.owner?.avatar_url) target.owner = { ...target.owner, avatar_url: post.owner.avatar_url };
                // A showing already on screen keeps its first token (§2).
                if (!sessions.has(id) && post.recommendation) target.recommendation = post.recommendation;
                updated.push(id);
            }
            return updated;
        } catch (error) {
            // The switch went off while this tab was open (§1): stop, don't retry.
            if (isWebOff(error)) hooks.turnOff();
            return [];
        } finally {
            wanted.forEach((id) => refreshing.delete(id));
        }
    }

    async function recoverMedia(postId) {
        const post = posts.find((item) => item.id === postId);
        if (!post) return;
        if (needsMediaKey(post) && !retried.has(postId)) {
            retried.add(postId);
            const [updated] = await refreshPosts([postId]);
            if (updated) pager.reloadVideo(posts.find((item) => item.id === postId));
            return;
        }
        setPill(pager.page(postId), COPY.couldntPlay);
    }

    function refreshExpiring(index) {
        const soon = [posts[index], posts[index + 1]]
            .filter((post) => post && needsMediaKey(post))
            .filter((post) => {
                const expiry = linkExpiry(post.media?.[0]?.url || post.media?.[0]?.thumbnail_url);
                return expiry && expiry - Date.now() < REFRESH_BEFORE_MS;
            })
            .map((post) => post.id);
        if (!soon.length) return;
        void refreshPosts(soon).then((ids) => ids.forEach((id) => {
            const post = posts.find((item) => item.id === id);
            if (post) pager.reloadVideo(post, { keepTime: true });
        }));
    }

    // ---- page UI -----------------------------------------------------------------
    function setPill(page, text) {
        const pill = page?.querySelector("[data-fy-pill]");
        if (!pill) return;
        pill.textContent = text || "";
        pill.hidden = !text;
    }

    function carouselIndex(page) {
        const carousel = page?.querySelector("[data-fy-carousel]");
        return carousel ? Number(carousel.dataset.index || 0) : 0;
    }

    let carouselTimer = null;
    root.addEventListener("scroll", (event) => {
        const carousel = event.target;
        if (!(carousel instanceof HTMLElement) || !carousel.matches("[data-fy-carousel]")) return;
        clearTimeout(carouselTimer);
        carouselTimer = setTimeout(() => settleCarousel(carousel), 90);
    }, { capture: true, passive: true });

    function settleCarousel(carousel) {
        const index = Math.round(carousel.scrollLeft / (carousel.clientWidth || 1));
        if (Number(carousel.dataset.index || 0) === index) return;
        carousel.dataset.index = String(index);
        const page = carousel.closest("[data-fy-page]");
        const total = carousel.childElementCount;
        const counter = page.querySelector("[data-fy-counter]");
        if (counter) {
            counter.textContent = `${index + 1}/${total}`;
            counter.setAttribute("aria-label", `Photo ${index + 1} of ${total}`);
        }
        page.querySelectorAll("[data-fy-dots] i").forEach((dot, dotIndex) => dot.classList.toggle("is-current", dotIndex === index));
        if (current?.post.id === page.dataset.fyPage) current.session?.photoShown(index);
    }

    function handleTap(event, page, post) {
        const at = now();
        if (lastTap && lastTap.postId === post.id && at - lastTap.at < DOUBLE_TAP_MS) {
            clearTimeout(lastTap.commit);
            if (lastTap.action === "paused" || lastTap.action === "playing") {
                pager.togglePlay();
                page.querySelector("[data-fy-paused]")?.setAttribute("hidden", "");
            }
            lastTap = null;
            if (watchOnlyLine(selection())) return;
            window.ValidPreferences?.haptic?.("medium");
            burst(page, event);
            if (!post.liked_by_me) void likeAsProfile(post);
            return;
        }
        let action = null;
        if (isVideoPost(post) && !page.querySelector("[data-fy-pill]")?.hidden) {
            window.ValidPreferences?.haptic?.("light");
            setPill(page, null);
            retried.delete(post.id);
            pager.reloadVideo(post);
        } else if (isVideoPost(post)) {
            if (!sound.on) {
                sound.set(true);
                pager.resume();
                action = "unmuted";
            } else {
                action = pager.togglePlay();
                page.querySelector("[data-fy-paused]")?.toggleAttribute("hidden", action !== "paused");
            }
        }
        // The screen answers at once; the pause is counted once the
        // double-tap window has passed (iOS waits the same 0.35 s).
        const session = current?.post.id === post.id ? current.session : null;
        lastTap = {
            postId: post.id, at, action,
            commit: setTimeout(() => {
                if (action === "paused") session?.paused(true, at);
                if (action === "playing") session?.paused(false, now());
            }, DOUBLE_TAP_MS),
        };
    }

    function burst(page, event) {
        const heart = page.querySelector("[data-fy-burst]");
        if (!heart) return;
        const box = page.getBoundingClientRect();
        const x = (event.clientX || box.left + box.width / 2) - box.left;
        const y = (event.clientY || box.top + box.height / 2) - box.top;
        heart.classList.remove("is-bursting");
        setRuntimeStyles(heart, { "--fy-burst-x": `${Math.round(x)}px`, "--fy-burst-y": `${Math.round(y)}px` });
        requestAnimationFrame(() => heart.classList.add("is-bursting"));
    }

    // ---- actions -------------------------------------------------------------------
    function paintRepost(post, state, page = pager.page(post.id)) {
        if (state) hooks.reposts.apply(post, state);
        const button = page?.querySelector("[data-fy-action=repost]");
        if (!button) return;
        const retry = page.querySelector("[data-fy-action=retry-repost]");
        button.hidden = !hooks.reposts.enabled();
        retry.hidden = button.hidden || !state?.failed;
        retry.repostRequest = state?.retry;
        if (button.hidden) return;
        const saved = Boolean(post.saved_by_me);
        button.setAttribute("aria-label", saved ? COPY.removeRepost : COPY.repost);
        button.setAttribute("aria-pressed", String(saved));
        button.setAttribute("aria-description", spokenCount(post.counts?.saves, "repost"));
        button.querySelector(".fy-rail-count").textContent = formatShort(post.counts?.saves);
        if (!retry.hidden) retry.querySelector("span").textContent = saved ? COPY.removeRepostFailed : COPY.repostFailed;
    }

    const unsubscribeReposts = hooks.reposts.subscribe((id, state) => {
        for (const post of posts) if (!id || post.id === id) paintRepost(post, state);
    });

    /** Optimistic, serialised; a failure goes back to the last state the server agreed. */
    function toggleLike(post, like = !post.liked_by_me) {
        if (watchOnlyLine(selection()) || Boolean(post.liked_by_me) === like) return Promise.resolve();
        const entry = likeQueues.get(post.id) || { agreed: { liked: Boolean(post.liked_by_me), likes: Number(post.counts?.likes) || 0 }, promise: Promise.resolve() };
        post.liked_by_me = like;
        post.counts = { ...(post.counts || {}), likes: Math.max(0, (Number(post.counts?.likes) || 0) + (like ? 1 : -1)) };
        paintLike(post);
        const promise = entry.promise.then(async () => {
            try {
                await (like ? api.like(post) : api.unlike(post));
                entry.agreed = { liked: like, likes: Number(post.counts?.likes) || 0 };
                if (like) intent(post, "like");
            } catch (error) {
                if (isWebOff(error)) return hooks.turnOff();
                if (entry.promise === promise) {
                    post.liked_by_me = entry.agreed.liked;
                    post.counts = { ...(post.counts || {}), likes: entry.agreed.likes };
                    paintLike(post);
                }
            }
        });
        entry.promise = promise;
        likeQueues.set(post.id, entry);
        return promise;
    }

    /** A like needs a For You profile (ForYouProfileGate.act): setup first when there is none. */
    async function likeAsProfile(post) {
        if (!hasForYouProfile(selection()) && !(await requireForYouProfile("like"))) return;
        await toggleLike(post, true);
    }

    function paintLike(post) {
        const button = pager.page(post.id)?.querySelector("[data-fy-action=like]");
        if (!button) return;
        const template = document.createElement("template");
        template.innerHTML = railLikeMarkup(post, { watchOnly: Boolean(watchOnlyLine(selection())) });
        button.replaceWith(template.content.firstElementChild);
    }

    async function followFromPost(post) {
        const badge = canFollow(selection()) ? followBadge(post) : null;
        if (!badge) return;
        if (badge.state === "requested") {
            const ok = await confirmSheet({ title: `Cancel your request to follow ${ownerLine(post.owner)}?`, message: COPY.unfollowPublic, confirmLabel: COPY.cancelRequest, cancelLabel: COPY.cancel, destructive: true });
            if (!ok) return;
            return hooks.follow(post.owner.user_id, { unfollow: true, followerIdentityId: post.owner.follow?.follower_identity_id });
        }
        return hooks.follow(post.owner.user_id, { sourcePostId: post.id, followerIdentityId: post.owner.follow?.follower_identity_id });
    }

    async function withSheet(open) {
        sheetsOpen++;
        try { return await open(); } finally { sheetsOpen--; }
    }

    // The comments (comments.js, its own lazy chunk), as on the iPhone. Sign-out
    // closes them with every For You sheet (index.js reset).
    function openComments(post, focus = null) {
        const session = current?.post.id === post.id ? current.session : null;
        session?.commentsOpened(now());
        if (current) current.commentsOpen = true;
        const sheet = import("./comments.js").then(({ openForYouComments }) => openForYouComments({
            post, api, selection, mediaKeys, focus, config: hooks.config || (() => null),
            stage: (covered) => stagePost(post, covered),
            // A comment's #tag opens its page where the base has one (hooks.openTag); else tags stay text.
            openTag: hooks.openTag ? (tag) => hooks.openTag(tag) : null,
            // Reply with video: the posting flow (post.js), where index.js offers it.
            loadPostFlow: hooks.loadPostFlow || null,
            postContext: { api, mediaKeys, selection, hooks },
            onCountChange: (delta) => paintCommentCount(post, delta),
            onBlocked: (identityId) => hooks.blockOwner(identityId),
            openProfile: async (owner, commentId) => {
                if (!hooks.openCommenter) return;
                const wasShown = shown;
                if (wasShown) instance.hide();
                try { await hooks.openCommenter(owner, commentId); } finally { if (wasShown && !document.hidden) instance.show(); }
            },
        }));
        return withSheet(() => sheet).finally(() => {
            session?.commentsClosed(now());
            if (current) current.commentsOpen = false;
        });
    }

    // ForYouCommentsScreen: as the comments come up, the post shrinks into the
    // space above them, whole and still playing, and its header, rail and
    // caption fade; it grows back as they close. `covered`: the comments'
    // height from the bottom of the window (null: closed).
    function stagePost(post, covered) {
        const page = pager.page(post.id);
        const media = page?.querySelector(".fy-media");
        if (!media) return;
        if (covered == null) {
            page.classList.remove("fy-commenting");
            clearRuntimeStyles(media, "transform");
            return;
        }
        const box = page.getBoundingClientRect();
        const room = Math.max(0, window.innerHeight - covered - 8 - Math.max(0, box.top));
        const scale = Math.min(1, Math.max(0.05, room / Math.max(1, box.height)));
        page.classList.add("fy-commenting");
        setRuntimeStyles(media, { transform: `translateY(${Math.round(Math.max(0, -box.top))}px) scale(${scale.toFixed(4)})` });
    }

    function paintCommentCount(post, delta) {
        post.counts = { ...(post.counts || {}), comments: Math.max(0, (Number(post.counts?.comments) || 0) + delta) };
        const button = pager.page(post.id)?.querySelector("[data-fy-action=comments]");
        if (!button) return;
        button.querySelector(".fy-rail-count").textContent = formatShort(post.counts.comments);
        button.setAttribute("aria-description", spokenCount(post.counts.comments, "comment"));
    }

    async function openShare(post) {
        const choice = await withSheet(() => shareSheet({ post, api, chatsEnabled: api.chatsEnabled(), canNotInterested: Boolean(post.recommendation) && !post.owner?.is_mine }));
        if (choice === "not_interested" && post.recommendation && !post.owner?.is_mine) {
            intent(post, "not_interested");
            hooks.removePost(post.id);
        }
        if (choice === "report") await withSheet(() => hooks.report(post));
    }

    function toggleCaption(page, post) {
        const caption = page.querySelector("[data-fy-caption]");
        if (!caption) return;
        const open = !caption.classList.contains("is-open");
        if (open && !caption.classList.contains("is-clamped")) return;
        caption.classList.toggle("is-open", open);
        const toggle = caption.querySelector("[data-fy-action=caption]");
        toggle.textContent = open ? COPY.less : COPY.more;
        toggle.setAttribute("aria-label", open ? COPY.collapseCaption : COPY.showCaption);
        if (open && current?.post.id === post.id) current.session?.captionOpened();
    }

    // Captions clamp at three lines; "more" shows only when one is cut off,
    // measured once per page before it reaches the screen, never mid-swipe.
    const clampObserver = new IntersectionObserver((entries) => {
        for (const entry of entries) {
            if (!entry.isIntersecting) continue;
            clampObserver.unobserve(entry.target);
            const text = entry.target.querySelector("[data-fy-caption-text]");
            const clamped = Boolean(text) && text.scrollHeight > text.clientHeight + 1;
            entry.target.classList.toggle("is-clamped", clamped);
            const toggle = entry.target.querySelector("[data-fy-action=caption]");
            if (toggle) toggle.hidden = !clamped;
        }
    }, { root, rootMargin: "100% 0px" });

    root.addEventListener("click", (event) => {
        const action = event.target.closest("[data-fy-action]")?.dataset.fyAction;
        if (action === "reload" || action === "more-posts") return hooks.retryEnd?.(action);
        const id = event.target.closest("[data-fy-page]")?.dataset.fyPage;
        const post = posts.find((item) => item.id === id);
        if (!post) return;
        const page = pager.page(post.id);
        if (event.target.closest("[data-fy-tap]")) return handleTap(event, page, post);
        if (action === "like") return void (post.liked_by_me ? toggleLike(post, false) : likeAsProfile(post));
        if (action === "repost" || action === "retry-repost") {
            const button = page.querySelector("[data-fy-action=repost]");
            if (action === "retry-repost") button.focus({ preventScroll: true });
            if (!matchMedia("(prefers-reduced-motion: reduce)").matches) {
                button.querySelector("svg").animate({ transform: ["scale(1)", "scale(1.2)", "scale(1)"] }, 220);
            }
            const retry = action === "retry-repost" ? event.target.closest("button").repostRequest : undefined;
            return void hooks.reposts.toggle(post, retry);
        }
        if (action === "follow") return void followFromPost(post);
        if (action === "comments") return void openComments(post);
        if (action === "share") return void openShare(post);
        if (action === "sound" && post.sound?.id) return void hooks.openSound?.(post.sound.id);
        if (action === "profile") return void hooks.openProfile(post);
        const tag = event.target.closest("[data-fy-tag]");
        if (tag) {
            if (current?.post.id === post.id) current.session?.tagTapped();
            return void hooks.openTag?.(tag.dataset.fyTag, post);
        }
        const mention = event.target.closest("[data-fy-caption-mention]");
        if (mention) {
            if (current?.post.id === post.id) current.session?.mentionTapped();
            return void hooks.openProfileById?.({ identityId: mention.dataset.fyCaptionMention });
        }
        if (action === "caption" || event.target.closest("[data-fy-caption-text]")) return toggleCaption(page, post);
    });

    root.addEventListener("keydown", (event) => {
        if (event.target.closest?.("input, textarea")) return;
        if (["ArrowDown", "PageDown", "j"].includes(event.key)) { event.preventDefault(); pager.next(); }
        else if (["ArrowUp", "PageUp", "k"].includes(event.key)) { event.preventDefault(); pager.previous(); }
    });

    const instance = {
        pager,
        get posts() { return posts; },
        setPosts(next, { end = null } = {}) {
            posts = next.slice();
            pager.setPosts(posts, { end });
        },
        renderEnd: (end) => pager.renderEnd(end),
        isShown: () => shown,
        current: () => current?.post || null,
        /** Starts (or resumes) playing and measuring. */
        show() {
            shown = true;
            startTicks();
            pager.resume();
            const post = pager.activePost();
            if (post && current?.post.id !== post.id) beginShowing(post);
        },
        /** Stops; the current showing sends its final checkpoint. */
        hide({ leftApp = false } = {}) {
            endShowing({ leftApp });
            pager.pause();
            stopTicks();
            shown = false;
        },
        intent,
        record,
        toggleLike,
        /** A post's comments, opened on a link's comment and its thread (index.js `openCommentsFor`). */
        openComments,
        paintLike,
        /** A follow changed for this profile: redraw the rail badges. */
        followChanged(identityId, state) {
            for (const post of posts) {
                if (post.owner?.user_id !== identityId || !post.owner.follow) continue;
                post.owner.follow = { ...post.owner.follow, following: Boolean(state?.following), requested: Boolean(state?.requested) };
                const slot = pager.page(post.id)?.querySelector("[data-fy-follow-slot]");
                if (slot) slot.innerHTML = canFollow(selection()) ? followBadgeMarkup(post) : "";
            }
        },
        /** Removes posts at once (Not interested, report, block); the next one takes the place. */
        remove(predicate, { end } = {}) {
            const leaving = new Set(posts.filter(predicate).map((post) => post.id));
            if (!leaving.size) return;
            if (current && leaving.has(current.post.id)) endShowing({ pagedAway: true });
            posts = posts.filter((post) => !leaving.has(post.id));
            pager.setPosts(posts, end === undefined ? {} : { end });
        },
        reset() {
            endShowing();
            sessions = new Map();
            measures.clear();
            pager.setPosts([], { end: null });
        },
        destroy() {
            this.hide();
            unsubscribeReposts();
            clampObserver.disconnect();
            pager.destroy();
        },
        endMarkup: endPageMarkup,
    };
    return instance;
}
