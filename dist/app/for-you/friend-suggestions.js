// Only this server list may associate a friend's name with a For You handle.
// Keep it in the open screen, never in the main-profile or search caches.
import { CREATOR_MARK, SCHOOL_MARK, esc, ICONS } from "./view.js";
import { ACTION_TITLE } from "./follow-lists-model.js";
import { unfollowConfirm } from "./follow-lists.js";
import { suggestionConsentCard } from "./profile-edit.js";
import { noticeMarkup } from "./setup.js";
import { hasForYouProfile } from "./setup-model.js";
import { PROFILES_CHANGED } from "./profile-gate.js";

export async function showSuggestions({ identity, setupAPI, screens, screen, whenHidden, current }) {
    const handle = "@" + esc(identity.username);
    const rows = new Map();
    const cursors = new Set();
    let cursor = null;
    let busy = false;
    let error = null;
    const live = () => current() && screen.isConnected && !screen.classList.contains("hidden");
    screen.innerHTML = `<header class="fy-screen-bar">
            <button type="button" class="fy-setup-text-button" data-done data-focus-on-open>Done</button>
        </header>
        <div class="fy-follows-body fy-find-body">
            <div class="fy-manage-head">
                <h2 class="fy-setup-title">Find friends</h2>
                <p class="fy-setup-detail">Optional. Choose who to follow as ${handle}. Only friends who chose to be suggested appear here. They’ll see ${handle} in their followers and may guess it’s you.</p>
            </div>
            <div data-consent></div>
            <h3>Friends on For You</h3>
            <div data-suggestions aria-live="polite"></div>
        </div>`;
    const content = screen.querySelector("[data-suggestions]");

    function render() {
        if (!live()) return;
        const items = Array.from(rows.values(), row => {
            const action = row.following ? "following" : row.requested ? "requested" : "follow";
            const title = ACTION_TITLE[action];
            return `<li class="fy-setup-card fy-blocks-row">
                <span class="fy-setup-avatar" data-size="44" aria-hidden="true">${ICONS.person}</span>
                <span class="fy-manage-link-text">
                    <span class="fy-find-user"><b>@${esc(row.username)}</b>${row.creator_badge ? CREATOR_MARK : ""}${row.school_email_verified ? SCHOOL_MARK : ""}</span>
                    ${row.friend_first_name ? `<small>Your friend ${esc(row.friend_first_name)}</small>` : ""}
                </span>
                <button type="button" class="fy-follows-action${action === "follow" ? " is-primary" : ""}" data-friend="${esc(row.id)}"
                    aria-label="${esc(title)} @${esc(row.username)}" data-haptic="manual"${busy ? " disabled" : ""}>${esc(title)}</button>
            </li>`;
        });
        const footer = error ? noticeMarkup(error, { actionLabel: "Try again", action: "retry" })
            : busy ? '<div class="fy-setup-loading" aria-busy="true"><span class="fy-setup-spinner" aria-hidden="true"></span></div>'
            : cursor ? '<button class="fy-setup-secondary" data-more type="button">Load more</button>'
            : items.length ? "" : '<p class="fy-setup-detail">No suggestions yet. You can come back to this from For You profiles.</p>';
        content.innerHTML = `<ul class="fy-follows-list">${items.join("")}</ul>${footer}`;
    }

    async function checkProfile() {
        const selected = await setupAPI.selection();
        if (!live()) return false;
        if (hasForYouProfile(selected) && selected.identity_id === identity.id) return true;
        screens.closeScreen(screen);
        return false;
    }

    async function load(reset = false) {
        if (busy || !live()) return;
        busy = true;
        error = null;
        if (reset) { rows.clear(); cursors.clear(); cursor = null; }
        render();
        try {
            if (!await checkProfile()) return;
            const page = await setupAPI.friendSuggestions(identity.id, cursor);
            for (const row of page.suggestions) if (row.id && row.username && !rows.has(row.id)) rows.set(row.id, row);
            cursors.add(cursor);
            cursor = page.next_cursor && !cursors.has(page.next_cursor) ? page.next_cursor : null;
        } catch {
            error = "Couldn't load suggestions. Try again.";
        } finally {
            busy = false;
            render();
        }
    }

    async function toggle(row) {
        if (!row || !live() || busy) return;
        const remove = row.following || row.requested;
        busy = true;
        error = null;
        try {
            if (remove && !await unfollowConfirm(row, row.requested)) return;
            if (!live()) return;
            render();
            if (!await checkProfile()) return;
            const state = remove ? await setupAPI.unfollow(row.id, identity.id) : await setupAPI.follow(row.id, identity.id);
            if (!live()) return;
            row.following = Boolean(state?.following);
            row.requested = Boolean(state?.requested);
            screens.followChanged(row.id, row);
            window.ValidPreferences?.haptic?.(row.following ? "success" : "selection");
        } catch (caught) {
            if (caught?.status === 404) {
                rows.delete(row.id);
                error = "This profile isn't available anymore.";
            } else error = "Couldn't confirm that follow. Try again.";
        } finally {
            busy = false;
            render();
        }
    }

    screen.addEventListener("click", event => {
        if (event.target.closest("[data-done]")) return screens.closeScreen(screen);
        if (event.target.closest("[data-more]")) return void load();
        if (event.target.closest("[data-setup=retry]")) return void load(true);
        const button = event.target.closest("[data-friend]");
        if (button) void toggle(rows.get(button.dataset.friend));
    });
    const close = () => { if (live()) screens.closeScreen(screen); else screen.classList.add("hidden"); };
    globalThis.addEventListener(PROFILES_CHANGED, close);
    screens.openScreen(screen);
    const closed = whenHidden(screen);
    screen.querySelector("[data-consent]").replaceWith(suggestionConsentCard(identity, setupAPI, live));
    void load();
    await closed;
    globalThis.removeEventListener(PROFILES_CHANGED, close);
    screen.remove();
}
