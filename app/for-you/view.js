// For You markup. Behaviour hooks are `data-fy-*` attributes only; classes
// are presentation and may change freely.

import { photoBlank, photoOf } from "./photos.js";
import {
    COPY, followBadge, formatShort, isVideoPost, likeCount, likedByLine, ownerLine, relationTag, spokenCount,
} from "./model.js";

export const esc = (value) => String(value ?? "").replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]);

const svg = (body, viewBox = "0 0 24 24") => `<svg class="fy-icon" viewBox="${viewBox}" aria-hidden="true" focusable="false">${body}</svg>`;
export const ICONS = {
    repost: svg('<path d="M4 11V9a3 3 0 0 1 3-3h11m0 0-3-3m3 3-3 3M20 13v2a3 3 0 0 1-3 3H6m0 0 3 3m-3-3 3-3" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>'),
    heart: svg('<path d="M12 21.2 10.6 20C5.4 15.3 2 12.2 2 8.4 2 5.3 4.4 3 7.4 3c1.7 0 3.4.8 4.6 2.1C13.2 3.8 14.9 3 16.6 3 19.6 3 22 5.3 22 8.4c0 3.8-3.4 6.9-8.6 11.6L12 21.2Z" fill="currentColor"/>'),
    comment: svg('<path d="M12 3c5.5 0 9.5 3.6 9.5 8.2 0 4.6-4 8.2-9.5 8.2-1 0-2-.1-2.9-.4L4 21l1.3-4.2C3.5 15.3 2.5 13.4 2.5 11.2 2.5 6.6 6.5 3 12 3Z" fill="currentColor"/><circle cx="7.8" cy="11.2" r="1.3" fill="#000" opacity=".55"/><circle cx="12" cy="11.2" r="1.3" fill="#000" opacity=".55"/><circle cx="16.2" cy="11.2" r="1.3" fill="#000" opacity=".55"/>'),
    // SF Symbol arrowshape.turn.up.right.fill (ForYouRail.swift's Share).
    share: svg('<path d="M13.5 4.5v4C6.8 9 3.5 13.2 3 19.5c2.2-3.3 5.3-4.8 10.5-4.8v4.3L21 11.8l-7.5-7.3Z" fill="currentColor"/>'),
    more: svg('<circle cx="5" cy="12" r="2.1" fill="currentColor"/><circle cx="12" cy="12" r="2.1" fill="currentColor"/><circle cx="19" cy="12" r="2.1" fill="currentColor"/>'),
    play: svg('<path d="M7 4.5v15l12.5-7.5L7 4.5Z" fill="currentColor"/>'),
    muted: svg('<path d="M3 9.5h3.8L11.5 5v14l-4.7-4.5H3v-5Z" fill="currentColor"/><path d="m15.5 9.5 5 5m0-5-5 5" stroke="currentColor" stroke-width="2" stroke-linecap="round" fill="none"/>'),
    plus: svg('<path d="M12 6v12M6 12h12" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" fill="none"/>'),
    check: svg('<path d="m6.5 12.5 3.5 3.5 7.5-8" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" fill="none"/>'),
    person: svg('<circle cx="12" cy="12" r="11" fill="currentColor" opacity=".35"/><circle cx="12" cy="9.5" r="4" fill="currentColor"/><path d="M4.8 19.2c1.6-3 4.1-4.4 7.2-4.4s5.6 1.4 7.2 4.4" fill="currentColor"/>'),
    close: svg('<path d="m6 6 12 12M18 6 6 18" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" fill="none"/>'),
    back: svg('<path d="M15 5 8 12l7 7" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" fill="none"/>'),
    eye: svg('<path d="M12 5.5c4.6 0 8.3 3.3 9.5 6.5-1.2 3.2-4.9 6.5-9.5 6.5S3.7 15.2 2.5 12C3.7 8.8 7.4 5.5 12 5.5Z" fill="none" stroke="currentColor" stroke-width="2"/><circle cx="12" cy="12" r="3" fill="currentColor"/>'),
    flag: svg('<path d="M5 21V4m0 0h11l-2 4 2 4H5" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" fill="none"/>'),
    heartSlash: svg('<path d="M12 20.5 10.6 19.3C5.6 14.8 2.5 12 2.5 8.4 2.5 5.6 4.7 3.5 7.4 3.5c1.7 0 3.4.8 4.6 2.1 1.2-1.3 2.9-2.1 4.6-2.1 2.7 0 4.9 2.1 4.9 4.9 0 3.6-3.1 6.4-8.1 10.9L12 20.5Z" fill="none" stroke="currentColor" stroke-width="2"/><path d="M4 3.5 20 20" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/>'),
    hand: svg('<path d="M8 12V5.5a1.5 1.5 0 0 1 3 0V11m0-6.5V4a1.5 1.5 0 0 1 3 0v7m0-6a1.5 1.5 0 0 1 3 0v7m0-4a1.5 1.5 0 0 1 3 0v5c0 4.4-3.1 8-7.5 8-3 0-4.8-1.4-6.3-3.6L3.4 13a1.6 1.6 0 0 1 2.6-1.8L8 14" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" fill="none"/>'),
    grid: svg('<path d="M3 3h5v5H3zM9.5 3h5v5h-5zM16 3h5v5h-5zM3 9.5h5v5H3zM9.5 9.5h5v5h-5zM16 9.5h5v5h-5zM3 16h5v5H3zM9.5 16h5v5h-5zM16 16h5v5h-5z" fill="currentColor"/>'),
    stack: svg('<rect x="7" y="7" width="13" height="13" rx="2.5" fill="currentColor"/><path d="M4 16V6.5A2.5 2.5 0 0 1 6.5 4H16" stroke="currentColor" stroke-width="2" fill="none" stroke-linecap="round"/>'),
    // SF Symbol music.note (ForYouCarouselParts.swift).
    music: svg('<path d="M11 17.2a3 3 0 1 1-6 0 3 3 0 0 1 6 0ZM11 17.2V3.5c.5 3.4 6 3.9 6 8.5" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" fill="none"/>'),
    // CreatorBadge.swift: SF Symbol checkmark.seal.fill.
    seal: svg('<path d="M12 2.2l2.3 1.7 2.8-.3 1.1 2.6 2.6 1.1-.3 2.8 1.7 2.3-1.7 2.3.3 2.8-2.6 1.1-1.1 2.6-2.8-.3L12 21.8l-2.3-1.7-2.8.3-1.1-2.6-2.6-1.1.3-2.8L1.8 12l1.7-2.3-.3-2.8 2.6-1.1 1.1-2.6 2.8.3L12 2.2Z" fill="currentColor"/><path d="m8 12.2 2.7 2.7L16.2 9.4" stroke="#fff" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" fill="none"/>'),
    // SF Symbols bell / bell.fill (ForYouPostBellButton).
    bell: svg('<path d="M12 3.5a5.5 5.5 0 0 0-5.5 5.5v3.6L4.8 15.4c-.4.7.1 1.6.9 1.6h12.6c.8 0 1.3-.9.9-1.6l-1.7-2.8V9A5.5 5.5 0 0 0 12 3.5Z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/><path d="M9.8 19.3a2.3 2.3 0 0 0 4.4 0" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>'),
    bellFill: svg('<path d="M12 3.5a5.5 5.5 0 0 0-5.5 5.5v3.6L4.8 15.4c-.4.7.1 1.6.9 1.6h12.6c.8 0 1.3-.9.9-1.6l-1.7-2.8V9A5.5 5.5 0 0 0 12 3.5Z" fill="currentColor"/><path d="M9.8 19.3a2.3 2.3 0 0 0 4.4 0" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>'),
    // SF Symbol wifi.exclamationmark (ProfileLoadErrorCard).
    wifiOff: svg('<path d="M3 9.5a13 13 0 0 1 18 0M6.2 12.8a8.5 8.5 0 0 1 11.6 0" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/><path d="M12 15v3.2" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/><circle cx="12" cy="21" r="1.3" fill="currentColor"/>'),
    // SF Symbol clock.arrow.circlepath (Watch history, Recent).
    clock: svg('<path d="M4.5 12a7.5 7.5 0 1 0 2.2-5.3M4.5 4.5v3.8h3.8M12 8v4.5l3 2" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>'),
    search: svg('<circle cx="10.5" cy="10.5" r="6.5" fill="none" stroke="currentColor" stroke-width="2.4"/><path d="m15.5 15.5 5 5" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/>'),
    personMinus: svg('<circle cx="10" cy="8.5" r="4" fill="currentColor"/><path d="M3 20c1.2-3.4 3.8-5.2 7-5.2s5.8 1.8 7 5.2" fill="currentColor"/><path d="M16.5 10h5" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/>'),
    lock: svg('<rect x="5" y="10.5" width="14" height="10" rx="2.5" fill="currentColor"/><path d="M8 10.5V8a4 4 0 0 1 8 0v2.5" stroke="currentColor" stroke-width="2.2" fill="none"/>'),
};

// CreatorBadgeMark is the same fixed blue on surfaces and over media.
export const CREATOR_MARK = `<span class="fy-creator-star" role="img" aria-label="Verified">${ICONS.seal}</span>`;
// SchoolEmailRowMark: the server sends the yes/no only while the badge is on for the viewer.
export const SCHOOL_MARK = `<span class="fy-c-school-mark" role="img" aria-label="School email verified"><svg class="fy-icon" viewBox="0 0 25 20" aria-hidden="true" focusable="false"><path d="M12.5 4Q7.5 .4 1.5 2V16Q7.5 14.4 12.5 18ZM12.5 4Q17.5 .4 23.5 2V16Q17.5 14.4 12.5 18Z" fill="var(--fy-c-school-pages)" stroke="var(--dark-teal)" stroke-width="2.6" stroke-linejoin="round" stroke-linecap="round"/><path d="M15 10 17.25 12 21.25 7.2" fill="none" stroke="var(--dark-teal)" stroke-width="2.9" stroke-linecap="round" stroke-linejoin="round"/></svg></span>`;

// Image errors do not bubble. Capture only avatar failures so a bad thumbnail
// cannot interfere with video or poster recovery, or replace a later photo.
export function onAvatarError({ target }) {
    if (target.matches("img[data-fy-avatar]") && target.complete && !target.naturalWidth) target.outerHTML = ICONS.person;
}

/** Someone's photo, which photos.js draws, or the person icon. */
export function photoMarkup(owner, attributes) {
    const photo = photoOf(owner);
    return photo ? `<valid-photo ${attributes} aria-hidden="true" ${photo.name}="${esc(photo.value)}"></valid-photo>`
        : `<span ${attributes} aria-hidden="true">${ICONS.person}</span>`;
}
photoBlank(ICONS.person);

export const avatarMarkup = (owner, { size = "rail", className = "" } = {}) => photoMarkup(owner, `class="fy-avatar fy-avatar-${size} ${className}"`);

/**
 * ForYouCaptionText / ForYouTextLinks: each stored #tag bold and tappable (its
 * tag page), each server @mention tappable (that For You profile).
 */
export function captionLinks(caption, post, { tags: tagsOn = true } = {}) {
    const tags = new Set((tagsOn ? post?.hashtags || [] : []).map((tag) => String(tag).replace(/^#/, "").toLowerCase()));
    const mentions = new Map((post?.caption_mentions || []).filter((item) => item?.username && item.identity_id)
        .map((item) => [String(item.username).toLowerCase(), item.identity_id]));
    return String(caption).split(/(#[\p{L}\p{N}_]+|@[A-Za-z0-9._]{0,29}[A-Za-z0-9_])/u).map((part) => {
        if (part.startsWith("#") && tags.has(part.slice(1).toLowerCase())) return `<button class="fy-caption-link is-tag" type="button" data-fy-tag="${esc(part.slice(1).toLowerCase())}">${esc(part)}</button>`;
        const id = part.startsWith("@") ? mentions.get(part.slice(1).toLowerCase()) : null;
        return id ? `<button class="fy-caption-link" type="button" data-fy-caption-mention="${esc(id)}">${esc(part)}</button>` : esc(part);
    }).join("");
}

function captionMarkup(post, options) {
    const caption = String(post.caption || "").trim();
    if (!caption) return "";
    return `<div class="fy-caption" data-fy-caption>
        <p class="fy-caption-text" data-fy-caption-text>${captionLinks(caption, post, options)}</p>
        <button class="fy-caption-toggle" type="button" data-fy-action="caption" aria-label="${COPY.showCaption}" hidden>${COPY.more}</button>
    </div>`;
}

/** SoundText.line: "title · @owner" ("original sound" when unnamed). */
export function soundRowText(sound) {
    const title = String(sound?.title || "").trim() || "original sound";
    return sound?.owner_username ? `${title} · @${sound.owner_username}` : title;
}

export function railLikeMarkup(post, { watchOnly = false } = {}) {
    const liked = Boolean(post.liked_by_me);
    const count = likeCount(post);
    const label = watchOnly ? COPY.likes : liked ? COPY.unlike : COPY.like;
    return `<button class="fy-rail-button fy-like${liked ? " is-liked" : ""}" type="button" data-fy-action="like" data-haptic="manual" aria-pressed="${liked}" aria-label="${label}" aria-description="${esc(spokenCount(count, "like"))}"${watchOnly ? " disabled" : ""}>${ICONS.heart}<span class="fy-rail-count"><span data-fy-like-count>${formatShort(count)}</span></span></button>`;
}

export function followBadgeMarkup(post) {
    const badge = followBadge(post);
    if (!badge) return "";
    return `<button class="fy-follow-badge${badge.state === "requested" ? " is-requested" : ""}" type="button" data-fy-action="follow" aria-label="${esc(badge.label)}">${badge.state === "requested" ? ICONS.check : ICONS.plus}</button>`;
}

// ForYouLayout.fills in ForYouPoster.swift. Imported clips can have only
// rendition dimensions. Until we know the shape, keep the full frame.
function fillsPortrait(media) {
    const sized = item => Number.isFinite(item?.width) && item.width > 0 && Number.isFinite(item.height) && item.height > 0;
    const size = sized(media) ? media : media.variants?.find(sized);
    return Boolean(size) && size.height / size.width >= 1.6;
}

// A carousel near the screen brings its first two photos. The rest follow two
// ahead of the one on screen (controller.js loadPhotos), never all 40 at once.
const PHOTOS_AT_FIRST = 2;

function mediaMarkup(post) {
    if (isVideoPost(post)) {
        const media = post.media[0];
        return `<div class="fy-media fy-media-video${fillsPortrait(media) ? " is-fill" : ""}" data-fy-media>
            <img class="fy-poster" data-fy-poster data-src="${esc(media.thumbnail_url || "")}" alt="" decoding="async" width="${Number(media.width) || 720}" height="${Number(media.height) || 1280}">
        </div>`;
    }
    const photos = post.media || [];
    const counter = photos.length > 1 ? `<span class="fy-counter" data-fy-counter aria-label="Photo 1 of ${photos.length}">1/${photos.length}</span>` : "";
    return `<div class="fy-media fy-media-photos" data-fy-media>
        <div class="fy-carousel" data-fy-carousel>${photos.map((photo, index) => `<div class="fy-photo-frame"><img class="fy-photo" data-fy-photo="${index}" ${index < PHOTOS_AT_FIRST ? `data-src="${esc(photo.url || photo.thumbnail_url || "")}"` : "data-fy-later"} alt="" decoding="async" width="${Number(photo.width) || 720}" height="${Number(photo.height) || 960}"></div>`).join("")}</div>
        ${counter}
    </div>`;
}

export function friendsLikedMarkup(likes) {
    if (!likes) return "";
    const { friends, total } = likes;
    return `<button class="fy-liked-by" type="button" data-fy-action="friends-liked" data-haptic="light" aria-haspopup="dialog"
        aria-label="${esc(likedByLine(friends, total, true))}" aria-description="Shows the friends who liked it"><span class="fy-liker-faces">${friends.map(friend => avatarMarkup(friend, { size: "liker" })).join("")}</span>${ICONS.heart}<span>${esc(likedByLine(friends, total))}</span></button>`;
}

/**
 * One post page. `watchOnlyLine`: the iOS watch-only line, when the viewer can't
 * interact. `covered`: a video reply whose minute is over (reply-access.js), so
 * the page is black and says nothing of it (ForYouReplyAccessView).
 */
export function postPageMarkup(post, { watchOnlyLine = null, canFollow = true, discover = true, likes = null, covered = false } = {}) {
    if (covered) return `<article class="fy-page" data-fy-page="${esc(post.id)}" aria-roledescription="post" aria-label="Post"><div class="fy-media" data-fy-media data-fy-covered></div></article>`;
    const owner = post.owner || {};
    const handle = ownerLine(owner);
    const tag = owner.is_mine ? null : relationTag(post.feed_source);
    const photos = post.kind === "carousel" ? (post.media || []).length : 0;
    const dots = photos > 1 && photos <= 10
        ? `<span class="fy-dots" data-fy-dots aria-hidden="true">${post.media.map((_, index) => `<i${index === 0 ? ' class="is-current"' : ""}></i>`).join("")}</span>` : "";
    const opensProfile = owner.user_id && (owner.identity_kind === "alt" || (owner.identity_kind === "main" && !owner.is_mine));
    const profileLabel = owner.identity_kind === "alt" ? `Open @${owner.username || "For You"} profile${owner.creator_badge ? ", Verified" : ""}` : handle;
    return `<article class="fy-page" data-fy-page="${esc(post.id)}" aria-roledescription="post" aria-label="${esc(handle ? `Post by ${handle}` : "Post")}">
        ${mediaMarkup(post)}
        <div class="fy-scrim" aria-hidden="true"></div>
        <button class="fy-tap" type="button" data-fy-tap data-haptic="manual" aria-label="${isVideoPost(post) ? "Video" : "Photos"}"></button>
        <span class="fy-sound-hint" data-fy-sound-hint>${ICONS.muted}<span>${COPY.soundFailed}</span></span>
        <span class="fy-paused" data-fy-paused aria-label="${COPY.videoPaused}" role="img" hidden>${ICONS.play}</span>
        <p class="fy-pill" data-fy-pill role="status" hidden></p>
        <div class="fy-info">
            <button class="fy-repost-retry" type="button" data-fy-action="retry-repost" hidden><span role="alert"></span> <strong>${COPY.retryRepost}</strong></button>
            ${dots}
            ${friendsLikedMarkup(likes)}
            <div class="fy-owner-row">
                ${opensProfile ? `<button class="fy-owner" type="button" data-fy-action="profile">${esc(handle)}</button>` : `<span class="fy-owner">${esc(handle)}</span>`}
                ${owner.identity_kind === "alt" && owner.creator_badge ? CREATOR_MARK : ""}${owner.identity_kind === "alt" && owner.school_email_verified ? SCHOOL_MARK : ""}
                ${tag ? `<span class="fy-relation">${esc(tag)}</span>` : ""}
            </div>
            ${captionMarkup(post, { tags: discover })}
            ${post.music_credit?.title ? `<p class="fy-music" aria-label="Music: ${esc(post.music_credit.title)}${post.music_credit.artist ? ` – ${esc(post.music_credit.artist)}` : ""}">${ICONS.music}${esc(post.music_credit.title)}${post.music_credit.artist ? ` – ${esc(post.music_credit.artist)}` : ""}</p>` : ""}
            ${watchOnlyLine ? `<p class="fy-watch-only">${ICONS.eye}<span>${esc(watchOnlyLine)}</span></p>` : ""}
        </div>
        <div class="fy-rail">
            <div class="fy-rail-avatar">
                ${opensProfile ? `<button class="fy-avatar-button" type="button" data-fy-action="profile" aria-label="${esc(profileLabel)}">${avatarMarkup(owner)}</button>` : avatarMarkup(owner)}
                <span data-fy-follow-slot>${canFollow ? followBadgeMarkup(post) : ""}</span>
            </div>
            ${railLikeMarkup(post, { watchOnly: Boolean(watchOnlyLine) })}
            <button class="fy-rail-button" type="button" data-fy-action="comments" aria-label="${COPY.comments}" aria-description="${esc(spokenCount(post.counts?.comments, "comment"))}">${ICONS.comment}<span class="fy-rail-count">${formatShort(post.counts?.comments)}</span></button>
            <button class="fy-rail-button fy-repost" type="button" data-fy-action="repost" hidden>${ICONS.repost}<span class="fy-rail-count"></span></button>
            <button class="fy-rail-button fy-share" type="button" data-fy-action="share" aria-label="${COPY.share}" aria-description="${esc(spokenCount(post.counts?.shares, "share"))}">${ICONS.share}<span class="fy-rail-count">${Number(post.counts?.shares) > 0 ? formatShort(post.counts.shares) : COPY.share}</span></button>
            ${owner.is_mine ? `<button class="fy-rail-button" type="button" data-fy-action="options" aria-label="Post options">${ICONS.more}</button>` : ""}
            ${discover && post.sound?.id ? `<button class="fy-sound-disc" type="button" data-fy-action="sound" aria-label="${esc(`Sound: ${soundRowText(post.sound)}`)}"><span class="fy-sound-disc-art">${post.sound.artwork_url ? `<img src="${esc(post.sound.artwork_url)}" alt="" decoding="async" loading="lazy">` : ICONS.music}</span></button>` : ""}
        </div>
        ${isVideoPost(post) ? `
            <button type="button" data-fy-speed data-haptic="manual">Play at double speed</button>
            <span class="fy-2x" aria-hidden="true">2×</span>
            <div class="fy-progress" role="slider" tabindex="0" aria-label="Video position" aria-valuemin="0" aria-valuenow="0">
                <span data-fy-progress></span>
                <div class="fy-seek-time" aria-hidden="true"><small></small><b></b></div>
            </div>` : ""}
        <span class="fy-burst" data-fy-burst aria-hidden="true"></span>
    </article>`;
}

/** The feed's states (ForYouScreen): loading, empty or failed card, and the end page. */
export function stateMarkup(state, { watchOnly = false } = {}) {
    if (state === "loading") return `<div class="fy-state fy-state-loading" role="status"><span class="fy-spinner" aria-hidden="true"></span><span class="visually-hidden">${COPY.loadingPosts}</span></div>`;
    const failed = state === "failed";
    const title = failed ? COPY.failedTitle : state === "pending" ? COPY.pendingTitle : COPY.emptyTitle;
    const message = failed ? COPY.failedMessage : state === "pending" ? COPY.pendingMessage : watchOnly ? COPY.emptyMessageWatchOnly : COPY.emptyMessage;
    const button = failed || state === "pending" ? COPY.tryAgain : COPY.refresh;
    return `<div class="fy-state fy-state-card" role="status">
        <div class="fy-empty-card">
            <span class="fy-empty-icon" aria-hidden="true">${failed ? "!" : ICONS.play}</span>
            <h2>${esc(title)}</h2>
            <p>${esc(message)}</p>
            <button class="fy-state-button" type="button" data-fy-action="reload">${esc(button)}</button>
        </div>
    </div>`;
}

export function feedCardMarkup(kind) {
    // People to follow (follow-suggest.js fills it). It has no "Keep watching"
    // on the iPhone; the pager wires that button on every card.
    if (kind === "follow-suggest") return `<section class="fy-page fy-suggest" data-fy-card="${kind}" aria-labelledby="fySuggestTitle">
        <div class="fy-suggest-card">
            <h2 id="fySuggestTitle">People to follow</h2>
            <div class="fy-suggest-list" data-fy-suggest-list></div>
            <button class="fy-suggest-dismiss" type="button" data-fy-suggest-dismiss>Don’t show again</button>
        </div>
        <button type="button" data-fy-continue hidden></button>
    </section>`;
    const caughtUp = kind === "caught-up";
    const star = svg('<path fill="currentColor" d="m12 1.7 3.16 6.42 7.08 1.02-5.12 5 1.2 7.04L12 17.85l-6.33 3.33 1.21-7.04-5.12-5 7.08-1.02Z"/>');
    return `<section class="fy-page fy-feed-card" data-fy-card="${kind}">
        <div class="fy-feed-message">
            ${caughtUp ? ICONS.seal : star}
            <h2>${caughtUp ? "You're all caught up 🎉" : "You've seen everything new"}</h2>
            <p>${caughtUp ? "You've seen what's new from your school and friends. Here's what's popular on Valid." : "Here are some favorites while you wait."}</p>
        </div>
        <button type="button" data-fy-continue>Keep watching</button>
    </section>`;
}

export function endPageMarkup({ failed = false, hasMore = false, loading = false } = {}) {
    const title = failed ? COPY.endFailedTitle : hasMore ? COPY.pendingTitle : COPY.endTitle;
    const message = failed ? COPY.failedMessage : hasMore ? COPY.pendingMessage : COPY.endMessage;
    return `<section class="fy-page fy-end" data-fy-end aria-label="${esc(title)}">
        <div class="fy-end-inner">
            <span class="fy-end-icon" aria-hidden="true">${failed ? "!" : ICONS.check}</span>
            <h2>${esc(title)}</h2>
            <p>${esc(message)}</p>
            ${loading ? `<span class="fy-spinner" role="status" aria-label="${COPY.loadingMore}"></span>`
                : `<button class="fy-state-button" type="button" data-fy-action="${hasMore || failed ? "more-posts" : "reload"}">${hasMore || failed ? COPY.tryAgain : COPY.refresh}</button>`}
        </div>
    </section>`;
}

/**
 * The header row (FeedModeSwitch.swift FeedModeHeader): For You's slot on
 * the left (+ Post to For You), the For You · Feed switch centred, For You's
 * slot on the right (the profile button, then Search). Each feature mounts
 * its own button into `[data-fy-header-start]` / `[data-fy-header-end]` of
 * the For You layer. On the Feed page the slots are empty spacers (the
 * iPhone fades those buttons out there), so the switch never moves.
 */
export function headerRowMarkup(mode, { slots = true } = {}) {
    const slot = (side) => `<div class="fy-header-${side}"${slots ? ` data-fy-header-${side}` : ' aria-hidden="true"'}></div>`;
    return `<div class="fy-header-row">${slot("start")}${modeSwitchMarkup(mode)}${slot("end")}</div>`;
}

export function modeSwitchMarkup(mode) {
    const item = (value, label) => `<button class="fy-mode${mode === value ? " is-selected" : ""}" type="button" data-haptic="selection" data-fy-mode="${value}" aria-pressed="${mode === value}">${label}${value === "feed" ? '<span class="fy-mode-badge" data-fy-feed-badge></span>' : ""}</button>`;
    return `<div class="fy-mode-switch" role="group" aria-label="${COPY.forYou} or ${COPY.feed}">${item("for-you", COPY.forYou)}${item("feed", COPY.feed)}</div>`;
}
