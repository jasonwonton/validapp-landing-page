// The Memento share card under a full-screen Memento (ViewerMementoShareBar,
// MementoShareFlow, MementoShareCardRenderer). The row is the recap's share
// tray ("share" / "save", votes-are-in), as the owner decided for the web: a
// browser cannot open Instagram Stories, Snapchat or TikTok directly, so
// "share" hands the card and its invite link to the system share sheet
// (destination "system") and "save" saves the photo with its Valid badge
// (destination "save"). POST /memento-shares mints the link (the server's
// screening, visibility and daily limit apply); …/sent records a finished
// share, which is what the server counts.

import { COPY as TRAY_COPY, shareMethods } from "../votes-are-in/model.js";
import { shareTrayMarkup } from "../votes-are-in/view.js";

const CARD = { width: 1080, height: 1920, photo: { x: 36, y: 216, width: 1008, height: 1344 },
    title: { x: 40, y: 1574, width: 634, height: 63 }, detail: { x: 42, y: 1628, width: 632, height: 42 },
    badge: { x: 695, y: 1582, width: 345, height: 84 } };
// MementoFrameGeometry: the 1080×1440 composite and its inset (the small photo).
const FRAME = { width: 1080, height: 1440, inset: { x: 684, y: 40, width: 356, height: 475 }, insetRadius: 34, insetBorder: 11 };
const DEEP_TEAL = "rgb(6,27,29)";
const APRICOT = "rgb(255,179,97)";
const SCREENING_INTERVAL_MS = 3_000;
const SCREENING_BUDGET_MS = 30_000;
const SITE = "validapp.lol";

/** MementoShareErrorText: the server's refusals, as the share row says them. */
export function shareErrorText(error) {
    const code = error?.detail?.code || error?.code;
    if (code === "memento_share_screening") return "Your card is still getting ready. Try again in a minute.";
    if (code === "memento_share_not_visible" || code === "memento_share_no_memento") return "This Memento is no longer available to share.";
    if (code === "memento_share_held") return "This Memento can't be shared outside Valid.";
    if (code === "memento_share_limit") return "You’ve reached your share limit. Try again later.";
    return error?.detail?.message || error?.message || "Couldn't load this Memento. Try again.";
}

/** MementoShareCardContent.Caption.detail: "4:12 PM · On time". */
export function cardDetail({ postedAt, ledgerDate, tag }) {
    let date = null;
    if (postedAt && !Number.isNaN(Date.parse(postedAt))) {
        date = new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" }).format(new Date(postedAt));
    } else if (/^\d{4}-\d{2}-\d{2}$/.test(ledgerDate || "")) {
        date = new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric" }).format(new Date(`${ledgerDate}T12:00:00`));
    }
    const status = tag?.status === "on_time" ? "On time" : tag?.status === "late" ? "Late" : null;
    return [date, status].filter(Boolean).join(" · ") || null;
}

/** ValidBadge.handle: "@name", or null. */
export function badgeHandle(username) {
    const trimmed = String(username || "").trim();
    if (!trimmed) return null;
    return trimmed.startsWith("@") ? trimmed : `@${trimmed}`;
}

/**
 * MementoShareFaceCheck.decide. A scan is `{ all, outsideInset }` (face
 * boxes in one composite, and those outside its inset); a detection that could
 * not run counts as one face over the whole photo, outside the inset, so it
 * asks, as on the iPhone (`detect`'s failure path).
 * Orientation known: the back-big composite's faces outside its inset (the
 * inset is the sender's own selfie) are bystanders. Unknown: both scans; the
 * sender's face shows twice (big in one composite, inset in the other), so
 * anything past that asks, and "Selfie only" is never offered.
 */
export function faceDecision({ frontIsPrimary, primary, swapped = null }) {
    // A browser usually cannot look (no FaceDetector): a scan that did not run
    // always asks, never passes as "only the selfie".
    if (primary?.failed || swapped?.failed) return { ask: true, options: typeof frontIsPrimary === "boolean" ? ["selfie", "blur"] : ["blur"] };
    if (typeof frontIsPrimary === "boolean") {
        const back = frontIsPrimary ? (swapped ?? primary) : primary;
        return back.outsideInset.length ? { ask: true, options: ["selfie", "blur"] } : { ask: false };
    }
    const total = primary.all.length + (swapped?.all.length ?? 0);
    const outside = primary.outsideInset.length + (swapped?.outsideInset.length ?? 0);
    const onlyTheSelfie = swapped == null ? total <= 1 : total <= 2 && outside <= 1;
    return onlyTheSelfie ? { ask: false } : { ask: true, options: ["blur"] };
}

/** MementoShareFaceCheck.facesToBlur: the bystanders on the back-big card, every face otherwise. */
export function facesToBlur({ frontIsPrimary, showingSwapped, scan }) {
    return frontIsPrimary === showingSwapped ? scan.outsideInset : scan.all;
}

// The tray's look is the recap's own stylesheet.
const STYLESHEETS = [new URL("../votes-are-in/styles.css", import.meta.url).href, new URL("./share.css", import.meta.url).href];
let stylesheet = null;
function ensureStylesheets() {
    stylesheet ||= Promise.all(STYLESHEETS.map((href) => new Promise((resolve) => {
        if ([...document.querySelectorAll("link[rel=stylesheet]")].some((link) => link.href === href)) return resolve();
        const link = document.createElement("link");
        link.rel = "stylesheet";
        link.href = href;
        link.addEventListener("load", resolve, { once: true });
        link.addEventListener("error", resolve, { once: true });
        document.head.append(link);
    })));
    return stylesheet;
}

const escapeHTML = (value) => String(value ?? "").replace(/[&<>'"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", "'": "&#39;", '"': "&quot;" })[c]);

export async function loadImage(url) {
    if (!url) return null;
    try {
        const response = await fetch(url, { credentials: "omit", mode: "cors" });
        if (!response.ok) return null;
        return await createImageBitmap(await response.blob());
    } catch (_) {
        return null;
    }
}

/**
 * One composite's faces (FaceDetector where the browser has it). No detector,
 * or a failed detection: one face over the whole photo, outside the inset.
 */
async function scanFaces(image) {
    if (!image) return null;
    const whole = [{ x: 0, y: 0, width: image.width, height: image.height, whole: true }];
    if (typeof globalThis.FaceDetector !== "function") return { all: whole, outsideInset: whole, failed: true };
    try {
        const faces = await new globalThis.FaceDetector({ fastMode: false, maxDetectedFaces: 20 }).detect(image);
        const scale = image.width / FRAME.width;
        const inset = { x: FRAME.inset.x * scale, y: FRAME.inset.y * scale, width: FRAME.inset.width * scale, height: FRAME.inset.height * scale };
        const all = faces.map((face) => ({ x: face.boundingBox.x, y: face.boundingBox.y, width: face.boundingBox.width, height: face.boundingBox.height }));
        const outsideInset = all.filter((box) => {
            const cx = box.x + box.width / 2, cy = box.y + box.height / 2;
            return !(cx >= inset.x && cx <= inset.x + inset.width && cy >= inset.y && cy <= inset.y + inset.height);
        });
        return { all, outsideInset };
    } catch (_) {
        return { all: whole, outsideInset: whole, failed: true };
    }
}

function canvasOf(width, height) {
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    return canvas;
}

function roundedRect(context, x, y, width, height, radius) {
    context.beginPath();
    context.roundRect(x, y, width, height, radius);
}

/** MementoShareFaceCheck.blurring: each face (grown a quarter) blurred; a failed scan's face is the whole photo. */
function blurred(image, faces) {
    const canvas = canvasOf(image.width, image.height);
    const context = canvas.getContext("2d");
    context.drawImage(image, 0, 0);
    const soft = canvasOf(image.width, image.height);
    const softContext = soft.getContext("2d");
    softContext.filter = `blur(${Math.max(24, image.width / 30)}px)`;
    softContext.drawImage(image, 0, 0);
    const regions = faces;
    for (const face of regions) {
        context.save();
        if (face.whole) context.rect(0, 0, image.width, image.height);
        else {
            context.beginPath();
            context.ellipse(face.x + face.width / 2, face.y + face.height / 2, face.width * 0.75, face.height * 0.75, 0, 0, Math.PI * 2);
        }
        context.clip();
        context.drawImage(soft, 0, 0);
        context.restore();
    }
    return canvas;
}

/** MementoShareFaceCheck.selfieOnly: the selfie-big composite with its inset (the back photo) covered. */
function selfieOnly(image) {
    const canvas = canvasOf(image.width, image.height);
    const context = canvas.getContext("2d");
    context.drawImage(image, 0, 0);
    const scale = image.width / FRAME.width;
    const border = FRAME.insetBorder * scale;
    const x = FRAME.inset.x * scale - border, y = FRAME.inset.y * scale - border;
    const width = FRAME.inset.width * scale + border * 2, height = FRAME.inset.height * scale + border * 2;
    context.fillStyle = DEEP_TEAL;
    roundedRect(context, x, y, width, height, (FRAME.insetRadius + FRAME.insetBorder) * scale);
    context.fill();
    context.font = `${Math.round(FRAME.inset.width * scale * 0.3)}px system-ui, sans-serif`;
    context.textAlign = "center";
    context.textBaseline = "middle";
    context.fillText("\u{1F933}", x + width / 2, y + height / 2);
    return canvas;
}

function fitFont(context, text, size, width) {
    context.font = `${size}px Jua, system-ui, sans-serif`;
    const measured = context.measureText(text).width;
    const fitted = Math.max(size * 0.62, size * Math.min(1, width / Math.max(1, measured)));
    context.font = `${fitted}px Jua, system-ui, sans-serif`;
    return fitted;
}

function drawLine(context, text, size, color, rect) {
    fitFont(context, text, size, rect.width);
    let line = text;
    while (line.length > 1 && context.measureText(line).width > rect.width) line = `${line.slice(0, -2)}…`;
    context.fillStyle = color;
    context.textAlign = "left";
    context.textBaseline = "middle";
    context.fillText(line, rect.x, rect.y + rect.height / 2);
}

/** ValidBadge, dark glass: the logo, the handle (own Memento only) and validapp.lol. */
function drawBadge(context, logo, handle, { right, centerY, light = false }) {
    const height = handle ? 84 : 60;
    context.font = `${handle ? 30 : 26}px Jua, system-ui, sans-serif`;
    const nameWidth = handle ? Math.min(220, context.measureText(handle).width) : 0;
    context.font = "22px Jua, system-ui, sans-serif";
    const siteWidth = context.measureText(SITE).width;
    const logoSize = height - 24;
    const width = 12 + logoSize + 10 + Math.max(nameWidth, siteWidth) + 18;
    const x = right - width, y = Math.round(centerY - height / 2);
    context.fillStyle = light ? "rgba(255,255,255,.7)" : "rgba(33,29,26,.55)";
    roundedRect(context, x, y, width, height, height / 2);
    context.fill();
    context.strokeStyle = light ? "rgba(33,29,26,.14)" : "rgba(255,255,255,.22)";
    context.lineWidth = 2;
    context.stroke();
    if (logo) context.drawImage(logo, x + 12, y + 12, logoSize, logoSize);
    const textX = x + 12 + logoSize + 10;
    context.fillStyle = light ? "rgb(33,29,26)" : "#fff";
    context.textAlign = "left";
    context.textBaseline = "middle";
    if (handle) {
        context.font = "30px Jua, system-ui, sans-serif";
        let name = handle;
        while (name.length > 2 && context.measureText(name).width > nameWidth) name = `${name.slice(0, -2)}…`;
        context.fillText(name, textX, y + height * 0.36);
        context.font = "22px Jua, system-ui, sans-serif";
        context.globalAlpha = 0.8;
        context.fillText(SITE, textX, y + height * 0.72);
        context.globalAlpha = 1;
    } else {
        context.font = "26px Jua, system-ui, sans-serif";
        context.fillText(SITE, textX, y + height / 2);
    }
}

/** MementoShareCardRenderer.render: 1080×1920, the photo, "Memento" (or a Hangout's title), its time and the badge. */
export function drawCard(photo, { title: words = "Memento", detail, handle, logo }) {
    const canvas = canvasOf(CARD.width, CARD.height);
    const context = canvas.getContext("2d");
    context.fillStyle = DEEP_TEAL;
    context.fillRect(0, 0, CARD.width, CARD.height);
    // A tiny colour sample of this photo extends it into the card.
    context.globalAlpha = 0.28;
    context.imageSmoothingQuality = "high";
    context.drawImage(photo, 0, 0, 3, 4, 0, 0, CARD.width, CARD.height);
    context.globalAlpha = 1;
    const fade = context.createLinearGradient(0, 0, 0, CARD.height);
    fade.addColorStop(0, "rgba(6,27,29,.1)");
    fade.addColorStop(1, DEEP_TEAL);
    context.fillStyle = fade;
    context.fillRect(0, 0, CARD.width, CARD.height);
    const box = CARD.photo;
    const scale = Math.min(box.width / photo.width, box.height / photo.height);
    const width = photo.width * scale, height = photo.height * scale;
    const x = box.x + (box.width - width) / 2, y = box.y + (box.height - height) / 2;
    context.save();
    roundedRect(context, x, y, width, height, 22);
    context.clip();
    context.drawImage(photo, x, y, width, height);
    context.restore();
    const title = detail ? CARD.title : { ...CARD.title, y: CARD.title.y + 19 };
    drawLine(context, words, 58, "#fff", title);
    if (detail) drawLine(context, detail, 36, APRICOT, CARD.detail);
    drawBadge(context, logo, handle, { right: CARD.badge.x + CARD.badge.width, centerY: CARD.badge.y + CARD.badge.height / 2 });
    return canvas;
}

/** MementoBadge.saved: the photo as saved, with the badge in its lower corner. */
function stampedPhoto(photo, { handle, logo }) {
    const canvas = canvasOf(photo.width, photo.height);
    const context = canvas.getContext("2d");
    context.drawImage(photo, 0, 0);
    const scale = photo.width / FRAME.width;
    context.save();
    context.scale(scale, scale);
    drawBadge(context, logo, handle, { right: FRAME.width - 32, centerY: photo.height / scale - 70 });
    context.restore();
    return canvas;
}

export const canvasFile = (canvas, name) => new Promise((resolve, reject) => canvas.toBlob((blob) => (blob
    ? resolve(new File([blob], name, { type: "image/jpeg" }))
    : reject(new Error("Couldn't prepare this Memento. Try again."))), "image/jpeg", 0.9));

export function download(file) {
    const url = URL.createObjectURL(file);
    const link = document.createElement("a");
    link.href = url;
    link.download = file.name;
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// mementoFaceChoice: "There are other faces in this Memento".
function askFaces(options, signal) {
    return new Promise((resolve) => {
        const dialog = document.createElement("dialog");
        dialog.className = "ui-sheet memento-face-choice";
        dialog.setAttribute("aria-labelledby", "mementoFaceChoiceTitle");
        dialog.innerHTML = `<div class="memento-face-choice-card"><h2 id="mementoFaceChoiceTitle">There are other faces in this Memento</h2>${options.includes("selfie") ? `<button type="button" data-face-choice="selfie">Selfie only</button>` : ""}<button type="button" data-face-choice="blur">Blur faces</button><button type="button" class="cancel" data-face-choice="">Cancel</button></div>`;
        let result = null;
        dialog.addEventListener("click", (event) => {
            const button = event.target.closest("[data-face-choice]");
            if (button) { result = button.dataset.faceChoice || null; dialog.close(); }
            else if (event.target === dialog) dialog.close();
        });
        const dismiss = () => dialog.close();
        signal.addEventListener("abort", dismiss, { once: true });
        dialog.addEventListener("close", () => {
            signal.removeEventListener("abort", dismiss);
            dialog.remove();
            resolve(result);
        }, { once: true });
        document.body.append(dialog);
        dialog.showModal();
    });
}

/**
 * The share row for one Memento.
 * @param {object} options
 * @param {HTMLElement} options.host where the row is drawn.
 * @param {object} options.api
 * @param {string} options.userId the viewer.
 * @param {string | null} options.username the viewer's username (their badge on their own Memento only).
 * @param {{ ownerId: string, ledgerDate: string, primaryURL: string, swappedURL?: string | null, postedAt?: string | null, tag?: object | null }} options.source
 * @param {() => boolean} [options.isCurrent]
 * @param {() => boolean} [options.showsSwapped]
 * @returns {Promise<{ refresh(): void, destroy(): void } | null>}
 */
export async function mountShareRow({ host, api, userId, username, source, isCurrent = () => true, showsSwapped = () => false, nav = globalThis.navigator }) {
    await ensureStylesheets();
    if (!isCurrent()) return null;
    const controller = new AbortController();
    const current = () => !controller.signal.aborted && isCurrent();
    const state = { working: null, message: "", error: false, saved: new Set() };
    // Which methods this browser has, judged on a sample file of the card's type.
    const methods = shareMethods(nav, new File([new Blob([""], { type: "image/jpeg" })], "memento.jpg", { type: "image/jpeg" }));
    const own = String(source.ownerId) === String(userId);
    const handle = own ? badgeHandle(username) : null;

    function render() {
        if (!current()) return;
        const note = state.message || (!state.working && state.saved.has(showsSwapped()) ? TRAY_COPY.saved : "");
        host.innerHTML = `<div class="memento-share-row">${note ? `<p class="memento-share-message${state.error ? " error" : ""}" role="status">${escapeHTML(note)}</p>` : ""}${shareTrayMarkup({
            label: TRAY_COPY.share, shareLabel: TRAY_COPY.share, saveLabel: TRAY_COPY.save, methods,
            sharing: Boolean(state.working), busyMethod: state.working, action: "memento-share",
        })}</div>`;
    }

    async function createShare(destination) {
        const started = Date.now();
        while (current()) {
            try {
                return await api.createMementoShare(userId, {
                    destination, timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC",
                    ledger_date: source.ledgerDate, owner_user_id: own ? null : source.ownerId,
                });
            } catch (error) {
                const screening = (error?.detail?.code || error?.code) === "memento_share_screening";
                if (!screening || Date.now() - started + SCREENING_INTERVAL_MS > SCREENING_BUDGET_MS || !current()) throw error;
                state.message = "Getting your card ready…";
                state.error = false;
                render();
                await new Promise((resolve) => setTimeout(resolve, SCREENING_INTERVAL_MS));
            }
        }
    }

    async function run(method) {
        if (state.working || !current()) return;
        const destination = method === "save" ? "save" : "system";
        // Match the visible side at the tap, even if screening takes a while.
        const saveSwapped = showsSwapped();
        state.working = method;
        state.message = "";
        state.error = false;
        render();
        try {
            const share = await createShare(destination);
            if (!current()) return;
            state.message = "";
            // Older servers can accept the request but only authorize the caller's own photo.
            if (String(share.owner_user_id ?? userId) !== String(source.ownerId)) throw Object.assign(new Error(""), { code: "memento_share_not_visible" });
            if (share.ledger_date && share.ledger_date !== source.ledgerDate) throw Object.assign(new Error(""), { code: "memento_share_not_visible" });
            const frontIsPrimary = typeof share.front_is_primary === "boolean" ? share.front_is_primary : null;
            if (frontIsPrimary === true && !source.swappedURL) throw new Error("Couldn't load the back photo. Reopen this Memento and try again.");
            // Cards always lead with the back camera. Save follows the viewer.
            const [primary, swapped, logo] = await Promise.all([loadImage(source.primaryURL), loadImage(source.swappedURL), loadImage(new URL("../assets/valid_logo.png", document.baseURI).href)]);
            const selfieBig = frontIsPrimary === true ? primary : frontIsPrimary === false ? swapped : null;
            const showingSwapped = destination === "save" ? saveSwapped : frontIsPrimary === true;
            const picture = showingSwapped ? swapped : primary;
            if (!picture) throw new Error("Couldn't load this Memento. Try again.");
            let photo = picture;
            const [primaryScan, swappedScan] = await Promise.all([scanFaces(primary), scanFaces(swapped)]);
            if (!current()) return;
            if (!primaryScan || (showingSwapped && !swappedScan)) throw new Error("Couldn't load this Memento. Try again.");
            const decision = faceDecision({ frontIsPrimary, primary: primaryScan, swapped: swappedScan });
            if (decision.ask) {
                const options = decision.options.filter((option) => option !== "selfie" || selfieBig);
                const choice = await askFaces(options, controller.signal);
                if (!choice || !current()) return;
                const scan = showingSwapped ? swappedScan : primaryScan;
                photo = choice === "selfie" ? selfieOnly(selfieBig) : blurred(picture, facesToBlur({ frontIsPrimary, showingSwapped, scan }));
            }
            const canvas = destination === "save"
                ? stampedPhoto(photo, { handle, logo })
                : drawCard(photo, { detail: cardDetail({ postedAt: source.postedAt, ledgerDate: source.ledgerDate, tag: share.memento_time || source.tag }), handle, logo });
            const file = await canvasFile(canvas, "memento.jpg");
            if (!current()) return;
            let finished = false;
            if (destination === "system" && methods.includes("share")) {
                try {
                    const text = `Memento on Valid \u{1F4F8} ${share.share_url}`;
                    await nav.share(nav.canShare?.({ files: [file], text }) ? { files: [file], text } : { files: [file] });
                    finished = true;
                } catch (error) {
                    if (!current() || error?.name === "AbortError") return;
                    if (error?.name !== "NotAllowedError" && error?.name !== "TypeError") throw error;
                    download(file);
                    finished = true;
                }
            } else {
                download(file);
                finished = true;
            }
            if (finished) {
                window.ValidPreferences?.haptic?.("success");
                if (destination === "save") state.saved.add(saveSwapped);
                else state.message = TRAY_COPY.sharedNote;
                await api.markMementoShareSent(userId, share.share_id).catch(() => null);
            }
        } catch (error) {
            window.ValidPreferences?.haptic?.("error");
            state.message = shareErrorText(error);
            state.error = true;
        } finally {
            state.working = null;
            render();
        }
    }

    const onClick = (event) => {
        const button = event.target.closest('[data-votes-action="memento-share"]');
        if (button && !button.disabled) void run(button.dataset.method);
    };
    host.addEventListener("click", onClick);
    render();
    return {
        refresh: render,
        destroy() {
            controller.abort();
            host.removeEventListener("click", onClick);
            host.innerHTML = "";
        },
    };
}
