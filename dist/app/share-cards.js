// Story-sized share images for polls, Ask Me replies, Ask Me links and the
// votes are in. Loaded on demand the first time someone shares, so it stays
// out of the startup shell.
import { showToast } from "./toast.js";
import { COPY, initials, pickedMe } from "./votes-are-in/model.js";

let api = null;
let state = null;
let displayName = (profile) => profile?.first_name || "";
let formatVoterDemographicsStatement = () => "Poll";

export function configureShareCards(context) {
    ({ api, state, displayName, formatVoterDemographicsStatement } = context);
}

// Keep image generation and retries together. A retry needs the original File
// synchronously on the new tap, even if preparing it took several seconds.
export async function shareDetailImage({ item, reply, platform, label, imageOnly, linkCopy, pollURL }, view, files) {
    const { current, busy, finish, status, message } = view;
    const { copyShareLink, downloadShareFile } = files;
    const file = await (reply ? createAnonymousAnswerShareFile(item, reply.answer, platform) : createPollShareFile(item));
    if (!current()) return;
    const payload = { files: [file] };
    const supported = navigator.share && navigator.canShare?.(payload);
    const copied = await (linkCopy || (!reply && !supported && copyShareLink(pollURL)));
    if (!current()) return;
    if (!imageOnly) {
        payload.title = reply?.answer ? `Share your Valid reply to ${label}` : `Share to ${label}`;
        if (!reply) payload.text = `A poll on Valid · ${pollURL}`;
    }

    function download() {
        if (!current()) return;
        downloadShareFile(file);
        if (!reply && !imageOnly) {
            showToast(copied ? "Image saved • Link copied" : "Image saved");
            finish(copied ? `Poll photo saved and link copied. Open ${label} to post it.` : `Poll photo saved. Open ${label} to post it.`);
            return;
        }
        if (copied) reply?.linkCopied();
        message.textContent = `Download started. Choose the image in ${label}.`;
        status.replaceChildren(message);
    }

    function offerImage(retry) {
        message.textContent = retry ? "Your image is ready." : `Download the image and open it in ${label}.`;
        const actions = document.createElement("span");
        actions.className = "ui-sheet-actions";
        actions.innerHTML = '<button type="button" class="secondary-button">Download image</button><button type="button" class="primary-button">Share image</button>';
        const [save, share] = actions.children;
        save.addEventListener("click", download);
        if (retry) share.addEventListener("click", () => void handoff(false));
        else {
            share.textContent = "Cancel";
            share.addEventListener("click", () => finish());
        }
        status.replaceChildren(message, actions);
        status.scrollIntoView({ block: "center" });
    }

    async function handoff(first) {
        if (!current()) return;
        status.replaceChildren(message);
        message.textContent = copied ? `Link copied. Choose ${label} in the share sheet, then paste it.` : `Choose ${label} in the share sheet.`;
        if (!first) busy(true);
        try {
            await navigator.share(payload);
        } catch (error) {
            if (!current()) return;
            if (error.name === "AbortError") finish();
            else offerImage(first && error.name === "NotAllowedError");
            return;
        } finally {
            if (!first) busy(false);
        }
        if (!current()) return;
        finish();
        if (reply) {
            if (copied) reply.linkCopied();
            reply.handedOff(copied, file);
        } else showToast(copied ? "Poll photo shared • Link copied" : "Poll photo shared");
    }

    if (supported) await handoff(true);
    else download();
}

function canvasRoundedRect(context, x, y, width, height, radius) {
    const corner = Math.min(radius, width / 2, height / 2);
    context.beginPath();
    context.moveTo(x + corner, y);
    context.arcTo(x + width, y, x + width, y + height, corner);
    context.arcTo(x + width, y + height, x, y + height, corner);
    context.arcTo(x, y + height, x, y, corner);
    context.arcTo(x, y, x + width, y, corner);
    context.closePath();
}

function canvasTextLines(context, text, maxWidth, maxLines = Infinity) {
    const words = String(text || "").trim().split(/\s+/).filter(Boolean);
    if (!words.length) return [];
    const lines = [];
    let current = words.shift();
    for (const word of words) {
        const candidate = `${current} ${word}`;
        if (context.measureText(candidate).width <= maxWidth || !current) current = candidate;
        else {
            lines.push(current);
            current = word;
        }
    }
    lines.push(current);
    if (lines.length <= maxLines) return lines;
    const visible = lines.slice(0, maxLines);
    let last = visible[maxLines - 1];
    while (last && context.measureText(`${last}…`).width > maxWidth) last = last.slice(0, -1);
    visible[maxLines - 1] = `${last}…`;
    return visible;
}

function drawCenteredCanvasText(context, text, centerX, top, maxWidth, lineHeight, maxLines = Infinity) {
    const lines = canvasTextLines(context, text, maxWidth, maxLines);
    context.textAlign = "center";
    context.textBaseline = "top";
    lines.forEach((line, index) => context.fillText(line, centerX, top + index * lineHeight));
    return top + lines.length * lineHeight;
}

export async function loadShareArtwork(url) {
    if (!url) return Promise.resolve(null);
    try {
        const response = await fetch(url, { credentials: "omit", mode: "cors" });
        if (response.ok) {
            const objectURL = URL.createObjectURL(await response.blob());
            const image = await new Promise((resolve) => {
                const candidate = new Image();
                candidate.onload = () => resolve(candidate);
                candidate.onerror = () => resolve(null);
                candidate.src = objectURL;
            });
            URL.revokeObjectURL(objectURL);
            if (image) return image;
        }
    } catch (_) {
        // The direct image path below still works for same-origin and CORS-enabled assets.
    }
    return new Promise((resolve) => {
        const image = new Image();
        image.crossOrigin = "anonymous";
        image.onload = () => resolve(image);
        image.onerror = () => resolve(null);
        image.src = url;
    });
}

function pollShareArtworkFallback(url) {
    // Use the existing public-image API, never a general-purpose URL proxy.
    const source = new URL(url, location.href);
    if (source.protocol !== "https:" || source.username || source.password || source.port
        || !["validappcdn.com", "media.six7.lol", "staging.validappcdn.com"].includes(source.hostname)) return null;
    let key;
    try { key = decodeURIComponent(source.pathname.slice(1)); } catch (_) { return null; }
    if (!/^(questions\/images|question-images)\//.test(key) || key.length > 512
        || key.includes("\\") || key.split("/").some(part => !part || part === "." || part === "..")) return null;
    const base = api.baseURL || new URL("/api/v1", location.origin).href;
    return `${base.replace(/\/$/, "")}/media/${key.split("/").map(encodeURIComponent).join("/")}`;
}

async function loadPollShareArtwork(item) {
    const displayedArtwork = document.querySelector("#feedDetailBody .feed-detail-art > img")?.currentSrc;
    const candidates = [api.assetURL(item.image_url), displayedArtwork]
        .filter((url, index, urls) => url && urls.indexOf(url) === index);
    for (const url of candidates) {
        const artwork = await loadShareArtwork(url);
        if (artwork) return artwork;
        // Public CDN images can display as images without CORS but cannot be
        // copied into a canvas. The API returns the same bytes with valid CORS.
        const fallback = pollShareArtworkFallback(url);
        if (fallback) {
            const recovered = await loadShareArtwork(fallback);
            if (recovered) return recovered;
        }
    }
    if (candidates.length) throw new Error("Poll artwork is unavailable. Please try again.");
    return null;
}

function canvasBlob(canvas, type = "image/png", quality) {
    return new Promise((resolve, reject) => {
        canvas.toBlob((blob) => blob ? resolve(blob) : reject(new Error("Could not render image.")), type, quality);
    });
}

function pollShareNominationSubtitle(item) {
    const voter = formatVoterDemographicsStatement(item);
    if (voter === "Poll") return "got nominated";
    const demographic = voter.replace(/ said$/, "").replace(/^(A|An)\s/, (article) => article.toLowerCase());
    return `got nominated by ${demographic}`;
}

export async function createPollShareFile(item) {
    await document.fonts?.ready;
    const canvas = document.createElement("canvas");
    canvas.width = 900;
    canvas.height = 1600;
    const context = canvas.getContext("2d");
    const centerX = canvas.width / 2;
    const selectedName = item.selected_contact_name
        || item.voted_for_name
        || item.contact_name
        || (item.item_type === "received_vote" ? displayName(state.profile) : "Someone");
    const isNomination = item.is_nomination === true;
    const options = !isNomination && Array.isArray(item.presented_options) ? item.presented_options.slice(0, 4) : [];
    const artwork = await loadPollShareArtwork(item);

    context.fillStyle = "#ccf7f4";
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.fillStyle = "#000000";
    // iOS keeps the shared image anonymous even after a sender is revealed.
    const voterStatement = formatVoterDemographicsStatement(item);
    const showsVoterStatement = voterStatement && voterStatement !== "Poll";
    const gridRows = options.length ? Math.ceil(options.length / 2) : 0;
    const gridHeight = isNomination ? 400 : options.length ? gridRows * 200 + Math.max(0, gridRows - 1) * 20 : 0;
    const brandingHeight = 62;
    const brandingGap = 63;
    const contentTop = artwork ? 60 : 260;

    context.font = '44px "Jua", "Apple Color Emoji", sans-serif';
    let contentBottom = showsVoterStatement
        ? drawCenteredCanvasText(context, voterStatement, centerX, contentTop, 820, 52, 2)
        : 0;
    context.font = '56px "Jua", "Apple Color Emoji", sans-serif';
    const questionTop = showsVoterStatement ? contentBottom + 40 : contentTop;
    contentBottom = drawCenteredCanvasText(context, item.question_text, centerX, questionTop, 820, 63, 3);

    if (artwork) {
        const y = contentBottom + 40;
        const availableHeight = Math.max(260, canvas.height - y - 24 - gridHeight - brandingGap - brandingHeight);
        const scale = Math.min(780 / artwork.naturalWidth, Math.min(780, availableHeight) / artwork.naturalHeight);
        const width = artwork.naturalWidth * scale;
        const height = artwork.naturalHeight * scale;
        const x = centerX - width / 2;
        canvasRoundedRect(context, x, y, width, height, 24);
        context.save();
        context.clip();
        context.drawImage(artwork, x, y, width, height);
        context.restore();
        context.strokeStyle = "#000000";
        context.lineWidth = 6;
        canvasRoundedRect(context, x, y, width, height, 24);
        context.stroke();
        contentBottom = y + height;
    }

    const gridTop = contentBottom + 24;
    let selectedPointer = null;
    if (isNomination) {
        const x = 40;
        const y = gridTop;
        const width = 820;
        const height = 400;
        context.fillStyle = "#ffb15e";
        canvasRoundedRect(context, x, y, width, height, 32);
        context.fill();
        context.strokeStyle = "#000000";
        context.lineWidth = 8;
        context.stroke();
        context.fillStyle = "#000000";
        context.font = '64px "Jua", "Apple Color Emoji", sans-serif';
        const nameLines = canvasTextLines(context, selectedName, width - 70, 2);
        const nameTop = y + 105 - (nameLines.length - 1) * 32;
        context.textAlign = "center";
        context.textBaseline = "top";
        nameLines.forEach((line, index) => context.fillText(line, centerX, nameTop + index * 72));
        context.font = '36px "Jua", "Apple Color Emoji", sans-serif';
        drawCenteredCanvasText(context, pollShareNominationSubtitle(item), centerX, y + 280, width - 70, 44, 2);
    } else if (options.length) {
        const gap = 20;
        const cardWidth = 400;
        const cardHeight = 200;
        options.forEach((option, index) => {
            const name = option.name || option.contact_name || "Someone";
            const selected = option.is_selected === true || name === selectedName;
            const column = index % 2;
            const row = Math.floor(index / 2);
            const x = 40 + column * (cardWidth + gap);
            const y = gridTop + row * (cardHeight + gap);
            context.fillStyle = "#ffb15e";
            canvasRoundedRect(context, x, y, cardWidth, cardHeight, 24);
            context.fill();
            context.strokeStyle = selected ? "#ffff00" : "#000000";
            context.lineWidth = 6;
            context.stroke();
            context.fillStyle = "#000000";
            context.font = '44px "Jua", "Apple Color Emoji", sans-serif';
            const lines = canvasTextLines(context, name, cardWidth - 40, 2);
            const nameTop = y + (cardHeight - lines.length * 52) / 2;
            context.textAlign = "center";
            context.textBaseline = "top";
            lines.forEach((line, lineIndex) => context.fillText(line, x + cardWidth / 2, nameTop + lineIndex * 52));
            if (selected) {
                selectedPointer = { x: x + cardWidth / 2, y: y + cardHeight + 29 };
            }
        });
        if (selectedPointer) {
            context.font = '60px "Apple Color Emoji", sans-serif';
            context.textAlign = "center";
            context.textBaseline = "middle";
            context.fillText("👆", selectedPointer.x, selectedPointer.y);
        }
    }

    context.fillStyle = "#000000";
    context.font = '52px "Jua", sans-serif';
    context.textAlign = "center";
    context.textBaseline = "top";
    context.fillText("validapp.lol", centerX, gridTop + gridHeight + brandingGap);
    const blob = await canvasBlob(canvas);
    const identifier = String(item.question_answer_id || item.question_id || "poll").replace(/[^a-z0-9_-]/gi, "");
    return new File([blob], `valid-poll-${identifier}.png`, { type: "image/png" });
}

function fitCanvasStoryText(context, text, maxWidth, maxHeight, preferredSize, minimumSize = 30, maxLines = 10) {
    const value = String(text || "").trim();
    for (let size = preferredSize; size >= minimumSize; size -= 2) {
        context.font = `${size}px "Jua", "Apple Color Emoji", sans-serif`;
        const lineHeight = Math.round(size * 1.16);
        const lines = canvasTextLines(context, value, maxWidth, maxLines + 1);
        if (lines.length <= maxLines && lines.length * lineHeight <= maxHeight) return { lines, lineHeight };
    }
    context.font = `${minimumSize}px "Jua", "Apple Color Emoji", sans-serif`;
    return {
        lines: canvasTextLines(context, value, maxWidth, maxLines),
        lineHeight: Math.round(minimumSize * 1.16),
    };
}

function drawAnonymousAnswerStoryCard(context, { badge, text, fill, y, height, preferredSize }) {
    const x = 64;
    const width = 772;
    context.fillStyle = "#000000";
    canvasRoundedRect(context, x + 14, y + 16, width, height, 48);
    context.fill();
    context.fillStyle = fill;
    canvasRoundedRect(context, x, y, width, height, 48);
    context.fill();
    context.strokeStyle = "#000000";
    context.lineWidth = 7;
    context.stroke();

    const fitted = fitCanvasStoryText(context, text, width - 108, height - 96, preferredSize);
    const textTop = y + (height - fitted.lines.length * fitted.lineHeight) / 2;
    context.fillStyle = "#000000";
    context.textAlign = "center";
    context.textBaseline = "top";
    fitted.lines.forEach((line, index) => {
        context.fillText(line, x + width / 2, textTop + index * fitted.lineHeight);
    });

    context.beginPath();
    context.arc(x + 12, y + 10, 32, 0, Math.PI * 2);
    context.fillStyle = "#000000";
    context.fill();
    context.fillStyle = "#ffffff";
    context.font = '34px "Jua", sans-serif';
    context.textAlign = "center";
    context.textBaseline = "middle";
    context.fillText(badge, x + 12, y + 12);
}

/**
 * iOS AnonymousQuestionAnswerStoryCard, at its own 900 × 1600 frames. Without
 * an `answer` it is the question alone, to answer on the Story. Snapchat's and
 * Instagram's have the Link sticker's slot; a TikTok Story can't carry a link.
 */
export async function createAnonymousAnswerShareFile(question, answer, platform) {
    await document.fonts?.ready;
    const canvas = document.createElement("canvas");
    canvas.width = 900;
    canvas.height = 1600;
    const context = canvas.getContext("2d");
    const centerX = canvas.width / 2;
    const slot = platform === "tiktok" ? null : ASK_SLOTS[platform];

    context.fillStyle = "#ccf7f4";
    context.fillRect(0, 0, canvas.width, canvas.height);
    for (const [x, y, radius, color] of [[830, 100, 260, "rgba(255,184,214,.62)"], [60, 1500, 240, "rgba(255,177,94,.46)"]]) {
        context.fillStyle = color;
        context.beginPath();
        context.arc(x, y, radius, 0, Math.PI * 2);
        context.fill();
    }

    const askerLabel = question.provenance_label || "Anonymous";
    const labelTop = slot ? 216 : answer ? 228 : 301;
    context.font = '28px "Jua", "Apple Color Emoji", sans-serif';
    const labelWidth = Math.min(772, context.measureText(askerLabel).width + 52);
    fillAskBox(context, centerX - labelWidth / 2, labelTop, labelWidth, 52, 26, ASK_PINK);
    outlineAskBox(context, 5);
    context.fillStyle = ASK_INK;
    context.textAlign = "center";
    context.textBaseline = "middle";
    context.fillText(askerLabel, centerX, labelTop + 27);

    const questionTop = labelTop + 78;
    const questionHeight = !answer ? 460 : slot ? 330 : 390;
    drawAnonymousAnswerStoryCard(context, {
        badge: "M",
        text: question.body,
        fill: ASK_PAPER,
        y: questionTop,
        height: questionHeight,
        preferredSize: String(question.body || "").length > 130 ? 44 : 52,
    });
    if (answer) {
        const arrowY = questionTop + questionHeight + 53;
        drawAskArrow(context, centerX, arrowY, ASK_PEACH, 0, false);
        drawAnonymousAnswerStoryCard(context, {
            badge: "R",
            text: answer,
            fill: ASK_PEACH,
            y: arrowY + 54,
            height: slot ? 350 : 410,
            preferredSize: answer.length > 220 ? 40 : 50,
        });
    }

    if (slot) {
        const link = printedAskLink(state.askLink);
        const slotTop = 1442 - (link ? 93 : 0) - slot.height / 1.2;
        const cueY = slotTop - 32;
        context.font = '34px "Jua", sans-serif';
        context.fillStyle = ASK_INK;
        context.textAlign = "center";
        context.textBaseline = "middle";
        context.fillText("send me anonymous messages", centerX, cueY + 2);
        const arrowX = context.measureText("send me anonymous messages").width / 2 + 31;
        // The slot and the arrows are drawn at the Ask Me picture's 1.2 scale.
        context.save();
        context.scale(1 / 1.2, 1 / 1.2);
        drawAskArrow(context, (centerX - arrowX) * 1.2, cueY * 1.2, ASK_PINK, -12, false);
        drawAskArrow(context, (centerX + arrowX) * 1.2, cueY * 1.2, ASK_PINK, 12, false);
        drawAskSlot(context, { ...slot, top: slotTop * 1.2 }, link);
        context.restore();
    }

    // The handle, then valid_logo fitted in 170 × 64, side by side.
    const username = state.profile?.username || api.user?.username;
    const handle = username ? `@${username}` : "";
    context.font = '30px "Jua", sans-serif';
    const handleWidth = handle ? context.measureText(handle).width + 18 : 0;
    const footerLeft = centerX - (handleWidth + 170) / 2;
    context.fillStyle = "#3d7777";
    context.textAlign = "left";
    context.textBaseline = "middle";
    context.fillText(handle, footerLeft, 1505);
    const logo = await loadShareArtwork(new URL("/assets/valid_logo.png", import.meta.url).href);
    if (logo) {
        const logoWidth = Math.min(170, 64 * (logo.naturalWidth / logo.naturalHeight));
        const logoHeight = logoWidth * (logo.naturalHeight / logo.naturalWidth);
        context.drawImage(logo, footerLeft + handleWidth + (170 - logoWidth) / 2, 1504 - logoHeight / 2, logoWidth, logoHeight);
    } else {
        context.fillStyle = ASK_INK;
        context.font = '52px "Jua", sans-serif';
        context.fillText("Valid", footerLeft + handleWidth, 1505);
    }

    const blob = await canvasBlob(canvas);
    const identifier = String(question.id || "reply").replace(/[^a-z0-9_-]/gi, "");
    return new File([blob], `valid-reply-${identifier}.png`, { type: "image/png" });
}

// MARK: - The Ask Me Story picture
// iOS AnonymousAskStoryCard (AnonymousAskShareService.swift) with AskStickerZone
// (AnonymousQuestionAnswerShareService.swift) at its 1.2 scale: the same
// 1080 × 1920 frames, so the Link sticker's slot is where the iPhone's is.

const ASK_INK = "#000000";
const ASK_PAPER = "#ffffff";
const ASK_PINK = "#ffb8d6";
const ASK_PEACH = "#ffb15e";
const ASK_YELLOW = "#ffc729";
/** Where the Link sticker goes, and its words for whoever is posting. Snapchat's link card is see-through, so its words are dim. */
const ASK_SLOTS = {
    instagram: { top: 1119, width: 600, height: 180, radius: 90, text: "paste your link sticker here", ink: ASK_PAPER },
    snapchat: { top: 1152, width: 552, height: 192, radius: 38.4, text: "paste your link here", ink: "rgba(255,255,255,.5)" },
};

/** Runs `draw` with the origin at (x, y), turned by `degrees`. */
function drawTurned(context, x, y, degrees, draw) {
    context.save();
    context.translate(x, y);
    context.rotate(degrees * Math.PI / 180);
    draw();
    context.restore();
}

function fillAskBox(context, x, y, width, height, radius, color) {
    context.fillStyle = color;
    canvasRoundedRect(context, x, y, width, height, radius);
    context.fill();
}

function outlineAskBox(context, lineWidth) {
    context.strokeStyle = ASK_INK;
    context.lineWidth = lineWidth;
    context.stroke();
}

function drawAskBubble(context, centerX, centerY, width, height, color, degrees) {
    drawTurned(context, centerX, centerY, degrees, () => {
        fillAskBox(context, 14 - width / 2, 16 - height / 2, width, height, 54, ASK_INK);
        fillAskBox(context, -width / 2, -height / 2, width, height, 54, color);
        outlineAskBox(context, 8);
        context.fillStyle = "rgba(0,0,0,.75)";
        for (const x of [-56, 0, 56]) {
            context.beginPath();
            context.arc(x, 0, 17, 0, Math.PI * 2);
            context.fill();
        }
    });
}

function drawAskArrow(context, centerX, centerY, color, degrees, shadow = true) {
    drawTurned(context, centerX, centerY, degrees, () => {
        context.lineCap = context.lineJoin = "round";
        context.lineWidth = 11.6;
        for (const [x, y, ink] of [...(shadow ? [[4, 5, "rgba(0,0,0,.22)"]] : []), [0, 0, color]]) {
            context.strokeStyle = ink;
            context.beginPath();
            context.moveTo(x, y - 22.6);
            context.lineTo(x, y + 22.4);
            context.moveTo(x - 19.4, y + 3);
            context.lineTo(x, y + 22.4);
            context.lineTo(x + 19.4, y + 3);
            context.stroke();
        }
    });
}

const ASK_HAND = "M-29-23C-21-28-9-35-3.5-37.7C1-40 6.5-37 6.5-31.5C6.5-28 4-26 1.5-24.5L-10-17.7L34.5-23.4"
    + "C38-23.7 41.3-21 41.3-17.5C41.3-14 39-11.5 35-11L4.5-6.7L13-6C17-6 19-3 19 0C19 4 16 6.5 12 7L6 7.8L11 8.2"
    + "C15 8 16.5 11 16.3 14C16 18 13 20 9.5 20.8L5.5 21.5L9 22C12 22.5 13.2 25 13 28C12.5 33 7 35 1 36"
    + "C-7 37.3-13 37.5-18 37C-35 35.5-45 23-45 4C-45-9-39-18-29-23Z";

/** A hand pointing right at the slot; `mirrored` points left. Already tilted, like the iPhone's. */
function drawAskHand(context, centerX, centerY, mirrored) {
    const hand = new Path2D(ASK_HAND);
    for (const [x, y, ink] of [[mirrored ? 3.9 : 5.6, mirrored ? 6.6 : 5.3, ASK_INK], [0, 0, ASK_YELLOW]]) {
        context.save();
        context.translate(centerX + x, centerY + y);
        if (mirrored) context.scale(-1, 1);
        context.fillStyle = ink;
        context.fill(hand);
        context.restore();
    }
}

/** Two linked loops on the diagonal, the lower half of one over the other. */
function drawAskLinkIcon(context, centerX, centerY) {
    drawTurned(context, centerX, centerY, -45, () => {
        const loop = (x) => {
            for (const [ink, width] of [[ASK_PAPER, 8.6], [ASK_PEACH, 5.4]]) {
                canvasRoundedRect(context, x - 14, -7.6, 28, 15.2, 7.6);
                context.strokeStyle = ink;
                context.lineWidth = width;
                context.stroke();
            }
        };
        loop(-8.4);
        loop(8.4);
        context.beginPath();
        context.rect(-12, 0, 24, 14);
        context.clip();
        loop(-8.4);
    });
}

/** iOS AskPrintedLink: no scheme, `www.` or query; nothing for a link that is off. */
export function printedAskLink(link) {
    if (!link?.is_active) return null;
    try {
        const url = new URL(link.share_url);
        return url.host.replace(/^www\./, "") + url.pathname.replace(/\/+$/, "");
    } catch (_) {
        return null;
    }
}

/** iOS AskPrintedLinkLabel: long links shrink to one line, never cut. */
function drawAskPrintedLink(context, text, top) {
    const font = (size) => `700 ${size}px ui-rounded, "SF Pro Rounded", system-ui, sans-serif`;
    const around = 33.6 * 2 + 43 + 14.4;
    context.font = font(43.2);
    const natural = context.measureText(text).width;
    const scale = Math.min(1, (792 - around) / natural);
    const width = around + natural * scale;
    const height = 33.6 + Math.max(46, 51.6 * scale);
    const left = 540 - width / 2;
    fillAskBox(context, left + 7.2, top + 8.4, width, height, height / 2, ASK_INK);
    fillAskBox(context, left, top, width, height, height / 2, ASK_PAPER);
    outlineAskBox(context, 6);
    drawAskLinkIcon(context, left + 33.6 + 23, top + height / 2);
    context.font = font(43.2 * scale);
    context.fillStyle = ASK_INK;
    context.textAlign = "left";
    context.textBaseline = "alphabetic";
    context.fillText(text, left + 33.6 + 43 + 14.4, top + height / 2 + 15.2 * scale);
}

/** iOS AskStickerZone (dropZone): the slot, a hand on each side, and the printed link under it. */
function drawAskSlot(context, slot, link) {
    const { top, width, height, radius } = slot;
    const left = 540 - width / 2;
    const centerY = top + height / 2;
    fillAskBox(context, left + 10.8, top + 12, width, height, radius, ASK_PEACH);
    fillAskBox(context, left, top, width, height, radius, ASK_INK);
    context.save();
    canvasRoundedRect(context, left + 12, top + 12, width - 24, height - 24, radius - 12);
    context.strokeStyle = "rgba(255,255,255,.9)";
    context.lineWidth = 7.2;
    context.lineCap = "round";
    context.setLineDash([21.6, 15.6]);
    context.stroke();
    context.restore();
    context.font = '31.2px "Jua", sans-serif';
    context.fillStyle = slot.ink;
    context.textAlign = "center";
    context.textBaseline = "alphabetic";
    context.fillText(slot.text, 540, centerY + 9.4);
    drawAskHand(context, left - 61, centerY + 0.5, false);
    drawAskHand(context, left + width + 59, centerY + 0.5, true);
    if (link) drawAskPrintedLink(context, link, top + height + 26.4);
}

/**
 * `prompt`: the Story card's headline (iOS AskPromptTheme.headline). `link`:
 * printed under the slot on the picture people post; the previews leave it
 * out, like the iPhone's (AskStoryPicture).
 */
export async function askStoryCanvas(platform, prompt = "send me anonymous messages", scale = 1, link = null) {
    await document.fonts?.ready;
    const canvas = document.createElement("canvas");
    canvas.width = 1080 * scale;
    canvas.height = 1920 * scale;
    const context = canvas.getContext("2d");
    context.scale(scale, scale);
    const centerX = 540;
    const username = state.profile?.username || api.user?.username || "valid";

    context.fillStyle = "#ccf7f4";
    context.fillRect(0, 0, 1080, 1920);
    for (const [x, y, radius, color] of [[970, 200, 310, "rgba(255,184,214,.5)"], [70, 1680, 260, "rgba(255,177,94,.45)"]]) {
        context.fillStyle = color;
        context.beginPath();
        context.arc(x, y, radius, 0, Math.PI * 2);
        context.fill();
    }

    drawAskBubble(context, 180, 285, 410, 175, ASK_PINK, -10);
    drawAskBubble(context, 900, 985, 360, 155, ASK_PEACH, 9);
    fillAskBox(context, 137, 354, 850, 610, 76, ASK_INK);
    fillAskBox(context, 115, 330, 850, 610, 76, ASK_PAPER);
    outlineAskBox(context, 10);

    // The prompt, 35 under it the handle, centered in the card together. Jua's line is its size: .8 above the baseline.
    const size = prompt.length > 26 ? 78 : 94;
    context.font = `${size}px "Jua", "Apple Color Emoji", sans-serif`;
    const lines = canvasTextLines(context, prompt, 734, 4);
    const textHeight = lines.length * (size + 5) - 5;
    const textTop = 635 - (textHeight + 35 + 46) / 2;
    context.textAlign = "center";
    context.textBaseline = "alphabetic";
    context.fillStyle = ASK_INK;
    lines.forEach((line, index) => context.fillText(line, centerX, textTop + index * (size + 5) + size * .8));
    context.font = '46px "Jua", sans-serif';
    context.fillStyle = "#38696c";
    context.fillText(`@${username}`, centerX, textTop + textHeight + 35 + 46 * .8, 830);

    const slot = ASK_SLOTS[platform] || ASK_SLOTS.instagram;
    [-247.5, 0, 247.5].forEach((x, index) => drawAskArrow(context, centerX + x, slot.top - 53, index === 1 ? ASK_PEACH : ASK_PINK, (index - 1) * 12));
    drawAskSlot(context, slot, link);

    // valid_logo, fitted in 324 × 99.
    const logo = await loadShareArtwork(new URL("/assets/valid_logo.png", import.meta.url).href);
    if (logo) {
        const logoWidth = Math.min(324, 99 * (logo.naturalWidth / logo.naturalHeight));
        const logoHeight = logoWidth * (logo.naturalHeight / logo.naturalWidth);
        context.drawImage(logo, centerX - logoWidth / 2, 1595.5 - logoHeight / 2, logoWidth, logoHeight);
    } else {
        context.fillStyle = ASK_INK;
        context.font = '72px "Jua", sans-serif';
        context.textAlign = "center";
        context.textBaseline = "top";
        context.fillText("Valid", centerX, 1550);
    }

    return canvas;
}

/** The picture people post, with the account's own link printed (never the tracked one). */
export async function createAskStoryFile(platform, prompt) {
    const canvas = await askStoryCanvas(platform, prompt, 1, printedAskLink(state.askLink));
    const blob = await canvasBlob(canvas);
    return new File([blob], `valid-ask-${platform}.png`, { type: "image/png" });
}

// MARK: - The votes are in (six7 docs/votes-are-in.md)
// The two 1080 × 1920 Story images, drawn from the iOS views' own frames
// (VotesAreInCard.swift, VotesAreInRevealCard.swift). Bot-safe like iOS: only
// what the server payload gives (username, total, top polls; the revealed
// classmate's name, photo and count). No link on either card.

const VOTES_CARD_WIDTH = 1080;
const VOTES_CARD_HEIGHT = 1920;

const PALETTE = Object.freeze({
    aqua: "#ccf7f4",
    teal: "#003f42",
    yellow: "#ffcb2f",
    pink: "#ffb6d5",
    peach: "#ffb15e",
    envelope: "#ffbf7e",
    envelopeCrease: "#d68b45",
    lilac: "#e4d7e8",
    sand: "#e5d8b0",
    marginLine: "#ffd5e6",
    rule: "#b8d9d7",
    ink: "#000000",
    paper: "#ffffff",
});

const VOTES_FONT_FAMILY = '"Jua", "SF Pro Display", system-ui, sans-serif';
const VOTES_LOGO_URL = new URL("/assets/valid_logo.png", import.meta.url).href;

// MARK: - Shapes

const GLYPHS = {
    heart: { box: [48, 48], draw(path) {
        path.moveTo(24, 40);
        path.bezierCurveTo(19, 37, 4, 27, 4, 16);
        path.bezierCurveTo(4, 5, 17, 2, 23, 12);
        path.bezierCurveTo(30, 1, 44, 5, 44, 16);
        path.bezierCurveTo(44, 26, 31, 36, 24, 40);
    } },
    star: { box: [48, 48], draw(path) {
        const points = [[24, 3], [30, 16], [44, 19], [33, 29], [35, 44], [23, 36], [10, 42], [13, 28], [3, 17], [18, 16]];
        points.forEach(([x, y], index) => (index ? path.lineTo(x, y) : path.moveTo(x, y)));
    } },
    sparkle: { box: [48, 48], draw(path) {
        path.moveTo(25, 3);
        path.quadraticCurveTo(28, 19, 44, 23);
        path.quadraticCurveTo(28, 28, 23, 45);
        path.quadraticCurveTo(20, 29, 4, 25);
        path.quadraticCurveTo(20, 20, 25, 3);
    } },
    bigSpark: { box: [102, 99], draw(path) {
        path.moveTo(42, 9);
        path.quadraticCurveTo(47, 40, 76, 46);
        path.quadraticCurveTo(48, 53, 41, 87);
        path.quadraticCurveTo(35, 55, 8, 48);
        path.quadraticCurveTo(35, 41, 42, 9);
    } },
    smallSpark: { box: [102, 99], draw(path) {
        path.moveTo(82, 2);
        path.quadraticCurveTo(84, 15, 98, 19);
        path.quadraticCurveTo(85, 22, 82, 37);
        path.quadraticCurveTo(79, 23, 66, 20);
        path.quadraticCurveTo(79, 16, 82, 2);
    } },
};

/** A glyph filled and outlined in its view box, scaled to `width × height`. */
function drawGlyph(context, name, x, y, width, height, fill, lineWidth, rotation = 0) {
    const glyph = GLYPHS[name];
    const [boxWidth, boxHeight] = glyph.box;
    context.save();
    context.translate(x + width / 2, y + height / 2);
    context.rotate((rotation * Math.PI) / 180);
    context.translate(-width / 2, -height / 2);
    context.scale(width / boxWidth, height / boxHeight);
    context.beginPath();
    glyph.draw(context);
    context.closePath();
    context.fillStyle = fill;
    context.fill();
    context.lineJoin = "round";
    context.lineWidth = lineWidth * (boxWidth / width);
    context.strokeStyle = PALETTE.ink;
    context.stroke();
    context.restore();
}

/** The marker beside the `index`th poll: heart, star, sparkle. */
function drawPollMarker(context, index, x, y, size) {
    const scale = size / 48;
    if (index % 3 === 0) drawGlyph(context, "heart", x, y, size, size, PALETTE.pink, 3 * scale, -8);
    else if (index % 3 === 1) drawGlyph(context, "star", x, y, size, size, PALETTE.peach, 3 * scale, 7);
    else drawGlyph(context, "sparkle", x, y, size, size, PALETTE.yellow, 3 * scale);
}

function drawSpark(context, x, y, scale = 1) {
    drawGlyph(context, "bigSpark", x, y, 102 * scale, 99 * scale, PALETTE.yellow, 5 * scale);
    drawGlyph(context, "smallSpark", x, y, 102 * scale, 99 * scale, PALETTE.pink, 4 * scale);
}


/**
 * The mock's sticker: a solid black shadow at `shadow`, the fill, and a
 * `line` outline inside the edge (SwiftUI's strokeBorder).
 */
function drawSticker(context, x, y, width, height, radius, fill, line, [shadowX, shadowY]) {
    canvasRoundedRect(context, x + shadowX, y + shadowY, width, height, radius);
    context.fillStyle = PALETTE.ink;
    context.fill();
    canvasRoundedRect(context, x, y, width, height, radius);
    context.fillStyle = fill;
    context.fill();
    canvasRoundedRect(context, x + line / 2, y + line / 2, width - line, height - line, Math.max(0, radius - line / 2));
    context.lineWidth = line;
    context.strokeStyle = PALETTE.ink;
    context.stroke();
}

function circle(context, centerX, centerY, diameter, fill) {
    context.beginPath();
    context.arc(centerX, centerY, diameter / 2, 0, Math.PI * 2);
    context.fillStyle = fill;
    context.fill();
}

// MARK: - Text

function setFont(context, size, tracking = 0) {
    context.font = `${size}px ${VOTES_FONT_FAMILY}`;
    if ("letterSpacing" in context) context.letterSpacing = `${tracking}px`;
}

/** The font's line box at `size`: SwiftUI sizes a Text line by it. */
function lineMetrics(context, size) {
    setFont(context, size);
    const metrics = context.measureText("Hg");
    const ascent = metrics.fontBoundingBoxAscent ?? size * 0.95;
    const descent = metrics.fontBoundingBoxDescent ?? size * 0.3;
    return { ascent, descent, height: ascent + descent };
}

function textWidth(context, text, size, tracking = 0) {
    setFont(context, size, tracking);
    return context.measureText(text).width;
}

/** The largest size from `size` down to `size × minScale` that fits one line. */
function fittedSize(context, text, size, tracking, width, minScale) {
    const measured = textWidth(context, text, size, tracking);
    if (measured <= width) return size;
    return Math.max(size * minScale, (size * width) / measured);
}

/** One line in a `width × height` frame (centered vertically, like a Text frame). */
function drawLine(context, text, { x, y, width, height, size, tracking = 0, minScale = 1, color = PALETTE.ink, align = "left" }) {
    const fitted = fittedSize(context, text, size, tracking, width, minScale);
    const { ascent, height: lineHeight } = lineMetrics(context, fitted);
    setFont(context, fitted, tracking * (fitted / size));
    context.fillStyle = color;
    context.textAlign = align;
    context.textBaseline = "alphabetic";
    const left = align === "center" ? x + width / 2 : x;
    context.fillText(ellipsize(context, text, width), left, y + (height - lineHeight) / 2 + ascent);
    context.textAlign = "left";
}

function ellipsize(context, text, width) {
    if (context.measureText(text).width <= width) return text;
    let kept = Array.from(text);
    while (kept.length && context.measureText(`${kept.join("").trimEnd()}…`).width > width) kept = kept.slice(0, -1);
    return `${kept.join("").trimEnd()}…`;
}

/** Words into lines of at most `width` (a word longer than a line is cut). */
function wrapWords(context, text, width) {
    const lines = [];
    let line = "";
    for (const word of String(text).split(/\s+/).filter(Boolean)) {
        const candidate = line ? `${line} ${word}` : word;
        if (!line || context.measureText(candidate).width <= width) line = candidate;
        else {
            lines.push(line);
            line = word;
        }
    }
    if (line) lines.push(line);
    return lines;
}

/**
 * A wrapped block: the size that fits `maxLines` (down to `minScale`), its
 * lines (the last ellipsized when it still doesn't fit) and its height.
 */
function layoutWrapped(context, text, { size, width, maxLines, minScale, tracking = 0, lineSpacing = 0 }) {
    let fitted = size;
    let lines;
    for (;;) {
        setFont(context, fitted, tracking * (fitted / size));
        lines = wrapWords(context, text, width);
        const fits = lines.length <= maxLines && lines.every((line) => context.measureText(line).width <= width);
        if (fits || fitted <= size * minScale) break;
        fitted = Math.max(size * minScale, fitted - 1);
    }
    if (lines.length > maxLines) {
        lines = [...lines.slice(0, maxLines - 1), `${lines.slice(maxLines - 1).join(" ")}`];
    }
    lines = lines.map((line) => ellipsize(context, line, width));
    const metrics = lineMetrics(context, fitted);
    const spacing = typeof lineSpacing === "function" ? lineSpacing(fitted) : lineSpacing;
    const height = lines.length * metrics.height + Math.max(0, lines.length - 1) * spacing;
    return { size: fitted, lines, height, metrics, spacing, tracking: tracking * (fitted / size) };
}

function drawWrapped(context, block, x, top, color = PALETTE.ink) {
    setFont(context, block.size, block.tracking);
    context.fillStyle = color;
    context.textAlign = "left";
    context.textBaseline = "alphabetic";
    block.lines.forEach((line, index) => {
        context.fillText(line, x, top + index * (block.metrics.height + block.spacing) + block.metrics.ascent);
    });
}

// MARK: - Tags

/** "2026" on its peach tag, rotated −5°, top-left at (x, y). */
function drawYearTag(context, year, x, y) {
    const size = 90;
    const text = String(year);
    const width = textWidth(context, text, size, -3) + 68;
    const height = lineMetrics(context, size).height + 19;
    context.save();
    context.translate(x + width / 2, y + height / 2);
    context.rotate((-5 * Math.PI) / 180);
    drawSticker(context, -width / 2, -height / 2, width, height, 27, PALETTE.peach, 7, [7, 8]);
    drawLine(context, text, { x: -width / 2 + 34, y: -height / 2 + 8, width: width - 68, height: height - 19, size, tracking: -3 });
    context.restore();
}

/** "@username" on its pink capsule, rotated 6°, top-right at (right, y). */
function drawUsernameTag(context, username, right, y) {
    const size = 54;
    const text = `@${username}`;
    const width = Math.min(760, textWidth(context, text, size) + 68);
    const height = lineMetrics(context, size).height + 27;
    const x = right - width;
    context.save();
    context.translate(x + width / 2, y + height / 2);
    context.rotate((6 * Math.PI) / 180);
    drawSticker(context, -width / 2, -height / 2, width, height, height / 2, PALETTE.pink, 6, [6, 7]);
    drawLine(context, text, { x: -width / 2 + 34, y: -height / 2 + 12, width: width - 68, height: height - 27, size, color: PALETTE.teal });
    context.restore();
}

// MARK: - Backdrop and footer

function drawBackdrop(context) {
    context.fillStyle = PALETTE.aqua;
    context.fillRect(0, 0, VOTES_CARD_WIDTH, VOTES_CARD_HEIGHT);
    circle(context, 975, 168, 670, PALETTE.lilac);
    circle(context, 60, 1710, 550, PALETTE.sand);
}

/** "see your biggest fan", the Valid wordmark and a white validapp.lol badge. */
function drawFooter(context, logo) {
    const center = VOTES_CARD_WIDTH / 2;
    drawLine(context, COPY.cardQuestion, { x: 0, y: 1312, width: VOTES_CARD_WIDTH, height: lineMetrics(context, 44).height, size: 44, color: PALETTE.teal, align: "center" });
    if (logo) {
        const scale = Math.min(241 / logo.naturalWidth, 93 / logo.naturalHeight);
        const width = logo.naturalWidth * scale;
        const height = logo.naturalHeight * scale;
        context.drawImage(logo, center - width / 2, 1376 + (93 - height) / 2, width, height);
    }
    canvasRoundedRect(context, center - 92, 1475, 184, 48, 24);
    context.fillStyle = PALETTE.paper;
    context.fill();
    drawLine(context, "validapp.lol", { x: center - 92, y: 1475, width: 184, height: 48, size: 32, color: PALETTE.teal, align: "center" });
}

// MARK: - The card

/** The notebook's margin line and its three punched holes. */
function drawBinding(context, x, y, height, fractions, centered) {
    context.fillStyle = PALETTE.marginLine;
    context.fillRect(x + 67, y + 32, 3, Math.max(0, height - 64));
    for (const fraction of fractions) {
        const top = y + height * fraction - (centered ? 11.5 : 0);
        circle(context, x + 27 + 11.5, top + 11.5, 23, PALETTE.aqua);
        context.beginPath();
        context.arc(x + 27 + 11.5, top + 11.5, 10, 0, Math.PI * 2);
        context.lineWidth = 3;
        context.strokeStyle = PALETTE.ink;
        context.stroke();
    }
}

/** "picked [N] times" in its aqua box, the number underlined in yellow. */
function layoutTotal(context, total, width) {
    const number = total.toLocaleString("en-US");
    const words = 61;
    const big = 151;
    let scale = 1;
    const natural = textWidth(context, COPY.picked, words) + 23 + textWidth(context, number, big, -6) + 23 + textWidth(context, COPY.times, words);
    if (natural > width - 40) scale = Math.max(0.6, (width - 40) / natural);
    const bigMetrics = lineMetrics(context, big * scale);
    const wordMetrics = lineMetrics(context, words * scale);
    const ascent = Math.max(bigMetrics.ascent, wordMetrics.ascent);
    const descent = Math.max(bigMetrics.descent, wordMetrics.descent);
    return { number, scale, ascent, descent, rowHeight: ascent + descent, natural: natural * scale, height: 14 + ascent + descent + 25 };
}

function drawTotal(context, layout, x, y, width) {
    canvasRoundedRect(context, x, y, width, layout.height, 36);
    context.fillStyle = PALETTE.aqua;
    context.fill();
    canvasRoundedRect(context, x + 3, y + 3, width - 6, layout.height - 6, 33);
    context.lineWidth = 6;
    context.strokeStyle = PALETTE.ink;
    context.stroke();

    const { scale } = layout;
    const baseline = y + 14 + layout.ascent;
    let left = x + (width - layout.natural) / 2;
    const words = 61 * scale;
    const big = 151 * scale;
    setFont(context, words);
    context.fillStyle = PALETTE.ink;
    context.textBaseline = "alphabetic";
    context.textAlign = "left";
    context.fillText(COPY.picked, left, baseline);
    left += context.measureText(COPY.picked).width + 23 * scale;

    const numberWidth = textWidth(context, layout.number, big, -6 * scale);
    const bigDescent = lineMetrics(context, big).descent;
    // The yellow stroke behind the number: 29 tall, 7 wider each side,
    // 12 above the number's bottom, tilted −3°.
    context.save();
    const barBottom = baseline + bigDescent - 12 * scale;
    context.translate(left + numberWidth / 2, barBottom - 14.5 * scale);
    context.rotate((-3 * Math.PI) / 180);
    canvasRoundedRect(context, -numberWidth / 2 - 7 * scale, -14.5 * scale, numberWidth + 14 * scale, 29 * scale, 14.5 * scale);
    context.fillStyle = PALETTE.yellow;
    context.fill();
    context.restore();
    setFont(context, big, -6 * scale);
    context.fillStyle = PALETTE.ink;
    context.fillText(layout.number, left, baseline);
    left += numberWidth + 23 * scale;
    setFont(context, words);
    context.fillText(COPY.times, left, baseline);
}

/** Two and more picks: the sheet with its total (`VotesAreInCard.sheet`). */
function drawFullSheet(context, card) {
    const x = 56;
    const y = 372;
    const width = 954;
    const inner = width - 91 - 48;
    const total = layoutTotal(context, card.totalPicks, inner);
    const label = lineMetrics(context, 47).height;
    const rows = card.topPolls.map((poll) => {
        const block = layoutWrapped(context, poll, { size: 49, width: inner - 25 - 105, maxLines: 2, minScale: 0.75, tracking: -0.8, lineSpacing: 2 });
        return { block, height: Math.max(98, block.height + 26) };
    });
    const height = 70 + 128 + 20 + total.height + 26 + label + 14 + rows.reduce((sum, row) => sum + row.height, 0) + 30;

    drawSticker(context, x, y, width, height, 64, PALETTE.paper, 9, [18, 21]);
    let top = y + 70;
    drawLine(context, COPY.cardTitle, { x: x + 91, y: top, width: inner, height: 128, size: 100, tracking: -4, minScale: 0.8 });
    top += 128 + 20;
    drawTotal(context, total, x + 91, top, inner);
    top += total.height + 26;
    drawLine(context, COPY.mostPickedFor, { x: x + 91, y: top, width: inner, height: label, size: 47, color: PALETTE.teal });
    top += label + 14;
    rows.forEach((row, index) => {
        context.fillStyle = PALETTE.rule;
        context.fillRect(x + 91, top, inner, 3);
        drawWrapped(context, row.block, x + 91, top + (row.height - row.block.height) / 2);
        drawPollMarker(context, index, x + 91 + inner - 23.5 - 58, top + (row.height - 58) / 2, 58);
        top += row.height;
    });
    drawBinding(context, x, y, height, [0.17, 0.51, 0.85], false);
    drawYearTag(context, card.year, x + 71, y - 59);
    drawUsernameTag(context, card.username, x + width - 39, y - 44);
    drawSpark(context, x + width - 64 - 102, y + 88);
}

/** Codex's card-low layout by poll count: sheet top and height, row, type and marker sizes. */
function lowPickLayout(polls) {
    const [sheetTop, sheetHeight, rowHeight, pollSize, markerSize] = polls <= 1
        ? [558, 656, 290, 84, 96]
        : polls === 2 ? [456, 770, 202, 68, 76] : [416, 816, 150, 54, 60];
    return { sheetTop, sheetHeight, rowHeight, pollSize, markerSize };
}

/** One pick: no total, larger rows (`VotesAreInCard.lowSheet`). */
function drawLowSheet(context, card) {
    const layout = lowPickLayout(card.topPolls.length);
    const x = 56;
    const y = layout.sheetTop;
    const width = 954;
    const height = layout.sheetHeight;
    drawSticker(context, x, y, width, height, 64, PALETTE.paper, 9, [18, 21]);
    drawLine(context, COPY.cardTitle, { x: x + 91, y: y + 88, width: 700, height: 128, size: 100, tracking: -4, minScale: 0.8 });
    drawLine(context, COPY.mostPickedFor, { x: x + 91, y: y + 255, width: 700, height: 55, size: 47, color: PALETTE.teal });
    card.topPolls.slice(0, 3).forEach((poll, index) => {
        const top = y + 324 + index * layout.rowHeight;
        context.fillStyle = PALETTE.rule;
        context.fillRect(x + 91, top, 815, 3);
        const block = layoutWrapped(context, poll, { size: layout.pollSize, width: 681, maxLines: 3, minScale: 0.7, tracking: -0.8, lineSpacing: (size) => size * 0.05 });
        const body = layout.rowHeight - 3;
        drawWrapped(context, block, x + 91, top + 3 + (body - block.height) / 2);
        drawPollMarker(context, index, x + 91 + 681 + 24 + (110 - layout.markerSize) / 2, top + 3 + (body - layout.markerSize) / 2, layout.markerSize);
    });
    drawBinding(context, x, y, height, [0.17, 0.5, 0.83], true);
    drawYearTag(context, card.year, x + 71, y - 59);
    drawUsernameTag(context, card.username, x + width - 39, y - 44);
    drawSpark(context, x + width - 63 - 102, y + 95);
}

function drawVotesCard(context, card, { logo = null } = {}) {
    drawBackdrop(context);
    if (card.totalPicks != null) drawFullSheet(context, card);
    else drawLowSheet(context, card);
    drawFooter(context, logo);
}

// MARK: - The reveal's card

const DROP = 138;

function drawRevealEnvelopeBack(context, x, y) {
    context.beginPath();
    context.moveTo(x + 10, y + 205);
    context.lineTo(x + 178, y + 40);
    context.lineTo(x + 818, y + 40);
    context.lineTo(x + 986, y + 205);
    context.lineTo(x + 986, y + 386);
    context.quadraticCurveTo(x + 986, y + 426, x + 946, y + 426);
    context.lineTo(x + 50, y + 426);
    context.quadraticCurveTo(x + 10, y + 426, x + 10, y + 386);
    context.closePath();
    context.fillStyle = PALETTE.peach;
    context.fill();
    context.lineJoin = "round";
    context.lineWidth = 9;
    context.strokeStyle = PALETTE.ink;
    context.stroke();
}

function pocketPath(context, x, y) {
    context.beginPath();
    context.moveTo(x + 7, y + 5);
    context.lineTo(x + 480, y + 132);
    context.quadraticCurveTo(x + 493, y + 136, x + 506, y + 132);
    context.lineTo(x + 978, y + 5);
    context.lineTo(x + 978, y + 149);
    context.quadraticCurveTo(x + 978, y + 192, x + 934, y + 192);
    context.lineTo(x + 52, y + 192);
    context.quadraticCurveTo(x + 7, y + 192, x + 7, y + 149);
    context.closePath();
}

function drawPocket(context, x, y) {
    pocketPath(context, x + 12, y + 16);
    context.fillStyle = PALETTE.ink;
    context.fill();
    pocketPath(context, x, y);
    context.fillStyle = PALETTE.envelope;
    context.fill();
    context.lineJoin = "round";
    context.lineWidth = 9;
    context.strokeStyle = PALETTE.ink;
    context.stroke();
    context.beginPath();
    context.moveTo(x + 40, y + 177);
    context.lineTo(x + 310, y + 86);
    context.moveTo(x + 946, y + 177);
    context.lineTo(x + 676, y + 86);
    context.lineWidth = 6;
    context.strokeStyle = PALETTE.envelopeCrease;
    context.stroke();
    context.beginPath();
    context.moveTo(x + 493, y + 170);
    context.bezierCurveTo(x + 484, y + 165, x + 461, y + 150, x + 461, y + 136);
    context.bezierCurveTo(x + 461, y + 119, x + 481, y + 112, x + 493, y + 129);
    context.bezierCurveTo(x + 505, y + 112, x + 526, y + 119, x + 525, y + 136);
    context.bezierCurveTo(x + 524, y + 150, x + 505, y + 165, x + 493, y + 170);
    context.closePath();
    context.fillStyle = PALETTE.pink;
    context.fill();
    context.lineWidth = 7;
    context.strokeStyle = PALETTE.ink;
    context.stroke();
}

/** The classmate's round photo (cover), or their initials on lilac. */
function drawPortrait(context, x, y, size, photo, name) {
    context.save();
    context.beginPath();
    context.arc(x + size / 2, y + size / 2, size / 2, 0, Math.PI * 2);
    context.clip();
    if (photo) {
        const scale = Math.max(size / photo.width, size / photo.height);
        const width = photo.width * scale;
        const height = photo.height * scale;
        context.drawImage(photo, x + (size - width) / 2, y + (size - height) / 2, width, height);
    } else {
        context.fillStyle = PALETTE.lilac;
        context.fillRect(x, y, size, size);
        drawLine(context, initials(name), { x, y, width: size, height: size, size: 130, color: PALETTE.teal, align: "center" });
    }
    context.restore();
    context.beginPath();
    context.arc(x + size / 2, y + size / 2, size / 2 - 4.5, 0, Math.PI * 2);
    context.lineWidth = 9;
    context.strokeStyle = PALETTE.ink;
    context.stroke();
}

function drawVotesRevealCard(context, card, { voterName, photo = null, picks = null, logo = null }) {
    drawBackdrop(context);
    drawRevealEnvelopeBack(context, 42, 660 + DROP);

    const x = 95;
    const y = 250 + DROP;
    drawSticker(context, x, y, 890, 785, 58, PALETTE.paper, 9, [12, 16]);
    drawPortrait(context, x + 288, y + 85, 314, photo, voterName);
    drawSpark(context, x + 9 + 597, y + 9 + 95, 85 / 102);
    drawLine(context, voterName, { x: x + 25, y: y + 417, width: 840, height: 144, size: 134, tracking: -3, minScale: 0.5, align: "center" });
    drawLine(context, pickedMe(picks, card.year), { x: x + 25, y: y + 569, width: 840, height: 72, size: 55, minScale: 0.7, color: PALETTE.teal, align: "center" });
    drawYearTag(context, card.year, x + 71, y - 59);
    drawUsernameTag(context, card.username, x + 890 - 39, y - 44);

    drawPocket(context, 42, 903 + DROP);
    drawFooter(context, logo);
}

// MARK: - Rendering

let votesLogoPromise = null;

/** The Valid wordmark, once; null when it can't load (the card goes without). */
function loadVotesLogo() {
    votesLogoPromise ??= loadShareArtwork(VOTES_LOGO_URL).then((image) => {
        if (!image) votesLogoPromise = null;
        return image;
    });
    return votesLogoPromise;
}

async function votesFontsReady() {
    try {
        await Promise.all([document.fonts?.load(`100px "Jua"`, "the votes are in @2026"), document.fonts?.ready]);
    } catch (_) { /* The fallback font still draws a card. */ }
}

function votesCanvas() {
    const canvas = document.createElement("canvas");
    canvas.width = VOTES_CARD_WIDTH;
    canvas.height = VOTES_CARD_HEIGHT;
    return canvas;
}

/** "The votes are in" as a PNG file (`card` from votes-are-in/model.js recapCard). */
export async function createVotesAreInCardFile(card) {
    await votesFontsReady();
    const canvas = votesCanvas();
    drawVotesCard(canvas.getContext("2d"), card, { logo: await loadVotesLogo() });
    return new File([await canvasBlob(canvas)], "the-votes-are-in.png", { type: "image/png" });
}

/**
 * "Picked me the most" as a PNG file. The photo is the voter's own profile
 * photo from the reveal answer; one that can't load or be drawn (no CORS)
 * reads as none, and the card draws initials, as iOS does without a photo.
 */
export async function createVotesAreInRevealFile(card, { voterName, photoURL = null, picks = null }) {
    await votesFontsReady();
    const [photo, logo] = await Promise.all([photoURL ? loadShareArtwork(photoURL) : null, loadVotesLogo()]);
    const canvas = votesCanvas();
    const context = canvas.getContext("2d");
    try {
        drawVotesRevealCard(context, card, { voterName, photo, picks, logo });
        return new File([await canvasBlob(canvas)], "the-votes-are-in-picked-me.png", { type: "image/png" });
    } catch (error) {
        if (!photo || error?.name !== "SecurityError") throw error;
        drawVotesRevealCard(context, card, { voterName, photo: null, picks, logo });
        return new File([await canvasBlob(canvas)], "the-votes-are-in-picked-me.png", { type: "image/png" });
    }
}
