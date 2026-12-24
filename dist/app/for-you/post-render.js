// The carousel's photos, as the iPhone renders them
// (six7 ios Services/Feed/ForYouCarouselRender.swift): every photo is drawn
// on the post's 1,080 × 1,920 frame, turned, fitted or filled, zoomed and
// moved, with its look, on black; the preview and the post use the same
// drawing. A photo is re-encoded through a canvas, so what is sent is
// always a JPEG with no metadata (never HEIC, PNG or WebP), within the
// app's photo budget (camera/photo-pipeline.js, iOS ChatPhotoProcessor).

import { canvasBlob, chatPhotoProfile, decodePhoto, encodeWithBudget, imageSize, renderPhoto } from "../camera/photo-pipeline.js";
import { REVIEW_FILTERS, applyReviewFilter } from "../camera/review-filters.js";
import { CANVAS, fitsByDefault, newEdit, placement } from "./post-model.js";
import { burnTexts, readyFonts } from "./post-text-render.js";

const PREVIEW_EDGE = 1280;
const THUMB = { width: 112, height: 140 };

export const LOOKS = REVIEW_FILTERS;
const lookOf = (id) => REVIEW_FILTERS.find((filter) => filter.id === id) || REVIEW_FILTERS[0];

function canvas(width, height) {
    const element = document.createElement("canvas");
    element.width = Math.max(1, Math.round(width));
    element.height = Math.max(1, Math.round(height));
    return element;
}

function scaledCopy(source, edge) {
    const { width, height } = imageSize(source);
    const scale = Math.min(1, edge / Math.max(width, height));
    const copy = canvas(width * scale, height * scale);
    const context = copy.getContext("2d");
    context.imageSmoothingQuality = "high";
    context.drawImage(source, 0, 0, copy.width, copy.height);
    return copy;
}

/**
 * A picked photo, ready for the composer: its upright pixels kept as a JPEG
 * (the iPhone keeps the prepared photo, `ChatPhotoProcessor.prepare`), a
 * preview copy to draw from, a strip thumbnail, and Fit or Fill by its shape.
 */
export async function addPhoto(file, config) {
    const profile = chatPhotoProfile(config);
    const decoded = await decodePhoto(file);
    try {
        const normalized = renderPhoto(decoded.image, { maxDimension: profile.maxDimension });
        const size = { width: normalized.width, height: normalized.height };
        const data = await canvasBlob(normalized, profile.quality);
        const preview = scaledCopy(normalized, PREVIEW_EDGE);
        normalized.width = normalized.height = 0;
        const photo = { id: crypto.randomUUID(), data, size, preview, looks: new Map(), edit: { ...newEdit(), fits: fitsByDefault(size.width, size.height) } };
        photo.thumb = thumbnail(photo);
        return photo;
    } finally {
        decoded.release();
    }
}

/** The preview source with the photo's look on it (cached per look). */
function previewSource(photo) {
    const look = photo.edit.look || "none";
    if (look === "none") return photo.preview;
    if (!photo.looks.has(look)) {
        const graded = scaledCopy(photo.preview, PREVIEW_EDGE);
        applyReviewFilter(graded, lookOf(look));
        photo.looks.set(look, graded);
    }
    return photo.looks.get(look);
}

/** Draws `source` (`full` its upright size) on `target` as the post frame shows it. */
function compose(target, source, full, edit) {
    const context = target.getContext("2d", { alpha: false });
    const ratio = target.width / CANVAS.width;
    context.save();
    context.fillStyle = "#000";
    context.fillRect(0, 0, target.width, target.height);
    const { cx, cy, scale, turns } = placement(full, edit);
    context.translate(cx * ratio, cy * ratio);
    context.rotate((turns * Math.PI) / 2);
    const drawnWidth = full.width * scale * ratio;
    const drawnHeight = full.height * scale * ratio;
    context.imageSmoothingQuality = "high";
    context.drawImage(source, -drawnWidth / 2, -drawnHeight / 2, drawnWidth, drawnHeight);
    context.restore();
}

/**
 * The photo as it will post, drawn into a 9:16 canvas of any size (a page, a
 * thumbnail). `texts`: its texts burned in too (the composer draws them live
 * instead, so they can be taken and moved).
 */
export function drawPreview(target, photo, edit = photo.edit, { texts = false } = {}) {
    compose(target, previewSource(photo), photo.size, edit);
    if (texts && edit.texts?.length) burnTexts(target.getContext("2d"), edit.texts, target.width, target.height);
}

/** A photo saved in a draft, ready for the composer again (its kept JPEG, size and edits). */
export async function restorePhoto(saved) {
    const decoded = await decodePhoto(saved.data);
    try {
        const preview = scaledCopy(decoded.image, PREVIEW_EDGE);
        const photo = { id: saved.id, data: saved.data, size: saved.size, preview, looks: new Map(), edit: { ...saved.edit } };
        photo.thumb = thumbnail(photo);
        return photo;
    } finally {
        decoded.release();
    }
}

function thumbnail(photo) {
    const target = canvas(THUMB.width, THUMB.height);
    const context = target.getContext("2d");
    const source = photo.preview;
    const { width, height } = imageSize(source);
    const scale = Math.max(target.width / width, target.height / height);
    context.drawImage(source, (target.width - width * scale) / 2, (target.height - height * scale) / 2, width * scale, height * scale);
    return target.toDataURL("image/jpeg", 0.8);
}

/** Frees a photo's pixels (removed, posted or discarded). */
export function releasePhoto(photo) {
    for (const copy of [photo.preview, ...photo.looks.values()]) if (copy) copy.width = copy.height = 0;
    photo.looks.clear();
}

/**
 * The photo as posted: 1,080 × 1,920, from the kept full-size pixels, the
 * look applied to the photo before it is placed (as Core Image does), then
 * encoded within the photo budget. Resolves a JPEG Blob.
 */
export async function renderPosted(photo, config) {
    const profile = chatPhotoProfile(config);
    const decoded = await decodePhoto(photo.data);
    let source = null;
    const target = canvas(CANVAS.width, CANVAS.height);
    try {
        source = scaledCopy(decoded.image, Math.max(photo.size.width, photo.size.height));
        applyReviewFilter(source, lookOf(photo.edit.look));
        compose(target, source, photo.size, photo.edit);
        if (photo.edit.texts?.length) {
            await readyFonts();
            burnTexts(target.getContext("2d"), photo.edit.texts, target.width, target.height);
        }
        const encoded = await encodeWithBudget(target, profile);
        return encoded.blob.type === "image/jpeg" ? encoded.blob : new Blob([encoded.blob], { type: "image/jpeg" });
    } finally {
        decoded.release();
        if (source) source.width = source.height = 0;
        target.width = target.height = 0;
    }
}

/**
 * A photo from the camera's send sheet, as the iPhone posts it (sized as a
 * Story is, not re-framed): redrawn through a canvas (no metadata) and
 * encoded as a JPEG within the photo budget.
 */
export async function renderCapturedPhoto(file, config) {
    const profile = chatPhotoProfile(config);
    const decoded = await decodePhoto(file);
    try {
        const canvas = renderPhoto(decoded.image, { maxDimension: profile.maxDimension });
        try {
            const encoded = await encodeWithBudget(canvas, profile);
            return encoded.blob.type === "image/jpeg" ? encoded.blob : new Blob([encoded.blob], { type: "image/jpeg" });
        } finally {
            canvas.width = canvas.height = 0;
        }
    } finally {
        decoded.release();
    }
}
