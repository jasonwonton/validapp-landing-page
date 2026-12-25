// Drafts (six7 ios Views/Feed/ForYou/ForYouDraftsScreen.swift,
// ViewModels/Feed/ForYouDraftsModel.swift, ForYouRecorderView+Library.swift
// saveDraft/openDraft): a carousel or a video saved with its caption, the
// challenge it answers, who can see it, the profile and who can comment;
// listed three across in the recorder's Drafts (Close, Select, Delete), opened
// back into the carousel composer or the post step. Kept in this browser's
// storage beside the posting queue (post-queue.js `drafts`), per account, and
// deleted at sign-out with it.

import { GENERIC_ERROR_MESSAGE } from "../user-message.js";
import { drafts as store } from "./post-queue.js";
import { POST_ICONS } from "./post-icons.js";
import { actionSheet, openPostSheet } from "./post-sheets.js";
import { esc } from "./view.js";

// ForYouDraftsModel.swift ForYouDraftCopy.
export const DRAFT_COPY = Object.freeze({
    title: "Drafts",
    savedWhere: "Drafts stay on this phone. Find them on your For You profile and in the camera.",
    onlyOnThisPhone: "Only you can see your drafts. They're kept on this phone and removed when you sign out.",
    empty: "Posts you save as drafts show up here.",
    cantOpen: "This draft couldn't be opened.",
    cantSave: "This draft couldn't be saved. Free up space and try again.",
    deleteMessage: "It's deleted from this phone. This can't be undone.",
    saveDraft: "Save draft",
    deleteDraft: "Delete draft",
});
export const tileLabel = (count) => `Drafts: ${count}`;
const deleteTitle = (count) => (count === 1 ? "Delete this draft?" : `Delete ${count} drafts?`);

/** "Nov 4", or "Nov 4, 2025" from another year. */
function dateLine(time, now = new Date()) {
    const date = new Date(time);
    const options = date.getFullYear() === now.getFullYear() ? { month: "short", day: "numeric" } : { month: "short", day: "numeric", year: "numeric" };
    return new Intl.DateTimeFormat(undefined, options).format(date);
}

/** "4 photos", "0:12". */
function detail(draft) {
    if (draft.kind === "carousel") return draft.photoCount === 1 ? "1 photo" : `${draft.photoCount} photos`;
    const seconds = Math.round((draft.durationMs || 0) / 1000);
    return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

const spoken = (draft) => `${draft.kind === "carousel" ? "Photo draft" : "Video draft"}, ${detail(draft)}, saved ${dateLine(draft.updatedAt)}`;

async function coverOf(model) {
    if (model.project) {
        const [clip] = model.project.model.clips;
        const source = clip && model.project.sources.get(clip.source);
        const { coverFrame } = await import("./post-editor-sources.js");
        return source ? coverFrame(source, clip.trimStart + Math.min(1, (clip.trimEnd - clip.trimStart) / 2)) : null;
    }
    const photo = model.photos?.[0];
    if (photo?.thumb) {
        // The local JPEG thumbnail is a data URL. CSP forbids fetch(data:).
        const bytes = Uint8Array.from(atob(photo.thumb.split(",")[1]), (c) => c.charCodeAt(0));
        return new Blob([bytes], { type: "image/jpeg" });
    }
    return model.video?.poster || null;
}

/**
 * Saves `model` (a carousel's or a video's) as the account's draft: its own
 * id, so one draft never saves over another. Resolves the id; rejects with
 * the iPhone's line when it can't be kept.
 */
export async function saveDraft(userId, model) {
    const id = model.draftId || model.project?.post.draftId || crypto.randomUUID();
    // A video made of clips keeps its clips, texts and sound, never the made video: it opens in the clip editor again.
    const project = model.project ? (await import("./post-project.js")).projectRecord(model.project) : null;
    const { sound } = model;
    const record = {
        id, userId, updatedAt: Date.now(),
        kind: model.video || project ? "video" : "carousel", project,
        sound: sound ? { ...sound, playURL: null } : null, keepsSilent: model.keepsSilent === true,
        // Preserve the reply restriction without storing someone else's text or handle.
        reply: model.reply ? { kind: "reply", target: model.reply.target, post_id: model.reply.post_id, comment_id: model.reply.comment_id } : null,
        caption: model.caption || "", challengeId: model.challengeId || null, audience: model.audience || null,
        identityId: model.identityId ?? null, commentsByProfile: { ...(model.commentsByProfile || {}) },
        photos: (model.photos || []).map((photo) => ({ id: photo.id, data: photo.data, size: photo.size, edit: { ...photo.edit } })),
        video: model.video && !project ? {
            file: model.video.file, name: model.video.file.name || "video", type: model.video.file.type || "video/mp4",
            recorded: model.recorded === true, durationMs: model.video.durationMs, path: model.videoPath || "direct", coverSeconds: model.video.coverSeconds ?? null, poster: model.video.poster || null,
        } : null,
        cover: await coverOf(model).catch(() => null),
    };
    try {
        await store.save(record);
    } catch (_) {
        throw Object.assign(new Error("draft not saved"), { userMessage: DRAFT_COPY.cantSave });
    }
    model.draftId = id;
    if (model.project) model.project.post.draftId = id;
    window.ValidPreferences?.haptic?.("success");
    return id;
}

export const removeDrafts = (ids) => store.remove(ids);
export const listDrafts = (userId) => store.list(userId);

/** A saved draft back into a composer's model (`project` for a video made of clips); null when it can't be read. */
export async function openDraft(userId, id, config = {}) {
    const draft = await store.get(userId, id);
    if (!draft) return null;
    const model = {
        draftId: draft.id, opensSaved: true, reply: draft.reply, caption: draft.caption, challengeId: draft.challengeId || null, audience: draft.audience,
        identityId: draft.identityId ?? undefined, commentsByProfile: { ...draft.commentsByProfile }, photos: [],
        keepsSilent: draft.keepsSilent === true,
    };
    try {
        if (draft.sound) model.sound = (await import("./post-sound.js")).reopenSound(draft.sound);
        if (draft.project) {
            const { openProject } = await import("./post-project.js");
            const { photos, sound, keepsSilent, ...post } = model;
            model.project = await openProject(config, draft.project, draft.reply);
            Object.assign(model.project.post, post);
            return model;
        }
        if (draft.kind === "carousel") {
            const { restorePhoto } = await import("./post-render.js");
            for (const saved of draft.photos) model.photos.push(await restorePhoto(saved));
            model.selectedId = model.photos[0]?.id || null;
        } else {
            const { openVideo } = await import("./post-video.js");
            const file = new File([draft.video.file], draft.video.name, { type: draft.video.type });
            model.video = await openVideo(file);
            if (!(model.video.durationMs > 0)) model.video.durationMs = draft.video.durationMs;
            model.video.coverSeconds = draft.video.coverSeconds;
            model.recorded = draft.video.recorded === true;
            model.videoPath = draft.video.path;
        }
    } catch (_) {
        if (model.photos.length) {
            const { releasePhoto } = await import("./post-render.js");
            model.photos.forEach(releasePhoto);
        }
        return null;
    }
    return model;
}

/** The recorder's Drafts button (ForYouRecorderDraftsButton): the newest cover and "Drafts". */
export function draftsButtonMarkup(list, coverURL) {
    return `<button type="button" class="fy-rec-drafts" data-fy-rec-drafts aria-label="${tileLabel(list.length)}">
        <span class="fy-rec-drafts-cover">${coverURL ? `<img src="${esc(coverURL)}" alt="">` : POST_ICONS.tray}</span>
        <span>${DRAFT_COPY.title}</span>
    </button>`;
}

/**
 * The Drafts sheet (ForYouDraftsSheet): three across, Close, Select and
 * Delete. Resolves the draft picked to open, or null.
 */
export function draftsSheet(userId) {
    let list = [];
    let selecting = false;
    let failed = false;
    const selected = new Set();
    const urls = new Map();
    const url = (draft) => {
        if (!draft.cover) return null;
        if (!urls.has(draft.id)) urls.set(draft.id, URL.createObjectURL(draft.cover));
        return urls.get(draft.id);
    };
    return openPostSheet({
        className: "fy-drafts-sheet",
        label: DRAFT_COPY.title,
        html: `<div class="fy-sheet-body fy-drafts" data-fy-drafts></div>`,
        onReady: ({ dialog, done }) => {
            const host = dialog.querySelector("[data-fy-drafts]");
            const draw = () => {
                host.innerHTML = `<div class="fy-step-sheet-bar is-sheet"><button type="button" data-fy-drafts-close>Close</button><strong>${DRAFT_COPY.title}</strong>
                        <button type="button" data-fy-drafts-select ${list.length ? "" : "disabled"}>${selecting ? "Cancel" : "Select"}</button></div>
                    <p class="fy-drafts-note">${esc(DRAFT_COPY.onlyOnThisPhone)}</p>
                    ${failed ? `<p class="fy-drafts-note" role="alert">${GENERIC_ERROR_MESSAGE}</p>` : ""}
                    <div class="fy-drafts-grid">${list.map((draft) => {
                        const on = selected.has(draft.id);
                        const cover = url(draft);
                        return `<button type="button" class="fy-draft${on ? " is-selected" : ""}" data-fy-draft="${draft.id}" aria-label="${esc(spoken(draft))}"${selecting ? ` aria-pressed="${on}"` : ""}>
                            ${cover ? `<img src="${esc(cover)}" alt="">` : `<span class="fy-draft-empty">${draft.kind === "carousel" ? POST_ICONS.stack : POST_ICONS.videoIcon}</span>`}
                            <span class="fy-draft-kind">${draft.kind === "carousel" ? POST_ICONS.photos : POST_ICONS.play}</span>
                            <span class="fy-draft-words"><b>${esc(detail(draft))}</b><small>${esc(dateLine(draft.updatedAt))}</small></span>
                            ${selecting ? `<span class="fy-draft-mark">${on ? POST_ICONS.checkOn : POST_ICONS.radioOff}</span>` : ""}
                        </button>`;
                    }).join("")}</div>
                    ${list.length || failed ? "" : `<p class="fy-drafts-empty">${esc(DRAFT_COPY.empty)}</p>`}
                    ${selecting ? `<button type="button" class="fy-drafts-delete" data-fy-drafts-delete ${selected.size ? "" : "disabled"}>${selected.size ? `Delete (${selected.size})` : "Delete"}</button>` : ""}`;
            };
            dialog.addEventListener("close", () => { for (const value of urls.values()) URL.revokeObjectURL(value); }, { once: true });
            host.addEventListener("click", async (event) => {
                if (event.target.closest("[data-fy-drafts-close]")) return done(null);
                if (event.target.closest("[data-fy-drafts-select]")) { selecting = !selecting; selected.clear(); return draw(); }
                if (event.target.closest("[data-fy-drafts-delete]")) {
                    const ids = [...selected];
                    const choice = await actionSheet({ title: deleteTitle(ids.length), message: DRAFT_COPY.deleteMessage, actions: [{ label: ids.length === 1 ? "Delete draft" : "Delete drafts", value: "delete", role: "destructive" }] });
                    if (choice !== "delete") return;
                    if (!dialog.open) return;
                    try { await removeDrafts(ids); } catch (_) { failed = true; return draw(); }
                    failed = false;
                    list = list.filter((draft) => !ids.includes(draft.id));
                    selected.clear();
                    selecting = false;
                    return draw();
                }
                const id = event.target.closest("[data-fy-draft]")?.dataset.fyDraft;
                if (!id) return;
                if (selecting) { if (selected.has(id)) selected.delete(id); else selected.add(id); return draw(); }
                done(list.find((draft) => draft.id === id) || null);
            });
            draw();
            void listDrafts(userId).then((found) => { if (dialog.open) { list = found; draw(); } }).catch(() => { failed = true; draw(); });
        },
    });
}

/** A saved post enters the editor directly, without opening the camera first. */
export async function editDraft(flow, model, back) {
    if (model.project) {
        const { createRecorder } = await import("./post-recorder.js");
        flow.onClose(model.project.close);
        const missing = model.project.needsSound ? "That sound isn't available anymore. Pick another sound to post this video." : null;
        return flow.show(createRecorder(flow, { entry: model.reply, project: model.project, edit: true, message: missing }));
    }
    if (model.video) {
        const { createPostStep } = await import("./post-step.js");
        return flow.show(createPostStep(flow, { model, back: () => { model.video.release(); return back(); } }));
    }
    const { createCarousel } = await import("./post-carousel.js");
    return flow.show(createCarousel(flow, { model, onClose: back }));
}
