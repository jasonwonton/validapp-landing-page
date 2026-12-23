// The vertical one-post-at-a-time player (feed and profile list), built to
// stay smooth on a slow phone:
// - CSS scroll-snap does the swipe on the compositor; nothing here runs per
//   scroll frame (an IntersectionObserver says which page is current, and
//   the heavier work waits for the scroll to settle);
// - up to three <video> elements (one on low-memory devices), moved between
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
    root, onActive = () => {}, onSettled = () => {}, onVideoEvent = () => {}, onFilled = () => {}, onUnfilled = () => {}, pageOptions = () => ({}),
    soundOn = () => false, isShown = () => true,
}) {
    const pages = new Map();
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
    const pool = Array.from({ length: constrained ? 1 : POOL_SIZE }, () => createVideo());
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
                if (type === "loadeddata") pages.get(postId)?.classList.add("has-frame");
                if (type === "playing" || type === "ratechange" || type === "seeked") syncProgress(video);
                if (type === "pause" || type === "waiting") video.__progress?.pause();
                if (postId) onVideoEvent(type, postId, video, event);
            });
        }
        return video;
    }

    const observer = new IntersectionObserver((entries) => {
        if (lifetime.signal.aborted) return;
        let candidate = null;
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
    }, { passive: true, signal: lifetime.signal });
    root.addEventListener("scrollend", () => { clearTimeout(settleTimer); settle(); }, { passive: true, signal: lifetime.signal });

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
        const nearby = posts.slice(Math.max(0, activeIndex - distance), activeIndex + distance + 1);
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
        let cursor = root.firstElementChild;
        for (const post of posts) {
            const page = pageFor(post);
            if (page !== cursor) root.insertBefore(page, cursor);
            cursor = page.nextElementSibling;
        }
        renderEnd(end);
        const newIndex = activeId ? posts.findIndex((post) => post.id === activeId) : -1;
        if (!posts.length) {
            activeIndex = -1;
            resumeAt = null;
            clearTimeout(settleTimer);
            return;
        }
        if (newIndex >= 0) activeIndex = newIndex;
        // If a post was removed, the next page occupies its snap position.
        // Resolve against this snapshot, without a delayed activation after reset.
        else activate(Math.min(Math.max(activeIndex, 0), posts.length));
        if (!live()) return;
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
        if (lifetime.signal.aborted) return;
        const previous = activeIndex;
        activeIndex = index;
        const post = posts[index] || null;
        if (!live()) return;
        trim(radius);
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
        if (activeIndex < 0 || !live()) return;
        trim(radius);
        fillNear(activeIndex, radius, radius);
        const wanted = [activeIndex, activeIndex + 1, activeIndex - 1, activeIndex + 2]
            .filter(index => (!constrained || index === activeIndex) && posts[index] && isVideoPost(posts[index]))
            .slice(0, pool.length)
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
        if (!live()) return;
        video.muted = !soundOn();
        const page = pages.get(video.dataset.postId);
        page?.classList.add("is-playing");
        const postId = video.dataset.postId;
        const started = video.play();
        started?.catch?.((error) => {
            if (!live() || video.dataset.postId !== postId || error?.name === "AbortError") return;
            page?.classList.remove("is-playing");
            onVideoEvent("blocked", video.dataset.postId, video, error);
        });
    }

    function pauseVideo(video) {
        if (!video.paused) video.pause();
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

    function loadImages() {
        if (!live()) return;
        for (const page of rendered) {
            for (const image of page?.querySelectorAll("img[data-src]") || []) {
                const src = image.dataset.src;
                image.removeAttribute("data-src");
                if (src) image.src = src;
            }
        }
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
            if (!live() || activeIndex < 0) return;
            const post = posts[activeIndex];
            if (post) fill(post);
            const video = this.activeVideo() || (post && isVideoPost(post) && attach(post, takeFreeVideo()));
            if (video) playVideo(video);
            loadImages();
            clearTimeout(settleTimer);
            settleTimer = setTimeout(settle, SETTLE_IDLE_MS);
        },
        pause() {
            clearTimeout(settleTimer);
            trim(0);
            for (const video of assigned.keys()) pauseVideo(video);
        },
        // A page parked in the back/forward cache can hold a decoder indefinitely.
        suspend() {
            const video = this.activeVideo();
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
        setMuted(muted) { for (const video of assigned.keys()) video.muted = muted; },
        /** A video's link changed (a refreshed grant): load the new one. */
        reloadVideo(post, { keepTime = false, restore } = {}) {
            const video = videoFor(post.id);
            if (!video) return;
            const wasActive = posts[activeIndex]?.id === post.id;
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
        next() { scrollToIndex(Math.min(posts.length, activeIndex + 1)); },
        previous() { scrollToIndex(Math.max(0, activeIndex - 1)); },
        destroy() {
            lifetime.abort();
            observer.disconnect();
            clearTimeout(settleTimer);
            for (const page of rendered) retire(page);
            resumeAt = null;
            posts = [];
            root.replaceChildren();
            pages.clear();
        },
    };
}
