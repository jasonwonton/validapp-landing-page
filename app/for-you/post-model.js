// Posting to For You from the web: the pure parts (no DOM). The rules and
// the words are the iPhone's, word for word:
//   six7 ios Views/Feed/ForYou/ForYouPostStep*.swift, ForYouPostOptions.swift,
//   ForYouCaptionEditor.swift, ForYouCarousel*.swift, ForYouPostStatusBanner.swift,
//   ViewModels/Feed/ForYouCaptionTags.swift, ForYouComposerProfile.swift,
//   ViewModels/Camera/ForYouCarouselModel.swift, ForYouCarouselCrop.swift,
//   Services/Feed/ForYouCarouselRender.swift, ForYouPostPublisher.swift,
//   Services/Networking/PostingIdentitiesAPI.swift, Models/ForYouPost.swift.

export const POST_COPY = Object.freeze({
    // FeedModeSwitch.swift / ForYouScreen.swift: the feed's +.
    postToForYou: "Post to For You",
    // ForYouRecorderView.swift.
    close: "Close",
    flip: "Flip",
    upload: "Upload",
    uploadLabel: "Upload photos or videos",
    uploadHint: "Photos make a photo carousel. Videos join as clips.",
    tryAgain: "Try again",
    mixedTitle: "Post photos or a video?",
    mixedMessage: "A post is one or the other. The carousel uses only your photos; the video, only your videos.",
    mixedCarousel: "Post as a photo carousel",
    mixedVideo: "Post as a video",
    cancel: "Cancel",
    // ForYouCarouselComposer.swift / ForYouCarouselParts.swift.
    next: "Next",
    addingPhotos: "Adding your photos…",
    preparingPhotos: "Preparing your photos…",
    choosePhotos: "Choose photos",
    addPhotos: "Add photos",
    cover: "Cover",
    text: "Text",
    crop: "Crop",
    rotate: "Rotate",
    filter: "Filter",
    delete: "Delete",
    fit: "Fit",
    fill: "Fill",
    allPhotos: "All photos",
    reset: "Reset",
    cropHint: "Drag the photo to move it, pinch to zoom",
    zoom: "Zoom",
    deleteTitle: "Delete this photo?",
    deleteMessage: "This removes the photo and its edits from your carousel.",
    deleteConfirm: "Delete photo",
    deleteKeep: "Keep photo",
    // The carousel's ×: "Save this carousel?" (Save draft arrives with Drafts).
    closeTitle: "Save this carousel?",
    discard: "Discard",
    keepEditing: "Keep editing",
    photoUnreadable: "That photo couldn't be opened.",
    onePhotoFailed: "One photo couldn't be added.",
    // ForYouPostStep*.swift.
    back: "Back",
    yourPost: "Your post",
    addCaption: "Add a caption…",
    addCaptionLabel: "Add a caption",
    captionHint: "Edits the caption",
    writeCaption: "Write a caption…",
    addTag: "Add a tag",
    mentionSomeone: "Mention someone",
    done: "Done",
    post: "Post",
    whoCanSee: "Who can see this",
    whoCanComment: "Who can comment",
    whoCanCommentLine: "Who can comment on this post. Your profile's setting is in Edit profile.",
    askTitle: "Add a caption first?",
    askLine: "A caption and #tags help Valid show this to people into it, and put it on tag pages.",
    askAdd: "Add caption",
    askPostAnyway: "Post anyway",
    postingAs: "Posting as",
    chooseProfile: "Choose a profile",
    profileUnavailable: "Profile unavailable",
    pickerLine: "Choose which For You profile this post goes out as. Your polls and friends stay on your main profile.",
    createAnother: "Create a For You profile",
    forYouProfile: "For You profile",
    needsSetup: "Create your For You profile to post.",
    createProfile: "Create profile",
    profilesFailed: "Couldn't load your For You profiles.",
    retry: "Retry",
    selectionGone: "This For You profile isn't available. Choose another before posting.",
    chooseBeforePosting: "Choose a For You profile before posting.",
    notConfirmed: "This For You profile couldn't be confirmed. Choose another or try again.",
    watchOnly: "You can watch For You, but your account can’t post here. Share with friends in Stories and Mementos.",
    goPublicFailed: "Couldn't make your profile public. Try again.",
    makePublic: "Make public",
    chooseEveryone: "Choose Everyone",
    audienceLocked: "A parent setting keeps this to followers.",
    // FriendRequestsPrivacySection.swift: the first Everyone of each profile.
    everyoneTitle: "Post to Everyone?",
    everyoneMessage: "Anyone on Valid can see your posts and stories, and anyone can follow you. Followers see what you post publicly. Who can message you doesn’t change.",
    everyoneConfirm: "Post to Everyone",
    // ForYouPostStatusBanner.swift.
    posting: "Posting…",
    couldntPost: "Couldn't post",
    dailyLimitTitle: "You've hit today's post limit",
    postedToForYou: "Posted to For You",
    didntGoThrough: "Your post didn't go through",
    discardOrRetry: "Discard or retry",
    dismiss: "Dismiss",
    waitingForLimit: "Waiting for the daily limit",
    retryLater: "Retry later.",
});

// ---- Audiences (Models/ForYouPost.swift, PostingIdentitiesAPI.swift) -----------

export const PROFILE_AUDIENCES = Object.freeze(["everyone", "followers", "only_me"]);

const AUDIENCE_TITLES = { everyone: "Everyone", school_contacts: "School & contacts", friends: "Friends", only_me: "Only me", followers: "Followers" };
const AUDIENCE_DETAILS = {
    everyone: "Anyone on Valid", school_contacts: "Your school, your friends and your contacts",
    friends: "Only your friends", only_me: "Hidden from your profile. Only you can see it", followers: "People who follow this profile",
};

export const audienceTitle = (audience) => AUDIENCE_TITLES[audience] || AUDIENCE_TITLES.followers;

/** ForYouCountFormat.short: "864", "1.2K", "3.4M". */
export function countShort(count) {
    const value = Math.max(0, Math.floor(Number(count) || 0));
    if (value < 1000) return String(value);
    const [scaled, suffix] = value < 1_000_000 ? [value / 1000, "K"] : [value / 1_000_000, "M"];
    const rounded = scaled < 10 ? Math.floor(scaled * 10) / 10 : Math.floor(scaled);
    return `${Number.isInteger(rounded) ? rounded : rounded.toFixed(1)}${suffix}`;
}

/** ForYouPostOptions.profileReachDescription. */
export function profileReach(audience, { handle = null, followers = null } = {}) {
    if (audience === "everyone") return "Anyone on Valid";
    if (audience === "followers") {
        if (followers === 0) return "Only you for now";
        if (followers === 1) return "Only your 1 follower";
        if (followers !== null && followers !== undefined) return `Only your ${countShort(followers)} followers`;
        return handle ? `People who follow @${handle}` : "People who follow this profile";
    }
    if (audience === "only_me") return "Just you";
    return AUDIENCE_DETAILS[audience] || "";
}

/** ForYouPostOptions.noFollowersLine. */
export function noFollowersLine(audience, { audiences, followers, handle }) {
    if (audience !== "followers" || followers !== 0 || !audiences?.length) return null;
    const name = handle ? `@${handle}` : "this profile";
    return audiences.includes("everyone")
        ? `No one follows ${name} yet, so no one will see this. Choose Everyone to share it.`
        : `No one follows ${name} yet, so no one will see this yet.`;
}

/** "Make @x public?"'s message (ForYouPostOptions.goPublicMessage). */
export function goPublicMessage(name, isVideo = false) {
    return `Posting to Everyone makes ${name} public and approves waiting follow requests. `
        + (isVideo ? "People can save and reshare this video, even after you delete it." : "Anyone can see it, its posts and who follows it.");
}

/** ForYouComposerState.postTitle (VoiceOver's name for Post). */
export function postTitle(audience) {
    return { everyone: "Post to everyone", followers: "Post to followers", only_me: "Post to only me", friends: "Post to friends" }[audience] || "Post";
}

/** PostingIdentity as the iPhone reads it: allowed audiences, their default. */
export function readIdentity(raw) {
    if (!raw?.id) return null;
    const isPrivate = Boolean(raw.is_private || raw.private_locked);
    const wire = Array.isArray(raw.allowed_post_audiences) ? raw.allowed_post_audiences : PROFILE_AUDIENCES;
    let allowed = PROFILE_AUDIENCES.filter((audience) => wire.includes(audience)).filter((audience) => !isPrivate || audience !== "everyone");
    if (!allowed.length) allowed = ["only_me"];
    const wanted = raw.default_post_audience || "followers";
    const fallback = ["followers", "everyone", "only_me"].find((audience) => allowed.includes(audience)) || "only_me";
    const comments = (value) => (COMMENTS_FROM.includes(value) ? value : null);
    return {
        id: String(raw.id),
        username: String(raw.username || ""),
        bio: raw.bio || "",
        isPrivate,
        privateLocked: Boolean(raw.private_locked),
        allowed,
        defaultAudience: allowed.includes(wanted) ? wanted : fallback,
        commentsFrom: comments(raw.comments_from) || "everyone",
        defaultCommentsFrom: comments(raw.default_post_comments_from) || comments(raw.comments_from) || "everyone",
        avatarURL: raw.avatar_url || null,
    };
}

/** PostingIdentity.audience(keeping:). */
export function keepAudience(identity, picked) {
    return picked && identity?.allowed.includes(picked) ? picked : identity?.defaultAudience || "followers";
}

/**
 * ForYouComposerState.profileAudiences: a private profile is offered
 * Everyone too, as going public, unless a parent keeps it private.
 */
export function offeredAudiences(identity) {
    if (!identity) return null;
    if (identity.isPrivate && !identity.privateLocked) return ["everyone", ...identity.allowed.filter((audience) => audience !== "everyone")];
    return identity.allowed;
}

/**
 * ForYouComposerState.resolve: who the post goes out as. Never falls back
 * to the main profile or another profile.
 */
export function composerState({ selection, identities, failed }) {
    const mode = selection?.for_you_mode;
    if (mode && mode !== "profile") return { kind: "watchOnly" };
    if (failed) return { kind: "unavailable" };
    if (!selection || !identities) return { kind: "loading" };
    const selected = selection.identity_id ? String(selection.identity_id) : null;
    if (!selected) return { kind: identities.length ? "chooseProfile" : "needsSetup" };
    const identity = identities.find((item) => item.id === selected);
    return identity ? { kind: "postingAs", identity } : { kind: "unavailable" };
}

// ---- Who can comment (ForYouCommentsFromSection.swift) ----------------------------

export const COMMENTS_FROM = Object.freeze(["everyone", "followers", "friends", "off"]);
export const COMMENTS_FROM_TITLES = Object.freeze({ everyone: "Everyone", followers: "Friends and followers", friends: "Friends only", off: "Off" });
export const COMMENTS_FROM_DETAILS = Object.freeze({
    everyone: "Anyone who can see your post can comment.",
    followers: "Only people who follow this profile can comment. Comments already there stay.",
    friends: "Only profiles you follow back can comment. Comments already there stay.",
    off: "No one can comment. Comments already there stay.",
});

// ---- Caption (ForYouCaptionTags.swift, HashtagCaption.swift) --------------------

export const CAPTION_LIMIT = 300;
export const CAPTION_COUNT_FROM = 200;
export const TAG_STOPWORDS = new Set(["fyp", "foryou", "foryoupage", "fy", "fypage", "viral", "xyzbca", "trending", "explore"]);

const W = "\\p{L}\\p{N}\\p{M}_";
const TYPED_TAG = new RegExp(`(?:^|[^${W}#])#([${W}]{1,30})$`, "u");
const ANY_TAG = new RegExp(`(?<![${W}#])#([${W}]{2,30})(?![${W}])`, "gu");
const COLOURED_TAG = new RegExp(`(?<![${W}#])#[${W}]{1,30}`, "gu");
const COLOURED_HANDLE = /(?<!\S)@[A-Za-z0-9._]{1,30}/g;
const TYPED_HANDLE = /(?:^|\s)@([A-Za-z0-9._]{1,30})$/;
const WORD = new RegExp(`[${W}]`, "u");

/** The server counts code points. */
export const captionLength = (text) => [...String(text || "")].length;

/** `text` cut to `limit` code points, never inside a character. */
export function clampCaption(text, limit = CAPTION_LIMIT) {
    const chars = [...String(text || "")];
    return chars.length <= limit ? String(text || "") : chars.slice(0, limit).join("");
}

export function captionCountLine(text) {
    const used = captionLength(text);
    return used >= CAPTION_COUNT_FROM ? `${used}/${CAPTION_LIMIT}` : null;
}

export function captionCutLine(cut) {
    return `Captions can be up to ${CAPTION_LIMIT} characters, so the last ${cut} character${cut === 1 ? "" : "s"} of what you pasted didn't fit.`;
}

/** HashtagCaption.normalize: 2 to 30 word characters, lowercased; not a stopword or all digits. */
export function normalizeTag(raw) {
    const tag = String(raw || "").replace(/^#/, "").toLowerCase();
    if (!new RegExp(`^[${W}]{2,30}$`, "u").test(tag) || TAG_STOPWORDS.has(tag) || /^\p{Nd}+$/u.test(tag)) return null;
    return tag;
}

/** Each tag the server would store, in order, once. */
export function captionTags(text) {
    const seen = new Set();
    const tags = [];
    for (const match of String(text || "").matchAll(ANY_TAG)) {
        const tag = normalizeTag(match[1]);
        if (tag && !seen.has(tag)) { seen.add(tag); tags.push(tag); }
    }
    return tags;
}

/** "#fyp doesn't do anything on Valid". */
export function ignoredTagLine(text) {
    for (const match of String(text || "").matchAll(ANY_TAG)) {
        if (TAG_STOPWORDS.has(match[1].toLowerCase())) return `#${match[1]} doesn't do anything on Valid`;
    }
    return null;
}

/** The token typed at the caret: { word, start } (start: the index of its symbol). */
function typedToken(text, cursor, expression) {
    const value = String(text || "");
    const caret = Math.min(Math.max(0, cursor ?? value.length), value.length);
    if (caret < value.length && WORD.test(value[caret])) return null;
    const before = value.slice(0, caret);
    const match = before.match(expression);
    if (!match) return null;
    return { word: match[1], start: caret - match[1].length - 1, end: caret };
}

export const typedTag = (text, cursor) => typedToken(text, cursor, TYPED_TAG);
export const typedHandle = (text, cursor) => typedToken(text, cursor, TYPED_HANDLE);

/** Replaces the typed token with `symbol + word` and a space; the caret after it. */
function replaceToken(text, token, replacement) {
    const value = String(text || "");
    const after = value.slice(token.end);
    const spaced = after.startsWith(" ") ? after.slice(1) : after;
    const next = clampCaption(`${value.slice(0, token.start)}${replacement} ${spaced}`);
    return { text: next, cursor: Math.min(token.start + replacement.length + 1, next.length) };
}

/** `text` with `#tag ` added at the end, unless the caption already has the tag. */
export function appendTag(tag, text) {
    const value = String(text || "");
    const lower = String(tag).toLowerCase();
    if (captionTags(value).includes(lower)) return value;
    const separator = !value || /\s$/.test(value) ? "" : " ";
    return clampCaption(`${value}${separator}#${lower} `);
}

/** A tag suggestion picked: it replaces the tag being typed, or goes at the end. */
export function insertTag(tag, text, cursor) {
    const token = typedTag(text, cursor);
    if (!token) {
        const added = appendTag(tag, text);
        return { text: added, cursor: added.length };
    }
    return replaceToken(text, token, `#${String(tag).toLowerCase()}`);
}

/** A mention picked: `@handle ` in place of the handle being typed. */
export function insertMention(handle, text, cursor) {
    const token = typedHandle(text, cursor);
    if (!token) {
        const value = String(text || "");
        const separator = !value || /\s$/.test(value) ? "" : " ";
        const added = clampCaption(`${value}${separator}@${handle} `);
        return { text: added, cursor: added.length };
    }
    return replaceToken(text, token, `@${handle}`);
}

/** The editor's # and @ buttons. */
export function beginToken(symbol, text, cursor) {
    const value = String(text || "");
    const caret = Math.min(Math.max(0, cursor ?? value.length), value.length);
    const before = value.slice(0, caret);
    const after = value.slice(caret);
    const inserted = (!before || /\s$/.test(before) ? "" : " ") + symbol;
    const trailing = after && !/^\s/.test(after) ? " " : "";
    const next = clampCaption(before + inserted + trailing + after);
    return { text: next, cursor: Math.min(caret + inserted.length, next.length) };
}

/** What fits when `replacement` goes in place of [start, end) under the limit. */
export function fitCaption(replacement, start, end, text) {
    const value = String(text || "");
    const room = CAPTION_LIMIT - (captionLength(value) - captionLength(value.slice(start, end)));
    if (captionLength(replacement) <= room) return { kept: replacement, cut: 0 };
    const kept = clampCaption(replacement, Math.max(0, room));
    return { kept, cut: [...replacement].length - [...kept].length };
}

/** Where to colour #tags and @handles: [start, end) pairs. */
export function captionHighlights(text) {
    const value = String(text || "");
    const ranges = [];
    for (const expression of [COLOURED_TAG, COLOURED_HANDLE]) {
        for (const match of value.matchAll(expression)) ranges.push([match.index, match.index + match[0].length]);
    }
    return ranges.sort((a, b) => a[0] - b[0]);
}

/** Chips: recent first, then the school's trending, then everywhere's; never one already there. */
export function suggestedTags({ trending = [], recent = [], caption = "", limit = 8 }) {
    const present = new Set(captionTags(caption));
    const school = trending.filter((item) => !item.isEverywhere).map((item) => item.tag);
    const everywhere = trending.filter((item) => item.isEverywhere).map((item) => item.tag);
    const seen = new Set();
    const picked = [];
    for (const raw of [...recent, ...school, ...everywhere]) {
        const tag = normalizeTag(raw);
        if (!tag || present.has(tag) || seen.has(tag)) continue;
        seen.add(tag);
        picked.push(tag);
        if (picked.length === limit) break;
    }
    return picked;
}

export const asksForCaption = (caption, alreadyAsked) => !alreadyAsked && !String(caption || "").trim();

/** "1 post", "1.2K posts". */
export const tagCountLine = (count) => (count === 1 ? "1 post" : `${countShort(count)} posts`);

// ---- Carousel (ForYouCarouselModel.swift, ForYouCarouselRender.swift) -----------

export const PHOTO_LIMIT = 15;
export const CANVAS = Object.freeze({ width: 1080, height: 1920 });

export function newEdit() {
    return { zoom: 1, quarterTurns: 0, fits: true, look: "none", offsetX: 0, offsetY: 0 };
}

/** Fit unless the photo is 4:5 or taller (it fills the 9:16 post). */
export const fitsByDefault = (width, height) => !(width > 0 && height > 0) || width / height > 0.8 + 0.001;

const clampUnit = (value) => (Number.isFinite(value) ? Math.min(1, Math.max(-1, value)) : 0);
const clampZoom = (value) => (Number.isFinite(value) ? Math.min(3, Math.max(1, value)) : 1);

/** ForYouCarouselRender.cropGeometry. */
export function cropGeometry(source, edit, canvas = CANVAS) {
    const turns = (((edit.quarterTurns || 0) % 4) + 4) % 4;
    const rotated = turns % 2 === 0 ? source : { width: source.height, height: source.width };
    if (!(rotated.width > 0 && rotated.height > 0)) return { scale: 1, overflow: { width: 0, height: 0 } };
    const fit = Math.min(canvas.width / rotated.width, canvas.height / rotated.height);
    const fill = Math.max(canvas.width / rotated.width, canvas.height / rotated.height);
    const scale = (edit.fits ? fit : fill) * clampZoom(edit.zoom);
    return {
        scale,
        overflow: {
            width: Math.max(0, (rotated.width * scale - canvas.width) / 2),
            height: Math.max(0, (rotated.height * scale - canvas.height) / 2),
        },
    };
}

/** ForYouCarouselCrop.moved: a drag of `dx, dy` screen px and a pinch on a page `page` px wide. */
export function movedCrop(start, source, page, { dx = 0, dy = 0, pinch = 1 } = {}) {
    const edit = { ...start, zoom: clampZoom(clampZoom(start.zoom) * (Number.isFinite(pinch) && pinch > 0 ? pinch : 1)) };
    const shown = Math.min(page.width / CANVAS.width, page.height / CANVAS.height);
    if (!(shown > 0)) return edit;
    const { overflow } = cropGeometry(source, edit);
    if (overflow.width > 0.5) edit.offsetX = clampUnit(clampUnit(start.offsetX) + dx / shown / overflow.width);
    if (overflow.height > 0.5) edit.offsetY = clampUnit(clampUnit(start.offsetY) + dy / shown / overflow.height);
    return edit;
}

/** Where the photo sits on the canvas: { cx, cy, scale, turns } (ForYouCarouselRender.image). */
export function placement(source, edit, canvas = CANVAS) {
    const { scale, overflow } = cropGeometry(source, edit, canvas);
    return {
        cx: canvas.width / 2 + overflow.width * clampUnit(edit.offsetX),
        cy: canvas.height / 2 + overflow.height * clampUnit(edit.offsetY),
        scale,
        turns: (((edit.quarterTurns || 0) % 4) + 4) % 4,
    };
}

/** Crop's "All photos" message. */
export const allPhotosLine = (count, fits) => {
    const mode = fits ? "Fit" : "Fill";
    return count === 0 ? `All your photos are on ${mode}` : `${mode} on all your photos`;
};

/** ForYouRecorderModel's upload pick: photos and videos, in the order picked, the photos capped. */
export function splitPick(files, { photoLimit = PHOTO_LIMIT } = {}) {
    const photos = [];
    const videos = [];
    for (const file of files) {
        if (String(file.type).startsWith("video/") || /\.(mp4|mov|m4v|webm|3gp)$/i.test(file.name || "")) videos.push(file);
        else photos.push(file);
    }
    const dropped = Math.max(0, photos.length - photoLimit);
    return {
        photos: photos.slice(0, photoLimit),
        videos,
        isMixed: photos.length > 0 && videos.length > 0,
        notice: dropped > 0 ? `Up to ${photoLimit} photos: only your first ${photoLimit} were added.` : null,
    };
}

export const failedPhotosLine = (failed, last) => (failed === 1 ? last || POST_COPY.onePhotoFailed : `${failed} photos couldn't be added. Try them again.`);

// ---- After Post (ForYouPostPublisher.swift, ForYouPostStatusBanner.swift) ---------

const errorCode = (error) => error?.detail?.code || error?.detail?.detail?.code || error?.code || null;
export { errorCode };

/** 429 posts_rate_limited: the day's posts are used up. */
export const isDailyLimit = (error) => error?.status === 429 && errorCode(error) === "posts_rate_limited";

/** A refusal the server will never take back (ForYouPostPublisher.isTerminal). */
export function isTerminal(error) {
    const pair = `${error?.status}:${errorCode(error)}`;
    return [
        "410:post_deleted", "409:post_media_removed", "404:identity_unavailable",
        "403:for_you_profile_required", "409:for_you_profile_required", "409:post_identity_conflict",
        "403:for_you_profile_age", "422:for_you_profile_audience", "403:for_you_profile_audience_locked",
        "403:for_you_profile_parent_off", "403:for_you_profile_private_everyone",
    ].includes(pair);
}

/** What the status says for a terminal refusal (ForYouPostPublisher.terminalNote, identity jobs). */
export function terminalNote(error) {
    switch (errorCode(error)) {
    case "post_media_removed": return "This can't be posted.";
    case "identity_unavailable": return "That For You profile was deleted, so this post wasn't posted.";
    case "for_you_profile_required":
    case "post_identity_conflict": return "Your For You profile changed, so this post wasn't posted.";
    case "for_you_profile_age": return "For You profiles are for 13 and up. Your posts go to your friends.";
    case "for_you_profile_audience_locked": return "A parent setting keeps this to followers. This post wasn't posted.";
    case "for_you_profile_audience": return "This profile can't post to that audience, so it wasn't posted.";
    case "for_you_profile_parent_off": return "A parent turned off For You profiles. This post wasn't posted.";
    case "for_you_profile_private_everyone": return "A private profile can't post to everyone, so this wasn't posted.";
    default: return null;
    }
}

/** A lost network, a timeout, 408, 429 (not the daily limit) or a 5xx: worth a retry. */
export function isWorthRetrying(error) {
    if (error?.cancelled || error?.name === "AbortError") return false;
    const status = Number(error?.status);
    return !status || status === 408 || status === 429 || status >= 500;
}

/** PostAudienceNote: where it went when the server narrowed it, else "Posted to For You". */
export function postedNote(picked, applied, setting = null) {
    if (!applied || applied === picked) return POST_COPY.postedToForYou;
    const prefix = `Posted to ${audienceTitle(applied)}`;
    if (setting?.locked_by_parent === true) return `${prefix}: set by your parent`;
    if (picked === "everyone" && setting?.everyone_allowed === false) return `${prefix}: not available under 13`;
    return prefix;
}

/** ForYouPostOptions.showsParentLockLine. */
export const showsParentLockLine = (audiences, setting) => Boolean(audiences?.length) && !audiences.includes("everyone") && setting?.locked_by_parent === true;

/** AddPeopleModel.resetTime: "at 4:00 PM", "tomorrow at 4:00 PM". */
export function resetTime(date, now = new Date()) {
    const time = new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" }).format(date);
    const sameDay = date.toDateString() === now.toDateString();
    return sameDay || date < now ? `at ${time}` : `tomorrow at ${time}`;
}

export function whenAgain(resetsAt, now = new Date()) {
    if (!resetsAt || resetsAt <= now) return POST_COPY.retryLater;
    return `You can post again ${resetTime(resetsAt, now)}.`;
}

/** The pill's words for a status. */
export function bannerTitle(status) {
    switch (status.kind) {
    case "posting": return status.count === 1 ? POST_COPY.posting : `Posting ${status.count} posts…`;
    case "failed": return status.count === 1 ? POST_COPY.couldntPost : `Couldn't post ${status.count} posts`;
    case "dailyLimit": return POST_COPY.dailyLimitTitle;
    default: return status.note;
    }
}

export function bannerDetail(status, now = new Date()) {
    if (status.kind !== "dailyLimit") return null;
    return `${status.count === 1 ? "Your post is saved." : `${status.count} posts are saved.`} ${whenAgain(status.resetsAt, now)}`;
}

export const offersRetry = (status) => status.kind === "failed" || status.kind === "dailyLimit";
export const closeLabel = (status) => (offersRetry(status) ? POST_COPY.discardOrRetry : POST_COPY.dismiss);
