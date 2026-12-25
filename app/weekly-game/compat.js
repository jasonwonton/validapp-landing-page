// Which weekly releases this web player can actually run. The Feed entry uses
// this before showing the game, and the players re-validate everything (rules,
// byte size and SHA-256 of the download) before playing.
import { WEB_PACKAGE } from './web-assets.js';
import { CAMERA_HOSTS } from './camera-hosts.js';
import { canLoad as canLoadGame } from '../race/load.js';

// Packages this website has its own copy of (hash-verified, unmodified).
export const MIRRORED_PACKAGES = new Set(['75eeb783b361dfbf063465a6b87aac862db76831d31aeab601488d2b2e8cfa46', 'efca11cd071ea4b3e94ad74a54e511973dce56bb92c819f88d12d05215da355c', ...Object.keys(CAMERA_HOSTS)]);
// Reviewed hand-package-v1 mechanics. The web player reimplements them and
// never runs package code, so an unknown script means an unsupported game.
export const SCRIPT_HASHES = new Set(['b05b1f7576b857ed281e12f89270844846475dc99cc0a0fead717adf5a457560']);
// Camera modes this player can host; sent as X-Easter-Egg-Camera-Modes. For a
// mode missing here the server substitutes its update notice.
export const CAMERA_MODES = ['hand-package-v1', 'hand-package-v2', 'hand-package-v4'];
// Files our server has named for this website (live-list.js): somebody has played each of them in a browser. A new
// one's script runs in a locked frame that takes any script, so nothing but our server may put a file here.
let named = new Set();
export const nameFiles = hashes => { named = new Set(hashes); };
export const isNamed = sha256 => named.has(sha256);
/** Modes whose own script runs in a sandbox host. */
export const isSandboxed = release => ['hand-package-v2', 'hand-package-v4'].includes(release?.camera_mode);
export const TRACKING_PROFILES = ['responsive', 'balanced', 'hands'];

// The web's own off switch, /config web_camera_games_enabled (missing means on; app.js reads it).
// Off, the web plays the two camera games it played before Challenges, in Chrome, and never
// fetches the hand model: 67 Challenge and Scuba, which follow the body's wrists.
const FIRST_CAMERA_GAMES = new Set(['75eeb783b361dfbf063465a6b87aac862db76831d31aeab601488d2b2e8cfa46', '07f697bf8d256739aea52c94aacc0aa6ed25bf1356321952194bfc82bd822ca2']);
let switchedOn = true;
export const setCameraGames = on => { switchedOn = on; };
export const cameraGamesOn = () => switchedOn;
const switchedOff = release => !switchedOn && (!FIRST_CAMERA_GAMES.has(release.bundle?.sha256)
    || release.camera_mode === 'hand-package-v4' || release.rules?.camera_tracking?.profile === 'hands');

const releaseShape = release => Boolean(release) && /^[a-f0-9]{64}$/.test(release.id || '') && release.renderer_version === 1;
const webTracking = rules => {
    const tracking = rules?.camera_tracking;
    return tracking === undefined || TRACKING_PROFILES.includes(tracking?.profile);
};

// The web hears loudness and pitch, but can't name a sound (a moo, a bark) yet. A game
// that also watches the face still plays without that; one that only listens can't.
// Air Circle's first file names some drawings with capital letters, which this player and
// the iPhone's both refuse: it stops at the first finished circle. The corrected file
// (12-24, another hash) plays; this one stays hidden wherever a release still points at it.
const BROKEN_PACKAGES = new Set(['e8aa864fd3f9c418177ae668fb78fea0272dc88627e3c12e081d921955064bc0']);
const needsNamedSounds = rules => Boolean(rules?.game?.listen?.length) && rules.game.face !== true;

export function webPlayable(release) {
    if (!releaseShape(release)) return false;
    if (release.runtime === 'camera-v1') {
        if (switchedOff(release)) return false;
        if (release.camera_mode === 'hand-package-v1') return release.score_validator === 'hand-motion-v1' && MIRRORED_PACKAGES.has(release.bundle?.sha256);
        // v2 and v4 scripts run in a sandbox host: a prebuilt one for our own copies,
        // and one that is handed the script for a file our server named.
        return isSandboxed(release) && release.score_validator === 'self-reported-v1'
            && Number.isInteger(release.max_score) && Boolean(CAMERA_HOSTS[release.bundle?.sha256] || isNamed(release.bundle?.sha256)) && webTracking(release.rules) && !needsNamedSounds(release.rules) && !BROKEN_PACKAGES.has(release.bundle.sha256);
    }
    if (release.runtime === 'web-v1') {
        if (release.game_id === 'rose-flight') return release.score_validator === 'rose-flight-endless-v1'
            && release.bundle?.sha256 === WEB_PACKAGE.sha256 && release.bundle?.byte_size === WEB_PACKAGE.byteSize;
        // Our other tap games run as they come, in a locked frame (race/), from a file this website can read. Not an
        // update notice, and not a game without a score: the screens here all show one.
        return Number.isInteger(release.max_score) && !release.update_notice_release_id && release.score_validator !== 'update-required-v1' && canLoadGame(release);
    }
    return false;
}

// 'play' when this player runs the release; 'app-only' for a real weekly game
// it can't run yet (the Feed still shows it, with a friendly iOS-app state and
// the leaderboard); null for nothing to show, including the server's generic
// update notice, which names no game.
export function weeklyGameEntry(release) {
    if (webPlayable(release)) return 'play';
    if (!releaseShape(release) || typeof release.title !== 'string' || !release.title.trim() || BROKEN_PACKAGES.has(release.bundle?.sha256)) return null;
    if (release.runtime === 'camera-v1') return 'app-only';
    if (release.runtime === 'web-v1' && release.score_validator !== 'update-required-v1' && release.game_id !== 'update-required') return 'app-only';
    return null;
}
