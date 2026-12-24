// WhosDownStripModel: only the viewer's authorized response is grouped.
// Four people and an overflow circle replace five when there are more.
import { serverClock } from "../server-clock.js";
import { uiIcon } from "../ui-icons-more.js";
import { escapeChatHTML as esc, safeMediaURL } from "../chat/models.js";
import { activities, shortWhen, whenText } from "./model.js";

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

const person = card => card.mine ? "You" : card.organizer.first_name || card.organizer.username || "Friend";
const who = card => !card.mine && card.hangout?.title || person(card);
const when = card => card.hangout ? "📸 "+(card.hangout.pics || 0) : shortWhen(card.when);
export function joinedLine(card) {
    const names = (card.in || []).map(p => p.first_name?.trim() || p.username || "Someone");
    if (names.length < 2) return names.length ? names[0]+" is in" : "";
    return names.length === 2 ? names.join(" and ")+" are in" : names.slice(0,2).join(", ")+" and "+(names.length-2)+" more are in";
}
export const detailLine = card => [whenText(card.when),joinedLine(card)].filter(Boolean).join(" · ");
const picture = (card,api) => {
    const src = safeMediaURL(card.shot?.image_url,api);
    return `<span class="pl-art" aria-hidden="true">${esc(card.activity?.emoji || activities.other[0])}${src ? `<img src="${esc(src)}" alt="" decoding="async" loading="lazy">` : ""}</span>`;
};

// WhosDownAllSheet: one row per plan, in the strip's order.
export function allPlans(cards,api) {
    return `<div class="pl-all">${circles(cards).flat().map(card => {
        const what = [card.activity?.emoji,card.activity?.label].filter(Boolean).join(" ") || "Hangout";
        return `<button type="button" class="pl-all-row" data-plan="${destination(card)}" data-id="${esc(card.plan_id)}">
        ${picture(card,api)}<span class="pl-summary">${esc(person(card))}<small>${esc(what+" · "+shortWhen(card.when))}</small></span>${uiIcon("next")}</button>`;
    }).join("")}</div>`;
}

export function stripItems(data,api) {
    if (!data) return [];
    const groups = circles(data.plans), items = [];
    function add(key,id,label,visual,name,detail = "",hint = "") {
        items.push({key:"down:"+key+":"+id,html:`<button type="button" class="pl-bubble" aria-label="${esc(label)}"${hint ? ` aria-description="${esc(hint)}"` : ""}
            data-down="${key}" data-id="${esc(id)}">
            ${visual}<span>${esc(name)}</span><small>${esc(detail) || "&nbsp;"}</small></button>`});
    }
    const shown = groups.length > 5 ? groups.slice(0,4) : groups;
    for (const group of shown) {
        const card = group[0], more = group.length - 1;
        const label = [card.headline || title(card),detailLine(card),more ? more+" more" : ""].filter(Boolean).join(", ");
        const visual = `<span class="pl-ring${card.hangout && !card.hangout.unseen ? " seen" : ""}">${picture(card,api)}
            <i aria-hidden="true">${esc(card.activity?.emoji || activities.other[0])}</i>${more ? `<b aria-hidden="true">+${more}</b>` : ""}</span>`;
        add(card.mine && more ? "mine" : destination(card),card.plan_id,label,visual,who(card),when(card),
            card.hangout ? "Opens the Hangout" : card.mine ? "Opens your plan" : "Opens it full screen");
    }
    const count = groups.length - shown.length;
    if (count) add("all","","Who's down? "+count+(count === 1 ? " more person" : " more people"),`<span class="pl-ring pl-more"><span>+${count}</span></span>`,"Who's down?");
    return items;
}

export function inboxCard(cards,api) {
    const card = cards.filter(c=>live(c) && friend(c)).sort(newest)[0];
    if (!card) return "";
    return `<button type="button" data-down="friend" data-id="${esc(card.plan_id)}" aria-description="Opens it full screen">${picture(card,api)}
        <span><span class="pl-headline">${esc(title(card))}</span><small>${esc(detailLine(card))}</small></span></button>
        <button type="button" data-down="join" data-id="${esc(card.plan_id)}">I'm in</button>
        <button type="button" data-down="hide" data-id="${esc(card.plan_id)}" aria-label="Not now">${uiIcon("close")}</button>`;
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
