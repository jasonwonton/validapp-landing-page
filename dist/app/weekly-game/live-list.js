// Which challenges the website plays, and in what order. Our server's list (six7 app/services/web_challenges.py) holds
// only files somebody has played in a browser, so a new or changed game needs no website release. Until it answers,
// or when it has none, the list this website came with stays.
import { CHALLENGES } from './challenges-list.js';
import { cameraGamesOn, nameFiles } from './compat.js';
import { validateRelease } from './package.js';

const FRESH_MS = 300_000, AGAIN_MS = 60_000, WAIT_MS = 1500, FILES = 'https://validappcdn.com/games/challenges/';
const words = (value, most) => typeof value === 'string' && value.trim() && value.length <= most;
const whole = (value, most) => Number.isInteger(value) && value >= 1 && value <= most;
let live = null, asked = -Infinity, asking = null;

export const challengeList = () => live || CHALLENGES;

/** One game as our server lists it, or null for one this player shouldn't show. */
function usable(entry) {
    try {
        const { title, dare, uses, sheet, board = 1, release } = entry, { game_id: id, bundle } = validateRelease(release);
        if (!words(title, 60) || !/^[a-z0-9][a-z0-9-]{0,59}$/.test(id) || id.startsWith('studio-')
            || !/^[a-f0-9]{64}$/.test(bundle.sha256) || bundle.url !== `${FILES}${id}-${bundle.sha256}.six7game.json`) return null;
        const picture = sheet && typeof sheet.url === 'string' && sheet.url.startsWith(FILES) && whole(sheet.columns, 40) && whole(sheet.rows, 40)
            && whole(sheet.frames, sheet.columns * sheet.rows) && whole(sheet.fps, 60);
        return { title, dare: words(dare, 60) ? dare : title, uses: ['voice', 'face', 'hands'].includes(uses) ? uses : null, sheet: picture ? sheet : null, board: whole(board, 999) ? board : 1, release };
    } catch { return null; }
}

/** Asks our server, at most every five minutes. Never fails, and never holds a screen up for long. */
export function loadChallenges(api) {
    if (!cameraGamesOn() || typeof api?.getWebChallenges !== 'function') return Promise.resolve();
    if (!asking && Date.now() - asked >= FRESH_MS) {
        asked = Date.now();
        asking = (async () => {
            try {
                const { games } = await api.getWebChallenges({ signal: AbortSignal.timeout(10_000) }), list = games.map(usable).filter(Boolean);
                nameFiles(list.map(({ release }) => release.bundle.sha256));
                live = list.length ? list : null;
            } catch { asked -= FRESH_MS - AGAIN_MS; }
            asking = null;
        })();
    }
    return asking ? Promise.race([asking, new Promise(done => setTimeout(done, WAIT_MS))]) : Promise.resolve();
}
