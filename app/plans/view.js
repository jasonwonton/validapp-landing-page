import { stripItems, title } from "./strip.js";
import { albumViews } from "./album-swap.js";
import { uiIcon } from "../ui-icons.js";
import { escapeChatHTML as esc, safeMediaURL } from "../chat/models.js";
import { actions, activities, albumMedia, reviewTitle, selectionLimit, times, whenText } from "./model.js";

const names = people => (people || []).map(p => p.first_name).filter(Boolean).join(", ");
const activity = row => row.activity?.text || row.activity?.label || "Hangout";
const emoji = row => row.activity?.emoji ? esc(row.activity.emoji) : uiIcon("camera");
const src = (url,api) => esc(safeMediaURL(url,api));
const disabled = value => value ? " disabled" : "";
const idAttr = value => `data-id="${esc(value)}"`;
export const action = (key, label, style = "", id = "", off = false) =>
    `<button type="button" data-plan="${key}" ${idAttr(id)} class="pl-button ${style}"${disabled(off)}>${esc(label)}</button>`;
const tip = text => text ? `<p class="pl-tip">${esc(text)}</p>` : "";
const heading = text => `<h3>${esc(text)}</h3>`;
const art = (row, api, image) => image && src(image, api)
    ? `<img src="${src(image,api)}" loading="lazy" alt="">` : `<span aria-hidden="true">${emoji(row)}</span>`;
function row(key,id,icon,title,detail,badge = "") {
    return `<button type="button" class="pl-row" data-plan="${key}" ${idAttr(id)}>
        <span class="pl-face">${icon}</span><span class="pl-summary">${esc(title)}<small>${esc(detail)}</small></span>
        ${badge ? `<span class="pl-tag">${esc(badge)}</span>` : uiIcon("next")}</button>`;
}

export function frame(title, body, back, footer = "") {
    return `<header class="pl-top"><button type="button" aria-label="${back ? "Back" : "Close"}" data-plan="back">${uiIcon(back ? "back" : "close")}</button>
        <h2 tabindex="-1">${esc(title)}</h2>${back ? `<button type="button" aria-label="Close" data-plan="exit">${uiIcon("close")}</button>` : ""}</header>
        <main class="pl-main">${body}</main><div class="pl-dock"><p role="status" hidden></p>${footer}</div>`;
}
export function linkMessage(message,retry = false) {
    return `<div class="pl-link-message" aria-live="polite">${uiIcon("clock")}<p>${esc(message)}</p>
        ${retry ? action("retry","Try again","pl-bordered") : ""}</div>`;
}
function tabs(which, history) {
    if (!history) return "";
    return `<div class="pl-tabs">${["Plans","Hangouts"].map(label => `<button type="button" data-plan="${label.toLowerCase()}" aria-pressed="${which === label}">${label}</button>`).join("")}</div>`;
}

export function home({plans, strip, history}, api) {
    const invites = plans.filter(p => actions(p).answer);
    const mine = plans.filter(p => actions(p).manage);
    const planRow = p => {
        const who = actions(p).cancel ? names(p.invitees) || "Your plan" : p.organizer?.first_name;
        return row("plan",p.id,art(p,api),activity(p),[who,whenText(p.when)].filter(Boolean).join(" · "),actions(p).answer ? "Answer" : "");
    };
    return tabs("Plans",history) + `<div class="pl-create">${action("compose","Make a plan","pl-primary")}
        ${strip?.open_plans_left > 0 ? action("open-plan","Who's down?","pl-bordered") : ""}</div>`
        + (strip?.plans?.length ? heading("Who's down?") + `<div class="pl-strip">${stripItems(strip,api).map(item=>item.html).join("")}</div>` : "")
        + (invites.length ? heading("Invited you") + invites.map(planRow).join("") : "")
        + (mine.length ? heading("Your plans") + mine.map(planRow).join("") : "")
        + (!invites.length && !mine.length ? `<section class="pl-card"><span class="pl-emoji">${uiIcon("camera")}</span><h3>Make a plan with a friend</h3>${tip("Pick a friend, or a few, and see who's in. Then add your pics to one Hangout together.")}</section>` : "");
}

export function historyView(data, api) {
    return tabs("Hangouts",true) + (data.hangouts.length ? data.hangouts.map(p =>
        row("hangout",p.plan_id,art(p,api,p.cover_url),p.title,[activity(p),p.when_text].filter(Boolean).join(" · "),p.pics + (p.pics === 1 ? " pic" : " pics"))).join("")
        : `<section class="pl-card"><span class="pl-emoji">${uiIcon("camera")}</span><h3>No Hangouts yet</h3>${tip("Everyone's pics from the plan go into one Hangout.")}${action("compose","Make a plan","pl-primary")}</section>`)
        + (data.next_cursor ? action("more-history","Load more") : "");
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

export function peopleView(d,api,plan,viewer) {
    const limit = selectionLimit(d);
    const blocked = d.daily_invites_left === 0 ? "You've invited a lot of people today. Try again tomorrow."
        : limit === 0 && !d.planId ? "You have a few plans waiting. Wait for an answer or let one expire." : "";
    const rows = d.people.filter(p => (d.open || d.planId) ? p.eligible && !p.incoming_plan_id : p.eligible || p.incoming_plan_id)
        .sort((a,b) => Number(!!b.incoming_plan_id)-Number(!!a.incoming_plan_id));
    const who = d.open ? "Also ping" : "Who";
    const intro = d.planId ? tip("They get the same invite. If they can't make it, nobody's told.") + inviteSummary(d,plan,viewer,api)
        : heading(who) + tip(d.open ? "Friends see this on Recent. Only the friends you pick get a ping." : "Pick a friend, or a few, and see who's in. Then add your pics to one Hangout together.");
    const picked = d.picked.length;
    const headingRow = d.planId && rows.length ? `<div class="pl-pick-heading"><h3>Friends</h3>
        ${picked ? `<small aria-label="${picked} picked, up to ${limit}">${picked} of ${limit}</small>` : ""}</div>` : "";
    const empty = d.planId ? (d.cursor ? "" : tip("No more friends to invite right now.")) : tip("Add friends on Valid to make plans with them.");
    return intro + tip(blocked) + (rows.length ? '<input type="search" name="search" placeholder="Search friends" aria-label="Search friends" autocomplete="off">' : empty)
        + (d.planId && rows.length && !d.cursor ? '<p class="pl-tip" data-no-match hidden>No friends match.</p>' : "") + `
        ${headingRow}<div class="pl-people">${rows.map(p => {
            const picked = d.picked.includes(p.user_id);
            const incoming = !!p.incoming_plan_id;
            const mismatch = d.unavailable.includes(p.user_id);
            const hint = incoming ? "Invited you · Answer" : mismatch ? "Can't join this one" : p.needs_update ? "Gets it when they update Valid" : p.username ? "@" + p.username : "";
            const full = [p.first_name,p.last_name].filter(Boolean).join(" ");
            return `<button type="button" class="pl-row" data-plan="${incoming ? "plan" : "pick"}" ${idAttr(p.incoming_plan_id || p.user_id)}
                ${incoming ? "" : `aria-pressed="${picked}"`} ${disabled(!incoming && !picked && (mismatch || d.picked.length >= limit))}>
                <span class="pl-face">${p.profile_picture_url && src(p.profile_picture_url,api) ? art({},api,p.profile_picture_url) : esc(full.charAt(0))}</span>
                <span class="pl-summary">${esc(full)}<small>${esc(hint)}</small></span>${uiIcon(incoming ? "next" : picked ? "check" : "plus")}</button>`;
        }).join("")}</div>
        ${d.cursor ? action("more-people","Load more") : ""}
        ${rows.length ? tip("Don't see someone? They may need to update Valid.") : ""}`;
}

function chips(name, entries, selected) {
    return `<div class="pl-chips">${Object.entries(entries).map(([id,label]) =>
        `<button type="button" data-plan="${name}" ${idAttr(id)} aria-pressed="${id === selected}">${esc(label)}</button>`).join("")}</div>`;
}
export function chooseWhen(d) {
    const allowed = d.open ? [...(d.shot ? ["now"] : []),"later_today","this_weekend","exact"].map(k=>[k,times[k]])
        : Object.entries(times).filter(([kind]) => kind !== "now" && kind !== "later_today");
    return heading("When") + chips("kind",Object.fromEntries(allowed),d.kind)
        + `<input type="datetime-local" name="exact" aria-label="Date and time" value="${esc(d.exact)}" ${d.kind === "exact" ? "" : "hidden"}>`;
}
const place = d => `<label>Where<input name="where" maxlength="60" value="${esc(d.where)}" placeholder="Add a place" autocomplete="off"></label>${tip("Only people in the plan see this.")}`;
function audience(d,invited) {
    // Eligibility for a ping is narrower than visibility in Recent.
    const friends = d.people.filter(p => p.sees_whos_down ?? (p.reason !== "unavailable"));
    const count = d.peopleLoaded && !d.cursor ? " · "+friends.length : "";
    const list = friends.map(p => `<li>${esc([p.first_name,p.last_name].filter(Boolean).join(" "))}</li>`).join("");
    return heading("Who sees it") + `<button type="button" class="pl-row" data-plan="audience" aria-expanded="${!!d.showAudience}">
        <span class="pl-face">${uiIcon("person")}</span>
        <span class="pl-summary">Your friends${count}<small>In their Recent. No push to everyone.</small></span>${uiIcon("next")}</button>`
        + (d.showAudience ? (list ? `<ul class="pl-audience">${list}</ul>` : d.cursor ? "" : tip("None of your friends can see it yet."))
            + (d.cursor ? action("more-audience","Load more","pl-bordered") : "") : "")
        + action("ping",d.picked.length ? "Also ping: "+invited : "Also ping","pl-bordered");
}
export function editor(d) {
    const month = new Date().getMonth() + 1;
    const sport = month <= 2 || month === 12 ? "basketball_game" : month <= 5 ? "baseball_game"
        : month >= 8 ? "football_game" : "sports_game";
    const choices = Object.fromEntries(Object.entries(activities)
        .filter(([key]) => !key.endsWith("_game") || key === sport || key === d.activity)
        .map(([key,value]) => [key,value.join(" ")]));
    const invited = names(d.people.filter(p => d.picked.includes(p.user_id)));
    const cover = d.open ? `<section class="pl-shot">
        ${d.shot ? `<img src="${esc(d.shot.url)}" alt="Your photo">` : `<span aria-hidden="true">${esc(activities[d.activity][0])}</span>`}
        ${d.camera ? action("shot",d.shot ? "Retake" : "Add a photo","pl-bordered") : ""}</section>
        <h3 class="pl-review-title">${esc(reviewTitle(d))}</h3>
        ${tip("Friends see " + (d.shot ? "your photo" : "it") + " and tap I'm in. You only see who's in.")}` : "";
    return (d.open ? cover : tip(invited))
        + heading("What") + chips("activity",choices,d.activity)
        + `<input name="custom" maxlength="40" aria-label="What do you want to do?" placeholder="What do you want to do?" value="${esc(d.custom)}" ${d.activity === "other" ? "" : "hidden"}>`
        + chooseWhen(d) + place(d)
        + `<label>Note<input name="note" maxlength="140" value="${esc(d.note)}" placeholder="Add a note" autocomplete="off"></label>`
        + (d.open ? audience(d,invited) : "")
        + (d.open && d.schoolChoice ? `<section class="pl-school-choice">
            <button type="button" class="pl-school" name="school" data-plan="share-school" role="switch" aria-checked="${d.school === true}" aria-describedby="planSchoolHint"${disabled(!d.schoolChoice.enabled)}>Post the Hangout to School<span></span></button>
            <p class="pl-tip" id="planSchoolHint" aria-live="polite">${esc(d.schoolChoice.detail)}</p></section>` : "");
}
export function changeView(d) {
    return d.type === "where" ? place(d) : (d.another ? tip(d.name + " sees you're in for another time.") : "") + chooseWhen(d);
}

const shortName = person => person.first_name?.trim() || person.username || "Someone";
function inviteGroup(plan,viewer) {
    if (plan.kind !== "group") return "";
    const others = (plan.invitees || []).filter(person => person.user_id !== viewer && person.user_id !== plan.organizer.user_id);
    const names = [shortName(plan.organizer), ...others.map(shortName)];
    if (names.length === 1) return "With " + names[0];
    if (names.length === 2) return "With " + names.join(" and ");
    return "With " + names.slice(0,2).join(", ") + " and " + (names.length === 3 ? names[2] : (names.length-2) + " others");
}
function inviteHeader(plan,api,viewer) {
    const name = shortName(plan.organizer);
    const url = src(plan.organizer.profile_picture_url,api);
    const avatar = url ? `<img src="${url}" alt="">` : esc([...name][0]);
    const fact = (icon,text) => text ? `<p><span aria-hidden="true">${icon}</span>${esc(text)}</p>` : "";
    return `<header class="pl-organizer"><span class="pl-face" aria-hidden="true">${avatar}</span>
        <h3>${esc(name)} wants to hang out</h3></header>
        <section class="pl-card pl-facts">
        ${fact(plan.activity?.emoji ? esc(plan.activity.emoji) : uiIcon("sparkles"),activity(plan))}
        ${fact(uiIcon("clock"),whenText(plan.when))}
        ${tip(plan.where)}${fact(uiIcon("person-2-fill"),inviteGroup(plan,viewer))}
        ${fact(uiIcon("chat"),plan.note && "“"+plan.note+"”")}</section>
        ${tip("Tap I'm in and you'll add your pics to one Hangout together.")}`;
}

export function friendView(card,cards,api) {
    const index = cards.indexOf(card), person = shortName(card.organizer);
    const primary = src(card.shot?.image_url,api), second = src(card.shot?.second_image_url,api);
    const joined = names(card.in);
    const nav = (key,label,symbol,off) => `<button type="button" aria-label="${label}" data-plan="${key}"${disabled(off)}>${uiIcon(symbol)}</button>`;
    const photo = primary ? `<img src="${primary}" alt="${esc(person)}'s photo">` : emoji(card);
    return `<section class="pl-friend">
        ${primary && second
            ? `<button type="button" data-plan="swap-photo" class="pl-friend-photo" aria-label="Swap photos">${photo}<img src="${second}" alt=""></button>`
            : `<div class="pl-friend-photo">${photo}</div>`}
        <div class="pl-pager">
            ${cards.length > 1 ? nav("previous-plan","Previous plan","back",index===0) : ""}
            <span>${esc(person)}${cards.length > 1 ? " · "+(index+1)+" of "+cards.length : ""}</span>
            ${cards.length > 1 ? nav("next-plan","Next plan","next",index===cards.length-1) : ""}
        </div>
        <button type="button" class="pl-options" data-plan="safety" aria-label="More options" aria-haspopup="dialog">${uiIcon("more")}</button>
        <div class="pl-answers">
            <div class="pl-caption"><h3>${esc(title(card))}</h3><p>${esc(whenText(card.when))}</p>
                ${joined ? `<p>In · ${esc(joined)}</p>` : ""}</div>
            ${tip("Friends who join later can see the chat from when they join.")}
            ${action("accept","I'm in","pl-primary")}
            <div class="pl-pair">${action("another","Another time")}${action("pass","Not now")}</div>
            ${tip(person+" won't be told.")}
        </div>
    </section>`;
}

export function detail(p,history,api,viewer) {
    const {manage,cancel,leave,invite,answer} = actions(p);
    if (!manage && !answer) return tip("This plan isn't available anymore.");
    const who = cancel ? "Your plan" : shortName(p.invited_by || p.organizer);
    const shot = p.whos_down?.shot;
    const joined = names(p.participants);
    const invited = cancel ? names((p.invitees || []).filter(i => i.state === "pending")) : "";
    const hero = `<section class="pl-card">${shot?.image_url && src(shot.image_url,api) ? `<img class="pl-cover" src="${src(shot.image_url,api)}" alt="">` : `<span class="pl-emoji">${emoji(p)}</span>`}
        ${tip(who)}<h3>${esc(activity(p))}</h3><p>${esc(whenText(p.when))}</p>
        ${tip(p.where) + tip(p.note)}</section>`;
    const people = (joined ? tip("In · " + joined) : "") + (invited ? tip("Invited · " + invited) : "");
    let body = answer ? inviteHeader(p,api,viewer) : hero + people;
    if (answer) {
        if (p.copy?.chat_shared_with_later_joiners) body += tip("Friends who join later can see the chat from when they join.");
        body += action("accept","I'm in","pl-primary") + action("another","Another time","pl-bordered") + action("pass","Not now","pl-bordered") + tip(who + " won't be told.");
    }
    if (manage) {
        if (p.chat_id) body += action("chat","Open chat","pl-primary") + (history ? action("hangout","Hangout","pl-bordered",p.id) : "");
        if (invite) body += action("invite","Invite friends",p.chat_id ? "" : "pl-primary") + tip(spotsText(p.spots_left)) + action("link","Invite with a link");
        if (p.spots_left === 0) body += tip(spotsText(0));
        if (cancel || leave) {
            body += `<div class="pl-pair">${action("time",cancel ? "Set time" : "Suggest time","pl-bordered")}${action("where",cancel ? "Set place" : "Suggest place","pl-bordered")}</div>`;
            for (const type of ["time","where"]) {
                for (const s of p[type+"_suggestions"] || []) {
                    body += tip([s.first_name,type === "time" ? whenText(s.when) : s.where].join(" · "));
                    if (cancel) body += action("use-"+type,"Use suggestion","pl-bordered",s.id);
                }
            }
        }
        body += cancel ? action("cancel","Cancel plan","pl-danger") : action("leave","I can't make it","pl-danger");
    }
    const muted = p.asker_muted;
    if (!cancel && typeof muted === "boolean") body += action("mute",(muted ? "Unmute" : "Mute") + " plans from " + who);
    if (answer) body += action("safety","Report or block");
    return body;
}

export const media = albumMedia;
export const isMember = page => page.view === "member" && ["organizer","member"].includes(page.role);
export const canAdd = (page, config) => isMember(page) && page.chat_id && page.can_add && page.pics_left > 0 && config?.plans_memento_enabled === true;
const status = {checking:"Checking for School", review:"In review", kept_off:"Not on School", on_school:"On School", off:"Not on School"};
export function album(page,api,config) {
    const member = isMember(page);
    const items = media(page);
    let body = `<section class="pl-card"><span class="pl-emoji">${emoji(page)}</span><h3>${esc(page.title)}</h3>
        ${tip([activity(page),page.when_text].filter(Boolean).join(" · "))}</section>`;
    if (canAdd(page,config)) {
        body += `<div class="pl-pair">${action("take","Take a pic","pl-primary")}${page.can_add_from_library ? action("library","Camera roll","pl-bordered") : ""}</div>
            <input hidden type="file" name="take" capture="environment" accept="image/*">
            ${page.can_add_from_library ? `<input hidden type="file" name="library" accept="image/*${page.can_add_videos ? ",video/*" : ""}">` : ""}`;
    }
    if (member) {
        body += `<button type="button" class="pl-school" data-plan="school" role="switch" aria-checked="${page.show_on_school === true}">Show my pics on School<span></span></button>`
            + tip("Your school sees them on the Hangout card once they're checked. Where stays private.");
    }
    body += items.length ? `<div class="pl-album">${items.map(pic =>
        `<button type="button" data-plan="photo" ${idAttr(pic.item_id)}><span>${art(pic,api,pic.image_url)}${pic.kind === "video" ? uiIcon("play") : ""}</span>
        ${esc(pic.first_name)}${member && pic.mine ? `<small>${esc(status[pic.school_state])}</small>` : ""}</button>`).join("")}</div>`
        : tip("No pics here yet.");
    if (page.next_cursor) body += action("more-album","Load more");
    if (member && page.people?.length > 2) body += tip(names(page.people));
    if (member && page.chat_id) body += action("chat","Open chat","pl-bordered");
    if (member && page.role === "organizer" && page.school_card_post_id) body += action("remove","Take the School card down","pl-danger");
    return body;
}

export function photoView(page,index,api) {
    const items = media(page);
    const pic = items[index];
    const views = albumViews(pic,api);
    const videos = pic.video_segments?.length ? pic.video_segments.map(s => s.url) : [pic.video_url];
    const content = pic.kind === "video" ? videos.filter(url => src(url,api)).map(url =>
        `<video controls playsinline preload="metadata" src="${src(url,api)}"></video>`).join("")
        : views.length ? `<img src="${esc(views[0])}" alt="${esc(pic.first_name)}">` : "";
    return `<div class="pl-album-pager">
            ${action("prev","Previous","pl-bordered","",!index)}
            <span class="pl-position" aria-live="polite"><span class="visually-hidden">Album position </span>${index+1} / ${items.length}</span>
            ${action("next","Next","pl-bordered","",index === items.length - 1 && !page.next_cursor)}
        </div>
        <section class="pl-viewer" data-album-item="${esc(pic.item_id)}">${content || tip("No pics here anymore.")}</section>
        ${views.length > 1 ? '<button type="button" class="pl-button pl-bordered" data-album-swap aria-label="Show alternate Memento view">⇄ Alternate view</button>' : ""}
        ${tip(pic.first_name)}${tip(pic.caption)}
        ${!pic.mine && pic.user_id ? action("photo-safety","Report or block") : ""}`;
}
