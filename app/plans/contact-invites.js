// "Invite from contacts" on Invite friends (PlanContactInvitesSection and its
// model): contacts who aren't on Valid, each with Text. Valid never texts
// anyone. The server makes the link and the words, and the person's own
// Messages opens with them.
//
// The web only has the numbers of contacts chosen in this tab (contactsHost in
// app.js), held in memory. One goes to the server for its invite and into the
// Messages link, and nowhere else: rows carry their place in the list.

import { openMessages } from "../contacts/invite.js";
import { COPY } from "../contacts/model.js";
import { uiIcon } from "../ui-icons.js";
import { userMessage } from "../user-message.js";
import { escapeChatHTML as esc } from "../chat/models.js";

const warning = '<svg class="ui-icon" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="10" fill="currentColor"/><path d="M12 6.5v6.5M12 16.8v.2" stroke="var(--aqua)" stroke-width="2.4" stroke-linecap="round"/></svg>';

/** LivePlanContactsSource.notOnValid: on Valid under no account, one row per number, by name. */
export function notOnValid(rows,numberOf) {
    const seen = new Set();
    return (Array.isArray(rows) ? rows : []).flatMap(row => {
        const id = String(row?.hashed_phone_number || row?.phone_number || "").toLowerCase();
        const name = String(row?.name || "").trim();
        const phone = id && name && !row.is_six7_user && !row.user_id && !seen.has(id) && numberOf(id);
        if (!phone) return [];
        seen.add(id);
        return [{id,name,phone}];
    }).sort((a,b) => a.name.localeCompare(b.name,undefined,{sensitivity:"base"}));
}

/** PlanContactInvitesModel.message: the server's refusals, with the contact's name. */
export function inviteError(error,name) {
    switch (error?.detail?.code) {
    case "plan_contact_on_valid": return name+" is already on Valid — invite them from your friends.";
    case "plan_contact_invited": return name+" is already invited.";
    case "plan_contact_invite_limit": return "That's a lot of invites. Try again tomorrow.";
    case "plan_full": return "This plan is full (50 people).";
    case "plan_unavailable": case "plan_not_found": return "This plan isn't available anymore.";
    default: return userMessage(error,"Couldn't make the invite. Try again.");
    }
}

const visible = () => new Promise(resolve => {
    const check = () => {
        if (document.hidden) return;
        document.removeEventListener("visibilitychange",check);
        resolve();
    };
    document.addEventListener("visibilitychange",check);
    check();
});

/**
 * @param {object} options
 * @param {object} options.host app.js's contactsHost
 * @param {string} options.path the plan's contact-invites path
 * @param {() => boolean} options.current this Invite friends is still open
 * @param {AbortSignal} options.signal its screen closed
 * @param {() => void} options.redraw draws `markup` again where the section is
 */
export function createContactInvites({host,api,user,path,current,signal,redraw,haptic}) {
    let phase, contacts = [], working = null, error = "";
    const invited = new Set();
    const canChoose = () => host.pickerSupported() || host.android;
    const post = (sub = "",options) => api.request(path+sub,{method:"POST",...options});

    async function load(rows) {
        // Nobody was chosen in this tab: the row that asks, or why it can't.
        if (!host.hasNumbers()) phase = canChoose() ? "ask" : "off";
        else {
            if (!rows) {
                phase = "loading";
                redraw();
            }
            try {
                contacts = notOnValid(rows || await api.getAllContacts(user),host.numberOf);
                phase = "ready";
            } catch { phase = "failed"; }
        }
        redraw();
    }
    window.addEventListener("valid:contacts-changed",() => void load(host.contacts()),{signal});

    // The person's own Messages, or the share sheet with the words where there is none.
    async function compose(contact,words) {
        if (host.apple || host.android) return openMessages(host,contact.phone,words);
        if (!navigator.share) {
            await navigator.clipboard.writeText(words);
            host.showToast("Invite link copied");
            return true;
        }
        try {
            await navigator.share({text:words});
            return true;
        } catch (reason) {
            if (reason?.name === "AbortError") return false;
            throw reason;
        }
    }
    async function text(index) {
        const contact = contacts[index];
        if (!contact || working || invited.has(contact.id) || !current()) return;
        const done = () => {
            if (working === contact) working = null;
            redraw();
        };
        working = contact;
        error = "";
        redraw();
        let draft;
        try {
            draft = await post("",{body:JSON.stringify({phone_number:contact.phone})});
            if (!current()) return;
            const composed = compose(contact,draft.message);
            // A page can't tell that Messages never opened, so no row waits for it.
            if (host.apple || host.android) done();
            if (!await composed) return;
        } catch (reason) {
            error = inviteError(reason,contact.name);
            return;
        } finally { done(); }
        await sent(contact,"/"+encodeURIComponent(draft.invite_id)+"/sent");
    }
    // The link works once the server hears it went. Messages is in front by
    // now and the phone may stop this page, so the request outlives it, and
    // one that was lost goes again when the person is back.
    async function sent(contact,sub) {
        const report = () => post(sub,{keepalive:true});
        try {
            await report().catch(async reason => {
                if (reason?.status && reason.status !== 408) throw reason;
                await visible();
                if (api.user?.id !== user) throw reason;
                return report();
            });
            invited.add(contact.id);
            haptic();
        } catch {
            error = "Your text went, but Valid didn't hear back. Try inviting them again.";
        }
        redraw();
    }

    function row(contact,index) {
        const done = invited.has(contact.id);
        return `<button type="button" class="pl-row pl-friend-row pl-contact" data-plan="contact-text" data-id="${index}"
            aria-label="${esc(done ? contact.name+", invited" : "Text "+contact.name+" an invite")}"${done || working ? ' aria-disabled="true"' : ""}>
            <span class="pl-face" aria-hidden="true">${esc([...contact.name][0].toUpperCase())}</span>
            <span class="pl-summary">${esc(contact.name)}<small${done ? ' class="pl-waiting"' : ""}>${done ? "Invited · waiting" : "Not on Valid"}</small></span>
            ${working === contact ? '<i class="play-spinner" aria-hidden="true"></i>' : done ? uiIcon("checkmark-circle-filled") : '<span class="pl-text">Text</span>'}</button>`;
    }
    const tip = words => `<p class="pl-tip">${esc(words)}</p>`;
    // app.js opens Choose Friends for data-choose-friends, inside the tap.
    const choose = words => `<button type="button" class="pl-button pl-quiet pl-choose" data-choose-friends>${uiIcon("person-badge-plus")}${esc(words)}</button>`;
    const problem = words => `<p class="pl-error" role="alert">${warning}${esc(words)}</p>`;
    function people(query) {
        const search = query.trim().toLowerCase();
        const rows = contacts.map((contact,index) => contact.name.toLowerCase().includes(search) ? row(contact,index) : "").join("");
        return (rows ? `<div class="pl-contacts-list">${rows}</div>` : tip(search ? "No contacts match." : "Everyone in your contacts is already on Valid."))
            + (canChoose() ? choose(COPY.chooseMore) : "");
    }
    function markup(query = "") {
        const body = {
            loading: () => `<p class="pl-contacts-loading" role="status"><i class="play-spinner" aria-hidden="true"></i><span class="visually-hidden">${esc(COPY.loading)}</span></p>`,
            ask: () => choose("Show contacts not on Valid"),
            off: () => tip(COPY.noPicker),
            failed: () => problem(COPY.loadFailed),
            ready: () => people(query),
        }[phase];
        return `<h3>Invite from contacts</h3>${tip("Not on Valid yet? Text them an invite from your phone.")}${body?.() ?? ""}${error ? problem(error) : ""}`;
    }
    return {load,text,markup};
}
