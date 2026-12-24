// ActivityPeopleScreen lists only the actors already returned by Activity.
// A main account is a name here, never an invitation to look up a profile.
import { createActivityMedia } from "./media.js";
import { actorName, isForYouProfile } from "./model.js";
import { personMarkup, screenFrameMarkup } from "./view.js";

function title(kind) {
    switch (kind) {
    case "profile_followed": return "New followers";
    case "profile_post_liked": case "post_liked_by_profile": case "post_liked": return "Likes";
    case "profile_post_commented": case "post_commented": case "profile_comment_replied": case "post_comment_replied":
    case "profile_comment_video_replied": case "profile_post_video_replied": return "Comments";
    case "profile_post_reposted": return "Reposts";
    default: return "People";
    }
}

function actorId(actor, canOpen) {
    return isForYouProfile(actor) && typeof actor.user_id === "string" &&
        /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(actor.user_id) &&
        canOpen(actor.user_id) ? actor.user_id : null;
}

export function faceAction(item, canOpen) {
    if (item.anonymous || !Array.isArray(item.actors)) return null;
    if (item.actors.length > 1) return "See who";
    return actorId(item.actors[0], canOpen) ? "Open profile" : null;
}

export function createPeople(context) {
    const { api, current, canOpen, openScreen, closeScreen, openDestination } = context;
    let media;
    let panel, observer, pending, source;
    function reset() {
        pending = null;
        source = null;
        if (!panel) return;
        observer.disconnect();
        media.reset();
        if (!panel.classList.contains("hidden")) closeScreen(panel, { leaving:true });
        panel.remove();
        panel = null;
    }

    async function profile(actor) {
        const id = actorId(actor, canOpen);
        if (!id || pending || !current()) return;
        const tap = pending = {};
        const valid = () => pending === tap && current() && canOpen(id) && !panel?.classList.contains("hidden");
        try { await openDestination({ route:"for_you_profile", identity_id:id }, valid); }
        finally { if (pending === tap) pending = null; }
    }

    function open(item) {
        if (!current() || panel || !faceAction(item, canOpen)) return;
        source = item;
        if (item.actors.length === 1) return profile(item.actors[0]);
        panel = document.createElement("section");
        panel.className = "detail-screen activity-screen hidden";
        panel.id = "activityPeople";
        panel.setAttribute("role", "dialog");
        panel.setAttribute("aria-modal", "true");
        panel.setAttribute("aria-label", title(item.kind));
        panel.innerHTML = screenFrameMarkup({ copy:{ title:title(item.kind), back:"Back" }, titleId:"activityPeopleTitle" });
        const content = panel.querySelector("[data-activity-list]");
        content.innerHTML = item.actors.map((actor, index) =>
            personMarkup(actor, actorName(actor) || "Someone", api, index, Boolean(actorId(actor, canOpen)))).join("");
        const rest = Number(item.actor_count) - item.actors.length;
        if (Number.isSafeInteger(rest) && rest > 0) {
            const others = document.createElement("p");
            others.className = "activity-others";
            others.textContent = rest === 1 ? "and 1 other" : `and ${rest} others`;
            content.append(others);
        }
        panel.addEventListener("click", event => {
            if (event.target.closest("[data-activity-action=close]")) return closeScreen(panel);
            const button = event.target.closest("button[data-person]");
            if (button) void profile(item.actors[Number(button.dataset.person)]);
        });
        document.body.append(panel);
        openScreen(panel);
        media = createActivityMedia(context);
        media.mount(panel, item);
        observer = new MutationObserver(() => {
            if (panel?.classList.contains("hidden")) reset();
        });
        observer.observe(panel, { attributes:true, attributeFilter:["class"] });
    }

    function reconcile(items) {
        if (!source) return;
        const fresh = items.find(item => item.id === source.id);
        if (fresh && !fresh.anonymous && fresh.actors?.length === source.actors.length &&
            fresh.actors.every((actor, index) => actor.user_id === source.actors[index].user_id &&
                actor.identity_kind === source.actors[index].identity_kind &&
                actorName(actor) === actorName(source.actors[index]))) return;
        dismiss();
    }

    /** Close the list only: the screen under it stays, and Back goes there. */
    function dismiss() {
        if (panel && history.state?.detail === panel.id) closeScreen(panel);
        reset();
    }

    return { open, reset, reconcile, dismiss, cancelTap() { pending = null; } };
}
