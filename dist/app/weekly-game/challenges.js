// Challenges in the camera, after iOS CameraChallengeGrid: two moving pictures across,
// each with its dare, what it uses, and your best. A tap opens it on the camera.
import { challengeList } from './live-list.js';
import { webPlayable } from './compat.js';
import { bests } from './bests.js';
import { uiIcon } from '../ui-icons-more.js';

const cssURL = new URL('./styles.css', import.meta.url).href;
const USES = { voice: ['mic-filled', 'Uses your voice'], face: ['smile', 'Uses your face'], hands: ['hand-filled', 'Uses your hands'] };

export { loadChallenges } from './live-list.js';
export const playableChallenges = () => challengeList().filter(({ release }) => webPlayable(release));

/** Moves the pictures on screen, one frame of their sheet at a time. */
function moving(grid) {
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return () => {};
    const seen = new Set(), watch = new IntersectionObserver(entries => entries.forEach(({ target, isIntersecting }) => (isIntersecting ? seen.add(target) : seen.delete(target))));
    grid.querySelectorAll('img').forEach(img => watch.observe(img));
    const started = performance.now(), timer = setInterval(() => {
        if (document.hidden || grid.closest('dialog').dataset.covered !== undefined) return;
        for (const img of seen) {
            const { columns, rows, frames, fps } = img.sheet, frame = Math.floor((performance.now() - started) / 1000 * fps) % frames;
            img.style.transform = `translate(${-(frame % columns) * 100 / columns}%, ${-Math.floor(frame / columns) * 100 / rows}%)`;
        }
    }, 100);
    return () => { clearInterval(timer); watch.disconnect(); };
}

/**
 * The sheet of challenges. `onClose` runs once it's gone and the camera is free again; `onVideo`
 * takes a finished video instead ({ file, durationMs, poster, game }), and the sheet goes with it.
 * `boards` reads the leaderboards; without it there are none.
 */
export function openChallenges({ onClose = () => {}, onVideo = null, boards = null } = {}) {
    if (!document.querySelector('link[data-weekly-game-css]')) { const link = document.createElement('link'); link.rel = 'stylesheet'; link.href = cssURL; link.dataset.weeklyGameCss = ''; document.head.append(link); }
    const dialog = document.createElement('dialog'), grid = document.createElement('div');
    dialog.className = 'weekly-game-dialog weekly-game-home weekly-game-challenges'; dialog.setAttribute('aria-labelledby', 'weekly-game-challenges-title');
    dialog.innerHTML = '<div class="weekly-game-home-toolbar"><button type="button" data-close>Close</button><h1 id="weekly-game-challenges-title">Challenges</h1><span aria-hidden="true"></span></div>';
    grid.className = 'weekly-game-challenge-grid'; dialog.append(grid);
    let player = null, stop = () => {}, open = true;
    for (const { title, dare, uses, sheet, board, release } of playableChallenges()) {
        const tile = document.createElement('button'), words = document.createElement('span'), best = document.createElement('small');
        tile.type = 'button'; tile.className = 'weekly-game-challenge'; tile.dataset.challenge = release.game_id;
        if (sheet) {
            const img = new Image(); img.sheet = sheet; img.alt = ''; img.decoding = 'async'; img.loading = 'lazy'; img.referrerPolicy = 'no-referrer';
            img.onerror = () => img.remove(); img.style.width = `${sheet.columns * 100}%`; img.style.height = `${sheet.rows * 100}%`; img.src = sheet.url; tile.append(img);
        }
        if (uses) { const mark = document.createElement('span'); mark.className = 'weekly-game-challenge-uses'; mark.setAttribute('role', 'img'); mark.setAttribute('aria-label', USES[uses][1]); mark.innerHTML = uiIcon(USES[uses][0]); tile.append(mark); }
        words.className = 'weekly-game-challenge-words'; words.textContent = dare || title; words.append(best); tile.append(words);
        tile.onclick = async () => {
            if (player) return;
            player = {}; dialog.dataset.covered = '';
            const part = await import('./camera.js').catch(() => null);
            if (!open) return;
            // The next tap tries again.
            if (!part) { player = null; delete dialog.dataset.covered; return; }
            player = part.createCameraWeeklyGame({ boards, onVideo: onVideo && (video => { close(() => onVideo(video)); }), onClose: () => { player = null; delete dialog.dataset.covered; showBests(); } });
            await player.open({ release, board, challenge: true });
        };
        grid.append(tile);
    }
    function showBests() {
        const kept = bests();
        grid.querySelectorAll('[data-challenge]').forEach(tile => { const best = Number(kept[tile.dataset.challenge]) || 0, line = tile.querySelector('small'); line.textContent = best ? `Best ${best.toLocaleString('en-US')}` : ''; line.hidden = !best; });
    }
    function close(then = onClose) {
        if (!open) return;
        open = false; stop(); player?.close?.(); window.removeEventListener('pagehide', gone);
        dialog.close(); dialog.remove(); then();
    }
    const gone = () => close();
    dialog.querySelector('[data-close]').onclick = gone;
    dialog.addEventListener('cancel', event => { event.preventDefault(); close(); });
    // Signing out closes every open dialog itself.
    dialog.addEventListener('close', gone);
    window.addEventListener('pagehide', gone);
    document.body.append(dialog); showBests(); dialog.showModal(); stop = moving(grid);
    // The first few rows, which between them watch hands and faces.
    void import('./seen.js').then(({ whenSeen }) => whenSeen(grid.firstElementChild, () => playableChallenges().slice(0, 8).map(c => c.release))).catch(() => {});
    return { close: gone };
}
