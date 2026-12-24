// "It's time — add to the Hangout" above a room's message box
// (ChatPlanMementoPromptCard, ChatPlanRoomModel's prompt). Loaded once a room
// has a plan.
import { addedPics } from "./plan-card.js";
import { escapeChatHTML as esc } from "./models.js";

/** PlanMementoPromptPolicy: from 30 minutes before an exact time until that day ends: when the prompt starts and stops. */
export function promptTimes(plan) {
    const at = plan?.status === "active" && plan.when?.kind === "exact" ? Date.parse(plan.when.at) : NaN;
    return Number.isFinite(at) ? [at - 30 * 60_000, new Date(at).setHours(24, 0, 0, 0)] : null;
}

const markup = ({ activity }) => `<section class="chat-plan-prompt" aria-label="It's time. Add to the Hangout for ${esc(activity.label)}">
    <i aria-hidden="true">${esc(activity.emoji)}</i>
    <div><strong>It's time — add to the Hangout</strong><button type="button" data-plan-prompt="later">Not now</button></div>
    <button type="button" data-plan-prompt="take">Take it now</button></section>`;

/**
 * @param {object} room
 * @param {Element} room.slot where the card goes
 * @param {() => object[]} room.messages the room's messages, oldest first
 * @param {(items: object[], visible: object[]) => Map|undefined} room.cards the plan cards of some rows (plan-card.js)
 * @param {(planId: string) => void} room.add opens the Hangout to add a pic
 * @returns {() => void} draws the card, or takes it away
 */
export function createPlanPrompt({ slot, messages, cards, userId, enabled, add }) {
    let shown = null, drawn = "", timer;

    // The plan the newest plan message is about. Who may see it (blocks, a plan
    // that moved) is the card's own rule, so that message stands in for a card
    // that may not be loaded.
    function currentPlan() {
        const items = enabled() ? messages() : [];
        const newest = items.findLast((m) => m.plan_id && m.kind === "system" && m.status === "active" && m.plan_message_role);
        if (!newest) return null;
        const row = { ...newest, plan_message_role: "card" };
        const card = cards([...items, row], [row])?.get(row.id);
        return card?.plan && !card.moved && !addedPics(items, row.plan_id, userId()) ? card.plan : null;
    }

    // "Not now", or used: kept per plan and time, so a changed time may ask again.
    const closedKey = () => `valid:plan-prompts:${userId()}`;
    const planKey = (plan) => `${plan.id}|${Date.parse(plan.when.at)}`;
    function closed() {
        try { return JSON.parse(localStorage.getItem(closedKey())) || []; } catch { return []; }
    }

    function render() {
        clearTimeout(timer);
        const plan = currentPlan(), times = promptTimes(plan), now = Date.now();
        const next = times?.find((time) => time > now);
        if (next) timer = setTimeout(render, Math.min(next - now, 86_400_000));
        shown = times && now >= times[0] && now < times[1] && !closed().includes(planKey(plan)) ? plan : null;
        const html = shown ? markup(shown) : "";
        if (html !== drawn) slot.innerHTML = drawn = html;
    }

    slot.addEventListener("click", (event) => {
        const answer = event.target.closest("[data-plan-prompt]")?.dataset.planPrompt;
        if (!answer || !shown) return;
        const { id } = shown;
        try {
            localStorage.setItem(closedKey(), JSON.stringify([...closed(), planKey(shown)].slice(-200)));
        } catch { /* It may ask again next time. */ }
        render();
        if (answer === "take") add(id);
    });
    return render;
}
