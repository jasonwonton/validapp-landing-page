// The parent view's Feed (ParentFeedView.swift, ParentFeedModel.swift): the
// child's own Inbox or School feed on the Feed's cards. Nothing reacts,
// opens a profile, reveals or shares; a card's tap offers Report, the
// parent's own action.

import { CHAT_REACTIONS } from "../chat/models.js";
import { actionSheet } from "../safety/action-sheet.js";
import { FEED_COPY as COPY, VIEW_COPY } from "./copy.js";
import { avatar, button, errorLine, h, icon } from "./dom.js";
import { errorText, feedCards, feedDetail, shortTime, topReactions } from "./model.js";
import { isStale } from "./client.js";
import { openReport } from "./report.js";

const REACTIONS = new Map([...CHAT_REACTIONS, ["legacy_agree", "\u{1F44D}"]]);

export function feedTab(ctx) {
    const child = ctx.child();
    const { client, childId } = ctx;
    const state = { scope: "personal", items: [], next: null, loading: false, loaded: false, error: "", generation: 0 };
    const list = h("div", { class: "parents-feed-list" });
    const foot = h("div", { class: "parents-feed-foot" });
    const picker = h("div", { class: "segmented-control parents-feed-picker", role: "group", "aria-label": COPY.title(child.first_name) },
        COPY.tabs.map(([scope, label]) => button({ class: "segment", data: { feedScope: scope }, text: label, on: { click: () => select(scope) } })));
    const body = h("div", { class: "parents-feed" }, picker, list, foot);
    // The next page once a card near the end is close (five cards ahead).
    const watcher = new IntersectionObserver((entries) => { if (entries.some((entry) => entry.isIntersecting)) void more(); }, { rootMargin: "300px" });

    function select(scope) {
        if (scope === state.scope) return;
        state.scope = scope;
        void reload();
    }

    function reload() {
        state.generation += 1;
        Object.assign(state, { items: [], next: null, loaded: false, loading: false });
        list.replaceChildren();
        return read(null);
    }

    const more = () => (state.next && !state.loading && !state.error ? read(state.next) : null);

    async function read(cursor) {
        const { generation, scope } = state;
        Object.assign(state, { loading: true, error: "" });
        render();
        try {
            const page = await client.feed(childId, { scope, beforeTs: cursor?.ts, beforeId: cursor?.id });
            if (generation !== state.generation) return;
            const fresh = feedCards(page, state.items);
            state.items.push(...fresh);
            state.next = page.next_timestamp != null && page.next_id != null ? { ts: page.next_timestamp, id: page.next_id } : null;
            list.append(...fresh.map(cardRow));
        } catch (error) {
            if (isStale(error) || generation !== state.generation) return;
            state.error = errorText(error, COPY.failed);
            if (error.status === 403) ctx.lost();
        }
        Object.assign(state, { loading: false, loaded: true });
        if (ctx.alive() && body.isConnected) render();
    }

    function render() {
        for (const segment of picker.children) {
            const on = segment.dataset.feedScope === state.scope;
            segment.classList.toggle("active", on);
            segment.setAttribute("aria-pressed", String(on));
        }
        watcher.disconnect();
        const none = !state.items.length;
        if (state.loading) foot.replaceChildren(h("div", { class: "parents-feed-loading", role: "status" }, h("span", { class: "feed-load-more-spinner", "aria-hidden": "true" }), h("p", { text: none ? COPY.loading(state.scope, child.first_name) : COPY.loadingMore })));
        else if (state.error) foot.replaceChildren(errorLine(state.error), button({ class: "secondary-button parents-retry", text: VIEW_COPY.tryAgain, on: { click: () => void (none ? reload() : read(state.next)) } }));
        else if (none) {
            const { title, message } = COPY.empty(state.scope, child.first_name);
            foot.replaceChildren(h("div", { class: "feed-empty-state" },
                h("img", { class: "feed-empty-artwork", src: "../assets/app/message-1.webp", alt: "", width: 689, height: 309, decoding: "async" }),
                h("strong", { text: title }), h("p", { text: message })));
        } else foot.replaceChildren();
        const ahead = list.children[Math.max(0, list.children.length - 5)];
        if (state.next && ahead && !state.loading && !state.error) watcher.observe(ahead);
    }

    function cardRow(card) {
        const personal = state.scope === "personal";
        const who = personal ? child.first_name : card.voted_for_name || COPY.someone;
        const what = card.is_nomination ? COPY.nominated : COPY.voted;
        const detail = feedDetail(card, child, ctx.feedVoterLine);
        const photo = personal
            ? h("span", { class: "inbox-avatar-shell" }, avatar({ api: ctx.api, url: child.profile_picture_url, title: `${child.first_name} ${child.last_name}`, size: "feed" }), h("span", { class: "inbox-content-badge poll", "aria-hidden": "true", text: "POLL" }))
            : avatar({ api: ctx.api, url: card.voted_for_profile_picture_url, title: who, size: "feed" });
        return h("article", { class: "feed-card parents-feed-card", data: { card: card.question_answer_id } },
            button({ class: "feed-card-open", "aria-label": `${who}${what}. ${card.question_text}`, "aria-description": COPY.optionsHint, "aria-haspopup": "dialog", on: { click: () => void options(card) } }),
            photo,
            h("div", { class: "feed-body" },
                h("div", { class: "feed-meta" }, h("span", {},
                    card.is_nomination && h("img", { class: "feed-nomination-icon", src: "../assets/app/crown.webp", alt: "", width: 22, height: 22, decoding: "async" }),
                    card.is_nomination && " ", h("strong", { dir: "auto", text: who }), what)),
                h("div", { class: "feed-question", dir: "auto", text: card.question_text }),
                h("div", { class: "feed-detail-row" }, h("span", { class: "feed-answer", text: detail }), h("time", { datetime: card.timestamp, text: shortTime(card.timestamp) }))),
            reactions(card));
    }

    /** FeedReactionControl.isReadOnly: the child’s reactions drawn, nothing to tap. */
    function reactions(card) {
        const count = Number(card.reaction_count ?? card.upvote_count) || 0;
        const kinds = topReactions(card.reaction_summary).map((type) => REACTIONS.get(type)).filter(Boolean);
        return h("span", { class: "reaction-control parents-reactions", role: "img", "aria-label": COPY.reactions(count) },
            h("span", { class: "parents-reaction-kinds", "aria-hidden": "true" }, kinds.length ? kinds.join("") : icon("smile")),
            h("span", { class: "reaction-divider", "aria-hidden": "true" }),
            h("span", { class: "parents-reaction-count", "aria-hidden": "true", text: String(count) }));
    }

    async function options(card) {
        const choice = await actionSheet({ title: COPY.optionsTitle, message: card.question_text, cancelLabel: VIEW_COPY.cancel, actions: [{ value: "report", label: COPY.reportPoll, icon: "flag-line", destructive: true }] });
        if (choice === "report" && ctx.alive()) await openReport({ client, childId, target: { kind: "feed_item", itemId: card.question_answer_id, summary: card.question_text } });
    }

    return {
        title: COPY.title(child.first_name), body,
        shown: () => { if (!state.loaded && !state.loading) void reload(); },
        refresh: reload,
        destroy: () => watcher.disconnect(),
    };
}
