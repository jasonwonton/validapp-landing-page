// "Your school on For You" in place of the lock after a round
// (iOS PlayEndCard.swift, PlayEndCardView.swift). It draws posts For You has
// already loaded in this tab: a page asked for by a browser counts as opening
// For You on the server, so the card never asks for one itself.

import { roundKey } from "./midround-invite.js";
import { ensurePlayExtrasStylesheet } from "./stylesheet.js";

const DAY_MS = 24 * 3_600_000;
const escapeAttribute = (value) => String(value ?? "").replace(/[&"<>]/g, (character) => `&#${character.charCodeAt(0)};`);

/** At three "Not now"s since the last Watch, once a day. */
export function maySnooze({ dismissals = 0, shownAt = 0 } = {}, now = Date.now()) {
    return dismissals >= 3 && now - shownAt < DAY_MS;
}

/**
 * @param {object} context
 * @param {() => string|null} context.getUserId
 * @param {() => Promise<object|null>} context.forYou createForYou's API, or null while For You is off
 * @param {(postId: string) => void} context.watch
 * @param {() => void} context.redraw the card came late, left or ran out
 */
export function createEndCard({ getUserId, forYou, watch, redraw }) {
    ensurePlayExtrasStylesheet();
    let round = null, completed = false, page = null, generation = 0, timer = null, shown = false;
    const storageKey = (owner) => `valid:play:end-card:${owner}`;
    const read = (owner) => { try { return JSON.parse(localStorage.getItem(storageKey(owner))) || {}; } catch (_) { return {}; } };
    const write = (owner, change) => { try { localStorage.setItem(storageKey(owner), JSON.stringify({ ...read(owner), ...change })); } catch (_) { /* no memory of it */ } };

    function clear() {
        generation += 1;
        clearTimeout(timer);
        round = page = null;
        completed = shown = false;
    }
    const ready = () => Boolean(completed && page && page.owner === getUserId() && page.until > Date.now() && page.valid());

    /** During the aura reward: may it show, and are there three posts? */
    async function prepare(questions) {
        const key = roundKey(questions);
        const owner = getUserId();
        if (!owner || round === key) return;
        clear();
        round = key;
        const memory = read(owner);
        if (memory.round === key || maySnooze(memory)) return;
        const token = generation;
        const answer = await forYou().then((screen) => screen?.playCard()).catch(() => null);
        if (token !== generation || getUserId() !== owner || answer?.previews?.length !== 3) return;
        page = { ...answer, owner };
        timer = setTimeout(() => { const drawn = ready() || completed; clear(); if (drawn) redraw(); }, Math.min(2 ** 31 - 1, Math.max(0, page.until - Date.now())));
        if (completed) redraw();
    }

    function open(id) {
        if (!ready()) { clear(); return redraw(); }
        write(page.owner, { dismissals: 0 });
        clear();
        watch(id);
    }

    document.addEventListener("visibilitychange", () => {
        if (!document.hidden || !page || !completed) return;
        clear();
        redraw();
    });

    return {
        prepare,
        /** The invite step is over and the lock starts. */
        finish() { completed = true; },
        ready,
        clear,
        /** Draws the card into `host`; false (and untouched) when there is none. */
        mount(host) {
            if (!host || !ready()) return false;
            if (!shown) {
                shown = true;
                write(page.owner, { round, shownAt: Date.now() });
            }
            host.classList.add("play-end-card");
            host.innerHTML = `<h4>Your school on For You</h4>
                <div class="play-end-tiles">${page.previews.map((post, index) => `<button type="button" data-play-end-post="${escapeAttribute(post.id)}" aria-label="Watch preview ${index + 1}"><img src="${escapeAttribute(post.image)}" decoding="async" alt=""></button>`).join("")}</div>
                <button class="play-end-watch" type="button" data-play-end-post="${escapeAttribute(page.previews[0].id)}">Watch</button>
                <button class="play-end-dismiss" type="button" data-play-end-dismiss>Not now</button>`;
            for (const image of host.querySelectorAll("img")) image.addEventListener("error", () => image.remove(), { once: true });
            host.onclick = (event) => {
                const post = event.target.closest("[data-play-end-post]");
                if (post) return open(post.dataset.playEndPost);
                if (!event.target.closest("[data-play-end-dismiss]")) return;
                if (page) write(page.owner, { dismissals: Math.min(3, (read(page.owner).dismissals || 0) + 1) });
                clear();
                redraw();
            };
            return true;
        },
    };
}
