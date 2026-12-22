import { mount } from './game.js';

// Keep the credential out of links and logs. Only the signup claim may use it with auth.
let key;
function guestKey(readOnly) {
    if (key) return key;
    let saved;
    try { saved = localStorage.getItem('valid:quiz-guest'); } catch {}
    if (/^[0-9a-f]{64}$/.test(saved || '')) {
        if (!readOnly) key = saved;
        return saved;
    }
    const fresh = Array.from(crypto.getRandomValues(new Uint8Array(32)), n => n.toString(16).padStart(2, '0')).join('');
    // Merely opening a share page should not create a persistent identity.
    if (readOnly) return fresh;
    key = fresh;
    try {
        localStorage.removeItem('valid:quiz-return');
        localStorage.setItem('valid:quiz-guest', key);
    } catch {}
    return key;
}

async function request(path, options = {}) {
    const headers = options.body ? {...options.headers, 'X-Quiz-Guest': guestKey(JSON.parse(options.body).op === 'rating'), 'Content-Type': 'application/json'} : {};
    const response = await fetch('/api/v1' + path, {...options, credentials:'omit', headers});
    if (!response.ok) throw Object.assign(new Error(), {status:response.status,retryAfter:response.headers.get('Retry-After')});
    return response.json();
}
// Bind the handoff to this tab's player, even if another tab replaces the stored credential.
document.querySelector('main').addEventListener('click', event => {
    const link = event.target.closest('a[data-quiz-rankings]');
    if (!link) return;
    try {
        sessionStorage.removeItem('valid:quiz-claim');
        if (key) sessionStorage.setItem('valid:quiz-claim', JSON.stringify({key}));
        // A signed-out app can return in a new Safari tab. The fragment is
        // only a pointer into this browser, never a login or a guest key.
        if (link.hostname === 'api.validappcdn.com' && key && key === localStorage.getItem('valid:quiz-guest')) {
            const marker = crypto.randomUUID();
            const school = sessionStorage.getItem('valid:quiz-school');
            localStorage.setItem('valid:quiz-return',JSON.stringify({marker,school,expires:Date.now()+120000}));
            link.hash = marker;
            setTimeout(() => {
                try {
                    const pending = JSON.parse(localStorage.getItem('valid:quiz-return'));
                    if (pending?.marker === marker) localStorage.removeItem('valid:quiz-return');
                } catch { /* A return also checks the deadline. */ }
            },120000);
        }
    } catch { /* Guest play still works without storage. */ }
});
mount(document.querySelector('main'), {request});
