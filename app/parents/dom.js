// How this feature builds its pages: elements and text nodes. Names,
// messages, captions and every server sentence go in as text; the only
// markup parsed is this app's own fixed icon drawings.

import { uiIcon } from "../ui-icons-more.js";
import { ACTION_ICONS } from "../safety/action-sheet-view.js";
import { PRIVACY_ICONS } from "../safety/privacy-shared.js";
import { REPORT_ICONS } from "../safety/report-view.js";
import { ROW_ICONS, TIER_ICONS } from "../safety/privacy-view.js";
import { imageCandidates } from "../media-url.js";

const ICONS = {
    chats: ROW_ICONS.message, hand: uiIcon("hand", "privacy-glyph"), flag: ACTION_ICONS["flag-line"], parent: PRIVACY_ICONS.parent, lock: PRIVACY_ICONS.lock,
    back: ROW_ICONS.back, chevron: ROW_ICONS.chevron, check: ROW_ICONS.check, username: ROW_ICONS.username,
    friendReach: ROW_ICONS.add, messageRequests: ROW_ICONS.message, contentAudience: ROW_ICONS.posts, commentAudience: ROW_ICONS.comments,
    pollParticipation: ROW_ICONS.polls, activityStatus: ROW_ICONS.activity,
    // SF Symbols house, eye, person.crop.circle.badge.checkmark, person.badge.minus, person.2.badge.key.fill.
    feed: uiIcon("tab-feed", "privacy-glyph"),
    eye: uiIcon("eye", "privacy-glyph"),
    personCheck: uiIcon("person-circle-check", "privacy-glyph"),
    personMinus: uiIcon("person-badge-minus", "privacy-glyph"),
    parentKey: uiIcon("person-2-key", "privacy-glyph"),
    // SF Symbols play.rectangle.on.rectangle (For You profiles), play.square.stack (For You).
    forYouFeed: uiIcon("play-box-stack", "privacy-glyph"),
    // SF Symbols gearshape / gearshape.fill for the tab.
    settings: uiIcon("gear", "privacy-glyph"),
    play: uiIcon("play", "privacy-glyph"),
    heart: uiIcon("heart-filled", "privacy-glyph"),
    stack: uiIcon("stack", "privacy-glyph"),
    grid: uiIcon("grid", "privacy-glyph"),
    offline: uiIcon("wifi-alert", "privacy-glyph"),
    friends: TIER_ICONS.friends, school_contacts: TIER_ICONS.school_contacts, everyone: TIER_ICONS.everyone,
    hourglass: uiIcon("hourglass"), close: REPORT_ICONS.close, more: uiIcon("more"), smile: uiIcon("smile"), seal: uiIcon("seal-check"),
    harassment: REPORT_ICONS.harassment, sexual: REPORT_ICONS.sexual, self_harm: REPORT_ICONS.self_harm, hate: REPORT_ICONS.hate, spam: REPORT_ICONS.spam, other: REPORT_ICONS.other,
    "tab-chats": uiIcon("tab-chats"), "tab-chats-filled": uiIcon("tab-chats-filled"), "tab-feed": uiIcon("tab-feed"), "tab-feed-filled": uiIcon("tab-feed-filled"),
    "tab-profile": uiIcon("tab-profile"), "tab-profile-filled": uiIcon("tab-profile-filled"), "tab-settings-filled": uiIcon("gear-filled"),
};

/** One of the fixed drawings above, as an element. */
export function icon(name) {
    const template = document.createElement("template");
    template.innerHTML = ICONS[name];
    const drawing = template.content.firstElementChild;
    if (!drawing) throw new Error(`Unknown icon: ${name}`);
    return drawing;
}

/**
 * An element. `props`: class, text, on (listeners), data (dataset), and
 * attributes (true sets an empty one; null, undefined and false leave it out).
 * Children that are strings become text nodes; empty ones are skipped.
 */
export function h(tag, props = {}, ...children) {
    const node = document.createElement(tag);
    for (const [name, value] of Object.entries(props || {})) {
        if (value === null || value === undefined || value === false) continue;
        if (name === "class") node.className = value;
        else if (name === "text") node.textContent = value;
        else if (name === "on") for (const [event, listener] of Object.entries(value)) node.addEventListener(event, listener);
        else if (name === "data") Object.assign(node.dataset, value);
        else node.setAttribute(name, value === true ? "" : String(value));
    }
    node.append(...children.flat(Infinity).filter((child) => child !== null && child !== undefined && child !== false && child !== ""));
    return node;
}

export const button = (props, ...children) => h("button", { type: "button", ...props }, ...children);
export const spinner = (label) => h("div", { class: "parents-loading", role: "status" }, h("span", { class: "feed-load-more-spinner", "aria-hidden": "true" }), h("span", { class: "visually-hidden", text: label }));
export const errorLine = (text) => h("p", { class: "parents-error-line", role: "alert", text });

/**
 * A photo, loaded before it joins the page (every public route in turn, as
 * media-url.js does). Its load is then never reported to the service worker,
 * which keeps only pictures the page says it showed: nothing of a child's
 * stays on this device.
 */
export function loadPhoto(url, { alt = "" } = {}) {
    const routes = imageCandidates([url]);
    return new Promise((resolve, reject) => {
        const image = new Image();
        image.alt = alt;
        image.decoding = "async";
        image.referrerPolicy = "no-referrer";
        const next = () => {
            const route = routes.shift();
            if (route) image.src = route;
            else reject(new Error("photo"));
        };
        image.onload = () => resolve(image);
        image.onerror = next;
        next();
    });
}

/** A photo in a circle; its initials until it loads, or when it can't. */
export function avatar({ url = null, title = "", size = "row", api = null }) {
    const initials = String(title).trim().split(/\s+/).slice(0, 2).map((part) => Array.from(part)[0] || "").join("").toUpperCase() || "V";
    const shell = h("span", { class: `parents-avatar is-${size}`, "aria-hidden": "true" }, h("span", { text: initials }));
    const source = url ? (api?.assetURL ? api.assetURL(url) : url) : null;
    if (source) loadPhoto(source).then((image) => shell.replaceChildren(image)).catch(() => null);
    return shell;
}

let stylesheets;
/** This feature's stylesheet, after the safety one whose tiles and sheets it reuses. */
export function ensureStyles() {
    stylesheets ||= import("../safety/stylesheet.js").then(({ ensureSafetyStylesheet }) => ensureSafetyStylesheet()).then(() => new Promise((resolve) => {
        const link = h("link", { rel: "stylesheet", href: new URL("./styles.css", import.meta.url).href, "data-parents-styles": true });
        link.addEventListener("load", resolve, { once: true });
        link.addEventListener("error", resolve, { once: true });
        document.head.append(link);
    }));
    return stylesheets;
}

/** Closes on a tap outside a sheet’s box. */
export function closesOnBackdrop(dialog, allowed = () => true) {
    dialog.addEventListener("click", (event) => {
        if (event.target !== dialog || !allowed()) return;
        const box = dialog.getBoundingClientRect();
        if (event.clientX < box.left || event.clientX > box.right || event.clientY < box.top || event.clientY > box.bottom) dialog.close();
    });
}

/** Shows a dialog; focus starts on `[data-first-focus]` and goes back where it was once it closes. */
export function present(dialog, { onClose } = {}) {
    const previous = document.activeElement;
    return new Promise((resolve) => {
        dialog.addEventListener("close", () => {
            dialog.remove();
            if (previous instanceof HTMLElement && previous.isConnected) previous.focus({ preventScroll: true });
            onClose?.();
            resolve();
        }, { once: true });
        document.body.append(dialog);
        dialog.showModal();
        dialog.querySelector("[data-first-focus]")?.focus({ preventScroll: true });
    });
}
