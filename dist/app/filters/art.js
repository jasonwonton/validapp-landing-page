// A made filter's own drawing, fetched once and kept decoded. Real ones sit in
// private storage behind links that last 15 minutes, so the same drawing comes
// back under a new address: it is kept by its place, not its whole link.
const KEPT = 4, LARGEST = 12 * 1024 * 1024;
const kept = new Map();
const placeOf = (url) => url.startsWith("demo:") ? url : new URL(url, location.origin).href.split("?")[0];

/** The drawing at `url` as something a canvas can draw, or null when it can't be had. */
export async function loadArt(url, { signal } = {}) {
    if (!url) return null;
    const place = placeOf(url);
    if (kept.has(place)) { const art = kept.get(place); kept.delete(place); kept.set(place, art); return art; }
    const art = await (url.startsWith("demo:") ? paint(url.slice(5)) : read(url, signal)).catch(() => null);
    if (!art || signal?.aborted) return null;
    kept.set(place, art);
    for (const old of kept.keys()) { if (kept.size <= KEPT) break; kept.delete(old); }
    return art;
}

/**
 * Reading its pixels needs the storage's leave (its rule for our site's
 * address), so this asks for it openly; `reload`, because the same file may be
 * in the browser's store from an <img>, without that leave.
 */
async function read(url, signal) {
    const response = await fetch(url, { mode: "cors", credentials: "omit", referrerPolicy: "no-referrer", cache: "reload", signal });
    if (!response.ok || Number(response.headers.get("content-length")) > LARGEST) return null;
    const blob = await response.blob();
    return blob.size && blob.size <= LARGEST ? createImageBitmap(blob) : null;
}
const paint = async (name) => (await import("./demo-art.js")).demoArt(name);
