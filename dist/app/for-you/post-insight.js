// Creator feedback on the viewer's own For You post (six7 ios
// ForYouPostInsightCard.swift): one true, encouraging line in the server's
// words above the @handle. Loaded only for the viewer's own post; with nothing
// good to say (or an older server) nothing is drawn.

import { ICONS, esc } from "./view.js";

const svg = (body) => `<svg class="fy-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false">${body}</svg>`;
const line = (d) => svg(`<path d="${d}" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/>`);
const solid = (d) => svg(`<path d="${d}" fill="currentColor"/>`);

// ForYouPostInsight.symbol: the SF Symbol for the headline's kind.
const SYMBOLS = {
    stayed_to_end: line("M4 4v16h16M7.5 15l4-4.5 3 2.5L20 7m0 0h-4m4 0v4"),
    strong_opening: solid("M13.5 2 5 13.5h5.5L9.5 22 19 10h-6l.5-8Z"),
    tryout: line("M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18M9 15l6-6m0 0h-5m5 0v5"),
    shared: solid("m3 10 18-7-7 18-3-8-8-3Z"),
    followed: line("M14 8a4 4 0 1 1-8 0 4 4 0 0 1 8 0M3 20c.8-3.5 3.5-5.5 7-5.5 1.5 0 2.8.3 4 1M19 14v6m-3-3h6"),
    saved: solid("M6 3h12v18l-6-4.5L6 21Z"),
    best_week: solid("m12 1.7 3.16 6.42 7.08 1.02-5.12 5 1.2 7.04L12 17.85l-6.33 3.33 1.21-7.04-5.12-5 7.08-1.02Z"),
};
const SPARKLES = solid("M10 4c.8 4.5 2.5 6.2 7 7-4.5.8-6.2 2.5-7 7-.8-4.5-2.5-6.2-7-7 4.5-.8 6.2-2.5 7-7Zm8-2c.4 2.2 1.3 3.1 3.5 3.5-2.2.4-3.1 1.3-3.5 3.5-.4-2.2-1.3-3.1-3.5-3.5C16.7 5.1 17.6 4.2 18 2Z");

export function insightMarkup(insight) {
    if (!insight?.headline) return "";
    const more = [insight.detail, ...(Array.isArray(insight.highlights) ? insight.highlights : [])].filter(Boolean).join(" · ");
    return `<div class="fy-insight" role="note" aria-label="${esc(["Only you can see this", insight.headline, more].filter(Boolean).join(". "))}">
        <span class="fy-insight-symbol" aria-hidden="true">${SYMBOLS[insight.kind] || SPARKLES}</span>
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
