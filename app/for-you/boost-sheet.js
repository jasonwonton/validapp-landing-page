// Boosting your own post (six7 ios ForYouBoostSheet.swift): one sheet that
// sells the boost, shows it running, stops it and shows how it did. The words
// and their order are the iPhone's; the payment here is Stripe's.

import { isVideoPost } from "./model.js";
import { openSheet } from "./sheets.js";
import { esc } from "./view.js";

const CHECK_MS = 4000;
const RUNS = "Runs up to 7 days, with a “Boosted” label.";
const count = (value) => Number(value || 0).toLocaleString("en-US");
const day = (date) => new Date(date).toLocaleDateString("en-US", { month: "short", day: "numeric" });

const line = (text) => `<p class="fy-boost-line">${esc(text)}</p>`;
// Busy, not disabled: a disabled button would lose the keyboard's place.
const busy = (working) => (working ? 'aria-busy="true" aria-disabled="true"' : "");
const main = (name, text, working) => `<button class="fy-boost-main" type="button" data-boost="${name}" ${busy(working)}><span>${esc(text)}</span></button>`;
const quiet = (name, text, working, className = "") => `<button class="fy-boost-quiet ${className}" type="button" data-boost="${name}" ${busy(working)}>${esc(text)}</button>`;

function option(id, name, price, { choice, working }, off = false) {
    return `<label class="fy-boost-option"><input type="radio" name="fy-boost" value="${esc(id)}" data-boost="${esc(id)}" data-haptic="selection" ${id === choice ? "checked" : ""} ${working || off ? "disabled" : ""}><span>${name}</span><span>${price}</span></label>`;
}

/** The views aura buys. When it can't buy them now, the row stays and says why. */
function auraOption(view) {
    const { views, price, balance, state, again_on: again } = view.aura;
    const note = {
        ready: () => `You have ${count(balance)} aura`,
        short: () => `You need ${count(price - balance)} more aura`,
        used: () => `Once a week. Back ${day(`${again}T12:00`)}.`,
        sold_out: () => "Sold out today. Try again tomorrow.",
    }[state];
    if (!note) return "";
    return option("aura", `${count(views)} views <small>${note()}</small>`,
        `<img src="../assets/app/aura.webp" alt="" width="22" height="22">${count(price)} aura`, view, !view.forAura);
}

function result(boost, caption, date, dateName) {
    return `<p class="fy-boost-count"><strong>${count(boost.delivered)}</strong> <span>${esc(caption)}</span></p>
        <progress class="fy-boost-bar" max="${Math.max(boost.views, 1)}" value="${Math.min(boost.delivered, boost.views)}" aria-hidden="true"></progress>
        <div class="fy-boost-tiles">
            <p><strong>${count(boost.likes)}</strong> <span>Likes from the boost</span></p>
            ${date ? `<p><strong>${day(date)}</strong> <span>${dateName}</span></p>` : ""}
        </div>`;
}

/** Each state: its title, then everything under it but the message. */
const SCREENS = {
    loading: ({ message }, { sell }) => [sell, message ? "" : `<span class="fy-spinner fy-spinner-dark fy-boost-wait" role="status" aria-label="Loading"></span>`],
    soon: (view, { sell }) => [sell, ""],
    pick(view, { sell }) {
        const { saved, packs, pack, aura, choice, working } = view;
        if (!view.canBoost) return [sell, ""];
        return [sell, `${line(saved ? `You have ${count(saved)} saved views.` : "Pick how many people see it on For You.")}
            <div class="fy-boost-options" role="radiogroup" aria-label="${sell}">
                ${saved ? option("saved", `${count(saved)} saved views`, "Already paid", view) : ""}
                ${aura ? auraOption(view) : ""}
                ${packs.map((item) => option(item.product_id, `${count(item.views)} views`, esc(item.web_price), view)).join("")}
            </div>
            ${main("start", pack ? `Boost for ${pack.web_price}` : choice === "aura" ? `Boost for ${count(aura.price)} aura` : `Use ${count(saved)} saved views`, working)}
            <p class="fy-boost-note">${pack ? `You’ll pay with Stripe. ${RUNS}` : RUNS}</p>`];
    },
    running({ last }) {
        return ["Your boost is running", `${result(last, `of ${count(last.views)} views`, last.ends_at, "Ends by")}
            ${last.views > last.delivered ? quiet("ask", "Stop boost") : ""}`];
    },
    stop({ last, working }) {
        const left = count(last.views - last.delivered);
        return ["Stop this boost?", `${line(`${left} views are left. We’ll save them for your next boost, and they never expire.`)}
            ${main("keep", "Keep going")}
            ${quiet("stop", `Stop and save ${left} views`, working, "is-destructive")}`];
    },
    finished({ last, canBoost }, { seen }) {
        return ["Boost finished", `${result(last, seen, last.finished_at, "Finished")}
            ${canBoost ? main("again", "Boost again") : ""}`];
    },
};

export function boostSheet(boost) {
    const video = isVideoPost(boost.post);
    const words = { sell: video ? "Boost this video" : "Boost this post", seen: video ? "people saw your video" : "people saw your post" };
    const open = new AbortController();
    return openSheet({
        className: "fy-boost-sheet",
        label: words.sell,
        html: `<div class="fy-sheet-body">
            <span class="fy-grabber" aria-hidden="true"></span>
            <div data-boost-screen></div>
            <p class="fy-boost-message" role="status"></p>
        </div>`,
        onReady({ dialog }) {
            const body = dialog.querySelector("[data-boost-screen]");
            const status = dialog.querySelector(".fy-boost-message");
            let drawn = "", shown = null;
            boost.changed = () => {
                const view = boost.view();
                const [title, rest] = SCREENS[view.screen](view, words);
                const markup = `<h2 tabindex="-1">${esc(title)}</h2>${rest}`;
                if (markup !== drawn) {
                    const held = body.contains(document.activeElement) ? document.activeElement.dataset.boost : null;
                    body.innerHTML = drawn = markup;
                    // The same screen keeps the button in focus; a new one is read from its title.
                    const same = shown === view.screen;
                    const kept = same && held && [...body.querySelectorAll("[data-boost]")].find((item) => item.dataset.boost === held);
                    if (kept) kept.focus({ preventScroll: true });
                    else if (held || (shown && !same)) body.querySelector("h2").focus({ preventScroll: true });
                    shown = view.screen;
                }
                if (status.textContent !== view.message) status.textContent = view.message;
            };
            const { signal } = open;
            body.addEventListener("change", (event) => boost.choose(event.target.value), { signal });
            body.addEventListener("click", (event) => {
                const button = event.target.closest("button[data-boost]");
                if (!button) return;
                ({
                    start: () => void boost.start(),
                    ask: () => boost.askToStop(true),
                    keep: () => boost.askToStop(false),
                    stop: () => void boost.stop(),
                    again: () => boost.boostAgain(),
                })[button.dataset.boost]();
            }, { signal });
            const timer = setInterval(() => void boost.check(), CHECK_MS);
            signal.addEventListener("abort", () => clearInterval(timer));
            for (const [target, type] of [[window, "focus"], [window, "pageshow"], [document, "visibilitychange"]]) {
                target.addEventListener(type, () => void boost.check(true), { signal });
            }
            boost.changed();
            void boost.opened();
        },
    }).finally(() => {
        open.abort();
        boost.changed = () => null;
    });
}
