// The vertical one-post-at-a-time player (feed and profile list), built to
// stay smooth on a slow phone:
// - CSS scroll-snap does the swipe on the compositor; nothing here runs per
//   scroll frame (an IntersectionObserver says which page is current, and
//   the heavier work waits for the scroll to settle);
// - three <video> elements in all (current, next, previous), moved between
//   pages only after a swipe settles; the next one is loaded ahead so its
//   first frame is ready, and one more than a page away gives its decoder
//   back (src removed);
// - posters and photos load only within two pages of the current one, and
//   off-screen pages skip rendering (content-visibility, in styles.css);
// - the progress line is a compositor animation synced to the video, never
//   a per-frame style write.

import { isVideoPost } from "./model.js";
import { postPageMarkup, endPageMarkup } from "./view.js";
import { pickVideo } from "./contract.js";

const POOL_SIZE = 3;
const IMAGE_WINDOW = 2;
const SETTLE_IDLE_MS = 140;

export function createPager({
    root, onActive = () => {}, onSettled = () => {}, onVideoEvent = () => {}, onFilled = () => {}, pageOptions = () => ({}),
    soundOn = () => false, isShown = () => true,
}) {
    const pages = new Map();
    let posts = [];
    let activeIndex = -1;
    let endState = null;
    let settleTimer = null;
    const pool = Array.from({ length: POOL_SIZE }, () => createVideo());
    const assigned = new Map();
    let candidate = null;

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
        for (const type of ["playing", "waiting", "pause", "error", "loadeddata", "seeked", "stalled"]) {
            video.addEventListener(type, (event) => {
                const postId = video.dataset.postId;
                if (type === "loadeddata") pages.get(postId)?.classList.add("has-frame");
                if (type === "playing") syncProgress(video);
                if (type === "pause" || type === "waiting") video.__progress?.pause();
                if (postId) onVideoEvent(type, postId, video, event);
            });
        }
        return video;
    }

    const observer = new IntersectionObserver((entries) => {
        for (const entry of entries) {
            if (!entry.isIntersecting || entry.intersectionRatio < 0.6) continue;
            const index = posts.findIndex((post) => post.id === entry.target.dataset.fyPage);
            if (index >= 0) candidate = index;
            else if (entry.target.dataset.fyEnd !== undefined) candidate = posts.length;
        }
        if (candidate !== null && candidate !== activeIndex) activate(candidate);
    }, { root, threshold: [0.6] });

    root.addEventListener("scroll", () => {
        clearTimeout(settleTimer);
        settleTimer = setTimeout(settle, SETTLE_IDLE_MS);
    }, { passive: true });
    if ("onscrollend" in root) root.addEventListener("scrollend", () => { clearTimeout(settleTimer); settle(); }, { passive: true });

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

    function fill(post, { force = false } = {}) {
        const page = pages.get(post.id);
        if (!page || (page.__filled && !force)) return page;
        const template = document.createElement("template");
        template.innerHTML = postPageMarkup(post, pageOptions(post)).trim();
        const built = template.content.firstElementChild;
        const video = videoFor(post.id);
        for (const { name, value } of built.attributes) if (name !== "class") page.setAttribute(name, value);
        page.replaceChildren(...built.childNodes);
        if (video) page.querySelector("[data-fy-media]").append(video);
        page.__filled = true;
        onFilled(page, post);
        return page;
    }

    function fillNear(index, before = 1, after = 2) {
        for (let at = index - before; at <= index + after; at++) if (posts[at]) fill(posts[at]);
    }

    /** The list changed (new page, a removal): keep the live nodes, never rebuild. */
    function setPosts(next, { end = endState } = {}) {
        const activeId = posts[activeIndex]?.id;
        posts = next.slice();
        const keep = new Set(posts.map((post) => post.id));
        for (const [id, page] of pages) {
            if (keep.has(id)) continue;
            observer.unobserve(page);
            for (const video of page.querySelectorAll("video")) release(video);
            page.remove();
            pages.delete(id);
        }
        let cursor = root.firstElementChild;
        for (const post of posts) {
            const page = pageFor(post);
            if (page !== cursor) root.insertBefore(page, cursor);
            cursor = page.nextElementSibling;
        }
        renderEnd(end);
        const newIndex = activeId ? posts.findIndex((post) => post.id === activeId) : -1;
        if (newIndex >= 0) activeIndex = newIndex;
        else if (activeIndex >= 0) {
            // The current post left (Not interested, a block): the page that
            // slid into its place is current now.
            const index = Math.min(activeIndex, posts.length);
            activeIndex = -1;
            requestAnimationFrame(() => activate(index));
        }
        if (activeIndex < 0 && posts.length && candidate === null) activate(0);
        fillNear(Math.max(0, activeIndex), 1, 2);
        loadImages();
        // Load the neighbours once the first frame has had its turn.
        clearTimeout(settleTimer);
        settleTimer = setTimeout(settle, SETTLE_IDLE_MS);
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

    function activate(index) {
        const previous = activeIndex;
        activeIndex = index;
        candidate = index;
        const post = posts[index] || null;
        fillNear(index, 0, 1);
        // Start the current video at once (it is usually loaded already);
        // everything else waits for the swipe to settle.
        for (const [video, postId] of assigned) {
            if (postId !== post?.id) pauseVideo(video);
        }
        if (post && isVideoPost(post)) {
            const video = videoFor(post.id) || attach(post, takeFreeVideo(post.id));
            if (video) playVideo(video);
        }
        onActive({ post, index, previous: posts[previous] || null, previousIndex: previous });
    }

    function settle() {
        if (activeIndex < 0) return;
        fillNear(activeIndex, 2, 2);
        const wanted = [activeIndex, activeIndex + 1, activeIndex - 1, activeIndex + 2]
            .filter((index) => posts[index] && isVideoPost(posts[index]))
            .slice(0, POOL_SIZE)
            .map((index) => posts[index].id);
        for (const [video, postId] of [...assigned]) if (!wanted.includes(postId)) release(video);
        for (const postId of wanted) if (!videoFor(postId)) attach(posts.find((post) => post.id === postId), takeFreeVideo(postId));
        loadImages();
        onSettled({ index: activeIndex, post: posts[activeIndex] || null });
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
        if (video.getAttribute("src") !== source.url) video.src = source.url;
        page.querySelector("[data-fy-media]").append(video);
        page.classList.toggle("has-frame", video.readyState >= 2);
        return video;
    }

    /** Frees a video and its decoder (a page more than one away). */
    function release(video) {
        if (!video) return;
        video.pause();
        video.__progress?.cancel();
        video.__progress = null;
        const page = pages.get(video.dataset.postId);
        page?.classList.remove("has-frame", "is-playing");
        assigned.delete(video);
        delete video.dataset.postId;
        video.removeAttribute("src");
        video.load();
        video.remove();
    }

    function playVideo(video) {
        if (!isShown()) return;
        video.muted = !soundOn();
        const page = pages.get(video.dataset.postId);
        page?.classList.add("is-playing");
        const started = video.play();
        started?.catch?.((error) => {
            if (error?.name === "AbortError") return;
            page?.classList.remove("is-playing");
            onVideoEvent("blocked", video.dataset.postId, video, error);
        });
    }

    function pauseVideo(video) {
        if (!video.paused) video.pause();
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
        video.__progress.play();
    }

    function loadImages() {
        posts.forEach((post, index) => {
            if (Math.abs(index - Math.max(0, activeIndex)) > IMAGE_WINDOW) return;
            const page = pages.get(post.id);
            for (const image of page?.querySelectorAll("img[data-src]") || []) {
                const src = image.dataset.src;
                image.removeAttribute("data-src");
                if (src) image.src = src;
            }
        });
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
        activePost: () => posts[activeIndex] || null,
        activeIndex: () => activeIndex,
        activeVideo: () => {
            const post = posts[activeIndex];
            return post ? videoFor(post.id) : null;
        },
        videoFor,
        /** For You is showing again (tab back, sheet closed): play the current video. */
        resume() {
            const video = this.activeVideo();
            if (video) playVideo(video);
        },
        pause() { for (const video of assigned.keys()) pauseVideo(video); },
        togglePlay() {
            const video = this.activeVideo();
            if (!video) return null;
            if (video.paused) { playVideo(video); return "playing"; }
            pauseVideo(video);
            return "paused";
        },
        setMuted(muted) { for (const video of assigned.keys()) video.muted = muted; },
        /** A video's link changed (a refreshed grant): load the new one. */
        reloadVideo(post, { keepTime = false } = {}) {
            const video = videoFor(post.id);
            if (!video) return;
            const wasActive = posts[activeIndex]?.id === post.id;
            const at = video.currentTime;
            const wasPlaying = !video.paused;
            release(video);
            const fresh = attach(post, video);
            if (!fresh) return;
            if (keepTime && at > 0) fresh.addEventListener("loadedmetadata", () => { fresh.currentTime = at; }, { once: true });
            if (wasActive && (wasPlaying || !keepTime)) playVideo(fresh);
        },
        replacePage(post) {
            if (pages.get(post.id)?.__filled) fill(post, { force: true });
            loadImages();
        },
        scrollToIndex,
        next() { scrollToIndex(Math.min(posts.length, activeIndex + 1)); },
        previous() { scrollToIndex(Math.max(0, activeIndex - 1)); },
        destroy() {
            observer.disconnect();
            for (const video of [...assigned.keys()]) release(video);
            root.replaceChildren();
            pages.clear();
        },
    };
}
