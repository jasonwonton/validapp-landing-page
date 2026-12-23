// iOS MutualMatchModel and MutualMatchCard. Only the server can offer a
// match, decide both people opted in and create their accepted chat.
import { BLOCK_CHANGE_EVENT } from '../api.js';
import { escapeChatHTML, safeMediaURL } from '../chat/models.js';
import { mediaImageMarkup } from '../media-url.js';
import { ensureStyles, validId } from './shared.js';
import { serverClock } from '../server-clock.js';

const RELOAD_MS = 5 * 60_000;
const unavailable = error => [401, 403, 404, 410].includes(error?.status);
const uncertain = error => !error?.status || error.status === 408 || error.status >= 500;

// New rooms are active from the start, including a pending 1:1.
const accepted = chat => chat?.status === 'active' && chat.membership_status === 'accepted' &&
    !chat.has_viewer_blocked_member && !(chat.pending_count > 0);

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
    return { id, state, chatId, partnerId: partner.user_id, name: partner.first_name.trim() || 'a friend', avatar: partner.avatar_url };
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
    const unconfirmed = prompt.state === 'unconfirmed';
    const title = waiting ? "You're in" : "Someone you keep picking keeps picking you";
    const subtitle = waiting ? "If they say yes too, we'll open a chat."
        : unconfirmed ? "Couldn’t confirm your answer." : "They'll only know if you both say yes.";
    const row = `<div class="chat-say-hi-row">
        <span class="repeat-pick-icon" aria-hidden="true">${waiting ? '🤞' : '👀'}</span>
        <div class="chat-say-hi-copy"><strong>${title}</strong><small>${subtitle}</small></div>
    </div>`;
    if (waiting) return row;
    if (unconfirmed) return row + '<button class="chat-say-hi-button" type="button" data-match="check">Check again</button>';
    return row + `<div class="repeat-pick-actions">
        <button class="chat-say-hi-button open" type="button" data-match="no">Not now</button>
        <button class="chat-say-hi-button" type="button" data-match="yes">Connect</button>
    </div>`;
}

export function createRepeatPicks({ root, api, getConfig, userId, isBlocked, ensureBlocks, softHaptic, openChat, knownChat, updateChat }) {
    // A match can outlive a block, and its room may be outside the first
    // inbox page. Check this viewer's list as well as live block events.
    const blocked = new Set();
    let uid, revision, prompt, pending, timer, nextLoad = 0, seen = [];
    let interruptedRead = false;
    const partnerBlocked = id => blocked.has(id) || isBlocked?.(uid, id) !== false;

    function enabled() {
        const config = getConfig();
        return config?.enable_chats === true && config.enable_web_chats === true &&
            config.repeat_pick_connect_enabled === true && Boolean(uid) && uid === userId() && revision === api.sessionRevision;
    }

    function visible() {
        if (!enabled() || !prompt) return false;
        if (prompt.state !== 'matched') return prompt.expires > serverClock.now();
        // A second yes can arrive before the inbox lists the new room.
        // A known block/removal always wins over an older match response.
        if (partnerBlocked(prompt.partnerId)) return false;
        const chat = knownChat?.(prompt.chatId);
        return !chat || accepted(chat);
    }

    function onBlock({ detail }) {
        if (!enabled() || detail?.viewerId !== uid || !detail.personId) return;
        if (detail.blocked === false) blocked.delete(detail.personId);
        else blocked.add(detail.personId);
        checkBlocks();
    }

    function checkBlocks() {
        if (prompt?.state === 'matched' && !visible()) render();
    }

    // A mutual yes can resolve a direct invitation created since the offer.
    // Only re-read a conflicting pending row. A match is never itself evidence
    // of chat membership, and a later block or inbox update takes precedence.
    async function reconcile(result, request) {
        if (!enabled()) return null;
        const next = readPrompt(result, uid, seen);
        if (next?.state !== 'matched') return next;
        // The match can arrive ahead of the account's blocks or while Feed
        // is locked. Do not load even the avatar until the list is known.
        if (!await ensureBlocks?.()) return null;
        if (request !== pending || !enabled() || partnerBlocked(next.partnerId)) return null;
        const previous = knownChat?.(next.chatId);
        if (!previous || accepted(previous)) return next;
        if (previous.has_viewer_blocked_member || !['active', 'pending'].includes(previous.status) ||
            !['invited', 'accepted'].includes(previous.membership_status)) return null;
        // upsertChat normalizes every row, including unrelated rooms. Compare
        // the one JSON snapshot so an unchanged clone can still be repaired.
        const snapshot = JSON.stringify(previous);
        let detail;
        try { detail = await api.getChat(uid, next.chatId); }
        catch { return null; }
        if (request !== pending || !enabled() || partnerBlocked(next.partnerId)) return null;
        const { chat, members } = detail || {};
        if (chat?.id !== next.chatId || !accepted(chat) || !Array.isArray(members) || members.length !== 2 ||
            ![uid, next.partnerId].every(id => members.some(m => m?.user_id === id &&
                m.status === 'accepted' && !m.is_blocked_by_viewer))) return null;
        const current = knownChat(next.chatId);
        if (accepted(current)) return next;
        if (!current || current.has_viewer_blocked_member || JSON.stringify(current) !== snapshot) return null;
        updateChat(chat);
        return next;
    }

    function render(previous = null) {
        clearTimeout(timer);
        const show = visible();
        root.classList.toggle('hidden', !show);
        if (!show) {
            prompt = null;
            root.replaceChildren();
            return;
        }
        ensureStyles();
        if (prompt.expires) {
            timer = setTimeout(render, Math.min(2_147_483_647, Math.max(1, prompt.expires - serverClock.now())));
        }
        // A background read can land between pointerdown and click. Keep
        // the original controls only for the same unanswered invitation.
        if (previous?.state === 'open' && prompt.state === 'open' && previous.id === prompt.id &&
            root.querySelector('[data-match=yes]:enabled')) return;
        root.innerHTML = content(prompt, api);
        for (const button of root.querySelectorAll('button')) {
            button.onclick = () => { if (root.contains(button)) void act(button.dataset.match); };
        }
    }

    function reset() {
        removeEventListener(BLOCK_CHANGE_EVENT, onBlock);
        removeEventListener('valid:blocked-people-updated', checkBlocks);
        blocked.clear();
        pending?.abort();
        pending = uid = prompt = null;
        interruptedRead = false;
        nextLoad = 0;
        seen = [];
        render();
    }

    const path = () => `/users/${encodeURIComponent(uid)}/repeat-picks/match`;

    // One early read for a broken connection. A second failure keeps the
    // normal backoff, even if the browser sends a burst of online events.
    function resume() {
        if (interruptedRead && enabled() && !pending) return refresh(true);
    }

    async function refresh(force = false) {
        if (uid !== userId() || revision !== api.sessionRevision) {
            reset();
            uid = userId();
            revision = api.sessionRevision;
            if (uid) {
                seen = readSeen(uid);
                addEventListener(BLOCK_CHANGE_EVENT, onBlock);
                addEventListener('valid:blocked-people-updated', checkBlocks);
            }
        }
        if (!enabled()) return reset();
        if (pending || (!force && Date.now() < nextLoad)) {
            if (!visible()) render();
            return;
        }
        const previous = prompt;
        const checking = prompt?.state === 'unconfirmed' ? prompt.id : null;
        if (checking) {
            const button = root.querySelector('[data-match=check]');
            button.disabled = true;
            button.setAttribute('aria-busy', 'true');
        }
        const request = pending = new AbortController();
        interruptedRead = false;
        nextLoad = Date.now() + RELOAD_MS;
        try {
            const response = await api.request(path(), { signal: request.signal, cache: 'no-store' });
            if (pending !== request) return;
            const result = response?.prompt;
            const next = checking && result?.match_id !== checking ? null : await reconcile(result, request);
            if (pending === request) prompt = next;
        } catch (error) {
            if (pending !== request) return;
            // An ambiguous answer waits for Check again. Never repeat a vote
            // or bypass a denial, rate limit or successful empty response.
            interruptedRead = !force && !checking && uncertain(error);
            if (!checking || unavailable(error)) prompt = null;
            nextLoad = Date.now() + 60_000;
        } finally {
            if (pending === request) {
                pending = null;
                render(previous);
            }
        }
    }

    async function act(action) {
        if (!visible()) return render();
        if (action === 'check' && prompt.state === 'unconfirmed') return refresh(true);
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
            // Another device may already have answered. First answer wins,
            // so trust the server's resulting state for this match only.
            const next = result?.match_id === id && result.state !== 'open' ? await reconcile(result, request) : null;
            if (pending !== request) return;
            prompt = next;
            nextLoad = Date.now() + RELOAD_MS;
            render();
        } catch (error) {
            if (pending !== request) return;
            // The first answer stands even if its response was lost. Check
            // this match before offering either choice again. Never replay a vote.
            if (uncertain(error) && visible()) {
                prompt.state = 'unconfirmed';
                pending = null;
                render();
                if (navigator.onLine !== false && visible()) return refresh(true);
                return;
            }
            if (unavailable(error)) prompt = null;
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

    return { refresh, resume, visible, reset };
}
