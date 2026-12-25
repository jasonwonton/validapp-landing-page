// The game's file, as EasterEggWebPackage checks it: exactly the bytes our server named, or nothing.
import { COPIES } from './files.js';

const MOST = 16_000_000;
const ASSET = /^data:(image\/(png|jpeg|webp|gif)|audio\/(mp4|mpeg|wav|ogg)|font\/ttf);base64,/;

const FILES = 'https://validappcdn.com/games/';
const reached = new Set();
/** A game's id, as our server takes it. */
export const GAME_ID = /^[a-z0-9][a-z0-9-]{0,59}$/;
// Only our own publishing script writes a file here, under the game's id and its fingerprint. A challenge from
// another maker has a folder of its own and an id that says so.
const ours = ({ game_id: id, bundle }) => GAME_ID.test(id || '') && !id.startsWith('studio-') && bundle?.url === `${FILES}${id}-${bundle.sha256}.six7game.json`;

/** Whether this website can play this release's file: it has a copy, or our file server lets a page read it. */
export const canLoad = ({ bundle }) => COPIES.includes(bundle?.sha256) || reached.has(bundle?.sha256);
/**
 * Asks our file server about a file this website has no copy of. Until it sends `Access-Control-Allow-Origin`
 * for games no page may read one, and the game says it's in the iPhone app. From then on a new version, or a
 * new game of ours, plays without a website release.
 */
export async function reach(release) {
    if (canLoad(release) || !ours(release)) return;
    const { url, sha256 } = release.bundle;
    try { if ((await fetch(url, { method: 'HEAD', credentials: 'omit', redirect: 'error', signal: AbortSignal.timeout(2500) })).ok) reached.add(sha256); }
    catch { /* Not from here. */ }
}

/**
 * @param {{ game_id: string, bundle: { url: string, sha256: string, byte_size: number } }} release from our server
 * @param {{ signal?: AbortSignal, progress?: (part: number) => void }} [options]
 */
export async function loadGame(release, { signal, progress = () => {} } = {}) {
    const { url, sha256, byte_size: size } = release.bundle || {};
    if (!/^[a-f0-9]{64}$/.test(sha256 || '') || !Number.isInteger(size) || size < 1 || size > MOST) throw Error('bundle');
    if (!canLoad(release)) throw Error('bundle');
    // Our own copy loads like every other file of ours: a private preview address answers only with its cookie.
    const copy = COPIES.includes(sha256);
    const response = await fetch(copy ? `/assets/weekly-game/packages/${sha256}.six7game.json` : url, { signal, credentials: copy ? 'same-origin' : 'omit', redirect: 'error', cache: 'force-cache' });
    if (!response.ok) throw Error('download');
    const bytes = new Uint8Array(size), reader = response.body.getReader();
    let at = 0;
    try {
        for (;;) {
            const { done, value } = await reader.read();
            if (done) break;
            if (at + value.length > size) throw Error('size');
            bytes.set(value, at); at += value.length; progress(at / size);
        }
    } finally { await reader.cancel().catch(() => {}); }
    const digest = [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))].map(value => value.toString(16).padStart(2, '0')).join('');
    if (at !== size || digest !== sha256) throw Error('file');
    const { format, script, style, assets } = JSON.parse(new TextDecoder().decode(bytes));
    if (format !== 1 || typeof script !== 'string' || !script || typeof style !== 'string' || style.length > 65_536
        || !assets || Object.keys(assets).length > 128 || !Object.values(assets).every(value => ASSET.test(value))) throw Error('format');
    return { script, style, assets };
}
