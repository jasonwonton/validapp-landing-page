// Fetches the camera reader (about 9 MB, once) into the browser's own cache before it is
// needed, so a game starts soon after the tap. Before a tap it is a guess, so it stays out
// of the way: never with data saver on, on a slow line, or while the page is still loading.
import { downloadPackage } from './package.js';
import { BODY_MODEL, FACE_MODEL, HAND_MODEL, PROGRAM, READER } from './reader-files.js';
import { TRACKER_URL } from './tracker-asset.js';
import { watching } from './tracker.js';

const SEEN_MS = 1500, JUDGE_MS = 3000, LEAST_BYTES = 1500000;
const loads = new Map();

/** What a game's reader needs, the biggest first: it is what shows a slow line. */
export const readerFiles = ({ hands, face }) => !hands && !face ? [] : [
    hands === 'centers' && HAND_MODEL, hands === 'wrists' && BODY_MODEL, face && FACE_MODEL, ...PROGRAM,
].filter(Boolean).map(file => READER + file).concat(TRACKER_URL);

export function slowLine(line = navigator.connection) {
    return Boolean(line && (line.saveData || line.type === 'cellular' || (line.effectiveType && line.effectiveType !== '4g') || (line.downlink && line.downlink < 5)));
}

/** One file into the cache. A guess gives up when the line turns out slow. */
function get(url, guess) {
    if (loads.has(url)) return loads.get(url);
    const abort = new AbortController(), started = performance.now();
    const load = (async () => {
        const response = await fetch(url, { signal: abort.signal, credentials: 'same-origin', ...(guess ? { priority: 'low' } : {}) });
        if (!response.ok) throw new Error(url);
        const reader = response.body.getReader();
        for (let size = 0, judged = !guess; ;) {
            const { done, value } = await reader.read(); if (done) return;
            size += value.length;
            if (!judged && performance.now() - started > JUDGE_MS) { judged = true; if (size < LEAST_BYTES) { abort.abort(); throw new Error('slow'); } }
        }
    })();
    loads.set(url, load); load.catch(() => loads.delete(url));
    return load;
}

/** The reader for one game, all at once: the player is on their way in. Never fails; the reader loads itself if this can't. */
export const loadReader = asks => Promise.allSettled(readerFiles(asks).map(url => get(url, false)));

/** Waits for what is already coming, so no file is fetched twice at once. */
export const readerOnItsWay = asks => Promise.allSettled(readerFiles(asks).map(url => loads.get(url)));

const quiet = () => new Promise(resolve => {
    const idle = () => (window.requestIdleCallback ? requestIdleCallback(resolve, { timeout: 3000 }) : setTimeout(resolve, 500));
    if (document.readyState === 'complete') idle(); else window.addEventListener('load', idle, { once: true });
});

/** A guess at what the player taps next: the reader these games need, one file at a time, then the first few games. */
export async function loadAhead(releases) {
    if (slowLine()) return;
    await quiet();
    try {
        for (const url of new Set(releases.flatMap(release => readerFiles(watching(release))))) await get(url, true);
        for (const release of releases.slice(0, 4)) await downloadPackage(release);
    } catch (_) { /* The tap loads whatever is missing. */ }
}

const watched = new WeakSet();
/** Loads ahead once `element` has stayed on screen a moment. `pick` says which games, then. */
export function whenSeen(element, pick) {
    if (!element || watched.has(element) || !window.IntersectionObserver) return;
    watched.add(element);
    let timer;
    const observer = new IntersectionObserver(entries => {
        clearTimeout(timer);
        if (entries.at(-1).isIntersecting) timer = setTimeout(() => {
            const releases = document.hidden ? [] : pick();
            if (releases.length) { observer.disconnect(); void loadAhead(releases); }
        }, SEEN_MS);
    }, { threshold: .6 });
    observer.observe(element);
}
