// A Story opened on its own (a reply, share or tag in a chat), shown as part
// of its person's whole run of active Stories: it plays at once, and the rest
// fill in around it. When the tapped Story is gone, the person's others open
// once loaded, or "Story unavailable" when there are none. iOS:
// Views/Feed/StorySequenceViewer.swift, ViewModels/Stories/StorySequence.swift,
// ChatMessage.sharedStoryAuthor.
import { uiIcon } from "../ui-icons-more.js";
import { storyFeedAuthors } from "./index.js";

const KNOWN_TYPES = new Set(["photo", "video"]);
const time = (value) => Date.parse(value || "") || 0;

/** The Story as the message carries it, ready to play; null when gone, expired or of an unknown type. */
export function sharedStoryAuthor(message, viewerUserId, now = Date.now()) {
    if (message?.kind !== "story" || message.story_is_available !== true || !message.story_id || !message.story_owner_user_id) return null;
    if (!KNOWN_TYPES.has(message.story_media_type) || !message.story_media_url || !message.story_published_at) return null;
    if (!message.story_expires_at || time(message.story_expires_at) <= now) return null;
    const owner = String(message.story_owner_user_id);
    return {
        user_id: owner,
        // ChatMessage.sharedStoryAuthor: storyOwnerFirstName ?? storyOwnerUsername ?? "Student" (Six7Core ChatMessage.swift:286).
        first_name: message.story_owner_first_name || message.story_owner_username || "Student",
        last_name: "",
        username: message.story_owner_username || "",
        profile_picture_url: message.story_owner_profile_picture_url || null,
        is_owner: owner === String(viewerUserId),
        has_unviewed: false,
        items: [{
            id: message.story_id,
            media_type: message.story_media_type,
            media_url: message.story_media_url,
            thumbnail_url: message.story_thumbnail_url || null,
            video_duration_ms: message.story_video_duration_ms ?? null,
            video_state: message.story_video_state || undefined,
            caption: null,
            text_overlay: message.story_text_overlay || null,
            text_overlay_x: message.story_text_overlay_x ?? null,
            text_overlay_y: message.story_text_overlay_y ?? null,
            text_overlays: message.story_text_overlays || null,
            published_at: message.story_published_at,
            expires_at: message.story_expires_at,
            viewer_has_viewed: true,
            sharedFromChat: true,
            view_count: 0,
        }],
    };
}

/** StorySequenceRequest(message:viewerUserId:). */
export function storySequenceRequest(message, viewerUserId, now = Date.now()) {
    const tapped = sharedStoryAuthor(message, viewerUserId, now);
    return {
        storyId: String(message?.story_id || message?.id || ""),
        ownerUserId: message?.story_owner_user_id ? String(message.story_owner_user_id) : tapped?.user_id ?? null,
        publishedAt: message?.story_published_at || null,
        tapped,
    };
}

const postedBefore = (left, right) => time(left.published_at) - time(right.published_at) || String(left.id).localeCompare(String(right.id));

/**
 * StorySequenceBuilder.sequence: the run to show, or null when there is nothing
 * (the tapped Story is gone and the person has no other active one). The feed is
 * the authority on what the viewer may see; only the tapped Story, which the
 * chat vouched for, is kept when the feed leaves it out.
 */
export function buildStorySequence(request, feedAuthors, { blockedUserIds = new Set(), serverTime = Date.now() } = {}) {
    const tappedItem = request.tapped?.items?.find((item) => String(item.id) === request.storyId) || null;
    const alone = tappedItem ? { author: { ...request.tapped, items: [tappedItem] }, startItemId: String(tappedItem.id) } : null;
    if (!feedAuthors || !request.ownerUserId || blockedUserIds.has(String(request.ownerUserId))) return alone;
    const feedAuthor = feedAuthors.find((author) => String(author.user_id) === String(request.ownerUserId));
    if (!feedAuthor) return alone;
    const seen = new Set();
    let items = feedAuthor.items
        .filter((item) => time(item.expires_at) > serverTime && KNOWN_TYPES.has(item.media_type))
        .sort(postedBefore)
        .filter((item) => !seen.has(String(item.id)) && seen.add(String(item.id)));
    const withItems = (list) => ({ ...feedAuthor, items: list, has_unviewed: !feedAuthor.is_owner && list.some((item) => !item.viewer_has_viewed) });
    if (tappedItem) {
        const index = items.findIndex((item) => String(item.id) === String(tappedItem.id));
        // The page on screen keeps the item it is playing, so adopting the run never reloads it.
        if (index >= 0) items[index] = tappedItem;
        else {
            const at = items.findIndex((item) => postedBefore(tappedItem, item) < 0);
            items.splice(at < 0 ? items.length : at, 0, tappedItem);
        }
        return { author: withItems(items), startItemId: String(tappedItem.id) };
    }
    if (!items.length) return null;
    const published = time(request.publishedAt);
    const start = items.find((item) => String(item.id) === request.storyId)
        || (request.publishedAt ? items.find((item) => time(item.published_at) > published) : null)
        || items.find((item) => !item.viewer_has_viewed)
        || items[0];
    items = items.slice();
    return { author: withItems(items), startItemId: String(start.id) };
}

/**
 * Opens a Story message from a chat. `loadViewer` resolves the Story viewer
 * (createStoryViewer) that plays it.
 */
export function createStorySequenceOpener({ root, api, getUser, loadViewer, loadBlockedUserIds = async () => new Set() }) {
    root.insertAdjacentHTML("beforeend", `
        <dialog class="story-sequence-placeholder" aria-label="Story">
            <button type="button" class="story-icon-button" data-close-story-sequence aria-label="Close">${uiIcon("close")}</button>
            <div class="story-sequence-state" role="status"></div>
        </dialog>`);
    const placeholder = root.querySelector(".story-sequence-placeholder");
    const state = placeholder.querySelector(".story-sequence-state");
    let generation = 0;
    placeholder.addEventListener("click", (event) => { if (event.target.closest("[data-close-story-sequence]")) placeholder.close(); });
    placeholder.addEventListener("close", () => { generation += 1; });

    function showLoading() {
        state.innerHTML = `<span class="story-spinner" aria-hidden="true"></span>`;
        if (!placeholder.open) placeholder.showModal();
    }
    function showUnavailable() {
        state.innerHTML = `<span class="story-sequence-icon" aria-hidden="true">${uiIcon("clock-x")}</span><strong>Story unavailable</strong><small>It may have expired or been removed.</small>`;
        if (!placeholder.open) placeholder.showModal();
    }

    async function open(message) {
        const run = ++generation;
        const userId = getUser()?.id;
        const revision = api.sessionRevision;
        const current = () => run === generation && getUser()?.id === userId && revision === api.sessionRevision;
        const request = storySequenceRequest(message, userId);
        const alone = buildStorySequence(request, null);
        let viewer = null;
        if (alone) {
            viewer = await loadViewer();
            if (!current()) return;
            viewer.open([alone.author], 0, 0, { awaitsMore: Boolean(request.ownerUserId) });
        } else if (!request.ownerUserId) {
            return showUnavailable();
        } else {
            showLoading();
        }
        if (!request.ownerUserId) return;
        let feed = null;
        let serverTime = Date.now();
        let blocked = new Set();
        try {
            // Only expand the shared Story when both visibility checks succeeded.
            const [response, blockedIds] = await Promise.all([api.getStories(userId), loadBlockedUserIds()]);
            blocked = blockedIds;
            feed = storyFeedAuthors(response);
            serverTime = time(response?.server_time) || Date.now();
        } catch (_) {
            feed = null;
        }
        if (!current()) return;
        const sequence = buildStorySequence(request, feed, { blockedUserIds: blocked, serverTime });
        if (alone) {
            // A failed load leaves the tapped Story playing alone.
            if (viewer.isOpen()) viewer.rebase(sequence ? [sequence.author] : [alone.author], { awaitsMore: false });
            return;
        }
        if (!sequence) return showUnavailable();
        viewer = await loadViewer();
        if (!current()) return;
        placeholder.close();
        const index = sequence.author.items.findIndex((item) => String(item.id) === sequence.startItemId);
        viewer.open([sequence.author], 0, Math.max(0, index));
    }

    return { open, close: () => placeholder.open && placeholder.close() };
}
