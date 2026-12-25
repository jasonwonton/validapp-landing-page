// The invite sheet part way through a round, and "3 people voted for Sam" on
// its rows (iOS PlayMidRoundInvite.swift, InviteVotesWaiting.swift).
// app.js calls offer() once a round has enough polls done and there is a
// contact to invite. Without contacts nothing shows, as on an iPhone with
// Contacts off.

import { createFeatureRequest } from "../feature-request.js";
import { ensurePlayExtrasStylesheet } from "./stylesheet.js";

// The sheet opens in its usual order when the counts take longer than this.
const VOTES_WAIT_MS = 1200;

const handledKey = (userId) => `valid:play:midround-invite:${userId}`;

/** PlayMidRoundInvite.roundKey: the round's question ids. */
export const roundKey = (questions) => (questions || []).map((question) => String(question.id)).sort().join(",");

/** InviteVotesWaiting.label. */
export function votesWaitingLabel(voters, firstName) {
    if (!(voters > 0) || !firstName) return "";
    return voters >= 2 ? `${voters} people voted for ${firstName}` : `Someone voted for ${firstName}`;
}

/** The answer's counts by lowercased phone hash; null when the switch is off. */
export function decodeVotesWaiting(answer) {
    if (!Array.isArray(answer?.votes_waiting)) return null;
    return new Map(answer.votes_waiting.filter((row) => Number(row?.voters) > 0 && row.phone_number)
        .map((row) => [String(row.phone_number).toLowerCase(), Number(row.voters)]));
}

/** How many different people voted lately for each contact not on Valid, by phone hash; null when that can't be had. */
export async function readVotesWaiting({ getAPI, demoMode, userId }) {
    const request = createFeatureRequest({ getAPI, demoMode, loadDemo: () => import("./demo.js") });
    return request(`/users/${encodeURIComponent(userId)}/contacts/votes-waiting`).then(decodeVotesWaiting).catch(() => null);
}

/** InviteVotesWaiting.apply: people with votes waiting first, most first; the rest keep their order. */
export function applyVotesWaiting(voters, contacts) {
    if (!voters?.size) return contacts;
    return contacts.map((contact) => {
        const hit = [contact.phone_number, contact.hashed_phone_number].filter(Boolean).map((key) => voters.get(String(key).toLowerCase())).find(Boolean);
        return { ...contact, voters_waiting: hit || 0 };
    }).sort((first, second) => second.voters_waiting - first.voters_waiting);
}

/** The invite sheet's people, in the order it opens with: votes waiting first, with their words. */
export async function withVotesWaiting({ getAPI, demoMode, userId, contacts, firstName }) {
    ensurePlayExtrasStylesheet();
    const voters = await Promise.race([readVotesWaiting({ getAPI, demoMode, userId }), new Promise((resolve) => setTimeout(resolve, VOTES_WAIT_MS, null))]);
    return applyVotesWaiting(voters, contacts).map((contact) => ({ ...contact, votes_label: votesWaitingLabel(contact.voters_waiting, firstName(contact)) }));
}

let opening = false;

/**
 * @param {object} context
 * @param {() => object} context.getAPI
 * @param {string} context.userId
 * @param {object[]} context.questions the round on screen
 * @param {(contact: object) => string} context.firstName
 * @param {object[]} context.contacts who can be invited, in the invite sheet's order
 * @param {() => boolean} context.current the same card is still waiting for an answer
 * @param {(contacts: object[]) => void} context.open
 */
export async function offer({ getAPI, demoMode, userId, questions, contacts, firstName, current, open }) {
    if (opening) return;
    const round = roundKey(questions);
    try { if (localStorage.getItem(handledKey(userId)) === round) return; } catch (_) { /* Offered again after a reload. */ }
    if (offer.round === `${userId}:${round}`) return;
    opening = true;
    try {
        const ordered = await withVotesWaiting({ getAPI, demoMode, userId, contacts, firstName });
        if (!current()) return;
        offer.round = `${userId}:${round}`;
        try { localStorage.setItem(handledKey(userId), round); } catch (_) { /* memory only */ }
        open(ordered);
    } finally { opening = false; }
}
