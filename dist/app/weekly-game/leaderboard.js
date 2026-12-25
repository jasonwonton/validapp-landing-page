// The weekly game's leaderboard, ported from iOS GameLeaderboardView: title
// and reset time, a raised podium for the top three, card rows below it, this
// player's row in peach, and their open spot when they haven't played.
import { uiIcon } from "../ui-icons-more.js";
import { mediaImageMarkup } from '../media-url.js';

const escape = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
// SF Symbols clock.fill, trophy.fill and plus.
const CLOCK = uiIcon("clock-filled");
const TROPHY = uiIcon("trophy");
const PLUS = uiIcon("plus");

/** "Resets in 2d 5h" from `resets_at`; null when it isn't a date or has passed. */
export function resetText(resetsAt, now = Date.now()) {
    const minutes = Math.trunc((Date.parse(resetsAt) - now) / 60_000);
    if (!(minutes > 0)) return null;
    const days = Math.floor(minutes / 1440), hours = Math.floor(minutes % 1440 / 60);
    if (days) return hours ? `Resets in ${days}d ${hours}h` : `Resets in ${days}d`;
    return hours ? `Resets in ${hours}h` : `Resets in ${minutes}m`;
}

/** What a board shows for a score (iOS ScoreText): our server's own text for it where there is one, like a race's time,
 *  in one short line. Null for anything else, and the number stands there. The number still ranks. */
export const scoreText = text => typeof text === 'string' && text.trim() && Array.from(text).length <= 10 && !/[\n\v\f\r\x85\u2028\u2029]/.test(text) ? text : null;

/** "Ana Bright" → "Ana B." so the narrow podium keeps a readable name. */
export function shortName(name) {
    const parts = String(name || '').split(' ').filter(Boolean);
    return parts.length > 1 ? `${parts[0]} ${Array.from(parts.at(-1))[0]}.` : String(name || '');
}

export function avatar(entry) {
    const initial = (Array.from(String(entry.name || ''))[0] || '').toUpperCase();
    return `<span class="game-board-avatar" aria-hidden="true">${mediaImageMarkup(entry.picture_url, { initials: initial }) || `<span class="media-initials">${escape(initial)}</span>`}</span>`;
}

function place(rank, entry, isMe) {
    const label = ['First place', 'Second place', 'Third place'][rank - 1];
    const name = entry ? (isMe ? 'You' : shortName(entry.name)) : 'Open';
    return `<div class="game-board-place place-${rank}${entry ? '' : ' open'}" role="img" aria-label="${escape(entry ? `${label}: ${isMe ? 'You' : entry.name}, ${scoreText(entry.score_text) ?? `${entry.score} points`}` : `${label}: open`)}">
        <span class="game-board-photo">${entry ? avatar(entry) : '<span class="game-board-avatar">?</span>'}${rank === 1 && entry ? '<i>\u{1F451}</i>' : ''}</span>
        <b>${escape(name)}</b><strong>${entry ? escape(scoreText(entry.score_text) ?? entry.score) : '&nbsp;'}</strong><span class="game-board-pedestal">${rank}</span></div>`;
}

function row(entry, isMe) {
    return `<li class="game-board-row${isMe ? ' me' : ''}"><span class="game-board-rank">${escape(entry.rank)}</span>${avatar(entry)}<span class="game-board-name">${escape(entry.name)}</span>${isMe ? '<em>You</em>' : ''}<strong>${escape(scoreText(entry.score_text) ?? entry.score)}</strong></li>`;
}

/** `title`: "Leaderboard" over it. `joins`: whether a round played here can put this player on it. */
export function boardMarkup(board, userId, { now = Date.now(), title = false, joins = true } = {}) {
    const entries = (board.entries || []).slice(0, 100);
    const me = String(userId || board.me?.user_id || '');
    const isMe = entry => Boolean(me) && String(entry?.user_id || '') === me;
    const resets = resetText(board.resets_at, now);
    const header = `<header class="game-board-header">${title ? '<h2>Leaderboard</h2>' : ''}${resets ? `<span class="game-board-reset">${CLOCK}${resets}</span>` : ''}<p>Your school and contacts, this week</p></header>`;
    if (!entries.length) {
        return `${header}<div class="game-board-empty"><span>${TROPHY}</span><b>No scores yet this week</b>${joins ? '<p>Play first and take the top spot.</p>' : ''}</div>`;
    }
    const top = entries.slice(0, 3);
    const podium = [2, 1, 3].map(rank => {
        const entry = top.find(item => Number(item.rank) === rank);
        return place(rank, entry, isMe(entry));
    }).join('');
    let own = '';
    if (!board.me) {
        if (joins) own = `<li class="game-board-spot"><span>${PLUS}</span><div><b>Your spot</b><small>Play to get on the board</small></div></li>`;
    } else if (!entries.some(entry => String(entry.user_id) === String(board.me.user_id))) {
        own = `<li class="game-board-gap" aria-hidden="true">• • •</li>${row(board.me, true)}`;
    }
    const rows = entries.slice(3).map(entry => row(entry, isMe(entry))).join('') + own;
    return `${header}<div class="game-board-podium">${podium}</div>${rows ? `<ol>${rows}</ol>` : ''}`;
}

/** Who is just above and below a player after a round (iOS CameraGamePlaceCard): the place, the photo, the first name and
 *  the score. Inside a button, so it's read out by `spoken`. */
export const nearMarkup = (entries, userId) => entries.map(entry => {
    const isMe = String(entry.user_id) === String(userId);
    return `<span class="weekly-game-neighbor${isMe ? ' me' : ''}"><i>${escape(entry.rank)}</i>${avatar(entry)}<span><small>${escape(isMe ? 'You' : String(entry.name || '').trim().split(/\s+/)[0])}</small><strong>${escape(scoreText(entry.score_text) ?? entry.score)}</strong></span></span>`;
}).join('');
export const spoken = (entry, userId) => `Rank ${entry.rank}, ${String(entry.user_id) === String(userId) ? 'You' : entry.name}, ${scoreText(entry.score_text) ?? `${entry.score} points`}`;
