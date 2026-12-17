// A For You post's comments, as the iPhone calls them (six7 ios
// Services/Feed/PostCommentsAPI.swift): the post's pages, a thread's
// replies, a comment by id (its context), and the writes. Every call goes
// through For You's own `request` (api.js), so it carries `X-Client-Version`.

const enc = encodeURIComponent;

/**
 * @param {object} options
 * @param {(path: string, options?: object) => Promise<any>} options.request for-you/api.js `request`
 * @param {() => string} options.getUserId
 * @param {() => boolean} [options.media] read images and GIPHY GIFs (`?images=true&gifs=true`)
 */
export function createCommentsAPI({ request, getUserId, media = () => false }) {
    const u = () => enc(getUserId());
    const query = (params = {}) => {
        const search = new URLSearchParams(params);
        if (media()) { search.set("images", "true"); search.set("gifs", "true"); }
        const text = search.toString();
        return text ? `?${text}` : "";
    };

    return {
        /** The first page (`offset=0`) or the page at a page's `next_cursor` / `next_offset`. */
        comments(postId, { cursor = null, offset = 0 } = {}) {
            return request(`/users/${u()}/posts/${enc(postId)}/comments${query(cursor ? { cursor } : { offset: String(offset) })}`);
        },
        replies(commentId, { cursor = null, offset = 0 } = {}) {
            return request(`/users/${u()}/post-comments/${enc(commentId)}/replies${query(cursor ? { cursor } : { offset: String(offset) })}`);
        },
        context(commentId) {
            return request(`/users/${u()}/post-comments/${enc(commentId)}/context${query()}`);
        },
        /**
         * PostCommentsAPI.postComment: safe to resend with the same
         * `client_request_id` (the server returns the first comment).
         */
        add(postId, { body, parentId = null, requestId, identityId = null, nudge = null, imageId = null, gifId = null }) {
            const payload = { body, client_request_id: requestId };
            if (parentId) payload.parent_comment_id = parentId;
            if (imageId) payload.image_id = imageId;
            if (gifId) payload.gif_id = gifId;
            if (identityId) payload.posting_identity_id = identityId;
            if (nudge) {
                payload.nudge = true;
                if (nudge !== "ask") payload.nudge_response = nudge;
            }
            return request(`/users/${u()}/posts/${enc(postId)}/comments${query()}`, { method: "POST", body: payload });
        },
        remove(commentId) {
            return request(`/users/${u()}/post-comments/${enc(commentId)}`, { method: "DELETE" });
        },
        /** Resolves the comment's like count as the server has it. */
        async setLike(commentId, liked) {
            const answer = await request(`/users/${u()}/post-comments/${enc(commentId)}/like`, { method: liked ? "PUT" : "DELETE" });
            return Number(answer?.like_count) || 0;
        },
        report(commentId, reason) {
            return request(`/users/${u()}/post-comments/${enc(commentId)}/reports`, { method: "POST", body: { reason } });
        },
        requestReview(postId, commentId) {
            return request(`/users/${u()}/posts/${enc(postId)}/comments/${enc(commentId)}/review`, { method: "POST", body: {} });
        },
        filtered(postId, { cursor = null } = {}) {
            return request(`/users/${u()}/posts/${enc(postId)}/filtered-comments${query(cursor ? { cursor } : {})}`);
        },
        show(postId, commentId) {
            return request(`/users/${u()}/posts/${enc(postId)}/comments/${enc(commentId)}/show${query()}`, { method: "POST" });
        },
        /** PostingIdentityBlockRoute `.comment`: the profile reached through its comment. */
        blockAuthor(identityId, commentId) {
            return request(`/users/${u()}/posting-identities/${enc(identityId)}/from-comment/${enc(commentId)}/block`, { method: "PUT" });
        },
        /** `@` suggestions (ForYouProfileSearchRoute): For You profiles by handle. */
        async searchHandles(prefix, limit = 5) {
            const answer = await request(`/users/${u()}/for-you-profiles/search?${new URLSearchParams({ q: prefix, limit: String(limit) })}`);
            return Array.isArray(answer?.profiles) ? answer.profiles : [];
        },
        // ---- a comment's image (PostCommentImagesAPI.swift, server comment_images.py) ----
        /** Whether image comments are paused for this account ({ paused, message }). */
        imageStatus() {
            return request(`/users/${u()}/post-comment-images/status`);
        },
        /** A photo (a canvas-made JPEG: no metadata), uploaded and checked: { id, state, message, image }. */
        uploadPhoto(jpeg) {
            const form = new FormData();
            form.append("image", jpeg, "comment.jpg");
            return request(`/users/${u()}/post-comment-images`, { method: "POST", body: form });
        },
        /** One of the viewer's saved stickers, checked as a photo is. */
        useSticker(stickerId) {
            const form = new FormData();
            form.append("sticker_id", stickerId);
            return request(`/users/${u()}/post-comment-images`, { method: "POST", body: form });
        },
        /** A failed check, run again on the image already uploaded. */
        retryCheck(imageId) {
            return request(`/users/${u()}/post-comment-images/${enc(imageId)}/check`, { method: "POST" });
        },
        /** The viewer's saved stickers (the chat stickers they made). */
        async savedStickers() {
            const answer = await request("/stickers");
            return Array.isArray(answer) ? answer : answer?.stickers || [];
        },
        // ---- GIPHY GIFs (ForYouGifsAPI.swift): our own cache, never GIPHY itself ----
        gifs({ query = "", offset = 0, limit = 24 } = {}) {
            const params = new URLSearchParams({ offset: String(offset), limit: String(limit) });
            if (query) params.set("q", query);
            return request(`/users/${u()}/for-you-gifs/${query ? "search" : "trending"}?${params}`);
        },
        gifTerms({ prefix = null, limit = 10 } = {}) {
            const params = new URLSearchParams({ limit: String(limit) });
            if (prefix) params.set("prefix", prefix);
            return request(`/users/${u()}/for-you-gifs/terms?${params}`);
        },
        /** The account's For You profiles (who a comment goes out as). */
        identities() {
            return request(`/users/${u()}/posting-identities`);
        },
    };
}
