import { mount } from './game.js';

// Keep the credential out of links and logs. Only the signup claim may use it with auth.
let key;
function savedKey() {
    let saved;
    try { saved = localStorage.getItem('valid:quiz-guest'); } catch {}
    return /^[0-9a-f]{64}$/.test(saved || '') ? saved : null;
}
function guestKey(readOnly) {
    if (key) return key;
    const saved = savedKey();
    if (saved) {
        if (!readOnly) key = saved;
        return saved;
    }
    const fresh = Array.from(crypto.getRandomValues(new Uint8Array(32)), n => n.toString(16).padStart(2, '0')).join('');
    // Merely opening a share page should not create a persistent identity.
    if (readOnly) return fresh;
    key = fresh;
    try { localStorage.setItem('valid:quiz-guest', key); } catch {}
    return key;
}

async function request(path, options = {}) {
    const headers = {};
    if (options.body) headers['Content-Type'] = 'application/json';
    // The school directory never sees the guest credential.
    if (path.startsWith('/school-quiz/')) headers['X-Quiz-Guest'] = guestKey(!options.body || JSON.parse(options.body).op === 'rating');
    const response = await fetch('/api/v1' + path, {...options, credentials:'omit', headers:{...options.headers, ...headers}});
    if (!response.ok) throw Object.assign(new Error(), {status:response.status,retryAfter:response.headers.get('Retry-After')});
    return response.json();
}
// Bind the handoff to this tab's player, even if another tab replaces the stored credential.
document.querySelector('main').addEventListener('click', event => {
    if (!event.target.closest('a[href*="quiz=rankings"]')) return;
    const link = new URL(location.href).searchParams.has('c');
    try {
        sessionStorage.removeItem('valid:quiz-claim');
        if (key) sessionStorage.setItem('valid:quiz-claim', JSON.stringify({key, ...(link && {link})}));
    } catch { /* Guest play still works without storage. */ }
});
mount(document.querySelector('main'), {request, returning:() => Boolean(key || savedKey())});
