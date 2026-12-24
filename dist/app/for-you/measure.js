// What one showing of a For You post reports, measured the way the iPhone
// measures it (six7 ios Models/ForYouPlaybackMeasurement.swift,
// ForYouExposureSignals.swift, ForYouViewEngagement.swift). Pure: every
// method takes the time, so tests drive it with a fake clock.
//
// Honest by construction: watch time only grows from the video element's
// own progress while it is playing, on screen and the tab visible, in steps
// of at most 2 s of wall time; seeks, pauses, buffering, background time and
// the wait for the first frame never count.

const MAX_COUNT = 1_000;
const MAX_MS = 600_000;
const MAX_STALL_MS = 600_000;
const MAX_FIRST_FRAME_MS = 60_000;
export const CHECKPOINT_MS = 5_000;
export const PHOTO_TICK_MS = 250;
const add = (value, amount = 1, cap = MAX_COUNT) => Math.min(cap, value + Math.max(0, amount));

/** ForYouSkipRun / reward_spec: a quick skip is a first pass under min(2 s, 20% of the length). */
export function isQuickSkip({ firstPassMs, durationMs = 0, photos = 0 }) {
    const length = photos > 0 ? photos * 3_000 : durationMs;
    return firstPassMs < Math.min(2_000, length / 5);
}

/** One video element's progress (ForYouPlaybackMeasurement.advance). Times in seconds. */
export class VideoMeasure {
    constructor() {
        this.watchedMs = 0;
        this.firstPassMs = 0;
        this.loops = 0;
        this.watched = 0;
        this.intervals = [];
        this.lastPosition = null;
        this.lastHost = null;
        this.wasEligible = false;
    }

    advance({ position, host, duration, playing, visible, rate = 1 }) {
        if (![position, host, duration].every(Number.isFinite) || duration <= 0) return;
        const eligible = playing && visible && rate > 0;
        const previous = this.lastPosition, previousHost = this.lastHost, wasEligible = this.wasEligible;
        this.lastPosition = position;
        this.lastHost = host;
        this.wasEligible = eligible;
        if (!eligible || !wasEligible || previous === null || previousHost === null) return;
        const wall = host - previousHost, delta = position - previous;
        if (!(wall > 0 && wall <= 2 && delta > 0 && delta <= wall * Math.min(2, rate) + 0.10)) return;
        this.watched += Math.min(delta, wall * Math.min(2, rate));
        const low = Math.min(duration, Math.max(0, previous)), high = Math.min(duration, Math.max(0, position));
        if (low < high) {
            this.intervals.push([low, high]);
            this.intervals.sort((a, b) => a[0] - b[0]);
            const merged = [];
            for (const next of this.intervals) {
                const last = merged[merged.length - 1];
                if (last && next[0] <= last[1] + 0.001) last[1] = Math.max(last[1], next[1]);
                else merged.push([...next]);
            }
            this.intervals = merged.slice(0, 128);
        }
        this.watchedMs = Math.round(this.watched * 1000);
        const covered = this.intervals.reduce((total, [a, b]) => total + b - a, 0);
        this.firstPassMs = Math.min(this.watchedMs, Math.round(duration * 1000), Math.round(covered * 1000));
    }

    /** The video started over: not playback until a fresh sample. */
    loop() {
        this.loops += 1;
        this.discontinuity();
    }

    discontinuity() {
        this.lastPosition = null;
        this.lastHost = null;
        this.wasEligible = false;
    }
}

/**
 * One showing (one impression token) of a recommended post: its watch time,
 * sound, load and engagement, and the `playback` events they make
 * (ForYouWatchSession).
 */
export class WatchSession {
    constructor(post, { photos = 0, visit = null } = {}) {
        this.post = post;
        this.token = post?.recommendation?.token || null;
        this.photoCount = photos;
        this.visit = visit;
        this.watchedMs = 0;
        this.firstPassMs = 0;
        this.photoDepth = 0;
        this.sequence = 0;
        this.ended = false;
        this.lastSentMs = 0;
        this.sentSignature = null;
        this.photos = new Map();
        this.videoSeen = 0;
        this.videoFirstPass = 0;
        this.loopsSeen = 0;
        this.signals = { soundOn: null, unmutes: 0, mutes: 0, firstFrameMs: null, stalls: 0, stallMs: 0, rendition: photos ? "photo" : null };
        this.shownAt = null;
        this.mutedSeen = null;
        this.stalledSince = null;
        this.engagement = {
            commentOpens: 0, commentMs: 0, captionOpens: 0, soundOpens: 0, tagTaps: 0, mentionTaps: 0,
            pauses: 0, pauseMs: 0, scrubs: 0, photoSwipes: 0, photoBackSwipes: 0, zooms: 0, loops: 0, returns: 0, returnMs: 0,
        };
        this.commentsSince = null;
        this.pausedSince = null;
        this.photoIndex = null;
        this.away = false;
        this.shownOnce = false;
        this.watchedAtReturn = null;
        this.leftApp = false;
    }

    /** On screen (again) and asked to play or show. */
    shown(now) {
        this.ended = false;
        this.leftApp = false;
        if (this.signals.firstFrameMs === null) this.shownAt = now;
        this.mutedSeen = null;
        if (this.away) {
            this.engagement.returns = add(this.engagement.returns);
            if (this.watchedAtReturn === null) this.watchedAtReturn = this.watchedMs;
        }
        this.away = false;
        this.shownOnce = true;
        if (this.photoCount) {
            this.signals.rendition = "photo";
            this.signals.soundOn = Boolean(this.post?.sound);
        }
    }

    /** Off screen (`pagedAway`: the viewer swiped to another post). */
    end(now, { pagedAway = false, leftApp = false } = {}) {
        this.ended = true;
        this.shownAt = null;
        this.stallEnded(now);
        this.paused(false, now);
        if (this.commentsSince !== null) {
            this.engagement.commentMs = add(this.engagement.commentMs, now - this.commentsSince, MAX_MS);
            this.commentsSince = now;
        }
        if (pagedAway && this.shownOnce) this.away = true;
        if (leftApp) this.leftApp = true;
    }

    firstFrame(now) {
        if (this.signals.firstFrameMs !== null || this.shownAt === null) return;
        this.signals.firstFrameMs = Math.min(MAX_FIRST_FRAME_MS, Math.max(0, Math.round(now - this.shownAt)));
        this.shownAt = null;
    }

    /** The video element's measure (absolute per showing) and its sound. */
    video(measure, { rendition = null, muted = true, hasAudio = null } = {}) {
        this.watchedMs += Math.max(0, measure.watchedMs - this.videoSeen);
        this.videoSeen = Math.max(this.videoSeen, measure.watchedMs);
        this.firstPassMs = Math.max(this.firstPassMs, measure.firstPassMs);
        if (measure.loops > this.loopsSeen) {
            this.engagement.loops = Math.min(MAX_COUNT, this.engagement.loops + measure.loops - this.loopsSeen);
            this.loopsSeen = measure.loops;
        }
        if (rendition) this.signals.rendition = rendition;
        this.sound({ muted, hasAudio });
    }

    sound({ muted, hasAudio = null }) {
        if (muted) this.signals.soundOn = false;
        else if (hasAudio !== null) this.signals.soundOn = hasAudio;
        else this.signals.soundOn = true;
        if (this.mutedSeen !== null && this.mutedSeen !== muted) {
            if (muted) this.signals.mutes = add(this.signals.mutes);
            else this.signals.unmutes = add(this.signals.unmutes);
        }
        this.mutedSeen = muted;
    }

    /** A rebuffer once the first frame is up (a wait before it is startup). */
    stallStarted(now) {
        if (this.signals.firstFrameMs === null || this.stalledSince !== null) return;
        this.signals.stalls = add(this.signals.stalls);
        this.stalledSince = now;
    }

    stallEnded(now) {
        if (this.stalledSince === null) return;
        this.signals.stallMs = add(this.signals.stallMs, now - this.stalledSince, MAX_STALL_MS);
        this.stalledSince = null;
    }

    /** A photo on screen and loaded for `ms` more (a 250 ms tick). */
    dwell(ms, index, now) {
        if (!(ms > 0 && ms <= 1000) || index < 0 || index >= this.photoCount) return false;
        if (this.signals.firstFrameMs === null && this.shownAt !== null) this.firstFrame(now - ms);
        this.watchedMs += Math.round(ms);
        this.photos.set(index, (this.photos.get(index) || 0) + ms);
        this.photoDepth = [...this.photos.values()].filter((value) => value >= 500).length;
        const firstPass = [...this.photos.values()].reduce((total, value) => total + Math.min(3000, value), 0);
        this.firstPassMs = Math.min(this.watchedMs, Math.round(firstPass));
        return true;
    }

    photoShown(index) {
        const from = this.photoIndex ?? 0;
        this.photoIndex = index;
        if (from === index) return;
        this.engagement.photoSwipes = add(this.engagement.photoSwipes);
        if (index < from) this.engagement.photoBackSwipes = add(this.engagement.photoBackSwipes);
    }

    paused(isPaused, now) {
        if (isPaused) {
            if (this.pausedSince !== null) return;
            this.engagement.pauses = add(this.engagement.pauses);
            this.pausedSince = now;
        } else if (this.pausedSince !== null) {
            this.engagement.pauseMs = add(this.engagement.pauseMs, now - this.pausedSince, MAX_MS);
            this.pausedSince = null;
        }
    }

    commentsOpened(now) {
        if (this.commentsSince !== null) return;
        this.engagement.commentOpens = add(this.engagement.commentOpens);
        this.commentsSince = now;
    }

    commentsClosed(now) {
        if (this.commentsSince === null) return;
        this.engagement.commentMs = add(this.engagement.commentMs, now - this.commentsSince, MAX_MS);
        this.commentsSince = null;
    }

    zoomed() { this.engagement.zooms = add(this.engagement.zooms); }
    scrubbed() { this.engagement.scrubs = add(this.engagement.scrubs); }
    captionOpened() { this.engagement.captionOpens = add(this.engagement.captionOpens); }
    tagTapped() { this.engagement.tagTaps = add(this.engagement.tagTaps); }
    mentionTapped() { this.engagement.mentionTaps = add(this.engagement.mentionTaps); }

    engagementAt(now) {
        const out = { ...this.engagement };
        if (now !== null && this.commentsSince !== null) out.commentMs = add(out.commentMs, now - this.commentsSince, MAX_MS);
        if (now !== null && this.pausedSince !== null) out.pauseMs = add(out.pauseMs, now - this.pausedSince, MAX_MS);
        if (this.watchedAtReturn !== null) out.returnMs = Math.min(MAX_MS, Math.max(0, this.watchedMs - this.watchedAtReturn));
        return out;
    }

    signature() {
        return JSON.stringify([this.signals, this.engagementAt(null)]);
    }

    /** 5 s more watched, or (ended) anything new since the last event. */
    get checkpointDue() {
        if (!this.ended) return this.watchedMs - this.lastSentMs >= CHECKPOINT_MS;
        return this.watchedMs > this.lastSentMs || this.signature() !== this.sentSignature;
    }

    photoDwell() {
        if (!this.photoCount || !this.photos.size) return null;
        const values = [...this.photos.values()];
        const total = values.reduce((sum, value) => sum + value, 0);
        return { mean: Math.round(Math.min(MAX_MS, total / values.length)), max: Math.round(Math.min(MAX_MS, Math.max(...values))) };
    }

    /** The next event of this showing (`playback`, or an intent like `like`). */
    event(type, now, { wallClock = Date.now() } = {}) {
        this.sequence += 1;
        this.lastSentMs = this.watchedMs;
        const event = {
            post_id: this.post.id, type, impression_token: this.token, sequence: this.sequence,
            watch_ms: this.watchedMs, first_pass_ms: this.firstPassMs, ended: this.ended, photo_depth: this.photoDepth,
        };
        if (type !== "playback") return event;
        event.playback_at = Math.floor(wallClock / 1000);
        const s = this.signals;
        if (s.soundOn !== null) event.sound_on = s.soundOn;
        event.unmutes = s.unmutes;
        event.mutes = s.mutes;
        if (s.firstFrameMs !== null) event.first_frame_ms = s.firstFrameMs;
        event.stalls = s.stalls;
        event.stall_ms = s.stallMs + (this.stalledSince !== null ? Math.max(0, Math.round(now - this.stalledSince)) : 0);
        if (s.rendition) event.rendition = s.rendition;
        const e = this.engagementAt(now);
        Object.assign(event, {
            comment_opens: e.commentOpens, comment_ms: e.commentMs, caption_opens: e.captionOpens, sound_opens: e.soundOpens,
            tag_taps: e.tagTaps, mention_taps: e.mentionTaps, pauses: e.pauses, pause_ms: e.pauseMs, scrubs: e.scrubs,
            photo_swipes: e.photoSwipes, photo_back_swipes: e.photoBackSwipes, zooms: e.zooms, loops: e.loops,
            returns: e.returns, return_ms: e.returnMs,
        });
        const photos = this.photoDwell();
        if (photos) { event.photo_mean_ms = photos.mean; event.photo_max_ms = photos.max; }
        if (this.visit) { event.visit_position = this.visit.position; event.visit_entry = this.visit.entry; }
        if (this.ended && this.leftApp) event.left_app = true;
        this.sentSignature = this.signature();
        return event;
    }
}

/**
 * The visit a post was first shown in (ForYouVisits): a visit begins when For
 * You plays after a 2-minute gap, or for the first time; each post first shown
 * in it takes the next place. `entry` is the contract's word (`feed`, `other`).
 */
export class Visits {
    constructor({ gapMs = 120_000 } = {}) {
        this.gapMs = gapMs;
        this.current = null;
        this.stoppedAt = null;
        this.places = new Map();
    }

    /** For You started playing; returns true when that began a new visit. */
    playing(now, entry) {
        const fresh = !this.current || (this.stoppedAt !== null && now - this.stoppedAt >= this.gapMs);
        this.stoppedAt = null;
        if (fresh) {
            this.current = { entry, next: 1, id: (this.current?.id || 0) + 1 };
            this.places.clear();
        }
        return fresh;
    }

    stopped(now) { if (this.stoppedAt === null) this.stoppedAt = now; }

    place(postId) {
        if (!this.current) return null;
        if (!this.places.has(postId)) this.places.set(postId, { position: this.current.next++, entry: this.current.entry });
        return this.places.get(postId);
    }
}

/** Time on a profile opened from a post (ForYouProfileDwellClock). */
export class ProfileDwell {
    constructor(now) {
        this.since = now;
        this.place = "profile";
        this.active = true;
        this.profileMs = 0;
        this.postMs = 0;
        this.postsOpened = 0;
        this.rowsSeen = 0;
    }

    settle(now) {
        const elapsed = Math.max(0, now - this.since);
        this.since = Math.max(this.since, now);
        if (!this.active) return;
        if (this.place === "profile") this.profileMs += elapsed;
        else if (this.place === "postViewer") this.postMs += elapsed;
    }

    move(place, now) { this.settle(now); this.place = place; }
    setActive(active, now) { this.settle(now); this.active = active; }
    openedPost() { this.postsOpened = Math.min(100, this.postsOpened + 1); }
    sawTile(index) { if (index >= 0) this.rowsSeen = Math.min(1000, Math.max(this.rowsSeen, Math.floor(index / 3) + 1)); }

    values(now) {
        this.settle(now);
        const ms = (value) => Math.min(MAX_MS, Math.max(0, Math.round(value)));
        return { profile_ms: ms(this.profileMs), profile_post_ms: ms(this.postMs), profile_posts_opened: this.postsOpened, profile_rows_seen: this.rowsSeen };
    }
}
