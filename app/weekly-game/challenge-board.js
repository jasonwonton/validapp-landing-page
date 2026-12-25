// A challenge's leaderboard on its own screen, after iOS GameBoardScreen: ✕, this week's board and Play. Opened beside
// Start and from the player's place after a round. A score still waiting to be sent goes first.
import { boardMarkup } from './leaderboard.js';
import { uiIcon } from '../ui-icons-more.js';

/** Covers `parent` until `close` runs. `round`: what sends and reads (score-outbox.js). `shown`: the board as last read, which
 *  stays up while it's read again, and after a failure. `onRead` gets the new one. `leave` asks the player to close this
 *  (the phone's Back does the same), `play` plays. */
export function openChallengeBoard({ round, user, title, shown = null, onRead = () => {}, parent, leave, play }) {
    const dialog = document.createElement('dialog'), asking = new AbortController();
    dialog.className = 'weekly-game-dialog weekly-game-home challenge-board'; dialog.setAttribute('aria-labelledby', 'challenge-board-title');
    dialog.innerHTML = `<header><button type="button" data-board-close aria-label="Close">${uiIcon('close')}</button><h1 id="challenge-board-title"></h1><span></span></header>
        <div class="challenge-board-list" data-board-list aria-live="polite"></div>
        <footer><p data-board-best hidden></p><button type="button" class="weekly-game-primary" data-board-play>Play</button></footer>`;
    const el = selector => dialog.querySelector(selector), list = el('[data-board-list]');
    el('h1').textContent = title;
    function draw(answer) {
        // `counts: false`: scores from the website are switched off, so nothing here offers a place.
        list.innerHTML = boardMarkup(answer, user, { joins: answer.counts !== false });
        const best = answer.entries?.length ? Number(answer.personal_best) || 0 : 0;
        el('[data-board-best]').textContent = best > 0 ? `Your best ${best}` : ''; el('[data-board-best]').hidden = !(best > 0);
    }
    async function read() {
        if (!shown) list.innerHTML = '<span class="weekly-game-home-loading" role="status" aria-label="Loading leaderboard"></span>';
        try {
            const answer = await round.read({ full: true, signal: asking.signal });
            if (asking.signal.aborted) return;
            draw(shown = answer); onRead(answer);
        } catch {
            if (asking.signal.aborted || shown) return;
            list.innerHTML = '<div class="challenge-board-error"><p>Couldn’t load scores. Please retry.</p><button type="button">Retry leaderboard</button></div>';
            list.querySelector('button').onclick = read;
        }
    }
    el('[data-board-close]').onclick = leave; el('[data-board-play]').onclick = play;
    dialog.addEventListener('cancel', event => { event.preventDefault(); leave(); });
    if (shown) draw(shown);
    parent.append(dialog); dialog.showModal(); void read();
    return { close() { asking.abort(); dialog.close(); dialog.remove(); } };
}
