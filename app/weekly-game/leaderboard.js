// The weekly game's leaderboard, ported from iOS GameLeaderboardView: title
// and reset time, a raised podium for the top three, card rows below it, this
// player's row in peach, and their open spot when they haven't played.
import { mediaImageMarkup } from '../media-url.js';

const escape = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const icon = body => `<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">${body}</svg>`;
// SF Symbols clock.fill, trophy.fill and plus.
const CLOCK = icon('<path fill-rule="evenodd" d="M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20Zm1.1 4.6v5.6l3 3-1.6 1.6-3.6-3.7V6.6Z"/>');
const TROPHY = icon('<path d="M6.5 2.5h11v1.7h3.7v2.6c0 3-1.8 5-4.5 5.3a5.6 5.6 0 0 1-3.3 2.7v2.7h2.3a1.5 1.5 0 0 1 1.5 1.5v1.9H6.8V19a1.5 1.5 0 0 1 1.5-1.5h2.3v-2.7a5.6 5.6 0 0 1-3.3-2.7C4.6 11.8 2.8 9.8 2.8 6.8V4.2h3.7ZM4.7 6.1v.7c0 1.6.7 2.7 1.9 3.2a9 9 0 0 1-.1-1.5V6.1Zm12.8 0v2.4c0 .5 0 1-.1 1.5 1.2-.5 1.9-1.6 1.9-3.2v-.7Z"/>');
const PLUS = icon('<path d="M10.6 4h2.8v6.6H20v2.8h-6.6V20h-2.8v-6.6H4v-2.8h6.6Z"/>');

/** "Resets in 2d 5h" from `resets_at`; null when it isn't a date or has passed. */
export function resetText(resetsAt, now = Date.now()) {
    const minutes = Math.trunc((Date.parse(resetsAt) - now) / 60_000);
    if (!(minutes > 0)) return null;
    const days = Math.floor(minutes / 1440), hours = Math.floor(minutes % 1440 / 60);
    if (days) return hours ? `Resets in ${days}d ${hours}h` : `Resets in ${days}d`;
    return hours ? `Resets in ${hours}h` : `Resets in ${minutes}m`;
}

/** "Ana Bright" → "Ana B." so the narrow podium keeps a readable name. */
export function shortName(name) {
    const parts = String(name || '').split(' ').filter(Boolean);
    return parts.length > 1 ? `${parts[0]} ${Array.from(parts.at(-1))[0]}.` : String(name || '');
}

function avatar(entry) {
    const initial = (Array.from(String(entry.name || ''))[0] || '').toUpperCase();
    return `<span class="game-board-avatar" aria-hidden="true">${mediaImageMarkup(entry.picture_url, { initials: initial }) || `<span class="media-initials">${escape(initial)}</span>`}</span>`;
}

function place(rank, entry, isMe) {
    const label = ['First place', 'Second place', 'Third place'][rank - 1];
    const name = entry ? (isMe ? 'You' : shortName(entry.name)) : 'Open';
    return `<div class="game-board-place place-${rank}${entry ? '' : ' open'}" role="img" aria-label="${escape(entry ? `${label}: ${isMe ? 'You' : entry.name}, ${entry.score} points` : `${label}: open`)}">
        <span class="game-board-photo">${entry ? avatar(entry) : '<span class="game-board-avatar">?</span>'}${rank === 1 && entry ? '<i>\u{1F451}</i>' : ''}</span>
        <b>${escape(name)}</b><strong>${entry ? escape(entry.score) : '&nbsp;'}</strong><span class="game-board-pedestal">${rank}</span></div>`;
}

function row(entry, isMe) {
    return `<li class="game-board-row${isMe ? ' me' : ''}"><span class="game-board-rank">${escape(entry.rank)}</span>${avatar(entry)}<span class="game-board-name">${escape(entry.name)}</span>${isMe ? '<em>You</em>' : ''}<strong>${escape(entry.score)}</strong></li>`;
}

export function leaderboardMarkup(board, userId, now = Date.now()) {
    const entries = (board.entries || []).slice(0, 100);
    const me = String(userId || board.me?.user_id || '');
    const isMe = entry => Boolean(me) && String(entry?.user_id || '') === me;
    const resets = resetText(board.resets_at, now);
    const header = `<header class="game-board-header"><h2>Leaderboard</h2>${resets ? `<span class="game-board-reset">${CLOCK}${resets}</span>` : ''}<p>Your school and contacts, this week</p></header>`;
    if (!entries.length) {
        return `${header}<div class="game-board-empty"><span>${TROPHY}</span><b>No scores yet this week</b><p>Play first and take the top spot.</p></div>`;
    }
    const top = entries.slice(0, 3);
    const podium = [2, 1, 3].map(rank => {
        const entry = top.find(item => Number(item.rank) === rank);
        return place(rank, entry, isMe(entry));
    }).join('');
    let own = '';
    if (!board.me) {
        own = `<li class="game-board-spot"><span>${PLUS}</span><div><b>Your spot</b><small>Play to get on the board</small></div></li>`;
    } else if (!entries.some(entry => String(entry.user_id) === String(board.me.user_id))) {
        own = `<li class="game-board-gap" aria-hidden="true">• • •</li>${row(board.me, true)}`;
    }
    const rows = entries.slice(3).map(entry => row(entry, isMe(entry))).join('') + own;
    return `${header}<div class="game-board-podium">${podium}</div>${rows ? `<ol>${rows}</ol>` : ''}`;
}
