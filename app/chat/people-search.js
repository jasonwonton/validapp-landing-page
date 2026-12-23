// MainSearchScreen: search the same eligible people as New Chat. Keep the
// history results mounted while a username lookup or a friend action settles.
import { displayName, firstName, isSearching, looksLikeUsername, normalizeUsername, sameId } from "../friends/model.js";
import { mediaImageMarkup } from "../media-url.js";
import { personActions, personCard } from "./creation-friends.js";
import { loadPeople } from "./creation-people.js";
import { escapeChatHTML as esc, safeMediaURL } from "./models.js";

const PEOPLE_LIMIT = 8;
const LOOKUP_DELAY = 400;

function lookupPerson(card) {
    return {
        id: String(card.user_id), name: displayName(card), first: firstName(card),
        username: card.username, avatar: card.profile_picture_url, school: card.school_name, grade: card.grade,
    };
}

function row(person, api, action) {
    const image = safeMediaURL(person.avatar, api);
    const initial = person.name.slice(0, 1);
    const avatar = image ? mediaImageMarkup(image, { initials: initial }) : esc(initial);
    const subtitle = person.username ? "@" + person.username : person.school;
    const button = `<button type="button" class="chat-person-row" data-search-person="${esc(person.id)}">
        <span class="chat-avatar" aria-hidden="true">${avatar}</span>
        <span class="chat-person-copy"><strong>${esc(person.name)}</strong>${subtitle ? `<small>${esc(subtitle)}</small>` : ""}</span>
    </button>`;
    return action ? `<div class="chat-person-with-action">${button}${action}</div>` : button;
}

export function peopleSearch({ current, api, owner, signal, friends, input, host, isBlocked, ensureBlocks, openProfile, feedback, showToast }) {
    const { store, flows } = friends;
    const placeholder = input.placeholder;
    let directory, graphReady = false, query, exact, timer, controls, visit, drawn;
    const visible = new Map();
    const active = () => !signal.aborted && current() && friends.enabled();
    const canAdd = () => graphReady && sameId(store.state.userId, owner)
        && store.state.requests?.can_add_people && !store.state.requestsError;
    const foreground = () => active() && !document.hidden && !host.closest('[data-chat-screen="list"]').classList.contains("hidden")
        && !document.body.classList.contains("detail-screen-open");
    const allowed = id => !sameId(id, owner) && !directory.blocked.has(id) && !isBlocked(owner, id)
        && !store.isForgotten(id) && !store.card(id)?.blocked_by_viewer;
    const clear = () => {
        drawn = null;
        visible.clear();
        host.replaceChildren();
        host.classList.add("hidden");
    };

    function render() {
        if (!active() || !directory || !query || !sameId(store.state.userId, owner)) return clear();
        visible.clear();
        // Pre-index the roster once, then stop as soon as the eight visible
        // slots are filled. A username match outside the roster leads.
        if (exact && canAdd() && allowed(exact.id)) visible.set(exact.id, exact);
        for (const person of directory.people) {
            if (!person.search.includes(query) || visible.has(person.id) || !allowed(person.id)) continue;
            visible.set(person.id, person);
            if (visible.size === PEOPLE_LIMIT) break;
        }
        if (!visible.size) return clear();
        host.classList.remove("hidden");
        const html = "<h2>People</h2>" + [...visible.values()].map(person =>
            row(person, api, canAdd() ? controls.markup(person) : "")).join("");
        // Background relationship events must not interrupt a tap or hold.
        if (drawn !== html) host.innerHTML = drawn = html;
    }

    function update() {
        clearTimeout(timer);
        visit?.abort();
        exact = null;
        input.form.classList.toggle("search-with-people", active());
        input.placeholder = active() ? "Search people and chats" : placeholder;
        if (active()) input.setAttribute("aria-description", "Search people by name or username");
        else input.removeAttribute("aria-description");
        query = isSearching(input.value) ? normalizeUsername(input.value) : "";
        if (!active() || !query) return clear();
        visit = new AbortController();
        const local = visit.signal;
        const valid = () => !local.aborted && active() && query === normalizeUsername(input.value);
        controls = personActions({
            store, flows, signal: local, active: valid, refresh: render, showToast, attribute: "data-search-friend",
            find: id => visible.get(id), working: () => !foreground(),
            available: id => valid() && canAdd() && visible.has(id)
                && allowed(id) && !store.card(id)?.notFound,
        });
        render();
        if (!canAdd() || !looksLikeUsername(query)) return;
        timer = setTimeout(async () => {
            if (!valid() || !canAdd()) return;
            try {
                const card = await store.lookup(query);
                if (!valid() || !canAdd() || !card?.user_id || normalizeUsername(card.username) !== query) return;
                exact = lookupPerson(card);
                render();
            } catch { /* A failed username lookup leaves local matches alone. */ }
        }, LOOKUP_DELAY);
    }

    async function showProfile(button) {
        if (!button.isConnected || !foreground()) return;
        const id = button.dataset.searchPerson;
        const person = visible.get(id);
        if (!person || !allowed(id)) return;
        const ready = await ensureBlocks({ feed: true });
        if (!button.isConnected || !foreground()) return;
        if (!ready || !allowed(id)) return render();
        feedback("selection");
        input.blur();
        return openProfile(personCard(person), { unavailableToast: true });
    }

    host.addEventListener("click", event => {
        const button = event.target.closest("button");
        if (!button || !foreground()) return;
        if (button.dataset.searchFriend) return controls.act(button.dataset.personId, button.dataset.searchFriend);
        return showProfile(button);
    }, { signal });

    store.events.addEventListener("change", render, { signal });
    window.addEventListener("valid:blocked-people-updated", render, { signal });
    window.addEventListener("valid:config-refreshed", update, { signal });
    signal.addEventListener("abort", () => {
        clearTimeout(timer);
        visit?.abort();
        input.form.classList.remove("search-with-people");
        input.placeholder = placeholder;
        input.removeAttribute("aria-description");
        clear();
    }, { once: true });

    update();
    void Promise.all([loadPeople(api, owner, signal), ensureBlocks({ feed: true })]).then(([data]) => {
        if (!active() || !data) return;
        directory = data;
        for (const person of directory.people) {
            person.search = [person.name, person.username, person.school].filter(Boolean).join(" ").toLowerCase();
        }
        render();
    }).catch(() => { if (active()) clear(); });
    void store.loadRequests().then(async requests => {
        if (!active() || !requests?.can_add_people) return;
        await Promise.all([store.loadAddQuota(), store.loadAllFriends()]);
        if (!active()) return;
        graphReady = true;
        update();
    });
    return { update, showProfile };
}
