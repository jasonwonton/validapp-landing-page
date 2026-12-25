// Requests' grouped line for strangers who followed a public account, and the
// list it opens (six7 ios Views/Chats/ChatList/PeopleFansView.swift,
// ViewModels/People/FriendsModel.swift): Follow back, Remove, "…" and Remove
// all. They get no row each in Requests and no push. Loaded with Requests.
import { reconcileKeyedElements } from "../keyed-list.js";
import { requestRowMarkup, escapeHTML } from "../friends/view.js";
import { COPY as FRIENDS_COPY, sameId } from "../friends/model.js";
import { alertSheet, confirmSheet } from "../ui-dialogs.js";
import { uiIcon } from "../ui-icons-more.js";
import { newFollowersLine } from "./models.js";

export const FANS_COPY = Object.freeze({
    note: "They follow your public posts. They can't message you unless you follow them back.",
    whilePublicNote: "They followed you while your posts were public. Follow back anyone you know, or remove them.",
    none: "No one new",
    removeAll: "Remove all",
    removeAllMessage: "They won’t be told, and they stop following you. You can still follow anyone you know from their profile.",
    removeAllFailed: "Couldn’t remove everyone. Try again.",
    failed: "Couldn't update",
    tryAgain: "Try again.",
    removeAllTitle: (count) => count === 1 ? "Remove 1 follower?" : `Remove all ${count}?`,
    title: (count, whilePublic) => whilePublic ? (count === 1 ? "1 person added you" : `${count} people added you`) : newFollowersLine(count),
    hint: (whilePublic) => whilePublic ? "Follow back anyone you know" : "Follow back anyone you want to chat with",
});

/** PeopleFansRow, drawn as the Chats list's Requests row (./styles.css). */
export function fansRowMarkup({ fan_count: count, fans_while_public: whilePublic }) {
    return `<button class="chat-requests-row chat-fans-row" type="button" data-open-fans aria-description="Shows your new followers">
        <span class="chat-requests-avatar">${uiIcon("person-2-fill")}</span>
        <span class="chat-requests-text"><strong>${escapeHTML(newFollowersLine(count, whilePublic))}</strong><small>${escapeHTML(FANS_COPY.hint(whilePublic))}</small></span>
        <span class="chat-requests-chevron" aria-hidden="true">${uiIcon("next")}</span></button>`;
}

export function createRequestFans({ store, flows, currentSession, faceURL, openProfile, onAnswered, openScreen, closeScreen, userMessage, feedback }) {
    let screen = null;
    let fans = [];
    let next = null;
    let loading = false;
    let loaded = false;
    let removingAll = false;
    const busy = new Set();
    const waiting = () => store.state.requests || { fan_count: 0, fans_while_public: false };
    const isOpen = () => Boolean(screen) && !screen.classList.contains("hidden");
    // Followed back, removed or blocked on their profile: their row goes too.
    const shown = () => fans.filter((card) => !store.isForgotten(card.user_id)
        && !["added", "none"].includes(store.state.relations.get(String(card.user_id).toLowerCase())));
    const alert = (message) => alertSheet({ title: FANS_COPY.failed, message });

    function build() {
        screen = document.createElement("section");
        screen.id = "requestFansScreen";
        screen.className = "detail-screen chat-fans-screen hidden";
        screen.setAttribute("role", "dialog");
        screen.setAttribute("aria-modal", "true");
        screen.innerHTML = `<header class="detail-screen-header">
                <button class="detail-back-button" type="button" aria-label="Back" data-fans-back data-focus-on-open>${uiIcon("back")}</button>
                <strong></strong><button class="chat-fans-remove-all" type="button" data-fans-remove-all hidden>${FANS_COPY.removeAll}</button></header>
            <div class="detail-screen-content"><div class="chat-fans-list"></div><div class="chat-fans-more" hidden><span class="friends-spinner" role="status" aria-label="Loading"></span></div></div>`;
        screen.addEventListener("click", onClick);
        document.body.append(screen);
        screen.addEventListener("scroll", fill, { passive: true });
    }

    /** The next page once the end is near, and again while a short page leaves room. */
    function fill() {
        if (isOpen() && next && !loading && screen.scrollHeight - screen.scrollTop - screen.clientHeight < 300) void load();
    }

    function render() {
        if (!isOpen()) return;
        const { fan_count: count, fans_while_public: whilePublic } = waiting();
        const people = shown();
        const title = FANS_COPY.title(Math.max(count, people.length), whilePublic);
        screen.setAttribute("aria-label", title);
        screen.querySelector("header strong").textContent = title;
        const removeAll = screen.querySelector("[data-fans-remove-all]");
        removeAll.hidden = !people.length;
        removeAll.disabled = removingAll;
        removeAll.setAttribute("aria-busy", String(removingAll));
        reconcileKeyedElements(screen.querySelector(".chat-fans-list"), [
            { key: "note", html: `<p class="chat-requests-explainer">${escapeHTML(whilePublic ? FANS_COPY.whilePublicNote : FANS_COPY.note)}</p>` },
            ...(loaded && !people.length && !next ? [{ key: "none", html: `<p class="chat-fans-none">${FANS_COPY.none}</p>` }] : []),
            ...people.map((card) => ({
                key: `fan:${card.user_id}`,
                html: requestRowMarkup(card, { face: faceURL(card.profile_picture_url), busy: busy.has(card.user_id), acceptLabel: FRIENDS_COPY.followBack, warns: card.requester_is_adult === true }),
            })),
        ]);
        screen.querySelector(".chat-fans-more").hidden = !next && !loading;
    }

    async function load({ replacing = false } = {}) {
        if (loading || (!replacing && !next)) return;
        const current = currentSession();
        loading = true;
        render();
        try {
            const page = await store.fansPage(replacing ? null : next);
            if (!current() || !page) return;
            const seen = new Set(replacing ? [] : fans.map((card) => String(card.user_id)));
            fans = [...(replacing ? [] : fans), ...page.fans.filter((card) => !seen.has(String(card.user_id)))];
            next = page.next && page.next !== next ? page.next : null;
            loaded = true;
        } catch (error) {
            // Not asked again on its own: the next open reads it again.
            if (current()) { next = null; void alert(userMessage(error, FANS_COPY.tryAgain)); }
        } finally {
            if (current()) { loading = false; render(); fill(); }
        }
    }

    function remove(card) {
        if (!fans.some((item) => sameId(item.user_id, card.user_id))) return;
        fans = fans.filter((item) => !sameId(item.user_id, card.user_id));
        store.answeredFan();
        render();
    }

    async function answer(card, accept) {
        if (busy.has(card.user_id)) return;
        const current = currentSession();
        busy.add(card.user_id);
        render();
        try {
            const result = accept
                ? await flows.followBack(card, { confirmLabel: FRIENDS_COPY.followBack, current })
                : await flows.removeRequest(card);
            if (!current()) return;
            if (result?.ok) {
                remove(card);
                if (accept) { feedback?.("success"); onAnswered?.(result.chat_id || card.chat_id || null, true); }
            } else if (result?.message) void alert(result.message);
        } finally {
            if (current()) { busy.delete(card.user_id); render(); }
        }
    }

    async function removeEveryone() {
        const current = currentSession();
        if (removingAll || !await confirmSheet({
            title: FANS_COPY.removeAllTitle(Math.max(waiting().fan_count, shown().length)), message: FANS_COPY.removeAllMessage,
            confirmLabel: FANS_COPY.removeAll, cancelLabel: FRIENDS_COPY.cancel, destructive: true,
        }) || !current()) return;
        removingAll = true;
        render();
        const done = await store.ignoreAllFans();
        if (!current()) return;
        removingAll = false;
        if (done) { fans = []; next = null; render(); }
        else { void alert(FANS_COPY.removeAllFailed); void load({ replacing: true }); }
    }

    async function onClick(event) {
        const target = event.target.closest("button");
        if (!target) return;
        if (target.matches("[data-fans-back]")) return void closeScreen(screen);
        if (target.matches("[data-fans-remove-all]")) return void removeEveryone();
        const id = target.dataset.friendsPerson || target.dataset.personId;
        const card = id && fans.find((item) => sameId(item.user_id, id));
        if (!card) return;
        if (target.dataset.friendsPerson) return void openProfile?.(card);
        if (target.dataset.friendsAct === "follow-back") return void answer(card, true);
        if (target.dataset.friendsAct === "remove-request") return void answer(card, false);
        if (target.dataset.friendsAct === "more") {
            const current = currentSession();
            const result = await flows.personMenu(card);
            if (!current()) return;
            if (result?.ok) remove(card);
            else if (result?.message) void alert(result.message);
        }
    }

    store.events.addEventListener("change", () => render());

    return {
        open() {
            if (!screen) build();
            openScreen(screen);
            render();
            void load({ replacing: true });
        },
        reset() {
            fans = [];
            next = null;
            loading = loaded = removingAll = false;
            busy.clear();
            if (isOpen()) closeScreen(screen, { fromHistory: true });
            screen?.querySelector(".chat-fans-list").replaceChildren();
        },
    };
}
