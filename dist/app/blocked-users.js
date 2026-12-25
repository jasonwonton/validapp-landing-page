import { uiIcon } from "./ui-icons-more.js";
import { setMediaImageSource } from './media-url.js';
import { confirmUnblock } from './safety/person-safety.js';

// Privacy > Blocked (iOS BlockedUsersView): each person with their @username
// ("From an anonymous poll" for a poll's hidden sender) and Unblock.
export function openBlockedUsers({ api, userId, backLabel = 'Back to profile', hiddenAskers = null }) {
    const existing = document.querySelector('.blocked-users-dialog');
    if (existing) { existing.focus(); return; }
    const dialog = document.createElement('dialog');
    dialog.className = 'blocked-users-dialog';
    dialog.setAttribute('aria-label', 'Blocked');
    dialog.innerHTML = `<header><button type="button" data-close aria-label="${backLabel}">${uiIcon("back")}</button><h2>Blocked</h2></header><div class="blocked-users-list"></div><div class="blocked-users-empty" hidden>${uiIcon("person-2-circle")}<strong>No one blocked</strong><p>People you block show up here.</p></div><p role="status" class="inline-status">Loading blocked users…</p><button type="button" class="secondary-button" data-retry hidden>Try again</button>`;
    document.body.append(dialog); dialog.showModal();
    const list = dialog.querySelector('.blocked-users-list'), empty = dialog.querySelector('.blocked-users-empty'), status = dialog.querySelector('[role="status"]'), retry = dialog.querySelector('[data-retry]');
    const current = () => dialog.open && dialog.isConnected && api.user?.id === userId;
    let profiles = [], pending = false;
    let namedState = 'loading', hiddenState = hiddenAskers ? 'loading' : 'ready';
    // Hidden askers (asks/index.js) under the named people; hidden while it has no rows.
    const askers = document.createElement('section'); askers.hidden = true; list.after(askers);
    // Keep unblock progress separate from a retry for a failed read.
    const action = document.createElement('p');
    action.className = 'inline-status';
    action.setAttribute('role', 'status');
    askers.after(action);
    // Both lists must have answered before we can say nobody is blocked.
    // An anonymous-list update needn't replace a named row under a finger.
    function updateStatus() {
        const failed = namedState === 'failed' || hiddenState === 'failed';
        const loading = namedState === 'loading' || hiddenState === 'loading';
        empty.hidden = loading || failed || profiles.length > 0 || !askers.hidden;
        retry.hidden = !failed;
        status.textContent = failed ? 'Couldn’t load blocked users. Please try again.'
            : loading ? 'Loading blocked users…' : '';
    }
    function render() {
        list.replaceChildren();
        updateStatus();
        for (const profile of profiles) {
            const row = document.createElement('article'), name = document.createElement('strong'), detail = document.createElement('small'), text = document.createElement('span'), avatar = document.createElement('span'), button = document.createElement('button');
            row.className = 'blocked-user-row'; avatar.className = 'blocked-user-avatar';
            const fullName = [profile.first_name, profile.last_name].filter(Boolean).join(' ') || 'Valid user';
            name.textContent = fullName;
            detail.textContent = profile.anonymous_sender === true ? 'From an anonymous poll' : profile.username ? `@${profile.username}` : '';
            text.className = 'blocked-user-text'; text.append(name, ...(detail.textContent ? [detail] : []));
            avatar.textContent = [profile.first_name,profile.last_name].filter(Boolean).map(s=>s[0]).join('');
            const picture = profile.profile_picture_url_thumb || profile.profile_picture_url;
            if (picture) { const img = document.createElement('img'); img.alt = ''; setMediaImageSource(img, [api.assetURL(profile.profile_picture_url_thumb), api.assetURL(profile.profile_picture_url)], { initials: avatar.textContent }); avatar.replaceChildren(img); }
            button.type = 'button'; button.textContent = 'Unblock'; button.className = 'secondary-button'; button.disabled = pending;
            button.setAttribute('aria-label', `Unblock ${fullName}`);
            button.onclick = async () => {
                if (pending || !current()) return;
                // Opened from Privacy: closes with it on a sign-out (privacy-confirm); the account is checked again below.
                if (!await confirmUnblock({ firstName: (profile.first_name || '').trim() || 'them', anonymousSender: profile.anonymous_sender === true, className: 'privacy-confirm' })) return;
                if (pending || !current()) return;
                pending = true; render(); action.textContent = 'Unblocking…';
                try {
                    await api.unblockUser(userId, profile.user_id);
                    if (!current()) return;
                    window.ValidPreferences?.haptic?.('success');
                    profiles = profiles.filter(p => p.user_id !== profile.user_id);
                    pending = false; render(); action.textContent = '';
                } catch (_) { if (current()) { pending = false; render(); action.textContent = 'Couldn’t unblock this person. Please try again.'; } }
            };
            row.append(avatar,text,button); list.append(row);
        }
    }
    async function loadNamed() {
        namedState = 'loading';
        updateStatus();
        try {
            const result = await api.getBlockedUsers(userId);
            if (!current()) return;
            if (!Array.isArray(result)) throw Error('Invalid blocked users response');
            profiles = result.sort((a,b) => `${a.first_name} ${a.last_name}`.localeCompare(`${b.first_name} ${b.last_name}`));
            namedState = 'ready';
            render();
        } catch (_) { if (current()) { namedState = 'failed'; updateStatus(); } }
    }
    function hiddenFailed() {
        if (!current()) return;
        hiddenState = 'failed';
        updateStatus();
    }
    async function loadHidden() {
        hiddenState = 'loading';
        updateStatus();
        try {
            await hiddenAskers({ root: askers, isCurrent: current, onChange: updateStatus, onLoadError: hiddenFailed });
            if (!current()) return;
            hiddenState = 'ready';
            updateStatus();
        } catch (_) { hiddenFailed(); }
    }
    retry.onclick = () => {
        if (!current()) return;
        if (namedState === 'failed') void loadNamed();
        if (hiddenState === 'failed') void loadHidden();
    };
    dialog.querySelector('[data-close]').onclick = () => dialog.close();
    dialog.addEventListener('close', () => { if (!dialog.open) dialog.remove(); });
    void loadNamed();
    if (hiddenAskers) void loadHidden();
}
