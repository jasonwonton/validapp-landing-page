// "Valid works best in Chrome", in every other Android browser: they have no
// contact picker. Signed in, a card shows once, by itself. A new account is
// made in Chrome (app.js signupElsewhere), with the same link.

import { COPY } from "./model.js";
import { ensureContactsStylesheet } from "./stylesheet.js";
import { readPending as readAddLink } from "../add-link/model.js";
import { readPending as readSharedLink } from "../routes/deep-links.js";

const STORE = "https://play.google.com/store/apps/details?id=com.android.chrome";
const ANSWERED_KEY = "valid:chrome-card";

/**
 * This page, opened in Chrome (or Chrome's store page). app.js takes an
 * invite and a shared link out of the address and keeps them where Chrome
 * can't read them, so they go back in; nothing else is added.
 */
export function chromeLink({ href, inviteToken = null, sharedLink = null, addLink = null, hangout = null, signedIn = false }) {
    const page = new URL(href);
    const url = new URL(page.pathname + page.search, page.protocol === "https:" ? page.origin : "https://validapp.lol");
    const { searchParams } = url;
    for (const name of ["demo", "webcontacts"]) searchParams.delete(name);
    if (signedIn) {
        // Chrome has its own session: straight to its sign-in.
        searchParams.delete("signup");
        searchParams.set("signin", "1");
    }
    if (inviteToken) searchParams.set("invite", inviteToken);
    if (sharedLink) {
        searchParams.set(sharedLink.kind, sharedLink.value);
        if (sharedLink.shareToken) searchParams.set("s", sharedLink.shareToken);
        if (sharedLink.game) searchParams.set("game", sharedLink.game);
    } else if (addLink) {
        searchParams.set("add", addLink.username);
        if (addLink.origin === "qr") searchParams.set("s", "qr");
    }
    // A Hangout invite stays in the fragment, which never reaches a server.
    const fragment = hangout ? `#hangout=${hangout}` : "";
    return `intent://${url.host}${url.pathname}${url.search}${fragment}#Intent;scheme=https;package=com.android.chrome;S.browser_fallback_url=${encodeURIComponent(STORE)};end`;
}

/** @param {{ inviteToken?: string|null, hangout?: string|null, signedIn?: boolean }} context app.js's own state */
export function currentChromeLink(context) {
    return chromeLink({ href: location.href, sharedLink: readSharedLink(localStorage), addLink: readAddLink(localStorage), ...context });
}

function answered() {
    try { return localStorage.getItem(ANSWERED_KEY) === "1"; } catch (_) { return answered.now === true; }
}
function answer() {
    answered.now = true;
    try { localStorage.setItem(ANSWERED_KEY, "1"); } catch (_) { /* Asked again after a reload. */ }
}

function card({ link }) {
    const section = document.createElement("section");
    section.className = "chrome-card";
    section.setAttribute("aria-label", COPY.chromeTitle);
    const words = document.createElement("div");
    const title = document.createElement("strong");
    title.textContent = COPY.chromeTitle;
    words.append(title);
    words.append(Object.assign(document.createElement("small"), { textContent: COPY.signInAgain }));
    const open = Object.assign(document.createElement("a"), { className: "primary-button", href: link(), textContent: COPY.openInChrome });
    // A shared link may have been put away after the card drew.
    open.addEventListener("click", () => { open.href = link(); });
    const later = Object.assign(document.createElement("button"), { type: "button", className: "text-button", textContent: COPY.notNow });
    later.addEventListener("click", () => { answer(); section.remove(); });
    section.append(words, open, later);
    return section;
}

/** Once for somebody signed in, at a quiet moment, over the tab bar; it goes with the next tab. */
export async function offerSignedInCard({ link, current, quiet }) {
    if (answered()) return;
    await ensureContactsStylesheet();
    const until = Date.now() + 60_000;
    while (Date.now() < until) {
        await new Promise((resolve) => setTimeout(resolve, 1500));
        if (!current() || answered()) return;
        if (!quiet()) continue;
        answer();
        const section = card({ link });
        section.classList.add("is-floating");
        document.body.append(section);
        document.getElementById("bottomNav").addEventListener("click", () => section.remove(), { once: true });
        window.addEventListener("valid:signed-out", () => section.remove(), { once: true });
        return;
    }
}
