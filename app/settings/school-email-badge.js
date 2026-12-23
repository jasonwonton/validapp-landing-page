// Another person's "School email verified" badge (SchoolEmailBadge.swift):
// the pill on a profile, which explains itself, and the mark alone beside a
// name in chats. The server only says so where the viewer may see it.
import { badgeMark, explanationMarkup, profileRowMarkup } from "./school-email-view.js";

let styles;
export function ensureBadgeStyles() {
    styles ||= new Promise((resolve) => {
        const link = document.createElement("link");
        link.rel = "stylesheet";
        link.href = new URL("./school-email.css", import.meta.url).href;
        link.onload = resolve;
        link.onerror = () => { link.remove(); styles = null; resolve(); };
        document.head.append(link);
    });
    return styles;
}

export async function mountBadge(slot) {
    await ensureBadgeStyles();
    if (!slot.isConnected) return;
    slot.innerHTML = profileRowMarkup("verified");
    slot.hidden = false;
    slot.querySelector("button").addEventListener("click", showSchoolEmailExplanation);
}

/** What the badge means, over any screen (SchoolEmailExplanationSheet). */
export async function showSchoolEmailExplanation() {
    await ensureBadgeStyles();
    if (document.querySelector("#schoolEmailExplanation")) return;
    const dialog = document.createElement("dialog");
    dialog.id = "schoolEmailExplanation";
    dialog.className = "modal school-email-sheet";
    dialog.setAttribute("aria-labelledby", "schoolEmailTitle");
    dialog.innerHTML = explanationMarkup();
    dialog.addEventListener("click", (event) => { if (event.target.closest("[data-school-email=close]")) dialog.close(); });
    dialog.addEventListener("close", () => dialog.remove(), { once: true });
    document.body.append(dialog);
    dialog.showModal();
}

/** Each [data-school-email-mark] placeholder under `root`. */
export async function fillMarks(root) {
    await ensureBadgeStyles();
    for (const place of root.querySelectorAll("[data-school-email-mark]")) place.outerHTML = markMarkup();
}

/** The mark after a name (`beside`), or none. Never cuts the name short. */
export async function syncMark(beside, verified) {
    beside.dataset.schoolEmailVerified = String(verified);
    const drawn = beside.nextElementSibling?.matches(".school-email-badged") ? beside.nextElementSibling : null;
    if (!verified) return void drawn?.remove();
    await ensureBadgeStyles();
    if (!beside.isConnected || beside.dataset.schoolEmailVerified !== "true") return;
    let mark = beside.nextElementSibling?.matches(".school-email-badged") ? beside.nextElementSibling : null;
    if (!mark) {
        beside.insertAdjacentHTML("afterend", markMarkup());
        mark = beside.nextElementSibling;
    }
    mark.hidden = false;
    mark.hidden = beside.scrollWidth > beside.clientWidth;
}

export const markMarkup = () => `<span class="school-email-badged" role="img" aria-label="School email verified">${badgeMark("verified")}</span>`;
