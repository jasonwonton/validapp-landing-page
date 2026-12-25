import { unlockProgress, unlockStep } from "./asks/classmates-model.js";

function boostRow(classmate, { activeBoost, cost, escapeHTML, classmatePickerRowMarkup }) {
    const active = activeBoost("targeted", classmate.user_id);
    return classmatePickerRowMarkup(classmate, {
        dataAttribute: `data-targeted-boost="${escapeHTML(classmate.user_id)}"`,
        disabled: active,
        trailingMarkup: `<span class="nomination-cost ${active ? "active" : ""}">${active ? "Active" : `<span>${cost().toLocaleString("en-US")}</span><img loading="lazy" decoding="async" src="../assets/app/aura.webp" alt="aura">`}</span>`,
    });
}

// ClassmateAddCard: the person opens their profile, the week's hearts and Ask
// Me sit beside the grade, and Add (friends/rows.js) has the trailing edge.
function directoryRow(classmate, { escapeHTML, uiIcon, avatarMarkup, formatGrade, displayName }) {
    const id = escapeHTML(classmate.user_id), grade = formatGrade(classmate.grade || "");
    const hearts = Number(classmate.weekly_vote_count || 0).toLocaleString("en-US");
    const label = [displayName(classmate), grade, `${hearts} this week`, classmate.ask_link_active && "Ask Me is on"].filter(Boolean).join(", ");
    return `<div class="classmate-picker-row classmate-directory-row">
        <button class="classmate-directory-person" type="button" data-directory-classmate="${id}" aria-label="${escapeHTML(label)}">
            ${avatarMarkup(classmate, "row-avatar classmate-picker-avatar")}
            <span class="classmate-picker-copy"><strong>${escapeHTML(displayName(classmate))}</strong><span class="classmate-directory-line">${grade ? `<small>${escapeHTML(grade)}</small>` : ""}<span class="classmate-row-meta">${uiIcon("heart-filled")}${hearts}</span>${classmate.ask_link_active ? `<span class="classmate-ask-indicator">${uiIcon("bubble-question", "ui-icon ask-me-symbol")}</span>` : ""}</span></span>
        </button>
        <span class="add-slot" data-add-slot="${id}" hidden></span>
    </div>`;
}

function showLock({ list, search, signal, current, vote, invite, onAccess }, progress) {
    search.parentElement.classList.add("hidden");
    onAccess({
        is_unlocked: false, lock_reasons: progress.lockReasons, votes_cast: progress.votesCast,
        required_votes: progress.requiredVotes, joined_users: progress.joinedUsers,
        required_joined_users: progress.requiredJoinedUsers,
    });
    const needsFriends = unlockStep(progress) === "joinedUsers";
    const button = document.createElement("button");
    button.type = "button";
    button.className = "primary-button";
    button.textContent = needsFriends ? "More classmates needed" : "Vote to unlock";
    button.addEventListener("click", () => {
        if (current()) needsFriends ? invite(button) : vote();
    }, { signal });
    list.replaceChildren(button);
}

// TargetedBoostSheetView.filteredClassmates keeps current boosts together.
function boostOrder(roster, { gender, normalizedProfileGender, activeBoost }) {
    const normalize = value => {
        const raw = String(value || "").toLowerCase().trim();
        return raw === "m" ? "male" : raw === "f" ? "female" : normalizedProfileGender(raw);
    };
    const preferred = { male: "female", female: "male" }[normalize(gender)];
    return roster.map(person => ({
        person, remaining: Number(activeBoost("targeted", person.user_id)?.remaining_uses || 0),
        preferred: preferred && normalize(person.gender) === preferred,
    })).sort((a, b) => b.remaining - a.remaining || Number(!!b.preferred) - Number(!!a.preferred)
        || (a.person.first_name || "").localeCompare(b.person.first_name || "")).map(row => row.person);
}

// The classmates endpoint has no cursor. Like ClassmatesModel, expand only
// while browsing, without replacing the small, persisted profile preview.
export async function mountRoster(options) {
    const { api, current, signal, list, title, search, status, targeted, loadBlockedPeople,
        blocked, sortClassmatesLikeIOS, displayName, activeBoost, select, offerAdds, isContact } = options;
    const viewer = api.user.id;
    const access = await api.getClassmatesStatus(viewer);
    if (!current()) return;
    if (access?.is_unlocked === false) {
        status.textContent = "";
        return showLock(options, {
            lockReasons: access.lock_reasons || [], votesCast: access.votes_cast, requiredVotes: access.required_votes,
            joinedUsers: access.joined_users, requiredJoinedUsers: access.required_joined_users,
        });
    }
    if (access?.is_unlocked !== true) throw new Error("Missing roster eligibility");
    const [{ classmates, headers }, ready] = await Promise.all([
        api.getClassmatesWithMetadata(viewer, "", null, { signal }), loadBlockedPeople({ roster: true }),
    ]);
    if (!current()) return;
    status.textContent = "";
    const progress = unlockProgress(headers);
    if (!progress.isUnlocked) return showLock(options, progress);
    if (!ready || !blocked() || !Array.isArray(classmates)) throw new Error("Roster unavailable");

    options.onAccess(access);
    const roster = classmates.filter(p => p?.user_id && String(p.user_id) !== String(viewer));
    const people = targeted ? boostOrder(roster, options) : sortClassmatesLikeIOS(roster);
    const more = document.createElement("button");
    more.type = "button";
    more.className = "secondary-button";
    more.textContent = "Load more";
    const drawn = new Map(), row = targeted ? boostRow : directoryRow;
    let matches = [], offset = 0, adds = null;
    function appendBatch() {
        if (!current() || !blocked()) return;
        more.remove();
        const batch = matches.slice(offset, offset + 50);
        list.insertAdjacentHTML("beforeend", batch.map(person => {
            drawn.set(String(person.user_id), person);
            return row(person, options);
        }).join(""));
        offset += batch.length;
        if (targeted && offset < matches.length) list.append(more);
        adds?.fill();
    }
    function render() {
        if (!current()) return;
        list.replaceChildren();
        drawn.clear();
        list.scrollTop = 0;
        const ids = blocked();
        if (!ids) {
            if (!targeted) title.textContent = "Classmates";
            status.textContent = "Could not load classmates.";
            return;
        }
        status.textContent = "";
        const hidden = new Set(ids);
        const eligible = people.filter(p => !hidden.has(String(p.user_id)));
        if (!targeted) title.textContent = `Classmates (${eligible.length})`;
        const query = search.value.trim().toLowerCase();
        matches = query ? eligible.filter(p =>
            `${displayName(p)} ${p.username || ""} ${p.grade || ""}`.toLowerCase().includes(query)) : eligible;
        offset = 0;
        if (matches.length) appendBatch();
        else if (targeted) list.innerHTML = '<div class="empty-card"><strong>No classmates yet</strong><p>Invite more classmates to unlock targeted boosts.</p></div>';
        else status.textContent = query ? "No matching classmates." : "No classmates are visible yet.";
    }

    search.addEventListener("input", render, { signal });
    window.addEventListener("valid:blocked-people-updated", render, { signal });
    if (targeted) window.addEventListener("valid:config-refreshed", render, { signal });
    more.addEventListener("click", appendBatch, { signal });
    list.addEventListener("scroll", () => {
        if (offset < matches.length && list.scrollHeight - list.clientHeight - list.scrollTop < 300) appendBatch();
    }, { signal, passive: true });
    list.addEventListener("click", event => {
        if (!current()) return;
        const tapped = event.target.closest("[data-targeted-boost], [data-directory-classmate]");
        const id = targeted ? tapped?.dataset.targetedBoost : tapped?.dataset.directoryClassmate;
        const person = drawn.get(id);
        if (!person || blocked()?.includes(id) !== false || (targeted && activeBoost("targeted", id))) return;
        select(person);
    }, { signal });
    render();
    if (targeted) return;
    void offerAdds({
        root: list, noticesAfter: list, signal, current,
        find: id => drawn.has(id) ? { person: drawn.get(id), isContact: isContact(id) } : null,
    }).then(ready => { adds = ready; }, () => null);
}
