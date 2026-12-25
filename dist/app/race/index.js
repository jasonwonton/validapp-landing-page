// The race game's screen (EasterEggWebGameView with GameEndingBar): the game in its locked frame, and under a
// finished round the score beside three share circles, one big button in the game's own words, and the quiet ones.
import { userMessage } from '../user-message.js';
import { uiIcon } from '../ui-icons-more.js';
import { gameArtMarkup } from '../weekly-game/home.js';
import { scoreText } from '../weekly-game/leaderboard.js';
import { shareResultFile, snapchatGlyph } from '../weekly-game/share.js';
import { LEADERBOARD, UUID, createBridge, readEnding } from './bridge.js';
import { HOST } from './files.js';
import { GAME_ID, loadGame } from './load.js';
import { smallPhoto } from './photo.js';
import { ensureRaceStyles } from './styles.js';

// A browser opens its share sheet only for five seconds after a tap.
const BRIDGE = 'valid-race', STARTS = 15_000, CARD = 8000;
// The most a game may say at once: its evidence, or an `ending` with three faces of 60 KB (EasterEggWebGameController).
const MOST = 128_000, MOST_LIVE = 200_000, MOST_CARD = 12_000_000;
const COPY = {
    loading: 'Loading this week’s game…', starting: 'Starting game…',
    download: 'Couldn’t download this game. Check your connection and retry.', slow: 'This game didn’t finish loading. Please retry.',
    stopped: 'The game stopped unexpectedly. Please retry.', round: 'Couldn’t start a new round. Please retry.',
    save: 'Couldn’t save your score. Check your connection and retry.', saving: 'Saving score…', unsaved: 'Score not saved yet',
    chats: 'Couldn’t load chats. Try again', card: 'Something went wrong. Please try again.',
};
const PLAY_AGAIN = { text: 'Play again', faces: [], does: 'again', quiet: [LEADERBOARD] };
const SITE = 'https://validapp.lol';
/** `game`: whose race it is. Late Bell's links came first and name none. */
export const raceLink = (id, game) => `${SITE}/race/${id}${game === 'late-bell' ? '' : `?game=${game}`}`;

const accepts = (run, release) => run?.release_id === release.id && run.version === release.renderer_version
    && Number.isInteger(run.seed) && run.seed >= 0 && run.seed <= 0xffffffff && /^[a-f0-9-]{36}$/i.test(run.run_id || '');

/**
 * @param {object} options
 * @param {object} options.api ValidAPI
 * @param {() => string|null|undefined} options.getProfilePhoto
 * @param {() => string|null|undefined} options.getUsername the player's own, for their picture
 * @param {() => object} options.getConfig /config
 * @param {{ id: string, room?: string }} [options.race] the race its link was for, and the chat it was in
 * @param {() => void} [options.onClose]
 */
export function createRaceGame({ api, getProfilePhoto = () => null, getUsername = () => null, getConfig = () => null, race = null, onClose = () => {} }) {
    let dialog, frame, bridge, abort, game, release, run, token, session, timer, evidence, hadHistory = false, invite, then, haptics = {}, cards = new Map(), picture, drawnFaces;
    // Each round and each frame starts from this.
    const FRESH = { loaded: false, completed: false, score: null, shown: '', saving: false, racing: false, sharing: null, error: '', note: '', ending: null };
    let is = { ...FRESH, progress: 0, restarting: '' };
    const $ = (selector) => dialog.querySelector(selector);
    const set = (change) => { Object.assign(is, change); render(); };
    const send = (action, what) => frame?.contentWindow?.postMessage({ bridge: BRIDGE, token, do: action, ...what }, '*');

    function render() {
        if (!dialog) return;
        const failed = is.error && !is.completed, busy = is.saving || Boolean(is.restarting) || Boolean(is.sharing), ending = is.ending || PLAY_AGAIN;
        $('[data-pause]').disabled = !is.loaded || is.completed || is.racing;
        $('[data-loading]').hidden = is.loaded || Boolean(failed);
        const percent = Math.floor(is.progress * 100);
        $('[data-loading] p').textContent = is.progress < 1 ? COPY.loading : COPY.starting;
        $('[data-loading] progress').value = percent; $('[data-loading] small').textContent = `${percent}%`;
        $('[data-failed]').hidden = !failed;
        $('[data-failed] p').textContent = failed ? is.error : '';
        $('[data-retry]').disabled = Boolean(is.restarting);
        $('[data-retry]').textContent = is.restarting ? 'Loading…' : 'Retry';
        const bar = $('[data-bar]');
        bar.hidden = !is.completed;
        if (!is.completed) return;
        $('[data-score]').textContent = is.score !== null ? `Score: ${is.shown}` : is.saving ? COPY.saving : COPY.unsaved;
        const apps = $('[data-apps]');
        apps.hidden = is.score === null;
        for (const button of apps.children) { button.disabled = Boolean(is.sharing || is.restarting); button.toggleAttribute('aria-busy', is.sharing === button.dataset.app); }
        const note = $('[data-note]');
        note.textContent = is.error || is.note; note.hidden = !note.textContent; note.classList.toggle('is-error', Boolean(is.error));
        $('[data-save-again]').hidden = is.score !== null || is.saving;
        $('[data-big]').disabled = busy;
        $('[data-big-text]').textContent = is.restarting === 'big' ? 'Loading…' : ending.text;
        if (drawnFaces !== ending.faces) {
            drawnFaces = ending.faces;
            $('[data-faces]').replaceChildren(...drawnFaces.map(src => Object.assign(new Image(34, 34), { src, alt: '' })));
        }
        $('[data-faces]').hidden = !ending.faces.length;
        for (const [at, button] of [...$('[data-quiets]').children].entries()) {
            const one = ending.quiet[at];
            button.hidden = !one; button.disabled = busy; button.dataset.quiet = one?.does || '';
            button.textContent = one && is.restarting === one.does ? 'Loading…' : one?.text || '';
        }
    }

    function close(fromHistory = false) {
        if (!dialog) return;
        clearTimeout(timer); abort.abort(); send('pause'); stop();
        window.removeEventListener('message', hear); window.removeEventListener('popstate', back); window.removeEventListener('pagehide', gone);
        document.removeEventListener('visibilitychange', away);
        const old = dialog; dialog = null; old.close(); old.remove();
        if (!fromHistory && hadHistory && history.state?.raceGame) history.back();
        hadHistory = false; onClose();
    }
    /** The game's frame goes, and with it any line to a room. */
    function stop() { bridge?.end(); bridge = null; frame?.remove(); frame = null; picture = null; for (const card of cards.values()) card(null); cards.clear(); }
    // The chat picker has an entry of its own above this one: closing it comes back here.
    const back = () => { if (!history.state?.raceGame) close(true); }, gone = () => close(true), away = () => { if (document.hidden && is.loaded && !is.completed) send('pause'); };
    const fail = (error) => { clearTimeout(timer); set({ error, racing: false }); };

    async function open(featured) {
        close();
        drawnFaces = null; release = featured.release; invite = race?.id; then = null; game = null; is = { ...FRESH, progress: 0, restarting: '' };
        abort = new AbortController();
        const { signal } = abort;
        await ensureRaceStyles();
        if (signal.aborted) return;
        dialog = document.createElement('dialog');
        dialog.className = 'weekly-game-dialog race-game';
        dialog.setAttribute('aria-labelledby', 'race-title');
        dialog.innerHTML = `<header class="weekly-game-header"><button type="button" data-back aria-label="Back">${uiIcon('back')}</button><strong id="race-title"></strong><button type="button" data-pause aria-label="Pause game">${uiIcon('pause')}</button></header>
            <div class="race-stage"><div class="race-frame" data-frame></div>
                <div class="race-cover" data-loading><span class="race-art">${gameArtMarkup(release, 80)}</span><p role="status"></p><progress max="100"></progress><small></small></div>
                <div class="race-cover" data-failed role="alert" hidden><p></p><button class="primary-button" type="button" data-retry></button><button class="race-text-button" type="button" data-leave>Back to leaderboard</button></div></div>
            <section class="race-bar" data-bar hidden>
                <div class="race-score"><h2 data-score role="status"></h2><div class="race-apps" data-apps hidden>
                    <button type="button" data-app="snapchat" aria-label="Share on Snapchat">${snapchatGlyph()}</button>
                    <button type="button" data-app="instagram" aria-label="Share score to Instagram"><img src="../assets/app/instagram.webp" alt="" width="40" height="40"></button>
                    <button type="button" data-app="tiktok" aria-label="Share score to TikTok"><img src="../assets/app/tiktok-icon-black-square.webp" alt="" width="40" height="40"></button></div></div>
                <p class="race-note" data-note role="status" hidden></p>
                <button class="race-text-button" type="button" data-save-again hidden>Retry saving score</button>
                <button class="primary-button race-big" type="button" data-big><span class="race-faces" data-faces hidden></span><span data-big-text></span></button>
                <div class="race-quiet" data-quiets><button class="secondary-button" type="button" data-quiet></button><button class="secondary-button" type="button" data-quiet></button></div>
            </section>`;
        $('#race-title').textContent = release.title;
        document.body.append(dialog); dialog.showModal();
        history.pushState({ ...history.state, weeklyGame: true, raceGame: true }, ''); hadHistory = true;
        dialog.addEventListener('cancel', event => { event.preventDefault(); if (!is.sharing) close(); });
        dialog.addEventListener('click', ({ target }) => {
            const button = target.closest('button');
            if (!button || button.disabled) return;
            const { dataset } = button;
            if ('back' in dataset || 'leave' in dataset) close();
            else if ('pause' in dataset) send('pause');
            else if ('retry' in dataset) void round('retry');
            else if ('saveAgain' in dataset) void save();
            else if ('big' in dataset) tapped((is.ending || PLAY_AGAIN).does, 'big');
            else if ('quiet' in dataset) tapped(dataset.quiet);
            else if (dataset.app) void share(dataset.app);
        });
        window.addEventListener('message', hear); window.addEventListener('popstate', back); window.addEventListener('pagehide', gone);
        document.addEventListener('visibilitychange', away);
        render();
        await round('first');
    }

    /** One round: a run from our server, and the game's frame unless it is already there. */
    async function round(which, opens = null) {
        if (is.restarting || is.saving || !dialog) return;
        const { signal } = abort;
        set({ restarting: which, error: is.completed ? is.error : '' });
        try {
            if (which === 'first') await api.unlockWeeklyGame({ signal });
            const next = await api.startWeeklyGameRun(release.id, { signal });
            if (!accepts(next, release)) throw Error('run');
            run = next;
        } catch (error) {
            if (signal.aborted) return;
            set({ restarting: '', error: which === 'first' ? userMessage(error, COPY.round) : COPY.round });
            return;
        }
        if (signal.aborted) return;
        const again = frame && is.loaded && !(is.error && !is.completed);
        evidence = null; picture = null; then = opens; session = crypto.randomUUID();
        set({ ...FRESH, restarting: '' });
        if (again) begin(); else await mount(signal);
    }
    async function mount(signal) {
        stop();
        try {
            game ||= await loadGame(release, { signal, progress: progress => set({ progress }) });
        } catch { if (!signal.aborted) fail(COPY.download); return; }
        if (signal.aborted) return;
        token = crypto.randomUUID();
        frame = document.createElement('iframe');
        frame.title = release.title;
        frame.setAttribute('sandbox', 'allow-scripts'); frame.setAttribute('referrerpolicy', 'no-referrer'); frame.allow = 'autoplay';
        frame.src = `${HOST}#${token}`;
        $('[data-frame]').replaceChildren(frame);
        watch();
    }
    const watch = () => { clearTimeout(timer); timer = setTimeout(() => { if (!is.loaded) fail(COPY.slow); }, STARTS); };

    async function begin() {
        watch();
        // Only a small photo is passed to a game, never an account, a name or a way to our server.
        const asked = session, destination = release.uses_profile_photo === true ? await smallPhoto(getProfilePhoto(), api) : null;
        if (!dialog || asked !== session || !frame) return;
        if (run.live === true && GAME_ID.test(release.game_id)) bridge ||= createBridge({
            api, game: release.game_id, tell: told => send('hear', { with: told }), racing: racing => set({ racing }),
            invite: (id, about) => void sendLink(raceLink(id, release.game_id), about),
        }); else { bridge?.end(); bridge = null; }
        send('start', { with: {
            protocol: 1, session, seed: run.seed, rules: release.rules, reduceMotion: matchMedia('(prefers-reduced-motion: reduce)').matches,
            ...(destination && { destination }),
            // Without `live` it is the ordinary race, with no way to people on it. `ending`: this app draws the big button.
            ...(bridge && { live: true, ending: true, ...(then && { then }) }), ...(invite && { invite }),
        } });
        then = null;
    }

    function hear({ source, data }) {
        if (!dialog || !frame || source !== frame.contentWindow || data?.bridge !== BRIDGE || data.token !== token) return;
        if (data.host) {
            if (data.host === 'ready') send('open', game);
            else if (data.host === 'card') { cards.get(data.id)?.(data.image); cards.delete(data.id); }
            else if (data.host === 'failed') fail(COPY.stopped);
            return;
        }
        const said = data.game;
        if (said?.protocol !== 1 || typeof said.type !== 'string') return;
        const { type } = said;
        if (type === 'ready') { if (!is.loaded && !is.error) void begin(); return; }
        if (said.session !== session || JSON.stringify(said).length > (type === 'live' ? MOST_LIVE : MOST)) return;
        if (type === 'loaded') { clearTimeout(timer); invite = null; set({ loaded: true }); frame.focus(); if (document.hidden) send('pause'); }
        else if (type === 'haptic') pulse(said.style);
        // Also after `complete`: others may still be on their way in.
        else if (type === 'live') { if (said.op === 'ending') { const ending = readEnding(said); if (ending) set({ ending }); } else bridge?.hear(said); }
        else if (type === 'complete') {
            if (!is.loaded || is.completed || !said.evidence || typeof said.evidence !== 'object') return;
            evidence = said.evidence; set({ completed: true }); void save();
        } else if (type === 'error') fail(COPY.stopped);
    }
    /** EasterEggHapticLimiter: a bump and a finish each have their own pace. */
    function pulse(style) {
        if (!['light', 'success', 'error'].includes(style) || !is.loaded || is.completed || is.error || document.hidden) return;
        const kind = style === 'light' ? 'bump' : 'end', now = performance.now();
        if (now - (haptics[kind] ?? -Infinity) < (kind === 'bump' ? 100 : 500)) return;
        haptics[kind] = now; window.ValidPreferences?.haptic?.(style);
    }

    async function save() {
        if (!evidence || is.saving || is.score !== null) return;
        const { signal } = abort, asked = session;
        set({ saving: true, error: '' });
        try {
            const { score, score_text: text } = await api.finishWeeklyGameRun(release.id, run.run_id, evidence, { signal });
            if (asked !== session || signal.aborted) return;
            if (!Number.isInteger(score) || score < 0) throw Error('score');
            set({ saving: false, score, shown: scoreText(text) ?? score });
        } catch { if (asked === session && !signal.aborted) set({ saving: false, error: COPY.save }); }
    }
    /** A button under the finished round, as the game named it. The game hears of a tap when what it does is for the game to say. */
    function tapped(does, which = does) {
        if (does === 'leaderboard') close();
        else if (does === 'tap') send('hear', { with: { tapped: true, ...(which !== 'big' && { quiet: true }) } });
        else void round(which, does === 'friends' ? 'friends' : null);
    }

    /** The slip, or a room to race in, to a chat. */
    async function sendLink(url, { chat, web = false } = {}) {
        try {
            const { sendToChats } = await import('./invite.js');
            if (dialog) await sendToChats({ api, getConfig, url, first: chat || race?.room, web });
        } catch { if (dialog) set({ note: '', error: COPY.chats }); }
    }
    /** The picture the game draws of this round, and the id of its link when any browser can open one. The picture leaves Valid, so it shows nobody but the player. */
    const drawn = () => picture ||= new Promise((resolve) => {
        const id = crypto.randomUUID(), late = setTimeout(resolve, CARD, null);
        cards.set(id, image => { clearTimeout(late); resolve(image); });
        send('card', { id, with: { score: is.score, title: release.title, hostBadge: true, link: true } });
    }).then(async (answer) => {
        const { picture: image, race: id } = typeof answer?.picture === 'string' ? answer : { picture: answer };
        // false: it draws none.
        if (image !== false && (typeof image !== 'string' || image.length > MOST_CARD || !/^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(image))) throw Error('card');
        const { scorePicture } = await import('./poster.js');
        const file = new File([await scorePicture({ image, title: release.title, score: is.score, username: getUsername() })], `${release.game_id}.png`, { type: 'image/png' });
        return { file, text: UUID.test(id) ? raceLink(id.toLowerCase(), release.game_id) : '' };
    });
    async function share(target) {
        const asked = session;
        set({ sharing: target, error: '', note: '' });
        let note = '', error = '';
        try {
            // No words of ours go along, only the link.
            const { file, text } = await drawn();
            if (asked !== session || !dialog) return;
            note = await shareResultFile(file, { target, title: release.title, text });
        } catch { picture = null; error = COPY.card; }
        if (asked === session && dialog) set({ sharing: null, note, error });
    }

    return { open, close };
}
