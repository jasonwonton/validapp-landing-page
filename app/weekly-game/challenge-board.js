// A challenge's leaderboard on its own screen, after iOS GameBoardScreen: ✕, this week's board and Play. Opened beside
// Start and from the best score after a round. The website only reads it. A round played here is never sent, because
// our server can't check one a browser reports, so nothing on this screen may promise the player a place.
import { bests } from './bests.js';
import { boardMarkup } from './leaderboard.js';
import { uiIcon } from '../ui-icons-more.js';

/** Under a round's score and on the board. The weekly game has its own words. */
export const NOT_COUNTED = 'Only iPhone app scores go on the leaderboard.';

/** Covers `parent` until `close` runs. `leave` asks the player to close it (the phone's Back does the same), `play` plays. */
export function openChallengeBoard({ api, game, title, board, parent, leave, play }) {
    const dialog = document.createElement('dialog'), asking = new AbortController(), best = Number(bests()[game]) || 0;
    dialog.className = 'weekly-game-dialog weekly-game-home challenge-board'; dialog.setAttribute('aria-labelledby', 'challenge-board-title');
    dialog.innerHTML = `<header><button type="button" data-board-close aria-label="Close">${uiIcon('close')}</button><h1 id="challenge-board-title"></h1><span></span></header>
        <div class="challenge-board-list" data-board-list aria-live="polite"></div>
        <footer><p data-board-best></p><p>${NOT_COUNTED}</p><button type="button" class="weekly-game-primary" data-board-play>Play</button></footer>`;
    const el = selector => dialog.querySelector(selector), list = el('[data-board-list]');
    el('h1').textContent = title;
    el('[data-board-best]').textContent = best ? `Your best ${best.toLocaleString('en-US')}` : ''; el('[data-board-best]').hidden = !best;
    async function read() {
        list.innerHTML = '<span class="weekly-game-home-loading" role="status" aria-label="Loading leaderboard"></span>';
        try {
            const answer = await api.getWeeklyGameLeaderboard(`challenge-${game}-v${board}`, { full: true, signal: asking.signal });
            list.innerHTML = boardMarkup(answer, api.user?.id, { joins: false });
        } catch {
            if (asking.signal.aborted) return;
            list.innerHTML = '<div class="challenge-board-error"><p>Couldn’t load scores. Please retry.</p><button type="button">Retry leaderboard</button></div>';
            list.querySelector('button').onclick = read;
        }
    }
    el('[data-board-close]').onclick = leave; el('[data-board-play]').onclick = play;
    dialog.addEventListener('cancel', event => { event.preventDefault(); leave(); });
    parent.append(dialog); dialog.showModal(); void read();
    return { close() { asking.abort(); dialog.close(); dialog.remove(); } };
}
