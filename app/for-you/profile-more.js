// Someone else's For You profile, the parts beyond the header and grid
// (six7 ios Views/Profile/AltPostProfileScreen.swift and its pieces):
// - the bell, "Notify me when @x posts" (ForYouPostBellButton, ForYouPostBell);
// - Share profile (the Share sheet with the profile's link);
// - the photo full screen (ForYouProfilePhotoFullScreen);
// - the bio's @mentions, which open that profile (ForYouBioText);
// - the favorite song card (ForYouFavoriteSongCard);
// - "Couldn't load profile" (ProfileLoadErrorCard).
// The words are the iPhone's.

import { ICONS, esc } from "./view.js";
import { openSheet } from "./sheets.js";

export const PROFILE_MORE_COPY = Object.freeze({
    shareProfile: "Share profile",
    bellOn: (handle) => `You’ll get a notification when @${handle} posts.`,
    bellOff: (handle) => `You won’t get notifications for @${handle}’s posts.`,
    bellLabel: (handle) => `Post notifications for @${handle}`,
    loadFailedTitle: "Couldn't load profile",
    loadFailedDetail: "Check your connection, then try again.",
    tryAgain: "Try again",
    close: "Close",
});

/** Splits a bio into text and the server's @mentions (by handle), as ForYouBioText links them. */
export function bioMarkup(bio, mentions = []) {
    const byHandle = new Map((mentions || []).filter((item) => item?.username && item.identity_id)
        .map((item) => [String(item.username).toLowerCase(), item.identity_id]));
    return String(bio || "").split(/(@[A-Za-z0-9._]{0,29}[A-Za-z0-9_])/g).map((part) => {
        const id = part.startsWith("@") ? byHandle.get(part.slice(1).toLowerCase()) : null;
        return id ? `<button class="fy-bio-mention" type="button" data-fy-mention="${esc(id)}">${esc(part)}</button>` : esc(part);
    }).join("");
}

/** The favorite song card, only when the server says it is showable (`status: ok`). */
export function favoriteSongMarkup(song) {
    if (!song || (song.status && song.status !== "ok") || !song.title) return "";
    const provider = song.provider === "apple" ? "Apple Music" : "Spotify";
    const link = song.provider === "apple" ? song.link_url : (song.track_id ? `https://open.spotify.com/track/${encodeURIComponent(song.track_id)}` : song.link_url);
    if (!link || !/^https:\/\//.test(link)) return "";
    return `<a class="fy-song" href="${esc(link)}" target="_blank" rel="noopener noreferrer" aria-label="${esc(`${song.title}${song.artist ? `, ${song.artist}` : ""}, ${provider}`)}">
        ${song.artwork_url ? `<img class="fy-song-art" src="${esc(song.artwork_url)}" alt="" width="48" height="48" decoding="async">` : `<span class="fy-song-art"></span>`}
        <span class="fy-song-text"><strong>${esc(song.title)}</strong>${song.artist ? `<small>${esc(song.artist)}</small>` : ""}</span>
        <span class="fy-song-provider">${provider}</span>
    </a>`;
}

/** The bell beside ⋯: shown while the profile is followed and the server offers it (ForYouPostBell.shows). */
export function bellMarkup(profile) {
    if (!profile?.is_following || profile.post_notifications == null) return "";
    const on = profile.post_notifications === true;
    return `<button class="fy-icon-button fy-bell${on ? " is-on" : ""}" type="button" data-fy-bell aria-label="${esc(PROFILE_MORE_COPY.bellLabel(profile.username))}" aria-pressed="${on}">${on ? ICONS.bellFill : ICONS.bell}</button>`;
}

/** ForYouProfilePhotoFullScreen: the photo large on black, closed by a tap or Close. */
export function openPhoto(profile) {
    if (!profile?.avatar_url) return Promise.resolve(null);
    return openSheet({
        className: "fy-photo-viewer",
        label: `@${profile.username}`,
        html: `<button class="fy-photo-viewer-close" type="button" data-fy-photo-close aria-label="${PROFILE_MORE_COPY.close}">${ICONS.close}</button>
            <img class="fy-photo-viewer-image" src="${esc(profile.avatar_url)}" alt="${esc(`@${profile.username}`)}" decoding="async">`,
        onReady: ({ dialog, done }) => dialog.addEventListener("click", () => done(null)),
    });
}

export function loadFailedMarkup() {
    return `<div class="fy-load-failed" role="alert">
        <span class="fy-load-failed-icon" aria-hidden="true">${ICONS.wifiOff}</span>
        <strong>${PROFILE_MORE_COPY.loadFailedTitle}</strong>
        <p>${PROFILE_MORE_COPY.loadFailedDetail}</p>
        <button class="fy-state-button fy-state-button-dark" type="button" data-fy-retry-profile>${PROFILE_MORE_COPY.tryAgain}</button>
    </div>`;
}

export async function setBell(api, profile, followerIdentityId) {
    const on = !(profile.post_notifications === true);
    try {
        const answer = await api.setPostBell(profile.id, { followerIdentityId, on });
        return { on: answer?.on === true };
    } catch (_) {
        return null;
    }
}

