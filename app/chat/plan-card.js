import { uiIcon } from "../ui-icons-more.js";
import { whenText } from "../plans/when.js";
import { escapeChatHTML as esc, safeMediaURL } from "./models.js";

// ChatPlanTimeline: the newest card owns the controls, but an update can
// arrive on any notice, including one outside the rendered message window.
export function planCards(messages, chat, viewer, blocked, visible, allowed) {
    const cards = new Map(), latest = new Map(), result = new Map();
    if (!viewer || !chat?.id || chat.status !== "active" || chat.membership_status !== "accepted" || chat.has_viewer_blocked_member) return result;
    const wanted = new Set();
    for (const m of visible) {
        if (m?.plan_message_role === "card" && m.plan_id) wanted.add(m.plan_id);
    }
    if (!wanted.size) return result;
    for (const m of messages) {
        if (!wanted.has(m.plan_id) || m.kind !== "system" || m.chat_id !== chat.id || m.status !== "active" ||
            !["card", "notice", "recap"].includes(m.plan_message_role)) continue;
        if (m.plan_message_role === "card" && (!cards.has(m.plan_id) || m.room_sequence > cards.get(m.plan_id).room_sequence)) cards.set(m.plan_id, m);
        if (!m.plan) continue;
        const prior = latest.get(m.plan_id), time = Date.parse(m.plan.updated_at);
        if (!prior || time > prior.time || (time === prior.time && m.room_sequence > prior.source.room_sequence)) {
            latest.set(m.plan_id, { source: m, time });
        }
    }
    for (const [id, row] of cards) {
        const entry = latest.get(id);
        if (!allowed(entry?.source || row)) continue;
        if (!entry) {
            result.set(row.id, { legacy: true });
            continue;
        }
        const p = entry.source.plan;
        if (!Number.isFinite(entry.time) || p.id !== id || !p.activity?.label || !p.chat_id || !p.organizer_user_id ||
            !["active", "cancelled", "expired"].includes(p.status) || !Array.isArray(p.participants) ||
            blocked(p.organizer_user_id) || p.participants.some(person => !person?.user_id || blocked(person.user_id))) continue;
        if (!p.participants.some(person => person.user_id === viewer)) {
            // Only ten names travel with the message. Larger groups can still
            // use the existing server-checked detail page, never inline data.
            if (p.participants.length === 10 && p.participant_count > 10) result.set(row.id, { legacy: true });
            continue;
        }
        const suggestion = p.time_suggestion;
        const proposal = suggestion?.id && suggestion.user_id && !blocked(suggestion.user_id) && whenText(suggestion.when) ? suggestion : null;
        result.set(row.id, { plan: p, moved: p.chat_id !== chat.id, proposal, owner: p.organizer_user_id === viewer });
    }
    return result;
}

// Never put detail-only fields or stale participants, places or photos on
// a newer chat snapshot. The detail endpoint has its own response shape.
export function cardFromDetail(p, previous) {
    const { id, activity, status, chat_id, updated_at, kind, when, where, participants } = p;
    const proposal = previous.time_suggestion;
    return { id, activity, status, chat_id, updated_at, kind, when, where,
        organizer_user_id: p.organizer.user_id, participants: participants.slice(0, 10).map(({ user_id, first_name }) => ({ user_id, first_name })),
        participant_count: participants.length, shot: p.whos_down?.shot, memento_count: p.memento_messages?.length || 0,
        time_suggestion: proposal && previous.updated_at === updated_at && p.time_suggestions?.some(item => item.id === proposal.id) ? proposal : null };
}

// ChatPlanTimeline.mementoCounts: the pics this person added to a plan here.
export function addedPics(messages, planId, viewer) {
    return messages.filter(m => m.plan_memento?.plan_id === planId && m.status === "active" && String(m.sender_user_id) === String(viewer)).length;
}

// PlanMementoLimit.perPerson. The server has the last word.
const MOST_PICS = 20;

// hangout is null while adding is off, else { pics, explains }: how many the
// person added, and whether to say what a Hangout is (once per account).
function hangoutButton({ pics }) {
    if (pics >= MOST_PICS) return `<span>${uiIcon("checkmark-circle-filled")}In the Hangout</span>`;
    return `<button type="button" data-chat-plan-action="hangout">${pics ? "Add another" : "Add to the Hangout"}</button>`;
}
function hangoutTip({ pics, explains }) {
    if (pics) return "";
    return explains() ? `<small class="chat-plan-tip">Everyone's pics from the plan go into one Hangout.
        <button type="button" data-chat-plan-tip aria-label="Got it">${uiIcon("close")}</button></small>`
        : "<small>📸 Add your pic to the Hangout when you're there</small>";
}

export function planCardMarkup(card, api, hangout) {
    const { plan, moved, proposal, owner } = card;
    const { emoji, label } = plan.activity;
    const active = plan.status === "active";
    const start = '<div class="chat-plan-live">';
    if (moved) return start + `<strong>Moved to the ${esc(emoji)} ${esc(label)} chat</strong>
        ${active ? '<button type="button" data-chat-plan-action="moved">Open</button>' : ""}</div>`;
    const ended = plan.status === "cancelled" ? "This plan was cancelled" : "This plan has ended";
    if (!active) return start + `<strong>${esc(emoji)} ${esc(label)}</strong><span>${ended}</span></div>`;
    const image = safeMediaURL(plan.shot?.image_url, api);
    const invite = plan.participant_count < 50;
    const names = plan.participants.map(person => person.first_name).filter(Boolean).join(", ");
    const title = `<header><button type="button" data-chat-plan-action="detail" aria-label="View plan · ${esc(label)}">
        ${image ? `<img src="${esc(image)}" alt="" loading="lazy">` : `<i aria-hidden="true">${esc(emoji)}</i>`}
        <span><strong>${esc(label)}</strong><small>${esc(names)}</small></span>${uiIcon("next")}</button>
        ${invite ? `<button type="button" data-chat-plan-action="invite" aria-label="Invite friends">${uiIcon("plus")}</button>` : ""}</header>`;
    const confirm = proposal && owner;
    return start + title + `<span>${uiIcon("calendar")}${esc(whenText(plan.when))}${plan.when?.confirmed ? " · set" : ""}</span>
        ${plan.where ? `<span>${uiIcon("place")}${esc(plan.where)}</span>` : ""}
        ${proposal ? `<small>${esc(proposal.first_name || "Someone")} suggested ${esc(whenText(proposal.when))}?</small>` : hangout ? hangoutTip(hangout) : ""}
        <div class="chat-plan-actions"><button type="button" data-chat-plan-action="${confirm ? "confirm" : "time"}">${confirm ? "Sounds good" : plan.when?.confirmed ? "Change time" : "Figure out when"}</button>
            ${hangout ? hangoutButton(hangout) : ""}</div></div>`;
}
