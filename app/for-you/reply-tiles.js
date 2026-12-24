// Video replies in a grid (a profile, a tag, a sound, search, watch history).
// A tile is black and silent once its minute is over (reply-access.js); the ones
// on screen are asked for again, ten at a time, and drawn from the answer
// (six7 ios ForYouReplyAccessView, ForYouReplyTileRenewals).

import { readCards } from "./api.js";
import { isWebOff, needsMediaKey } from "./contract.js";
import { announce, isCovered, keepAsking, needsAccess, onReplyAccess, renewReply } from "./reply-access.js";

/**
 * @param {object} options
 * @param {HTMLElement} options.screen the screen that scrolls the grid
 * @param {() => Array<[HTMLElement, object]>} options.tiles each tile drawn now, and its post
 * @param {(post: object, tile: HTMLElement) => string} options.draw the tile's own markup
 * @returns {{ sync: () => void, stop: () => void }} `sync` after every render
 */
export function replyTiles({ screen, tiles, draw, api, mediaKeys, hooks }) {
    const life = new AbortController();
    const { signal } = life;
    const near = new IntersectionObserver(() => void askAgain(), { root: screen });

    // A screen opened over this one comes after it in the page.
    const onTop = () => !screen.classList.contains("hidden") && ![...document.querySelectorAll(".detail-screen:not(.hidden)")]
        .some((other) => screen.compareDocumentPosition(other) & Node.DOCUMENT_POSITION_FOLLOWING);
    const inView = (tile) => {
        const { top, bottom, height } = tile.getBoundingClientRect();
        return height > 0 && bottom > 0 && top < innerHeight;
    };
    const askAgain = keepAsking({
        signal,
        wanted: () => (document.hidden || !onTop() ? []
            : tiles().filter(([tile, post]) => isCovered(post) && inView(tile)).map(([, post]) => post)),
        async ask(posts) {
            const sameSession = api.shareSession(api.account());
            const live = () => sameSession() && !signal.aborted;
            try {
                const cards = await readCards(api, posts, signal);
                for (const card of cards.values()) if (needsMediaKey(card)) mediaKeys.hand(card);
                await mediaKeys.ready();
                if (!live()) return;
                for (const post of posts) {
                    const card = cards.get(post.id);
                    if (card) renewReply(post, card);
                    else hooks.removePost(post.id);
                }
                announce();
            } catch (error) {
                if (live() && isWebOff(error)) hooks.turnOff();
            }
        },
    });

    function sync(fresh) {
        for (const [tile, post] of tiles()) {
            if (!post || !needsAccess(post)) continue;
            const covered = isCovered(post);
            if (covered === tile.disabled) continue;
            tile.disabled = covered;
            if (covered) {
                tile.replaceChildren();
                tile.removeAttribute("aria-label");
                tile.setAttribute("aria-hidden", "true");
                near.observe(tile);
            } else {
                near.unobserve(tile);
                const template = document.createElement("template");
                template.innerHTML = draw(post, tile).trim();
                const built = template.content.firstElementChild;
                tile.removeAttribute("aria-hidden");
                tile.setAttribute("aria-label", built.getAttribute("aria-label"));
                tile.replaceChildren(...built.childNodes);
            }
        }
        void askAgain(fresh);
    }
    onReplyAccess(sync, { signal });
    return { sync, stop() { life.abort(); near.disconnect(); } };
}
