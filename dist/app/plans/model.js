import { times } from "./when.js";
import { timeZone } from "../friends/model.js";
export { times, shortWhen, whenText } from "./when.js";

// six7 app/config/plans_rules.py. The server still screens text and rechecks
// every invitation and join against the whole group.
export const activities = {
    hang_out: ["🛋️", "Just hang out"], get_food: ["🍔", "Get food"], boba: ["🧋", "Get boba"],
    movie: ["🎬", "Movie"], mall: ["🛍️", "Mall"], game: ["🎮", "Play games"], study: ["📚", "Study"],
    football_game: ["🏈", "Football game"], basketball_game: ["🏀", "Basketball game"],
    baseball_game: ["⚾", "Baseball game"], sports_game: ["🏟️", "Sports game"], other: ["✨", "Other"],
};
export function whenPayload(kind, exact) {
    if (!Object.hasOwn(times, kind)) return null;
    const result = { kind, timezone:timeZone() };
    if (kind === "exact") {
        const date = new Date(exact);
        const ahead = date.valueOf() - Date.now();
        if (!(ahead > 0 && ahead <= 60 * 86400000)) return null;
        result.at = date.toISOString();
    }
    return result;
}

// Match WhosDownReviewModel. A transport failure leaves the choice to the
// organizer and the final decision to the create response.
export function schoolChoice(answer) {
    if (answer?.available === true) return {enabled:true, detail:"Your name and approved pics can appear on the Hangout card. Where stays private."};
    if (answer?.available !== false) return {enabled:true, detail:"We'll check when you post. Your name and approved pics may appear on School. Where stays private."};
    const message = typeof answer.message === "string" && answer.message.trim();
    const reason = {
        school_post_no_school:"Add your school to post to School.",
        school_post_audience:"Your posts are set to a smaller audience, so this can't go to School.",
        school_post_restricted:"Posting to School isn't available on your account.",
    };
    return {enabled:false, detail:message || (Object.hasOwn(reason,answer.code) && reason[answer.code]) || "Posting to School isn't available right now."};
}

export function sentNotice(body,plan) {
    if (!body.post_hangout_to_school) return "Posted to your friends";
    const shared = plan.whos_down?.post_hangout_to_school;
    if (shared === true) return "Posted to your friends. School sharing is on for you.";
    if (shared === false) return "Posted to your friends. School sharing is off for you.";
    return "Posted to your friends. We couldn't confirm your School sharing setting.";
}

export function createPayload(draft) {
    return {
        recipient_user_ids: draft.picked,
        activity_key: draft.activity,
        activity_text: draft.activity === "other" ? draft.custom?.trim() : null,
        when: draft.kind === "now" && (!draft.open || !draft.shot) ? null : whenPayload(draft.kind, draft.exact),
        ...(draft.open ? {source:"whos_down",shot_media_asset_id:null} : {}),
        where: draft.where?.trim() || null,
        note: draft.note?.trim() || null,
        whos_down: draft.open === true,
        post_hangout_to_school: draft.open === true && draft.schoolChoice?.enabled === true && draft.school === true,
    };
}

export function actions(plan) {
    const live = ["pending", "active"].includes(plan.status);
    const organizer = live && plan.viewer_role === "organizer";
    const member = plan.status === "active" && plan.viewer_role === "member" && plan.viewer_invite_state === "accepted";
    const answer = live && plan.viewer_role === "invitee" && plan.viewer_invite_state === "pending"
        && (!plan.invite_expires_at || Date.parse(plan.invite_expires_at) > Date.now());
    return { answer, cancel:organizer, leave:member, manage:member || organizer,
        invite:(member || organizer) && plan.spots_left !== 0 };
}

// HangoutStoryOffer.ownPhotoURL: a Story card is only ever made from the
// viewer's own photo: marked theirs, taken by them, and not a video.
export const ownPhoto = (pic,viewer) => pic?.mine === true && !!viewer && pic.user_id === viewer && (pic.kind || "photo") === "photo" && !!pic.image_url;
// HangoutStoryOffer.title: the activity as Valid names it. Typed words and
// people's names never leave the Hangout.
export function storyTitle(activity,when) {
    const [emoji,label] = Object.hasOwn(activities,activity?.key ?? "") ? activities[activity.key] : activities.other;
    const what = activity && !activity.text?.trim() ? (activity.emoji || emoji)+" "+label : "📸 Hangout";
    return what+(when?.trim() ? " · "+when.trim() : "");
}

export function selectionLimit(eligibility) {
    if (eligibility.pending_asks_left === 0 && eligibility.spots_left == null) return 0;
    return Math.max(0, Math.min(49, eligibility.max_recipients - 1, eligibility.daily_invites_left, eligibility.spots_left ?? 49));
}

export const canShowHangout = config => config?.plans_enabled === true;

export function appendUnique(current = [], next = [], key) {
    return [...new Map([...current, ...next].map(row => [row[key], row])).values()];
}

// The server splits each chronological page by media kind. Sort within
// that page once, retaining the cursor order for equal or missing dates.
function pageMedia(page) {
    const time = item => Date.parse(item.created_at) || 0;
    return [...(page.pics || []), ...(page.videos || [])].sort((a,b) => time(b) - time(a));
}

export const albumMedia = page => page.orderedItems ?? pageMedia(page);

export function mergePage(current, next) {
    // A changed audience invalidates every earlier signed URL. Always paint
    // School from one fresh response if membership changes mid-scroll.
    const items = pageMedia(next);
    if (!current || current.plan_id !== next.plan_id || current.view !== next.view) return {...next,orderedItems:items};
    return { ...next, pics:appendUnique(current.pics,next.pics,"item_id"), videos:appendUnique(current.videos,next.videos,"item_id"),
        orderedItems:appendUnique(albumMedia(current),items,"item_id"),
        next_cursor:current.next_cursor === next.next_cursor ? null : next.next_cursor };
}

export function reviewTitle({activity,custom}) {
    const phrase = {
        hang_out:"to hang out", get_food:"to get food", boba:"for boba", movie:"for a movie",
        mall:"for the mall", game:"to play games", study:"to study",
        other:"for " + (custom?.trim() || "something"),
    };
    return "Who's down " + (phrase[activity] || "for the game") + "?";
}

// PlanInviteView offers the organizer for safety. An invitation forwarded by
// another member also keeps that member available, including for mute.
export function safetyPeople(plan,viewer) {
    const {answer,leave} = actions(plan);
    if (!answer && !leave) return [];
    const {organizer,invited_by:inviter} = plan;
    const people = [organizer];
    if (inviter && inviter.user_id !== organizer?.user_id) people.push(inviter);
    return people.filter(person=>person?.user_id && person.user_id !== viewer);
}

// Only the server's confirmed acceptance can move this person into a chat.
// A late answer to a withdrawn invite must not expose a stale room.
export function acceptedRoom(result,planId,viewer) {
    const plan = result?.plan, room = result?.chat_id;
    if (typeof room !== "string" || !room.trim() || plan?.id !== planId || plan.chat_id !== room) return null;
    if (!actions(plan).leave || !Array.isArray(plan.participants) || !plan.participants.some(p=>p?.user_id === viewer)) return null;
    return room;
}
