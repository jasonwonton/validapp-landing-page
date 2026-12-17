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
