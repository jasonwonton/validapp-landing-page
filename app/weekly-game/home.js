// The game home, ported from iOS EasterEggGameView: artwork, title, Your best /
// This week, Play, then the leaderboard (leaderboard.js).
// Opening it never starts a round; Play does, and closing a round comes back
// here with the leaderboard refreshed. A game this browser can't host shows
// where to play it instead of Play.
import { mediaImageMarkup } from '../media-url.js';
import { userMessage } from '../user-message.js';
import { uiIcon } from '../ui-icons-more.js';
import { boardMarkup, scoreText } from './leaderboard.js';

const APP_STORE_URL = 'https://apps.apple.com/us/app/valid-compliment-classmates/id6755367062';
const isIOS = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
const artwork = url => { try { const u = new URL(url); return u.protocol === 'https:' && u.hostname === 'validappcdn.com' && u.pathname.startsWith('/games/art/') ? u.href : null; } catch (_) { return null; } };

// EasterEggGameArtwork, as far as the web has the art: the release artwork,
// the 67 cat, the Rose Flight rose, else a sparkle.
export function gameArtMarkup(release, size) {
    const art = artwork(release?.artwork_url || '');
    const attributes = `width="${size}" height="${size}"`;
    if (release?.game_id === 'rose-flight') return `<img class="weekly-game-art-image" src="/assets/weekly-game/rose.png" alt="" ${attributes} decoding="async">`;
    if (art) return mediaImageMarkup(art, { alt: '', className: 'weekly-game-art-image', loading: 'eager', attributes });
    if (release?.game_id === '67-challenge') return '<span class="weekly-game-art-text">67</span>';
    return `<span class="weekly-game-art-symbol">${uiIcon('sparkles')}</span>`;
}

// A closing home steps back through history; a new one must not push its
// entry until that step lands, or the late popstate would close it.
let historyStep = Promise.resolve();
function stepBack() {
    historyStep = new Promise(resolve => {
        const done = () => { window.removeEventListener('popstate', done); clearTimeout(timer); resolve(); };
        const timer = setTimeout(done, 600);
        window.addEventListener('popstate', done);
        history.back();
    });
}

const home = release => release?.home && typeof release.home === 'object' ? release.home : {};
const showsScore = release => home(release).score !== false;
const showsLeaderboard = release => home(release).leaderboard !== false && release?.score_validator !== 'unranked-v1';

/**
 * options: { api, playable(release) -> boolean, onPlay(release) -> Promise, onClose() }
 */
export function createGameHome({ api, playable, onPlay, onClose = () => {} }) {
    let dialog = null, release = null, abort = null, generation = 0, hadHistory = false, starting = false, board = null, opening = 0;
    const el = selector => dialog?.querySelector(selector);

    function close(fromHistory = false) {
        opening++;
        if (!dialog) return;
        generation++; abort?.abort();
        const old = dialog; dialog = null; old.close(); old.remove();
        window.removeEventListener('popstate', popstate); window.removeEventListener('pagehide', pagehide);
        if (!fromHistory && hadHistory && history.state?.weeklyGame) stepBack();
        hadHistory = false; onClose();
    }
    // A round's own entry sits above this one; going back to it keeps the home.
    const popstate = () => { if (!history.state?.weeklyGame) close(true); };
    const pagehide = () => close(true);

    function render() {
        if (!dialog) return;
        const canPlay = playable(release);
        el('[data-home-art]').innerHTML = gameArtMarkup(release, 80);
        el('[data-home-title]').textContent = release?.title || 'Game of the Week';
        const stats = el('[data-home-stats]');
        if (!showsScore(release)) stats.hidden = true;
        else if (release?.score_validator === 'unranked-v1') { stats.hidden = false; stats.innerHTML = '<p class="weekly-game-home-note">Just for fun this week · No scores or leaderboard</p>'; }
        else if (board) {
            stats.hidden = false;
            stats.innerHTML = `<div><strong></strong><small>Your best</small></div><div><strong>${board.me?.rank ? `#${board.me.rank}` : '—'}</strong><small>This week</small></div>`;
            stats.querySelector('strong').textContent = scoreText(board.score_text) ?? Number(board.personal_best || 0).toLocaleString('en-US');
        } else stats.hidden = true;
        const play = el('[data-play]');
        play.hidden = !canPlay;
        play.disabled = starting;
        play.textContent = starting ? 'Getting ready…' : 'Play';
        const appOnly = el('[data-app-only]');
        appOnly.hidden = canPlay;
        if (!canPlay) {
            appOnly.querySelector('p').textContent = isIOS()
                ? 'Play this week’s game in the Valid app. Scores there count for your leaderboard.'
                : 'This week’s game is only in the Valid iPhone app for now.';
            appOnly.querySelector('a').hidden = !isIOS();
        }
        const section = el('[data-home-leaderboard]');
        section.hidden = !showsLeaderboard(release);
        if (section.hidden) return;
        // A camera game played here is practice, so its board doesn't invite this player onto it.
        el('[data-ranking-list]').innerHTML = board ? boardMarkup(board, api.user?.id, { title: true, joins: !(canPlay && release.runtime === 'camera-v1') }) : '';
    }

    async function refresh() {
        if (!dialog || !release || !showsLeaderboard(release) && !showsScore(release)) { render(); return; }
        const current = ++generation;
        el('[data-home-error]').hidden = true;
        el('[data-home-loading]').hidden = Boolean(board);
        try {
            let result = await api.getWeeklyGameLeaderboard(release.id, { signal: abort.signal });
            if (current !== generation || !dialog) return;
            // The leaderboard needs its one-time discovery record; this never starts a run.
            if (result?.unlocked === false && api.unlockWeeklyGame) {
                await api.unlockWeeklyGame({ signal: abort.signal });
                if (current !== generation || !dialog) return;
                result = await api.getWeeklyGameLeaderboard(release.id, { signal: abort.signal });
                if (current !== generation || !dialog) return;
            }
            board = result || { entries: [] };
        } catch (error) {
            if (current !== generation || !dialog || error?.name === 'AbortError') return;
            el('[data-home-error]').hidden = false;
            el('[data-home-error] p').textContent = userMessage(error, 'Could not load the leaderboard.');
        } finally {
            if (current === generation && dialog) el('[data-home-loading]').hidden = true;
        }
        render();
    }

    async function play() {
        if (!dialog || starting || !playable(release)) return;
        starting = true; render();
        try { await onPlay(release); }
        catch (error) { if (dialog) { el('[data-home-error]').hidden = false; el('[data-home-error] p').textContent = userMessage(error, 'Could not open the game.'); } }
        finally { starting = false; render(); }
    }

    async function open(nextRelease) {
        close();
        const current = ++opening;
        await historyStep;
        if (current !== opening) return;
        release = nextRelease; board = null; abort = new AbortController();
        dialog = document.createElement('dialog');
        dialog.className = 'weekly-game-dialog weekly-game-home';
        dialog.setAttribute('aria-label', 'Game of the Week');
        dialog.innerHTML = `<header class="weekly-game-home-toolbar"><span></span><button type="button" data-done>Done</button></header>
        <div class="weekly-game-home-content">
            <div class="weekly-game-home-art" data-home-art></div>
            <h1 data-home-title></h1>
            <div class="weekly-game-home-stats" data-home-stats hidden></div>
            <button class="primary-button weekly-game-home-play" type="button" data-play>Play</button>
            <div class="weekly-game-home-app-only" data-app-only hidden><p></p><a class="primary-button" href="${APP_STORE_URL}" hidden>Open Valid in the App Store</a></div>
            <div class="weekly-game-home-error" data-home-error hidden><p></p><button type="button" data-home-retry>Retry leaderboard</button></div>
            <section class="weekly-game-home-leaderboard" data-home-leaderboard>
                <span class="weekly-game-home-loading" data-home-loading role="status" aria-label="Loading leaderboard"></span>
                <div data-ranking-list></div>
            </section>
        </div>`;
        document.body.append(dialog); dialog.showModal();
        history.pushState({ ...history.state, weeklyGame: true }, ''); hadHistory = true;
        el('[data-done]').onclick = () => close();
        dialog.addEventListener('cancel', event => { event.preventDefault(); close(); });
        el('[data-play]').onclick = () => void play();
        el('[data-home-retry]').onclick = () => void refresh();
        window.addEventListener('popstate', popstate); window.addEventListener('pagehide', pagehide);
        render();
        void refresh();
        el('[data-play]').focus({ preventScroll: true });
    }

    return { open, close, play, refresh, isOpen: () => Boolean(dialog) };
}
