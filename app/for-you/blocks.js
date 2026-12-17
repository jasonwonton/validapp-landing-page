// Blocked For You profiles (six7 ios Views/Profile/ForYouOwnProfileScreens.swift,
// PostingIdentityBlocksScreen; reached from Settings → Privacy): the list
// (40 a page), Unblock with its confirm, and its empty and failed states.
// The words are the iPhone's.

import { confirmSheet } from "../ui-dialogs.js";
import { COPY } from "./model.js";
import { ICONS, avatarMarkup, esc } from "./view.js";

export const BLOCKS_COPY = Object.freeze({
    title: "Blocked For You profiles",
    rowSubtitle: "See and unblock For You profiles",
    message: "These blocks hide For You profiles between you and remove For You follows. They don't block main accounts or change main-profile friendships or chats.",
    unblock: "Unblock",
    confirmTitle: (handle) => `Unblock @${handle}?`,
    confirmMessage: "You may see their For You profiles again. Follows aren't restored.",
    empty: "No blocked For You profiles.",
    failed: "Couldn't load blocked profiles.",
    tryAgain: "Try again",
});

export function createBlocksScreen({ api, getUserId }) {
    async function open() {
        const owner = getUserId();
        // A dialog over Privacy (itself a dialog), as Blocked people is.
        const screen = document.createElement("dialog");
        screen.className = "fy-screen fy-blocks-screen";
        screen.setAttribute("aria-label", BLOCKS_COPY.title);
        const closeScreen = () => screen.close();
        let blocks = [];
        let cursor = null;
        let loaded = false;
        let loading = false;
        let failed = false;
        screen.innerHTML = `<header class="fy-screen-bar">
                <button class="fy-icon-button" type="button" data-fy-close aria-label="${COPY.back}">${ICONS.back}</button><strong></strong><span></span>
            </header>
            <div class="fy-follows-body">
                <h2 class="fy-follows-handle">${BLOCKS_COPY.title}</h2>
                <p class="fy-follows-known">${BLOCKS_COPY.message}</p>
                <div data-fy-blocks></div>
            </div>`;
        const host = screen.querySelector("[data-fy-blocks]");
        function render() {
            host.innerHTML = `<div class="fy-follows-rows">${blocks.map((block) => `<div class="fy-follow-row" data-fy-block="${esc(block.id)}">
                    ${avatarMarkup({}, { size: "row" })}
                    <span class="fy-follow-row-handle fy-block-handle">@${esc(block.shown_username)}</span>
                    <button class="fy-follow-row-button" type="button" data-fy-unblock="${esc(block.id)}"${loading ? " disabled" : ""}>${BLOCKS_COPY.unblock}</button>
                </div>`).join("")}</div>
                ${loading ? `<span class="fy-spinner fy-spinner-dark fy-follows-more" role="status"></span>`
                    : failed ? `<div class="fy-notice"><p>${BLOCKS_COPY.failed}</p><button class="fy-state-button fy-state-button-dark" type="button" data-fy-blocks-retry>${BLOCKS_COPY.tryAgain}</button></div>`
                    : loaded && !blocks.length ? `<p class="fy-grid-empty">${BLOCKS_COPY.empty}</p>`
                    : cursor ? `<span class="fy-follows-more" data-fy-blocks-more></span>` : ""}`;
            const more = host.querySelector("[data-fy-blocks-more]");
            if (more) new IntersectionObserver((entries, observer) => { if (entries.some((entry) => entry.isIntersecting)) { observer.disconnect(); void load(); } }, { root: screen }).observe(more);
        }
        async function load() {
            if (loading) return;
            loading = true;
            render();
            try {
                const asked = cursor;
                const page = await api.identityBlocks(asked);
                if (getUserId() !== owner) return;
                const known = new Set(blocks.map((block) => block.id));
                blocks.push(...(page?.blocks || []).filter((block) => !known.has(block.id)));
                cursor = page?.next_cursor && page.next_cursor !== asked ? page.next_cursor : null;
                loaded = true;
                failed = false;
            } catch (_) {
                failed = true;
            } finally {
                loading = false;
                render();
            }
        }
        screen.addEventListener("click", async (event) => {
            if (event.target.closest("[data-fy-close]")) return closeScreen();
            if (event.target.closest("[data-fy-blocks-retry]")) return void load();
            const button = event.target.closest("[data-fy-unblock]");
            if (!button) return;
            const block = blocks.find((item) => item.id === button.dataset.fyUnblock);
            if (!block) return;
            const ok = await confirmSheet({ title: BLOCKS_COPY.confirmTitle(block.shown_username), message: BLOCKS_COPY.confirmMessage, confirmLabel: BLOCKS_COPY.unblock, cancelLabel: COPY.cancel });
            if (!ok) return;
            button.disabled = true;
            try {
                await api.unblockIdentity(block.id);
                blocks = blocks.filter((item) => item.id !== block.id);
                render();
            } catch (_) {
                button.disabled = false;
            }
        });
        const closed = new Promise((resolve) => screen.addEventListener("close", resolve, { once: true }));
        document.body.append(screen);
        screen.showModal();
        void load();
        await closed;
        screen.remove();
    }
    return { open };
}
