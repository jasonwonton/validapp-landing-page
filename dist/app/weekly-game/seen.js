// Notices when a row of games has been on screen a moment. Small on purpose: the Feed loads it for
// everyone, so the reader's own code (ahead.js) comes only once there is something to load ahead.
const SEEN_MS = 1500, watched = new WeakSet();

/** Loads ahead once `element` has stayed on screen a moment. `pick` says which games, then. */
export function whenSeen(element, pick) {
    if (!element || watched.has(element) || !window.IntersectionObserver) return;
    watched.add(element);
    let timer;
    const observer = new IntersectionObserver(entries => {
        clearTimeout(timer);
        if (entries.at(-1).isIntersecting) timer = setTimeout(() => {
            const releases = document.hidden ? [] : pick();
            if (releases.length) { observer.disconnect(); void import('./ahead.js').then(({ loadAhead }) => loadAhead(releases)).catch(() => {}); }
        }, SEEN_MS);
    }, { threshold: .6 });
    observer.observe(element);
}
