// Local demo only. Keep the same confirmed order when the grid reopens.
export function createOwnerDemo({ posts, params, commentsDemo, error }) {
    const own = new Map();
    // ?fymute=off: a server without post alerts; fail: the first save fails.
    const muted = new Set();
    let failMute = params.get("fymute") === "fail";
    let full = params.get("fypins") === "full";
    function register(post) {
        const mainOwner = params.get("fysetup") === "mainowner" && post === posts[0];
        if ((!post.owner?.is_mine && !mainOwner) || own.has(post.id)) return;
        post.audience = params.get("fysetup") === "private" ? "followers" : "everyone";
        own.set(post.id, post);
        commentsDemo.controls.scenario(post.id, { isOwner: true });
    }
    posts.forEach(register);
    return {
        grid(answer) {
            answer.posts.forEach(register);
            answer.posts = answer.posts.map(post => structuredClone(own.get(post.id) || post))
                .filter(post => !post.deleted).sort((a, b) => Number(!!b.pinned) - Number(!!a.pinned));
        },
        alerts(path, method, body) {
            const id = path.match(/^\/notification-preferences\/posts\/([^/]+)$/)?.[1];
            if (!id) return undefined;
            if (params.get("fymute") === "off" || !own.has(id)) throw error(404);
            if (method === "PUT") {
                if (failMute) { failMute = false; throw error(503); }
                muted[body.muted ? "add" : "delete"](id);
            }
            return { muted: muted.has(id) };
        },
        write(path, method, body) {
            if (!["PUT", "DELETE"].includes(method)) return false;
            const match = path.match(/^\/users\/[^/]+\/posts\/([^/]+)(?:\/(pin|audience|comments-setting))?$/);
            if (!match) return false;
            const post = own.get(match[1]);
            if (!post || post.deleted) throw error(404, { code: "post_unavailable" });
            if (match[2] === "pin") {
                if (method === "PUT" && full) { full = false; throw error(409, { code: "pin_limit" }); }
                post.pinned = method === "PUT";
            } else if (match[2] === "audience" && method === "PUT") {
                post.audience = body.audience;
                if (body.audience === "only_me") post.pinned = false;
            } else if (match[2] === "comments-setting" && method === "PUT") {
                commentsDemo.controls.scenario(post.id, { isOwner: true, commentsOff: body.off });
            } else if (!match[2] && method === "DELETE") post.deleted = true;
            else return false;
            return true;
        },
    };
}
