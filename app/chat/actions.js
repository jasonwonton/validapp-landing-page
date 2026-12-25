import { CHAT_REACTIONS, escapeChatHTML, messageDateTime } from './models.js';
import { canSaveMessage } from './history.js';
import { uiIcon } from '../ui-icons-more.js';
import { reactionMark } from './reaction-marks.js';
import { currentChoice } from './sticker-reactions.js';
import { HOLD_MS, ensureLiftStyles, menuButton, openLifted, pressMessage } from './message-lift.js';

export function messageActionsMarkup(message, { mine, olderReaders, hasLink }) {
    const id = escapeChatHTML(message.id);
    const sent = message.delivery_state === 'sent';
    const reacted = currentChoice(message);
    const copy = message.kind === 'text' && message.body?.trim();
    const button = (action, label, icon, extra = '') => `<button type="button" data-${action}-message="${id}" ${extra}>${uiIcon(icon)} ${label}</button>`;
    // ChatMessageActionMenu gives tappable media and links their own Save row.
    const prominent = hasLink || ["photo", "video", "audio"].includes(message.kind);
    const saved = message.saved_in_chat;
    const save = canSaveMessage(message) ? button('save', saved ? 'Unsave' : prominent ? 'Save in chat' : 'Save',
        saved ? 'bookmark-slash' : prominent ? 'bookmark-filled' : 'bookmark',
        `class="chat-save-action" aria-label="${saved ? 'Unsave' : 'Save in chat'}" aria-description="${saved ? 'Use this chat’s clearing setting' : 'Keep for everyone in this chat'}"`) : '';
    return `<dialog class="chat-message-actions" aria-label="Message actions" tabindex="-1">
        ${sent ? `<div class="chat-reaction-picker">${CHAT_REACTIONS.map(([type]) => `<button type="button" aria-label="React ${type}" aria-pressed="${reacted === type}" data-react-message="${id}" data-reaction="${type}" class="${reacted === type ? 'active' : ''}">${reactionMark(type)}</button>`).join('')}</div>` : ''}
        <div class="chat-action-card">
        ${prominent ? save : ''}
        ${copy || sent ? `<div class="chat-action-pair">${copy ? button('copy', 'Copy', 'copy') : ''}${sent ? button('reply', 'Reply', 'reply') : ''}${prominent ? '' : save}</div>` : ''}
        ${save ? `<small class="chat-save-caption">${saved ? `Saved by ${escapeChatHTML(message.saved_by?.first_name || "a member")}` : "Keep for everyone in this chat"}</small>` : ''}
        ${sent ? `<hr>${button('delete', 'Delete for me', 'trash', 'class="danger"')}` : ''}
        ${mine && sent && message.kind !== 'memento' ? button('unsend', 'Unsend for everyone', 'trash-filled', 'class="danger"') : ''}
        ${message.delivery_state === 'failed' && message.refused_reason && message.client_request_id ? `<button type="button" class="danger" data-discard-message="${escapeChatHTML(message.client_request_id)}">${uiIcon('trash')} Remove</button>` : ''}
        <footer class="chat-action-footer"><time class="chat-action-time" datetime="${escapeChatHTML(message.created_at || '')}">${escapeChatHTML(messageDateTime(message.created_at))}</time>${olderReaders ? `<button type="button" data-view-readers="${id}">Read receipts</button>` : ''}</footer>
        </div>
    </dialog>`;
}

// A hold moves at most 10 points. Dialogs live in the browser top layer, so
// the scrolling timeline cannot clip what a hold lifts out of it.
export function bindMessageActions(root, { onOpen, tick } = {}) {
    let pending = null;
    let active = null;
    let suppressClickUntil = 0;
    let picking = false;
    ensureLiftStyles();
    const cancelHold = () => { clearTimeout(pending?.timer); pending?.release(); pending = null; };
    function close() {
        cancelHold();
        active?.close();
    }
    function toggle(id, forceOpen = null, touch = null) {
        const message = root.querySelector(`[data-message-id="${CSS.escape(String(id))}"]`);
        const dialog = message?.querySelector('.chat-message-actions');
        if (!dialog) return;
        const shouldOpen = forceOpen ?? !dialog.open;
        close();
        if (!shouldOpen) return;
        const mark = open => {
            message.classList.toggle('actions-open', open);
            message.querySelector('[data-message-menu]')?.setAttribute('aria-expanded', String(open));
        };
        const opened = active = openLifted(dialog, message.querySelector('.chat-bubble'), {
            mine: message.classList.contains('mine'), touch, tick, prepare: onOpen,
            scroller: root.querySelector('.chat-timeline'),
            pick(button) {
                picking = true;
                try { button.click(); } finally { picking = false; }
            },
            onClose() { mark(false); if (active === opened) active = null; },
        });
        mark(true);
    }
    root.addEventListener('pointerdown', event => {
        suppressClickUntil = 0;
        cancelHold();
        if (!event.isPrimary || event.button !== 0 || menuButton(event) || event.target.closest('.chat-message-actions, [data-replay], audio, input, textarea, .chat-reply-preview')) return;
        const bubble = event.target.closest('[data-message-bubble]');
        if (!bubble) return;
        const point = { x: event.clientX, y: event.clientY, finger: event.pointerType === 'touch' };
        const release = pressMessage(bubble);
        pending = { ...point, release, pointerId: event.pointerId, timer: setTimeout(() => {
            pending = null;
            if (!bubble.isConnected) return;
            toggle(bubble.dataset.messageBubble, true, point);
            release();
            suppressClickUntil = Infinity;
        }, HOLD_MS) };
    });
    root.addEventListener('pointermove', event => {
        if (pending && (event.pointerId !== pending.pointerId || Math.hypot(event.clientX - pending.x, event.clientY - pending.y) > 10)) cancelHold();
    });
    for (const name of ['pointerup', 'pointercancel', 'pointerleave']) root.addEventListener(name, cancelHold);
    root.addEventListener('pointerup', () => {
        if (suppressClickUntil === Infinity) suppressClickUntil = performance.now() + 200;
    });
    root.querySelector('.chat-timeline')?.addEventListener('scroll', cancelHold, { passive: true });
    root.addEventListener('click', event => {
        if (!picking && performance.now() < suppressClickUntil) {
            suppressClickUntil = 0;
            event.preventDefault(); event.stopImmediatePropagation();
        }
    }, true);
    root.addEventListener('contextmenu', event => {
        const bubble = event.target.closest('[data-message-bubble]');
        if (!bubble || event.target.closest('[data-replay], audio, input, textarea')) return;
        event.preventDefault();
        if (!active) toggle(bubble.dataset.messageBubble, true, { x: event.clientX, y: event.clientY });
        cancelHold();
    });
    root.addEventListener('keydown', () => { suppressClickUntil = 0; });
    // A realtime edit can replace the keyed message while its menu is open.
    new MutationObserver(() => { if (active && !active.dialog.isConnected) close(); }).observe(root, { childList: true, subtree: true });
    return { toggle, close };
}
