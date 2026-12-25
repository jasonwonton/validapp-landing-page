// A challenge's score on its leaderboard, after iOS CameraGameRoundModel and CameraScoreOutbox. The round starts on our
// server as Start is tapped, and only then can its score go on the leaderboard; without that it is this device's best
// alone. A finished round's score is kept here, for the account that played it, until the server has it or an hour is over.
const HOUR = 3_600_000, MOST = 10, KEY = 'valid:challenge-scores.';
const WORDS = {
    pending: 'Your last score is saved on this phone. Reconnect and retry before playing again.',
    expired: 'Your earlier score could no longer be submitted. You can start a new round.',
    account: 'Sign back into the account that played this round to save its score.',
};
/** `message` is for the player. */
class Unsaved extends Error { constructor(kind) { super(WORDS[kind]); this.kind = kind; } }

/** Kept in memory where the browser keeps nothing (private browsing, a full disk). */
const memory = new Map(), sending = new Map();
const fresh = entry => entry && typeof entry.run === 'string' && Date.now() - entry.at <= HOUR;
function waiting(owner) {
    try { const kept = memory.get(owner) ?? JSON.parse(localStorage.getItem(KEY + owner)); return Array.isArray(kept) ? kept.filter(fresh) : []; } catch (_) { return []; }
}
function write(owner, entries) {
    memory.delete(owner);
    try { if (entries.length) localStorage.setItem(KEY + owner, JSON.stringify(entries)); else localStorage.removeItem(KEY + owner); }
    catch (_) { if (entries.length) memory.set(owner, entries); }
}
const drop = (owner, run) => write(owner, waiting(owner).filter(entry => entry.run !== run));

/** One send for a round however often it's asked for. */
function send(api, owner, { run, board, evidence }) {
    if (String(api.user?.id || '') !== owner) return Promise.reject(new Unsaved('account'));
    if (!sending.has(run)) sending.set(run, api.finishWeeklyGameRun(board, run, evidence).then(() => drop(owner, run), error => {
        // The server says no to a round that is too old, or to a score this game can't give. Asking again won't change it.
        if (error?.status !== 400 && error?.status !== 404) throw new Unsaved('pending');
        drop(owner, run); throw new Unsaved('expired');
    }).finally(() => sending.delete(run)));
    return sending.get(run);
}

/** One challenge's rounds on `board`, its leaderboard's id. */
export function createBoardRound({ api, board, wait = seconds => new Promise(done => setTimeout(done, seconds * 1000)) }) {
    const owner = String(api.user?.id || '');
    let starting = null, run = null;
    async function flush() { for (const entry of waiting(owner)) if (entry.board === board) await send(api, owner, entry); }
    const read = options => api.getWeeklyGameLeaderboard(board, options);
    return {
        /** Start was tapped. Asked again for a few seconds, which the countdown and the reaction leave room for; the
         *  round goes on without an answer. */
        async start() {
            const mine = starting = {}; run = null;
            if (!owner) return;
            await flush().catch(() => {}); // Before this round: the server takes them in order.
            for (let tries = 0; tries < 3 && mine === starting; tries++) {
                if (tries) await wait(tries);
                if (mine !== starting) return;
                try { const { run_id: id } = await api.startWeeklyGameRun(board); if (mine === starting) run = id; return; }
                catch (error) { if (error?.status === 400) return; } // No such leaderboard, or switched off.
            }
        },
        /** The round is over: puts its score on the leaderboard and reads that. Null when the score stays this device's
         *  best: the server didn't start the round, or no longer takes it. Throws what to tell the player when it can't
         *  be sent now; the same call tries again. */
        async save(evidence) {
            starting = null; // Still unanswered at the end of the round: as good as no connection.
            if (!run) return null;
            if (waiting(owner).some(entry => entry.board === board && entry.run !== run)) await flush().catch(() => {});
            let kept = waiting(owner), entry = kept.find(one => one.run === run);
            if (!entry) {
                if (kept.length >= MOST || kept.some(one => one.board === board)) throw new Unsaved('pending');
                write(owner, [...kept, entry = { run, board, at: Date.now(), evidence }]);
            }
            try { await send(api, owner, entry); } catch (error) { if (error.kind !== 'expired') throw error; run = null; return null; }
            return read().catch(() => null);
        },
        /** The leaderboard, with a score still waiting for it sent first. */
        async read(options) { if (owner) await flush().catch(() => {}); return read(options); },
    };
}

/** This player's place at their school this week; null without one. `near`: the classmates around them (iOS placeAtSchool). */
export function placeAtSchool(answer, user) {
    if (!Array.isArray(answer?.near)) return answer?.me?.rank ?? null;
    return answer.near.find(entry => String(entry.user_id) === String(user))?.rank ?? null;
}

/** Up to three of `near`, this player in the middle where they can be. */
export function neighbors(answer, user) {
    const near = Array.isArray(answer?.near) ? answer.near : [], own = near.findIndex(entry => String(entry.user_id) === String(user));
    if (own < 0) return [];
    const first = Math.max(0, Math.min(own - 1, near.length - 3));
    return near.slice(first, first + 3);
}
