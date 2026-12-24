// The vertical one-post-at-a-time player (feed and profile list), built to
// stay smooth on a slow phone:
// - CSS scroll-snap does the swipe on the compositor; nothing here runs per
//   scroll frame (an IntersectionObserver says which page is current, and
//   the heavier work waits for the scroll to settle);
// - up to four <video> elements (three on low-memory devices). As soon as a
//   clip plays, the ones either side load and show their first frame off
//   screen, so a swipe either way lands on a moving picture. Someone swiping
//   on quickly, or going back, gets a second one that way. One that is not
//   wanted any more gives its decoder back (src removed); in Chrome its bytes
//   stay in the worker's memory (service-worker.js, keptClip), so going back
//   further asks the network for nothing;
// - nothing loads and no page is built while a finger is down, and posts
//   flicked past are not loaded at all: only the one landed on, and its next;
// - Safari holds the picture still for about 0.3 s while a clip's sound
//   starts, so there a clip starts muted and its sound comes in with the first
//   moving frame (startQuietly);
// - an iPhone loads only a clip's outline until the viewer has tapped, so a
//   waiting clip there runs muted for one frame (prime), and the first tap
//   clears every player at once;
// - Chrome on a phone's mobile data does the same, and starting such a clip
//   takes a third of a second longer: the same muted frame there;
// - on a slow link the clip on screen downloads alone until it is 2 s ahead,
//   then the next one, then the others; if it still runs dry, clips not
//   loaded yet come as 480p for ten minutes (contract.js, markSlowLink);
// - photos load only within two pages of the current one, a poster only while
//   its clip has no picture of its own, the last five pages stay built for the
//   way back, and off-screen pages skip rendering (content-visibility, in styles.css);
// - the progress line is a compositor animation synced to the video, never
//   a per-frame style write.

import { isVideoPost } from "./model.js";
import { postPageMarkup, feedCardMarkup, endPageMarkup } from "./view.js";
import { linkIsSlow, markSlowLink, pickVideo, setVideoSource } from "./contract.js";

const POOL_SIZE = 4;
const IMAGE_WINDOW = 2;
// Pages behind that stay as they are for the way back.
const KEPT_BEHIND = 5;
const STILL_WIDTH = 360;
const SETTLE_IDLE_MS = 140;
const LEAD_SECONDS = 2;
// Less than this on a post is swiping on quickly.
const QUICK_MS = 1500;
// The next clip loads once this one is well under way, not while it starts.
const UNDER_WAY_MS = 250;
// Flicking past posts: one that isn't loaded waits this long for the next flick.
const FLICK_MS = 250;
// A finger down this long is holding the clip, not swiping (and its lift can go unheard, if its post went).
const HOLD_MS = 3000;
// A loaded clip in Safari moves within 0.4 s of being told to play. One that has not by now is stuck.
const STUCK_MS = 600;
// A clip should be moving 1 s after its first bytes. Before those it is only
// the round trips, which say nothing about 720p, unless nothing comes at all.
const SLOW_START_MS = 1000;
const NO_DATA_MS = 4000;

/** Safari is the only one with presentation modes. */
const isSafari = (video) => "webkitSetPresentationMode" in video;

/** On a phone's mobile data Chrome turns "auto" into this itself: a waiting clip has its first picture, and nothing running to play it with. */
const outlineOnly = (video) => video.preload === "metadata";

/** Enough is here to play on for a moment: 2 s past the playhead, or the rest of the clip. */
function hasLead({ buffered, currentTime: at, duration }) {
    for (let i = 0; i < buffered.length; i++) {
        if (buffered.start(i) <= at + 0.1 && buffered.end(i) > at) return buffered.end(i) - at >= Math.min(LEAD_SECONDS, duration - at - 0.25);
    }
    return false;
}

/**
 * It can play on while others load. Safari updates `buffered` just every few
 * seconds and says "can play through" late, so there the first picture is
 * enough until the link has proved slow.
 */
const canPlayOn = (video) => hasLead(video)
    || (isSafari(video) && video.readyState >= (linkIsSlow() ? 4 : 2));

/** Still using the link. A new source reads "no source" until its request starts. */
const isLoading = (video) => !video.error && video.networkState >= HTMLMediaElement.NETWORK_LOADING;

export function createPager({
    root, onActive = () => {}, onSettled = () => {}, onVideoEvent = () => {}, onFilled = () => {}, onUnfilled = () => {}, pageOptions = () => ({}),
    soundOn = () => false, isShown = () => true, feedCards = null,
}) {
    const pages = new Map();
    // Cards are sibling snap targets, never fake posts. Keep the index of
    // the next real post for pagination, media recycling and prefetching.
    const cardNodes = new Map();
    let activeCard = null;
    const activePost = () => activeCard ? null : posts[activeIndex] || null;
    const rendered = new Set();
    const lifetime = new AbortController();
    const constrained = navigator.deviceMemory > 0 && navigator.deviceMemory <= 2;
    const radius = constrained ? 1 : IMAGE_WINDOW;
    const live = () => !lifetime.signal.aborted && isShown();
    let resumeAt = null;
    let posts = [];
    let activeIndex = -1;
    let endState = null;
    let settleTimer = null;
    let startTimer = null;
    let nextTimer = null;
    // Neighbours are waiting for the link (loadNeighbours).
    let queued = false;
    // Swiping on quickly: when this post came up, and whether the last one was left soon.
    let arrivedAt = 0;
    let quick = false;
    // Which way they are going: 1 on, -1 back. How many posts in a row were left soon. When a finger went down (0: none is).
    let heading = 1;
    let flicks = 0;
    let touchedAt = 0;
    let landTimer = null;
    let flickTimer = null;
    const touching = () => touchedAt > 0 && performance.now() - touchedAt < HOLD_MS;
    // The post being swiped away. It is still partly on screen, so its player is left alone until the swipe settles.
    let leaving = null;
    // How long clips lately took from their request to a first picture (ms).
    let opening = 0;
    let posterTimer = null;
    let stuckTimer = null;
    const pool = Array.from({ length: constrained ? POOL_SIZE - 1 : POOL_SIZE }, () => createVideo());
    const assigned = new Map();

    function createVideo() {
        const video = document.createElement("video");
        video.className = "fy-video";
        video.muted = true;
        video.defaultMuted = true;
        video.loop = true;
        video.playsInline = true;
        video.setAttribute("playsinline", "");
        video.setAttribute("webkit-playsinline", "");
        video.setAttribute("disableremoteplayback", "");
        video.setAttribute("aria-hidden", "true");
        video.preload = "auto";
        for (const type of ["playing", "waiting", "pause", "error", "loadeddata", "loadedmetadata", "seeked", "stalled", "ratechange", "timeupdate"]) {
            video.addEventListener(type, (event) => {
                const postId = video.dataset.postId;
                if (type === "loadeddata") {
                    pages.get(postId)?.classList.add("has-frame");
                    const took = performance.now() - video.__askedAt;
                    opening = opening ? (opening + took) / 2 : took;
                }
                // Its one muted frame off screen is not playback: nobody hears of it.
                if (video.__priming && type !== "error") return void (type === "playing" && primed(video));
                if (type === "playing" || type === "ratechange" || type === "seeked") syncProgress(video);
                if (type === "pause" || type === "waiting") video.__progress?.pause();
                // Safari now and then reports no frame at all for a clip that plays: its own clock brings the sound in.
                if (type === "timeupdate" && video.__quiet && Math.abs(video.currentTime - video.__quietFrom) > 0.2) soundIn(video);
                if (type === "playing" && postId === activePost()?.id) {
                    clearTimeout(nextTimer);
                    // Still sliding: the settle does it.
                    nextTimer = setTimeout(() => { if (live() && settleTimer === null) loadNeighbours(); }, UNDER_WAY_MS);
                }
                if (type === "loadedmetadata" && postId && postId === activePost()?.id) judgeStart(video);
                // A cold start waits too, at 0: that is judgeStart's to say.
                if (type === "waiting" && video.currentTime > 0) ranDry(video);
                if (postId) onVideoEvent(type, postId, video, event);
            });
        }
        // More arrived, or the browser stopped fetching: the next in line may start.
        for (const type of ["progress", "suspend", "canplay", "error"]) video.addEventListener(type, () => { if (queued && live()) loadNeighbours(); });
        for (const type of ["suspend", "loadedmetadata", "canplay"]) video.addEventListener(type, () => prime(video));
        return video;
    }

    const observer = new IntersectionObserver((entries) => {
        if (lifetime.signal.aborted) return;
        let candidate = null;
        for (const entry of entries) {
            if (!entry.isIntersecting || entry.intersectionRatio < 0.6) continue;
            if (entry.target.parentElement !== root) continue;
            const { fyPage, fyCard, fyEnd } = entry.target.dataset;
            const id = fyCard ? feedCards().get(fyCard) : fyPage;
            const index = fyEnd !== undefined ? posts.length : posts.findIndex(post => post.id === id);
            if (index >= 0) candidate = { index, card: fyCard ? entry.target : null };
        }
        if (candidate && (candidate.index !== activeIndex || candidate.card !== activeCard)) activate(candidate.index, candidate.card);
    }, { root, threshold: [0.6] });

    function scheduleSettle() {
        queued = false;
        clearTimeout(settleTimer);
        settleTimer = setTimeout(settle, SETTLE_IDLE_MS);
    }
    function stopLoading() {
        queued = false;
        clearTimeout(settleTimer);
        settleTimer = null;
        clearTimeout(startTimer);
        clearTimeout(nextTimer);
        clearTimeout(posterTimer);
        clearTimeout(stuckTimer);
        waitToLand(false);
        clearTimeout(flickTimer);
    }
    /** Flicking past posts: the one on screen loads if the next flick doesn't come. */
    function waitToLand(wait) {
        clearTimeout(landTimer);
        landTimer = wait ? setTimeout(() => { landTimer = null; land(); if (settleTimer === null) loadNeighbours(); }, FLICK_MS) : null;
    }
    root.addEventListener("touchstart", () => { touchedAt = performance.now(); if (landTimer !== null) waitToLand(false); }, { passive: true, signal: lifetime.signal });
    for (const type of ["touchend", "touchcancel"]) root.addEventListener(type, ({ touches }) => {
        if (touches.length) return;
        touchedAt = 0;
        if (queued && live()) scheduleSettle();
    }, { passive: true, signal: lifetime.signal });
    root.addEventListener("scroll", scheduleSettle, { passive: true, signal: lifetime.signal });
    root.addEventListener("scrollend", settle, { passive: true, signal: lifetime.signal });

    // An iPhone lets a player load ahead and play with sound only after a tap
    // that touched that very player. One tap anywhere clears all of them;
    // flipping `muted` counts, and is back before anything can be heard.
    if (isSafari(pool[0])) document.addEventListener("click", (event) => {
        if (!event.isTrusted) return;
        for (const video of pool) if (video.paused || video.muted) { video.muted = !video.muted; video.muted = !video.muted; }
    }, { capture: true, signal: lifetime.signal });

    /** A waiting clip that stopped at its outline: play one muted frame, so it is decoded and ready. */
    function prime(video) {
        if (!live() || !video.dataset.postId || video.dataset.postId === activePost()?.id) return;
        if (video.__priming || !video.paused || isLoading(video)) return;
        if (isSafari(video) ? video.readyState !== 1 : !outlineOnly(video) || video.readyState < 3 || video.currentTime > 0) return;
        const run = video.__priming = {};
        video.muted = true;
        // Refused (Low Power Mode): it stays as it was, with its poster.
        video.play()?.catch?.(() => { if (video.__priming === run) video.__priming = null; });
    }
    function primed(video) {
        const run = video.__priming;
        // Chrome says "playing" before anything runs.
        if (!isSafari(video) && !video.currentTime && !video.paused) return void requestAnimationFrame(() => video.__priming === run && primed(video));
        video.__priming = null;
        video.pause();
        video.muted = !soundOn();
    }

    /** Play now, and bring the sound in with the first frame that moves (Safari; others start with their sound). */
    function startQuietly(video) {
        endQuiet(video);
        if (video.muted || !video.paused || !isSafari(video) || !video.requestVideoFrameCallback) return;
        const from = video.__quietFrom = video.currentTime;
        video.muted = video.__quiet = true;
        video.__quietFrame = video.requestVideoFrameCallback(function moving(_, { mediaTime }) {
            // The first one can be the still frame it waited on.
            if (Math.abs(mediaTime - from) < 0.02) { video.__quietFrame = video.requestVideoFrameCallback(moving); return; }
            soundIn(video);
        });
    }
    function soundIn(video) {
        const playing = !video.paused;
        endQuiet(video);
        // Safari pauses a clip on the spot if its sound isn't allowed yet (no tap so far).
        if (playing && video.paused) onVideoEvent("blocked", video.dataset.postId, video);
    }
    function endQuiet(video) {
        if (video.__quiet) video.cancelVideoFrameCallback(video.__quietFrame);
        video.__quiet = false;
        video.muted = !soundOn();
    }

    // A page starts as an empty, snap-sized shell; its content is built only
    // when it comes within two pages of the current one (fillNear), so a new
    // feed page costs a few empty elements, not six posts' worth of markup.
    function pageFor(post) {
        let page = pages.get(post.id);
        if (page) return page;
        page = document.createElement("article");
        page.className = "fy-page";
        page.dataset.fyPage = post.id;
        pages.set(post.id, page);
        observer.observe(page);
        return page;
    }

    // Keep snap positions stable, but retire the entire media and rail subtree.
    // content-visibility skips paint without releasing image sources or nodes.
    function retire(page) {
        if (!rendered.delete(page)) return;
        onUnfilled(page);
        const video = videoFor(page.dataset.fyPage);
        if (video) release(video);
        page.replaceChildren();
    }

    function trim(distance) {
        const nearby = posts.slice(Math.max(0, activeIndex - (distance && !constrained ? KEPT_BEHIND : distance)), activeIndex + distance + 1);
        for (const page of rendered) {
            if (!nearby.some(post => post.id === page.dataset.fyPage)) retire(page);
        }
    }

    function fill(post, { force = false } = {}) {
        const page = pages.get(post.id);
        if (!page || (rendered.has(page) && !force)) return page;
        if (rendered.has(page)) onUnfilled(page);
        const template = document.createElement("template");
        template.innerHTML = postPageMarkup(post, pageOptions(post)).trim();
        const built = template.content.firstElementChild;
        const video = videoFor(post.id);
        for (const { name, value } of built.attributes) if (name !== "class") page.setAttribute(name, value);
        page.replaceChildren(...built.childNodes);
        if (video) page.querySelector("[data-fy-media]").append(video);
        rendered.add(page);
        onFilled(page, post);
        return page;
    }

    function fillNear(index, before = 1, after = 2) {
        for (let at = index - Math.min(radius, before); at <= index + Math.min(radius, after); at++) if (posts[at]) fill(posts[at]);
    }

    /** The list changed (new page, a removal): keep the live nodes, never rebuild. */
    function setPosts(next, { end = endState } = {}) {
        if (lifetime.signal.aborted) return;
        const activeId = posts[activeIndex]?.id;
        posts = next.slice();
        const keep = new Set(posts.map((post) => post.id));
        for (const [id, page] of pages) {
            if (keep.has(id)) continue;
            observer.unobserve(page);
            retire(page);
            page.remove();
            pages.delete(id);
        }
        const cards = posts.length && feedCards ? feedCards() : null;
        for (const [kind, card] of cardNodes) {
            if (cards?.has(kind)) continue;
            observer.unobserve(card);
            card.remove();
            cardNodes.delete(kind);
        }
        let cursor = root.firstElementChild;
        function place(node) {
            if (node !== cursor) root.insertBefore(node, cursor);
            cursor = node.nextElementSibling;
        }
        for (const post of posts) {
            if (cards?.size) for (const [kind, id] of cards) {
                if (id !== post.id) continue;
                let card = cardNodes.get(kind);
                if (!card) {
                    const template = document.createElement("template");
                    template.innerHTML = feedCardMarkup(kind);
                    card = template.content.firstElementChild;
                    card.querySelector("[data-fy-continue]").addEventListener("click", () => {
                        root.focus({ preventScroll: true });
                        scrollAdjacent(1);
                    });
                    cardNodes.set(kind, card);
                    observer.observe(card);
                }
                place(card);
            }
            place(pageFor(post));
        }
        renderEnd(end);
        const anchor = activeCard ? cards?.get(activeCard.dataset.fyCard) : activeId;
        const newIndex = anchor ? posts.findIndex((post) => post.id === anchor) : -1;
        if (!posts.length) {
            activeIndex = -1;
            activeCard = null;
            resumeAt = null;
            stopLoading();
            return;
        }
        if (newIndex >= 0) activeIndex = newIndex;
        // If a post was removed, the next page occupies its snap position.
        // Resolve against this snapshot, without a delayed activation after reset.
        else {
            const index = Math.min(Math.max(activeIndex, 0), posts.length);
            // A first page of replays or a new page under the old end can
            // start with a card. Don't briefly play or measure its anchor.
            const before = pages.get(posts[index]?.id)?.previousElementSibling;
            activate(index, before?.hasAttribute("data-fy-card") ? before : null);
        }
        if (!live()) return;
        fillNear(Math.max(0, activeIndex), 1, 2);
        loadImages();
        // The neighbours load once the current clip can play on (loadNeighbours).
        scheduleSettle();
    }

    function renderEnd(end) {
        endState = end;
        const existing = root.querySelector("[data-fy-end]");
        if (!end) { if (existing) { observer.unobserve(existing); existing.remove(); } return; }
        const template = document.createElement("template");
        template.innerHTML = endPageMarkup(end).trim();
        const page = template.content.firstElementChild;
        if (existing) { observer.unobserve(existing); existing.replaceWith(page); } else root.append(page);
        observer.observe(page);
    }

    function activate(index, card = null) {
        if (lifetime.signal.aborted) return;
        const previous = activeIndex;
        const prior = activePost();
        activeIndex = index;
        activeCard = card;
        const post = activePost();
        if (!live()) return;
        leaving = prior?.id;
        if (previous >= 0 && index !== previous) heading = index > previous ? 1 : -1;
        quick = previous >= 0 && index !== previous && performance.now() - arrivedAt < QUICK_MS;
        flicks = quick ? flicks + 1 : 0;
        arrivedAt = performance.now();
        clearTimeout(nextTimer);
        waitToLand(false);
        clearTimeout(flickTimer);
        // Start the current video at once (it is usually loaded already).
        // The ones beside it follow once it is under way, and everything
        // else, pages included, when the swipe settles.
        for (const [video, postId] of assigned) {
            if (postId !== post?.id) pauseVideo(video);
        }
        if (post) fill(post);
        const video = post && videoFor(post.id);
        if (video) playVideo(video);
        // Flicked past, most likely: wait and see. The pages to come still get their posters.
        if (flicks > 1 && !video) waitToLand(true);
        else if (!video?.readyState) land();
        if (quick) flickTimer = setTimeout(() => { if (live()) { fillNear(activeIndex, heading < 0 ? 2 : 0, heading < 0 ? 0 : 2); loadImages(); } }, 0);
        // An instant jump can deliver scrollend before IntersectionObserver.
        // The old page settled, but the new one still has unloaded images.
        scheduleSettle();
        onActive({ post, index, previous: prior, previousIndex: previous });
    }

    /** The post on screen gets its clip, if it isn't loaded, and its poster or photos until then. */
    function land() {
        const post = activePost();
        if (!live() || !post) return;
        const video = isVideoPost(post) && !videoFor(post.id) && attach(post, takeFreeVideo());
        if (video) playVideo(video);
        loadImages();
    }

    function settle() {
        clearTimeout(settleTimer);
        settleTimer = null;
        if (activeIndex < 0 || !live()) return;
        // Caught by the next swipe: look again once that finger is up.
        if (touching() || (flicks > 1 && performance.now() - arrivedAt < FLICK_MS)) return scheduleSettle();
        leaving = null;
        const post = activePost();
        if (landTimer === null && post && isVideoPost(post) && !videoFor(post.id)) land();
        trim(radius);
        fillNear(activeIndex, radius, radius);
        if (landTimer === null) loadNeighbours();
        loadImages();
        onSettled({ index: activeIndex, post: activePost() });
    }

    /**
     * Free the far videos and load the near ones, in turn: the clip on screen
     * has the link to itself until it can play on, then the next one loads,
     * and the others once that one's opening is here. On a fast link the
     * turns pass at once. Runs once a clip is under way and when its swipe
     * settles, then on the videos' own events while something is still queued.
     */
    function loadNeighbours() {
        if (touching()) { queued = true; return; }
        // Under a feed card the "current" post is the one after it.
        const nextIndex = heading < 0 || !activeCard ? activeIndex + heading : activeIndex;
        const near = (steps) => steps.map((step) => activeIndex + step)
            .filter(index => posts[index] && isVideoPost(posts[index])).map((index) => posts[index].id);
        const wanted = near([0, heading, -heading, ...(quick || heading < 0 ? [2 * heading] : [])]).slice(0, pool.length);
        // Already loaded this near: it stays while its player is not needed.
        const kept = near([-2, -1, 1, 2]);
        const shownId = activePost()?.id;
        const nextId = posts[nextIndex]?.id;
        const hungry = () => {
            const video = shownId && videoFor(shownId);
            return Boolean(video) && isLoading(video) && !canPlayOn(video);
        };
        const nextOpening = () => {
            const video = nextId && videoFor(nextId);
            return Boolean(video) && isLoading(video) && video.readyState < 3;
        };
        // A neighbour that has finished loading costs the link nothing: keep it.
        const alone = hungry();
        for (const [video, postId] of [...assigned]) {
            if (postId === leaving) continue;
            if (!(wanted.includes(postId) || kept.includes(postId)) || (alone && postId !== shownId && isLoading(video))) release(video);
        }
        queued = false;
        for (const postId of wanted) {
            if (videoFor(postId)) continue;
            if (postId !== shownId && (hungry() || (postId !== nextId && nextOpening()))) { queued = true; return; }
            if (assigned.size === pool.length) {
                const [spare] = [...assigned].find(([, id]) => !wanted.includes(id) && id !== leaving && id !== shownId) || [];
                if (!spare) return;
                release(spare);
            }
            attach(posts.find((post) => post.id === postId), takeFreeVideo(postId));
        }
    }

    /**
     * The clip on screen stopped (or never started) with nothing left to play:
     * this link can't carry 720p. Clips loaded from now on are 480p; the one on
     * screen keeps its file and gets the link back.
     */
    function ranDry(video) {
        if (!live() || video.paused || video.seeking || video.dataset.postId !== activePost()?.id || !isLoading(video) || hasLead(video)) return;
        markSlowLink();
        loadNeighbours();
    }

    function judgeStart(video) {
        const { postId } = video.dataset, from = video.currentTime;
        clearTimeout(startTimer);
        startTimer = setTimeout(() => { if (video.dataset.postId === postId && video.currentTime === from) ranDry(video); }, video.readyState ? SLOW_START_MS : NO_DATA_MS);
    }

    /** Now and then Safari leaves a loaded clip standing where it was told to play. Ask it again. */
    function unstick(video, tries = 2) {
        clearTimeout(stuckTimer);
        if (!isSafari(video)) return;
        const { postId } = video.dataset, from = video.currentTime;
        stuckTimer = setTimeout(() => {
            if (!live() || video.dataset.postId !== postId || postId !== activePost()?.id || video.paused) return;
            if (Math.abs(video.currentTime - from) > 0.02) return;
            // Still loading, or being dragged: not stuck, but look again.
            const stuck = video.readyState >= 3 && !video.seeking;
            if (stuck) { video.pause(); video.play()?.catch?.(() => {}); }
            if (!stuck || tries > 1) unstick(video, tries - stuck);
        }, STUCK_MS);
    }

    function videoFor(postId) {
        for (const [video, id] of assigned) if (id === postId) return video;
        return null;
    }

    /** A free element, else the one farthest from the current post (never the current one). */
    function takeFreeVideo() {
        const free = pool.find((video) => !assigned.has(video));
        if (free) return free;
        let farthest = null, distance = 0;
        for (const [video, postId] of assigned) {
            const index = posts.findIndex((post) => post.id === postId);
            const away = index < 0 ? Infinity : Math.abs(index - activeIndex);
            if (away > distance) { distance = away; farthest = video; }
        }
        release(farthest);
        return farthest;
    }

    function attach(post, video) {
        if (!post || !video) return null;
        const source = pickVideo(post.media?.[0]);
        const page = fill(post);
        if (!source || !page) return null;
        assigned.set(video, post.id);
        video.dataset.postId = post.id;
        video.dataset.rendition = source.rendition;
        video.muted = !soundOn();
        video.__askedAt = performance.now();
        setVideoSource(video, source.url, post.media[0]);
        if (resumeAt?.post === post) {
            restoreTime(video, resumeAt.time);
            resumeAt = null;
        }
        page.querySelector("[data-fy-media]").append(video);
        page.classList.toggle("has-frame", video.readyState >= 2);
        return video;
    }

    function restoreTime(video, time) {
        if (!(time > 0)) return;
        // The pooled element may switch posts before metadata arrives.
        video.__load = new AbortController();
        video.addEventListener("loadedmetadata", () => { video.currentTime = time; }, { once: true, signal: video.__load.signal });
    }

    /** A clip whose player goes to another leaves its last picture as the poster: no black on the way back, and nothing to fetch. */
    function leavePicture(video, page) {
        const poster = page?.querySelector("[data-fy-poster]");
        if (!poster || !rendered.has(page) || video.readyState < 2 || !video.videoWidth) return;
        const still = document.createElement("canvas");
        still.width = Math.min(STILL_WIDTH, video.videoWidth);
        still.height = Math.round(still.width * video.videoHeight / video.videoWidth);
        try { still.getContext("2d").drawImage(video, 0, 0, still.width, still.height); } catch (_) { return; }
        still.className = poster.className;
        still.dataset.fyPoster = "";
        poster.replaceWith(still);
    }

    /** Free a video, its decoder and pending callbacks before reuse. */
    function release(video) {
        if (!video) return;
        onVideoEvent("release", video.dataset.postId, video);
        video.pause();
        if (video.playbackRate !== 1) video.playbackRate = 1;
        video.__load?.abort();
        video.__load = null;
        if (video.__frame != null) video.cancelVideoFrameCallback?.(video.__frame);
        video.__frame = null;
        if (video.__quiet) endQuiet(video);
        video.__priming = null;
        video.__progress?.cancel();
        video.__progress = null;
        const page = pages.get(video.dataset.postId);
        leavePicture(video, page);
        page?.classList.remove("has-frame", "is-playing");
        assigned.delete(video);
        delete video.dataset.postId;
        video.removeAttribute("src");
        video.load();
        video.remove();
    }

    function playVideo(video) {
        if (!live()) return;
        video.__priming = null;
        startQuietly(video);
        const page = pages.get(video.dataset.postId);
        page?.classList.add("is-playing");
        const postId = video.dataset.postId;
        const started = video.play();
        judgeStart(video);
        unstick(video);
        started?.catch?.((error) => {
            if (!live() || video.dataset.postId !== postId || error?.name === "AbortError") return;
            page?.classList.remove("is-playing");
            onVideoEvent("blocked", video.dataset.postId, video, error);
        });
    }

    function pauseVideo(video) {
        if (video.__priming) return primed(video);
        if (!video.paused) video.pause();
        if (video.__quiet) endQuiet(video);
        if (video.playbackRate !== 1) video.playbackRate = 1;
        pages.get(video.dataset.postId)?.classList.remove("is-playing");
    }

    function syncProgress(video) {
        const page = pages.get(video.dataset.postId);
        const bar = page?.querySelector("[data-fy-progress]");
        if (!bar || !Number.isFinite(video.duration) || video.duration <= 0) return;
        if (!video.__progress || video.__progress.effect?.target !== bar) {
            video.__progress?.cancel();
            video.__progress = bar.animate([{ transform: "scaleX(0)" }, { transform: "scaleX(1)" }], {
                duration: video.duration * 1000, iterations: Infinity, easing: "linear",
            });
        }
        video.__progress.currentTime = (video.currentTime * 1000) % (video.duration * 1000);
        video.__progress.playbackRate = video.playbackRate;
        if (video.paused || video.seeking || video.readyState < 3) video.__progress.pause();
        else video.__progress.play();
    }

    /**
     * A clip that shows its own picture needs no poster, and one two swipes
     * away is not next, unless they are flicking. The next clip gets the time clips lately took to open,
     * and half as much again (0.4 s at least), before its poster is fetched
     * instead. 0: now.
     */
    function posterWait(page) {
        const id = page.dataset.fyPage;
        const away = (posts.findIndex((post) => post.id === id) - activeIndex) * heading;
        if (page.classList.contains("has-frame") || away < -1) return Infinity;
        if (away > 1) return (quick || opening >= SLOW_START_MS) && !videoFor(id) ? 0 : Infinity;
        const video = away && opening < SLOW_START_MS && videoFor(id);
        return video ? Math.max(0, video.__askedAt + Math.max(400, opening * 1.5) - performance.now()) : 0;
    }

    function loadImages() {
        clearTimeout(posterTimer);
        if (!live()) return;
        let later = Infinity;
        for (const page of rendered) {
            // Pages kept for the way back have what they need, or were only flicked past.
            if (Math.abs(posts.findIndex((post) => post.id === page.dataset.fyPage) - activeIndex) > radius) continue;
            const wait = page.querySelector("[data-fy-poster][data-src]") ? posterWait(page) : 0;
            later = Math.min(later, wait || Infinity);
            if (wait) continue;
            for (const image of page?.querySelectorAll("img[data-src]") || []) {
                const src = image.dataset.src;
                image.removeAttribute("data-src");
                if (page.dataset.fyPage === activePost()?.id) image.fetchPriority = "high";
                if (src) image.src = src;
            }
        }
        if (later < Infinity) posterTimer = setTimeout(loadImages, later + 1);
    }

    function scrollAdjacent(direction) {
        const here = activeCard || pages.get(activePost()?.id) || root.querySelector("[data-fy-end]");
        const target = direction > 0 ? here?.nextElementSibling : here?.previousElementSibling;
        if (target) root.scrollTo({ top: target.offsetTop, behavior: "smooth" });
    }

    function scrollToIndex(index, { smooth = true } = {}) {
        const target = index >= posts.length ? root.querySelector("[data-fy-end]") : pages.get(posts[index]?.id);
        if (!target) return;
        root.scrollTo({ top: target.offsetTop, behavior: smooth ? "smooth" : "instant" });
    }

    return {
        setPosts,
        renderEnd: (end) => renderEnd(end),
        page: (postId) => pages.get(postId) || null,
        activePost,
        activeIndex: () => activeIndex,
        activeVideo: () => {
            const post = activePost();
            return post ? videoFor(post.id) : null;
        },
        videoFor,
        /** For You is showing again (tab back, sheet closed): play the current video. */
        resume() {
            if (!live() || activeIndex < 0) return;
            const post = activePost();
            if (post) fill(post);
            const video = this.activeVideo() || (post && isVideoPost(post) && attach(post, takeFreeVideo()));
            if (video) playVideo(video);
            loadImages();
            scheduleSettle();
        },
        pause() {
            stopLoading();
            trim(0);
            for (const video of assigned.keys()) pauseVideo(video);
        },
        // A page parked in the back/forward cache can hold a decoder indefinitely.
        suspend() {
            const video = this.activeVideo();
            stopLoading();
            if (video) resumeAt = { post: posts[activeIndex], time: video.currentTime };
            for (const page of rendered) retire(page);
        },
        togglePlay() {
            const video = this.activeVideo();
            if (!video) return null;
            if (video.paused) { playVideo(video); return "playing"; }
            pauseVideo(video);
            return "paused";
        },
        setMuted(muted) {
            for (const video of assigned.keys()) {
                if (video.__quiet) endQuiet(video);
                video.muted = muted;
            }
        },
        /** A video's link changed (a refreshed grant): load the new one. */
        reloadVideo(post, { keepTime = false, restore } = {}) {
            const video = videoFor(post.id);
            if (!video) return;
            const wasActive = activePost()?.id === post.id;
            // A URL renewal during a drag must preserve the pre-drag state,
            // not its paused preview frame.
            const at = restore?.time ?? video.currentTime;
            const wasPlaying = restore?.playing ?? !video.paused;
            release(video);
            // A refreshed URL can arrive while another screen owns playback.
            // Keep the new metadata, but defer fetching the file until resume.
            if (!live()) {
                if (wasActive && keepTime) resumeAt = { post, time: at };
                return;
            }
            const fresh = attach(post, video);
            if (!fresh) return;
            if (keepTime) restoreTime(fresh, at);
            if (wasActive && (wasPlaying || !keepTime)) playVideo(fresh);
        },
        replacePage(post) {
            if (rendered.has(pages.get(post.id))) fill(post, { force: true });
            loadImages();
        },
        scrollToIndex,
        next() { scrollAdjacent(1); },
        previous() { scrollAdjacent(-1); },
        // Set the restored index before resume attaches or measures the old page.
        selectWhileHidden(id) {
            const index = posts.findIndex(post => post.id === id);
            if (index < 0 || live()) return;
            activate(index);
            scrollToIndex(index, { smooth: false });
        },
        destroy() {
            lifetime.abort();
            observer.disconnect();
            stopLoading();
            for (const page of rendered) retire(page);
            resumeAt = null;
            posts = [];
            root.replaceChildren();
            pages.clear();
        },
    };
}
