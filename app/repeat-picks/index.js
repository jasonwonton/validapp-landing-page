// iOS MutualMatchModel and MutualMatchCard. Only the server can offer a
// match, decide both people opted in and create their accepted chat.
import { escapeChatHTML, safeMediaURL } from '../chat/models.js';
import { mediaImageMarkup } from '../media-url.js';
import { serverClock } from '../server-clock.js';

const RELOAD_MS = 5 * 60_000;
const validId = value => typeof value === 'string' && /^[a-zA-Z0-9_-]{1,80}$/.test(value);

function ensureStyles() {
    if (document.querySelector('link[data-repeat-pick-styles]')) return;
    const link = document.createElement('link');
    link.rel = 'stylesheet';
    link.href = new URL('./styles.css', import.meta.url).href;
    link.dataset.repeatPickStyles = '';
    document.head.append(link);
}

function readSeen(uid) {
    try {
        const ids = JSON.parse(localStorage.getItem('valid.repeatPick.matchSeen.' + uid));
        if (Array.isArray(ids)) return ids.filter(validId).slice(-50);
    } catch { /* Storage is optional. */ }
    return [];
}

function readPrompt(value, uid, seen) {
    if (!validId(value?.match_id)) return null;
    const { match_id: id, state, partner, chat_id: chatId } = value;
    const expires = Date.parse(value.expires_at);
    if (!Number.isFinite(expires)) return null;
    // A private decline and no response are indistinguishable. Drop even
    // unexpected partner data before the view can resolve an image URL.
    if (state === 'open' || state === 'waiting') {
        return expires > serverClock.now() ? { id, state, expires } : null;
    }
    // The server keeps a match for three days from the mutual yes, even
    // when the original invitation would by now have expired.
    if (state !== 'matched' || seen.includes(id) || !validId(chatId) ||
        !validId(partner?.user_id) || partner.user_id === uid || typeof partner.first_name !== 'string') return null;
    return { id, state, chatId, name: partner.first_name.trim() || 'a friend', avatar: partner.avatar_url };
}

function content(prompt, api) {
    if (prompt.state === 'matched') {
        const url = safeMediaURL(prompt.avatar, api);
        const initials = Array.from(prompt.name)[0].toUpperCase();
        const image = url ? mediaImageMarkup(url, { initials }) : escapeChatHTML(initials);
        return `<div class="chat-say-hi-row">
            <span class="chat-avatar" aria-hidden="true">${image}</span>
            <div class="chat-say-hi-copy"><strong>You and <bdi>${escapeChatHTML(prompt.name)}</bdi> picked each other 👀</strong><small>Your chat is open</small></div>
            <button class="chat-say-hi-button" type="button" data-match="open">👋 Say hi</button>
        </div>`;
    }
    const waiting = prompt.state === 'waiting';
    return `<div class="chat-say-hi-row">
        <span class="repeat-pick-icon" aria-hidden="true">${waiting ? '🤞' : '👀'}</span>
        <div class="chat-say-hi-copy">${waiting
            ? "<strong>You're in</strong><small>If they say yes too, we'll open a chat.</small>"
            : "<strong>Someone you keep picking keeps picking you</strong><small>They'll only know if you both say yes.</small>"}</div>
    </div>${waiting ? '' : `<div class="repeat-pick-actions">
        <button class="chat-say-hi-button open" type="button" data-match="no">Not now</button>
        <button class="chat-say-hi-button" type="button" data-match="yes">Connect</button>
    </div>`}`;
}

export function createRepeatPicks({ root, api, getConfig, userId, softHaptic, openChat, knownChat }) {
    let uid, prompt, pending, timer, nextLoad = 0, seen = [];

    function enabled() {
        const config = getConfig();
        return config?.enable_chats === true && config.enable_web_chats === true &&
            config.repeat_pick_connect_enabled === true && Boolean(uid) && uid === userId();
    }

    function visible() {
        if (!enabled() || !prompt) return false;
        if (prompt.state !== 'matched') return prompt.expires > serverClock.now();
        // A second yes can arrive before the inbox lists the new room.
        // A known block/removal always wins over an older match response.
        const chat = knownChat?.(prompt.chatId);
        return !chat || (chat.membership_status === 'accepted' && chat.status === 'active' && chat.has_viewer_blocked_member !== true);
    }

    function render() {
        clearTimeout(timer);
        const show = visible();
        root.classList.toggle('hidden', !show);
        if (!show) {
            prompt = null;
            root.replaceChildren();
            return;
        }
        ensureStyles();
        root.innerHTML = content(prompt, api);
        if (prompt.expires) {
            timer = setTimeout(render, Math.min(2_147_483_647, Math.max(1, prompt.expires - serverClock.now())));
        }
        for (const button of root.querySelectorAll('button')) {
            button.onclick = () => { if (root.contains(button)) void act(button.dataset.match); };
        }
    }

    function reset() {
        pending?.abort();
        pending = uid = prompt = null;
        nextLoad = 0;
        seen = [];
        render();
    }

    const path = () => `/users/${encodeURIComponent(uid)}/repeat-picks/match`;

    async function refresh() {
        if (uid !== userId()) {
            reset();
            uid = userId();
            if (uid) seen = readSeen(uid);
        }
        if (!enabled()) return reset();
        if (pending || Date.now() < nextLoad) {
            if (!visible()) render();
            return;
        }
        const request = pending = new AbortController();
        nextLoad = Date.now() + RELOAD_MS;
        try {
            const response = await api.request(path(), { signal: request.signal, cache: 'no-store' });
            if (pending !== request) return;
            prompt = readPrompt(response?.prompt, uid, seen);
        } catch {
            if (pending !== request) return;
            prompt = null;
            nextLoad = Date.now() + 60_000;
        } finally {
            if (pending === request) {
                pending = null;
                render();
            }
        }
    }

    async function act(action) {
        if (!visible()) return render();
        if (action === 'open' && prompt.state === 'matched') {
            softHaptic?.();
            const { id, chatId } = prompt;
            seen = [...seen, id].slice(-50);
            try { localStorage.setItem('valid.repeatPick.matchSeen.' + uid, JSON.stringify(seen)); }
            catch { /* Keep this session's seen list. */ }
            prompt = null;
            render();
            await openChat(chatId);
            return;
        }
        if (prompt.state !== 'open' || !['yes', 'no'].includes(action)) return;
        const button = root.querySelector(`[data-match="${action}"]`);
        if (button.disabled) return;
        if (action === 'yes') softHaptic?.();
        // A late inbox refresh must never restore an answered invitation.
        pending?.abort();
        const request = pending = new AbortController();
        const id = prompt.id;
        for (const item of root.querySelectorAll('button')) item.disabled = true;
        button.setAttribute('aria-busy', 'true');
        try {
            const zone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
            const response = await api.request(`${path()}/${id}/answer?timezone_name=${encodeURIComponent(zone)}`, {
                method: 'POST', body: JSON.stringify({ answer: action }), signal: request.signal,
            });
            if (pending !== request) return;
            const result = response?.prompt;
            prompt = action === 'yes' && result?.match_id === id ? readPrompt(result, uid, seen) : null;
            nextLoad = Date.now() + RELOAD_MS;
            render();
        } catch (error) {
            if (pending !== request) return;
            if ([401, 403, 404, 410].includes(error?.status)) prompt = null;
            render();
            if (visible()) {
                const status = document.createElement('small');
                status.textContent = "Didn't send. Try again";
                root.append(status);
            }
        } finally {
            if (pending === request) pending = null;
        }
    }

    return { refresh, visible, reset };
}
