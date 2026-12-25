// How this feature builds its pages: elements and text nodes. Names,
// messages, captions and every server sentence go in as text; the only
// markup parsed is this app's own fixed icon drawings.

import { uiIcon } from "../ui-icons.js";
import { ACTION_ICONS } from "../safety/action-sheet-view.js";
import { PRIVACY_ICONS } from "../safety/privacy-shared.js";
import { REPORT_ICONS } from "../safety/report-view.js";
import { ROW_ICONS, TIER_ICONS } from "../safety/privacy-view.js";
import { imageCandidates } from "../media-url.js";

const drawn = (body) => `<svg class="privacy-glyph" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${body}</svg>`;

const ICONS = {
    chats: ROW_ICONS.message, hand: ROW_ICONS.hand, flag: ACTION_ICONS.flag, parent: PRIVACY_ICONS.parent, lock: PRIVACY_ICONS.lock,
    back: ROW_ICONS.back, chevron: ROW_ICONS.chevron, check: ROW_ICONS.check, username: ROW_ICONS.username,
    friendReach: ROW_ICONS.add, messageRequests: ROW_ICONS.message, contentAudience: ROW_ICONS.posts, commentAudience: ROW_ICONS.comments,
    pollParticipation: ROW_ICONS.polls, activityStatus: ROW_ICONS.activity,
    // SF Symbols house, eye, person.crop.circle.badge.checkmark, person.badge.minus, person.2.badge.key.fill.
    feed: drawn('<path d="M3.5 11 12 3.8l8.5 7.2"/><path d="M6 9.4V20h4.2v-5.4h3.6V20H18V9.4"/>'),
    eye: drawn('<path d="M12 5.5c4.6 0 8.3 3.3 9.5 6.5-1.2 3.2-4.9 6.5-9.5 6.5S3.7 15.2 2.5 12C3.7 8.8 7.4 5.5 12 5.5Z"/><circle cx="12" cy="12" r="3"/>'),
    personCheck: drawn('<circle cx="10" cy="8" r="3.5"/><path d="M3.5 20a6.5 6.5 0 0 1 11-4.7"/><path d="m15 18.5 2.3 2.3 4.2-4.6"/>'),
    personMinus: drawn('<circle cx="10" cy="8" r="3.5"/><path d="M3.5 20a6.5 6.5 0 0 1 13 0"/><path d="M16 11h6"/>'),
    parentKey: drawn('<circle cx="8.5" cy="8" r="3.4" fill="currentColor"/><path d="M2.5 19.5a6 6 0 0 1 10.6-3.8" fill="currentColor"/><path d="M2.5 19.5h9.2" /><circle cx="17.2" cy="12.4" r="2.9"/><path d="M17.2 15.3v5.9m0-2.4h2.2"/>'),
    // SF Symbols play.rectangle.on.rectangle (For You profiles), play.square.stack (For You).
    forYouFeed: drawn('<rect x="4" y="8" width="16" height="12.5" rx="2.5"/><path d="M6.5 5h11M8.5 2.5h7"/><path d="m10.3 11.5 4.6 2.8-4.6 2.8Z" fill="currentColor"/>'),
    // SF Symbols gearshape / gearshape.fill for the tab.
    settings: drawn('<circle cx="12" cy="12" r="3.2"/><path d="M10.4 2.8h3.2l.6 2.5 1.9.8 2.2-1.3 2.2 2.2-1.3 2.2.8 1.9 2.5.6v3.2l-2.5.6-.8 1.9 1.3 2.2-2.2 2.2-2.2-1.3-1.9.8-.6 2.5h-3.2l-.6-2.5-1.9-.8-2.2 1.3-2.2-2.2 1.3-2.2-.8-1.9-2.5-.6v-3.2l2.5-.6.8-1.9L3.5 7l2.2-2.2 2.2 1.3 1.9-.8Z" transform="translate(.6 -.6) scale(.95)"/>'),
    play: drawn('<path d="m8 5 11 7-11 7Z" fill="currentColor"/>'),
    heart: drawn('<path d="M12 20.5 4.3 12.8C.4 8.8 5.6 2.9 10.2 6.6L12 8.3l1.8-1.7c4.6-3.7 9.8 2.2 5.9 6.2Z" fill="currentColor"/>'),
    stack: drawn('<rect x="8" y="8" width="12" height="12" rx="2.5" fill="currentColor"/><path d="M4 16V6.5A2.5 2.5 0 0 1 6.5 4H16"/>'),
    grid: drawn('<path d="M4 4h4.5v4.5H4zM9.8 4h4.5v4.5H9.8zM15.5 4H20v4.5h-4.5zM4 9.8h4.5v4.5H4zM9.8 9.8h4.5v4.5H9.8zM15.5 9.8H20v4.5h-4.5zM4 15.5h4.5V20H4zM9.8 15.5h4.5V20H9.8zM15.5 15.5H20V20h-4.5z"/>'),
    offline: drawn('<path d="M3 9.5a13 13 0 0 1 18 0M6.2 12.8a8.5 8.5 0 0 1 11.6 0"/><path d="M12 15v3"/><path d="M12 20.5v.01" stroke-width="2.8"/>'),
    friends: TIER_ICONS.friends, school_contacts: TIER_ICONS.school_contacts, everyone: TIER_ICONS.everyone,
    hourglass: uiIcon("hourglass"), close: REPORT_ICONS.close, more: uiIcon("more"), smile: uiIcon("smile"), seal: uiIcon("seal-check"),
    harassment: REPORT_ICONS.harassment, sexual: REPORT_ICONS.sexual, self_harm: REPORT_ICONS.self_harm, hate: REPORT_ICONS.hate, spam: REPORT_ICONS.spam, other: REPORT_ICONS.other,
    "tab-chats": uiIcon("tab-chats"), "tab-chats-filled": uiIcon("tab-chats-filled"), "tab-feed": uiIcon("tab-feed"), "tab-feed-filled": uiIcon("tab-feed-filled"),
    "tab-profile": uiIcon("tab-profile"), "tab-profile-filled": uiIcon("tab-profile-filled"), "tab-settings-filled": uiIcon("gear"),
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
