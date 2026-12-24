import { joinedLine, title } from "./strip.js";
import { albumViews } from "./album-swap.js";
import { uiIcon } from "../ui-icons.js";
import { escapeChatHTML as esc, safeMediaURL } from "../chat/models.js";
import { actions, activities, albumMedia, reviewTitle, selectionLimit, times, whenText } from "./model.js";

export const shortName = person => person?.first_name?.trim() || person?.username || "Someone";
const activity = row => row.activity?.text || row.activity?.label || "Hangout";
const emoji = row => row.activity?.emoji ? esc(row.activity.emoji) : uiIcon("camera");
const labelled = row => (row.activity?.emoji ? esc(row.activity.emoji)+" " : "")+esc(activity(row));
const src = (url,api) => esc(safeMediaURL(url,api));
const disabled = value => value ? " disabled" : "";
const idAttr = value => `data-id="${esc(value)}"`;
export const action = (key, label, style = "", id = "", off = false, icon = "") =>
    `<button type="button" data-plan="${key}" ${idAttr(id)} class="pl-button ${style}"${disabled(off)}>${icon ? uiIcon(icon) : ""}${esc(label)}</button>`;
const tip = text => text ? `<p class="pl-tip">${esc(text)}</p>` : "";
const heading = text => `<h3>${esc(text)}</h3>`;
const screenTitle = text => `<p class="pl-title" aria-hidden="true">${esc(text)}</p>`;
const pinIcon = '<svg class="ui-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 21s-6.5-5.6-6.5-11a6.5 6.5 0 0 1 13 0c0 5.4-6.5 11-6.5 11Z"/><circle cx="12" cy="10" r="2.4"/></svg>';
const calendarIcon = '<svg class="ui-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3.5" y="5" width="17" height="15.5" rx="3"/><path d="M3.5 10h17M8 3v4M16 3v4"/></svg>';
const linkIcon = '<svg class="ui-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10 14a4 4 0 0 0 5.7 0l3.1-3.1a4 4 0 0 0-5.7-5.7l-1.5 1.5M14 10a4 4 0 0 0-5.7 0l-3.1 3.1a4 4 0 0 0 5.7 5.7l1.5-1.5"/></svg>';
const cancelIcon = '<svg class="ui-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9.5"/><path d="m8.5 8.5 7 7M15.5 8.5l-7 7"/></svg>';
const leaveIcon = '<svg class="ui-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="9.5" cy="4" r="1.8" fill="currentColor" stroke="none"/><path d="M9.5 8.5v5.5l3 2.5 1 5M9.5 14l-1.5 4-3 3.5M5 13l1-3.5 3.5-1 3 3 2.5.5M16 7h5.5m-2.3-2.3L21.5 7l-2.3 2.3"/></svg>';
const schoolIcon = '<svg class="ui-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3.5 9 12 4l8.5 5ZM5.5 9.5v7.5M9.8 9.5v7.5M14.2 9.5v7.5M18.5 9.5v7.5M3.5 19.5h17"/></svg>';

// PlanInviteCopy.names: "Maya", "Maya and Alex", "Maya, Jaden and Alex".
export function nameList(names) {
    return names.length < 2 ? names[0] || "" : names.slice(0,-1).join(", ")+" and "+names.at(-1);
}
// PlanAvatarStack.label: "You and Noah", "You, Maya and 2 others".
function stackLabel(names) {
    if (names.length < 3) return names.join(" and ");
    return names.slice(0,2).join(", ")+" and "+(names.length === 3 ? names[2] : names.length-2+" others");
}
const face = (person,api,style = "") => {
    const url = src(person?.profile_picture_url,api);
    return `<span class="pl-face ${style}" aria-hidden="true">${url ? `<img src="${url}" alt="" decoding="async">` : esc([...shortName(person)][0].toUpperCase())}</span>`;
};
const stack = (people,api) => `<span class="pl-stack">${people.slice(0,3).map(p=>face(p,api)).join("")}</span>`;
const you = (person,viewer) => person.user_id === viewer ? "You" : shortName(person);
const fact = (icon,text) => text ? `<p class="pl-fact"><span aria-hidden="true">${icon}</span>${esc(text)}</p>` : "";

// PlanFlowHeader: a round Back, the steps when there are some, and "…".
// The page says its own title, so the heading is for screen readers.
export function frame(title, body, back, footer = "", safety = false, step = 0) {
    const dots = step ? `<div class="pl-steps" role="img" aria-label="Step ${step} of 3">${[1,2,3].map(n=>`<i${n === step ? ' class="now"' : n < step ? ' class="done"' : ""}></i>`).join("")}</div>` : "<span></span>";
    return `<header class="pl-top"><button type="button" aria-label="Back" data-plan="back">${uiIcon("back")}</button>
        <h2 class="visually-hidden" tabindex="-1">${esc(title)}</h2>${dots}
        ${safety ? `<button type="button" aria-label="More" data-plan="safety" aria-haspopup="dialog">${uiIcon("more")}</button>` : ""}</header>
        <main class="pl-main">${body}</main><div class="pl-dock"><p role="status" hidden></p>${footer}</div>`;
}
export function linkMessage(message,retry = false) {
    return `<div class="pl-link-message" aria-live="polite">${uiIcon("clock")}<p>${esc(message)}</p>
        ${retry ? action("retry","Try again","pl-quiet") : ""}</div>`;
}

// PlansListModel.subtitle: who, then when.
export function planSubtitle(p,viewer) {
    const time = whenText(p.when), rights = actions(p);
    if (rights.answer) return shortName(p.organizer)+" wants to hang out · "+time;
    if (rights.cancel && p.status === "pending") {
        if (p.whos_down) return "Your friends · "+time;
        const asked = (p.invitees || []).map(shortName);
        return "You invited "+(asked.length > 2 ? asked.length+" people" : nameList(asked) || "friends")+" · "+time;
    }
    const others = (p.participants || []).filter(person=>person.user_id !== viewer).map(shortName);
    return (others.length ? others.slice(0,2).join(", ")+(others.length > 2 ? " +"+(others.length-2) : "") : "Just you")+" · "+time;
}
// PlansListModel.rowActions: swipe a row to Cancel your own plan, or to say
// you can't make one you said yes to.
export const rowAction = p => actions(p).cancel ? "cancel" : actions(p).leave ? "leave" : null;
function planRow(p,viewer) {
    const room = p.chat_id && actions(p).manage, swipe = rowAction(p);
    const row = `<button type="button" class="pl-row" data-plan="plan" ${idAttr(p.id)}${room ? ' data-room' : ""} aria-description="${room ? "Opens the plan's chat" : "Opens the plan"}">
            <span class="pl-face">${emoji(p)}</span><span class="pl-summary">${esc(p.whos_down && p.status === "pending" && actions(p).cancel ? "Who's down?" : activity(p))}<small>${esc(planSubtitle(p,viewer))}</small></span>${uiIcon("next")}</button>`;
    return swipe ? `<div class="pl-swipe">${row}<button type="button" class="pl-swipe-action" data-plan="row-${swipe}" ${idAttr(p.id)}>${swipe === "cancel" ? cancelIcon : leaveIcon}${swipe === "cancel" ? "Cancel" : "Can't make it"}</button></div>` : row;
}
export function planRows(plans,viewer) {
    const rows = plans.filter(p => actions(p).answer || actions(p).manage);
    return heading("Your plans") + (rows.length ? "" : tip("No plans right now.")) + rows.map(p => planRow(p,viewer)).join("");
}
export function home({plans}, viewer) {
    return screenTitle("Plans") + action("compose","Make a plan","pl-primary","",false,"plus")
        + `<section class="pl-plans">${planRows(plans,viewer)}</section><section class="pl-history" hidden></section>`;
}
// HangoutsHistorySection: under the plans, hidden while there are none.
export function historyView(data, api) {
    return heading("Hangouts") + data.hangouts.map(p => {
        const cover = src(p.cover_url,api);
        return `<button type="button" class="pl-row pl-hangout" data-plan="hangout" ${idAttr(p.plan_id)} aria-description="Opens the Hangout">
            <span class="pl-cover">${cover ? `<img src="${cover}" alt="" loading="lazy" decoding="async">` : emoji(p)}</span>
            <span class="pl-summary">${esc(p.title)}<small>${[labelled(p),esc(p.when_text || ""),p.pics + (p.pics === 1 ? " pic" : " pics")].filter(Boolean).join(" · ")}</small></span>${uiIcon("next")}</button>`;
    }).join("") + (data.next_cursor ? `<button type="button" class="pl-button pl-more-history" data-plan="more-history">Load more</button>` : "");
}

// PlanInviteFriendsModel.inPlan: use only the people this viewer may
// already see, never an ineligibility reason or another incoming ask.
function inviteSummary(d,plan,viewer,api) {
    const people = new Map();
    const asked = (plan.invitees || []).filter(p => p.state === "pending" || p.state === "accepted");
    for (const person of [...(plan.participants || []),...asked,...d.people.filter(p => p.reason === "in_plan")]) {
        if (person.user_id && !people.has(person.user_id)) people.set(person.user_id,person);
    }
    const ordered = [...people.values()].sort((a,b) => Number(b.user_id === viewer) - Number(a.user_id === viewer));
    const shown = ordered.slice(0,4);
    const names = shown.map(person => person.user_id === viewer ? "You" : shortName(person)).join(", ");
    const suffix = ordered.length > shown.length ? " & " + (ordered.length - shown.length) + " more" : "";
    const faces = shown.slice(0,3).map(person => {
        const url = src(person.profile_picture_url,api);
        return `<span class="pl-face">${url ? `<img src="${url}" alt="">` : esc([...shortName(person)][0])}</span>`;
    }).join("");
    const spots = spotsText(d.spots_left,d.picked.length,d.max_recipients);
    return (names ? `<div class="pl-in-plan"><div aria-hidden="true">${faces}</div><p>Already in: ${esc(names + suffix)}</p></div>` : "")
        + (spots ? `<p class="pl-spots" aria-live="polite">${esc(spots)}</p>` : "");
}

function spotsText(capacity,picked = 0,max = 50) {
    if (capacity == null || capacity - picked > 3) return "";
    if (!capacity) return "Full · " + max + " people";
    if (capacity <= picked) return "That's everyone (" + max + " people)";
    return capacity - picked === 1 ? "1 spot left" : (capacity - picked) + " spots left";
}

export function inviteButton(d) {
    if (!d.picked.length) return "Invite friends";
    if (d.picked.length > 1) return "Invite "+d.picked.length+" friends";
    return "Invite "+shortName(d.people.find(p => p.user_id === d.picked[0]));
}

function friendRow(d,p,api,limit) {
    const picked = d.picked.includes(p.user_id), incoming = !!p.incoming_plan_id;
    const mismatch = d.unavailable.includes(p.user_id);
    const hint = incoming ? "Invited you · Answer" : mismatch ? "Can't join this one" : p.needs_update ? "Gets it when they update Valid" : p.username ? "@" + p.username : "";
    const full = [p.first_name,p.last_name].filter(Boolean).join(" ") || shortName(p);
    return `<button type="button" class="pl-row pl-friend-row" data-plan="${incoming ? "plan" : "pick"}" ${idAttr(p.incoming_plan_id || p.user_id)}
        ${incoming ? "" : `aria-pressed="${picked}"`} ${disabled(!incoming && !picked && (mismatch || d.picked.length >= limit))}>
        ${face(p,api)}<span class="pl-summary">${esc(full)}<small>${esc(hint)}</small></span>${uiIcon(incoming ? "next" : picked ? "checkmark-circle-filled" : "circle-outline")}</button>`;
}
const linkRow = `<button type="button" class="pl-card pl-line" data-plan="link">${linkIcon}<span class="pl-summary">Share invite link<small>Friends of anyone in the plan can join from it.</small></span></button>`;
const askable = d => d.people.filter(p => (d.open || d.planId) ? p.eligible && !p.incoming_plan_id : p.eligible || p.incoming_plan_id)
    .sort((a,b) => Number(!!b.incoming_plan_id)-Number(!!a.incoming_plan_id));
const picks = (d,limit) => d.picked.length ? `<small aria-label="${d.picked.length} picked, up to ${limit}">${d.picked.length} of ${limit}</small>` : "";
const limitText = d => d.daily_invites_left === 0 ? "You've invited a lot of people today. Try again tomorrow."
    : selectionLimit(d) === 0 && !d.planId ? "You have a few plans waiting. Wait for an answer or let one expire." : "";

// PlanIntroCard: once per account on this device.
function intro() {
    return `<section class="pl-card pl-intro">${heading("Make a plan with a friend")}
        <p><span aria-hidden="true">👀</span>See if they want to hang out.</p>
        <p><span aria-hidden="true">📸</span>If they're in, add your pics to one Hangout together.</p>
        ${tip("If they're not, nothing happens.")}${action("got-it","Got it","pl-primary")}</section>`;
}
export function peopleView(d,api,plan,viewer) {
    const limit = selectionLimit(d), rows = askable(d);
    const top = d.planId ? screenTitle("Invite friends") + tip("They get the same invite. If they can't make it, nobody's told.") + inviteSummary(d,plan,viewer,api)
        : screenTitle("Make a plan") + (d.intro ? intro() : tip("Pick a friend, or a few, and see who's in. Then add your pics to one Hangout together."));
    const empty = d.cursor ? "" : tip(d.planId ? "No more friends to invite right now." : "Add friends on Valid to make plans with them.");
    const search = d.planId ? "Search friends and contacts" : "Search friends";
    return top + tip(limitText(d)) + (rows.length || d.planId ? `<input type="search" name="search" placeholder="${search}" aria-label="${search}" autocomplete="off">` : "")
        + (rows.length ? "" : empty)
        + (rows.length && !d.cursor ? '<p class="pl-tip" data-no-match hidden>No friends match.</p>' : "")
        + (rows.length ? `<div class="pl-pick-heading"><h3>Friends</h3>${picks(d,limit)}</div>` : "")
        + `<div class="pl-people">${rows.map(p=>friendRow(d,p,api,limit)).join("")}</div>
        ${d.cursor ? action("more-people","Load more") : ""}
        ${rows.length ? tip("Don't see someone? They may need to update Valid.") : ""}
        ${d.planId ? `<section class="pl-contacts">${d.contacts?.markup(d.search) ?? ""}</section>`+linkRow : tip("Friend not on Valid? Once it's sent, text them an invite from Invite friends.")}`;
}

function chips(name, entries, selected) {
    return `<div class="pl-chips">${Object.entries(entries).map(([id,label]) =>
        `<button type="button" data-plan="${name}" ${idAttr(id)} aria-pressed="${id === selected}">${esc(label)}</button>`).join("")}</div>`;
}
const exactField = d => `<input type="datetime-local" name="exact" aria-label="Date and time" value="${esc(d.exact)}" ${d.kind === "exact" ? "" : "hidden"}>`;
export function chooseWhen(d) {
    const allowed = d.open ? [...(d.shot ? ["now"] : []),"later_today","this_weekend","exact"].map(k=>[k,times[k]])
        : Object.entries(times).filter(([kind]) => kind !== "now" && kind !== "later_today");
    return chips("kind",Object.fromEntries(allowed),d.kind) + exactField(d);
}
// PlanWhereSection: five places a tap away, or type one.
const places = ["School","The park","The mall","My place","Your place"];
const place = (d,label) => `${label ? heading(label) : ""}${chips("place",Object.fromEntries(places.map(p=>[p,p])),d.where)}
    <div class="pl-place">${pinIcon}<input name="where" maxlength="60" value="${esc(d.where)}" placeholder="Or type a place" aria-label="Where" autocomplete="off">
    <button type="button" data-plan="clear-place" aria-label="Clear"${d.where ? "" : " hidden"}>${uiIcon("close")}</button></div>
    <div class="pl-under">${tip("Only people in the plan see this.")}<small data-count="where"${d.where ? "" : " hidden"}>${(d.where || "").length}/60</small></div>`;
function choices(d) {
    const month = new Date().getMonth() + 1;
    const sport = month <= 2 || month === 12 ? "basketball_game" : month <= 5 ? "baseball_game"
        : month >= 8 ? "football_game" : "sports_game";
    return Object.fromEntries(Object.entries(activities)
        .filter(([key]) => !key.endsWith("_game") || key === sport || key === d.activity)
        .map(([key,value]) => [key,value.join(" ")]));
}
const custom = d => `<input name="custom" maxlength="40" aria-label="What is it?" placeholder="What is it?" value="${esc(d.custom)}" ${d.activity === "other" ? "" : "hidden"}>`;
const invitedNames = d => d.people.filter(p => d.picked.includes(p.user_id)).map(shortName);

// Make a plan's second and third steps.
export function whatStep(d) {
    return screenTitle("What do you want to do?") + tip("Inviting "+nameList(invitedNames(d)))
        + chips("activity",choices(d),d.activity) + custom(d);
}
export function whenStep(d) {
    const what = d.activity === "other" ? "✨ "+(d.custom?.trim() || "Other") : activities[d.activity].join(" ");
    return screenTitle("When?") + tip("Inviting "+nameList(invitedNames(d))+" · "+what)
        + chooseWhen(d) + place(d,"Where? (optional)")
        + `<label>Add a note (optional)<input name="note" maxlength="140" value="${esc(d.note)}" placeholder="Bring a jacket" autocomplete="off"></label>
        <div class="pl-under"><span></span><small data-count="note"${d.note ? "" : " hidden"}>${(d.note || "").length}/140</small></div>`
        + tip("Once someone's in, you'll add your pics to one Hangout together.");
}
export function sentView(plan) {
    const what = plan.activity?.text || plan.activity?.label || "Hangout", time = whenText(plan.when);
    return `<div class="pl-sent"><span class="pl-emoji" aria-hidden="true">${emoji(plan)}</span><p class="pl-title">Sent!</p>
        <p>We'll ping you when someone's in.</p>${tip(what+(time ? ", "+time.charAt(0).toLowerCase()+time.slice(1) : ""))}</div>`;
}

function whoSees(d,api) {
    // Eligibility for a ping is narrower than visibility in Recent.
    const friends = d.people.filter(p => p.sees_whos_down ?? (p.reason !== "unavailable"));
    const count = d.peopleLoaded && !d.cursor ? " · "+friends.length : "";
    const list = friends.map(p => `<li>${face(p,api)}${esc(shortName(p))}</li>`).join("");
    const limit = selectionLimit(d), rows = d.showPing ? askable(d) : [];
    return heading("Who sees it") + `<section class="pl-card pl-sees">
        <button type="button" class="pl-line" data-plan="audience" aria-expanded="${!!d.showAudience}">${uiIcon("person-2-fill")}
            <span class="pl-summary">Your friends${count}<small>In their Recent. No push to everyone.</small></span><span class="pl-turn">${uiIcon("next")}</span></button>`
        + (d.showAudience ? (list ? `<ul class="pl-audience">${list}</ul>` : d.cursor ? "" : tip("None of your friends can see it yet."))
            + (d.cursor ? action("more-audience","Load more") : "") : "")
        + `<hr><button type="button" class="pl-line" data-plan="ping" aria-expanded="${!!d.showPing}">${uiIcon("bell")}
            <span class="pl-summary">Also ping${d.picked.length ? ": "+esc(invitedNames(d).join(", ")) : ""}<small>They get a notification</small></span>
            <b>${d.showPing ? "Done" : d.picked.length ? "Edit" : "Add"}</b></button>`
        + (d.showPing ? `<div class="pl-people">${tip(limitText(d))}${rows.map(p=>friendRow(d,p,api,limit)).join("") || tip("Friends you can invite show up here.")}</div>
            ${d.cursor ? action("more-people","Load more") : ""}` : "") + "</section>";
}
// WhosDownReviewView, in its order: photo, title, What, When, Where, Who.
export function editor(d,api) {
    return `<section class="pl-shot">
        ${d.shot ? `<img src="${esc(d.shot.url)}" alt="Your photo">` : `<span aria-hidden="true">${esc(activities[d.activity][0])}</span>`}
        ${d.camera ? action("shot",d.shot ? "Retake" : "Add a photo","","",false,"camera-filled") : ""}</section>
        <div class="pl-review-head"><h3 class="pl-review-title">${esc(reviewTitle(d))}</h3>
        ${tip("Friends see " + (d.shot ? "your photo" : "it") + " and tap I'm in. You only see who's in.")}</div>`
        + heading("What") + chips("activity",choices(d),d.activity) + custom(d)
        + heading("When") + chooseWhen(d) + place(d,"Where (optional)") + whoSees(d,api)
        + (d.schoolChoice ? `<section class="pl-card pl-school-choice">
            <button type="button" class="pl-school" name="school" data-plan="share-school" role="switch" aria-checked="${d.school === true}" aria-describedby="planSchoolHint"${disabled(!d.schoolChoice.enabled)}>Post the hangout to School<span></span></button>
            <p class="pl-tip" id="planSchoolHint" aria-live="polite">${esc(d.schoolChoice.detail)}</p></section>` : "");
}
export function changeView(d,label) {
    return screenTitle(label) + (d.type === "where" ? place(d) : chooseWhen(d) + (d.another ? tip(d.name + " sees you're in for another time.") : ""));
}

function inviteGroup(plan,viewer) {
    if (plan.kind !== "group") return "Just you and "+shortName(plan.organizer);
    const others = (plan.invitees || []).filter(person => person.user_id !== viewer && person.user_id !== plan.organizer.user_id);
    const names = [shortName(plan.organizer), ...others.map(shortName)];
    return "With " + stackLabel(names);
}
// PlanInviteView: the person invited.
function invitation(plan,api,viewer) {
    const name = shortName(plan.organizer);
    return `<header class="pl-organizer">${face(plan.organizer,api)}<h3>${esc(name)} wants to hang out</h3></header>
        <section class="pl-card">${fact(plan.activity?.emoji ? esc(plan.activity.emoji) : uiIcon("sparkles"),activity(plan))}
        ${fact(calendarIcon,whenText(plan.when))}${fact(pinIcon,plan.where)}
        ${fact(uiIcon("person-2-fill"),inviteGroup(plan,viewer))}${fact(uiIcon("chat"),plan.note && "“"+plan.note+"”")}</section>
        ${plan.copy?.chat_shared_with_later_joiners ? tip("Others who accept later join this chat too.") : ""}
        <p class="pl-yes">Tap I'm in and you'll add your pics to one Hangout together.</p>
        ${action("accept","I'm in","pl-primary")}${action("another","Another time","pl-secondary")}${action("pass","Not now","pl-quiet")}
        ${tip(shortName(plan.invited_by || plan.organizer)+" won't be told.")}`;
}

const ago = value => {
    const minutes = Math.floor((Date.now()-Date.parse(value))/60000);
    return !Number.isFinite(minutes) ? "" : minutes < 1 ? "now" : minutes < 60 ? minutes+"m" : minutes < 1440 ? Math.floor(minutes/60)+"h" : Math.floor(minutes/1440)+"d";
};
// WhosDownFriendView, full screen.
export function friendView(card,cards,api) {
    const index = cards.indexOf(card), person = shortName(card.organizer);
    const primary = src(card.shot?.image_url,api), second = src(card.shot?.second_image_url,api);
    const nav = (key,label,off) => `<button type="button" class="pl-key" data-plan="${key}"${disabled(off)}>${label}</button>`;
    const photo = primary ? `<img src="${primary}" alt="${esc(person)}'s photo" decoding="async">` : emoji(card);
    return `<section class="pl-friend">
        ${primary && second
            ? `<button type="button" data-plan="swap-photo" class="pl-friend-photo" aria-label="Swap photos">${photo}<img src="${second}" alt="" decoding="async"></button>`
            : `<div class="pl-friend-photo">${photo}</div>`}
        <div class="pl-friend-top">
            <button type="button" data-plan="back" aria-label="Close">${uiIcon("close")}</button>${face(card.organizer,api)}
            <p>${esc(person)}<small>${esc([ago(card.created_at),cards.length > 1 ? (index+1)+" of "+cards.length : ""].filter(Boolean).join(" · "))}</small></p>
            <button type="button" data-plan="safety" aria-label="More options" aria-haspopup="dialog">${uiIcon("more")}</button>
        </div>
        ${cards.length > 1 ? nav("previous-plan","Previous plan",index===0)+nav("next-plan","Next plan",index===cards.length-1) : ""}
        <div class="pl-answers">
            <div class="pl-caption"><h3>${card.activity?.emoji ? esc(card.activity.emoji)+" " : ""}${esc(title(card))}</h3><p>${esc(whenText(card.when))}</p>
                ${card.in?.length ? `<p class="pl-joined">${stack(card.in,api)}${esc(joinedLine(card))}</p>` : ""}</div>
            ${action("accept","I'm in","pl-primary")}
            <div class="pl-pair">${action("another","Another time")}${action("pass","Not now")}</div>
            ${tip("Not now is private. "+person+" only ever sees who's in.")}
        </div>
    </section>`;
}

const inviteStates = {accepted:"Said yes!",left:"Can't make it",passed:"Invited · we'll let you know",pending:"Invited · we'll let you know",expired:"Ended"};
function suggested(p,type,cancel) {
    const rows = p[type+"_suggestions"] || [];
    return rows.length ? heading(type === "time" ? "Suggested times" : "Suggested places") + rows.map(s=>`<div class="pl-suggestion">
        <span>${esc((s.first_name || "Someone")+": "+(type === "time" ? whenText(s.when) : s.where))}</span>
        ${cancel ? action("use-"+type,type === "time" ? "Sounds good" : "Use it","pl-small",s.id) : ""}</div>`).join("") : "";
}
export function detail(p,history,api,viewer) {
    const {manage,cancel,leave,invite,answer} = actions(p);
    if (!manage && !answer) return tip("This plan isn't available anymore.");
    if (answer) return invitation(p,api,viewer);
    const people = p.participants?.length ? p.participants : [p.organizer];
    const asked = p.invitees || [];
    const line = !cancel ? shortName(p.organizer)+" wants to hang out" : p.whos_down ? "Your Who's down"
        : p.invitees?.length ? "You invited "+nameList(p.invitees.map(shortName)) : "Your plan";
    let body = `<header class="pl-home"><p class="pl-kicker">${esc(line)}</p><h3>${labelled(p)}</h3>
        <p>${stack(people,api)}<span>${esc(whenText(p.when)+(p.when?.confirmed ? " · set" : "")+" · "+stackLabel(people.map(person=>you(person,viewer))))}</span></p>
        ${p.where ? `<p>${pinIcon}${esc(p.where)}</p>` : ""}${p.note ? `<p>“${esc(p.note)}”</p>` : ""}</header>`;
    body += p.chat_id ? (history ? `<section class="pl-home-album">${action("hangout","See all pics","pl-secondary",p.id)}</section>` : "")
        : tip("You can add pics once someone's in.");
    if (p.chat_id) body += action("chat","Open chat","pl-primary");
    // Who was asked is the organizer's own. Members see only who is in.
    if (cancel && asked.length) body += heading("Invited") + `<section class="pl-card pl-invited">${asked.map(person=>`<div>${face(person,api)}
        <span class="pl-summary">${esc(shortName(person))}<small>${esc(inviteStates[person.state] || "Invited")}</small></span></div>`).join("")}</section>`;
    body += tip(spotsText(p.spots_left));
    if (invite) body += action("invite","Invite friends",p.chat_id ? "pl-secondary" : "pl-primary","",false,"person-badge-plus")
        + linkRow;
    if (cancel || leave) body += suggested(p,"time",cancel) + action("time",cancel ? p.when?.confirmed ? "Change time" : "Set a time" : "Suggest a time","pl-secondary")
        + suggested(p,"where",cancel) + action("where",cancel ? "Where" : "Suggest a place","pl-secondary");
    return body + (cancel ? action("cancel","Cancel plan","pl-quiet pl-danger") : action("leave","I can't make it","pl-quiet pl-danger"));
}

export const media = albumMedia;
export const isMember = page => page.view === "member" && ["organizer","member"].includes(page.role);
export const canAdd = (page, config) => isMember(page) && page.chat_id && page.can_add && page.pics_left > 0 && config?.plans_memento_enabled === true;
const status = {checking:["Checking for School","clock"], review:["Under review","eye-slash"], kept_off:["Not on School","lock-filled"], on_school:["On School","checkmark-circle-filled"], off:["Only in the Hangout","lock-filled"]};
const duration = ms => ms > 0 ? Math.floor(ms/60000)+":"+String(Math.round(ms/1000)%60).padStart(2,"0") : "";
function tiles(items,page,api,badges = false) {
    return `<div class="pl-album">${items.map(pic => {
        const image = src(pic.image_url,api), who = pic.mine ? "You" : pic.first_name || "Someone";
        const [text,symbol] = status[pic.school_state] || status.off;
        const owner = page.people?.find(p=>p.user_id === pic.user_id) || pic;
        return `<button type="button" data-plan="photo" ${idAttr(pic.item_id)} aria-label="${esc(pic.mine ? "Your pic" : who+"'s pic")}">
            <span>${image ? `<img src="${image}" loading="lazy" decoding="async" alt="">` : uiIcon("photo")}${pic.kind === "video" ? `<b>${uiIcon("play")}${duration(pic.duration_ms)}</b>` : ""}</span>
            <span class="pl-credit">${face(owner,api)}${esc(who)}</span>
            ${badges && pic.mine ? `<small>${uiIcon(symbol)}${esc(text)}</small>` : ""}</button>`;
    }).join("")}</div>`;
}
// The plan page is the Hangout's home: its first six pics.
export function homeAlbum(page,api) {
    const items = media(page);
    return heading("Pics") + (items.length ? tiles(items.slice(0,6),page,api,true) + action("hangout","See all pics","pl-secondary",page.plan_id)
        : tip("No pics yet. Add the first one.") + action("hangout","Add photos","pl-secondary",page.plan_id,false,"camera-filled"));
}
export function album(page,api,config,viewer) {
    const member = isMember(page), items = media(page), people = page.people || [];
    const adds = canAdd(page,config), removes = member && page.role === "organizer" && page.school_card_post_id;
    let body = `<header class="pl-home"><p class="pl-when"><b>${uiIcon("person-2-fill")}Hangout</b>${page.when_text ? calendarIcon+esc(page.when_text) : ""}</p>
        ${page.activity ? `<h3>${labelled(page)}</h3>` : ""}
        <p>${people.length ? stack(people,api) : ""}<span class="pl-with">${esc(member && people.length ? stackLabel(people.map(p=>you(p,viewer))) : page.title)}</span></p></header>`;
    if (member) {
        body += `<details class="pl-card pl-sharing"><summary>${schoolIcon}School sharing<span class="pl-turn">${uiIcon("next")}</span></summary>
            <button type="button" class="pl-school" data-plan="school" role="switch" aria-checked="${page.show_on_school === true}">Show my pics on School<span></span></button>
            ${tip("Your school sees them on the Hangout card once they're checked. Where stays private.")}
            ${removes ? "<hr>"+action("remove","Take the School card down","pl-danger") : ""}</details>`;
    }
    body += `<div class="pl-album-head"><h3>Album</h3>${adds ? action("take","Add a pic","pl-small","",false,"camera-filled") : ""}
        ${adds && page.can_add_from_library ? `<button type="button" class="pl-round" data-plan="library" aria-label="Add from camera roll">${uiIcon("photo")}</button>` : ""}</div>`;
    if (adds) {
        body += `<input hidden type="file" name="take" capture="environment" accept="image/*">
            ${page.can_add_from_library ? `<input hidden type="file" name="library" accept="image/*${page.can_add_videos ? ",video/*" : ""}">` : ""}`;
    }
    body += items.length ? tiles(items,page,api) : `<div class="pl-empty">${uiIcon("photo")}<p>No pics yet</p></div>`;
    if (page.next_cursor) body += action("more-album","Load more pics","pl-quiet");
    if (member && page.chat_id) body += action("chat","Open chat","pl-quiet");
    return body;
}

// HangoutAlbumViewer: swipe between pics; the buttons serve a keyboard.
export function photoView(page,index,api,shares) {
    const items = media(page);
    const pic = items[index];
    const views = albumViews(pic,api);
    const owner = page.people?.find(p=>p.user_id === pic.user_id) || pic;
    const videos = pic.video_segments?.length ? pic.video_segments.map(s => s.url) : [pic.video_url];
    const content = pic.kind === "video" ? videos.filter(url => src(url,api)).map(url =>
        `<video controls playsinline preload="metadata" src="${src(url,api)}"></video>`).join("")
        : views.length ? `<img src="${esc(views[0])}" alt="${esc(pic.first_name)}" decoding="async">` : "";
    return `<div class="pl-album-pager">
            <span class="pl-credit">${face(owner,api)}${esc(pic.mine ? "You" : pic.first_name)}</span>
            <span class="pl-position" aria-live="polite"><span class="visually-hidden">Album position </span>${index+1} / ${items.length}${page.next_cursor ? "+" : ""}</span>
            ${!pic.mine && pic.user_id ? `<button type="button" data-plan="photo-safety" aria-label="More" aria-haspopup="dialog">${uiIcon("more")}</button>` : ""}
            ${action("prev","Previous","pl-key","",!index)}
            ${action("next","Next","pl-key","",index === items.length - 1 && !page.next_cursor)}
        </div>
        <section class="pl-viewer" data-album-item="${esc(pic.item_id)}">${content || tip("No pics here anymore.")}</section>
        ${views.length > 1 ? '<button type="button" class="pl-button" data-album-swap aria-label="Show alternate Memento view">⇄ Alternate view</button>' : ""}
        ${tip(pic.caption)}${shares ? '<div class="pl-story"></div>' : ""}`;
}
