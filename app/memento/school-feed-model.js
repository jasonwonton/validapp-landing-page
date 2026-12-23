const isUUID = value => typeof value === "string" && /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(value);

export function showSchoolPosts(state) {
    return state.config?.plans_school_post_enabled === true && state.feedType === "school"
        && state.schoolFeedSort === "recent" && state.schoolFeedContent === "all"
        && !state.myVotesOnly && !state.feedSearch?.trim();
}

export function movedHangouts(previous, viewerId, reset) {
    return !reset && viewerId && previous?.viewerId === viewerId ? previous.moved.filter(isUUID) : [];
}

function validPhotos(post) {
    const h = post.hangout;
    if (h && !isUUID(h.plan_id)) return false;
    return [post.media, h?.people, h?.items, h?.videos].every(list =>
        list == null || (Array.isArray(list) && list.every(item => item && typeof item === "object")));
}

export function schoolFeedPage(items, { previous, viewerId, reset }) {
    const prior = !reset && viewerId && previous?.viewerId === viewerId ? previous : null;
    const byId = new Map(prior?.posts.map(item => [item.id, item]));
    const polls = [];
    // Only the first page determines which boosted Hangouts the server should omit later.
    const moved = new Set(prior?.moved);
    for (const item of items) {
        if (!item || typeof item !== "object") continue;
        if (item.item_type !== "school_memento_post") {
            polls.push(item);
            continue;
        }
        const { timestamp, memento_post: envelope } = item;
        const post = envelope?.post;
        if (!isUUID(post?.id) || !validPhotos(post) || typeof timestamp !== "string" || !Number.isFinite(Date.parse(timestamp))) continue;
        const boosted = envelope.moved === true;
        const id = post.id.toLowerCase();
        byId.set(id, { id, post, timestamp, moved: boosted });
        if (reset && boosted && isUUID(post.hangout?.plan_id)) moved.add(post.hangout.plan_id.toLowerCase());
    }
    const posts = [...byId.values()].sort((a, b) =>
        Date.parse(b.timestamp) - Date.parse(a.timestamp) || a.id.localeCompare(b.id));
    return { polls, posts, moved: [...moved], viewerId };
}
