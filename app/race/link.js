// A race's link, https://validapp.lol/race/<id>, opened in the app (RaceInviteScreen): the game opens straight
// in that race. An aqua screen stands there while it looks, or says the race is over.
import { ensureRaceStyles } from './styles.js';

/**
 * @param {object} options
 * @param {(fresh: boolean) => Promise<object|null>} options.find the race game's release, if this account has it now
 * @param {(release: object) => Promise<void>} options.play
 * @param {() => boolean} options.current still the same account, and nobody has gone elsewhere
 */
export async function openRace({ find, play, current }) {
    const known = await find(false);
    if (known) { await play(known); return; }
    await ensureRaceStyles();
    if (!current()) return;
    const dialog = document.createElement('dialog');
    dialog.className = 'weekly-game-dialog race-invite';
    dialog.setAttribute('aria-label', 'Race');
    dialog.innerHTML = `<p role="status"><span class="race-spinner"></span></p><button class="primary-button" type="button">Close</button>`;
    dialog.querySelector('button').onclick = () => dialog.close();
    dialog.addEventListener('close', () => dialog.remove(), { once: true });
    document.body.append(dialog); dialog.showModal();
    const release = await find(true).catch(() => null);
    if (!dialog.open) return;
    if (!current()) { dialog.close(); return; }
    if (release) { await play(release); dialog.close(); }
    else dialog.querySelector('p').textContent = 'This race is over';
}
