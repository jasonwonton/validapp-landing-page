// Privacy settings and audience sheets load with the online safety flows.
import { escapeHTML, lockedRowMarkup, PRIVACY_ICONS, svg } from "./privacy-shared.js";

export const ROW_ICONS = {
    username: svg('<circle cx="12" cy="12" r="4"/><path d="M16 8v6a2.5 2.5 0 0 0 5 0v-2a9 9 0 1 0-4 7.5"/>'),
    add: svg('<circle cx="10" cy="8" r="3.5"/><path d="M3.5 20a6.5 6.5 0 0 1 13 0"/><path d="M19 8v6M16 11h6"/>'),
    message: svg('<path d="M3 5h11a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2H8l-4 3V7a2 2 0 0 1 2-2Z"/><path d="M19 9h1a2 2 0 0 1 2 2v9l-4-3h-6a2 2 0 0 1-2-2v-1"/>'),
    posts: svg('<rect x="3" y="6" width="14" height="14" rx="2.5"/><path d="M7 3h11.5A2.5 2.5 0 0 1 21 5.5V17"/><path d="m9 10.5 4 2.5-4 2.5Z" fill="currentColor"/>'),
    comments: svg('<path d="M4 4h16a1 1 0 0 1 1 1v11a1 1 0 0 1-1 1H9l-5 4V5a1 1 0 0 1 1-1Z"/><path d="M8 9h8M8 12.5h5"/>'),
    polls: svg('<path d="M8 12V5.5a1.5 1.5 0 0 1 3 0V11"/><path d="M11 10V4.5a1.5 1.5 0 0 1 3 0V11"/><path d="M14 10.5V6a1.5 1.5 0 0 1 3 0v7a7 7 0 0 1-7 7h-.5a6 6 0 0 1-5-2.7L3 15a1.5 1.5 0 0 1 2.4-1.8L8 16"/>'),
    activity: svg('<circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="4.5" fill="currentColor" stroke="none"/>'),
    hand: svg('<path d="M8 12V5.5a1.5 1.5 0 0 1 3 0V11m0-6.5V4a1.5 1.5 0 0 1 3 0v7m0-6a1.5 1.5 0 0 1 3 0v7m0-4a1.5 1.5 0 0 1 3 0v5c0 4.4-3.1 8-7.5 8-3 0-4.8-1.4-6.3-3.6L3.4 13a1.6 1.6 0 0 1 2.6-1.8L8 14"/>'),
    blocked: svg('<circle cx="10" cy="8" r="3.5"/><path d="M3.5 20a6.5 6.5 0 0 1 9.6-5.7"/><circle cx="18" cy="17" r="4"/><path d="m15.2 19.8 5.6-5.6"/>'),
    devices: svg('<path d="M12.5 14.5H5A1.5 1.5 0 0 1 3.5 13V6.5A1.5 1.5 0 0 1 5 5h11a1.5 1.5 0 0 1 1.5 1.5V8M1.5 18h11"/><rect x="15.5" y="10.5" width="6.5" height="10.5" rx="1.6"/>'),
    picks: svg('<path d="M4 5h16v11H9l-5 4z"/><path d="M8 9h8"/><path d="M8 12h5"/>'),
    reminders: svg('<path d="M6 16v-5a6 6 0 0 1 12 0v5l1.5 2h-15z"/><path d="M10 20.5a2 2 0 0 0 4 0"/>'),
    info: svg('<circle cx="12" cy="12" r="9"/><path d="M12 11v6"/><path d="M12 7.5h.01" stroke-width="2.6"/>'),
    chevron: svg('<path d="m9 6 6 6-6 6"/>'),
    back: svg('<path d="m15 5-7 7 7 7"/>'),
    check: svg('<path d="m5 12.5 4.5 4.5L19 7.5"/>'),
};
export const TIER_ICONS = {
    friends: svg('<circle cx="9" cy="8" r="3" fill="currentColor"/><circle cx="17" cy="9" r="2.4" fill="currentColor"/><path d="M3.5 19a5.5 5.5 0 0 1 11 0Z" fill="currentColor"/><path d="M14.5 15.2A4.5 4.5 0 0 1 21 19h-6" fill="currentColor"/>'),
    school_contacts: svg('<path d="M3 9.5 12 4l9 5.5Z" fill="currentColor"/><path d="M5 10.5v7M9.7 10.5v7M14.3 10.5v7M19 10.5v7"/><path d="M3 20h18"/>'),
    everyone: svg('<circle cx="12" cy="12" r="9"/><path d="M3 12h18"/><path d="M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18"/>'),
};
const TIER_TITLES = { friends: "Friends", school_contacts: "School & contacts", everyone: "Everyone" };

function toggleMarkup({ id, title, subtitle, checked, disabled, info = true }) {
    return `<div class="privacy-toggle-tile">
        <button class="privacy-toggle" type="button" role="switch" aria-checked="${checked}" data-privacy-toggle="${id}"${disabled ? " disabled" : ""}>
            <span class="privacy-row-icon">${ROW_ICONS[id]}</span>
            <span class="privacy-row-text"><strong>${escapeHTML(title)}</strong><small>${escapeHTML(subtitle)}</small></span>
            <span class="settings-switch" aria-hidden="true"><span></span></span>
        </button>
        ${info ? `<button class="privacy-info-button" type="button" data-privacy-info="${id}" aria-label="About ${escapeHTML(title)}">${ROW_ICONS.info}</button>` : ""}
    </div>`;
}

/** Privacy → Texts (iOS TextsPrivacySection): two switches and the reminder terms, once the server offers it. */
function textsMarkup(texts, copy) {
    const settings = texts?.settings;
    if (!settings?.available) return "";
    return `<section class="privacy-section" aria-labelledby="privacyTexts">
            <h3 id="privacyTexts" class="privacy-section-title">${escapeHTML(copy.header)}</h3>
            <div class="privacy-card">
                ${toggleMarkup({ id: "picks", title: copy.pickTitle, subtitle: copy.pickSubtitle, checked: settings.pick_texts === true, disabled: texts.saving, info: false })}
                ${toggleMarkup({ id: "reminders", title: copy.meTitle, subtitle: copy.meSubtitle, checked: settings.texts_to_me === true, disabled: texts.saving, info: false })}
                <p class="privacy-card-note">${escapeHTML(copy.meTerms)}</p>
                ${texts.error ? `<p class="privacy-error" role="alert">${escapeHTML(texts.error)}</p>` : ""}
            </div>
        </section>`;
}

/** The Privacy screen. */
export function privacyScreenMarkup({ copy, pollsCopy, lockedText, rows, polls, activity, profiles = null, username = null, discoveryError = "", school = null, forYouBlocks = false, texts = null, textsCopy = null, devices = null, parentAccess = null }) {
    const whoCan = rows.length
        ? `<section class="privacy-section" aria-labelledby="privacyWhoCan">
            <h3 id="privacyWhoCan" class="privacy-section-title">${escapeHTML(copy.whoCan)}</h3>
            <div class="privacy-card">${rows.map((row) => `
                <button class="privacy-row" type="button" data-who-can="${row.kind}" aria-haspopup="dialog">
                    <span class="privacy-row-icon">${ROW_ICONS[row.kind]}</span>
                    <span class="privacy-row-text"><strong>${escapeHTML(row.title)}</strong><small>${row.subtitle === copy.saving ? "" : `<span class="privacy-tier-icon">${TIER_ICONS[row.audience]}</span>`}${escapeHTML(row.subtitle)}</small></span>
                    <span class="privacy-row-chevron">${ROW_ICONS.chevron}</span>
                </button>
                ${row.error ? `<p class="privacy-error" role="alert">${escapeHTML(row.error)}</p>` : ""}`).join("")}
            </div>
        </section>`
        : "";
    const pollSettings = polls.settings;
    const pollsTile = pollSettings?.available
        ? toggleMarkup({
            id: "polls", title: pollsCopy.title,
            subtitle: polls.saving ? copy.saving : pollSettings.in_polls !== false ? pollsCopy.onSubtitle : pollsCopy.offSubtitle,
            checked: pollSettings.in_polls !== false, disabled: polls.saving || pollSettings.locked_by_parent,
        }) + (pollSettings.locked_by_parent ? lockedRowMarkup(lockedText, "polls") : "")
            + (polls.error ? `<p class="privacy-error" role="alert">${escapeHTML(polls.error)}</p>` : "")
        : "";
    let activityTile = "";
    if (activity) {
        const settings = activity.settings;
        activityTile = settings
            ? toggleMarkup({
                id: "activity", title: copy.activityTitle,
                subtitle: activity.saving ? copy.saving : settings.enabled ? copy.activityOn : copy.activityOff,
                checked: settings.enabled === true, disabled: activity.saving || settings.locked_by_parent,
            }) + (settings.locked_by_parent ? lockedRowMarkup(lockedText, "activity") : "")
            : activity.failed ? "" : `<p class="privacy-loading" role="status">${escapeHTML(copy.loading)}</p>`;
        if (activity.error) {
            activityTile += `<div class="privacy-error-row"><p class="privacy-error" role="alert">${escapeHTML(activity.error)}</p>${activity.failed ? `<button class="secondary-button" type="button" data-activity-retry>${escapeHTML(copy.tryAgain)}</button>` : ""}</div>`;
        }
    }
    return `<div class="privacy-screen-frame">
        <header class="privacy-screen-header">
            <button class="privacy-back" type="button" data-privacy-back aria-label="Back to profile">${ROW_ICONS.back}</button>
            <h2 id="privacyScreenTitle" tabindex="-1">${escapeHTML(copy.title)}</h2>
            <span class="privacy-header-spacer" aria-hidden="true"></span>
        </header>
        <div class="privacy-screen-body">
            ${whoCan}
            <section class="privacy-section">
                <div class="privacy-card">
                    ${profiles ? `<button class="privacy-row" type="button" data-privacy-profiles aria-haspopup="dialog">
                        <span class="privacy-row-icon">${TIER_ICONS.friends}</span>
                        <span class="privacy-row-text"><strong>${escapeHTML(profiles.title)}</strong><small>${escapeHTML(profiles.subtitle)}</small></span>
                        <span class="privacy-row-chevron">${ROW_ICONS.chevron}</span>
                    </button>` : ""}
                    ${school ? `<button class="privacy-row" type="button" data-privacy-school aria-haspopup="dialog">
                        <span class="privacy-row-icon">${school.icon}</span>
                        <span class="privacy-row-text"><strong>${escapeHTML(school.title)}</strong><small>${escapeHTML(school.subtitle)}</small></span>
                        <span class="privacy-row-chevron">${ROW_ICONS.chevron}</span>
                    </button>` : ""}
                    ${username ? `<button class="privacy-row" type="button" data-privacy-username aria-haspopup="dialog"${username.busy ? ' disabled aria-busy="true"' : ""}>
                        <span class="privacy-row-icon">${ROW_ICONS.username}</span>
                        <span class="privacy-row-text"><strong>${escapeHTML(username.title)}</strong><small>${escapeHTML(username.subtitle)}</small></span>
                        <span class="privacy-row-chevron">${username.locked ? PRIVACY_ICONS.lock : ROW_ICONS.chevron}</span>
                    </button>` : ""}
                    ${discoveryError ? `<p class="privacy-error" role="alert">${escapeHTML(discoveryError)}</p>` : ""}
                    ${pollsTile}
                    ${activityTile}
                    <button class="privacy-row" type="button" data-privacy-blocked>
                        <span class="privacy-row-icon">${ROW_ICONS.blocked}</span>
                        <span class="privacy-row-text"><strong>${escapeHTML(copy.blockedTitle)}</strong><small>${escapeHTML(copy.blockedSubtitle)}</small></span>
                        <span class="privacy-row-chevron">${ROW_ICONS.chevron}</span>
                    </button>
                    ${forYouBlocks ? `<button class="privacy-row" type="button" data-privacy-for-you-blocks>
                        <span class="privacy-row-icon">${ROW_ICONS.hand}</span>
                        <span class="privacy-row-text"><strong>${escapeHTML(copy.forYouBlocksTitle)}</strong><small>${escapeHTML(copy.forYouBlocksSubtitle)}</small></span>
                        <span class="privacy-row-chevron">${ROW_ICONS.chevron}</span>
                    </button>` : ""}
                    ${devices ? `<button class="privacy-row" type="button" data-privacy-devices>
                        <span class="privacy-row-icon">${ROW_ICONS.devices}</span>
                        <span class="privacy-row-text"><strong>${escapeHTML(devices.title)}</strong><small>${escapeHTML(devices.rowSubtitle)}</small></span>
                        <span class="privacy-row-chevron">${ROW_ICONS.chevron}</span>
                    </button>` : ""}
                    ${parentAccess ? `<button class="privacy-row" type="button" data-privacy-parent aria-haspopup="dialog">
                        <span class="privacy-row-icon">${PRIVACY_ICONS.parent}</span>
                        <span class="privacy-row-text"><strong>${escapeHTML(parentAccess.title)}</strong><small>${escapeHTML(parentAccess.subtitle)}</small></span>
                        <span class="privacy-row-chevron">${ROW_ICONS.chevron}</span>
                    </button>` : ""}
                </div>
                <p class="privacy-footer">${escapeHTML(`${copy.schoolSeesYouFooter} ${copy.adultsFooter}`)}</p>
            </section>
            ${textsCopy ? textsMarkup(texts, textsCopy) : ""}
        </div>
    </div>`;
}

/** A "Who can…" sheet (PrivacyAudienceSheet). */
export function audienceSheetMarkup({ title, kind, choices, selected, locked, lockedByParent, lockedByAge = false, lockedText, saving, error, footers, doneLabel }) {
    return `<div class="privacy-audience-content">
        <h2 id="privacyAudienceTitle" tabindex="-1">${escapeHTML(title)}</h2>
        <div class="privacy-audience-body">
            <div class="privacy-card" role="radiogroup" aria-labelledby="privacyAudienceTitle">
                ${choices.map(({ audience, detail, label, icon, note }) => `
                <button class="privacy-choice${audience === selected ? " is-selected" : ""}" type="button" role="radio" aria-checked="${audience === selected}" data-audience="${audience}"${kind === "username" ? ' data-haptic="manual"' : ""} data-who-can-choice="${kind}-${audience}"${locked || saving ? " disabled" : ""}>
                    <span class="privacy-choice-icon">${TIER_ICONS[icon || audience]}</span>
                    <span class="privacy-row-text"><strong>${escapeHTML(label || TIER_TITLES[audience])}</strong><small>${escapeHTML(detail)}${note ? `<br>${escapeHTML(note)}` : ""}</small></span>
                    <span class="privacy-choice-check">${audience === selected ? ROW_ICONS.check : ""}</span>
                </button>`).join("")}
                ${lockedByParent || lockedByAge ? lockedRowMarkup(lockedText, kind, lockedByAge) : ""}
                ${error ? `<p class="privacy-error" role="alert">${escapeHTML(error)}</p>` : ""}
            </div>
            <div class="privacy-sheet-footers">${footers.map((line) => `<p>${escapeHTML(line)}</p>`).join("")}</div>
        </div>
        <button class="primary-button privacy-sheet-done" type="button" data-sheet-done>${escapeHTML(doneLabel)}</button>
    </div>`;
}

/** A setting's longer explanation (SettingsInfoSheet). */
export function infoSheetMarkup({ title, info, doneLabel }) {
    return `<div class="privacy-audience-content">
        <h2 id="privacyInfoTitle" tabindex="-1">${escapeHTML(title)}</h2>
        <div class="privacy-audience-body privacy-info-body">${info.map((line) => `<p>${escapeHTML(line)}</p>`).join("")}</div>
        <button class="primary-button privacy-sheet-done" type="button" data-sheet-done>${escapeHTML(doneLabel)}</button>
    </div>`;
}
