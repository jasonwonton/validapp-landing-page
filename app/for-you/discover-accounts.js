// DiscoverProfileRow.swift. Relationships belong to the profile that searched.
// Top and Accounts share changes, including ones made on the opened profile.
import { COPY, formatShort } from "./model.js";
import { hasForYouProfile } from "./setup-model.js";
import { CREATOR_MARK, SCHOOL_MARK, avatarMarkup, esc } from "./view.js";

function detail(item) {
    const parts = [];
    if (Number.isFinite(item.followers)) parts.push(`${formatShort(item.followers)} ${item.followers === 1 ? "follower" : "followers"}`);
    if (item.posts > 0) parts.push(`${formatShort(item.posts)} ${item.posts === 1 ? "post" : "posts"}`);
    if (item.bio?.trim()) parts.push(item.bio.trim());
    return parts.join(" · ");
}

export function createSearchAccounts({ selection, hooks, blocked, body, current }) {
    const actor = hasForYouProfile(selection()) ? selection().identity_id : null;
    const items = new Map();
    const changes = new Map();
    const pending = new Set();

    function action(item) {
        if (!actor || actor === item.id || typeof item.is_following !== "boolean" || item.can_follow === false) return "";
        const state = changes.get(item.id);
        if (state?.following ?? item.is_following) return '<span class="fy-search-status">Following</span>';
        if (state?.requested ?? item.requested) return `<span class="fy-search-status">${COPY.requested}</span>`;
        const label = item.follows_you ? COPY.followBack : COPY.follow;
        return `<button type="button" class="fy-search-follow" data-fy-search-follow="${esc(item.id)}" data-haptic="selection"
            aria-label="${esc(label)} @${esc(item.username)}"${pending.has(item.id) ? ' disabled aria-busy="true"' : ""}>${label}</button>`;
    }

    function row(item) {
        items.set(item.id, item);
        const line = detail(item);
        return `<div class="fy-discover-row fy-search-account">
            <button class="fy-discover-row-main" type="button" data-fy-open-account="${esc(item.id)}">
                ${avatarMarkup(item, { size: "row" })}
                <span class="fy-discover-row-text">
                    <span class="fy-search-handle"><strong>@${esc(item.username)}</strong>${item.creator_badge ? CREATOR_MARK : ""}${item.school_email_verified ? SCHOOL_MARK : ""}</span>
                    ${line ? `<small>${esc(line)}</small>` : ""}
                </span>
            </button>
            <span data-fy-search-action="${esc(item.id)}" aria-live="polite">${action(item)}</span>
        </div>`;
    }

    function paint(id) {
        if (!current()) return;
        const slot = body.querySelector(`[data-fy-search-action="${CSS.escape(id)}"]`);
        if (slot) slot.innerHTML = action(items.get(id));
    }

    function changed(id, next) {
        if (!items.has(id) || blocked(id)) return;
        changes.set(id, next);
        paint(id);
    }

    async function follow(id) {
        if (!actor || !items.has(id) || pending.has(id) || actor !== selection()?.identity_id || blocked(id)) return;
        pending.add(id);
        paint(id);
        try {
            const check = hooks.actorCheck();
            if (check && !await check) return;
            if (current() && !blocked(id)) await hooks.follow(id, { expectedActor: actor });
        } finally {
            pending.delete(id);
            paint(id);
        }
    }

    return { row, follow, changed };
}
