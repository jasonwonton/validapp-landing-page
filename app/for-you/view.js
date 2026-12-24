// For You markup. Behaviour hooks are `data-fy-*` attributes only; classes
// are presentation and may change freely.

import {
    COPY, followBadge, formatShort, isVideoPost, likeCount, likedByLine, ownerLine, relationTag, spokenCount,
} from "./model.js";
import { uiIcon } from "../ui-icons.js";

export const esc = (value) => String(value ?? "").replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]);

const svg = (body, viewBox = "0 0 24 24") => `<svg class="fy-icon" viewBox="${viewBox}" fill="none" stroke="currentColor" stroke-width="2.25" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${body}</svg>`;
const shared = (name) => uiIcon(name, "fy-icon");
// The app's one icon family (ui-icons.js). Each note names the iPhone's symbol.
export const ICONS = {
    // arrow.2.squarepath, ellipsis.bubble.fill and arrowshape.turn.up.right.fill (ForYouRail.swift).
    repost: svg('<path d="M18.75 8.25l2.25-2.25L18.75 3.75M3 12A6 6 0 0 1 9 6H21M5.25 15.75L3 18l2.25 2.25M21 12a6 6 0 0 1-6 6H3"/>'),
    heart: shared("heart-filled"),
    comment: svg('<g transform="translate(-1.9 -1.8) scale(1.16)"><path fill="currentColor" stroke="none" fill-rule="evenodd" d="M6.4 2.6h11.2A4.6 4.6 0 0 1 22.2 7.2v6.6a4.6 4.6 0 0 1-4.6 4.6h-6.5l-4 3.5a1 1 0 0 1-1.65-.75V18.3A4.6 4.6 0 0 1 1.8 13.8V7.2A4.6 4.6 0 0 1 6.4 2.6ZM5.9 10.5a1.45 1.45 0 1 0 2.9 0 1.45 1.45 0 0 0-2.9 0ZM10.55 10.5a1.45 1.45 0 1 0 2.9 0 1.45 1.45 0 0 0-2.9 0ZM15.2 10.5a1.45 1.45 0 1 0 2.9 0 1.45 1.45 0 0 0-2.9 0Z"/></g>'),
    share: svg('<g transform="translate(-1 -1) scale(1.08)"><path fill="currentColor" stroke-width="1" d="M22.28 11.03l-7.5 7.5A.75.75 0 0 1 13.5 18V14.27c-5.35.31-9.02 3.78-10.05 4.88h0a1.12 1.12 0 0 1-1.94-.9c.35-3.03 2-5.94 4.66-8.19 2.21-1.88 4.9-3.07 7.33-3.28V3a.75.75 0 0 1 1.28-.53l7.5 7.5A.75.75 0 0 1 22.28 11.03Z"/></g>'),
    more: shared("more"),
    play: shared("play"),
    muted: svg('<path fill="currentColor" stroke="none" d="M20.8 19.75a.75.75 0 1 1-1.11 1L15.75 16.41v4.56a.78.78 0 0 1-.37.67 .75.75 0 0 1-.84-.05L7.99 16.5H3.75a1.5 1.5 0 0 1-1.5-1.5V9A1.5 1.5 0 0 1 3.75 7.5H7.65L4.7 4.25A.75.75 0 0 1 5.8 3.25ZM18.8 15a.77.77 0 0 0 .7-.77V9.78A.77.77 0 0 0 18.8 9a.75.75 0 0 0-.8.75v4.5A.75.75 0 0 0 18.8 15ZM15.09 11.24a.38.38 0 0 0 .66-.26V3.02a.77.77 0 0 0-.27-.6 .75.75 0 0 0-.94-.01L10.48 5.56a.38.38 0 0 0-.04.55ZM21.7 7.5A.77.77 0 0 0 21 8.28v7.44a.77.77 0 0 0 .7.78 .75.75 0 0 0 .8-.75V8.25A.75.75 0 0 0 21.7 7.5Z"/>'),
    plus: shared("plus"),
    check: shared("check"),
    person: shared("tab-profile-filled"),
    close: shared("close"),
    back: shared("back"),
    eye: svg('<path d="M12 5.25C4.5 5.25 1.5 12 1.5 12s3 6.75 10.5 6.75 10.5-6.75 10.5-6.75S19.5 5.25 12 5.25Z"/><circle cx="12" cy="12" r="3.75"/>'),
    flag: shared("flag"),
    heartSlash: svg('<path d="M12 21S2.25 15.75 2.25 9.56A5.06 5.06 0 0 1 7.31 4.5c2.12 0 3.93 1.15 4.69 3 .76-1.85 2.57-3 4.69-3a5.06 5.06 0 0 1 5.06 5.06C21.75 15.75 12 21 12 21ZM3.75 3L20.25 21"/>'),
    hand: shared("tab-play"),
    grid: svg('<path d="M3 3h5v5H3zM9.5 3h5v5h-5zM16 3h5v5h-5zM3 9.5h5v5H3zM9.5 9.5h5v5h-5zM16 9.5h5v5h-5zM3 16h5v5H3zM9.5 16h5v5h-5zM16 16h5v5h-5z" fill="currentColor"/>'),
    stack: svg('<path fill="currentColor" stroke="none" d="M18.75 8.25V18.75a1.5 1.5 0 0 1-1.5 1.5H3.75a1.5 1.5 0 0 1-1.5-1.5V8.25A1.5 1.5 0 0 1 3.75 6.75H17.25A1.5 1.5 0 0 1 18.75 8.25Zm1.5-4.5H6a.75.75 0 0 0 0 1.5H20.25V16.5a.75.75 0 0 0 1.5 0V5.25A1.5 1.5 0 0 0 20.25 3.75Z"/>'),
    // music.note (ForYouCarouselParts.swift).
    music: svg('<path fill="currentColor" stroke="none" d="M19.72 5.28l-7.5-2.25A.75.75 0 0 0 11.25 3.75V13.9A4.5 4.5 0 1 0 12.75 17.25V4.76l6.53 1.96a.75.75 0 1 0 .44-1.44Z"/>'),
    // checkmark.seal.fill (CreatorBadge.swift).
    seal: shared("seal-check"),
    // bell and bell.fill (ForYouPostBellButton).
    bell: shared("bell"),
    bellFill: svg('<path fill="currentColor" stroke="none" d="M20.79 16.49C20.27 15.6 19.5 13.06 19.5 9.75a7.5 7.5 0 1 0-15 0c0 3.31-.77 5.85-1.29 6.74A1.5 1.5 0 0 0 4.5 18.75H8.33a3.75 3.75 0 0 0 7.34 0H19.5a1.5 1.5 0 0 0 1.29-2.26ZM12 20.25a2.25 2.25 0 0 1-2.12-1.5h4.24A2.25 2.25 0 0 1 12 20.25Z"/>'),
    // wifi.exclamationmark (ProfileLoadErrorCard).
    wifiOff: svg('<path d="M3 9.5a13 13 0 0 1 18 0M6.2 12.8a8.5 8.5 0 0 1 11.6 0" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/><path d="M12 15v3.2" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/><circle cx="12" cy="21" r="1.3" fill="currentColor"/>'),
    // clock.arrow.circlepath (Watch history, Recent).
    clock: svg('<path d="M12 7.5v4.5l3.75 2.25M6.75 9.75H2.25V5.25M6.34 18A8.25 8.25 0 1 0 6.17 6.17L2.25 9.75"/>'),
    search: shared("search"),
    personMinus: svg('<circle cx="10.12" cy="9.38" r="5.62"/><path d="M2.25 18.75c1.93-2.29 4.65-3.75 7.88-3.75s5.94 1.46 7.87 3.75M18.75 12.75h4.5"/>'),
    lock: shared("lock-filled"),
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

export function avatarMarkup(owner, { size = "rail", className = "" } = {}) {
    const url = owner?.avatar_url || owner?.profile_picture_url;
    const inner = url
        ? `<img data-fy-avatar class="fy-avatar-image" src="${esc(url)}" alt="" decoding="async" loading="lazy" width="96" height="96" referrerpolicy="no-referrer">`
        : ICONS.person;
    return `<span class="fy-avatar fy-avatar-${size} ${className}" aria-hidden="true">${inner}</span>`;
}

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
    return `<button class="fy-rail-button fy-like${liked ? " is-liked" : ""}" type="button" data-fy-action="like" aria-pressed="${liked}" aria-label="${label}" aria-description="${esc(spokenCount(count, "like"))}"${watchOnly ? " disabled" : ""}>${ICONS.heart}<span class="fy-rail-count" data-fy-like-count>${formatShort(count)}</span></button>`;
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
        <span class="fy-burst" data-fy-burst aria-hidden="true">${ICONS.heart}</span>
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
