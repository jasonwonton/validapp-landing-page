import { demoError } from "../feature-request.js";
import { activities, shortWhen } from "./model.js";

const states = new WeakMap();
const activity = (key, text) => ({ key, text, emoji:activities[key][0], label:activities[key][1] });

function fixtures(api) {
    const me = {user_id:api.user.id,first_name:"Jules"};
    const [maya,noah,ava] = api.classmates;
    const common = { when:{kind:"this_weekend"}, organizer:maya, invitees:[], participants:[maya], spots_left:48 };
    const plans = [
        {...common,id:"invite",status:"pending",viewer_role:"invitee",viewer_invite_state:"pending",activity:activity("boba"),where:"The mall",asker_muted:false},
        {...common,id:"movie",status:"active",viewer_role:"organizer",organizer:me,participants:[me,noah],chat_id:"chat-noah",activity:activity("movie")},
        {...common,id:"school",status:"active",viewer_role:"member",viewer_invite_state:"accepted",participants:[maya,me,ava],chat_id:"chat-friends",activity:activity("study")},
    ];
    const strip = [{plan_id:"join",organizer:ava,viewer_state:"open",activity:activity("mall"),when:{kind:"later_today"},in:[maya],headline:"Ava wants to hang out",organizer_muted:false}];
    const pic = (id,who,image) => ({item_id:id,user_id:who.user_id,first_name:who.first_name,mine:who === me,kind:"photo",image_url:"/assets/app/"+image+".webp"});
    const album = {view:"member",pics:[pic("1",me,"rocket"),pic("2",noah,"aura")],videos:[],can_add:true,can_add_from_library:true,can_add_videos:true,video_max_seconds:60,pics_left:8,show_on_school:false};
    const albums = new Map(plans.slice(1).map(p => [p.id,{...structuredClone(album),plan_id:p.id,people:p.participants,activity:p.activity,role:p.viewer_role,chat_id:p.chat_id,title:p.participants.map(x=>x.first_name).join(" & ")+" hung out",when_text:"This weekend",school_card_post_id:p.id === "movie" ? "card" : null}]));
    return {me,plans,strip,albums,created:new Map()};
}

export function addDemoAttachment(api,record) {
    const s = states.get(api);
    const album = s?.albums.get(record.plan_id);
    if (!album || album.chat_id !== record.chat_id || album.pics.some(pic=>pic.item_id === record.send_request_id)) return;
    album.pics.unshift({item_id:record.send_request_id,user_id:s.me.user_id,first_name:s.me.first_name,
        mine:true,kind:"photo",image_url:"/assets/app/memento-camera.webp"});
    album.pics_left--;
}

export async function demoPlansRequest(api,path,options = {}) {
    if (!states.has(api) || states.get(api).me.user_id !== api.user.id) states.set(api,fixtures(api));
    const s = states.get(api);
    const url = new URL(path,location.origin);
    const [route,id,sub,invite] = url.pathname.split("/").slice(3);
    const b = JSON.parse(options.body || "{}");
    const method = options.method || "GET";
    const copy = structuredClone;
    const person = id => api.classmates.find(p=>p.user_id === id);
    const p = s.plans.find(row => row.id === id);
    const open = s.strip.find(row=>row.plan_id === id);
    const album = s.albums.get(id);
    if (route === "plan-contact-invites" && id === "claim" && method === "POST") return {plan_ids:["invite"]};
    if (route === "plan-links" && id === "resolve" && method === "POST") {
        if (b.token === "pl.abcdefghijklmnopqrstuv") return {plan_id:"invite"};
        const linked = s.plans.find(plan => plan.link === "https://validapp.lol/hangout/" + b.token);
        if (!linked) throw demoError(404,"This plan isn't available");
        return {plan_id:linked.id};
    }
    if (route === "chats" && sub === "clip-messages") {
        const messages = [];
        for (const segment of b.segments) messages.push(await api.sendChatMessage(s.me.user_id,id,{...segment,plan_id:b.plan_id}));
        return {messages};
    }
    if (route === "whos-down") {
        if (sub === "hide") { s.strip = s.strip.filter(card=>card.plan_id !== id); return null; }
        return copy({plans:s.strip,open_plans_left:2});
    }
    if (route === "plan-mutes") {
        for (const item of s.strip) if (item.organizer.user_id === id) item.organizer_muted = method === "PUT";
        for (const plan of s.plans) if (plan.organizer.user_id === id) plan.asker_muted = method === "PUT";
        return null;
    }
    if (route === "hangouts") {
        const rows = [...s.albums.values()].map(a => ({plan_id:a.plan_id,title:a.title,activity:a.activity,pics:a.pics.length,cover_url:a.pics[0].image_url,when_text:a.when_text}));
        return url.searchParams.has("cursor") ? {hangouts:rows.slice(1)} : {hangouts:rows.slice(0,1),next_cursor:"older"};
    }
    if (id === "eligibility") {
        const candidates = [...b.user_ids];
        if (b.chat_id) candidates.push(...(b.chat_id === "chat-noah" ? ["classmate-2"] : ["classmate-1","classmate-3"]));
        const existing = s.plans.find(row=>row.id === b.plan_id);
        return {max_recipients:50,daily_invites_left:18,pending_asks_left:4,spots_left:existing?.spots_left,
            people:[...new Set(candidates)].map(person).filter(Boolean).map(friend=>{
                const inside = existing && [...existing.participants,...existing.invitees].some(x=>x.user_id === friend.user_id);
                const incoming = !existing && s.plans.find(row=>row.id === "invite" && row.status === "pending" && row.organizer.user_id === friend.user_id);
                return {...friend,eligible:!inside && !incoming,reason:inside ? "in_plan" : incoming ? "asked_you" : null,incoming_plan_id:incoming?.id};
            })};
    }
    if (id === "fit") return {unavailable_user_ids:b.picked_user_ids.includes("classmate-2") ? ["classmate-6"] : []};
    if (!id && method === "POST") {
        if (!s.created.has(b.client_request_id)) {
            const plan = {id:crypto.randomUUID(),status:"pending",viewer_role:"organizer",organizer:s.me,
                participants:[s.me],invitees:b.recipient_user_ids.map(uid=>({...person(uid),state:"pending"})),
                activity:activity(b.activity_key,b.activity_text),when:b.when,note:b.note,where:b.where,spots_left:45};
            if (b.whos_down) s.strip.unshift({mine:true,plan_id:plan.id,activity:plan.activity,when:b.when,organizer:s.me});
            s.plans.unshift(plan);
            s.created.set(b.client_request_id,plan);
        }
        return copy(s.created.get(b.client_request_id));
    }
    if (!id) return copy({plans:s.plans.filter(x=>["pending","active"].includes(x.status) && x.viewer_invite_state !== "left")});
    if (sub === "accept" && (p || open)) {
        const plan = p || {...open,id,invitees:[],participants:[open.organizer]};
        Object.assign(plan,{status:"active",viewer_role:"member",viewer_invite_state:"accepted",chat_id:"chat-friends"});
        plan.participants.push(s.me);
        if (b.suggested_when) plan.time_suggestions = [{id:"alt",first_name:s.me.first_name,when:b.suggested_when}];
        if (!p) { s.plans.unshift(plan); open.viewer_state = "in"; }
        return copy({plan,chat_id:plan.chat_id});
    }
    if (!p) throw demoError(404,"That plan isn't available anymore.");
    if (sub === "invite-link") {
        if (b.reset || !p.link) p.link = "https://validapp.lol/hangout/pl." + crypto.randomUUID().replaceAll("-","").slice(0,22);
        return {text:"You got invited to a plan",url:p.link};
    }
    if (sub === "contact-invites") {
        if (invite) return null;
        const link = "https://validapp.lol/hangout/pi." + crypto.randomUUID().replaceAll("-","").slice(0,22);
        return {invite_id:crypto.randomUUID(),url:link,expires_at:new Date(Date.now()+86400000).toISOString(),
            message:`You got invited to a plan: ${p.activity.emoji} ${p.activity.text || p.activity.label} · ${shortWhen(p.when)} — join on Valid: ${link}`};
    }
    if (sub === "hangout") {
        if (!album) return {plan_id:id,title:"Hangout",activity:p.activity,people:p.participants,view:"member",role:p.viewer_role,pics:[],videos:[],chat_id:p.chat_id};
        return copy(album);
    }
    if (sub === "school-choice") {
        if (!album) throw demoError(404);
        album.show_on_school = b.show;
        for (const item of album.pics) if (item.mine) item.school_state = b.show ? "checking" : "off";
        return {show_on_school:b.show};
    }
    if (sub === "school-card") { album.school_card_post_id = null; return null; }
    if (sub === "pass") p.status = "expired";
    if (sub === "leave") p.viewer_invite_state = "left";
    if (sub === "cancel") { p.status = "cancelled"; s.strip = s.strip.filter(card=>card.plan_id !== id); }
    if (sub === "invites") p.invitees.push(...b.recipient_user_ids.map(uid=>({...person(uid),state:"pending"})));
    if (sub === "time") p.when = b.when;
    if (sub === "where") p.where = b.where;
    if (sub?.endsWith("-suggestions")) p[sub.replace("-","_")] = [{...b,id:"suggestion",first_name:s.me.first_name}];
    return copy(p);
}
