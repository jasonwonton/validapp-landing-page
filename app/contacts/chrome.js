// "Valid works best in Chrome": Samsung Internet has no contact picker and
// installs nothing. A card, never a wall. Signed out it is part of the age
// screen, under the sign-in sheet; signed in it shows once, by itself.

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

function card({ link, signedIn }) {
    const section = document.createElement("section");
    section.className = "chrome-card";
    section.setAttribute("aria-label", COPY.chromeTitle);
    const words = document.createElement("div");
    const title = document.createElement("strong");
    title.textContent = COPY.chromeTitle;
    words.append(title);
    if (signedIn) words.append(Object.assign(document.createElement("small"), { textContent: COPY.signInAgain }));
    const open = Object.assign(document.createElement("a"), { className: "primary-button", href: link(), textContent: COPY.openInChrome });
    // A shared link may have been put away after the card drew.
    open.addEventListener("click", () => { open.href = link(); });
    const later = Object.assign(document.createElement("button"), { type: "button", className: "text-button", textContent: COPY.notNow });
    later.addEventListener("click", () => { answer(); section.remove(); });
    section.append(words, open, later);
    return section;
}

/** On the age screen, before anyone signs in or up. */
export async function showSignedOutCard({ step, link }) {
    if (answered() || step.querySelector(".chrome-card")) return;
    // A school quiz played as a guest is held by this tab alone: leaving would lose it.
    try { if (sessionStorage.getItem("valid:quiz-claim")) return; } catch (_) { /* Nothing held. */ }
    await ensureContactsStylesheet();
    if (!step.querySelector(".chrome-card")) step.prepend(card({ link, signedIn: false }));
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
        const section = card({ link, signedIn: true });
        section.classList.add("is-floating");
        document.body.append(section);
        document.getElementById("bottomNav").addEventListener("click", () => section.remove(), { once: true });
        window.addEventListener("valid:signed-out", () => section.remove(), { once: true });
        return;
    }
}
