// A player's best in each challenge, kept on this device only, as in the app.
const KEY = 'valid.challenge-bests';

export function bests() {
    try { const kept = JSON.parse(localStorage.getItem(KEY)); return kept && typeof kept === 'object' ? kept : {}; } catch (_) { return {}; }
}

/** Keeps this score if it's the best yet, and returns the best. */
export function keepBest(gameId, score) {
    const kept = bests(), best = Math.max(score, Number(kept[gameId]) || 0);
    try { localStorage.setItem(KEY, JSON.stringify({ ...kept, [gameId]: best })); } catch (_) { /* Private browsing. */ }
    return best;
}
