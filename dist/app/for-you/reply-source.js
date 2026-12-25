// What a video reply says about the post or comment it answers (six7 ios
// ForYouReplyToChip, ForYouPostReplyCard.swift, ForYouReplyCommentSticker.swift).
// A reply to a post has the "Reply to @x" chip over its caption, or its movable
// card on the video. A reply to a comment has the comment on the video. A tap
// opens the original; on a comment, "See comment" first. Loaded only for a reply.

import { setRuntimeStyles } from "../runtime-style.js";
import { avatarMarkup, esc } from "./view.js";

const ARROW = '<svg class="fy-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M10.5 4.5v4C17.2 9 20.5 13.2 21 19.5c-2.2-3.3-5.3-4.8-10.5-4.8v4.3L3 11.8l7.5-7.3Z" fill="currentColor"/></svg>';
const BUBBLE_MS = 4000;

/** What the page draws, or null. A comment's own switch is the server's: it stops sending the comment. */
export function replySource(post, config) {
    if (post?.kind !== "video") return null;
    const comment = post.reply_to_comment;
    if (comment?.comment_id && comment.post_id) {
        const username = comment.author?.username || "";
        return {
            kind: "comment", movable: comment.native_sticker === true, placement: comment.sticker_placement,
            title: username ? `Reply to @${username}’s comment` : "Reply to a comment", body: comment.body || "", author: comment.author,
            postId: comment.post_id, commentId: comment.comment_id, rootCommentId: comment.root_comment_id || null,
        };
    }
    const original = post.reply_to;
    if (!original?.post_id || config?.for_you_video_replies_enabled !== true) return null;
    // An older server names no kind: it took replies to videos only.
    const video = original.kind !== "carousel";
    const chip = original.username ? `Reply to @${original.username}` : "Reply to a video";
    const movable = original.native_sticker === true;
    return {
        kind: movable ? "card" : "chip", movable, placement: original.sticker_placement, postId: original.post_id,
        title: movable && video && original.username ? `${chip}’s video` : chip,
        hint: video ? "Opens the video this replies to" : "Opens the post this replies to",
    };
}

/** The part of the player's area that shows the picture on a phone (ForYouReplyStickerFrame.projectedCrop). */
function crop(area, picture, fills) {
    const { width, height } = picture || area;
    const scale = Math[fills ? "max" : "min"](area.width / width, area.height / height);
    let w = width * scale, h = height * scale;
    if (fills) [w, h] = [Math.min(w, h * 402 / 874), Math.min(h, w * 874 / 402)];
    return { x: (area.width - w) / 2, y: (area.height - h) / 2, width: w, height: h };
}

/** ForYouPlacedSticker: the card's scale, its widest, and the room that keeps it off the header, rail and caption. */
export function movableFrame(area, picture, fills, placement) {
    const whole = crop(area, picture, fills);
    const x = Math.max(0, whole.x), y = Math.max(0, whole.y);
    const seen = { x, y, width: Math.min(area.width, whole.x + whole.width) - x, height: Math.min(area.height, whole.y + whole.height) - y };
    const { x: px = 12 / 402, y: py = 160 / 874, scale: size = 1 } = placement || {};
    const scale = Math.min(1.35, Math.max(.75, size));
    const left = seen.x + seen.width * 12 / 402, top = seen.y + seen.height * .16;
    const right = seen.x + seen.width * .82, bottom = seen.y + seen.height * .69;
    return {
        unit: Math.min(seen.width, seen.height) / 402 * scale, width: Math.min(seen.width * .75 * scale, right - left), height: bottom - top,
        // The card moves up or left only as far as its own size needs.
        at: (width, height) => ({
            x: Math.max(left, Math.min(seen.x + seen.width * Math.min(.82 - .55 * scale, Math.max(12 / 402, px)), right - width)),
            y: Math.max(top, Math.min(seen.y + seen.height * Math.min(.69 - .21 * scale, Math.max(.16, py)), bottom - height)),
        }),
    };
}

/** ForYouReplyStickerFrame.rect: the comment's fixed place. */
export function fixedFrame(area, picture, fills) {
    const whole = crop(area, picture, fills);
    return { x: Math.max(0, whole.x + whole.width * 12 / 402), y: Math.max(0, whole.y + whole.height * 160 / 874) };
}

function pictureOf(media) {
    const sized = item => item?.width > 0 && item.height > 0;
    return sized(media) ? media : media?.variants?.find(sized) || null;
}

let followed;

/**
 * Draws it on a page that was just built. `open` takes `{ postId, commentId, rootCommentId }`
 * and the control the tap was on; `profile` reads the comment's author for the bubble's photo.
 */
export function paintReply({ page, post, config, open, profile }) {
    const source = replySource(post, config);
    const media = page.querySelector("[data-fy-media]");
    if (!source || !media || page.querySelector("[data-fy-reply]")) return;
    if (source.kind === "chip") {
        page.querySelector(".fy-owner-row").insertAdjacentHTML("beforebegin", `<button class="fy-reply-chip" type="button" data-fy-reply data-haptic="manual" aria-description="${source.hint}"><span>${ARROW}<b>${esc(source.title)}</b></span></button>`);
        const chip = page.querySelector("[data-fy-reply]");
        chip.addEventListener("click", () => open(source, chip));
        return;
    }
    const comment = source.kind === "comment";
    // The picture goes with the video (a pinch, the comments' small player); its control stays on the page.
    media.insertAdjacentHTML("beforeend", `<div class="fy-reply-card is-${comment ? source.movable ? "comment" : "fixed" : "post"}" aria-hidden="true"><b>${esc(source.title)}</b>${source.body ? `<p>${esc(source.body)}</p>` : ""}</div>`);
    page.querySelector("[data-fy-tap]").insertAdjacentHTML("afterend", `<div class="fy-reply-hit"><button type="button" data-fy-reply data-haptic="${comment && source.movable ? "manual" : "selection"}" aria-label="${esc(comment ? `${source.title}. ${source.body}` : source.title)}" aria-description="${comment ? source.movable ? "See comment" : "Opens the comment" : source.hint}"></button></div>`);
    const card = media.querySelector(".fy-reply-card");
    const hit = page.querySelector(".fy-reply-hit");
    const button = hit.firstElementChild;
    media.placeReply = () => {
        if (!card.isConnected) return followed.unobserve(media);
        const area = { width: media.clientWidth, height: media.clientHeight };
        if (!area.width || !area.height) return;
        const picture = pictureOf(post.media[0]);
        const fills = getComputedStyle(media.querySelector(".fy-poster")).objectFit === "cover";
        let at;
        if (source.movable) {
            const frame = movableFrame(area, picture, fills, source.placement);
            const text = card.querySelector("p");
            setRuntimeStyles(card, { "--fy-reply-unit": `${frame.unit}px`, "max-width": `${frame.width}px`, "--fy-reply-body": 15 });
            // Six lines at most: a long comment gets smaller type, never a cut.
            for (let size = 14; text && size > 1 && (text.offsetHeight > (size + 1) * frame.unit * 6 + 1 || card.offsetHeight > frame.height); size--) {
                setRuntimeStyles(card, { "--fy-reply-body": size });
            }
            at = frame.at(card.offsetWidth, card.offsetHeight);
        } else at = fixedFrame(area, picture, fills);
        const place = { left: `${at.x}px`, top: `${at.y}px` };
        setRuntimeStyles(card, place);
        setRuntimeStyles(hit, place);
        setRuntimeStyles(button, { width: `${card.offsetWidth}px`, height: `${card.offsetHeight}px` });
    };
    followed ||= new ResizeObserver(entries => { for (const { target } of entries) target.placeReply?.(); });
    followed.observe(media);

    let bubble;
    function closeBubble() {
        bubble?.abort();
        bubble = null;
        hit.querySelector(".fy-reply-see")?.remove();
    }
    function openBubble() {
        bubble = new AbortController();
        const { signal } = bubble;
        const { author } = source;
        hit.insertAdjacentHTML("beforeend", `<button class="fy-reply-see" type="button" data-haptic="selection"><span>${avatarMarkup(author, { size: "see" })}See comment</span></button>`);
        const see = hit.lastElementChild;
        see.addEventListener("click", () => { closeBubble(); open(source, button); });
        page.addEventListener("click", event => { if (!hit.contains(event.target)) closeBubble(); }, { capture: true, signal });
        const timer = setTimeout(closeBubble, BUBBLE_MS);
        signal.addEventListener("abort", () => clearTimeout(timer));
        if (author?.user_id && !author.avatar_url) profile(author.user_id, source.commentId).then(found => {
            if (!found?.avatar_url || signal.aborted) return;
            see.querySelector(".fy-avatar").outerHTML = avatarMarkup(found, { size: "see" });
        }).catch(() => null);
    }
    button.addEventListener("click", event => {
        // As VoiceOver on the iPhone, a keyboard or a screen reader goes straight there.
        if (!comment || !source.movable || !event.detail) return void open(source, button);
        if (bubble) closeBubble();
        else openBubble();
    });
}
