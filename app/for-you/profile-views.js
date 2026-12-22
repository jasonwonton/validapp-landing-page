import { forYouConfig, forYouScreens, forYouUserId } from "./profile-gate.js";
import { profileDetail } from "./profile-detail.js";
import { avatarMarkup, CREATOR_MARK, esc } from "./view.js";
import { compactTime } from "./model.js";

// The first read can create the reciprocal setting. Never prefetch it.
export function openViews(identity, api, editor = null) {
    const owner = forYouUserId();
    let enabled, cursor, busy = false;
    const seen = new Map();
    const dialog = profileDetail("Profile views", editor, () => busy);
    const current = () => dialog.open && owner && forYouUserId() === owner
        && forYouConfig().enable_web_for_you === true && forYouConfig().for_you_enabled === true;
    const body = dialog.querySelector(".fy-setup-body");
    body.innerHTML = `<p class="fy-setup-body-text">Profiles that viewed yours in the last 7 days. While this is on, profiles you view can see you too.</p>
        <button type="button" class="fy-setup-secondary" data-toggle></button>
        <p class="fy-setup-detail" role="status" hidden></p>
        <div class="fy-setup-card fy-privacy-card" data-list hidden></div>
        <button type="button" class="fy-setup-secondary" data-more hidden>Load more</button>`;
    const list = body.querySelector("[data-list]");
    const more = body.querySelector("[data-more]");
    const toggle = body.querySelector("[data-toggle]");
    const status = body.querySelector("[role=status]");
    function draw(message) {
        toggle.textContent = enabled === undefined ? "See profile views" : enabled ? "Turn off profile views" : "Turn on profile views";
        toggle.disabled = more.disabled = busy;
        list.hidden = !seen.size;
        more.hidden = !cursor;
        status.textContent = message || (busy ? "Loading…" : enabled === false ? "Your visits are hidden. Turning this on starts a new history."
            : enabled && !seen.size ? "No profile views in the last 7 days." : "");
        status.hidden = !status.textContent;
    }

    async function update(change = false) {
        if (!current() || busy) return;
        busy = true;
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
                window.ValidPreferences?.haptic?.("selection");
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
                if (!item.id || seen.has(item.id)) continue;
                seen.set(item.id, item);
                if (item.avatar_url) forYouScreens()?.mediaKeys.handHeaders(item.avatar_url, item.avatar_request_headers);
                const label = `${avatarMarkup(item, { size: "comment" })}<span>@${esc(item.username)}${item.creator_badge ? CREATOR_MARK : ""}</span>
                    <small>${esc(compactTime(item.viewed_at))}</small>`;
                rows.push(editor ? `<div class="fy-privacy-option">${label}</div>`
                    : `<button type="button" class="fy-privacy-option" data-viewer="${esc(item.id)}">${label}</button>`);
            }
            list.insertAdjacentHTML("beforeend", rows.join(""));
            if (first && rows.length && page.has_new_views && page.seen_through) {
                requestAnimationFrame(() => {
                    if (current() && enabled && !document.hidden && !list.hidden) void api.seenViews(identity.id, page.seen_through).catch(() => {});
                });
            }
        } catch {
            message = change ? "Couldn't change profile views. Try again." : "Couldn't load profile views. Try again.";
        } finally {
            busy = false;
            if (current()) draw(message);
        }
    }
    toggle.onclick = () => update(enabled !== undefined);
    more.onclick = () => update();
    list.onclick = event => {
        const item = seen.get(event.target.closest("[data-viewer]")?.dataset.viewer);
        if (!current() || !item || busy) return;
        dialog.close();
        void forYouScreens()?.openProfile({ ...item, identity_kind: "alt", user_id: item.id, is_mine: false });
    };
    draw();
    return dialog;
}
