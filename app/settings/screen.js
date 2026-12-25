// Settings as the iPhone draws it (six7 ios Views/Settings/
// ProfileSettingsScreen.swift): Appearance, one card of filled tiles
// (Account, Privacy, Notifications, School email, For You feed), "Your
// activity", then Help & safety and Log out. The app's own controls and their
// listeners stay the same elements (app.js arrangeSettings puts them in the
// screen); this draws the cards around them and the rows the iPhone adds.
// Styles in ./screen.css. Loaded the first time the profile draws its gear.
import { uiIcon } from "../ui-icons-more.js";

const COPY = Object.freeze({
    theme: "Theme",
    contacts: "Contacts",
    contactsSubtitle: "Find your friends",
    help: "Help & safety",
    helpSubtitle: "Feedback and your passkey",
    feedback: "Leave feedback",
    feedbackSubtitle: "Tell the Valid team what to fix or add",
    passkey: "Set up a passkey",
    passkeySubtitle: "Don't lose your account",
    logOut: "Log out",
});

const ICONS = {
    // person.text.rectangle
    account: uiIcon("id-card"),
    // person.2.fill
    contacts: uiIcon("person-2-fill"),
    // lifepreserver.fill
    help: uiIcon("lifebuoy"),
    // bubble.left.and.text.bubble.right.fill
    feedback: uiIcon("chat-pair-text"),
    // key.fill
    passkey: uiIcon("key"),
    install: uiIcon("download"),
    back: uiIcon("back"),
};

const row = (action, icon, title, subtitle) => `<button class="settings-row" type="button" data-settings-action="${action}">
    <span class="settings-icon" aria-hidden="true">${ICONS[icon]}</span>
    <span><strong>${title}</strong><small>${subtitle}</small></span><span aria-hidden="true">${uiIcon("next")}</span></button>`;

// AppearancePreviewTiles: a tiny Valid screen in light, in dark, or half of each.
function preview(mode) {
    const bars = (card, line, shape) => [8.25, 23.25].map((y) => `<path d="${shape(y)}" fill="${card}" stroke="${line}" stroke-width="1.5"/>`).join("");
    const whole = (y) => `M15 ${y}h54a4.25 4.25 0 0 1 0 8.5h-54a4.25 4.25 0 0 1 0-8.5Z`;
    const right = (y) => `M42 ${y}h27a4.25 4.25 0 0 1 0 8.5h-27`;
    const light = `<path fill="#ccf7f4" d="M0 0h84v40H0Z"/>${bars("#fff", "#000", whole)}`;
    const dark = (start, shape) => `<path fill="#07181a" d="M${start} 0h${84 - start}v40H${start}Z"/>${bars("#1b3437", "#f2f7f7", shape)}`;
    const art = mode === "light" ? light : mode === "dark" ? dark(0, whole) : light + dark(42, right);
    return `<svg class="settings-theme-preview" viewBox="0 0 84 40" preserveAspectRatio="xMidYMid slice" aria-hidden="true">${art}</svg>`;
}

function ensureStyles() {
    if (document.querySelector("link[data-settings-screen-style]")) return;
    const link = document.createElement("link");
    link.rel = "stylesheet";
    link.href = new URL("./screen.css", import.meta.url).href;
    link.dataset.settingsScreenStyle = "";
    document.head.append(link);
}

/**
 * Safe to call on every profile draw.
 * @param {HTMLElement} content the Settings screen's body, holding the app's controls
 * @param {{ openScreen: (screen: HTMLElement) => void, closeScreen: (screen: HTMLElement, options?: object) => void, openContacts: () => void }} host
 */
export function drawSettingsScreen(content, { openScreen, closeScreen, openContacts }) {
    const $ = (selector) => content.querySelector(selector);
    if (!content.children.length || $(".settings-help")) return;
    ensureStyles();
    content.classList.add("settings-ios");
    $("#devicePreferencesHeading").lastChild.textContent = COPY.theme;
    for (const button of content.querySelectorAll("[data-appearance]")) {
        button.querySelector("svg").outerHTML = preview(button.dataset.appearance);
    }

    const account = $("#privacySettings");
    account.querySelector("[data-edit-profile] .settings-icon").innerHTML = ICONS.account;
    account.append($("#forYouSettings"));
    account.querySelector('[data-settings-action="contacts"]')?.remove();
    const contacts = document.createElement("div");
    contacts.innerHTML = row("contacts", "contacts", COPY.contacts, COPY.contactsSubtitle);
    contacts.firstChild.addEventListener("click", openContacts);
    account.append(contacts.firstChild);

    const help = document.createElement("section");
    help.className = "settings-card-rows settings-help";
    help.innerHTML = row("help", "help", COPY.help, COPY.helpSubtitle) + row("passkey", "passkey", COPY.passkey, COPY.passkeySubtitle);
    // The iPhone has nothing to install; the web's row sits with the app's own help.
    $("#installAppButton .settings-icon").innerHTML = ICONS.install;
    const logOut = $("#profileSignOutButton");
    logOut.textContent = COPY.logOut;
    help.append($("#installAppButton"), logOut);
    content.append(help);

    document.getElementById("settingsHelpScreen")?.remove();
    let helpScreen = null;
    function openHelp() {
        if (!helpScreen) {
            helpScreen = document.createElement("section");
            helpScreen.id = "settingsHelpScreen";
            helpScreen.className = "detail-screen settings-help-screen hidden";
            helpScreen.setAttribute("role", "dialog");
            helpScreen.setAttribute("aria-modal", "true");
            helpScreen.setAttribute("aria-label", COPY.help);
            helpScreen.innerHTML = `<header class="detail-screen-header"><button class="detail-back-button" type="button" aria-label="Back" data-settings-help-back data-focus-on-open>${ICONS.back}</button><strong>${COPY.help}</strong></header>
                <div class="detail-screen-content settings-ios"><section class="settings-card-rows">${row("feedback", "feedback", COPY.feedback, COPY.feedbackSubtitle)}${row("passkey", "passkey", COPY.passkey, COPY.passkeySubtitle)}</section></div>`;
            helpScreen.addEventListener("click", (event) => {
                if (event.target.closest("[data-settings-help-back]")) closeScreen(helpScreen);
                else act(event);
            });
            content.parentElement.after(helpScreen);
        }
        openScreen(helpScreen);
    }
    // Feedback and the passkey keep their own buttons and flows (app.js), out of sight here.
    function act(event) {
        const action = event.target.closest("[data-settings-action]")?.dataset.settingsAction;
        if (action === "help") openHelp();
        else if (action === "feedback") document.getElementById("feedbackButton").click();
        else if (action === "passkey") document.getElementById("addPasskeyButton").click();
    }
    help.addEventListener("click", act);
    window.addEventListener("valid:signed-out", () => {
        if (helpScreen && !helpScreen.classList.contains("hidden")) closeScreen(helpScreen, { fromHistory: true });
    });
}
