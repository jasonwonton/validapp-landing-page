// Sounds on a For You post, without a page (six7 ios Models/ForYouSound.swift,
// Models/SoundPick.swift, ViewModels/Feed/SoundPickerModel.swift,
// ForYouAutoSound.swift, Services/CameraFilters/VideoSoundOverlay.swift):
// the picker's shelves and where a pick came from, the part of a sound that
// plays, the random sound for a silent post, and what the post sends.

import { countShort } from "./post-model.js";
import { clock } from "./post-editor-model.js";

const clamp = (value, low, high) => Math.min(high, Math.max(low, value));

export const soundName = (title) => String(title || "").trim() || "original sound";
/** SoundText.line: "Late bus · @maya". */
export const soundLine = ({ title, owner_username: owner }) => (owner ? `${soundName(title)} · @${owner}` : soundName(title));
export function soundDetail({ owner_username: owner, posts_count: count = 0 }) {
    const posts = `${countShort(count)} ${count === 1 ? "post" : "posts"}`;
    return owner ? `@${owner} · ${posts}` : posts;
}
export function trendingDetail({ owner_username: owner, week_uses: uses = 0 }) {
    const line = `${countShort(uses)} ${uses === 1 ? "use" : "uses"} this week`;
    return owner ? `@${owner} · ${line}` : line;
}
export const tagLine = ({ tags }) => (tags || []).slice(0, 3).map((tag) => `#${tag}`).join(" ");
export const isReusable = (sound) => sound?.reusable !== false;

// ---- the picker --------------------------------------------------------------------------
export function shuffled(list, random = Math.random) {
    const mixed = [...list];
    for (let index = mixed.length - 1; index > 0; index -= 1) {
        const other = Math.floor(random() * (index + 1));
        [mixed[index], mixed[other]] = [mixed[other], mixed[index]];
    }
    return mixed;
}

/** One opening of the picker: its lists, each sound only once, and where each came from. */
export class PickerLists {
    constructor(requestId = crypto.randomUUID()) {
        Object.assign(this, { requestId, sounds: [], trending: [], fresh: [], saved: [], catalog: [], cursor: null, started: false, catalogFailed: false });
    }
    /** Admin's pins first in their order, the rest shuffled for each opening. Only sounds this viewer may reuse. */
    discovered(page, random = Math.random) {
        const sounds = (page?.sounds || []).filter(isReusable);
        this.sounds = [...sounds.filter((sound) => sound.pinned), ...shuffled(sounds.filter((sound) => !sound.pinned), random)];
        this.trending = (page?.trending_sounds || []).filter(isReusable);
        this.fresh = (page?.fresh_sounds || []).filter(isReusable);
    }
    get canLoadCatalog() { return !this.started || this.cursor !== null; }
    get offersMore() { return this.catalogFailed || (this.started && this.cursor !== null); }
    receivedCatalog(page) {
        const seen = new Set(this.catalog.map((sound) => sound.id));
        for (const sound of page?.sounds || []) if (isReusable(sound) && !seen.has(sound.id)) { seen.add(sound.id); this.catalog.push(sound); }
        Object.assign(this, { cursor: page?.next_cursor || null, started: true, catalogFailed: false });
    }
    /** A server without the catalog ends it quietly; anything worth asking again offers a retry. */
    catalogRefused(status) {
        const final = status >= 400 && status < 500 && ![401, 408, 429].includes(status);
        if (final) Object.assign(this, { started: true, cursor: null, catalogFailed: false }); else this.catalogFailed = true;
    }
    get hasShelves() { return this.saved.length + this.trending.length + this.fresh.length > 0; }
    /** Below the shelves: what none of them lists. */
    get rest() {
        const seen = new Set([...this.saved, ...this.trending, ...this.fresh].map((sound) => sound.id));
        return [...this.sounds, ...this.catalog].filter((sound) => !seen.has(sound.id) && seen.add(sound.id));
    }
    /** SoundPick: sent with the post as `sound_pick`. */
    pick(id, searching = false) {
        const pick = { source: "picker", request_id: this.requestId };
        const has = (list) => list.find((sound) => sound.id === id);
        const place = (section, slot) => ({ ...pick, ...(section ? { section } : {}), ...(slot ? { slot } : {}) });
        if (searching) return place("search");
        if (has(this.saved)) return place("saved");
        if (has(this.trending)) return place("trending");
        if (has(this.fresh)) return place("fresh", has(this.fresh).slot);
        if (has(this.sounds)) return place(has(this.sounds).shelf, has(this.sounds).slot);
        return has(this.catalog) ? place("catalog") : pick;
    }
    /** What each section listed: the picker's one beacon, when it closes. */
    get impressions() {
        const sections = {};
        const add = (name, sound) => { (sections[name] ||= []).push(sound.id); };
        for (const name of ["saved", "trending", "fresh"]) for (const sound of this[name]) add(name, sound);
        const listed = new Set(Object.values(sections).flat());
        for (const sound of this.sounds) if (!listed.has(sound.id)) add(sound.shelf || "popular", sound);
        for (const sound of this.catalog) if (!listed.has(sound.id)) add("catalog", sound);
        return sections;
    }
}

// ---- the part that plays -------------------------------------------------------------------
/** SoundWindow: a window as long as the clip (or the sound), slid along it, its ends trimmed. */
export class SoundWindow {
    static MINIMUM = 1;
    constructor({ sound, clip, start = 0, length = null }) {
        this.sound = Math.max(0, sound);
        this.clip = Math.max(0, clip);
        const longest = this.longest;
        this.length = Math.min(longest, Math.max(Math.min(SoundWindow.MINIMUM, longest), length ?? longest));
        this.start = clamp(start, 0, Math.max(0, this.sound - this.length));
    }
    get longest() { return Math.min(this.clip, this.sound); }
    get end() { return this.start + this.length; }
    move(start) { this.start = clamp(start, 0, Math.max(0, this.sound - this.length)); return this; }
    /** The leading handle: the end stays. */
    trimStart(start) {
        const { end } = this;
        const earliest = Math.max(0, end - this.longest);
        this.start = clamp(start, earliest, Math.max(earliest, end - Math.min(SoundWindow.MINIMUM, this.longest)));
        this.length = end - this.start;
        return this;
    }
    /** The trailing handle: the start stays. */
    trimEnd(end) {
        const shortest = Math.min(SoundWindow.MINIMUM, this.longest);
        this.length = clamp(end - this.start, shortest, Math.max(shortest, Math.min(this.longest, this.sound - this.start)));
        return this;
    }
}

/** The part a sound sheet shows: a take's (as long as it may run) or an edited video's. */
export function soundWindow(sound, { recordingSeconds, editingVideo }) {
    if (editingVideo) return new SoundWindow({ sound: sound.duration, clip: Math.max(0, recordingSeconds - (sound.timelineStart || 0)), start: sound.startSeconds, length: sound.lengthSeconds });
    const rest = Math.max(Math.min(1, sound.duration), sound.duration - Math.max(0, sound.startSeconds));
    return new SoundWindow({ sound: sound.duration, clip: Math.min(Math.max(1, recordingSeconds), rest), start: sound.startSeconds });
}
/** The latest a sound can start: a second before its end. */
export const latestStart = (duration) => Math.max(0, duration - Math.min(1, duration));
// VideoSoundOverlay: one slider from the clip's own audio (0) to the sound (1, a For You post's); in the middle both play in full.
export const soundVolume = (balance = 1) => clamp(2 * balance, 0, 1);
export const clipVolume = (balance = 1) => clamp(2 * (1 - balance), 0, 1);
export const percent = (volume) => `${Math.round(volume * 100)}%`;
export const windowTimes = (part) => `${clock(part.start)} – ${clock(part.end)}`;
export const windowLength = (part) => `${Math.round(part.length)}s of ${clock(part.sound)}`;

// ---- the random sound for a silent post -------------------------------------------------------
export const AUTO_TRIES = 3;
/** ForYouAutoSound.candidates: the library's long tail (Discover's without one), never a trending sound unless that leaves nothing. */
export function autoCandidates({ catalog = [], discover = null, minimumSeconds = null }) {
    const trending = new Set((discover?.trending_sounds || []).map((sound) => sound.id));
    const seen = new Set();
    const usable = (catalog.length ? catalog : discover?.sounds || []).filter((sound) => isReusable(sound) && !seen.has(sound.id) && seen.add(sound.id));
    const quiet = usable.filter((sound) => !trending.has(sound.id));
    const pool = quiet.length ? quiet : usable;
    if (minimumSeconds === null) return pool;
    const long = pool.filter((sound) => (sound.duration_ms || 0) >= minimumSeconds * 1000);
    return long.length ? long : pool;
}

// ---- what the post sends -----------------------------------------------------------------------
/**
 * PostsAPI.createBody: `sound_id` and where it starts for a sound on Valid; a
 * sound from the person's own video has no id (the post's audio becomes its
 * own original sound). `skipped`: why a silent post got no random sound.
 */
export function soundFields(sound, skipped = null) {
    const fields = {};
    if (sound && !sound.fromDevice) Object.assign(fields, { sound_id: sound.id, sound_start_ms: clamp(Math.round((sound.startSeconds || 0) * 1000), 0, 600_000) });
    if (sound?.pick) fields.sound_pick = sound.pick;
    if (!sound && skipped) fields.auto_sound_skipped = skipped;
    return fields;
}
