// For You's settings, as the iPhone has them:
// - the For You feed switch (six7 ios Views/Settings/ForYouFeedSection.swift):
//   on, off ("Off: Valid opens on Feed"), or held off by a linked parent
//   ("Turned off by your parent."), with its ⓘ;
// - Refresh your For You (Views/Settings/ForYouRefreshRow.swift,
//   ViewModels/Settings/ForYouRefreshModel.swift): Start fresh?, then
//   "Your For You is fresh" (or why not).
// Drawn into #forYouSettings and #forYouActivity (index.html) while For You is loaded for the
// signed-in account; emptied on sign-out. The words are the iPhone's.

import { alertSheet, confirmSheet } from "../ui-dialogs.js";
import { showToast } from "../toast.js";
import { currentForYouSelection } from "./profile-gate.js";
import { isWatchOnly } from "./setup-model.js";
import { ICONS, esc } from "./view.js";

export const SETTINGS_COPY = Object.freeze({
    feedTitle: "For You feed",
    onSubtitle: "Watch For You next to Feed",
    offSubtitle: "Off: Valid opens on Feed",
    info: "When this is off, the Feed tab shows only your Feed, and Valid opens there. You can still post, your posts and For You profiles stay as they are, and a post someone sends you still opens. Turn it back on any time.",
    lockedSubtitle: "Off: no For You on this account",
    lockedMessage: "Turned off by your parent.",
    lockedInfo: "Your parent turned For You off: no For You feed, posts, profiles or For You messages. Only they can turn it back on while they’re linked to your account.",
    saving: "Saving…",
    activity: "Your activity",
    watchTitle: "Watch history",
    watchSubtitle: "Videos and photos you watched in For You",
    refreshTitle: "Refresh your For You",
    refreshSubtitle: "Start fresh with new posts",
    refreshConfirmTitle: "Start fresh?",
    refreshConfirmMessage: "For You forgets what it learned about you and shows you new posts. Your likes, saves and follows stay.",
    refreshConfirmAction: "Start fresh",
    cancel: "Cancel",
    refreshDone: "Your For You is fresh",
    refreshLimited: "You've refreshed For You a few times today. Try again tomorrow.",
    refreshBusy: "Your For You is already refreshing.",
    refreshUnavailable: "Refresh isn't available right now.",
    refreshFailed: "Couldn't refresh. Check your connection and try again.",
    ok: "OK",
    // SettingsInfoButton (SettingsPreferencesCard.swift): "About \(title)".
    moreInfo: "About For You feed",
});

const ICON_FEED = '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="4" y="7" width="16" height="13" rx="2.5" fill="none" stroke="currentColor" stroke-width="2"/><path d="M7 4h10M10.5 11v5l4-2.5-4-2.5Z" fill="currentColor" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/></svg>';
const ICON_REFRESH = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M19.5 12a7.5 7.5 0 1 1-2.2-5.3M19.5 4.5v4.2h-4.2" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
const ICON_CLOCK = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4.5 12a7.5 7.5 0 1 0 2.2-5.3M4.5 4.5v3.8h3.8M12 8v4.5l3 2" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
const ICON_INFO = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" stroke-width="2"/><path d="M12 11v6M12 7.5v.01" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/></svg>';
const ICON_LOCK = '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="5" y="10.5" width="14" height="10" rx="2.5" fill="currentColor"/><path d="M8 10.5V8a4 4 0 0 1 8 0v2.5" stroke="currentColor" stroke-width="2.2" fill="none"/></svg>';

const PARENT_LOCK_CODES = new Set(["for_you_feed_locked_by_parent", "for_you_parent_off"]);

export function refreshMessage(error) {
    const code = error?.detail?.code;
    if (code === "for_you_refresh_limited") return SETTINGS_COPY.refreshLimited;
    if (code === "for_you_refresh_busy") return SETTINGS_COPY.refreshBusy;
    if (code === "for_you_refresh_unavailable") return SETTINGS_COPY.refreshUnavailable;
    return SETTINGS_COPY.refreshFailed;
}

/**
 * @param {object} options
 * @param {HTMLElement} options.host #forYouSettings
 * @param {HTMLElement} [options.activityHost] #forYouActivity, "Your activity"
 * @param {object} options.api the For You API (feedSettings, setFeedSettings, refresh)
 * @param {() => string|null} options.getUserId
 * @param {(enabled: boolean) => void} options.onFeedChanged the switch saved: For You shows or hides
 * @param {() => void} [options.onRefreshed] the feed starts again
 */
export function createForYouSettings({ host, activityHost, api, getUserId, onFeedChanged, onRefreshed = () => {}, openWatchHistory = null }) {
    let settings = null;
    let canManage = false;
    let saving = false;
    let error = null;
    let owner = null;
    let refreshing = false;
    let revision = 0;
    // One request id per tap; a retry after no answer sends the same one (ForYouRefreshModel.pending).
    let pendingRefresh = null;

    function render() {
        if (!host) return;
        if (!owner || !settings || settings.available === false) {
            for (const element of [host, activityHost]) { element?.replaceChildren(); if (element) element.hidden = true; }
            return;
        }
        host.hidden = false;
        const locked = settings.locked_by_parent === true;
        const enabled = settings.enabled !== false && !locked;
        const subtitle = saving ? SETTINGS_COPY.saving : locked ? SETTINGS_COPY.lockedSubtitle : enabled ? SETTINGS_COPY.onSubtitle : SETTINGS_COPY.offSubtitle;
        host.innerHTML = `<div class="fy-settings-feed">
                <button class="haptics-control fy-settings-switch" type="button" role="switch" aria-checked="${enabled}" data-haptic="selection" data-fy-feed-switch${saving || locked ? " disabled" : ""}>
                    <span class="fy-settings-icon" aria-hidden="true">${ICON_FEED}</span>
                    <span><span>${SETTINGS_COPY.feedTitle}</span><small>${subtitle}</small></span>
                    <span class="settings-switch" aria-hidden="true"><span></span></span>
                </button>
                <button class="fy-settings-info" type="button" data-fy-feed-info aria-label="${SETTINGS_COPY.moreInfo}">${ICON_INFO}</button>
            </div>
            ${canManage && !locked ? `<button class="settings-row fy-settings-row" type="button" data-fy-manage-profiles>
                <span class="settings-icon fy-settings-row-icon" aria-hidden="true">${ICONS.person}</span>
                <span><strong>For You profiles</strong><small>Manage profiles</small></span>
                <span aria-hidden="true">›</span>
            </button>` : ""}
            ${locked ? `<p class="fy-settings-locked">${ICON_LOCK}<span>${SETTINGS_COPY.lockedMessage}</span></p>` : ""}
            ${error ? `<p class="fy-settings-error" role="alert">${esc(error)}</p>` : ""}`;
        if (!activityHost) return;
        activityHost.hidden = !enabled;
        activityHost.innerHTML = enabled ? `<h3 class="fy-settings-heading">${SETTINGS_COPY.activity}</h3>
            <div class="settings-card-rows">${openWatchHistory ? `<button class="settings-row fy-settings-row" type="button" data-fy-watch-history>
                <span class="settings-icon fy-settings-row-icon" aria-hidden="true">${ICON_CLOCK}</span>
                <span><strong>${SETTINGS_COPY.watchTitle}</strong><small>${SETTINGS_COPY.watchSubtitle}</small></span>
                <span aria-hidden="true">›</span>
            </button>` : ""}
            <button class="settings-row fy-settings-row" type="button" data-haptic="selection" data-fy-refresh${refreshing ? " disabled" : ""}>
                <span class="settings-icon fy-settings-row-icon" aria-hidden="true">${ICON_REFRESH}</span>
                <span><strong>${SETTINGS_COPY.refreshTitle}</strong><small>${SETTINGS_COPY.refreshSubtitle}</small></span>
                ${refreshing ? `<span class="fy-row-spinner is-on" aria-label="Refreshing For You"></span>` : '<span aria-hidden="true">›</span>'}
            </button></div>` : "";
    }

    async function load() {
        const userId = getUserId();
        owner = userId;
        canManage = false;
        try {
            const answer = await api.feedSettings();
            if (getUserId() !== userId) return;
            settings = answer;
        } catch (_) {
            if (getUserId() !== userId) return;
            settings = null;
        }
        render();
        if (!settings || settings.available === false || settings.locked_by_parent) return;
        const selection = await currentForYouSelection();
        if (owner === userId && userId === getUserId() && selection && !isWatchOnly(selection)) {
            canManage = true;
            render();
        }
    }

    async function manage(button) {
        const userId = owner;
        button.disabled = true;
        try {
            const [{ openManageProfiles }, { ensureSwitcherStyles }] = await Promise.all([
                import("./profiles-manage.js"), import("./profile-switcher.js"),
            ]);
            await ensureSwitcherStyles();
            if (button.isConnected && owner === userId && getUserId() === userId && canManage && !settings?.locked_by_parent) {
                await openManageProfiles();
            }
        } catch {
            if (owner === userId) showToast("Couldn't load your For You profiles.");
        } finally {
            button.disabled = false;
        }
    }

    async function save(value) {
        if (saving || !settings || settings.locked_by_parent || value === (settings.enabled !== false)) return;
        const userId = getUserId();
        saving = true;
        error = null;
        render();
        try {
            const answer = await api.setFeedSettings(value);
            if (getUserId() !== userId) return;
            settings = { ...settings, ...answer };
            onFeedChanged(settings.enabled !== false && !settings.locked_by_parent);
        } catch (caught) {
            if (getUserId() !== userId) return;
            // The server says for_you_feed_locked_by_parent (posts_feed.py); for_you_parent_off is For You's general parent-off answer.
            if (PARENT_LOCK_CODES.has(caught?.detail?.code)) settings = { ...settings, enabled: false, locked_by_parent: true };
            else error = caught?.message || null;
        } finally {
            saving = false;
            render();
        }
    }

    async function refresh(trusted) {
        if (refreshing) return;
        const userId = owner;
        const session = revision;
        const current = () => userId && session === revision && getUserId() === userId;
        // ForYouRefreshRow gives feedback on the result. Avoid a second
        // buzz on Confirm or masking a fast result with the tap throttle.
        const result = (message, kind) => {
            showToast(message);
            if (trusted && (activityHost || host).getClientRects().length) window.ValidPreferences?.haptic?.(kind);
        };
        const ok = await confirmSheet({
            title: SETTINGS_COPY.refreshConfirmTitle, message: SETTINGS_COPY.refreshConfirmMessage,
            confirmLabel: SETTINGS_COPY.refreshConfirmAction, cancelLabel: SETTINGS_COPY.cancel, destructive: true,
            manualHaptic: true,
        });
        if (!ok || !current()) return;
        const requestId = pendingRefresh?.userId === userId ? pendingRefresh.requestId : crypto.randomUUID();
        pendingRefresh = { userId, requestId };
        refreshing = true;
        render();
        try {
            await api.refresh(requestId);
            if (!current()) return;
            pendingRefresh = null;
            result(SETTINGS_COPY.refreshDone, "success");
            onRefreshed();
        } catch (caught) {
            if (!current()) return;
            // A definite answer (limited, off): the next tap is a new request.
            const status = Number(caught?.status);
            if (status >= 400 && status < 500 && status !== 408 && status !== 409) pendingRefresh = null;
            result(refreshMessage(caught), "light");
        } finally {
            if (current()) {
                refreshing = false;
                render();
            }
        }
    }

    const onClick = (event) => {
        const profiles = event.target.closest("[data-fy-manage-profiles]");
        if (profiles) return void manage(profiles);
        const toggle = event.target.closest("[data-fy-feed-switch]");
        if (toggle && !toggle.disabled) return void save(toggle.getAttribute("aria-checked") !== "true");
        if (event.target.closest("[data-fy-feed-info]")) {
            const locked = settings?.locked_by_parent === true;
            return void alertSheet({ title: SETTINGS_COPY.feedTitle, message: locked ? `${SETTINGS_COPY.info}\n\n${SETTINGS_COPY.lockedInfo}` : SETTINGS_COPY.info, confirmLabel: SETTINGS_COPY.ok });
        }
        if (event.target.closest("[data-fy-refresh]")) return void refresh(event.isTrusted);
        if (event.target.closest("[data-fy-watch-history]")) return void openWatchHistory?.();
    };
    host?.addEventListener("click", onClick);
    activityHost?.addEventListener("click", onClick);

    return {
        load,
        /** Sign-out: nothing of the account stays drawn. */
        reset() {
            revision++;
            owner = null;
            canManage = false;
            settings = null;
            error = null;
            saving = false;
            refreshing = false;
            pendingRefresh = null;
            render();
        },
        state: () => settings,
    };
}
