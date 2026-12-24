import { isContentRefusal, userMessage } from "./user-message.js";
import { uiIcon } from "./ui-icons.js";

// The same sheet serves polls, TBHs and both kinds of comment. Each opening
// owns its pending reads, even when the user reopens the same target.
const PAGE = 50;
export function bindReactionLedger({ dialog, list, ensureBlocks, blocked, openProfile, reactions, avatar, time, esc, offerAdds }) {
    let active;

    function clear() {
        active?.observer?.disconnect();
        active?.life.abort();
        active = null;
        list.replaceChildren();
    }
    function close() { clear(); dialog.close(); }
    function current(view) {
        if (!view || active !== view) return false;
        if (!dialog.open || !view.valid()) { close(); return false; }
        return true;
    }

    function personButton(person) {
        const name = [person.first_name, person.last_name].filter(Boolean).join(" ").trim() || "Valid user";
        const reaction = reactions.get(person.reaction_type);
        const stamp = time(person.reacted_at);
        const id = esc(String(person.user_id));
        return `<div class="reactor-row"><button type="button" data-reactor-id="${id}">
            ${avatar(person, "row-avatar")}<span><strong>${esc(name)}</strong>
            ${stamp ? `<time datetime="${esc(person.reacted_at)}">${esc(stamp)}</time>` : ""}</span></button>
            <span class="reactor-mark" role="img" aria-label="${esc(reaction?.label || "Reaction")}">${reaction?.emoji || uiIcon("smile")}</span>
            <span class="add-slot" data-add-slot="${id}" hidden></span>
        </div>`;
    }

    async function load(view) {
        if (!current(view) || view.loading) return;
        view.loading = true;
        view.observer?.disconnect();
        const { footer, people } = view;
        footer.textContent = "Loading reactions…";
        try {
            if (!await ensureBlocks({ feed: true })) throw new Error();
            if (!current(view)) return;
            const page = await view.read(view.offset, PAGE, view.cursor);
            if (!current(view)) return;
            if (!Array.isArray(page)) throw new Error();
            const rows = [];
            for (const person of page) {
                if (!person?.user_id) continue;
                const id = String(person.user_id);
                if (people.has(id) || blocked(view.viewer, id)) continue;
                rows.push(personButton(person));
                people.set(id, person);
            }
            footer.insertAdjacentHTML("beforebegin", rows.join(""));
            footer.replaceChildren();
            view.adds?.fill();
            const last = page.at(-1);
            // Advance by raw server rows, including blocked and duplicate
            // entries. A repeated boundary cannot trigger an endless fetch.
            if (page.length === PAGE && last?.user_id && last.reacted_at &&
                (last.user_id !== view.cursor?.user_id || last.reacted_at !== view.cursor?.reacted_at)) {
                view.offset += page.length;
                view.cursor = { user_id: last.user_id, reacted_at: last.reacted_at };
                footer.innerHTML = '<button type="button" data-next-reactors>Load more</button>';
                view.observer?.observe(footer);
            } else if (!people.size) {
                footer.innerHTML = "<strong>No reactions yet</strong><p>Be the first to react.</p>";
            }
        } catch (error) {
            if (!current(view)) return;
            const refused = isContentRefusal(error) || (error?.status === 403 && !error.detail);
            if (refused) {
                view.offset = 0;
                view.cursor = undefined;
                people.clear();
                list.replaceChildren(footer);
            }
            const detail = refused ? "Please try again." : userMessage(error, "Please try again.");
            footer.innerHTML = `<strong>Couldn't load reactions</strong><p>${esc(detail)}</p>
                <button type="button" data-next-reactors>Try again</button>`;
        } finally { view.loading = false; }
    }

    list.addEventListener("click", event => {
        if (!current(active)) return;
        if (event.target.closest("[data-next-reactors]")) return void load(active);
        const id = event.target.closest("[data-reactor-id]")?.dataset.reactorId;
        const person = active.people.get(id);
        if (!person) return;
        const allowed = !blocked(active.viewer, id);
        close();
        if (allowed) openProfile(id, person);
    });
    dialog.addEventListener("close", () => { if (!dialog.open) clear(); });
    for (const event of ["valid:signed-out", "valid:session-expired", "pagehide"]) {
        window.addEventListener(event, () => { if (active) close(); });
    }
    window.addEventListener("valid:blocked-people-updated", () => {
        if (!current(active)) return;
        for (const id of active.people.keys()) if (blocked(active.viewer, id)) return close();
    });

    return function show({ viewer, valid, read }) {
        clear();
        if (!valid()) return;
        const footer = document.createElement("div");
        footer.className = "reactor-status";
        footer.setAttribute("role", "status");
        const view = active = { viewer, valid, read, people: new Map(), offset: 0, footer, life: new AbortController() };
        if ("IntersectionObserver" in window) {
            view.observer = new IntersectionObserver(entries => {
                if (entries.some(entry => entry.isIntersecting)) void load(view);
            }, { root: list, rootMargin: "0px 0px 60px" });
        }
        list.append(footer);
        dialog.showModal();
        list.scrollTop = 0;
        void load(view);
        void offerAdds({
            root: list, noticesAfter: list, signal: view.life.signal, current: () => active === view && dialog.open && valid(),
            find: id => view.people.has(id) ? { person: view.people.get(id) } : null,
        }).then(adds => { view.adds = adds; }, () => null);
    };
}
