import { uiIcon } from "../ui-icons-more.js";
import { getFriends } from "./api.js";
import { firstName, listFailureMessage, rowPill, sameId } from "./model.js";
import { faceMarkup, quickAddCard } from "./view.js";
import { sentRequest } from "./wave.js";

const LIMIT = 8;
const DAY = 86400000;

export function offersSuggested(value, now = new Date()) {
    const day = String(value || "").slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return false;
    const birth = new Date(day + "T00:00:00Z");
    if (!Number.isFinite(+birth) || !+birth || birth.toISOString().slice(0, 10) !== day) return false;
    return new Date(birth.getUTCFullYear() + 13, birth.getUTCMonth(), birth.getUTCDate()) <= now;
}

function canCheck(storage, seen, empty) {
    try {
        return !storage.getItem(seen) && Date.now() - Number(storage.getItem(empty) || 0) >= DAY;
    } catch { return false; }
}

// Launch only. If the user has moved on, don't cover their next screen or
// mark the intro seen. Nothing about friends or suggestions is persisted.
export function scheduleIntro({ requests, request, store, flows, wave, storage, faceURL, openPage, viewer, current, busy, birth, ensureBlocks, blocked }) {
    const seen = "friends.introSeen." + viewer.toLowerCase();
    const empty = "friends.introEmptyCheckedAt." + viewer.toLowerCase();
    const scope = new AbortController();
    const { signal } = scope;
    let dialog, timer;
    const valid = () => !signal.aborted && current();
    const quiet = () => valid() && !busy() && canCheck(storage, seen, empty);
    const stop = () => {
        if (signal.aborted) return;
        scope.abort();
        clearTimeout(timer);
        if (dialog) {
            if (wave.nudge?.host && dialog.contains(wave.nudge.host)) wave.dismiss();
            dialog.close();
            dialog.remove();
            dialog = null;
        }
    };
    if (!quiet()) return stop;
    const moved = () => { if (!dialog) stop(); };
    for (const event of ["pointerdown", "keydown", "wheel", "popstate", "visibilitychange"]) {
        window.addEventListener(event, moved, { capture: true, signal });
    }
    for (const event of ["pagehide", "valid:session-expired", "valid:signed-out"]) {
        window.addEventListener(event, stop, { signal });
    }
    window.addEventListener("valid:config-refreshed", () => { if (!current()) stop(); }, { signal });
    timer = setTimeout(() => void check().catch(stop), 2000);
    return stop;

    async function check() {
        if (!quiet() || !await ensureBlocks({ feed: true }) || !quiet()) return stop();
        const page = await getFriends(request, viewer, { limit: LIMIT });
        if (!quiet() || !Number.isSafeInteger(page?.total) || page.total < 0) return stop();
        const discover = page.total === 0;
        if (discover) {
            const permissions = await requests;
            if (!permissions || !quiet()) return stop();
            if (!permissions.can_add_people) {
                storage.setItem(empty, String(Date.now()));
                return stop();
            }
            await store.loadAddQuota();
            if (!quiet()) return stop();
        }
        const suggestions = discover ? await store.loadSuggestions() : null;
        if (!quiet() || (discover && !suggestions)) return stop();
        const candidates = discover ? (suggestions.enabled ? suggestions.items : []) : page.friends;
        if (!Array.isArray(candidates)) return stop();
        const allowed = id => !sameId(id, viewer) && !store.isForgotten(id) && !blocked(viewer, id);
        const people = candidates.filter(p => p?.user_id && allowed(p.user_id)).slice(0, LIMIT);
        if (!people.length) {
            if (discover && !candidates.length) storage.setItem(empty, String(Date.now()));
            return stop();
        }
        dialog = document.createElement("dialog");
        dialog.className = "modal friends-intro";
        dialog.dataset.friendsIntro = "";
        dialog.setAttribute("aria-labelledby", "friendsIntroTitle");
        const live = () => valid() && dialog.open;
        const faces = people.map(p => faceMarkup(p, { url: faceURL(p.profile_picture_url), size: "row" })).join("");
        const title = discover ? "Find your people" : "Your friends are here";
        dialog.innerHTML = `<div class="friends-intro-content">
            ${discover ? "" : `<div class="friends-intro-faces">${faces}</div>`}
            <h2 id="friendsIntroTitle">${title}</h2>
            ${discover ? '<div class="friends-intro-message"><p>Add people you know. Friends can message you without a request.</p></div>' :
                `<p>You already have ${page.total} ${page.total === 1 ? "friend" : "friends"} on Valid</p>`}
            ${discover ? '<div class="quick-add-rail"></div><div role="status"></div>' :
                `<div class="friends-intro-info"><p>${uiIcon("chat")}Friends can message you without a request.</p>
                ${offersSuggested(birth()) ? `<p>${uiIcon("person-badge-plus")}Add more people you know.</p>` : ""}</div>`}
            <button type="button" class="primary-button" autofocus data-haptic="selection" data-see>${discover ? "See suggestions" : "See friends"}</button>
            <button type="button" data-later>Not now</button></div>`;
        const see = dialog.querySelector("[data-see]");
        const rail = dialog.querySelector(".quick-add-rail");
        const status = dialog.querySelector("[role=status]");
        const pending = new Set(), sent = new Set();
        const relation = id => store.relation(id) || "none";

        function render() {
            const activeId = rail.contains(document.activeElement) ? document.activeElement.dataset.personId : null;
            const cards = people.filter(p => !sent.has(p.user_id) && allowed(p.user_id)
                && (pending.has(p.user_id) || ["none", "added_you"].includes(relation(p.user_id))));
            const old = rail.scrollLeft;
            rail.innerHTML = cards.map(p => quickAddCard(p, {
                intro: true, faceOf: person => faceURL(person.profile_picture_url),
                pillOf: person => rowPill({ name: firstName(person), relation: relation(person.user_id),
                    canAdd: store.state.requests?.can_add_people === true, addPaused: !!store.addLimitMessage() }),
                busyOf: person => pending.has(person.user_id) || store.isBusy(person.user_id),
            })).join("");
            rail.scrollLeft = old;
            if (activeId) {
                const restored = [...rail.querySelectorAll("button:enabled")].find(b => b.dataset.personId === activeId);
                (restored || see).focus({ preventScroll: true });
            }
            const limit = store.addLimitMessage(), all = !limit && !cards.length && sent.size;
            status.textContent = limit || (all ? "Requests sent" : "");
            status.classList.toggle("is-sent", Boolean(all));
            if (all) status.insertAdjacentHTML("afterbegin", uiIcon("checkmark-circle-filled"));
        }
        store.events.addEventListener("change", ({ detail }) => {
            if (!live() || detail.kind === "reset" || people.some(p => !allowed(p.user_id))) return stop();
            if (!discover) return;
            if (!store.canAddPeople()) return stop();
            if (["requests", "limit", "relation"].includes(detail.kind) && !pending.has(detail.personId)) render();
        }, { signal });
        if (discover) {
            render();
            if (!rail.childElementCount) return stop();
            rail.addEventListener("click", async event => {
                const button = event.target.closest("button[data-person-id]");
                if (!button || button.disabled) return;
                const id = button.dataset.personId;
                const person = people.find(p => p.user_id === id);
                const back = button.dataset.quickAddAct === "follow-back";
                const eligible = () => live() && allowed(id) && !sent.has(id) && !store.isBusy(id)
                    && store.state.requests?.can_add_people === true && (back || !store.addLimitMessage())
                    && relation(id) === (back ? "added_you" : "none");
                if (!person || pending.has(id) || !eligible()) return;
                const index = [...rail.children].indexOf(button.closest("[data-quick-add-card]"));
                pending.add(id);
                button.disabled = true;
                const outcome = await (back ? flows.followBack(person, { signal, current: eligible }) : flows.follow(person, { signal, current: eligible }));
                pending.delete(id);
                if (!live() || !allowed(id)) return;
                if (outcome.ok) sent.add(id);
                render();
                if (!outcome.ok) status.textContent = listFailureMessage(outcome) || "";
                const next = rail.children[Math.min(index, rail.children.length - 1)]?.querySelector("button:enabled");
                if (!dialog.contains(document.activeElement)) (next || see).focus({ preventScroll: true });
                if (!back && outcome.ok) {
                    const nudge = sentRequest({ viewerId: viewer, person, outcome: outcome.outcome });
                    if (nudge) wave.show(nudge, { host: dialog.querySelector(".friends-intro-message"), current: () => live() && allowed(id) });
                }
            });
        }
        dialog.querySelector("[data-later]").onclick = stop;
        see.onclick = () => {
            if (!live()) return stop();
            stop();
            if (current()) void openPage({ opensAllSuggestions: discover });
        };
        dialog.addEventListener("close", stop, { once: true });
        window.addEventListener("valid:blocked-people-updated", () => {
            if (!live() || people.some(p => !allowed(p.user_id))) stop();
        }, { signal });
        document.body.append(dialog);
        dialog.showModal();
        if (dialog.open) storage.setItem(seen, "1");
    }
}
