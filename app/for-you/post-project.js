// What is being made: the recorder's clips, texts and sound, the post step's
// choices, and the last video made from them, kept across the camera, the
// clip editor and the post step (six7 ios ForYouRecorderModel.swift,
// ForYouRecorderPostMemory.swift, ForYouRecorderView+Library.swift
// importVideos). The files are kept until the flow closes, so a failed export
// or a Back never loses a recording.

import { ClipModel, importMessage, untouchedSource, videoTextPayloads } from "./post-editor-model.js";
import { openSource } from "./post-editor-sources.js";
import { editorStyles } from "./post-editor-style.js";
import { POST_COPY } from "./post-model.js";
import { POST_ICONS } from "./post-icons.js";
import { GENERIC_ERROR_MESSAGE } from "../user-message.js";

const MAX_LIBRARY_BYTES = 512 * 1024 * 1024;

export function createProject(config, { reply = null, sound = null, caption = "", challengeId = null } = {}) {
    const supportsLong = config?.for_you_long_video_enabled === true;
    const project = {
        model: new ClipModel({ supportsLong }),
        sources: new Map(),
        sound,
        // Texts already burned into a clip (a kept video that needs another sound): still sent to be checked.
        burned: [],
        post: { caption, challengeId, audience: null, commentsByProfile: {}, reply },
        made: null,
        /** Lets go of files no clip uses. */
        freeUnused() {
            for (const [id, source] of project.sources) if (!project.model.uses(id)) { source.release(); project.sources.delete(id); }
        },
        /** Everything recorded is dropped: the next take starts a new post. */
        clear() {
            project.model.clips = [];
            project.model.texts = [];
            project.model.keepsSilent = false;
            project.freeUnused();
            project.forgetMade();
            project.burned = [];
            project.post = { caption, challengeId, audience: null, commentsByProfile: {}, reply: project.post.reply };
        },
        forgetMade() { project.made?.opened.release(); project.made = null; },
        close() { project.model.clips = []; project.freeUnused(); project.forgetMade(); },
    };
    return project;
}

/**
 * Videos picked from the library join as clips, in order; one longer than the
 * time left joins trimmed to it (`trimmed`: its id). `message` says what was
 * left out.
 */
export async function importVideos(project, files) {
    let added = 0;
    let unread = 0;
    let tooLarge = 0;
    let noRoom = 0;
    let trimmed = null;
    for (const file of files.slice(0, 10)) {
        if (file.size > MAX_LIBRARY_BYTES) { tooLarge += 1; continue; }
        try {
            const source = await openSource(file, { library: true });
            const clip = project.model.addLibrary({ source: source.id, seconds: source.seconds });
            if (!clip) { source.release(); if (source.seconds >= 0.1) noRoom += 1; else unread += 1; continue; }
            project.sources.set(source.id, source);
            added += 1;
            if (clip.trimEnd < clip.to) trimmed ||= clip.id;
        } catch (_) { unread += 1; }
    }
    return { added, trimmed, message: importMessage({ added, unread, tooLarge, noRoom }) };
}

const keyOf = ({ model, sound }) => JSON.stringify([model.clips, model.texts, sound && [sound.id, sound.startSeconds, sound.lengthSeconds, sound.timelineStart]]);

/** The clips as they are, when nothing was changed: the file itself, on the path it can take. */
async function openUntouched(flow, project, source) {
    const { ingestAnnounced, openVideo, videoPath } = await import("./post-video.js");
    const opened = await openVideo(source.file);
    if (!(opened.durationMs > 0)) opened.durationMs = Math.round(source.seconds * 1000);
    const way = source.library
        ? await videoPath(opened, flow.config(), { ingest: ingestAnnounced(flow.config()) && flow.api.ingestUsable(), userId: flow.userId })
        : { path: "ingest" };
    if (way.path) return { opened, path: way.path };
    opened.release();
    throw Object.assign(new Error("refused"), { userMessage: way.refusal });
}

/**
 * Next: the video made (or the recording as it is), then the post step.
 * `again(message)` goes back to where Next was tapped, with the clips as they were.
 */
export async function finishProject(flow, project, { again, back }) {
    const { model, sources } = project;
    // A silent video never posts silent, unless its sound was taken off.
    await flow.sounds?.addIfSilent(project);
    const untouched = untouchedSource(model, { sound: project.sound, lengths: (id) => sources.get(id)?.seconds ?? Infinity });
    let ready;
    try {
        if (untouched) {
            ready = await openUntouched(flow, project, sources.get(untouched));
        } else {
            const key = keyOf(project);
            // Back from the post step and Next with nothing changed: the same video.
            if (project.made?.key !== key) {
                project.forgetMade();
                const made = await flow.showResult(createMaking(project));
                if (!made) return again(null);
                const { openVideo } = await import("./post-video.js");
                const opened = await openVideo(made.file);
                if (!(opened.durationMs > 0) || opened.durationMs > made.durationMs) opened.durationMs = made.durationMs;
                project.made = { key, opened };
            }
            ready = { opened: project.made.opened, path: "ingest" };
        }
    } catch (error) {
        return again(error?.userMessage || GENERIC_ERROR_MESSAGE);
    }
    const { createPostStep } = await import("./post-step.js");
    const recorded = !model.clips.some((clip) => clip.library);
    Object.assign(project.post, { video: ready.opened, recorded, videoPath: ready.path, project });
    await flow.show(createPostStep(flow, {
        model: project.post,
        back: () => {
            if (untouched) ready.opened.release();
            project.post.video = null;
            return back();
        },
    }));
}

/** What the made (or recorded) video's post says of its texts. */
export const projectTexts = (project) => [...project.burned, ...videoTextPayloads(project.model.texts)];

/**
 * "Getting your video ready…": the clips play once as they are recorded
 * (post-editor-export.js), × goes back. Resolves (flow.showResult) the made
 * file, or null for ×.
 */
function createMaking(project) {
    const abort = new AbortController();
    let settle;
    let fail;
    const result = new Promise((resolve, reject) => { settle = resolve; fail = reject; });
    return {
        result,
        async enter(screen) {
            await editorStyles();
            screen.innerHTML = `<div class="fy-making" data-fy-making>
                <div class="fy-ed-videos" data-fy-making-videos></div>
                <canvas data-fy-making-canvas aria-hidden="true"></canvas>
                <div class="fy-making-dim"><span class="fy-spinner" aria-hidden="true"></span><span role="status">Getting your video ready…</span>
                    <span class="fy-making-bar" data-fy-making-bar role="progressbar" aria-label="Getting your video ready…" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0"><i></i></span></div>
                <button type="button" class="fy-round is-over-media" data-fy-making-close aria-label="${POST_COPY.close}">${POST_ICONS.close}</button>
            </div>`;
            const close = screen.querySelector("[data-fy-making-close]");
            close.addEventListener("click", () => abort.abort());
            close.focus({ preventScroll: true });
            const bar = screen.querySelector("[data-fy-making-bar]");
            const { exportVideo } = await import("./post-editor-export.js");
            exportVideo({
                model: project.model, sources: project.sources, sound: project.sound, signal: abort.signal,
                canvas: screen.querySelector("[data-fy-making-canvas]"), host: screen.querySelector("[data-fy-making-videos]"),
                onProgress: (share) => { const percent = Math.round(share * 100); bar.setAttribute("aria-valuenow", String(percent)); bar.firstElementChild.style.width = `${percent}%`; },
            }).then(settle, (error) => (error?.cancelled ? settle(null) : fail(error)));
        },
        leave() { abort.abort(); settle(null); },
    };
}

// ---- drafts ----------------------------------------------------------------------------
/** The project as a draft keeps it: its files, clips, texts and sound (post-queue.js stores it). */
export function projectRecord(project) {
    return {
        ...project.model.snapshot(), burned: project.burned, seconds: project.model.recordedSeconds,
        sources: [...project.sources.values()].map(({ id, file, library, seconds, hasAudio }) => ({ id, blob: file, name: file.name || "video", type: file.type, library, seconds, silent: hasAudio === false })),
        sound: project.sound ? { ...project.sound, playURL: null } : null,
        needsSound: project.needsSound === true,
    };
}

export async function openProject(config, record, reply) {
    const project = createProject(config, { reply });
    try {
        for (const saved of record.sources) {
            const file = new File([saved.blob], saved.name, { type: saved.type });
            project.sources.set(saved.id, await openSource(file, { id: saved.id, library: saved.library, seconds: saved.library ? null : saved.seconds, silent: saved.silent }));
        }
    } catch (error) {
        project.close();
        throw error;
    }
    const { length, clips, texts, keepsSilent } = record;
    project.model.restore({ length, clips, texts, keepsSilent });
    project.burned = record.burned || [];
    project.needsSound = record.needsSound === true;
    if (record.sound) {
        const { reopenSound } = await import("./post-sound.js");
        project.sound = reopenSound(record.sound);
    }
    return project;
}
