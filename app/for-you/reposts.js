import { readReactionCard } from "./api.js";
import { COPY } from "./model.js";
import { isWebOff, profileChanged } from "./contract.js";
import { errorCode, hasForYouProfile } from "./setup-model.js";

// Saves are account actions. Visibility and rate limits are shared with
// hearts, but only a heart can require the acting profile to follow.
const RATE_LIMIT = "Too many tries. Wait a moment and try again.";
const readOnly = error => error?.status === 403 && error.accountReadOnly === true;
export function reactionNotice(error) {
    if (readOnly(error)) return "Your account is read-only";
    const code = errorCode(error);
    if (error?.status === 429 && code === "posts_rate_limited") return RATE_LIMIT;
    // Profile likes return a plain detail, saves return a structured code.
    // A bare 404 can mean the feature was disabled.
    if (error?.status === 404 && (code === "post_unavailable" || error.detail === "This post isn't available." || error.detail === "Post not found")) {
        return "This post isn't available.";
    }
    return null;
}

// One queue per post across the feed, profile lists and linked posts. A save
// belongs to the viewer, even when the selected profile can't repost publicly.
export function createReposts({ api, config, selection, ensureSelection, actorCheck, onChange, turnOff }) {
    const pending = new Map();
    const listeners = new Set();
    const enabled = () => config()?.for_you_saves_enabled === true;
    const publicProfile = () => config()?.for_you_reposts_public === true && hasForYouProfile(selection())
        ? selection().identity_id : null;
    const publish = (id, state, notice) => {
        for (const listener of listeners) listener(id, state, notice);
    };

    // As in ForYouFeedModel.saveFailure, retain only the last failed action.
    // Rebuilding a card can recover it without retaining its DOM or media.
    let failure;
    // A confirmed private request (null) stays private even when public
    // reposts become available. A public request must still match its actor.
    const wrongProfile = profile => profile !== null && (profile ?? null) !== publicProfile();
    const retryNotice = profile => profile && profile === selection()?.identity_id ? COPY.repostFailed : COPY.repostProfileChanged;
    function retryFor(post) {
        if (!failure || failure.id !== post.id || failure.owner !== api.userId() || !enabled()) return;
        const { request } = failure;
        if (wrongProfile(request.profile)) return;
        if (request.saved !== Boolean(post.saved_by_me) || failure.unconfirmed?.has(post)) return request;
    }

    // A player can close before a response arrives. Its grid still holds the
    // same post, so retain each affected copy only until the queue finishes.
    function apply(post, state) {
        pending.get(post.id)?.copies.add(post);
        post.saved_by_me = state.saved;
        post.counts = { ...post.counts, saves: state.count };
    }

    function toggle(post, retry) {
        const owner = api.userId();
        if (!owner || !enabled()) return;
        const id = post.id;
        const existing = pending.get(id);
        const entry = existing?.owner === owner ? existing : {
            owner, copies: new Set(), saved: Boolean(post.saved_by_me), count: Number(post.counts?.saves) || 0, tail: Promise.resolve(),
        };
        if (retry && retry !== retryFor(post)) return;
        if (failure?.owner === owner && failure.id === id && failure.retryAt > Date.now()) {
            return publish(id, undefined, RATE_LIMIT);
        }
        // A retry repeats the user's exact intent, even when the last confirmed
        // value still matches it because neither write was acknowledged.
        const saved = retry ? retry.saved : !(entry.preview?.saved ?? entry.saved);
        if (retry && saved === entry.saved) entry.uncertain = true;
        if (failure?.id === id) failure = null;
        // A cached watch-only or empty selection may be refreshing. Check
        // fresh taps too, but never promote a confirmed private retry.
        const verifyActor = retry ? retry.profile !== null : saved && config()?.for_you_reposts_public;
        let profile = retry ? retry.profile : !verifyActor
            ? null : selection() == null ? undefined : publicProfile();
        const count = () => Math.max(0, entry.count + Number(saved) - Number(entry.saved));
        entry.read?.abort();
        const preview = { saved, count: count() };
        entry.preview = preview;
        entry.copies.add(post);
        pending.set(id, entry);
        publish(id, preview);
        const current = () => {
            if (pending.get(id) !== entry) return false;
            if (api.userId() === owner) return true;
            pending.delete(id);
            return false;
        };
        entry.tail = entry.tail.then(async () => {
            if (!current()) return;
            let failed = false, writing = false, notice, retryAt, retryRemoval = false, confirmedCount;
            try {
                if (profile === undefined) {
                    await ensureSelection();
                    if (!current()) return;
                    if (!selection() || !config()?.for_you_reposts_public) throw new Error("Repost unavailable");
                    profile = publicProfile();
                }
                const check = verifyActor && actorCheck?.();
                if (check && !await check) throw new Error("Repost unavailable");
                if (!current()) return;
                // A queued tap must never publish under a different profile.
                if (!enabled() || (verifyActor && profile !== publicProfile())) throw new Error("Repost unavailable");
                writing = true;
                await api.setRepost(id, saved, profile);
            } catch (error) {
                // A lost reply can leave a public repost behind. A rejected
                // Undo cannot prove that the first write never committed.
                const status = error?.status;
                const ambiguous = writing && saved !== entry.saved && (status === 0 || status === 408 || status >= 500);
                if (ambiguous) entry.uncertain = true;
                if (current() && isWebOff(error)) turnOff();
                // Nothing was written: show the profile that is selected now,
                // so the notice below asks for a fresh tap as that one.
                if (current() && writing && profileChanged(error)) await actorCheck?.(true);
                failed = true;
                // saved_by_me establishes an account save only. False is also
                // the server default with saves disabled, so it cannot prove
                // a removal. Keep an unacknowledged Undo explicitly retryable.
                // The account owns the save. Switching the acting profile
                // blocks replaying a public write, but not confirming a PUT.
                const recoverable = () => current() && entry.preview === preview && enabled();
                if (ambiguous && saved && recoverable()) {
                    const read = entry.read = new AbortController();
                    try {
                        const card = await readReactionCard(api, post, read.signal);
                        if (card?.saved_by_me === true && recoverable()) {
                            failed = false;
                            const saves = card.counts?.saves;
                            if (Number.isSafeInteger(saves) && saves >= 0) confirmedCount = saves;
                        }
                    } catch (readError) {
                        if (current() && isWebOff(readError)) turnOff();
                    } finally {
                        entry.read = null;
                    }
                }
                // No private save was confirmed. Require a fresh tap instead
                // of offering a private retry under a newly active profile.
                notice = !writing && verifyActor && profile === null
                    ? (publicProfile() ? COPY.repostProfileChanged : COPY.repostFailed)
                    : reactionNotice(error);
                // A temporary write restriction says nothing about the lost
                // PUT. Preserve the explicit Undo even when showing a notice.
                retryRemoval = !saved && entry.uncertain && (status === 429 || readOnly(error));
                if (retryRemoval && status === 429) {
                    notice = RATE_LIMIT;
                    retryAt = Date.now() + (error.retryAfterSeconds || 0) * 1000;
                }
            }
            if (!current()) return;
            if (!failed) {
                entry.uncertain = false;
                entry.count = confirmedCount ?? count();
                if (entry.preview === preview) preview.count = entry.count;
                entry.saved = saved;
                onChange(id, entry.preview);
            }
            // Earlier failures can't roll back a more recent tap.
            if (entry.preview !== preview) return;
            pending.delete(id);
            const state = { saved: entry.saved, count: entry.count, failed: failed && (saved !== entry.saved || entry.uncertain === true) };
            if (state.failed && wrongProfile(profile)) {
                if (enabled()) state.notice = retryNotice(profile);
            } else if (state.failed && notice && !retryRemoval) state.notice = notice;
            else if (state.failed && enabled()) {
                const old = failure;
                state.retry = { saved, profile };
                // A fresh server card already at the requested value needs no
                // retry. Keep only weak references to the affected copies.
                const unconfirmed = saved === entry.saved ? new WeakSet(entry.copies) : null;
                if (notice) state.notice = notice;
                failure = { owner, id, request: state.retry, unconfirmed, retryAt };
                if (old) publish(old.id);
            }
            for (const copy of entry.copies) apply(copy, state);
            publish(id, state);
            return state.retry;
        });
        return entry.tail;
    }

    let showing = enabled();
    return {
        toggle, enabled, apply, retryFor,
        preview(id) {
            const entry = pending.get(id);
            return entry?.owner === api.userId() ? entry?.preview : undefined;
        },
        subscribe(listener) {
            listeners.add(listener);
            return () => listeners.delete(listener);
        },
        sync() {
            if (failure && (!enabled() || failure.owner !== api.userId() || wrongProfile(failure.request.profile))) {
                const { id, owner, request } = failure;
                failure = null;
                publish(id, undefined, enabled() && owner === api.userId() ? retryNotice(request.profile) : undefined);
            }
            if (showing === enabled()) return;
            showing = enabled();
            publish(null);
        },
        reset() {
            for (const entry of pending.values()) entry.read?.abort();
            pending.clear();
            failure = null;
        },
    };
}
