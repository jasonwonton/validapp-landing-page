import { uiIcon } from "../ui-icons.js";
import { mediaImageMarkup } from "../media-url.js";
import { userMessage } from "../user-message.js";
// The Story queue (StoryPostQueue) is shared with the camera's Send to.
const loadQueue = () => import("../camera/capture-queue.js");
const STORY_QUEUE_EVENT = "valid:story-queue";

const REFRESH_MS = 30_000;

// The Story feed as the viewer shows it. iOS: Six7Core StoryModels.swift
// (StoryItem.collapsingRecordings, StoryFeedResponse's unknown-type filter).
const KNOWN_TYPES = new Set(["photo", "video"]);

/**
 * Each recording posted as several items (one `clip_group_id`) as one item at
 * the place of its first: its media is the first segment's, its length the
 * whole recording's, and it counts as viewed only when every segment is.
 */
export function collapseRecordings(items = []) {
    const groups = new Map();
    for (const item of items) {
        if (item.recording_segments || !(Number(item.clip_count) > 1) || !item.clip_group_id) continue;
        if (!groups.has(item.clip_group_id)) groups.set(item.clip_group_id, []);
        groups.get(item.clip_group_id).push(item);
    }
    if (![...groups.values()].some((segments) => segments.length > 1)) return items;
    const emitted = new Set();
    return items.flatMap((item) => {
        const segments = item.recording_segments ? null : groups.get(item.clip_group_id);
        if (!segments || segments.length < 2) return [item];
        if (emitted.has(item.clip_group_id)) return [];
        emitted.add(item.clip_group_id);
        const ordered = [...segments].sort((left, right) => Number(left.clip_index || 0) - Number(right.clip_index || 0));
        const [first] = ordered;
        const expires = ordered.map((segment) => segment.expires_at).filter(Boolean).sort()[0] || first.expires_at;
        return [{
            ...first,
            media_type: "video",
            video_duration_ms: ordered.reduce((sum, segment) => sum + Number(segment.video_duration_ms || 0), 0),
            expires_at: expires,
            viewer_has_viewed: ordered.every((segment) => segment.viewer_has_viewed),
            clip_index: 0,
            recording_segments: ordered,
        }];
    });
}

/** The feed's authors with unknown media types left out, recordings collapsed, and empty authors dropped. */
export function storyFeedAuthors(response) {
    return (response?.authors || []).flatMap((author) => {
        if (!Array.isArray(author.items)) return [];
        const known = author.items.filter((item) => KNOWN_TYPES.has(item.media_type));
        if (!known.length) return [];
        const items = collapseRecordings(known);
        const changed = known.length !== author.items.length;
        return [{ ...author, items, has_unviewed: !author.is_owner && changed ? items.some((item) => !item.viewer_has_viewed) : author.has_unviewed }];
    });
}


function safeURL(value, api) {
    if (!value) return "";
    try {
        const url = new URL(api.assetURL(value));
        return ["http:", "https:"].includes(url.protocol) ? url.href : "";
    } catch (_) {
        return "";
    }
}

function displayName(author = {}) {
    return [author.first_name, author.last_name].filter(Boolean).join(" ").trim() || author.username || "Student";
}

// The Story rail's + opens the live camera with My Story ticked in Send to
// (FeedView onCreate → CameraFirstFlowView(startsWithStory: true)).
export function createStoriesView({ root, api, getUser, getProfile = getUser, getConfig = () => null, escapeHTML, showToast, onCreate = null, openProfile = null }) {
    let authors = [];
    let loading = false;
    let lastLoaded = 0;
    // Bumped when the account changes: an answer for the last one is dropped.
    let loadGeneration = 0;
    let viewerPromise = null;
    let sequencePromise = null;
    // The own label: "Posting…", "Tap to retry", or "Your Story" (StoryStrip).
    let postStatus = null;
    let postStatusGeneration = 0;

    root.innerHTML = `
        <section class="stories-shell" aria-label="Stories">
            <p class="stories-status" role="status"></p>
            <div class="stories-rail"></div>
        </section>
        <dialog class="story-failed-sheet ui-sheet" aria-labelledby="storyFailedTitle">
            <div class="ui-sheet-content">
                <span class="ui-sheet-grabber" aria-hidden="true"></span>
                <h2 id="storyFailedTitle">Your Story didn't post</h2>
                <div class="story-failed-actions">
                    <button type="button" class="primary-button" data-story-retry>Try again</button>
                    <button type="button" class="danger-button" data-story-discard>Discard</button>
                    <button type="button" class="secondary-button" data-story-failed-cancel>Cancel</button>
                </div>
            </div>
        </dialog>`;

    const $ = (selector) => root.querySelector(selector);
    root.addEventListener("click", handleClick);
    // The viewer opens on a Story's thumbnail while its video loads. The viewer
    // and the thumbnails of the first few new Stories load when the rail is idle
    // (not with Data Saver on), and pointerdown starts both for the touched
    // author, so the thumbnail is usually decoded by the time the viewer opens.
    // Pointerdown may still become a scroll of the rail, so it fetches only the
    // small thumbnail; a photo Story's full image starts on the tap itself.
    const warmedPictures = new Set();
    function warmFirstPicture(author, { media = false } = {}) {
        const item = author?.items?.[Math.max(0, author.items.findIndex((candidate) => !candidate.viewer_has_viewed))];
        if (!item) return;
        const pictures = [safeURL(item.thumbnail_url, api), media && item.media_type !== "video" ? safeURL(item.media_url, api) : ""];
        for (const picture of pictures) {
            if (!picture || warmedPictures.has(picture)) continue;
            if (warmedPictures.size >= 40) warmedPictures.clear();
            warmedPictures.add(picture);
            new Image().src = picture;
        }
    }
    let idleWarm = null;
    function warmRailWhenIdle(visibleAuthors) {
        const upcoming = visibleAuthors.filter((author) => !author.is_owner && author.has_unviewed).slice(0, 3);
        if (!upcoming.length || idleWarm !== null || navigator.connection?.saveData) return;
        const run = () => {
            idleWarm = null;
            void loadViewer().catch(() => {});
            upcoming.forEach((author) => warmFirstPicture(author));
        };
        idleWarm = "requestIdleCallback" in window ? requestIdleCallback(run, { timeout: 3000 }) : setTimeout(run, 1500);
    }
    root.addEventListener("pointerdown", (event) => {
        const target = event.target.closest?.("[data-story-author]");
        const author = target && authors[Number(target.dataset.storyAuthor)];
        if (!author?.items?.length) return;
        void loadViewer().catch(() => {});
        warmFirstPicture(author);
    }, { passive: true });
    $(".story-failed-sheet").addEventListener("click", (event) => { if (event.target === event.currentTarget) event.currentTarget.close(); });
    window.addEventListener("online", () => void resumeStories());
    window.addEventListener(STORY_QUEUE_EVENT, () => void refreshPostStatus());
    window.addEventListener("valid:capture-sent", (event) => { if (event.detail?.kind === "story") void activate({ force: true }); });

    // Chats open Stories while the Feed panel is display:none. A modal
    // under that panel can play and record a view without ever appearing.
    const viewerRoot = document.createElement("div");
    document.body.append(viewerRoot);

    // The viewer, its sheets, and their gestures load on first use.
    function loadViewer() {
        viewerPromise ||= import("./viewer.js").then(({ createStoryViewer }) => createStoryViewer({
            root: viewerRoot, api, getUser, getConfig, escapeHTML, showToast, displayName,
            safeURL: (value) => safeURL(value, api),
            onViewed: () => renderRail(),
            onChanged: () => activate({ force: true }),
            openProfile,
        })).catch((error) => {
            viewerPromise = null;
            throw error;
        });
        return viewerPromise;
    }

    async function openViewer(authorIndex, itemIndex = null, { viewers = false } = {}) {
        try {
            const viewer = await loadViewer();
            viewer.open(authors, authorIndex, itemIndex);
            if (viewers && authors[authorIndex]?.is_owner) await viewer.showViewers();
        } catch (error) {
            showToast?.(userMessage(error, "Couldn't open this Story. Try again."));
        }
    }

    function renderRail() {
        // Your Story first, then people with something new, then the rest (StoryStrip).
        const visibleAuthors = authors.filter((author) => author.items?.length)
            .map((author, order) => ({ author, order }))
            .sort((left, right) => Number(Boolean(right.author.has_unviewed)) - Number(Boolean(left.author.has_unviewed)) || left.order - right.order)
            .map(({ author }) => author);
        const owner = visibleAuthors.find((author) => author.is_owner);
        const profile = getProfile() || {};
        const avatarMarkup = (name, url) => {
            const avatar = safeURL(url, api);
            return `<span class="story-avatar">${avatar ? mediaImageMarkup(avatar, { initials: name.slice(0, 1).toUpperCase() }) : `<span>${escapeHTML(name.slice(0, 1).toUpperCase())}</span>`}</span>`;
        };
        const addBadge = `<span class="story-add-badge" aria-hidden="true">${uiIcon("plus")}</span>`;
        const label = postStatus === "posting" ? "Posting…" : postStatus === "failed" ? "Tap to retry" : "Your Story";
        const pending = label !== "Your Story";
        // Always reserve the first position for the viewer, even on an empty or
        // unavailable feed. The additional-story action is a sibling, not a nested button.
        const ownStory = owner
            ? `<div class="own-story"><button type="button" data-story-author="${authors.indexOf(owner)}" class="story-author-button unviewed ${pending ? `story-${postStatus}` : ""}" aria-label="${pending ? `Your Story, ${label}` : "Open Your Story"}">${avatarMarkup("Your Story", owner.profile_picture_url || profile.profile_picture_url)}<small>${label}</small></button><button class="story-add-another" type="button" data-create-story aria-label="Add another Story">${addBadge}</button></div>`
            : `<div class="own-story"><button class="story-author-button ${pending ? `story-${postStatus}` : ""}" type="button" data-create-story aria-label="${pending ? `Your Story, ${label}` : "Add to Your Story"}"><span class="story-avatar-wrap">${avatarMarkup(displayName(profile), profile.profile_picture_url)}${addBadge}</span><small>${label}</small></button></div>`;
        $(".stories-rail").innerHTML = ownStory + visibleAuthors.filter(author => !author.is_owner).map((author) => {
            const name = displayName(author);
            const label = `${name}'s Story${author.has_unviewed ? ", new" : ""}`;
            return `<button type="button" data-story-author="${authors.indexOf(author)}" class="story-author-button ${author.has_unviewed ? "unviewed" : ""}" aria-label="${escapeHTML(label)}">${avatarMarkup(name, author.profile_picture_url)}<small>${escapeHTML(name)}</small></button>`;
        }).join("");
        warmRailWhenIdle(visibleAuthors);
    }
    renderRail();

    async function refreshPostStatus() {
        const generation = ++postStatusGeneration;
        const { storyPostStatus } = await loadQueue();
        const status = await storyPostStatus(getUser()?.id);
        if (generation !== postStatusGeneration || status === postStatus) return;
        postStatus = status;
        renderRail();
    }

    async function resumeStories() {
        if (!getUser()?.id) return;
        const { resumeQueue } = await loadQueue();
        await resumeQueue(api, getUser().id, { showToast });
    }

    async function activate({ force = false } = {}) {
        if (!loading && (force || !lastLoaded || Date.now() - lastLoaded >= REFRESH_MS)) await load();
        await openRequestedStory();
    }

    async function load() {
        const generation = ++loadGeneration;
        const userId = getUser()?.id;
        const revision = api.sessionRevision;
        const current = () => generation === loadGeneration && getUser()?.id === userId && api.sessionRevision === revision;
        loading = true;
        $(".stories-status").textContent = authors.length ? "Refreshing…" : "Loading…";
        try {
            const result = await api.getStories(userId);
            if (!current()) return;
            authors = storyFeedAuthors(result);
            lastLoaded = Date.now();
            renderRail();
            $(".stories-status").textContent = "";
            if (authors.length) void loadViewer().catch(() => null);
            void refreshPostStatus();
            void resumeStories().catch(() => null);
        } catch (error) {
            if (current()) $(".stories-status").textContent = userMessage(error, "Stories unavailable");
        } finally {
            if (generation === loadGeneration) loading = false;
        }
    }

    // A different account (or none): nothing of the last one's rail, viewer
    // or in-flight read stays, and the next activate loads afresh.
    function resetForAccount() {
        loadGeneration += 1;
        postStatusGeneration += 1;
        loading = false;
        lastLoaded = 0;
        authors = [];
        postStatus = null;
        void viewerPromise?.then((viewer) => viewer.resetForAccount()).catch(() => null);
        void sequencePromise?.then((opener) => opener.close()).catch(() => null);
        $(".story-failed-sheet")?.close?.();
        renderRail();
        $(".stories-status").textContent = "";
    }

    function clearRequestParams(...names) {
        const url = new URL(location.href);
        if (!names.some((name) => url.searchParams.has(name))) return;
        for (const name of names) url.searchParams.delete(name);
        history.replaceState(history.state, "", `${url.pathname}${url.search}${url.hash}`);
    }

    // `?story=<id>` (a "tagged you" push) opens that Story when the feed lists it, unexpired;
    // otherwise the feed stays as it is (FeedCoordinator.openTaggedStory). `&viewers=1` (a
    // story_capture push) opens that Story's viewers list on its own (ActivityHost).
    async function openRequestedStory() {
        const params = new URLSearchParams(location.search);
        const storyId = params.get("story");
        const viewers = params.get("viewers") === "1";
        if (!storyId || !lastLoaded) return;
        const viewer = await loadViewer().catch(() => null);
        if (!viewer || viewer.isOpen()) return;
        // Another refresh may have taken this link while the viewer loaded.
        if (new URLSearchParams(location.search).get("story") !== storyId) return;
        // A story_capture push only goes to the Story's author; a link naming someone else's
        // Story opens that Story instead of a list the server would refuse.
        const othersStory = authors.some((author) => !author.is_owner && author.items.some((item) => playedIds(item).includes(String(storyId))));
        if (viewers && othersStory) clearRequestParams("viewers");
        else if (viewers) {
            // Handled once: a reload or refresh must not reopen the list.
            clearRequestParams("story", "viewers");
            // The push doesn't know the count: the sheet works it out.
            return void viewer.showViewersFor({ id: storyId, view_count: null });
        }
        const index = authors.findIndex((author) => author.items.some((item) => playedIds(item).includes(String(storyId))));
        const item = index >= 0 ? authors[index].items.find((candidate) => playedIds(candidate).includes(String(storyId))) : null;
        if (!item || Date.parse(item.expires_at || "") <= Date.now()) return clearRequestParams("story");
        await openViewer(index, authors[index].items.indexOf(item));
    }

    const playedIds = (item) => (item.recording_segments || [item]).map((segment) => String(segment.id));

    // Tap: a failed post asks first ("Your Story didn't post"); otherwise
    // your Story opens, or the camera when there is none (StoryStrip).
    function handleClick(event) {
        const target = event.target.closest("button");
        if (!target) return;
        if (target.matches("[data-story-retry]")) { $(".story-failed-sheet").close(); return void loadQueue().then(({ retryFailedStories }) => retryFailedStories(api, getUser().id, { showToast })); }
        if (target.matches("[data-story-discard]")) { $(".story-failed-sheet").close(); return void loadQueue().then(({ discardFailedStories }) => discardFailedStories(getUser().id)); }
        if (target.matches("[data-story-failed-cancel]")) return $(".story-failed-sheet").close();
        const own = target.closest(".own-story");
        if (own && postStatus === "failed" && !target.matches(".story-add-another")) return $(".story-failed-sheet").showModal();
        if (target.matches("[data-create-story]")) return onCreate?.();
        if (target.dataset.storyAuthor !== undefined) {
            warmFirstPicture(authors[Number(target.dataset.storyAuthor)], { media: true });
            return void openViewer(Number(target.dataset.storyAuthor));
        }
    }

    // A Story message tapped in a chat (ChatStoryViewer): the Story in its person's run.
    async function openStoryMessage(message) {
        const owner = getUser()?.id;
        const revision = api.sessionRevision;
        sequencePromise ||= import("./sequence.js").then(({ createStorySequenceOpener }) => createStorySequenceOpener({ root: viewerRoot, api, getUser, loadViewer, loadBlockedUserIds }))
            .catch((error) => { sequencePromise = null; throw error; });
        try {
            const opener = await sequencePromise;
            if (getUser()?.id !== owner || revision !== api.sessionRevision) return;
            await opener.open(message);
        } catch (error) {
            // The module itself failed to load: the placeholder's words (StorySequenceViewer).
            showToast?.("Story unavailable");
        }
    }

    // The people this account blocked, for a chat's Story (StorySequenceBuilder's blockedUserIds).
    async function loadBlockedUserIds() {
        const rows = await api.getBlockedUsers?.(getUser()?.id);
        return new Set((Array.isArray(rows) ? rows : []).map((row) => String(row.user_id ?? row.id)));
    }

    // Chats open a Story message here: `valid:open-story-message` with `{ message }`,
    // cancelable; a handled event is cancelled so the sender knows it opened.
    window.addEventListener("valid:open-story-message", (event) => {
        const config = getConfig();
        if (!event.detail?.message || !getUser()?.id || config?.enable_web_stories === false || config?.enable_stories === false) return;
        event.preventDefault();
        void openStoryMessage(event.detail.message);
    });

    return { activate, refresh: () => activate({ force: true }), resetForAccount, openStoryMessage };
}
