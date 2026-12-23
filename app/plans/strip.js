// WhosDownStripModel: only the viewer's authorized response is grouped.
// Four people and an overflow circle replace five when there are more.
import { serverClock } from "../server-clock.js";
import { escapeChatHTML as esc, safeMediaURL } from "../chat/models.js";
import { activities, whenText } from "./model.js";

// WhosDownStartButton uses hand.wave.fill, drawn here for the web.
const wave = `<span class="pl-wave" aria-hidden="true"><svg width="28" height="28" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
    <path fill="currentColor" transform="rotate(-25 12 12)" d="M7.4 14V5.4a1.2 1.2 0 0 1 2.4 0v5.1a.35.35 0 0 0 .7 0V3.7a1.2 1.2 0 0 1 2.4 0v6.8a.35.35 0 0 0 .7 0V4.8a1.2 1.2 0 0 1 2.4 0v6.5a.35.35 0 0 0 .7 0V7.6a1.15 1.15 0 0 1 2.3 0v7.8a6.4 6.4 0 0 1-6.5 6.5c-2.7 0-4.4-1.2-5.9-3.4l-3.2-5.1a1.35 1.35 0 0 1 2.2-1.5l1.8 2.1Z"/>
    <path fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" d="M16 2a9 9 0 0 1 5 5M3 17a9 9 0 0 0 5 5"/>
</svg></span>`;

const date = card => Date.parse(card.created_at) || 0;
const newest = (a,b) => date(b) - date(a);
const validId = id => typeof id === "string" && /^[a-zA-Z0-9_-]{1,80}$/.test(id);
// Hangout circles outlive the invitation: the last picture has its own day.
export const expiry = card => card.hangout
    ? (card.hangout.newest_at ? Date.parse(card.hangout.newest_at) + 86400000 : Infinity)
    : (card.open_until ? Date.parse(card.open_until) : Infinity);
export const live = card => expiry(card) > serverClock.now();
export const friend = card => !card.mine && !card.hangout && ["open","asked"].includes(card.viewer_state);
export const destination = card => card.hangout ? "hangout" : friend(card) ? "friend" : "plan";
export const title = card => card.hangout?.title || card.headline || card.activity?.label || "Hangout";

export function cardsForViewer(data,viewer,blocked = new Set()) {
    if (!Array.isArray(data?.plans)) return null;
    const seen = new Set();
    // Up to 50 open plans, plus albums inserted among them by the server.
    // Only the five visible circles render until the viewer asks for more.
    const plans = data.plans.filter(card => {
        const organizer = card?.organizer?.user_id;
        if (!validId(card?.plan_id) || !validId(organizer) || seen.has(card.plan_id) || !live(card)) return false;
        if (card.in != null && !Array.isArray(card.in)) return false;
        if (blocked.has(organizer) || card.in?.some(p => !p || blocked.has(p.user_id))) return false;
        if (!!card.mine !== (organizer === viewer)) return false;
        if (!card.hangout && !card.mine && !friend(card)) return false;
        seen.add(card.plan_id);
        return true;
    });
    return {plans,open_plans_left:data.open_plans_left};
}

export function circles(cards) {
    const liveCards = cards.filter(live);
    // Hangout-aware servers order unseen and seen albums separately.
    if (!liveCards.some(c=>c.hangout)) liveCards.sort(newest);
    const mine = [], groups = new Map();
    for (const card of liveCards) {
        if (card.mine) { mine.push(card); continue; }
        const key = card.hangout ? "album:"+card.plan_id : card.organizer.user_id;
        if (!groups.has(key)) groups.set(key,[]);
        groups.get(key).push(card);
    }
    const all = [...groups.values()];
    if (mine.length) all.unshift(mine);
    return all;
}

export function friendCards(cards,person) {
    return cards.filter(card => live(card) && friend(card) && card.organizer.user_id === person).sort(newest);
}

const who = card => card.mine ? "You" : card.hangout?.title || card.organizer.first_name || card.organizer.username || "Friend";
const when = card => card.hangout ? "📸 "+(card.hangout.pics || 0) : whenText(card.when) || "Soon";
const picture = (card,api) => {
    const src = safeMediaURL(card.shot?.image_url,api);
    return `<span class="pl-art" aria-hidden="true">${esc(card.activity?.emoji || activities.other[0])}${src ? `<img src="${esc(src)}" alt="" decoding="async" loading="lazy">` : ""}</span>`;
};

export function allPlans(cards,api) {
    return circles(cards).flat().map(card => `<button type="button" class="pl-row" data-plan="${destination(card)}" data-id="${esc(card.plan_id)}">
        ${picture(card,api)}<span class="pl-summary">${esc(title(card))}<small>${esc(when(card))}</small></span></button>`).join("");
}

export function stripItems(data,api,chats = false) {
    if (!data) return [];
    const groups = circles(data.plans), items = [];
    function add(key,id,label,visual,name,detail = "") {
        items.push({key:"down:"+key+":"+id,html:`<button type="button" class="pl-bubble" aria-label="${esc(label)}"
            ${chats ? "data-down" : "data-plan"}="${key}" data-id="${esc(id)}">
            ${visual}<span>${esc(name)}</span>${detail ? `<small>${esc(detail)}</small>` : ""}</button>`});
    }
    if (chats && data.open_plans_left > 0) add("start","","Who's down?",wave,"Who's down?");
    const shown = groups.length > 5 ? groups.slice(0,4) : groups;
    for (const group of shown) {
        const card = group[0], more = group.length - 1;
        const description = card.hangout ? "Hangout, "+title(card) : card.headline || who(card)+", "+title(card);
        const label = [description,when(card),more ? more+" more "+(more === 1 ? "plan" : "plans") : ""].filter(Boolean).join(", ");
        const visual = `<span class="pl-ring${card.hangout && !card.hangout.unseen ? " seen" : ""}">${picture(card,api)}
            ${more ? `<b>+${more}</b>` : ""}${card.shot?.image_url && card.activity?.emoji ? `<i>${esc(card.activity.emoji)}</i>` : ""}</span>`;
        add(card.mine && more ? "mine" : destination(card),card.plan_id,label,visual,who(card),when(card));
    }
    const count = groups.length - shown.length;
    if (count) add("all","","Who's down? "+count+" more people",`<span class="pl-wave">+${count}</span>`,"Who's down?");
    return items;
}

export function inboxCard(cards,api) {
    const card = cards.filter(c=>live(c) && friend(c)).sort(newest)[0];
    if (!card) return "";
    return `<button type="button" data-down="friend" data-id="${esc(card.plan_id)}">${picture(card,api)}
        <span>${esc(title(card))}<small>${esc(when(card))}</small></span></button>
        <button type="button" data-down="join" data-id="${esc(card.plan_id)}">I'm in</button>
        <button type="button" data-down="hide" data-id="${esc(card.plan_id)}" aria-label="Not now">×</button>`;
}

let styles;
export function ensureStyles() {
    return styles ||= new Promise((resolve,reject) => {
        const link = document.createElement("link");
        link.href = new URL("./styles.css", import.meta.url).href;
        link.rel = "stylesheet";
        link.onload = resolve;
        link.onerror = () => { styles = null; link.remove(); reject(new Error()); };
        document.head.append(link);
    });
}
