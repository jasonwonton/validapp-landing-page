// Sounds for a For You post (six7 ios Views/Feed/ForYou/ForYouCreatorSoundPicker.swift,
// ForYouSoundPickerSections.swift, Views/Chats/ChatMediaCapture/ForYouRecordingSoundSheet.swift,
// SoundTrimStrip.swift, ViewModels/Feed/ForYouSoundLauncher.swift, ForYouAutoSound.swift):
// the picker (search, a sound from a video on this phone, Saved, Trending,
// Fresh finds and the library), the sheet that picks the part that plays, and
// the random sound for a silent post. Only sounds the server lists are
// offered, and only those it says this viewer may reuse.
//
// A video's sound is mixed into it, so its bytes are needed; a photo post
// only names its sound, which every viewer's app then plays.

import { createMediaKeys, setVideoSource } from "./contract.js";
import { AUTO_TRIES, PickerLists, SoundWindow, autoCandidates, isReusable, latestStart, shuffled, soundDetail, soundLine, soundName, soundWindow, tagLine, trendingDetail, windowLength, windowTimes } from "./post-sound-model.js";
import { clock } from "./post-editor-model.js";
import { hasAudioTrack } from "./post-editor-sources.js";
import { EDITOR_ICONS, editorStyles } from "./post-editor-style.js";
import { POST_ICONS } from "./post-icons.js";
import { openPostSheet } from "./post-sheets.js";
import { esc } from "./view.js";
import { uiIcon } from "../ui-icons-more.js";
import { userMessage } from "../user-message.js";

export const SOUND_COPY = Object.freeze({
    add: "Add sound",
    unavailable: "This sound isn't available to use.",
    notReady: "This sound isn't ready. Try another sound.",
    download: "Couldn't get this sound. Try again.",
    play: "This sound couldn't play. Try again.",
    fromVideo: "Sound from your video",
    noSound: "This video has no sound",
    videoUnreadable: "That video couldn't be opened.",
    deviceOnPhotos: "Sounds from your videos can't be added to photo posts yet. Choose a Valid sound.",
    speed: "Speed stays 1× with a sound, so your video stays in time with it.",
    previewFailed: "Sound preview couldn't play. Go back to choose another sound.",
});
const POST_WAIT_MS = 4000;
const PEAKS_MAX_BYTES = 8 * 1024 * 1024;
const refusal = (message) => Object.assign(new Error(message), { userMessage: message });
// Sounds taken from this person's videos, for as long as the app stays open (the iPhone's Recent).
const recents = new Map();
if (typeof window !== "undefined") window.addEventListener("valid:for-you-posts-forget", () => { for (const list of recents.values()) list.forEach((sound) => URL.revokeObjectURL(sound.playURL)); recents.clear(); });

function lengthOf(url) {
    const audio = document.createElement("audio");
    audio.preload = "metadata";
    return new Promise((resolve, reject) => {
        const timer = setTimeout(() => finish(reject, new Error("timeout")), 10_000);
        const finish = (settle, value) => { clearTimeout(timer); audio.removeAttribute("src"); audio.load(); settle(value); };
        audio.addEventListener("loadedmetadata", () => (audio.duration > 0 && Number.isFinite(audio.duration) ? finish(resolve, audio.duration) : finish(reject, new Error("unreadable"))), { once: true });
        audio.addEventListener("error", () => finish(reject, new Error("unreadable")), { once: true });
        audio.src = url;
    });
}

/** A draft's sound again: its own bytes, or (a photo post's) asked for when it plays. */
export function reopenSound(saved) {
    return { ...saved, playURL: saved.file ? URL.createObjectURL(saved.file) : null };
}

/** Plays a sound's part over the photos, again and again, as on the posted post. */
export function createSoundLoop({ onChange = () => {}, onFail = () => {} } = {}) {
    const audio = document.createElement("audio");
    audio.preload = "auto";
    let from = 0;
    let wanted = false;
    const again = () => { if (wanted) { audio.currentTime = from; audio.play().catch(() => null); } };
    audio.addEventListener("ended", again);
    audio.addEventListener("playing", () => onChange(true));
    audio.addEventListener("pause", () => onChange(false));
    audio.addEventListener("error", () => { if (wanted) { wanted = false; onChange(false); onFail(); } });
    const onVisibility = () => { if (document.hidden) audio.pause(); else if (wanted) audio.play().catch(() => null); };
    document.addEventListener("visibilitychange", onVisibility);
    return {
        async play(sound) {
            wanted = true;
            from = sound.startSeconds || 0;
            if (audio.dataset.url !== sound.playURL) { audio.dataset.url = sound.playURL; audio.src = sound.playURL; }
            audio.currentTime = from;
            try { await audio.play(); } catch (error) { if (error?.name !== "NotAllowedError" && error?.name !== "AbortError" && wanted) { wanted = false; onFail(); } }
        },
        stop() { wanted = false; audio.pause(); },
        close() { wanted = false; document.removeEventListener("visibilitychange", onVisibility); audio.pause(); audio.removeAttribute("src"); audio.load(); },
    };
}

/** The waveform's bars, 0...1, or null when it can't be read (the strip then draws them level). */
export async function peaksOf(sound) {
    if (!sound.file || sound.file.size > PEAKS_MAX_BYTES) return null;
    try {
        // Decoded at a low rate: enough for bars, a fraction of the memory.
        const context = new OfflineAudioContext(1, 1, 8000);
        const audio = await context.decodeAudioData(await sound.file.arrayBuffer());
        const samples = audio.getChannelData(0);
        const bins = Math.max(48, Math.ceil(sound.duration * 12));
        const step = Math.max(1, Math.floor(samples.length / bins));
        const peaks = Array.from({ length: bins }, (_, bin) => {
            let peak = 0;
            for (let at = bin * step; at < Math.min(samples.length, (bin + 1) * step); at += 4) peak = Math.max(peak, Math.abs(samples[at]));
            return peak;
        });
        const loudest = Math.max(...peaks, 0.01);
        return peaks.map((peak) => peak / loudest);
    } catch (_) { return null; }
}

export function createSounds({ api, userId, needsVideo = () => true }) {
    const mediaKeys = createMediaKeys();
    // Each sound downloaded once for this flow (ForYouSoundFiles).
    const files = new Map();
    let auto = null;
    let autoSkip = null;
    let closed = false;

    /** The sound's bytes, a fresh link asked for once when the first fails; null when it can't be had. */
    async function download(detail) {
        const kept = files.get(detail.id);
        if (kept) return kept;
        let file = await api.soundFile(detail).catch(() => null);
        if (!file) {
            const fresh = await api.sound(detail.id).catch(() => null);
            file = fresh?.audio_url ? await api.soundFile(fresh).catch(() => null) : null;
        }
        if (!file?.size || closed) return null;
        const playURL = URL.createObjectURL(file);
        const made = { file, playURL };
        files.set(detail.id, made);
        return made;
    }

    /**
     * ForYouSoundLauncher.useSound: `sound` (an id, or its page's answer) ready
     * to use. Rejects with the iPhone's line. `needsFile`: it goes into a video.
     */
    async function prepare(sound, { pick, startSeconds = 0, needsFile = true }) {
        const detail = typeof sound === "string" ? await api.sound(sound) : sound;
        if (!isReusable(detail)) throw refusal(SOUND_COPY.unavailable);
        if (detail.status !== "live" || !detail.audio_url) throw refusal(SOUND_COPY.notReady);
        const kept = await download(detail);
        if (!kept && needsFile) throw refusal(SOUND_COPY.download);
        if (!kept) mediaKeys.handHeaders(detail.audio_url, detail.audio_request_headers);
        const playURL = kept?.playURL || detail.audio_url;
        const duration = await lengthOf(playURL).catch(() => (Number(detail.duration_ms) || 0) / 1000);
        if (!(duration > 0)) throw refusal(kept ? SOUND_COPY.notReady : SOUND_COPY.download);
        return {
            id: detail.id, title: soundLine(detail), duration, playURL, file: kept?.file || null, fromDevice: false, pick,
            startSeconds: startSeconds > 0 && startSeconds < duration ? Math.min(startSeconds, latestStart(duration)) : 0, lengthSeconds: null, timelineStart: 0,
        };
    }

    /** VideoSoundExtractor: a video's own sound. Nothing is uploaded, and the video is only read. */
    async function fromVideo(file) {
        const heard = await hasAudioTrack(file);
        if (heard === false) throw refusal(SOUND_COPY.noSound);
        const playURL = URL.createObjectURL(file);
        try {
            const duration = await lengthOf(playURL);
            const sound = { id: crypto.randomUUID(), title: SOUND_COPY.fromVideo, duration, playURL, file, fromDevice: true, pick: { source: "from_video", section: "recent" } };
            recents.set(userId, [sound, ...(recents.get(userId) || [])].slice(0, 5));
            return sound;
        } catch (_) {
            URL.revokeObjectURL(playURL);
            throw refusal(SOUND_COPY.videoUnreadable);
        }
    }
    const fresh = (sound) => ({ ...sound, startSeconds: 0, lengthSeconds: null, timelineStart: 0 });

    // ---- the sheet: the picker, then the part that plays ----------------------------------------
    /**
     * `sound`: what is chosen now. Resolves what is chosen when it closes,
     * however it closes (as the iPhone's sheet), or null for none.
     * `camera`: the picker alone, as the camera's review opens it (`choose`).
     */
    async function openSheet({ sound: chosen = null, editingVideo = false, recordingSeconds = 60, photos = false, camera = null }) {
        await editorStyles();
        let sound = chosen ? { ...chosen } : null;
        const lists = new PickerLists();
        const player = document.createElement("audio");
        player.preload = "auto";
        let playing = null;
        let loading = null;
        let preparing = null;
        let extracting = false;
        let searching = false;
        let results = null;
        let query = "";
        let message = null;
        let listsLoading = camera?.lists !== false;
        let catalogLoading = false;
        let picking = false;
        let picked = false;
        let searchTimer = 0;
        let asks = 0;
        let stopAt = null;
        let strip = null;

        function stop() {
            asks += 1;
            player.pause();
            playing = null;
            loading = null;
            stopAt = null;
        }

        await openPostSheet({
            className: camera ? "fy-snd-sheet is-camera" : "fy-snd-sheet",
            label: "Choose a sound",
            html: `<div class="fy-snd" data-fy-snd></div>`,
            onReady: ({ dialog, done }) => {
                const host = dialog.querySelector("[data-fy-snd]");

                // ---- choosing ----
                const row = (item, line, trend = null) => {
                    const name = soundName(item.title);
                    const on = playing === item.id;
                    const art = item.artwork_url || item.avatar_url;
                    return `<div class="fy-discover-row fy-snd-row">
                        <button type="button" class="fy-discover-row-main" data-fy-snd-play="${esc(item.id)}" aria-label="${on ? "Pause" : "Play"} ${esc(name)}">
                            <span class="fy-sound-art">${art ? `<img src="${esc(art)}" alt="" decoding="async">` : POST_ICONS.music}<i>${loading === item.id ? `<span class="fy-spinner is-small"></span>` : on ? EDITOR_ICONS.pause : POST_ICONS.play}</i></span>
                            <span class="fy-discover-row-text"><strong class="${on ? "is-playing" : ""}">${esc(name)}${trend === "up" || trend === "new" ? ` <span class="fy-trend">${uiIcon("triangle-up", "fy-icon")}${trend === "new" ? "new" : ""}</span>` : ""}</strong><small>${esc(line)}</small>${item.tags?.length ? `<small class="fy-snd-tags">${esc(tagLine(item))}</small>` : ""}</span>
                        </button>
                        <button type="button" class="fy-snd-use" data-fy-snd-use="${esc(item.id)}" aria-label="Use ${esc(name)}" ${preparing ? "disabled" : ""}>${preparing === item.id ? `<span class="fy-spinner is-small" aria-hidden="true"></span>` : "Use"}</button></div>`;
                };
                const section = (title, body) => `<section class="fy-discover-section"><div class="fy-section-title"><h2>${title}</h2></div>${body}</section>`;
                const list = (items, line, trend = false) => `<div class="fy-discover-list">${items.map((item) => row(item, line(item), trend ? item.trend : null)).join("")}</div>`;
                const mine = () => recents.get(userId) || [];

                function drawPicker() {
                    picking = true;
                    strip?.close();
                    strip = null;
                    dialog.setAttribute("aria-label", "Choose a sound");
                    host.className = "fy-snd is-picker";
                    host.innerHTML = `<div class="fy-step-sheet-bar is-sheet">${camera ? `<button type="button" data-fy-snd-done aria-label="Cancel">${POST_ICONS.close}</button><strong>Choose a sound</strong><span></span>`
                            : `<span></span><strong>Choose a sound</strong><button type="button" data-fy-snd-done>Done</button>`}</div>
                        ${camera?.message ? `<p class="fy-snd-message" role="alert">${esc(camera.message)}</p>` : ""}
                        <div class="fy-snd-scroll" data-fy-snd-scroll>
                            <label class="fy-share-search-field"${camera?.lists === false ? " hidden" : ""}>${EDITOR_ICONS.search}<input type="search" data-fy-snd-search placeholder="Search sounds, @creators or #hashtags" aria-label="Search sounds, @creators or #hashtags" autocapitalize="none" autocomplete="off" spellcheck="false" enterkeyhint="search" maxlength="40"></label>
                            <div class="fy-snd-lists" data-fy-snd-lists></div>
                        </div><input type="file" accept="video/*" hidden data-fy-snd-file>`;
                    host.querySelector("[data-fy-snd-search]").value = query;
                    drawLists();
                }
                function drawLists() {
                    const box = host.querySelector("[data-fy-snd-lists]");
                    if (!box) return;
                    const shown = results ?? lists.rest;
                    const parts = [];
                    if (!query) {
                        parts.push(section("From your videos", `<div class="fy-discover-list">
                            <button type="button" class="fy-discover-row-main fy-snd-from" data-fy-snd-from ${extracting ? "disabled" : ""}><span class="fy-sound-art is-aqua">${EDITOR_ICONS.film}</span><span class="fy-discover-row-text"><strong>${extracting ? "Taking the sound…" : "Use a sound from a video"}</strong></span>${extracting ? `<span class="fy-spinner is-small" aria-hidden="true"></span>` : POST_ICONS.chevronRight}</button>
                            ${mine().map((item, index) => `<div class="fy-discover-row fy-snd-row"><span class="fy-discover-row-main"><span class="fy-sound-art">${EDITOR_ICONS.waveform}</span><span class="fy-discover-row-text"><strong>Your sound · ${clock(item.duration)}</strong></span></span><button type="button" class="fy-snd-use" data-fy-snd-recent="${index}" aria-label="Use your sound">Use</button></div>`).join("")}</div>`));
                        if (lists.saved.length) parts.push(section("Saved", list(lists.saved, soundDetail)));
                        if (lists.trending.length) parts.push(section("Trending sounds", list(lists.trending, trendingDetail, true)));
                        if (lists.fresh.length) parts.push(section("Fresh finds", list(lists.fresh, soundDetail)));
                    }
                    if (camera?.lists === false) {
                        box.innerHTML = `${parts.join("")}<div class="fy-snd-status" role="status">${message ? `<p>${esc(message)}</p>` : ""}</div>`;
                        return;
                    }
                    const busy = listsLoading || searching;
                    const empty = !busy && !shown.length && (!lists.saved.length || query) && !message;
                    parts.push(section(query ? "Results" : lists.hasShelves ? "More sounds" : "Sounds", `<div class="fy-snd-status" role="status">
                            ${busy ? `<p><span class="fy-spinner is-small" aria-hidden="true"></span> ${searching ? "Searching…" : "Loading sounds…"}</p>` : ""}
                            ${message ? `<p>${esc(message)}</p>` : ""}
                            ${empty ? `<p>${query ? "No sounds match. Try a name, @creator or #hashtag." : "No sounds are ready yet. You can also open a post and tap its sound."}</p>` : ""}</div>
                        ${shown.length ? list(shown, soundDetail) : ""}
                        ${!query && (catalogLoading || lists.offersMore) ? `<button type="button" class="fy-snd-more" data-fy-snd-more ${catalogLoading ? "disabled" : ""}>${catalogLoading ? `<span class="fy-spinner is-small" aria-hidden="true"></span>` : ""}${lists.catalogFailed ? "Try loading more sounds again" : "Load more sounds"}</button>` : ""}`));
                    box.innerHTML = parts.join("");
                }

                async function loadCatalog() {
                    if (catalogLoading || !lists.canLoadCatalog) return;
                    catalogLoading = true;
                    drawLists();
                    try { lists.receivedCatalog(await api.soundCatalog({ cursor: lists.cursor })); } catch (error) { lists.catalogRefused(error?.status); }
                    catalogLoading = false;
                    if (picking) drawLists();
                }
                async function load() {
                    const [found, saved] = await Promise.all([api.discover().catch((error) => { message = userMessage(error); return null; }), api.savedSounds().catch(() => [])]);
                    lists.discovered(found);
                    lists.saved = saved.filter(isReusable);
                    listsLoading = false;
                    if (picking && dialog.open) drawLists();
                    await loadCatalog();
                }
                function search(text) {
                    clearTimeout(searchTimer);
                    query = text.trim();
                    results = query ? [] : null;
                    searching = query.length >= 2;
                    message = null;
                    drawLists();
                    if (!searching) return;
                    const asked = query;
                    searchTimer = setTimeout(async () => {
                        const found = await api.searchSounds(asked).catch((error) => { if (query === asked) message = userMessage(error); return []; });
                        if (query !== asked || !dialog.open) return;
                        results = found.filter(isReusable);
                        searching = false;
                        drawLists();
                    }, 300);
                }
                async function toggle(id) {
                    if (playing === id || loading === id) { stop(); return drawLists(); }
                    stop();
                    message = null;
                    loading = id;
                    drawLists();
                    const mark = asks;
                    try {
                        const detail = await api.sound(id);
                        if (mark !== asks || !dialog.open) return;
                        if (!detail.audio_url) throw refusal(SOUND_COPY.play);
                        mediaKeys.handHeaders(detail.audio_url, detail.audio_request_headers);
                        const kept = files.get(id)?.playURL;
                        setVideoSource(player, kept || detail.audio_url, kept ? null : { request_headers: detail.audio_request_headers });
                        await player.play();
                        if (mark !== asks) return;
                        playing = id;
                        loading = null;
                    } catch (_) {
                        if (mark !== asks) return;
                        stop();
                        message = SOUND_COPY.play;
                    }
                    if (picking && dialog.open) drawLists();
                }
                function use(next) {
                    stop();
                    if (photos && next.fromDevice) { message = SOUND_COPY.deviceOnPhotos; return drawLists(); }
                    sound = fresh(next);
                    picked = true;
                    // A choice goes straight back to the camera (or the photos); tap the sound there to pick the part.
                    if (!editingVideo) return done(true);
                    drawPart();
                    play();
                }
                async function choose(id) {
                    if (preparing) return;
                    stop();
                    preparing = id;
                    message = null;
                    drawLists();
                    try {
                        const next = await prepare(id, { pick: lists.pick(id, results !== null), needsFile: !photos });
                        preparing = null;
                        if (dialog.open) use(next);
                    } catch (error) {
                        preparing = null;
                        message = error?.userMessage || userMessage(error);
                        if (dialog.open) drawLists();
                    }
                }
                async function extract(file) {
                    if (!file) return;
                    if (photos) { message = SOUND_COPY.deviceOnPhotos; return drawLists(); }
                    stop();
                    extracting = true;
                    message = null;
                    drawLists();
                    try {
                        const next = await fromVideo(file);
                        extracting = false;
                        if (dialog.open) use(next);
                    } catch (error) {
                        extracting = false;
                        message = error.userMessage;
                        if (dialog.open) drawLists();
                    }
                }

                // ---- the part that plays ----
                const options = { recordingSeconds, editingVideo };
                function drawPart() {
                    picking = false;
                    const title = editingVideo ? "Edit sound" : "Record to this sound";
                    dialog.setAttribute("aria-label", title);
                    host.className = "fy-snd is-part";
                    host.innerHTML = `<div class="fy-step-sheet-bar is-sheet"><span></span><strong>${title}</strong><button type="button" data-fy-snd-done>Done</button></div>
                        <div class="fy-snd-part">
                            <div class="fy-snd-head"><span class="fy-sound-disc-art" data-fy-snd-disc>${POST_ICONS.music}</span><div><strong>${esc(sound.title)}</strong><small>Sound · ${clock(sound.duration)}</small></div></div>
                            <div class="fy-snd-times"><strong data-fy-snd-times></strong><small data-fy-snd-length></small></div>
                            <div class="fy-snd-strip" data-fy-snd-strip></div>
                            <p class="fy-snd-hint" data-fy-snd-hint></p>
                            <button type="button" class="fy-snd-playpart" data-fy-snd-part></button>
                            <p class="fy-snd-error" data-fy-snd-error role="alert" hidden></p>
                            <p class="fy-snd-hint">${editingVideo ? "Your selected sound replaces the clips’ audio and plays once." : "The same part plays while you record and in your finished video."}</p>
                            <div class="fy-snd-actions"><button type="button" data-fy-snd-change>${EDITOR_ICONS.musicList}<span>Change sound</span></button><button type="button" class="is-destructive" data-fy-snd-remove>${POST_ICONS.trash}<span>Remove sound</span></button></div>
                        </div>`;
                    strip?.close();
                    strip = createStrip(host.querySelector("[data-fy-snd-strip]"), {
                        part: soundWindow(sound, options), resizable: editingVideo,
                        playhead: () => (playing === "part" ? player.currentTime : null),
                        onBegin: () => { stop(); drawPlaying(); },
                        onChange: drawTimes,
                        onSettle: (part) => {
                            sound.startSeconds = Math.min(latestStart(sound.duration), part.start);
                            if (editingVideo) sound.lengthSeconds = part.length;
                            drawTimes(part);
                            play();
                        },
                    });
                    drawTimes(soundWindow(sound, options));
                    drawPlaying();
                    void peaksOf(sound).then((peaks) => { if (peaks && !picking) strip?.setPeaks(peaks); });
                }
                function drawTimes(part) {
                    if (picking) return;
                    host.querySelector("[data-fy-snd-times]").textContent = windowTimes(part);
                    host.querySelector("[data-fy-snd-length]").textContent = windowLength(part);
                    host.querySelector("[data-fy-snd-hint]").textContent = editingVideo ? "Drag the sound to move it; drag the handles to trim it."
                        : part.end < sound.duration - 0.05 || part.start > 0.05 ? "Drag the sound to pick where your video starts" : "The whole sound plays while you record";
                }
                function drawPlaying() {
                    if (picking) return;
                    const on = playing === "part";
                    host.querySelector("[data-fy-snd-part]").innerHTML = `${on ? EDITOR_ICONS.pause : POST_ICONS.play}<span>${on ? "Pause" : "Play this part"}</span>`;
                    host.querySelector("[data-fy-snd-disc]").classList.toggle("is-spinning", on);
                }
                /** The part inside the window, once. */
                async function play() {
                    stop();
                    const mark = asks;
                    const part = soundWindow(sound, options);
                    host.querySelector("[data-fy-snd-error]").hidden = true;
                    if (player.src !== sound.playURL) player.src = sound.playURL;
                    try {
                        player.currentTime = part.start;
                        await player.play();
                        if (mark !== asks) return;
                        playing = "part";
                        stopAt = part.end;
                    } catch (error) {
                        if (mark !== asks || picking) return;
                        if (error?.name === "NotAllowedError") return;
                        const line = host.querySelector("[data-fy-snd-error]");
                        line.hidden = false;
                        line.textContent = SOUND_COPY.play;
                    }
                    drawPlaying();
                }

                player.addEventListener("timeupdate", () => { if (playing === "part" && stopAt !== null && player.currentTime >= stopAt) { stop(); drawPlaying(); } });
                player.addEventListener("ended", () => { if (!playing) return; if (picking) { player.currentTime = 0; void player.play().catch(() => null); } else { stop(); drawPlaying(); } });
                host.addEventListener("input", (event) => { if (event.target.matches("[data-fy-snd-search]")) search(event.target.value); });
                host.addEventListener("change", (event) => {
                    if (!event.target.matches("[data-fy-snd-file]")) return;
                    const [file] = event.target.files;
                    event.target.value = "";
                    void extract(file);
                });
                host.addEventListener("click", (event) => {
                    const target = event.target;
                    if (target.closest("[data-fy-snd-done]")) return done(true);
                    const id = target.closest("[data-fy-snd-play]")?.dataset.fySndPlay;
                    if (id) return void toggle(id);
                    const chosenId = target.closest("[data-fy-snd-use]")?.dataset.fySndUse;
                    if (chosenId) return void choose(chosenId);
                    const recent = target.closest("[data-fy-snd-recent]")?.dataset.fySndRecent;
                    if (recent !== undefined) return use(mine()[Number(recent)]);
                    if (target.closest("[data-fy-snd-from]")) return host.querySelector("[data-fy-snd-file]").click();
                    if (target.closest("[data-fy-snd-more]")) return void loadCatalog();
                    if (target.closest("[data-fy-snd-part]")) { if (playing === "part") { stop(); drawPlaying(); } else void play(); return; }
                    if (target.closest("[data-fy-snd-change]")) { stop(); drawPicker(); if (listsLoading) void load(); return; }
                    if (target.closest("[data-fy-snd-remove]")) { sound = null; picked = true; return done(true); }
                });
                if (sound) drawPart(); else { drawPicker(); if (listsLoading) void load(); }
            },
        });
        stop();
        clearTimeout(searchTimer);
        strip?.close();
        player.removeAttribute("src");
        player.load();
        // What each section listed, once a picker was opened (counters only, nothing of the person's).
        if (!listsLoading && Object.keys(lists.impressions).length) void api.soundImpressions(lists.requestId, lists.impressions).catch(() => null);
        return picked || sound ? sound : chosen;
    }

    // ---- the random sound for a silent post (ForYouAutoSound) --------------------------------------
    async function pickAuto({ minimumSeconds, needsFile }) {
        const [page, discover] = await Promise.all([api.soundCatalog({ tail: true }).catch(() => null), api.discover().catch(() => null)]);
        const candidates = shuffled(autoCandidates({ catalog: page?.sounds || [], discover, minimumSeconds }));
        for (const candidate of candidates.slice(0, AUTO_TRIES)) {
            if (closed) return null;
            const sound = await prepare(candidate.id, { pick: { source: "auto" }, needsFile }).catch(() => null);
            if (sound) { autoSkip = null; return sound; }
        }
        autoSkip = candidates.length ? "download_failed" : "none_found";
        return null;
    }
    /** Starts one now, so it's here when it's wanted. */
    function prepareAuto({ minimumSeconds = null, needsFile = true } = {}) {
        auto ||= pickAuto({ minimumSeconds, needsFile }).then((sound) => { if (!sound) auto = null; return sound; });
        return auto;
    }
    const silent = ({ model, sources, sound }) => !sound && !model.keepsSilent && model.clips.length > 0
        && model.clips.every((clip) => clip.muted || sources.get(clip.source)?.hasAudio === false);

    return {
        prepare,
        /** A draft's sound that kept no bytes (a photo post's), asked for again; null when it's gone. */
        refresh: (sound) => prepare(sound.id, { pick: sound.pick, startSeconds: sound.startSeconds, needsFile: false }).catch(() => null),
        /** The sound sheet for a project (the camera's, or an edited video's). */
        async edit(project, options) { project.sound = await openSheet({ ...options, sound: project.sound }); },
        /** The same sheet for a photo post, whose viewers' apps play the sound themselves. */
        editPhotos: (sound) => openSheet({ sound, photos: true, recordingSeconds: 30 }),
        /**
         * The picker on its own, dark and full screen (CaptureSoundSheet's chooser): the sound chosen, or null.
         * `lists` false leaves only a sound from a video; `message` is said at the top.
         */
        choose: ({ lists = true, message = "" } = {}) => openSheet({ camera: { lists, message } }),
        /** A video with no sound of its own gets a random one, from its start, never shortening it. True when one was added. */
        async addIfSilent(project) {
            if (!needsVideo() || !silent(project)) return false;
            const sound = await prepareAuto({ minimumSeconds: project.model.recordedSeconds });
            if (!sound || closed || !silent(project)) return false;
            project.sound = { ...sound };
            project.model.speed = 1;
            project.model.soundRemaining = null;
            return true;
        },
        prepareIfSilent(project) { if (needsVideo() && silent(project)) void prepareAuto({ minimumSeconds: project.model.recordedSeconds }); },
        /** For photos: the random sound, or null. */
        autoForPhotos: () => prepareAuto({ needsFile: false }),
        /** At Post: one still on its way is waited for a few seconds, never started now. */
        async settledAuto() {
            if (!auto) return null;
            const late = Symbol("late");
            const sound = await Promise.race([auto, new Promise((resolve) => setTimeout(() => resolve(late), POST_WAIT_MS))]);
            if (sound === late) { autoSkip = "posted_first"; return null; }
            return sound;
        },
        get skipped() { return autoSkip || "none_found"; },
        close() {
            closed = true;
            for (const { playURL } of files.values()) URL.revokeObjectURL(playURL);
            files.clear();
        },
    };
}

// ---- the strip (SoundTrimStrip): the window stays put, the sound slides under it --------------------
const SIDE = 28;
const BAR = 2.5;
const GAP = 1.75;

export function createStrip(host, { part, resizable, playhead, onBegin, onChange, onSettle }) {
    host.innerHTML = `<canvas aria-hidden="true"></canvas><div class="fy-snd-slide" data-fy-snd-slide role="slider" tabindex="0" aria-label="Sound start" aria-valuemin="0"><i></i></div><b class="fy-snd-window" aria-hidden="true"></b><u class="fy-snd-now" hidden></u>
        ${resizable && part.longest > 1 ? `<b class="fy-snd-grip is-start" data-fy-snd-grip="start" role="slider" tabindex="0" aria-label="Trim start"></b><b class="fy-snd-grip is-end" data-fy-snd-grip="end" role="slider" tabindex="0" aria-label="Trim end"></b>` : ""}`;
    const canvas = host.querySelector("canvas");
    const slide = host.querySelector("[data-fy-snd-slide]");
    const inner = slide.firstElementChild;
    const frame = host.querySelector(".fy-snd-window");
    const now = host.querySelector(".fy-snd-now");
    let peaks = null;
    let left = SIDE;
    let applying = false;
    let moving = false;
    let settle = 0;
    let request = 0;
    let grip = null;
    let closed = false;
    const width = () => host.clientWidth;
    const scale = () => Math.max(1, width() - 2 * SIDE) / Math.max(0.5, part.clip);

    function layout() {
        applying = true;
        const wide = part.length * scale();
        left = Math.min(Math.max(0, left), Math.max(0, width() - wide));
        inner.style.paddingLeft = `${left}px`;
        inner.style.width = `${part.sound * scale() + width() - wide}px`;
        slide.scrollLeft = part.start * scale();
        frame.style.left = `${left}px`;
        frame.style.width = `${wide}px`;
        host.querySelector(".fy-snd-grip.is-start")?.style.setProperty("left", `${left - 13}px`);
        host.querySelector(".fy-snd-grip.is-end")?.style.setProperty("left", `${left + wide - 3}px`);
        slide.setAttribute("aria-valuemax", String(Math.round(Math.max(0, part.sound - part.length))));
        slide.setAttribute("aria-valuenow", String(Math.round(part.start * 10) / 10));
        slide.setAttribute("aria-valuetext", `Starts at ${clock(part.start)}, ${clock(part.length)} long`);
        draw();
        requestAnimationFrame(() => { applying = false; });
    }
    function draw() {
        const ratio = Math.min(2, window.devicePixelRatio || 1);
        const height = host.clientHeight;
        if (!width()) return;
        if (canvas.width !== Math.round(width() * ratio)) { canvas.width = Math.round(width() * ratio); canvas.height = Math.round(height * ratio); }
        const context = canvas.getContext("2d");
        context.setTransform(ratio, 0, 0, ratio, 0, 0);
        context.clearRect(0, 0, width(), height);
        const step = BAR + GAP;
        const offset = part.start * scale() - left;
        const total = part.sound * scale();
        const wide = part.length * scale();
        const peach = getComputedStyle(host).getPropertyValue("--peach").trim() || "#ffb15e";
        for (let bar = Math.max(0, Math.floor(offset / step)); bar * step + BAR <= total && bar * step - offset < width(); bar += 1) {
            const at = bar * step;
            let peak = 0.08;
            if (peaks) for (let bin = Math.floor((at / total) * peaks.length); bin <= Math.min(peaks.length - 1, Math.floor(((at + step) / total) * peaks.length)); bin += 1) peak = Math.max(peak, peaks[bin]);
            const tall = Math.max(3, peak * (height - 16));
            const x = at - offset;
            context.fillStyle = x + BAR / 2 >= left && x + BAR / 2 <= left + wide ? peach : "rgba(255,255,255,.28)";
            context.beginPath();
            context.roundRect(x, (height - tall) / 2, BAR, tall, BAR / 2);
            context.fill();
        }
    }
    function follow() {
        if (closed) return;
        const at = playhead();
        const on = at !== null && !moving && !grip && at >= part.start && at <= part.end;
        now.hidden = !on;
        if (on) now.style.left = `${left + (at - part.start) * scale()}px`;
        request = requestAnimationFrame(follow);
    }
    function settled() { moving = false; onSettle(part); }
    slide.addEventListener("scroll", () => {
        if (applying || grip) return;
        if (!moving) { moving = true; onBegin(); }
        const second = Math.trunc(part.start);
        part.move(slide.scrollLeft / scale());
        // SoundTrimStrip: a tick as the start passes a second, and at a trim's limit.
        if (Math.trunc(part.start) !== second) window.ValidPreferences?.haptic?.("selection");
        slide.setAttribute("aria-valuetext", `Starts at ${clock(part.start)}, ${clock(part.length)} long`);
        draw();
        onChange(part);
        clearTimeout(settle);
        settle = setTimeout(settled, 160);
    });
    // A mouse drags it as a finger does.
    let mouse = null;
    slide.addEventListener("pointerdown", (event) => { if (event.pointerType === "mouse") { mouse = { x: event.clientX, from: slide.scrollLeft }; slide.setPointerCapture(event.pointerId); } });
    slide.addEventListener("pointermove", (event) => { if (mouse && slide.hasPointerCapture(event.pointerId)) slide.scrollLeft = mouse.from - (event.clientX - mouse.x); });
    slide.addEventListener("pointerup", () => { mouse = null; });
    function nudge(change) { onBegin(); change(); layout(); onChange(part); onSettle(part); }
    slide.addEventListener("keydown", (event) => {
        const step = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1 }[event.key];
        if (step) { event.preventDefault(); nudge(() => part.move(part.start + step)); }
    });
    for (const handle of host.querySelectorAll("[data-fy-snd-grip]")) {
        const start = handle.dataset.fySndGrip === "start";
        handle.addEventListener("pointerdown", (event) => {
            event.preventDefault();
            grip = { x: event.clientX, start: part.start, end: part.end };
            handle.setPointerCapture(event.pointerId);
            onBegin();
        });
        handle.addEventListener("pointermove", (event) => {
            if (!grip || !handle.hasPointerCapture(event.pointerId)) return;
            const seconds = (event.clientX - grip.x) / scale();
            const before = part.start, { length } = part;
            if (start) { part.trimStart(grip.start + seconds); left += (part.start - before) * scale(); } else part.trimEnd(grip.end + seconds);
            if (part.length !== length && (part.length <= SoundWindow.MINIMUM || part.length >= part.longest)) window.ValidPreferences?.haptic?.("selection");
            layout();
            onChange(part);
        });
        const lift = () => { if (grip) { grip = null; onSettle(part); } };
        handle.addEventListener("pointerup", lift);
        handle.addEventListener("pointercancel", lift);
        handle.addEventListener("keydown", (event) => {
            const step = { ArrowRight: 0.5, ArrowUp: 0.5, ArrowLeft: -0.5, ArrowDown: -0.5 }[event.key];
            if (step) { event.preventDefault(); nudge(() => (start ? part.trimStart(part.start + step) : part.trimEnd(part.end + step))); }
        });
    }
    const resize = new ResizeObserver(layout);
    resize.observe(host);
    layout();
    follow();
    return {
        setPeaks(next) { peaks = next; draw(); },
        close() { closed = true; clearTimeout(settle); cancelAnimationFrame(request); resize.disconnect(); },
    };
}
