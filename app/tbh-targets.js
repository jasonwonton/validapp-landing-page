import { uiIcon } from "./ui-icons-more.js";
import { reconcileKeyedElements } from "./keyed-list.js";

function tbhTargetStatus(target) {
    if (target.state === "active") return "Requested";
    if (target.state !== "cooldown" || !target.next_allowed_at) return "Unavailable";
    const remaining = Date.parse(target.next_allowed_at) - Date.now();
    if (remaining <= 0) return "Available";
    if (remaining < 3_600_000) return "Again soon";
    if (remaining < 86_400_000) return `Again in ${Math.max(1, Math.ceil(remaining / 3_600_000))}h`;
    return "Again tomorrow";
}

// The targets endpoint owns visibility and eligibility. The directory only
// supplies optional grades and thumbnails and may end before the first match.
export function createTargetPicker({ api, profile, current, signal, classmatePickerRowMarkup, escapeHTML, onTargets, onProfile }) {
    const owner = api.user.id;
    const directory = new Map();
    const targets = new Map();
    const names = new Intl.Collator(undefined, { sensitivity: "base" });
    const seen = new Set();
    let query = [profile?.first_name, profile?.last_name].filter(Boolean).join(" ").trim() || profile?.username || "";
    query = query.slice(0, 100);
    let requestedId = profile?.user_id;
    let list, timer, request, cursor = null, failed = false, offset = 0;
    const active = () => current() && list?.isConnected;
    const busy = () => Boolean(timer || request);

    function render() {
        if (!active()) return;
        const rows = [...targets.values()].sort((a, b) =>
            Number(b.state === "eligible") - Number(a.state === "eligible")
            || names.compare(a.first_name, b.first_name));
        const entries = rows.map(target => ({
            key: target.user_id,
            html: classmatePickerRowMarkup(target, {
                dataAttribute: `data-tbh-target="${escapeHTML(target.user_id)}"`,
                disabled: target.state !== "eligible",
                trailingMarkup: target.state === "eligible" ? '<span class="classmate-picker-chevron" aria-hidden="true">' + uiIcon("next") + '</span>' : `<small>${escapeHTML(tbhTargetStatus(target))}</small>`,
            }),
        }));
        if (busy()) {
            const message = query ? "Searching classmates…" : "Loading classmates…";
            entries.push({ key: "status", html: `<div role="status" class="classmate-picker-empty">${message}</div>` });
        } else if (failed || cursor) {
            if (failed) entries.push({ key: "error", html: '<div role="alert" class="classmate-picker-empty">Couldn\'t load classmates</div>' });
            entries.push({ key: "next", html: `<button class="secondary-button" type="button" data-tbh-more>${failed ? "Try again" : "Load more"}</button>` });
        } else if (!rows.length) {
            entries.push({ key: "empty", html: '<div role="status" class="classmate-picker-empty">No classmates match your search.</div>' });
        }
        reconcileKeyedElements(list, entries, { keepElements: true });
    }

    // One metadata lookup per visit, never per keystroke or cursor.
    function enriched(target) {
        const person = directory.get(target.user_id);
        if (!person) return target;
        return {
            ...person, ...target,
            profile_picture_url: person.profile_picture_url || target.profile_picture_url,
            profile_picture_url_thumb: person.profile_picture_url_thumb || target.profile_picture_url,
            profile_picture_url_medium: person.profile_picture_url_medium || person.profile_picture_url || target.profile_picture_url,
        };
    }
    void api.getClassmatesWithMetadata(owner, "", 500, { signal }).then(response => {
        if (!current()) return;
        for (const person of response.classmates) directory.set(person.user_id, person);
        if (!targets.size) return;
        for (const [id, target] of targets) targets.set(id, enriched(target));
        onTargets([...targets.values()]);
        render();
    }).catch(() => {});

    async function load() {
        if (!active() || busy()) return;
        const read = request = new AbortController();
        failed = false;
        render();
        try {
            const page = await api.getTbhRequestTargets(owner, query, cursor, { signal: read.signal });
            if (request !== read || !active()) return;
            for (const target of page.items) targets.set(target.user_id, enriched(target));
            if (cursor) seen.add(cursor);
            cursor = seen.has(page.next_cursor) ? null : page.next_cursor || null;
            onTargets([...targets.values()]);
            if (requestedId && targets.get(requestedId)?.state === "eligible") {
                const id = requestedId;
                requestedId = null;
                onProfile(id);
            }
        } catch {
            if (request === read) failed = true;
        } finally {
            if (request === read) {
                request = null;
                render();
            }
        }
    }

    function cancel() {
        clearTimeout(timer);
        timer = null;
        request?.abort();
        request = null;
    }
    function pause() {
        cancel();
        if (list) offset = list.scrollTop;
        list = null;
    }
    signal.addEventListener("abort", pause, { once: true });

    function mount(input, container) {
        list = container;
        input.maxLength = 100;
        input.value = query;
        input.oninput = () => {
            if (!active() || container !== list || query === input.value.trim()) return;
            cancel();
            query = input.value.trim();
            requestedId = cursor = null;
            failed = false;
            targets.clear();
            seen.clear();
            onTargets([]);
            list.scrollTop = 0;
            timer = setTimeout(() => { timer = null; void load(); }, 350);
            render();
        };
        list.onscroll = () => {
            if (container === list && cursor && !failed && list.scrollTop > 0 &&
                list.scrollHeight - list.clientHeight - list.scrollTop < 140) void load();
        };
        list.onclick = event => {
            if (container === list && event.target.closest("[data-tbh-more]")) void load();
        };
        if (!targets.size) void load();
        else {
            render();
            list.scrollTop = offset;
        }
    }
    return { mount, pause };
}
