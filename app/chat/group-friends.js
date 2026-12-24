import { uiIcon } from "../ui-icons-more.js";
import { mediaImageMarkup } from "../media-url.js";
import { displayMember, escapeChatHTML as esc } from "./models.js";

export function groupCandidates(members, viewer, known, friends, blocked) {
    if (!known || !Array.isArray(members)) return [];
    return members.filter(({ status, user_id: id, is_blocked_by_viewer }) =>
        status === "accepted" && id && id !== viewer && !is_blocked_by_viewer && !blocked(id)
        && !known.has(id) && !friends.isForgotten(id) && !friends.isBusy(id)
        && !["requested", "added"].includes(friends.relation(id)));
}

// GroupAddFriendsModel lists only successes. The cap is a single notice,
// and the absence of a name never explains a block or an age restriction.
export function groupSummary(results, members) {
    const people = new Map(members.map(m => [m.user_id, m]));
    const rows = [];
    let sent = 0, accepted = 0, limited = false;
    for (const { status, user_id } of results) {
        if (!people.has(user_id)) continue;
        if (status === "rate_limited") limited = true;
        if (!["requested", "friends", "accepted"].includes(status)) continue;
        if (status === "requested") sent++;
        if (status === "accepted") accepted++;
        rows.push({ member: people.get(user_id), label: status === "requested" ? "Requested" : "Friends" });
        people.delete(user_id);
    }
    const parts = [];
    if (sent) parts.push(sent === 1 ? "1 request sent" : `${sent} requests sent`);
    if (accepted) parts.push(accepted === 1 ? "1 new friend" : `${accepted} new friends`);
    return { rows, limited, title: parts.join(" · ") || "No requests sent" };
}

function showResults({ rows, title, limited }) {
    const sheet = document.createElement("dialog");
    sheet.className = "chat-sheet group-friends-sheet";
    sheet.setAttribute("aria-label", title);
    sheet.innerHTML = `<header><strong>${esc(title)}</strong><button type="button">Done</button></header>
        ${rows.map(({ member, label }) => {
            const name = displayMember(member);
            const initial = name.slice(0, 1).toUpperCase();
            const image = member.profile_picture_url_thumb || member.profile_picture_url;
            return `<div class="group-friend-result">
                <span class="chat-avatar" aria-hidden="true">${image ? mediaImageMarkup(image, { initials: initial }) : esc(initial)}</span>
                <strong>${esc(name)}</strong><span>${label}</span></div>`;
        }).join("")}
        ${limited ? "<p>Some requests weren't sent. Try again tomorrow.</p>" : ""}`;
    sheet.querySelector("button").onclick = () => sheet.close();
    sheet.addEventListener("close", () => sheet.remove(), { once: true });
    document.body.append(sheet);
    sheet.showModal();
    return sheet;
}

const read = key => { try { return localStorage.getItem(key); } catch { return null; } };
const save = (key, value) => { try { localStorage.setItem(key, value); } catch { /* This visit only. */ } };

export function showGroupFriends({ viewer, chatId, current, members, friends, slot, scroll, blocked, refresh, haptic }) {
    const scope = `${viewer}.${chatId}`.toLowerCase();
    const hidden = "friends.groupChipHidden." + scope;
    const checked = "friends.groupChipNoneLeftAt." + scope;
    if (read(hidden) || Date.now() / 1000 - Number(read(checked)) < 86400) return;
    const lifecycle = new AbortController();
    let known, sending, done, error, resultsSheet, timer, lastPaint, retired = false;
    const active = () => !lifecycle.signal.aborted && current();
    const candidates = () => groupCandidates(members(), viewer, known, friends, blocked);

    function paint() {
        if (!active()) return;
        const visible = !retired && (sending || done || candidates().length > 0);
        const mode = !visible ? "hidden" : sending ? "sending" : done ? "done" : error ? "error" : "ready";
        if (lastPaint === mode) return;
        lastPaint = mode;
        if (!visible && slot.hidden) return;
        const position = scroll.capture();
        slot.hidden = !visible;
        slot.replaceChildren();
        if (visible) {
            slot.innerHTML = `<button type="button" data-group-add ${sending || done ? "disabled" : ""}>
                ${sending ? '<span class="group-friends-spinner"></span>' : uiIcon(done ? "check" : "person-badge-plus")}
                <span>${done ? "No one new to add here" : error ? "Couldn't send requests. Try again." : "Add everyone as friends"}</span></button>
                <button type="button" data-group-hide aria-label="Hide Add everyone as friends">${uiIcon("close")}</button>`;
        }
        scroll.restore(position, { bottom: position.bottom });
    }

    function hide() {
        retired = true;
        save(hidden, "1");
        paint();
    }

    async function send() {
        if (!active() || retired || sending || done || read(hidden)) return;
        const targets = candidates();
        if (!targets.length) return paint();
        haptic?.("selection");
        sending = true;
        error = false;
        paint();
        try {
            const results = await friends.addGroupFriends(chatId, targets);
            if (!results || lifecycle.signal.aborted || !active()) return;
            const summary = groupSummary(results, targets.filter(m => !blocked(m.user_id) && !friends.isForgotten(m.user_id)));
            save(hidden, "1");
            if (!summary.rows.length && !summary.limited) {
                done = true;
                timer = setTimeout(() => { retired = true; paint(); }, 2000);
                return;
            }
            if (!retired) resultsSheet = showResults(summary);
            retired = true;
            refresh();
        } catch (failure) {
            if (["friends_unavailable", "friends_group_not_found"].includes(failure?.detail?.code || failure?.code)) retired = true;
            else error = true;
        } finally {
            sending = false;
            paint();
        }
    }

    const { signal } = lifecycle;
    slot.addEventListener("click", event => {
        if (event.target.closest("[data-group-hide]")) hide();
        if (event.target.closest("[data-group-add]")) void send();
    }, { signal });
    friends.events.addEventListener("change", paint, { signal });
    window.addEventListener("valid:blocked-people-updated", paint, { signal });
    void friends.groupKnown().then(ids => {
        if (!active() || !ids) return;
        known = ids;
        if (members().some(m => m.status === "accepted" && m.user_id !== viewer) &&
            !members().some(m => friends.isBusy(m.user_id)) && !candidates().length) {
            save(checked, String(Date.now() / 1000));
            retired = true;
        }
        paint();
    });
    return {
        paint,
        close() {
            lifecycle.abort();
            clearTimeout(timer);
            resultsSheet?.close();
            slot.hidden = true;
            slot.replaceChildren();
        },
    };
}
