import { mount } from './game.js';

// Never put a guest credential into a link, a log or a signed-in request.
let key;
function guestKey() {
    if (!key) {
        try { key = localStorage.getItem('valid:quiz-guest'); } catch {}
        if (!/^[0-9a-f]{64}$/.test(key || '')) {
            key = Array.from(crypto.getRandomValues(new Uint8Array(32)), n => n.toString(16).padStart(2, '0')).join('');
            try { localStorage.setItem('valid:quiz-guest', key); } catch {}
        }
    }
    return key;
}

async function request(path, options = {}) {
    const headers = options.body ? {'X-Quiz-Guest': guestKey(), 'Content-Type': 'application/json'} : {};
    const response = await fetch('/api/v1' + path, {...options, credentials:'omit', headers});
    if (!response.ok) throw Object.assign(new Error(), {status:response.status});
    return response.json();
}
mount(document.querySelector('main'), {request});
