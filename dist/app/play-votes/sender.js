// Sends Play votes and keeps the ones that didn't go through
// (six7 ios Services/Play/PendingVoteSender.swift).
//
// A vote is saved, sent at once, and removed when the server has it or refuses
// it for good. Until then it is sent again, unchanged, each time the app opens,
// comes back to the front or gets its connection back (resume), for a day.
// The server knows a repeat by the body's client_request_id and answers it
// with the stored vote, so none counts twice. A Web Lock per vote keeps two
// tabs from sending the same one at once; it goes when its tab does.

import { alreadyRecorded, refusalFor, retryDelay } from "./rules.js";

// A browser database that never answers must not hold the card.
const STORAGE_WAIT_MS = 1000;
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * `post(userId, body)` makes the request; `scope()` is the signed-in account,
 * `{ userId, current() }`, or null; `settled(vote, outcome, options)` hears what
 * became of each vote while that account is still signed in.
 */
export function createVoteSender({ store, post, scope, settled, locks = globalThis.navigator?.locks, sleep = pause, now = Date.now, storageWaitMs = STORAGE_WAIT_MS }) {
    const sending = new Set();
    // Cast on this page: what it shows already counts them.
    const cast = new Map();
    let generation = 0;
    let sends = 0;

    // Once storage has hung, nothing here waits for it again.
    let stalled = false;
    const within = (work, fallback) => {
        const done = work.catch(() => fallback);
        if (stalled) return Promise.resolve(fallback);
        let timer;
        const hung = new Promise((resolve) => { timer = setTimeout(() => { stalled = true; resolve(fallback); }, storageWaitMs); });
        return Promise.race([done, hung]).finally(() => clearTimeout(timer));
    };

    /** Resolves to a release function, or null while another tab has the vote. */
    function claim(id, { wait }) {
        if (!locks) return Promise.resolve(() => {});
        return new Promise((resolve) => {
            locks.request(`valid-play-vote:${id}`, wait ? {} : { ifAvailable: true }, (lock) => {
                if (!lock) return void resolve(null);
                return new Promise((release) => resolve(release));
            }).catch(() => resolve(() => {}));
        });
    }

    async function submit(vote, alive) {
        for (let attempt = 1; ; attempt += 1) {
            // A resend would carry the next account's session.
            if (!alive()) return null;
            try {
                return { kind: "stored", result: await post(vote.userId, vote.body) };
            } catch (error) {
                if (alreadyRecorded(error)) return { kind: "already" };
                const refusal = refusalFor(error);
                if (refusal) return { kind: "refused", refusal, error };
                const delay = retryDelay(error, attempt);
                if (delay === null) return { kind: "failed", error };
                await sleep(delay);
            }
        }
    }

    async function deliver(vote, { release = null, ...options } = {}) {
        if (sending.has(vote.id) && !release) return;
        const account = scope();
        const mine = generation;
        const alive = () => mine === generation && account?.userId === vote.userId && account.current();
        sending.add(vote.id);
        const fresh = Boolean(release);
        try {
            // This page's own vote waits to hear how another tab's send ended.
            release ||= await claim(vote.id, { wait: cast.has(vote.id) });
            if (!release || !alive()) return;
            let outcome;
            // Gone from the device: another tab settled it, or it is a day old.
            if (!fresh && vote.saved && !await within(store.has(vote.id), true)) outcome = { kind: "elsewhere" };
            else {
                const turn = ++sends;
                outcome = await submit(vote, alive);
                if (outcome) outcome.latest = turn === sends;
            }
            if (!outcome || !alive()) return;
            if (outcome.kind !== "failed") {
                cast.delete(vote.id);
                // Before the lock goes, so no other tab finds it still there.
                if (vote.saved) await within(store.remove(vote.id, vote.userId), null);
                if (!alive()) return;
            }
            settled(vote, outcome, options);
        } finally {
            release?.();
            sending.delete(vote.id);
        }
    }

    return {
        /** Saves a vote about to be shown as cast: `vote.saved` says whether it is on the device. */
        async save(vote) {
            Object.assign(vote, { createdAt: now(), saved: false });
            cast.set(vote.id, vote);
            sending.add(vote.id);
            if (stalled) return;
            const mine = generation;
            const saving = (async () => {
                // Held from before the record exists, so no other tab sends it first.
                vote.release = await claim(vote.id, { wait: true });
                await store.put(vote);
                return true;
            })();
            const kept = await within(saving, false);
            vote.saved = kept && Boolean(vote.body.client_request_id) && mine === generation;
            // Written too late to count on: this page still sends it, once.
            if (!kept) saving.then(() => store.remove(vote.id, vote.userId)).catch(() => null).finally(() => vote.release?.());
        },
        /** Sends a vote `save` has just handled. */
        send(vote, options) {
            return deliver(vote, { ...options, release: vote.release || (() => {}) });
        },
        /** A vote its caller sent itself. */
        drop(vote) {
            cast.delete(vote.id);
            sending.delete(vote.id);
        },
        /** "Try again". */
        resend(vote, options) {
            cast.set(vote.id, vote);
            return deliver(vote, options);
        },
        /** Sends every vote of the account that is still waiting. */
        async resume() {
            const account = scope();
            if (!account) return;
            const records = await store.list(account.userId).catch(() => []);
            if (!account.current()) return;
            await Promise.all(records.map((record) => deliver(cast.get(record.id) || { ...record, saved: true }, { resumed: true })));
        },
        waiting: (userId) => within(store.list(userId), []),
        /** The ids of the votes going out now. */
        sending: () => new Set(sending),
        prune: () => store.list(null),
        /** The account left: nothing more is sent or reported. What is saved stays for app.js to keep or delete. */
        forget() {
            generation += 1;
            for (const vote of cast.values()) vote.release?.();
            cast.clear();
            sending.clear();
            store.close();
        },
    };
}
