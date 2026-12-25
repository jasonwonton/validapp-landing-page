import { forYouScreens, forYouUserId, PROFILES_CHANGED } from "./profile-gate.js";
import { overProfileDialogs, profileDetail } from "./profile-detail.js";
import { avatarMarkup, CREATOR_MARK, esc, ICONS } from "./view.js";
import { compactTime } from "./model.js";

// The first read can create the reciprocal setting. Never prefetch it.
export function openViews(identity, api, editor = null) {
    const owner = forYouUserId();
    const screens = forYouScreens();
    const account = screens?.getAPI();
    const session = account?.sessionRevision;
    let enabled, cursor, busy = false, failed = false;
    const seen = new Map();
    const dialog = profileDetail("Profile views", editor, () => busy);
    const sameSession = () => owner && forYouUserId() === owner && screens === forYouScreens()
        && account === screens.getAPI() && session === account?.sessionRevision && screens.enabled();
    const current = () => dialog.open && sameSession();
    const body = dialog.querySelector(".fy-setup-body");
    body.innerHTML = `<p class="fy-setup-body-text">Profiles that viewed yours in the last 7 days. While this is on, profiles you view can see you too.</p>
        <button type="button" class="fy-setup-secondary" data-toggle></button>
        <p class="fy-setup-detail" role="status" hidden></p>
        <div class="fy-setup-card fy-privacy-card" data-list hidden></div>
        <button type="button" class="fy-setup-secondary" data-more hidden>Try again</button>`;
    const list = body.querySelector("[data-list]");
    const scroll = body.parentElement;
    const more = body.querySelector("[data-more]");
    const toggle = body.querySelector("[data-toggle]");
    const status = body.querySelector("[role=status]");
    function draw(message) {
        toggle.textContent = enabled === undefined ? "See profile views" : enabled ? "Turn off profile views" : "Turn on profile views";
        toggle.disabled = more.disabled = busy;
        list.hidden = !seen.size;
        more.hidden = !cursor || !failed;
        status.textContent = message || (busy ? "Loading…" : enabled === false ? "Off: you don't see who viewed you, and your visits aren't shown to anyone."
            : enabled && !seen.size ? "No profile views in the last 7 days." : "");
        status.hidden = !status.textContent;
    }

    async function update(change = false) {
        if (!current() || busy) return;
        busy = true;
        failed = false;
        draw();
        let message;
        try {
            if (change) {
                const answer = await api.setViews(identity.id, !enabled);
                if (!current()) return;
                if (answer?.enabled !== !enabled) throw new Error();
                enabled = answer.enabled;
                cursor = null;
                seen.clear();
                list.replaceChildren();
                if (!enabled) return;
            }
            const first = !cursor;
            const page = await api.views(identity.id, cursor);
            if (!current()) return;
            if (typeof page?.enabled !== "boolean" || !Array.isArray(page.viewers)) throw new Error();
            enabled = page.enabled;
            if (!enabled) {
                seen.clear();
                list.replaceChildren();
                cursor = null;
                return;
            }
            cursor = page.next_cursor !== cursor ? page.next_cursor : null;
            const rows = [];
            for (const item of page.viewers) {
                if (!item.id || seen.has(item.id) || screens.blocked(item.id)) continue;
                seen.set(item.id, item);
                if (item.avatar_url) forYouScreens()?.mediaKeys.handHeaders(item.avatar_url, item.avatar_request_headers);
                const label = `${avatarMarkup(item, { size: "comment" })}<span>@${esc(item.username)}${item.creator_badge ? CREATOR_MARK : ""}</span>
                    <small>${esc(compactTime(item.viewed_at))}</small>`;
                rows.push(`<button type="button" class="fy-privacy-option fy-privacy-link" data-haptic="selection" data-viewer="${esc(item.id)}">${label}${ICONS.back}</button>`);
            }
            list.insertAdjacentHTML("beforeend", rows.join(""));
            if (first && rows.length && page.has_new_views && page.seen_through) {
                requestAnimationFrame(() => {
                    if (current() && enabled && !document.hidden && !list.hidden) void api.seenViews(identity.id, page.seen_through).catch(() => {});
                });
            }
        } catch {
            failed = true;
            message = change ? "Couldn't change profile views. Try again." : "Couldn't load profile views. Try again.";
        } finally {
            busy = false;
            if (current()) { draw(message); loadNear(); }
        }
    }
    // As on the iPhone, the last row coming near brings the next page; only a failed one needs a tap.
    function loadNear() {
        if (cursor && !busy && !failed && scroll.scrollHeight - scroll.clientHeight - scroll.scrollTop < 200) void update();
    }
    scroll.addEventListener("scroll", loadNear, { passive: true });
    toggle.onclick = () => update(enabled !== undefined);
    more.onclick = () => update();
    list.onclick = async event => {
        const button = event.target.closest("[data-viewer]");
        const item = seen.get(button?.dataset.viewer);
        if (!current() || !item || busy || screens.blocked(item.id)) return;
        const viewer = { ...item, identity_kind: "alt", user_id: item.id, is_mine: false };
        if (!editor) {
            dialog.close();
            return screens.openViewer(viewer, sameSession);
        }
        if (!editor.open) return;
        const switcher = document.querySelector("dialog[data-for-you-switcher][open]");
        const origin = history.state?.detail;
        const parent = document.getElementById(origin);
        let changed = false;
        const invalidate = () => { changed = true; };
        const active = () => !changed && sameSession() && (!parent || (parent.isConnected && !parent.classList.contains("hidden")));
        window.addEventListener(PROFILES_CHANGED, invalidate);
        try {
            await overProfileDialogs([dialog, editor, switcher].filter(Boolean), async () => {
                await screens.openViewer(viewer, active);
                // Toolbar Back hides the profile before history moves. Restoring
                // the switcher's sheet too early lets that Back dismiss it too.
                if (switcher && active() && history.state?.detail !== origin) {
                    await new Promise(resolve => {
                        const done = () => { clearTimeout(timer); window.removeEventListener("popstate", done); resolve(); };
                        const timer = setTimeout(done, 350);
                        window.addEventListener("popstate", done, { once: true });
                    });
                }
                if (!active()) return;
                for (const row of [...list.children]) {
                    if (!screens.blocked(row.dataset.viewer)) continue;
                    seen.delete(row.dataset.viewer);
                    row.remove();
                }
                draw();
            }, active);
        } catch {
            if (current()) draw("Couldn't load profile views. Try again.");
        } finally {
            window.removeEventListener(PROFILES_CHANGED, invalidate);
            if (current()) (button.isConnected ? button : toggle).focus({ preventScroll: true });
        }
    };
    draw();
    return dialog;
}
