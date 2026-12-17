// A push about a For You comment, opened in the browser
// (`?tab=feed&open=for_you_post&post_id=…&comment_id=…&root_comment_id=…`,
// six7 #2399): the post's comments open on that comment, its thread open,
// as the iPhone's ForYouCommentFocus does. index.js's openFromLink loads
// this file on demand, after its recipient check and URL clean-up.

const enc = encodeURIComponent;

/**
 * @param {URLSearchParams} params `post_id`, optional `comment_id`, `root_comment_id`
 * @param {object} context { api, mediaKeys, getUserId, selection, openScreen, closeScreen, openProfile, hooks }
 * @returns {Promise<boolean>} true once the comments opened; false when the
 *   link names no comment (the post alone is the base For You code's) or the
 *   post can't be read (gone, or not this viewer's to see).
 */
export async function openForYouPostLink(params, context) {
    const postId = params.get("post_id");
    const commentId = params.get("comment_id") || null;
    const rootCommentId = params.get("root_comment_id") || null;
    if (!postId || (!commentId && !rootCommentId)) return false;
    let post;
    try {
        post = await context.api.request(`/users/${enc(context.getUserId())}/posts/${enc(postId)}`);
    } catch (_) {
        return false;
    }
    if (!post?.id) return false;
    const { openForYouComments } = await import("./comments.js");
    const hooks = context.hooks || {};
    void openForYouComments({
        post, api: context.api, selection: context.selection, mediaKeys: context.mediaKeys,
        config: hooks.config || (() => null),
        onBlocked: (identityId) => hooks.blockOwner?.(identityId),
        openProfile: hooks.openCommenter ? (owner, id) => hooks.openCommenter(owner, id) : null,
        focus: { commentId, rootCommentId },
    });
    return true;
}
