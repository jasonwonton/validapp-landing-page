// A link to a For You comment (`open=for_you_post&post_id&comment_id&root_comment_id`):
// glue for index.js's openFromLink. The post itself is the base code's
// (`openPost`); with a comment id, its comments open on that comment, its
// thread open, as the iPhone's ForYouCommentFocus does (`hooks.openCommentsFor`).

/**
 * @param {URLSearchParams} params
 * @param {{ hooks: { openCommentsFor?: Function } }} context
 * @param {object} post the post `openPost` showed
 * @returns {boolean} true when the comments opened
 */
export function openLinkedComments(params, context, post) {
    const commentId = params.get("comment_id") || null;
    const rootCommentId = params.get("root_comment_id") || null;
    if (!post?.id || (!commentId && !rootCommentId) || !context?.hooks?.openCommentsFor) return false;
    void context.hooks.openCommentsFor(post, { commentId, rootCommentId });
    return true;
}

/**
 * The earlier contract (openFromLink before `openPost`): reads the post by id
 * and opens its comments on the link's comment. False with no comment id
 * (the post alone is `openPost`'s) or when the post can't be read.
 */
export async function openForYouPostLink(params, context) {
    const postId = params.get("post_id");
    if (!postId || (!params.get("comment_id") && !params.get("root_comment_id"))) return false;
    let post;
    try {
        post = await context.api.request(`/users/${encodeURIComponent(context.getUserId())}/posts/${encodeURIComponent(postId)}`);
    } catch (_) {
        return false;
    }
    return openLinkedComments(params, context, post);
}
