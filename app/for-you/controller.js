// One post player on screen (the For You feed, or a profile's list player):
// the pager, what each showing reports (measure.js), the taps, the rail's
// actions and the sheets. What has to reach every list on screen at once
// (a removal, a block, a follow) goes through `hooks`, which index.js owns.

import { confirmSheet, alertSheet } from "../ui-dialogs.js";
import { clearRuntimeStyles, setRuntimeStyles } from "../runtime-style.js";
import { isWebOff, linkExpiry, needsMediaKey } from "./contract.js";
import { VideoMeasure, WatchSession } from "./measure.js";
import { COPY, canFollow, followBadge, formatShort, friendsLiked, isAltOwner, isVideoPost, likeCount, ownerLine, spokenCount, watchOnlyLine } from "./model.js";
import { carouselSound } from "./carousel-sound.js";
import { likeHeart, likeTick, popHeart, rollCount } from "./heart-motion.js";
import { playbackControls } from "./playback-controls.js";
import { createPager } from "./player.js";
import { shareSheet } from "./share.js";
import { followersOnlySheet, friendsLikedSheet } from "./sheets.js";
import { reactionNotice } from "./reposts.js";
import { captionMarkup, endPageMarkup, followBadgeMarkup, shownMadeWith } from "./view.js";
import { profileRequired, requireForYouProfile } from "./profile-gate.js";
import { readCards } from "./api.js";
import { photoAnswered, photoDoubted, photosFor } from "./photos.js";
import { accessUntil, announce, isCovered, keepAsking, needsAccess, onReplyAccess, renewReply, replyNow } from "./reply-access.js";
import { showToast } from "../toast.js";
import { uiIcon } from "../ui-icons-more.js";
import { errorCode, hasForYouProfile } from "./setup-model.js";

const TICK_MS = 250;
const DOUBLE_TAP_MS = 350;
const REFRESH_BEFORE_MS = 60_000;
// ForYouMediaFreshness.isStale: a video reply has only a minute to begin with.
const REFRESH_REPLY_BEFORE_MS = 10_000;
const PHOTOS_AHEAD = 2;
const KEEP_CLIPS_MS = 20_000;
const RECHECK_MS = 60_000;
const ANSWER_MS = 1_500;
const clipUrls = (post) => (post?.media || []).flatMap((item) => [item?.url, ...(item?.variants || []).map((variant) => variant?.url)]);

/**
 * @param {object} options
 * @param {HTMLElement} options.root the scroll container
 * @param {object} options.api for-you/api.js
 * @param {object} options.mediaKeys contract.js createMediaKeys()
 * @param {() => object|null} options.outbox the events outbox
 * @param {() => object|null} options.selection the viewer's For You profile selection
 * @param {object|null} options.visits the feed's visits (null in a list player)
 * @param {() => void} [options.openFeed] only on the For You tab, never a pushed player
 * @param {object} options.hooks { removePost, blockOwner, openProfile, follow, report, turnOff, nearEnd, retryEnd }
 */
export function createPostPlayer({ root, api, mediaKeys, outbox, selection, visits = null, hooks, sound, feedCards = null, openFeed = null }) {
    const now = () => performance.now();
    let posts = [];
    let shown = false;
    let current = null;
    let sessions = new Map();
    const measures = new Map();
    // When each clip got into its player here. Posts asked about (recheck), when one had no answer,
    // and the one waiting for that answer to play. When the worker was last told to keep its clips.
    const loadedAt = new Map();
    const checking = new Set();
    const unanswered = new Map();
    let held = null;
    let keptClipsAt = 0;
    const pauses = new WeakSet();
    let lastTap = null;
    let ownLike = null;
    let tickTimer = null;
    let lastTick = 0;
    const refreshing = new Map();
    const staleHearts = hooks.hearts.stale;
    let readingHearts = new WeakMap();
    let heartNotice;
    const retried = new Set();
    let sheetsOpen = 0;
    let covered = false;
    const lifetime = new AbortController();
    const { signal } = lifetime;
    let reads = new AbortController();

    const likers = post => friendsLiked(post, api.userId(), hooks.friendBlocked);
    const madeWith = post => shownMadeWith(post, hooks.config?.(), hooks.wearFilter?.());
    const pager = createPager({
        root, feedCards,
        soundOn: () => sound.on,
        isShown: () => shown && !covered && !document.hidden,
        mayPlay,
        pageOptions: post => ({ likes: likers(post), madeWith: madeWith(post), watchOnlyLine: watchOnlyLine(selection()), canFollow: canFollow(selection()), discover: hooks.discoverOn === true, covered: isCovered(post) }),
        onActive: ({ post, previous }) => {
            if (!shown) return;
            void recheck([post]);
            if (previous && previous.id !== post?.id) {
                endShowing({ pagedAway: true });
                // Only a post swiped away closes its caption, not one under a sheet.
                setCaption(pager.page(previous.id), false);
            }
            if (place?.post !== post) place = null;
            if (post && current?.post.id !== post.id) beginShowing(post);
            void askAgain(true);
            hooks.nearEnd?.(pager.activeIndex(), posts.length);
        },
        onSettled: ({ index, heading }) => {
            refreshExpiring(index);
            checkAhead(heading, true);
            hooks.nearEnd?.(index, posts.length);
        },
        onVideoEvent: handleVideoEvent,
        onUnfilled: page => {
            playback.retire(page);
            const caption = page.querySelector("[data-fy-caption]");
            if (caption) clampObserver.unobserve(caption);
        },
        onFilled: (page, post) => {
            if (isCovered(post)) return;
            if (post === current?.post) current.music?.paint();
            paintRepost(post, hooks.reposts.preview(post.id), page);
            if (post.reply_to || post.reply_to_comment) void paintReplySource(page, post);
            if (page.querySelector("[data-fy-challenge]")) void paintChallenge(page, post);
            const caption = page.querySelector("[data-fy-caption]");
            if (caption) clampObserver.observe(caption);
        },
    });

    photosFor(root, { active: pager.activePost, posts: () => posts, api, gone: id => hooks.removePost(id), signal });

    const playback = playbackControls({
        root, pager, signal, sample,
        active: id => shown && !sheetsOpen && current?.post.id === id,
        interrupt() { clearTimeout(lastTap?.commit); cancelTapPair(); },
        zoomed() { current.session?.zoomed(); },
        scrubbed() {
            current.seeking = true;
            current.session?.stallEnded(now());
            current.session?.scrubbed();
        },
        discontinuity: id => measures.get(id)?.discontinuity(),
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
        if (post.kind === "carousel" && post.sound?.id && !isCovered(post)) {
            current.music = carouselSound({
                post, page: () => pager.page(post.id), api, mediaKeys, sound, turnOff: hooks.turnOff,
                pauses, covered: () => covered,
            });
        }
        showInsight(post);
        void refreshFollow(post);
        void refreshHearts(post);
        void loadPhotos(post.id);
        measures.get(post.id)?.discontinuity();
        const video = pager.videoFor(post.id);
        if (video && !video.paused && video.readyState >= 2) markFirstFrame(post.id, video);
    }

    function showInsight(post) {
        if (!post.owner?.is_mine) return;
        const page = () => pager.page(post.id);
        void import("./post-insight.js").then(m => m.showInsight({ api, post, page })).catch(() => null);
        void import("./boosts.js").then(m => m.showBoost({ api, post, page, withSheet, active: () => !signal.aborted && current?.post.id === post.id })).catch(() => null);
    }

    function endShowing({ pagedAway = false, leftApp = false } = {}) {
        if (!current) return;
        playback.cancel();
        const { session } = current;
        current.followersSheet?.close();
        current.friendsSheet?.close();
        sample();
        current.music?.stop();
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
        // Browsers end a worker nobody has used for 30 s, and the clips it keeps with it.
        if (shown && !document.hidden && at - keptClipsAt > KEEP_CLIPS_MS) { keptClipsAt = at; mediaKeys.forgetClips(); }
        if (!current?.session || !shown || document.hidden || (sheetsOpen > 0 && !current.commentsOpen)) return;
        const { post, session } = current;
        if (isVideoPost(post)) {
            const video = pager.videoFor(post.id);
            if (!video || playback.beforeScrub(post.id)) return;
            let measure = measures.get(post.id);
            if (!measure) measures.set(post.id, (measure = new VideoMeasure()));
            const position = video.currentTime;
            if (measure.lastPosition !== null && position + 0.5 < measure.lastPosition && measure.lastPosition > video.duration - 1) measure.loop();
            measure.advance({
                position, host: at / 1000, duration: video.duration,
                playing: !video.paused && !video.seeking && video.readyState >= 3, visible: true, rate: video.playbackRate,
            });
            session.video(measure, { rendition: video.dataset.rendition, muted: video.muted && !video.__quiet });
        } else {
            const page = pager.page(post.id);
            const index = carouselIndex(page);
            const photo = page?.querySelector(`[data-fy-photo="${index}"]`);
            if (photo?.complete && photo.naturalWidth > 0) hooks.postShown?.();
            if (!current.music?.paused && photo?.complete && photo.naturalWidth > 0) session.dwell(Math.min(1000, elapsed), index, at);
        }
        if (session.checkpointDue) record(session.event("playback", at));
    }

    function markFirstFrame(postId, video) {
        const done = () => { 
            if (current?.post.id !== postId || video.dataset.postId !== postId) return;
            current.session?.firstFrame(now());
            // Once a clip, as the iPhone's ready-for-display: a resume is not a new post.
            if (video.__shownSrc !== video.currentSrc) hooks.postShown?.();
            video.__shownSrc = video.currentSrc;
        };
        if (typeof video.requestVideoFrameCallback !== "function") return done();
        if (video.__frame != null) video.cancelVideoFrameCallback?.(video.__frame);
        video.__frame = video.requestVideoFrameCallback(() => {
            video.__frame = null;
            done();
        });
    }

    function handleVideoEvent(type, postId, video) {
        playback.event(type, video);
        const page = pager.page(postId);
        const isCurrent = current?.post.id === postId;
        if (type === "playing") {
            page?.querySelector("[data-fy-paused]")?.setAttribute("hidden", "");
            setPill(page, null);
            if (isCurrent) {
                current.seeking = false;
                current.session?.stallEnded(now());
                markFirstFrame(postId, video);
            }
        } else if (type === "release") {
            if (isCurrent) current.seeking = false;
            loadedAt.delete(postId);
            // A video reply may only be watched while its own access lasts.
            forget(posts.filter((post) => post.id === postId && needsAccess(post)));
        } else if (type === "waiting" && isCurrent && !video.seeking && !current.seeking) {
            current.session?.stallStarted(now());
        } else if (type === "blocked") {
            // Autoplay refused: with sound, fall back to muted; muted, wait for a tap.
            if (!video.muted) {
                sound.set(false);
                if (isCurrent) pager.resume();
            } else page?.querySelector("[data-fy-paused]")?.removeAttribute("hidden");
        } else if (type === "error") {
            void recoverMedia(postId);
        } else if (type === "loadedmetadata") {
            loadedAt.set(postId, now());
            if (!mediaKeys.known.has(postId)) mediaKeys.known.set(postId, now());
        }
    }

    // ---- media links (contract §2/§3) -----------------------------------------
    // Only the current window is asked for, never every post in the feed.
    async function refreshPosts(ids, recover = false) {
        const wanted = ids.map(id => posts.find(item => item.id === id)).filter(item => item && !refreshing.has(item));
        if (!wanted.length) return [];
        let done;
        const reading = new Promise(resolve => { done = resolve; });
        wanted.forEach(item => refreshing.set(item, reading));
        const viewer = api.userId();
        try {
            const fresh = await readCards(api, wanted, reads.signal);
            const updated = [];
            for (const target of wanted) {
                if (viewer !== api.userId() || !posts.includes(target)) continue;
                const post = fresh.get(target.id);
                if (!post) { photoDoubted(target.owner); hooks.removePost(target.id); continue; }
                if (needsMediaKey(post)) {
                    mediaKeys.hand(post, recover);
                    await mediaKeys.ready();
                    if (!posts.includes(target) || viewer !== api.userId()) continue;
                }
                if (needsAccess(target) || needsAccess(post)) renewReply(target, post);
                else {
                    target.media = post.media;
                    photoAnswered(post.owner, target);
                }
                if (!sessions.has(target.id) && post.recommendation) target.recommendation = post.recommendation;
                if (mediaKeys.known.has(target.id)) mediaKeys.known.set(target.id, now());
                updated.push(target.id);
            }
            if (wanted.some(needsAccess)) announce();
            return updated;
        } catch (error) {
            if (!signal.aborted && viewer === api.userId() && wanted.some(post => posts.includes(post)) && isWebOff(error)) hooks.turnOff();
            return [];
        } finally {
            wanted.forEach(item => refreshing.delete(item));
            done();
        }
    }

    /**
     * A clip already here plays without the media host's say, so once that is
     * over a minute old our API is asked: as the finger starts towards it, one
     * swipe ahead, or as it comes up. Gone, or its creator blocked: it leaves
     * (refreshPosts). Watching on asks nobody, and a video reply has its own
     * minute (reply-access.js).
     */
    function stale(post) {
        const upAt = post && isVideoPost(post) && !needsAccess(post) && mediaKeys.known.get(post.id);
        return typeof upAt === "number" && now() - upAt > RECHECK_MS;
    }

    /**
     * One still in the player it was loaded in plays at once, however long ago
     * that was, online or not: a wait here is felt. Only one that came back out
     * of the worker's memory after that minute keeps still for the answer. None
     * in time, or offline: it is forgotten and the host decides, as it does for
     * any clip not here.
     */
    const waits = (post) => stale(post) && !(mediaKeys.known.get(post.id) >= loadedAt.get(post.id) - RECHECK_MS);

    function mayPlay(post) {
        const wait = waits(post);
        held = wait ? post.id : null;
        if (wait) void recheck([post]);
        return !wait;
    }

    /** The next two that way, in one request, if the first is due. Once there, the one behind too if it would have to wait. */
    function checkAhead(way, settled = false) {
        const [next, then, behind] = [way, 2 * way, -way].map((step) => posts[pager.activeIndex() + step]);
        void recheck([...(due(next) ? [next, then] : []), ...(settled && waits(behind) ? [behind] : [])]);
    }

    /** To be asked about now: not on its way already, and while we don't answer only once a minute for one that plays anyway. */
    function due(post) {
        return stale(post) && !checking.has(post.id) && (waits(post) || !(now() - unanswered.get(post.id) < RECHECK_MS));
    }

    root.addEventListener("touchstart", ({ touches: [from, second] }) => {
        const at = pager.activeIndex();
        if (second || !(stale(posts[at - 1]) || stale(posts[at + 1]))) return;
        const turn = new AbortController();
        root.addEventListener("touchmove", ({ touches: [to] }) => {
            const up = from.clientY - to.clientY;
            if (Math.abs(up) < 5 || Math.abs(up) < Math.abs(from.clientX - to.clientX)) return;
            turn.abort();
            checkAhead(Math.sign(up));
        }, { passive: true, signal: turn.signal });
        for (const type of ["touchend", "touchcancel"]) root.addEventListener(type, () => turn.abort(), { passive: true, signal: turn.signal });
    }, { passive: true, signal });

    async function recheck(some) {
        const old = some.filter(due);
        if (!old.length) return;
        old.forEach(({ id }) => checking.add(id));
        const answer = async () => {
            // One may be on its way already.
            await Promise.all(old.map((post) => refreshing.get(post)));
            await refreshPosts(old.filter(stale).map(({ id }) => id));
        };
        await Promise.race([answer(), new Promise((resolve) => setTimeout(resolve, ANSWER_MS))]);
        for (const { id } of old) {
            checking.delete(id);
            const post = posts.find((item) => item.id === id);
            if (!stale(post)) continue;
            if (!waits(post)) { unanswered.set(id, now()); continue; }
            await forget([post]);
            // Chrome also keeps what a player had, by its address.
            const anew = (item) => ({ ...item, url: item.url && `${item.url.split("#")[0]}#${Math.round(now())}` });
            post.media = post.media.map((item) => ({ ...anew(item), ...(item.variants ? { variants: item.variants.map(anew) } : {}) }));
            if (posts.includes(post)) pager.reloadVideo(post, { keepTime: true, restore: playback.beforeScrub(post.id) });
        }
        const post = pager.activePost();
        if (held && post?.id === held && !waits(post)) pager.resume();
    }

    /** These clips are not to be played from memory again. */
    async function forget(gone) {
        for (const { id } of gone) mediaKeys.known.delete(id);
        if (gone.length) await mediaKeys.forgetClips(gone.flatMap(clipUrls));
    }

    async function recoverMedia(postId) {
        const post = posts.find(item => item.id === postId);
        if (!post) return;
        if (refreshing.has(post)) {
            // An answer is on its way: whoever asked may load the clip again by itself.
            await refreshing.get(post);
            await new Promise((resolve) => setTimeout(resolve));
            if (!posts.includes(post) || !pager.videoFor(postId)?.error) return;
        }
        if (!retried.has(postId)) {
            retried.add(postId);
            const [updated] = await refreshPosts([postId], true);
            if (!posts.includes(post)) return;
            if (updated) return pager.reloadVideo(post);
        }
        setPill(pager.page(postId), COPY.couldntPlay);
    }

    function expiring(post) {
        if (needsAccess(post)) return isCovered(post) || accessUntil(post) - replyNow() < REFRESH_REPLY_BEFORE_MS;
        const expiry = linkExpiry(post.media?.[0]?.url || post.media?.[0]?.thumbnail_url);
        return Boolean(expiry) && expiry - Date.now() < REFRESH_BEFORE_MS;
    }

    function refreshExpiring(index) {
        const soon = [posts[index], posts[index + 1]]
            .filter((post) => post && (needsAccess(post) || needsMediaKey(post)) && expiring(post));
        if (!soon.length) return;
        // A covered one is drawn again by syncReplies as its answer lands.
        const black = new Set(soon.filter(isCovered));
        void refreshPosts(soon.map((post) => post.id)).then((ids) => ids.forEach((id) => {
            const post = posts.find((item) => item.id === id);
            if (post && !black.has(post)) pager.reloadVideo(post, { keepTime: true, restore: playback.beforeScrub(id) });
        }));
    }

    // ---- video replies (reply-access.js) ---------------------------------------
    // The one on screen when its minute ended: where it was, and whether it was playing.
    let place = null;
    const askAgain = keepAsking({
        signal,
        wanted() {
            const post = shown && !covered && !document.hidden && pager.activePost();
            return post && isCovered(post) ? [post] : [];
        },
        ask: ([post]) => refreshPosts([post.id]),
    });

    /** Every page as its post may show now, then a fresh answer for the one on screen. */
    function syncReplies(fresh) {
        for (const post of posts) {
            const page = needsAccess(post) && pager.page(post.id);
            // A page out of reach is an empty shell; it is filled by this rule when it comes near.
            if (!page?.childElementCount) continue;
            const black = Boolean(page.querySelector("[data-fy-covered]"));
            if (!isCovered(post)) { if (black) showReply(post); }
            else if (!black || pager.videoFor(post.id)) coverReply(post, page);
        }
        void askAgain(fresh);
    }

    function redrawReply(post) {
        pager.replacePage(post);
        // Under open comments it stays in the space above them.
        if (stage?.post === post) stagePost(post, stage.covered);
    }

    function coverReply(post, page) {
        const video = pager.videoFor(post.id);
        if (current?.post === post) {
            sample();
            current.music?.stop();
            current.music = null;
        }
        if (video && pager.activePost() === post) {
            const { time = video.currentTime, playing = page.querySelector("[data-fy-paused]")?.hidden !== false } = playback.beforeScrub(post.id) || {};
            // Off screen, or in another app, it stopped by itself. It plays again on return, as any post does.
            place = { post, time, playing: playing || !shown || document.hidden };
        }
        if (page.contains(document.activeElement)) root.focus({ preventScroll: true });
        // Its links are gone, so this lets go of the video and loads nothing.
        if (video) pager.reloadVideo(post, { keepTime: true });
        redrawReply(post);
    }

    /** ForYouPostPage: it goes on from the same moment, or stays paused there. */
    function showReply(post) {
        redrawReply(post);
        if (!shown || covered || pager.activePost() !== post) return;
        measures.get(post.id)?.discontinuity();
        const at = place?.post === post ? place : null;
        place = null;
        pager.resume();
        showInsight(post);
        void loadPhotos(post.id);
        if (!at || !pager.videoFor(post.id)) return;
        pager.reloadVideo(post, { keepTime: true, restore: at });
        if (!at.playing) pager.page(post.id).querySelector("[data-fy-paused]")?.removeAttribute("hidden");
    }
    onReplyAccess(syncReplies, { signal });

    // ---- page UI -----------------------------------------------------------------
    function setPill(page, text) {
        const pill = page?.querySelector("[data-fy-pill]");
        if (!pill) return;
        pill.textContent = text || "";
        if (text) pill.insertAdjacentHTML("afterbegin", uiIcon("refresh-circle-filled", "fy-icon"));
        pill.hidden = !text;
    }

    function carouselIndex(page) {
        const carousel = page?.querySelector("[data-fy-carousel]");
        return carousel ? Number(carousel.dataset.index || 0) : 0;
    }

    /**
     * The photos up to two past the one on screen (view.js leaves the rest
     * unloaded). Their links can have run out since the page was built: read
     * the post again first, and once more if a photo still fails.
     */
    async function loadPhotos(postId) {
        const post = posts.find(item => item.id === postId);
        const strip = pager.page(postId)?.querySelector("[data-fy-carousel]");
        if (!post || !strip?.querySelector("[data-fy-later]")) return;
        const last = Math.ceil(strip.scrollLeft / (strip.clientWidth || 1) - .02) + PHOTOS_AHEAD;
        const due = [...strip.querySelectorAll("[data-fy-later]")].filter(image => Number(image.dataset.fyPhoto) <= last);
        if (!due.length) return;
        for (const image of due) image.removeAttribute("data-fy-later");
        const load = image => {
            const photo = post.media?.[image.dataset.fyPhoto];
            const url = photo?.url || photo?.thumbnail_url;
            if (url) image.src = url;
        };
        for (const image of due) image.addEventListener("error", async () => {
            await refreshPosts([postId], true);
            if (!image.isConnected) return;
            // Still nothing: the next swipe asks again.
            image.addEventListener("error", () => { image.dataset.fyLater = ""; }, { once: true });
            load(image);
        }, { once: true });
        if (expiring(post)) await refreshPosts([postId]);
        due.forEach(load);
    }

    // Observe the native pan without taking it over. A swipe *to* the last
    // photo stays there. Only a new drag past its edge can open Feed.
    if (openFeed) {
        const passive = { passive: true, signal };
        function onLastPhoto(strip) {
            if (!shown || !current || document.hidden || sheetsOpen || !root.contains(strip)) return false;
            const page = strip.closest("[data-fy-page]");
            return page?.dataset.fyPage === current.post.id && carouselIndex(page) === strip.childElementCount - 1
                && strip.scrollLeft + strip.clientWidth >= strip.scrollWidth - 1
                && !document.querySelector("dialog[open], .detail-screen:not(.hidden)");
        }
        // Even a second finger outside the carousel turns this into a pinch.
        document.addEventListener("touchstart", event => {
            if (!shown || !current) return;
            current.photoSwipe = null;
            if (event.touches?.length !== 1) return;
            const strip = event.target.closest?.("[data-fy-carousel]");
            if (!strip || !onLastPhoto(strip)) return;
            const { identifier, clientX, clientY } = event.touches[0];
            current.photoSwipe = { strip, identifier, clientX, clientY };
        }, { ...passive, capture: true });
        root.addEventListener("touchmove", event => {
            const drag = current?.photoSwipe;
            if (!drag || drag.horizontal) return;
            const dx = drag.clientX - event.touches[0].clientX;
            const dy = Math.abs(drag.clientY - event.touches[0].clientY);
            if (Math.max(Math.abs(dx), dy) < 8) return;
            if (dx > dy * 1.5) drag.horizontal = true;
            else current.photoSwipe = null;
        }, passive);
        root.addEventListener("touchcancel", () => { if (current) current.photoSwipe = null; }, passive);
        root.addEventListener("touchend", event => {
            const drag = current?.photoSwipe;
            if (!drag) return;
            current.photoSwipe = null;
            const finger = event.changedTouches[0];
            if (event.touches.length || drag.identifier !== finger?.identifier) return;
            const dx = drag.clientX - finger.clientX;
            if (dx <= 60 || dx <= Math.abs(drag.clientY - finger.clientY) * 1.5 || !onLastPhoto(drag.strip)) return;
            cancelTapPair();
            openFeed();
        }, passive);
    }

    // Photos leave the overlay transparent to touches for native swiping.
    // A drag, cancelled pointer or scroll separates taps, even on one post.
    let photoDown = null;
    let reactionPress;
    const isReaction = action => action === "like" || action === "repost" || action === "retry-repost";
    function cancelTapPair() {
        photoDown = null;
        lastTap = null;
    }
    root.addEventListener("pointerdown", event => {
        // A delayed receipt or rollback can turn Like into Unlike or Undo into
        // a public repost while the same button stays under the finger.
        const control = event.target.closest("[data-fy-action]");
        const action = control?.dataset.fyAction;
        reactionPress = event.isPrimary && isReaction(action) ? {
            action, postId: control.closest("[data-fy-page]")?.dataset.fyPage,
            pressed: control.getAttribute("aria-pressed"), retry: control.repostRequest,
            sameSession: api.shareSession(api.account()),
        } : null;
        photoDown = event.isPrimary && event.target.closest("[data-fy-carousel]")
            ? { x: event.clientX, y: event.clientY } : null;
    }, { passive: true, signal });
    root.addEventListener("pointercancel", () => {
        reactionPress = null;
        cancelTapPair();
    }, { passive: true, signal });

    let carouselTimer = null;
    root.addEventListener("scroll", (event) => {
        const carousel = event.target;
        if (!(carousel instanceof HTMLElement) || !carousel.matches("[data-fy-carousel]")) return;
        cancelTapPair();
        void loadPhotos(carousel.closest("[data-fy-page]")?.dataset.fyPage);
        clearTimeout(carouselTimer);
        carouselTimer = setTimeout(() => settleCarousel(carousel), 90);
    }, { capture: true, passive: true, signal });

    function settleCarousel(carousel) {
        // A vertical swipe can retire the photo strip during the settle delay.
        if (!root.contains(carousel)) return;
        const total = carousel.childElementCount;
        if (!total || !carousel.clientWidth) return;
        // Safari can report offsets outside the strip while bouncing.
        const index = Math.max(0, Math.min(total - 1, Math.round(carousel.scrollLeft / carousel.clientWidth)));
        if (Number(carousel.dataset.index || 0) === index) return;
        carousel.dataset.index = String(index);
        const page = carousel.closest("[data-fy-page]");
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
            // Every quick tap after the like is one more heart, nothing else.
            const more = lastTap.hearts;
            clearTimeout(lastTap.commit);
            if (lastTap.action === "paused" || lastTap.action === "playing") {
                if (current?.music) current.music.toggle();
                else {
                    pager.togglePlay();
                    page.querySelector("[data-fy-paused]")?.setAttribute("hidden", "");
                }
            }
            lastTap = null;
            if (watchOnlyLine(selection())) return;
            lastTap = { postId: post.id, at, hearts: true };
            burst(page, event);
            if (more) return;
            likeTick();
            if (!post.liked_by_me) void likeAsProfile(post);
            else likeHeart(page.querySelector("[data-fy-action=like] .fy-icon"), true, { was: "var(--heart-pink)" });
            return;
        }
        let action = null;
        if (isVideoPost(post) && !page.querySelector("[data-fy-pill]")?.hidden) {
            window.ValidPreferences?.haptic?.("light");
            setPill(page, null);
            retried.delete(post.id);
            void recoverMedia(post.id);
        } else if (isVideoPost(post)) {
            if (!sound.on) {
                sound.set(true);
                pager.resume();
                action = "unmuted";
            } else {
                action = pager.togglePlay();
                page.querySelector("[data-fy-paused]")?.toggleAttribute("hidden", action !== "paused");
            }
        } else if (current?.post === post) action = current.music?.toggle();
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
        const box = page.getBoundingClientRect();
        const x = (event.clientX || box.left + box.width / 2) - box.left;
        const y = (event.clientY || box.top + box.height / 2) - box.top;
        popHeart(page.querySelector("[data-fy-burst]"), x, y);
    }

    // ---- actions -------------------------------------------------------------------
    async function toggleRepost(post, retry, trusted) {
        const showing = current;
        const failure = await hooks.reposts.toggle(post, retry);
        // Only the original tap can announce a new Retry. Other pagers and
        // recycled cards can display the same failure without another tick.
        if (!trusted || !failure || !shown || current !== showing || current?.post.id !== post.id) return;
        if (sheetsOpen || document.querySelector("dialog[open]")) return;
        const button = pager.page(post.id)?.querySelector("[data-fy-action=retry-repost]");
        // Double speed and scrubbing leave Retry in the layout under inert controls.
        if (button?.repostRequest === failure && !button.closest("[inert]") && button.getClientRects().length) {
            window.ValidPreferences?.haptic?.("light");
        }
    }

    function paintRepost(post, state, page = pager.page(post.id)) {
        if (state) hooks.reposts.apply(post, state);
        const button = page?.querySelector("[data-fy-action=repost]");
        if (!button) return;
        const retry = page.querySelector("[data-fy-action=retry-repost]");
        button.hidden = !hooks.reposts.enabled();
        retry.repostRequest = hooks.reposts.retryFor(post);
        retry.hidden = !retry.repostRequest;
        if (button.hidden) return;
        const saved = Boolean(post.saved_by_me);
        button.setAttribute("aria-label", saved ? COPY.removeRepost : COPY.repost);
        button.setAttribute("aria-pressed", String(saved));
        button.setAttribute("aria-description", spokenCount(post.counts?.saves, "repost"));
        button.querySelector(".fy-rail-count").textContent = formatShort(post.counts?.saves);
        if (!retry.hidden) retry.querySelector("span").textContent = retry.repostRequest.saved ? COPY.repostFailed : COPY.removeRepostFailed;
    }

    const unsubscribeReposts = hooks.reposts.subscribe((id, state, notice = state?.notice) => {
        for (const post of posts) if (!id || post.id === id) paintRepost(post, state);
        if (notice && current?.post.id === id && !document.hidden) showToast(notice);
    });

    // A heart belongs to the acting profile. On a switch, recheck only
    // cards as they become visible, batching the next few profile cards.
    function refreshHearts(post, reconnect = false) {
        if (!staleHearts.has(post)) return;
        if (readingHearts.has(post)) return readingHearts.get(post);
        const items = isAltOwner(post) ? posts.slice(posts.indexOf(post), posts.indexOf(post) + 6)
            .filter(item => isAltOwner(item) && staleHearts.has(item) && !readingHearts.has(item)) : [post];
        const pending = readingHearts;
        const sameSession = api.shareSession(api.account());
        const valid = () => pending === readingHearts && sameSession();
        // A foreground or reconnect read may still be checking which
        // profile owns this heart. Never paint another profile's receipt.
        const read = (async () => {
            const check = hooks.actorCheck(reconnect);
            if ((check && !await check) || !valid()) return;
            const cards = await readCards(api, items, reads.signal);
            if (!valid()) return;
            // A successful batch omits unavailable profile posts. Retire the
            // neighbours first so advancing cannot play another denied card.
            for (const item of items.reverse()) {
                if (pending.get(item) !== read || !posts.includes(item) || !staleHearts.has(item)) continue;
                const card = cards.get(item.id);
                if (!card) {
                    if (isAltOwner(item)) hooks.removePost(item.id);
                    continue;
                }
                item.liked_by_me = Boolean(card.liked_by_me);
                item.counts = { ...item.counts, likes: card.counts?.likes ?? item.counts?.likes };
                staleHearts.delete(item);
                paintLike(item);
            }
        })().catch(error => {
            if (valid() && isWebOff(error)) hooks.turnOff();
        }).finally(() => {
            for (const item of items) if (pending.get(item) === read) pending.delete(item);
        });
        for (const item of items) pending.set(item, read);
        return read;
    }

    window.addEventListener("online", () => {
        if (shown && current && !document.hidden) void refreshHearts(current.post, true);
    }, { signal });

    /** Optimistic, serialised; a failure goes back to the last state the server agreed. */
    function toggleLike(post, like = !post.liked_by_me) {
        if (staleHearts.has(post)) {
            const batch = readingHearts;
            return refreshHearts(post).then(() => {
                if (batch !== readingHearts || current?.post !== post) return;
                if (staleHearts.has(post)) return showToast("Couldn't update your like. Try again.");
                return toggleLike(post, like);
            });
        }
        if (watchOnlyLine(selection()) || Boolean(post.liked_by_me) === like) return Promise.resolve();
        const showing = current;
        const actor = selection()?.identity_id;
        const viewer = api.userId();
        const session = like && measured(post) ? sessionFor(post) : null;
        const confirmed = () => { if (session) record(session.event("like", now())); };
        // Only the viewer's own tap plays: the store paints before it returns.
        ownLike = post.id;
        const write = hooks.hearts.toggle(post, like, confirmed, async error => {
            if (isWebOff(error)) return hooks.turnOff();
            if (signal.aborted || !showing || current !== showing || current.post !== post) return;
            const restriction = error?.status === 403 && errorCode(error);
            const missingProfile = restriction === "for_you_profile_required";
            const followersOnly = restriction === "for_you_profile_not_follower" && like
                && isAltOwner(post) && !post.owner.is_mine && hasForYouProfile(selection());
            if (restriction === "for_you_profile_age" || restriction === "for_you_profile_parent_off") {
                showToast(restriction === "for_you_profile_age" ? COPY.watchOnlyAge : COPY.watchOnlyParent);
                hooks.refreshActor();
            } else if (!followersOnly) {
                const notice = reactionNotice(error);
                const message = notice || "Couldn't update your like. Try again.";
                // Retire a generic retry prompt when a fresh tap restores the
                // heart, but leave explicit restriction notices on screen.
                if (!notice || staleHearts.has(post)) {
                    heartNotice = { id: post.id, like, controller: new AbortController() };
                    showToast(message, { signal: heartNotice.controller.signal });
                } else showToast(message);
            }
            // Undo the optimistic heart before clearing the stale selection.
            // A new profile needs a new tap, never replay another profile's like.
            if (missingProfile) await profileRequired("like").catch(() => false);
            if (followersOnly) {
                // Never display the server's handle or disclose which other
                // profile can see the post. A new choice needs a fresh tap.
                // Before opening, require a clear screen. During selection only
                // the picker that belongs to this refusal may still be open.
                const isCurrent = picker => current === showing && !document.hidden && api.userId() === viewer
                    && selection()?.identity_id === actor
                    && [...document.querySelectorAll("dialog[open]")].every(dialog => dialog === picker);
                if (!isCurrent() || sheetsOpen) return;
                try {
                    const choice = await withSheet(() => followersOnlySheet(showing));
                    if (!choice || !isCurrent()) return;
                    if (choice === "creator") return await hooks.openProfile(post);
                    const { openSwitcher } = await import("./profile-switcher.js");
                    if (isCurrent()) await withSheet(() => openSwitcher({ isCurrent }));
                } catch {
                    if (isCurrent()) showToast("Couldn't open profiles. Try again.");
                }
            }
        });
        ownLike = null;
        return write;
    }

    /** A like needs a For You profile (ForYouProfileGate.act): setup first when there is none. */
    async function likeAsProfile(post) {
        if (!hasForYouProfile(selection())) {
            const showing = current;
            const check = hooks.actorCheck();
            if ((check && !await check) || !await requireForYouProfile("like")) return;
            if (signal.aborted || !showing || showing !== current || showing.post !== post) return;
        }
        await toggleLike(post, true);
    }

    function paintLike(post) {
        // A write from another player supersedes any older read, even if
        // that write later loses its reply and needs a new read of its own.
        readingHearts.delete(post);
        if (heartNotice?.id === post.id && heartNotice.like === post.liked_by_me) {
            heartNotice.controller.abort();
            heartNotice = null;
        }
        const played = ownLike === post.id;
        ownLike = null;
        const button = pager.page(post.id)?.querySelector("[data-fy-action=like]");
        if (!button) return;
        // A reply can arrive between pointerdown and pointerup on Undo.
        // Keep the button (and keyboard focus) throughout the write.
        const liked = Boolean(post.liked_by_me);
        const count = likeCount(post);
        button.classList.toggle("is-liked", liked);
        button.disabled = Boolean(watchOnlyLine(selection()));
        button.setAttribute("aria-label", button.disabled ? COPY.likes : liked ? COPY.unlike : COPY.like);
        button.setAttribute("aria-pressed", String(liked));
        button.setAttribute("aria-description", spokenCount(count, "like"));
        const shownCount = button.querySelector("[data-fy-like-count]");
        const was = shownCount.textContent;
        shownCount.textContent = formatShort(count);
        if (!played) return;
        likeHeart(button.querySelector(".fy-icon"), liked);
        rollCount(shownCount, was, liked);
    }

    // owner.follow belongs to the identity selected when the page loaded.
    // On a switch, keep playback in place and re-read just the visible
    // creator, without recording a profile view (ForYouOwner.railFollow).
    function staleFollow(post) {
        const prior = post?.owner?.follow?.follower_identity_id;
        return prior && prior !== selection()?.identity_id;
    }

    async function refreshFollow(post) {
        if (!staleFollow(post)) return;
        const owner = post.owner;
        const previous = owner.follow;
        const active = selection();
        const slot = pager.page(post.id)?.querySelector("[data-fy-follow-slot]");
        slot?.replaceChildren();
        if (!hasForYouProfile(active)) return;
        try {
            const profile = await api.profile(owner.user_id, { sourcePostId: post.id, prefetch: true });
            if (selection() !== active || owner.follow !== previous || profile?.id !== owner.user_id || !posts.includes(post)) return;
            owner.follow = {
                follower_identity_id: active.identity_id, following: profile.is_following, requested: profile.requested,
                can_follow: profile.can_follow, is_private: profile.is_private, follows_you: profile.follows_you,
            };
            const target = pager.page(post.id)?.querySelector("[data-fy-follow-slot]");
            if (target) target.innerHTML = followBadgeMarkup(post);
        } catch { /* The profile remains available. Never show another profile's request. */ }
    }

    async function followFromPost(post) {
        if (staleFollow(post)) return refreshFollow(post);
        const badge = canFollow(selection()) ? followBadge(post) : null;
        if (!badge) return;
        if (badge.state === "requested") {
            const active = selection();
            const ok = await confirmSheet({ title: `Cancel your request to follow ${ownerLine(post.owner)}?`, message: COPY.unfollowPublic, confirmLabel: COPY.cancelRequest, cancelLabel: COPY.cancel, destructive: true });
            if (!ok || selection() !== active) return;
            return hooks.follow(post.owner.user_id, { unfollow: true });
        }
        return hooks.follow(post.owner.user_id, { sourcePostId: post.id });
    }

    async function withSheet(open) {
        sheetsOpen++;
        try { return await open(); } finally { sheetsOpen--; }
    }

    // Another full screen over this player (a video reply, the recorder):
    // the video under it stops until that screen closes.
    async function underScreen(run) {
        const wasShown = shown;
        if (wasShown) instance.hide();
        try { return await run(); } finally { if (wasShown && !document.hidden) instance.show(); }
    }

    // A video reply names what it answers (reply-source.js); a tap opens that
    // post over this one, its comments on the comment. Back is on the tap's control.
    async function paintReplySource(page, post) {
        const { paintReply } = await import("./reply-source.js");
        if (signal.aborted || !posts.includes(post) || pager.page(post.id) !== page || isCovered(post)) return;
        paintReply({
            page, post, config: hooks.config?.(),
            async profile(identityId, commentId) {
                const found = await api.profile(identityId, { sourceCommentId: commentId, prefetch: true });
                if (found?.avatar_url) mediaKeys.handHeaders(found.avatar_url, found.avatar_request_headers);
                return found;
            },
            async open({ postId, commentId, rootCommentId }, control) {
                if (!shown || sheetsOpen || current?.post !== post) return;
                await withSheet(() => underScreen(() => hooks.openPost(postId, { commentId, rootCommentId })));
                if (shown && current?.post === post && control.isConnected) control.focus({ preventScroll: true });
            },
        });
    }

    // A video made in one of the camera's challenges: "Play: ..." opens it.
    async function paintChallenge(page, post) {
        const markup = await import("./challenge-tag.js").then(({ challengeTagMarkup }) => challengeTagMarkup(post, hooks.config?.(), hooks.gamesAPI?.())).catch(() => "");
        const slot = pager.page(post.id) === page && page.querySelector("[data-fy-challenge]");
        if (signal.aborted || !slot || !markup) return;
        slot.innerHTML = markup;
        slot.hidden = false;
    }

    async function openChallenge(post) {
        if (!shown || sheetsOpen || current?.post !== post) return;
        await withSheet(() => underScreen(async () => {
            const { playChallenge } = await import("./challenge-tag.js");
            await playChallenge(post, { api: hooks.gamesAPI?.(), config: hooks.config?.(), send: hooks.sendGameVideo?.() });
        }));
    }

    // "Made with ...": the camera with that filter on. The post stays stopped until `wearFilter` settles.
    async function wearFilter(post) {
        const wear = hooks.wearFilter?.();
        if (!wear || !shown || sheetsOpen || current?.post !== post) return;
        await withSheet(() => underScreen(() => wear({ id: post.made_with.filter_id, name: post.made_with.name })));
    }

    // Only a full screen interrupts a photo's music. Resuming on dismissal
    // of the friends sheet would re-arm the timeout on an audible track.
    async function withCover(open, active) {
        covered = true;
        current.music?.sync();
        try { await withSheet(open); }
        finally {
            covered = false;
            if (active()) current.music?.sync();
            syncReplies(true);
        }
    }

    /** Playing, or it will as its answer comes (mayPlay): not paused by the viewer. */
    const wantsToPlay = (post) => held === post.id || pager.activeVideo()?.paused === false;

    function resumePage() {
        // Its minute can have ended, or begun again on another screen, meanwhile.
        syncReplies(true);
        pager.resume();
        const post = pager.activePost();
        if (post && current?.post.id !== post.id) beginShowing(post);
    }

    // Any grid can open a Sound page. Let only the originating player
    // resume on Back, preserving a viewer's manual pause.
    async function openSound(post) {
        if (!shown || covered || sheetsOpen || current?.post !== post || document.hidden) return;
        const sameSession = api.shareSession(api.account());
        const active = () => shown && !document.hidden && !signal.aborted && sameSession() && current?.post === post;
        const playing = wantsToPlay(post);
        if (playing) pager.pause();
        try { await withCover(() => hooks.openSound?.(post, active), active); }
        finally {
            // While covered the pager may have replaced a deleted original
            // without starting its successor. Leave a paused survivor alone.
            if (playing && active()) pager.resume();
            else if (shown && !document.hidden && !signal.aborted && sameSession()
                && !current && !posts.includes(post)) resumePage();
        }
    }

    // The main-author shortcut and the friends list use the same classmate
    // screen. Leave the originating player in charge of its pause and return.
    async function openPerson(post, authorButton = null) {
        const showing = current, viewer = api.userId();
        // Returning from the background starts a new showing of the same post.
        const active = () => shown && !document.hidden && current?.post.id === post.id
            && viewer === api.userId() && posts.includes(post);
        if (!viewer || !active() || sheetsOpen || post.owner?.identity_kind !== "main") return;
        const likes = authorButton ? null : likers(post);
        const { user_id, first_name, last_name, username, profile_picture_url, is_mine } = post.owner;
        if (authorButton ? !user_id || is_mine || user_id === viewer || hooks.friendBlocked(user_id) : !likes) return;
        const playing = wantsToPlay(post);
        if (playing) pager.pause();
        try {
            let person;
            if (authorButton) {
                person = { user_id, first_name, last_name, username, profile_picture_url };
                intent(post, "profile_open");
            } else {
                person = await withSheet(() => friendsLikedSheet(showing, likes));
                if (!person || current !== showing || !active()
                    || !likers(post)?.friends.some(item => item.user_id === person.user_id)) return;
            }
            await withCover(() => hooks.openFriend(person.user_id, person), active);
        } finally {
            showing.friendsSheet = null;
            if (active()) {
                if (authorButton?.isConnected) authorButton.focus({ preventScroll: true });
                if (playing) pager.resume();
            } else if (shown && !document.hidden && !signal.aborted && viewer === api.userId()
                && !current && !posts.includes(post)) resumePage();
        }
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
            postContext: { api, mediaKeys, selection, hooks: Object.assign(Object.create(hooks), { openPost: (...args) => underScreen(() => hooks.openPost(...args)) }) },
            openRecorder: underScreen,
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
    let stage = null;
    function stagePost(post, covered) {
        stage = covered == null ? null : { post, covered };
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

    function openPostOptions(post) {
        if (!post.owner?.is_mine) return;
        const owner = api.account();
        const sameSession = api.shareSession(owner);
        const stillOpen = () => !signal.aborted && sameSession() && current?.post.id === post.id;
        return withSheet(() => import("./owner-actions.js").then(
            ({ ownerActions }) => stillOpen() && ownerActions({ api, owner, post, onOwnerChange: change => hooks.ownerChanged(post, change) }),
            () => { if (stillOpen()) showToast("Couldn't open post options. Try again."); },
        ));
    }

    async function openShare(post) {
        const context = { api, mediaKeys, selection, hooks };
        const actor = selection()?.identity_id;
        const sameSession = api.shareSession(api.account());
        const active = () => !signal.aborted && sameSession() && current?.post.id === post.id && actor === selection()?.identity_id;
        const allowed = () => active() && actor && hooks.config?.()?.for_you_video_replies_enabled === true;
        let reply;
        async function checkReply() {
            if (!allowed()) return false;
            const video = await import("./video-replies.js");
            if (!video.videoRepliesEnabled({ post, selection, config: hooks.config })) return false;
            const flow = await hooks.loadPostFlow();
            if (!await flow.canReplyWithVideo(context) || !allowed()) return false;
            const fresh = await api.post(post.id, { signal, cache: "no-store" });
            if (!allowed() || fresh?.id !== post.id || fresh.can_reply_with_video !== true) return false;
            reply = { video, flow };
            return true;
        }
        const choice = await withSheet(() => shareSheet({
            post, api, chatsEnabled: api.chatsEnabled(), checkReply,
            canNotInterested: Boolean(post.recommendation) && !post.owner?.is_mine,
        }));
        if (choice === "video_reply" && reply && allowed()) {
            try {
                if (await hooks.actorCheck(true) === false || !allowed()) return;
                const entry = await reply.video.readVideoReplyEntry({ api, post, signal });
                if (allowed()) await withSheet(() => underScreen(() => reply.flow.openPostFlow(context, { entry })));
            } catch (error) {
                if (active()) showToast(reply.video.videoReplyError(error));
            }
        }
        if (choice === "not_interested" && post.recommendation && !post.owner?.is_mine) {
            intent(post, "not_interested");
            hooks.removePost(post.id);
        }
        if (choice === "report") await withSheet(() => hooks.report(post));
    }

    /** Opens or closes a post's caption; false when nothing changed. */
    function setCaption(page, open) {
        const caption = page?.querySelector("[data-fy-caption]");
        const toggle = caption?.querySelector("[data-fy-action=caption]");
        if (!toggle || open === caption.classList.contains("is-open") || open && toggle.hidden) return false;
        caption.classList.toggle("is-open", open);
        caption.querySelector("[data-fy-caption-text]").scrollTop = 0;
        toggle.setAttribute("aria-label", open ? COPY.collapseCaption : COPY.showCaption);
        return true;
    }

    function toggleCaption(page, post) {
        const open = !page.querySelector("[data-fy-caption]").classList.contains("is-open");
        if (setCaption(page, open) && open && current?.post.id === post.id) current.session?.captionOpened();
    }

    // A caption is one line; without anything else behind it, it opens only
    // when it is cut off, measured once per page before it reaches the screen,
    // never mid-swipe.
    const clampObserver = new IntersectionObserver((entries) => {
        for (const { isIntersecting, target } of entries) {
            if (!isIntersecting) continue;
            clampObserver.unobserve(target);
            const text = target.querySelector("[data-fy-caption-text]");
            if (text.scrollHeight > text.clientHeight + 1) target.querySelector("[data-fy-action=caption]").hidden = false;
        }
    }, { root, rootMargin: "100% 0px" });

    root.addEventListener("click", (event) => {
        const control = event.target.closest("[data-fy-action]");
        const action = control?.dataset.fyAction;
        if (action === "reload" || action === "more-posts") return hooks.retryEnd?.(action);
        const id = event.target.closest("[data-fy-page]")?.dataset.fyPage;
        const post = posts.find((item) => item.id === id);
        if (!post) return;
        const page = pager.page(post.id);
        if (event.target.closest("[data-fy-carousel]")) {
            if (event.detail && (!photoDown || Math.hypot(event.clientX - photoDown.x, event.clientY - photoDown.y) > 10)) {
                return cancelTapPair();
            }
            photoDown = null;
            return handleTap(event, page, post);
        }
        if (event.target.closest("[data-fy-tap]")) return handleTap(event, page, post);
        // The same delegated click covers newly filled pages and a badge
        // replaced after a follow. The server-confirmed follow has its own
        // success feedback in index.js, never on a pending request.
        const selectionTap = event.target.closest("[data-fy-action=follow], [data-fy-action=retry-repost], [data-fy-tag], [data-fy-caption-mention]");
        if (selectionTap) selectionTap.dataset.haptic = "selection";
        // Keyboard and assistive clicks have no pointer. A confirmation that
        // left the action unchanged still allows an immediate Undo.
        if (event.detail && isReaction(action)) {
            const press = reactionPress;
            reactionPress = null;
            if (!press || press.action !== action || press.postId !== id || !press.sameSession()
                || press.pressed !== control.getAttribute("aria-pressed") || press.retry !== control.repostRequest) return;
        }
        if (action === "like") {
            likeTick();
            return void (post.liked_by_me ? toggleLike(post, false) : likeAsProfile(post));
        }
        if (action === "repost" || action === "retry-repost") {
            const retry = action === "retry-repost" ? event.target.closest("button").repostRequest : undefined;
            // A stale Retry click can never become a fresh repost as another actor.
            if (action === "retry-repost" && !retry) return;
            const button = page.querySelector("[data-fy-action=repost]");
            if (action === "retry-repost") button.focus({ preventScroll: true });
            if (!matchMedia("(prefers-reduced-motion: reduce)").matches) {
                button.querySelector("svg").animate({ transform: ["scale(1)", "scale(1.2)", "scale(1)"] }, 220);
            }
            return void toggleRepost(post, retry, event.isTrusted);
        }
        if (action === "follow") return void followFromPost(post);
        if (action === "friends-liked") return void openPerson(post);
        if (action === "comments") return void openComments(post);
        if (action === "challenge") return void openChallenge(post);
        if (action === "made-with") return void wearFilter(post);
        if (action === "share") return void openShare(post);
        if (action === "options") return void openPostOptions(post);
        if (action === "sound" && post.sound?.id) return void openSound(post);
        if (action === "profile") {
            if (isAltOwner(post)) return void hooks.openProfile(post);
            return void openPerson(post, event.target.closest("[data-fy-action=profile]"));
        }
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
    }, { signal });

    root.addEventListener("keydown", (event) => {
        if (event.target.closest?.("input, textarea")) return;
        if (["ArrowDown", "PageDown", "j"].includes(event.key)) { event.preventDefault(); pager.next(); }
        else if (["ArrowUp", "PageUp", "k"].includes(event.key)) { event.preventDefault(); pager.previous(); }
    }, { signal });

    const instance = {
        pager,
        get posts() { return posts; },
        setPosts(next, { end = null } = {}) {
            if (signal.aborted) return;
            const ids = new Set(next.map((post) => post.id));
            forget(posts.filter((post) => !ids.has(post.id)));
            posts = next.slice();
            // Profile ownership is server-only. Main posts carry the account id.
            const viewer = api.userId();
            for (const post of posts) {
                hooks.hearts.apply(post);
                if (post.owner && !isAltOwner(post)) post.owner.is_mine = Boolean(viewer) && post.owner.user_id === viewer;
            }
            pager.setPosts(posts, { end });
        },
        renderEnd: (end) => pager.renderEnd(end),
        isShown: () => shown,
        covered: () => covered,
        current: () => current?.post || null,
        hasMeasured: id => sessions.has(id),
        /** Starts (or resumes) playing and measuring. */
        show() {
            // A profile can close before its nested animation frame runs.
            if (signal.aborted) return;
            if (document.hidden) { this.wasShown = true; return; }
            shown = true;
            mediaKeys.onScreen(instance, true);
            startTicks();
            resumePage();
        },
        /** Stops; the current showing sends its final checkpoint. */
        hide({ leftApp = false } = {}) {
            reactionPress = null;
            clearTimeout(carouselTimer);
            clearTimeout(lastTap?.commit);
            cancelTapPair();
            endShowing({ leftApp });
            pager.pause();
            stopTicks();
            if (shown) mediaKeys.onScreen(instance, false);
            shown = false;
        },
        intent,
        record,
        toggleLike,
        /** A post's comments, opened on a link's comment and its thread (index.js `openCommentsFor`). */
        openComments,
        paintLike,
        selectionChanged(previous) {
            heartNotice?.controller.abort();
            heartNotice = null;
            reactionPress = null;
            playback.cancel({ resume: true });
            current?.followersSheet?.close();
            current?.friendsSheet?.close();
            cancelTapPair();
            readingHearts = new WeakMap();
            // Leaving watch-only or choosing a profile can restore an old
            // identity with existing hearts, even when there was no actor.
            const actorChanged = previous?.identity_id !== selection()?.identity_id;
            const modeChanged = watchOnlyLine(previous) !== watchOnlyLine(selection());
            for (const post of posts) {
                if (actorChanged || previous?.identity_id) staleHearts.add(post);
                const liked = post.liked_by_me;
                post.liked_by_me = false;
                if (modeChanged) pager.replacePage(post);
                else if (liked || staleHearts.has(post)) paintLike(post);
                if (!staleFollow(post)) continue;
                pager.page(post.id)?.querySelector("[data-fy-follow-slot]")?.replaceChildren();
            }
            if (current) void refreshHearts(current.post);
            if (current && !staleFollow(current.post)) {
                const slot = pager.page(current.post.id)?.querySelector("[data-fy-follow-slot]");
                if (slot) slot.innerHTML = canFollow(selection()) ? followBadgeMarkup(current.post) : "";
            } else if (current) void refreshFollow(current.post);
        },
        filterFriends() {
            // Only hydrated pages have names or portraits in the DOM.
            for (const row of root.querySelectorAll("[data-fy-action=friends-liked]")) {
                const id = row.closest("[data-fy-page]").dataset.fyPage;
                const post = posts.find(item => item.id === id);
                if (!post?.liked_by_friends?.some(person => person && hooks.friendBlocked(person.user_id))) continue;
                if (current?.post.id === id) current.friendsSheet?.close();
                const caption = row.closest("[data-fy-caption]");
                caption.outerHTML = captionMarkup(post, { tags: hooks.discoverOn === true, likes: likers(post), madeWith: madeWith(post), open: caption.classList.contains("is-open") });
                const redrawn = pager.page(id).querySelector("[data-fy-caption]");
                if (redrawn) clampObserver.observe(redrawn);
            }
        },
        /** A follow changed for this profile: redraw the rail badges. */
        followChanged(identityId, state) {
            for (const post of posts) {
                if (post.owner?.user_id !== identityId || !post.owner.follow) continue;
                post.owner.follow = { ...post.owner.follow, follower_identity_id: selection()?.identity_id, following: Boolean(state?.following), requested: Boolean(state?.requested) };
                const slot = pager.page(post.id)?.querySelector("[data-fy-follow-slot]");
                if (slot) slot.innerHTML = canFollow(selection()) ? followBadgeMarkup(post) : "";
            }
        },
        /** Removes posts at once (Not interested, report, block); the next one takes the place. */
        remove(predicate, { end } = {}) {
            const leaving = new Set(posts.filter(predicate).map((post) => post.id));
            if (!leaving.size) return;
            if (current && leaving.has(current.post.id)) endShowing({ pagedAway: true });
            forget(posts.filter((post) => leaving.has(post.id)));
            posts = posts.filter((post) => !leaving.has(post.id));
            pager.setPosts(posts, end === undefined ? {} : { end });
        },
        reset() {
            this.hide();
            this.wasShown = false;
            heartNotice?.controller.abort();
            heartNotice = null;
            reads.abort();
            reads = new AbortController();
            refreshing.clear();
            checking.clear();
            unanswered.clear();
            held = null;
            readingHearts = new WeakMap();
            retried.clear();
            posts = [];
            endShowing();
            sessions = new Map();
            measures.clear();
            pager.setPosts([], { end: null });
        },
        destroy() {
            this.reset();
            lifetime.abort();
            unsubscribeReposts();
            clampObserver.disconnect();
            pager.destroy();
        },
        endMarkup: endPageMarkup,
    };
    return instance;
}
