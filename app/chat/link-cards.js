// The cards a shared link or Story draws in a chat, as iOS draws them
// (ChatPostLinkCard, ChatProfileLinkCard, ChatValidLinkCard and
// ChatMessageBubble+Content's storyContent). A message row only holds an empty
// box of the card's full size; this fills it when the row comes near, so a row
// never moves or rebuilds when the data arrives.
import { isCovered, needsAccess, onReplyAccess } from "../for-you/reply-access.js";
import { mediaImageMarkup } from "../media-url.js";
import { uiIcon } from "../ui-icons.js";
import { escapeChatHTML as esc, safeMediaURL } from "./models.js";

// ChatSharedLinkPreviews: one read per link, kept 4 minutes (its media links expire).
const KEEP_MS = 4 * 60_000;
const KEEP_COUNT = 100;
const FACES = {
    poll: { eyebrow: "Poll", title: "A poll on Valid", emoji: "🗳️" },
    tbh: { eyebrow: "TBH", title: "Someone got a TBH", emoji: "💌" },
    ask: { eyebrow: "Ask Me", title: "Send an anonymous message on Valid", emoji: "💬" },
    add: { eyebrow: "Main profile", title: "Add me on my main", emoji: "👋" },
};
const glyph = (body) => `<svg class="ui-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${body}</svg>`;
const LINK = glyph('<path d="M10 14a4.5 4.5 0 0 0 6.4 0l3-3A4.5 4.5 0 0 0 13 4.6L11.8 5.8M14 10a4.5 4.5 0 0 0-6.4 0l-3 3A4.5 4.5 0 0 0 11 19.4l1.2-1.2"/>');
const STACK = glyph('<rect x="4" y="8" width="12" height="12" rx="2.5"/><path d="M8.5 4H17a3 3 0 0 1 3 3v8.5"/>');
const ARROW = glyph('<path d="M7 17 17 7M8.5 7H17v8.5"/>');
const EXPIRED = glyph('<path d="M20.5 10.5a8.5 8.5 0 1 0-8 10M12 7.5V12l2.5 1.5M17 17l4 4M21 17l-4 4"/>');

let stylesheet;
export function ensureCardStyles() {
    if (stylesheet) return stylesheet;
    const link = document.createElement("link");
    link.rel = "stylesheet";
    link.href = new URL("./link-cards.css", import.meta.url).href;
    stylesheet = new Promise((resolve) => {
        link.addEventListener("load", resolve, { once: true });
        link.addEventListener("error", resolve, { once: true });
    });
    document.head.append(link);
    return stylesheet;
}

const picture = (url, className = "") => `<img class="${className}" src="${esc(url)}" alt="" decoding="async" draggable="false">`;

// MARK: Faces. `data` is undefined while loading, null when it can't be seen,
// and { failed: true } when only the preview is missing (the link still opens).

function postFace(data) {
    if (data === null) return { off: true, html: `<span class="chat-post-note">${uiIcon("eye-slash")}This post isn't available</span>` };
    if (!data?.post) return { html: `<span class="chat-post-note">${data?.failed ? `${uiIcon("play")}Watch on Valid` : `<i class="chat-card-spinner"></i>`}</span>` };
    const { post } = data;
    const media = post.media?.[0] || {};
    const image = data.shows && (post.kind === "video" ? media.thumbnail_url : media.thumbnail_url || media.url);
    const by = post.owner?.username ? `@${post.owner.username}` : "";
    return {
        label: `For You post${by ? ` by ${by}` : ""}. ${post.caption || ""}`.trim(),
        html: `${image ? picture(image) : ""}${post.kind === "carousel" && post.media.length > 1 ? `<span class="chat-post-stack">${STACK}</span>` : ""}
            ${post.kind === "video" ? `<span class="chat-post-play">${uiIcon("play")}</span>` : ""}
            <span class="chat-post-words"><b>${esc(by)}</b>${post.caption ? `<span>${esc(post.caption)}</span>` : ""}</span>`,
    };
}

// A card's words stand in the middle of the room its kind keeps (link-cards.css), whatever they
// say: a card is as tall while it loads as when it has loaded, isn't available or can't be read.
function words({ eyebrow, title, detail, waiting }) {
    return `<small>${esc(eyebrow)}</small><b>${esc(title)}</b>${detail || waiting ? `<span class="chat-card-detail">${esc(detail)}</span>` : ""}`;
}
const pill = (text) => `<span class="chat-card-pill">${esc(text)}</span>`;

// ChatPersonLinkCardFace: a main profile (an Add link) and a For You profile are one card, told apart by the label.
function personFace({ off, photo, action, ...copy }) {
    return {
        off,
        html: `<span class="chat-person-words"><span class="chat-person-photo" aria-hidden="true">${off ? LINK : photo}</span>${words(copy)}</span>${pill(off ? "Not available" : action)}`,
    };
}

function profileFace(data) {
    const off = data === null;
    const profile = data?.profile;
    const waiting = data === undefined;
    const handle = profile?.username ? `@${profile.username}` : "";
    const detail = profile?.bio?.trim() || (profile?.is_private ? "Private For You profile" : "");
    const title = off ? "This profile isn't available" : handle || "On Valid";
    return {
        label: handle ? `For You profile ${handle}${detail ? `. ${detail}` : ""}` : waiting ? "For You profile" : `For You profile. ${title}`,
        ...personFace({
            off, waiting, eyebrow: "For You profile", title, detail, action: "View profile",
            photo: profile?.avatar_url && data.shows ? picture(profile.avatar_url) : uiIcon("person"),
        }),
    };
}

function linkFace(kind, data, api) {
    const face = FACES[kind];
    const off = data?.available === false;
    const loaded = data?.title && !data.failed;
    const title = loaded ? data.title : face.title;
    const detail = loaded ? data.subtitle || "" : "";
    const image = loaded && !off ? safeMediaURL(data.image_url, api) : "";
    const style = loaded ? data.image_style : "emoji";
    const emoji = (loaded && data.emoji) || face.emoji;
    const action = loaded && data.action || "Open in Valid";
    const copy = { eyebrow: face.eyebrow, title, detail, waiting: data === undefined };
    const label = [face.eyebrow, title, detail].filter(Boolean).join(". ");
    if (kind === "add") return { label, ...personFace({ ...copy, off, action, photo: image ? picture(image) : esc(loaded && data.initial || emoji) }) };
    const art = off ? LINK
        : style === "avatar" ? `<span class="chat-card-avatar">${image ? picture(image) : esc(data.initial || emoji)}</span>`
        : image ? picture(image) : esc(emoji);
    return {
        off, label,
        html: `<span class="chat-card-picture ${off ? "is-off" : style === "avatar" ? "is-avatar" : image && style === "photo" ? "is-photo" : ""}" aria-hidden="true">${art}</span>
            <span class="chat-card-words">${words(copy)}</span>${pill(off ? "Not available" : action)}`,
    };
}

// MARK: Reading and filling

/**
 * Fills the link cards inside `timeline` as they come near.
 * @param {() => object|Promise<object>|null} forYou the For You view, or null when it is off
 */
export function createLinkCards({ api, timeline, forYou }) {
    let kept = new Map(), owner;
    // Each card that drew a video reply, and the reply: it shows for a minute at a time.
    const replies = new WeakMap();

    function cache() {
        const now = `${api.user?.id}:${api.sessionRevision}`;
        if (owner !== now) { owner = now; kept = new Map(); }
        return kept;
    }

    async function read(kind, value, url) {
        if (kind === "post" || kind === "profile") {
            const view = await forYou();
            return view ? view.linkPreview(kind, value) : { failed: true };
        }
        return api.request(`/users/${encodeURIComponent(api.user.id)}/link-previews?url=${encodeURIComponent(url)}`);
    }

    const usable = (entry) => Date.now() - entry.at < KEEP_MS && !isCovered(entry.data?.post);

    function lookup(kind, value, url) {
        const entries = cache(), key = `${kind}:${value}`, known = entries.get(key);
        if (known && usable(known)) return known;
        const entry = { at: Date.now() };
        entry.ready = read(kind, value, url).then((data) => { entry.data = data; }, () => {
            // The card still opens its link; it asks again the next time it is drawn.
            entry.data = { failed: true };
            if (entries.get(key) === entry) entries.delete(key);
        });
        entries.delete(key);
        entries.set(key, entry);
        if (entries.size > KEEP_COUNT) entries.delete(entries.keys().next().value);
        return entry;
    }

    function draw(card, data) {
        const { linkCard: kind } = card.dataset;
        if (needsAccess(data?.post)) replies.set(card, data.post);
        else if (data !== undefined && !data?.failed) replies.delete(card);
        // Over before it could be drawn (another app is in front): the plain card, as when it can't be read.
        if (isCovered(data?.post)) data = { failed: true };
        card.toggleAttribute("data-link-card-failed", Boolean(data?.failed));
        const face = kind === "post" ? postFace(data) : kind === "profile" ? profileFace(data) : linkFace(kind, data, api);
        card.innerHTML = face.html;
        card.classList.toggle("is-loading", data === undefined);
        card.classList.toggle("is-off", Boolean(face.off));
        for (const image of card.querySelectorAll("img")) image.addEventListener("error", () => image.remove(), { once: true });
        const anchor = card.closest("a");
        if (face.label) anchor.setAttribute("aria-label", face.label);
        else anchor.removeAttribute("aria-label");
        // An unavailable card opens nothing.
        anchor.classList.toggle("is-off", Boolean(face.off));
        if (face.off) { anchor.setAttribute("aria-disabled", "true"); anchor.tabIndex = -1; }
    }

    async function fill(card) {
        const entry = lookup(card.dataset.linkCard, card.dataset.linkValue, card.closest("a").href);
        const entries = cache();
        if (entry.data === undefined) await entry.ready;
        if (card.isConnected && entries === cache()) draw(card, entry.data);
    }

    const near = new IntersectionObserver((entries) => {
        for (const { isIntersecting, target } of entries) {
            if (!isIntersecting) continue;
            near.unobserve(target);
            void fill(target);
        }
    }, { root: timeline, rootMargin: "600px 0px" });

    // New and rebuilt rows arrive empty. A known card is drawn before the next paint.
    function scan() {
        for (const card of timeline.querySelectorAll("[data-link-card]:empty")) {
            const known = cache().get(`${card.dataset.linkCard}:${card.dataset.linkValue}`);
            if (known?.data !== undefined && usable(known)) { draw(card, known.data); continue; }
            draw(card, undefined);
            near.observe(card);
        }
    }
    new MutationObserver(scan).observe(timeline, { childList: true, subtree: true });
    scan();

    // A video reply's minute is over: its card empties, and asks again once it is
    // near (ChatPostLinkCard). One that couldn't be read tries when the page or the connection is back.
    onReplyAccess((fresh) => {
        for (const card of timeline.querySelectorAll('[data-link-card="post"]')) {
            if (!isCovered(replies.get(card)) || card.classList.contains("is-loading")) continue;
            if (fresh || !card.hasAttribute("data-link-card-failed")) card.replaceChildren();
        }
    });
}

// MARK: A shared Story

const storyIsOpen = (message) => message.story_is_available === true && Date.parse(message.story_expires_at) > Date.now();

/** ChatMessageBubble's Story: whose it is, what it is and View Story, or that it is gone. */
export function storyCardMarkup(message, mediaURL, { api, image }) {
    if (!storyIsOpen(message)) return `<div class="chat-story-gone">${EXPIRED}<span><b>Story unavailable</b><small>It expired or was removed</small></span></div>`;
    const name = message.story_owner_first_name || "Story";
    const photo = safeMediaURL(message.story_owner_profile_picture_url, api);
    const initial = (Array.from(name)[0] || "V").toUpperCase();
    return `<button class="chat-message-media story chat-story-card" type="button" data-open-chat-media-message="${esc(message.id)}" aria-description="Opens this Story full screen">${mediaURL ? image : ""}
        <span class="chat-story-shade"></span>
        <span class="chat-story-head"><span class="chat-avatar" aria-hidden="true">${photo ? mediaImageMarkup(photo, { initials: initial }) : esc(initial)}</span><span><b>${esc(name)}</b><small>${message.story_share_context === "reply" ? "Story reply" : "Shared Story"}</small></span>${message.story_media_type === "video" ? `<i>${uiIcon("play")}</i>` : ""}</span>
        ${message.story_text_overlay ? `<span class="chat-story-text">${esc(message.story_text_overlay)}</span>` : ""}
        <span class="chat-story-foot"><b>View Story</b>${ARROW}</span></button>`;
}
