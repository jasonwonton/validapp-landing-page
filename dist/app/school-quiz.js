import { mediaImageMarkup } from './media-url.js';
import { count, mount } from '../quiz/game.js';

export function openQuiz({api, profile, destination, challenge}) {
    const dialog = document.createElement('dialog');
    dialog.className = 'sq';
    dialog.setAttribute('aria-label','Smartest School');
    if (!document.querySelector('link[href="/quiz/style.css"]')) {
        const css = document.createElement('link');
        css.rel = 'stylesheet';
        css.href = '/quiz/style.css';
        document.head.append(css);
    }
    document.body.append(dialog);
    const stop = mount(dialog, {member:true, photo:mediaImageMarkup, destination, challenge, profile, request:api.request.bind(api), close:()=>dialog.close()});
    dialog.addEventListener('close',()=>{stop(); dialog.remove();},{once:true});
    dialog.showModal();
    return dialog;
}

// Only a successful registration can bind a guest to a new member. A sign-in
// or account switch must not consume another player's guest history.
export async function claimGuestElo(api, created = false) {
    const slot = 'valid:quiz-claim';
    const user = api.user?.id;
    if (!user) return;
    try {
        const pending = JSON.parse(sessionStorage.getItem(slot));
        if (created) count('account', pending?.link === true);
        if (!/^[a-f0-9]{64}$/.test(pending?.key || '')) return;
        if (!pending.user && created) {
            pending.user = user;
            sessionStorage.setItem(slot, JSON.stringify(pending));
        }
        if (pending.user !== user) {
            sessionStorage.removeItem(slot);
            return;
        }
        const result = await api.request('/school-quiz/claim', {
            method:'POST', headers:{'X-Quiz-Guest':pending.key}, quietDiagnostics:true,
            silentAuthFailure:true, timeoutMs:4000
        });
        if (result.claimed && localStorage.getItem('valid:quiz-guest') === pending.key) {
            localStorage.removeItem('valid:quiz-guest');
        }
        if (sessionStorage.getItem(slot) === JSON.stringify(pending)) sessionStorage.removeItem(slot);
    } catch { /* Retry the bound claim on the next quiz open without interrupting signup. */ }
}
