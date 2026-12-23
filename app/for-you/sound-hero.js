// SoundHeroPlayback.swift. The picture is always silent. Only the fresh
// audio returned for this viewer can be heard, at the video's chosen cut.
import { isWebOff, linkExpiry, needsMediaKey, pickVideo, setVideoSource } from "./contract.js";
import { isAltOwner, isVideoPost } from "./model.js";

export function soundDuration(ms) {
    if (!Number.isFinite(ms) || ms <= 0) return "";
    const seconds = Math.max(1, Math.floor(ms / 1000));
    return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

// Like ForYouPost.canKeepOffline, this player has no permission to follow
// a reply's separate grant. Never fill a missing post from a stale feed URL.
function eligible(post, detail, denies) {
    if (post?.kind !== "video" || !isVideoPost(post) || !post.owner?.user_id || denies(post) || post.requires_online_access
        || post.reply_to || post.reply_to_comment || post.reply_access_expires_at != null) return false;
    const sound = post.sound?.id || post.sound_id;
    if (sound ? sound !== detail.id : post.id !== detail.origin_post_id) return false;
    const url = pickVideo(post.media[0])?.url;
    const expiry = linkExpiry(url);
    return Boolean(url && (!expiry || expiry > Date.now())
        && (!needsMediaKey({ media: post.media }) || expiry));
}

// The sound grid is already authorized and newest first. If its first page
// doesn't include the chosen video, check just that post before falling back.
export async function soundVideo({ posts, detail, from, api, signal, playable, denies, current }) {
    const allowed = post => eligible(post, detail, denies);
    const tapped = allowed(from) ? from : null;
    const wanted = tapped?.id || detail.origin_post_id;
    if (wanted && !posts.some(post => post.id === wanted)) {
        try {
            const fresh = isAltOwner(tapped)
                ? (await api.refreshPosts([wanted], { signal })).posts.find(post => post.id === wanted)
                : await api.post(wanted, { signal });
            if (!current()) return;
            if (fresh?.id === wanted && allowed(fresh) && (await playable({ posts: [fresh] }, signal))(fresh)) return fresh;
        } catch (error) {
            if (isWebOff(error)) throw error;
        }
    }
    const candidates = posts.filter(allowed);
    return candidates.find(post => post.id === tapped?.id)
        || candidates.find(post => post.id === detail.origin_post_id) || candidates[0];
}

export function createSoundHero({ button, detail, signal, current, denies, stopPreview }) {
    let post, video, audio, expiry, listeners;
    let covered = false, ready = false, position = 0;
    const visible = () => current() && !covered && !document.hidden;
    const artwork = button.querySelector(".fy-sound-artwork");
    const badge = button.querySelector(".fy-sound-original");

    function release() {
        clearTimeout(expiry);
        listeners?.abort();
        if (!video) return;
        video.pause();
        video.removeAttribute("src");
        video.load();
        video.remove();
        video = null;
        badge.hidden = true;
        artwork.hidden = false;
    }

    function fallback() {
        stopPreview();
        release();
        post = null;
        position = 0;
    }

    function pause() {
        if (!audio) return;
        position = video ? video.currentTime : audio.currentTime;
        video?.pause();
        audio = null;
    }

    function suspend() {
        stopPreview();
        release();
        position = 0;
    }

    function sync() {
        if (!audio || !video || !visible() || video.paused || video.seeking || video.readyState < 2) return;
        const cut = post.sound?.id === detail.id ? Number(post.sound.start_ms) / 1000 : 0;
        const track = audio;
        const at = (cut > 0 ? cut : 0) + video.currentTime;
        // A seek can dispatch both seeked and playing. One start per lap.
        if (at >= track.duration || !track.paused) return;
        track.currentTime = at;
        track.play().catch(error => {
            if (audio === track && error.name !== "AbortError") stopPreview();
        });
    }

    function playVideo() {
        const clip = video;
        clip.play().catch(error => {
            if (clip === video && error.name !== "AbortError") fallback();
        });
    }

    function show() {
        if (!ready || !visible() || !post || video) return;
        if (!eligible(post, detail, denies)) return fallback();
        const media = post.media[0];
        const { url } = pickVideo(media);
        const expires = linkExpiry(url);
        if (expires) expiry = setTimeout(fallback, Math.min(2147483647, Math.max(0, expires - Date.now())));
        const clip = video = document.createElement("video");
        listeners = new AbortController();
        const options = { signal: listeners.signal };
        clip.muted = clip.defaultMuted = clip.loop = clip.playsInline = true;
        clip.disablePictureInPicture = clip.disableRemotePlayback = true;
        clip.setAttribute("aria-hidden", "true");
        clip.addEventListener("error", fallback, options);
        clip.addEventListener("playing", sync, options);
        clip.addEventListener("seeked", sync, options);
        for (const event of ["waiting", "seeking", "pause"]) {
            clip.addEventListener(event, () => audio?.pause(), options);
        }
        button.prepend(clip);
        artwork.hidden = true;
        badge.hidden = post.id !== detail.origin_post_id;
        setVideoSource(clip, url, media);
        playVideo();
    }

    function visibility() { if (document.hidden) suspend(); else show(); }
    document.addEventListener("visibilitychange", visibility, { signal });
    window.addEventListener("pagehide", suspend, { signal });
    window.addEventListener("pageshow", show, { signal });
    signal.addEventListener("abort", suspend, { once: true });

    return {
        // Where Use this sound starts: the part this video plays.
        startSeconds: () => post?.sound?.id === detail.id ? Math.max(0, Number(post.sound.start_ms) || 0) / 1000 : 0,
        load(next) {
            post = next;
            ready = true;
            button.disabled = detail.status !== "live" || !detail.audio_url;
            show();
        },
        dropOrigin(id) {
            if (post?.id !== id) return;
            release();
            post = null;
            position = 0;
        },
        recheck() { if (post && !eligible(post, detail, denies)) fallback(); },
        async cover(open) {
            covered = true;
            suspend();
            try { await open(); }
            finally { covered = false; show(); }
        },
        pause,
        async play(track) {
            if (!visible()) return stopPreview();
            audio = track;
            if (!video) {
                track.loop = true;
                track.currentTime = position;
                await track.play();
                return;
            }
            video.currentTime = position;
            playVideo();
            sync();
        },
    };
}
