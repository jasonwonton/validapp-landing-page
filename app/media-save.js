// A copy of someone's photo or video on this device (Memories, a chat's
// viewer): the bytes, the caption drawn on a photo, and the hand-over.
import { confirmSheet } from "./ui-dialogs.js";

export function extensionFor(type) {
    if (/png/.test(type)) return "png";
    if (/webp/.test(type)) return "webp";
    if (/svg/.test(type)) return "svg";
    if (/quicktime/.test(type)) return "mov";
    if (/video/.test(type)) return "mp4";
    return "jpg";
}

export async function mediaBlob(url) {
    if (String(url).startsWith("data:")) {
        const [header, body = ""] = String(url).split(",", 2);
        const type = header.slice(5).split(";")[0] || "application/octet-stream";
        if (/;base64/i.test(header)) {
            const binary = atob(body);
            return new Blob([Uint8Array.from(binary, (character) => character.charCodeAt(0))], { type });
        }
        return new Blob([decodeURIComponent(body)], { type });
    }
    const response = await fetch(url, { credentials: "omit", cache: "no-store" });
    if (!response.ok) {
        const error = new Error("Couldn’t download this. Please try again.");
        error.status = response.status;
        throw error;
    }
    return response.blob();
}

// Captions were placed on a full-screen preview; draw them the same way
// (white on a dark pill) so the saved photo matches what the viewer shows.
export async function withCaptions(file, overlays) {
    if (!overlays?.length || typeof createImageBitmap !== "function" || /svg/.test(file.type)) return file;
    const bitmap = await createImageBitmap(file);
    const canvas = document.createElement("canvas");
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    const context = canvas.getContext("2d");
    context.drawImage(bitmap, 0, 0);
    bitmap.close?.();
    const size = Math.max(14, Math.round(canvas.width * 0.045));
    context.font = `800 ${size}px system-ui, sans-serif`;
    context.textAlign = "center";
    context.textBaseline = "middle";
    for (const overlay of overlays) {
        const text = String(overlay.text || "").trim();
        if (!text) continue;
        const x = Number(overlay.x ?? 0.5) * canvas.width;
        const y = Number(overlay.y ?? 0.5) * canvas.height;
        const width = Math.min(canvas.width * 0.84, context.measureText(text).width + size);
        const height = size * 1.6;
        context.fillStyle = "rgba(5,9,20,.64)";
        context.beginPath();
        context.roundRect?.(x - width / 2, y - height / 2, width, height, size * 0.45);
        if (!context.roundRect) context.rect(x - width / 2, y - height / 2, width, height);
        context.fill();
        context.fillStyle = "#fff";
        context.fillText(text, x, y, canvas.width * 0.84 - size);
    }
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.92));
    return blob ? new File([blob], file.name.replace(/\.\w+$/, ".jpg"), { type: "image/jpeg" }) : file;
}

function downloadFile(file) {
    const url = URL.createObjectURL(file);
    const link = document.createElement("a");
    link.href = url;
    link.download = file.name;
    link.hidden = true;
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1500);
}

/** The share sheet where the browser has one (Save Image on iPhone), else a download. False when not saved. */
export async function saveFiles(files, { video = false } = {}) {
    if (!navigator.share || !navigator.canShare?.({ files })) {
        files.forEach(downloadFile);
        return true;
    }
    try {
        await navigator.share({ files });
    } catch (error) {
        // The download took long enough that the tap no longer counts;
        // ask for one more tap to open the share sheet.
        if (error?.name !== "NotAllowedError") throw error;
        const ready = await confirmSheet({
            title: video ? "Your video is ready" : "Your photo is ready",
            confirmLabel: "Save", cancelLabel: "Not now",
        });
        if (!ready) return false;
        await navigator.share({ files });
    }
    return true;
}
