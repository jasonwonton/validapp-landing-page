// The parent view's Settings (ParentSettingsView.swift, ParentPrivacyCard.swift,
// ParentUnlinkRequestCard.swift): a request to unlink, the child's privacy
// as this parent may set it, the link itself and Unlink, and signing out. A
// change shows at once and goes back, with the reason, if it can't be saved.

import { confirmSheet } from "../ui-dialogs.js";
import { PRIVACY_COPY as COPY, SETTINGS_COPY, UNLINK_COPY } from "./copy.js";
import { button, errorLine, h, icon, spinner } from "./dom.js";
import { SETTINGS, asksToUnlink, isLocked, offersUnlink, privacyLayout, showsSetting } from "./model.js";
import { infoSheet } from "./sheets.js";

const lockBadge = () => h("span", { class: "parents-lock", role: "img", "aria-label": COPY.locked }, icon("lock"));

export function settingsTab(ctx) {
    const { family, childId } = ctx;
    const body = h("div", { class: "parents-settings" });
    let choice = null;

    function render() {
        const child = ctx.child();
        if (!child) return;
        const name = child.first_name;
        const focused = body.contains(document.activeElement) ? document.activeElement.dataset.key : null;
        const layout = privacyLayout(child, { profilesOn: ctx.profilesOn() });
        body.replaceChildren(...[
            asksToUnlink(child) && requestCard(child),
            layout.shown && privacySection(child, layout),
            h("section", { class: "privacy-section", "aria-labelledby": "parentsSharing" },
                h("h3", { id: "parentsSharing", class: "privacy-section-title", text: SETTINGS_COPY.sharing }),
                h("div", { class: "privacy-card" },
                    h("div", { class: "privacy-row parents-fact" }, h("span", { class: "privacy-row-icon" }, icon("parent")), h("span", { class: "privacy-row-text" }, h("strong", { text: SETTINGS_COPY.shares(name) }))),
                    offersUnlink(child) && button({ class: "privacy-row parents-danger", data: { key: "unlink" }, disabled: family.answering !== null, on: { click: () => void unlink(child) } },
                        h("span", { class: "privacy-row-icon" }, icon("personMinus")), h("span", { class: "privacy-row-text" }, h("strong", { text: UNLINK_COPY.stop }))),
                    offersUnlink(child) && family.unlinkError && errorLine(family.unlinkError))),
            button({ class: "secondary-button parents-sign-out", data: { key: "sign-out" }, text: SETTINGS_COPY.signOut, on: { click: ctx.onSignOut } }),
        ].filter(Boolean));
        if (focused) body.querySelector(`[data-key="${focused}"]`)?.focus({ preventScroll: true });
    }

    // The child asked to unlink ---------------------------------------------------

    function requestCard(child) {
        const busy = family.answering !== null;
        return h("section", { class: "privacy-card parents-request", "aria-labelledby": "parentsRequest" },
            h("div", { class: "parents-request-title" }, h("span", { class: "privacy-row-icon" }, icon("personMinus")), h("h3", { id: "parentsRequest", text: UNLINK_COPY.title(child.first_name) })),
            h("div", { class: "parents-request-actions" },
                button({ class: "secondary-button parents-danger", data: { key: "approve" }, disabled: busy, text: UNLINK_COPY.stop, on: { click: () => void unlink(child, { asked: true }) } }),
                button({ class: "secondary-button", data: { key: "keep" }, disabled: busy, text: UNLINK_COPY.keep, on: { click: () => void family.answerUnlink(childId, false) } })),
            family.unlinkError && errorLine(family.unlinkError));
    }

    async function unlink(child, { asked = false } = {}) {
        const confirmed = await confirmSheet({
            title: UNLINK_COPY.confirmTitle(child.first_name), message: UNLINK_COPY.confirmMessage(child.first_name, child.scope === "contacts" ? "contacts" : "full"),
            confirmLabel: UNLINK_COPY.stop, destructive: true,
        });
        if (!confirmed || !ctx.alive()) return;
        await (asked ? family.answerUnlink(childId, true) : family.unlink(childId));
    }

    // Privacy -----------------------------------------------------------------------

    function privacySection(child, layout) {
        const name = child.first_name;
        const error = family.privacyError && errorLine(family.privacyError);
        const switches = [
            ...layout.switches.map((setting) => toggle(child, setting, COPY.titles[setting], COPY.switchSubtitle(setting, SETTINGS[setting].value(child)))),
            layout.profiles && toggle(child, "forYouProfiles", COPY.profilesTitle, COPY.profilesSubtitle(child.for_you_profiles_enabled), "contentAudience"),
            layout.keepPrivate && [
                toggle(child, "forYouPrivate", COPY.privateTitle, COPY.privateSubtitle(child.for_you_profiles_private_locked), "lock", { badge: false }),
                h("p", { class: "privacy-card-note", text: COPY.privateDetail }),
            ],
        ].flat().filter(Boolean);
        const rows = layout.choices.length > 0 || layout.username;
        const note = { forYouOff: COPY.forYouOffNote, profilesOff: COPY.profilesOffNote, childOff: COPY.forYouChildOffNote }[layout.note];
        return h("section", { class: "privacy-section", "aria-labelledby": "parentsPrivacy" },
            h("h3", { id: "parentsPrivacy", class: "privacy-section-title", text: COPY.heading(name) }),
            rows && h("div", { class: "privacy-card" },
                layout.choices.map((setting) => choiceRow(child, setting, COPY.titles[setting], COPY.tier(SETTINGS[setting].value(child)), SETTINGS[setting].value(child))),
                layout.username && choiceRow(child, "usernameDiscovery", COPY.usernameTitle, COPY.usernameChoice[SETTINGS.usernameDiscovery.value(child)], null, "username"),
                layout.about && button({ class: "privacy-row", data: { key: "about" }, "aria-haspopup": "dialog", on: { click: () => void infoSheet({ title: COPY.aboutTitle, paragraphs: COPY.about(name) }) } },
                    h("span", { class: "privacy-row-icon" }, icon("parent")), h("span", { class: "privacy-row-text" }, h("strong", { text: COPY.aboutTitle }), h("small", { text: COPY.aboutSubtitle })), h("span", { class: "privacy-row-chevron" }, icon("chevron"))),
                !switches.length && error),
            switches.length > 0 && h("div", { class: "privacy-card" }, switches, error),
            note && h("p", { class: "privacy-footer", data: { privacyNote: layout.note }, text: note(name) }),
            h("p", { class: "privacy-footer", text: COPY.footer(name) }));
    }

    function choiceRow(child, setting, title, value, tier, drawing = setting) {
        const saving = family.isSaving(childId, setting);
        return button({ class: "privacy-row", data: { key: setting }, on: { click: () => openChoice(setting) } },
            h("span", { class: "privacy-row-icon" }, icon(drawing)),
            h("span", { class: "privacy-row-text" }, h("strong", { text: title }), h("small", {}, !saving && tier && h("span", { class: "privacy-tier-icon" }, icon(tier)), saving ? COPY.saving : value)),
            h("span", { class: "parents-row-end" }, isLocked(child, setting) && lockBadge(), h("span", { class: "privacy-row-chevron" }, icon("chevron"))));
    }

    function toggle(child, setting, title, subtitle, drawing = setting, { badge = true } = {}) {
        const on = SETTINGS[setting].value(child) === true;
        const saving = family.isSaving(childId, setting);
        return h("div", { class: "privacy-toggle-tile" }, button({
            class: "privacy-toggle parents-toggle", role: "switch", "aria-checked": String(on), disabled: family.saving !== null, data: { key: setting },
            on: { click: () => void family.save(childId, setting, !on) },
        }, h("span", { class: "privacy-row-icon" }, icon(drawing)),
        h("span", { class: "privacy-row-text" }, h("strong", {}, title, badge && !on && lockBadge()), h("small", { text: saving ? COPY.saving : subtitle })),
        h("span", { class: "settings-switch", "aria-hidden": "true" }, h("span"))));
    }

    /** Who can add, message, see or comment, and Find them by username: the choices, what each means, and the notes. */
    function openChoice(setting) {
        const list = h("div", { class: "privacy-card", role: "radiogroup" });
        const notes = h("div", { class: "privacy-sheet-footers parents-notes" });
        const isUsername = setting === "usernameDiscovery";
        const title = isUsername ? COPY.usernameTitle : COPY.screens[setting];
        list.setAttribute("aria-label", title);
        const draw = () => {
            const child = ctx.child();
            if (!child || !showsSetting(child, setting)) {
                list.replaceChildren(errorLine(COPY.accountGone));
                notes.replaceChildren();
                return;
            }
            const name = child.first_name;
            const picked = SETTINGS[setting].value(child);
            const focused = list.contains(document.activeElement) ? document.activeElement.dataset.value : null;
            list.replaceChildren(...[
                ...SETTINGS[setting].choices(child).map((value) => button({
                    class: "privacy-choice", role: "radio", "aria-checked": String(value === picked), "aria-disabled": family.saving ? "true" : null, data: { value },
                    on: { click: () => { if (!family.saving) void family.save(childId, setting, value); } },
                }, h("span", { class: "privacy-choice-icon" }, icon(isUsername ? { anyone: "everyone", known: "friends" }[value] : value)),
                h("span", { class: "privacy-row-text" }, h("strong", { text: isUsername ? COPY.usernameChoice[value] : COPY.tier(value) }), h("small", { text: isUsername ? COPY.usernameDetail(value, name) : COPY.choiceDetail(setting, value, name) })),
                h("span", { class: "privacy-choice-check" }, value === picked && (family.isSaving(childId, setting) ? spinner(COPY.saving) : icon("check"))))),
                family.privacyError && errorLine(family.privacyError),
            ].filter(Boolean));
            const lines = isUsername ? COPY.usernameNotes(name) : [...COPY.notes(setting, name, picked), ...(ctx.profilesOn() && setting !== "friendReach" ? [COPY.mainFriendsNote(name)] : [])];
            notes.replaceChildren(...lines.map((text) => h("p", { text })));
            if (focused) list.querySelector(`[data-value="${focused}"]`)?.focus({ preventScroll: true });
        };
        family.privacyError = "";
        choice = draw;
        ctx.push({
            title, build: () => { draw(); return h("div", { class: "parents-settings" }, list, notes); },
            onClose: () => { choice = null; render(); body.querySelector(`[data-key="${setting}"]`)?.focus({ preventScroll: true }); },
        });
    }

    return { title: SETTINGS_COPY.title, body, shown: render, redraw: () => { render(); choice?.(); } };
}
