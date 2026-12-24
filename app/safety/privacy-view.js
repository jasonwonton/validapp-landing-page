// Privacy settings and audience sheets load with the online safety flows.
import { uiIcon } from "../ui-icons-more.js";
import { escapeHTML, lockedRowMarkup, PRIVACY_ICONS } from "./privacy-shared.js";

export const ROW_ICONS = {
    username: uiIcon("at", "privacy-glyph"),
    add: uiIcon("person-circle-plus", "privacy-glyph"),
    message: uiIcon("chat-pair", "privacy-glyph"),
    posts: uiIcon("play-box-stack", "privacy-glyph"),
    comments: uiIcon("chat", "privacy-glyph"),
    polls: uiIcon("tap", "privacy-glyph"),
    activity: uiIcon("radio-on", "privacy-glyph"),
    hand: uiIcon("hand-filled", "privacy-glyph"),
    blocked: uiIcon("person-circle-x", "privacy-glyph"),
    devices: uiIcon("devices", "privacy-glyph"),
    picks: uiIcon("chat", "privacy-glyph"),
    reminders: uiIcon("bell-badge-line", "privacy-glyph"),
    info: uiIcon("info-circle", "privacy-glyph"),
    chevron: uiIcon("next", "privacy-glyph"),
    back: uiIcon("back", "privacy-glyph"),
    check: uiIcon("check", "privacy-glyph"),
};
export const TIER_ICONS = {
    friends: uiIcon("person-2-fill", "privacy-glyph"),
    school_contacts: uiIcon("bank-filled", "privacy-glyph"),
    everyone: uiIcon("globe", "privacy-glyph"),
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
