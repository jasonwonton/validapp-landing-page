// Creator feedback on the viewer's own For You post (six7 ios
// ForYouPostInsightCard.swift): one true, encouraging line in the server's
// words above the @handle. Loaded only for the viewer's own post; with nothing
// good to say (or an older server) nothing is drawn.

import { uiIcon } from "../ui-icons-more.js";
import { ICONS, esc } from "./view.js";

// ForYouPostInsight.symbol: the SF Symbol for the headline's kind.
const SYMBOLS = {
    stayed_to_end: "chart",
    strong_opening: "bolt",
    tryout: "arrow-up-right-circle-filled",
    shared: "paperplane",
    followed: "person-badge-plus",
    saved: "bookmark-filled",
    best_week: "star-filled",
};
export function insightMarkup(insight) {
    if (!insight?.headline) return "";
    const more = [insight.detail, ...(Array.isArray(insight.highlights) ? insight.highlights : [])].filter(Boolean).join(" · ");
    return `<div class="fy-insight" role="note" aria-label="${esc(["Only you can see this", insight.headline, more].filter(Boolean).join(". "))}">
        <span class="fy-insight-symbol" aria-hidden="true">${uiIcon(SYMBOLS[insight.kind] || "sparkles", "fy-icon")}</span>
        <span class="fy-insight-text" aria-hidden="true"><strong>${esc(insight.headline)}</strong>${more ? `<small>${esc(more)}</small>` : ""}</span>
        ${ICONS.lock}
    </div>`;
}

/** Asks once the owner's post is on screen (ForYouPostPage.loadInsight). */
export async function showInsight({ api, post, page }) {
    if (page()?.querySelector(".fy-insight")) return;
    const answer = await api.postInsight(post.id).catch(() => null);
    const markup = insightMarkup(answer?.insight);
    const info = page()?.querySelector(".fy-info");
    if (!markup || !info || info.querySelector(".fy-insight")) return;
    const dots = info.querySelector("[data-fy-dots]");
    if (dots) dots.insertAdjacentHTML("afterend", markup);
    else info.insertAdjacentHTML("afterbegin", markup);
}
