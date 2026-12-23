import { isAltOwner, watchOnlyLine } from "./model.js";

const enc = encodeURIComponent;
const nonempty = value => typeof value === "string" && Boolean(value.trim());
const current = expires => expires == null || (Number.isFinite(expires) && expires * 1000 > Date.now());

// Only post replies use this switch. A comment carries its own permissions.
export function videoRepliesEnabled({ post, selection, config }) {
    const flags = config();
    const profile = selection();
    return flags?.for_you_video_replies_enabled === true && flags.posting_identities_enabled !== false
        && Boolean(profile?.identity_id) && !watchOnlyLine(profile)
        && isAltOwner(post) && nonempty(post.id) && nonempty(post.owner.username) && !post.hangout;
}

function refused() {
    return Object.assign(new Error("Reply unavailable"), { status: 404 });
}

function reader(api, postId, signal) {
    const viewer = api.userId();
    if (!viewer || !nonempty(postId)) throw refused();
    const path = `/users/${enc(viewer)}/posts/${enc(postId)}/`;
    return async suffix => {
        signal?.throwIfAborted();
        const answer = await api.request(path + suffix, { signal, cache: "no-store" });
        signal?.throwIfAborted();
        if (api.userId() !== viewer) throw new DOMException("Account changed", "AbortError");
        return answer;
    };
}

// Authorization can remove every post on a page. As on iOS, try one more
// page in that case, without letting a bad cursor trigger unbounded reads.
export async function readVideoReplies({ api, post, cursor = null, signal }) {
    const postId = post.id;
    const read = reader(api, postId, signal);
    const seen = new Set();
    for (let attempt = 0; attempt < 2; attempt++) {
        seen.add(cursor);
        const page = await read("video-replies" + (cursor ? `?cursor=${enc(cursor)}` : ""));
        if (page?.can_reply_with_video === false) return { posts: [], next_cursor: null, can_reply_with_video: false };
        if (!Array.isArray(page?.posts)) throw new TypeError("Invalid reply page");
        const ids = new Set([postId]);
        const posts = page.posts.filter(item => {
            if (!nonempty(item?.id) || ids.has(item.id) || item.kind !== "video" || item.hangout
                || (item.reply_to && item.reply_to.post_id !== postId) || !current(item.reply_access_expires_at)) return false;
            ids.add(item.id);
            return true;
        });
        cursor = nonempty(page.next_cursor) && !seen.has(page.next_cursor) ? page.next_cursor : null;
        if (posts.length || !cursor || attempt === 1) {
            return { posts, next_cursor: cursor, can_reply_with_video: page.can_reply_with_video === true };
        }
    }
}

// Only the freshly authorized IDs go to the recording flow. In particular,
// never persist a comment's text, handle, or media grant in a draft.
export async function readVideoReplyEntry({ api, post, comment, signal }) {
    const postId = post.id;
    const commentId = comment?.id;
    if (comment != null && !nonempty(commentId)) throw refused();
    const read = reader(api, postId, signal);
    const answer = await read("video-reply-target" + (commentId ? `?comment_id=${enc(commentId)}` : ""));
    if (commentId) {
        const quote = answer?.reply_to_comment;
        if (quote?.post_id !== postId || quote.comment_id !== commentId
            || !current(quote.sticker_display_expires_at)) throw refused();
        return { kind: "reply", target: "comment", post_id: postId, comment_id: commentId };
    }
    const target = answer?.reply_to;
    if (target?.post_id !== postId || !nonempty(target.username) || !nonempty(target.identity_id)) throw refused();
    return { kind: "reply", target: "post", post_id: postId };
}

export function videoReplyError(error, comment) {
    const status = error?.status;
    if (status >= 400 && status < 500 && ![401, 408, 429].includes(status)) {
        return comment ? "You can't reply to this comment with a video." : "You can't reply to this post with a video.";
    }
    return "Couldn't open the camera. Try again.";
}
