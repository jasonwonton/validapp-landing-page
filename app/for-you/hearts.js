import { isWebOff, profileChanged } from "./contract.js";
import { readReactionCard } from "./api.js";

// A tap belongs to the signed-in viewer's selected profile. Its server reply
// can arrive after the originating player is gone or another player opens.
// Share only outstanding writes, never a history of posts or a retry queue.
export function createHearts({ api, selection, actorCheck, enabled, onChange }) {
    const pending = new Map();
    const stale = new WeakSet();

    function apply(post, state) {
        const entry = pending.get(post.id);
        if (!state) state = entry?.preview;
        if (!state) return;
        entry?.copies.add(post);
        stale.delete(post);
        post.liked_by_me = state.liked;
        post.counts = { ...post.counts, likes: state.likes };
    }

    // A timeout can arrive after the write committed. Confirm once against
    // the same profile, without replaying a write or emitting a second event.
    async function savedHeart(post, like, entry, current) {
        if (!current()) return;
        const before = actorCheck();
        if ((before && !await before) || !current()) return;
        const read = entry.read = new AbortController();
        try {
            const card = await readReactionCard(api, post, read.signal);
            if (card?.liked_by_me === like) return card;
        } finally {
            entry.read = null;
        }
    }

    function toggle(post, like, confirmed, refused) {
        if (!enabled()) return;
        const viewer = api.userId();
        const actor = selection()?.identity_id;
        const entry = pending.get(post.id) || {
            liked: Boolean(post.liked_by_me), likes: Number(post.counts?.likes) || 0,
            copies: new Set(), tail: Promise.resolve(),
        };
        const valid = () => pending.get(post.id) === entry && api.userId() === viewer && selection()?.identity_id === actor;
        const count = () => Math.max(0, entry.likes + Number(like) - Number(entry.liked));
        entry.read?.abort();
        const preview = entry.preview = { liked: like, likes: count() };
        pending.set(post.id, entry);
        entry.copies.add(post);
        onChange(post.id, preview);
        // Coalesce superseded taps until a request leaves the device. After
        // that, undo must wait for the outcome of the preceding write.
        entry.tail = entry.tail.then(async () => {
            if (!valid() || entry.preview !== preview) return;
            let failure, writing = false;
            try {
                if (entry.liked !== like || entry.uncertain) {
                    const check = actorCheck();
                    if (check && !await check) throw new Error("Profile changed");
                    if (!valid() || entry.preview !== preview) return;
                    if (!enabled()) throw new Error("For You unavailable");
                    writing = true;
                    await (like ? api.like(post, actor) : api.unlike(post, actor));
                    writing = false;
                    if (!valid()) return;
                    entry.uncertain = false;
                    entry.likes = count();
                    entry.liked = like;
                    entry.changed = true;
                    if (like) confirmed();
                }
            } catch (error) {
                // A lost reply can follow a committed write. Honor an explicit
                // queued Undo even when it matches the last confirmed state.
                const status = error?.status;
                failure = error;
                // Another device picked a different profile, and nothing was
                // written. Read the choice again: a new profile's hearts are
                // its own, and this tap is never replayed as somebody else.
                if (writing && profileChanged(error)) {
                    const check = valid() && enabled() && actorCheck(true);
                    if (check) await check;
                } else if (writing && (status === 0 || status === 408 || status >= 500)) {
                    entry.uncertain = true;
                    const current = () => valid() && entry.preview === preview && enabled();
                    const saved = await savedHeart(post, like, entry, current).catch(readError => {
                        if (isWebOff(readError)) failure = readError;
                    });
                    // Another device can switch profiles even if the readback
                    // disagrees, fails or was skipped for a queued Undo. Verify
                    // before releasing that Undo or allowing a retry.
                    const check = valid() && enabled() && !isWebOff(failure) && actorCheck(true);
                    if ((!check || await check) && saved && current()) {
                        const likes = saved.counts?.likes;
                        entry.likes = Number.isSafeInteger(likes) && likes >= 0 ? likes : count();
                        entry.liked = like;
                        entry.uncertain = false;
                        entry.changed = true;
                        failure = null;
                    }
                }
            }
            if (!valid() || entry.preview !== preview) return;
            pending.delete(post.id);
            // Grids retain their cards after a player closes. Roll them back
            // too, before any refusal can prompt for a different profile.
            for (const copy of entry.copies) apply(copy, entry);
            onChange(post.id, entry, entry.changed);
            // Rollback is only a display fallback after an ambiguous write.
            // Reconcile retained copies on return without repeating the write.
            if (entry.uncertain) for (const copy of entry.copies) stale.add(copy);
            if (failure) await refused(failure);
        });
        return entry.tail;
    }

    // A grid can outlive its player. Forget the former profile's hearts
    // now, then let the player recheck only the visible window on open.
    function invalidate(post) {
        post.liked_by_me = false;
        stale.add(post);
    }

    function reset() {
        for (const entry of pending.values()) {
            entry.read?.abort();
            for (const copy of entry.copies) {
                invalidate(copy);
                copy.counts.likes = entry.likes;
            }
        }
        pending.clear();
    }

    return { apply, toggle, stale, invalidate, reset };
}
