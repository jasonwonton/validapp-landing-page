// Boosting the viewer's own For You post (six7 ios ForYouBoost.swift): the
// button over it, what its sheet shows (boost-sheet.js), and paying on
// Stripe's page. Loaded only on the viewer's own posts. The server decides
// what is on sale and starts a boost once Stripe says it was paid, whether or
// not anybody comes back here: asking it again only saves the wait.

import { showToast } from "../toast.js";
import { uiIcon } from "../ui-icons-more.js";
import { userMessage } from "../user-message.js";

// Opened at the tap and replaced by Stripe's page, as God Mode's (app.js).
const WAIT_PAGE = "./opening-payment.html";
const ASK_FOR_MS = 15 * 60_000;
const REFRESH_MS = 15_000;
// The most saved views one boost can use.
const MOST_SAVED = 3000;
const FAILED = "That didn't work. Please try again.";
const SOON = "Your payment went through. Your boost will start soon.";
const NOT_LOADED = "Couldn't load boosts. Try again.";

// Paused (by the team) is still the buyer's running boost.
const LIVE = ["running", "paused"];

const boosts = new Map(); // by post id, for the account signed in now
let session = 0;
addEventListener("valid:signed-out", () => { session += 1; boosts.clear(); });

/** What Stripe's page returned with, taken out of the address: the page if it was paid, else the size picked. */
function returnedTo(postId) {
    const params = new URLSearchParams(location.search);
    if (params.get("boost") !== postId) return null;
    const paid = params.get("boost_paid");
    const views = Number(params.get("boost_views"));
    for (const name of ["boost", "boost_paid", "boost_views"]) params.delete(name);
    history.replaceState(history.state, "", `${location.pathname}${params.size ? `?${params}` : ""}${location.hash}`);
    return { paid: /^cs_\w{1,250}$/.test(paid) ? paid : null, views };
}

let styles = null;
function ensureStylesheet() {
    return (styles ||= new Promise((resolve, reject) => {
        const link = document.createElement("link");
        link.rel = "stylesheet";
        link.href = new URL("./boosts.css", import.meta.url).href;
        link.addEventListener("load", resolve, { once: true });
        link.addEventListener("error", () => { styles = null; link.remove(); reject(new Error("boosts.css")); }, { once: true });
        document.head.append(link);
    }));
}

/** One own post's boost. `view()` is all the button and the sheet need to know. */
function createBoost({ api, post }) {
    const sameSession = api.shareSession(api.account()), started = session;
    const mine = () => started === session && sameSession();
    const base = `/users/${encodeURIComponent(api.account())}/post-boosts`;
    const send = (path, body) => api.request(`${base}${path}`, { method: "POST", body });
    let options = null, readAt = 0, reads = 0;
    let choice = null, wanted = null, message = "";
    let working = false, checking = false, stopping = false, again = false;
    // Stripe's page they went to, until it is known to be paid; and `soon`:
    // it was, and the boost it bought hasn't shown yet.
    let paying = null, askUntil = 0, returned = false, soon = false;

    function view() {
        const latest = options?.latest;
        // A refunded boost has no result to show.
        const last = latest && latest.state !== "refunded" ? latest : null;
        const live = last !== null && LIVE.includes(last.state);
        const available = options?.available === true;
        const saved = available ? Math.min(Math.max(options.balance, 0), MOST_SAVED) : 0;
        const packs = available ? options.packs.filter((pack) => pack.web_price) : [];
        // Views for aura, while the server offers them (also when only the packs are sold out):
        // { views, price, balance, state, again_on }.
        const aura = options?.aura || null;
        const forAura = aura?.state === "ready";
        const canBoost = saved > 0 || packs.length > 0 || forAura;
        const screen = soon ? "soon" : !options ? "loading" : live ? (stopping ? "stop" : "running") : last && !again ? "finished" : "pick";
        return {
            screen, last, live, saved, packs, aura, forAura, canBoost, working, choice,
            offered: last !== null || canBoost,
            pack: packs.find((pack) => pack.product_id === choice) || null,
            message: soon ? SOON : message || (screen === "pick" && !canBoost && (options.reason || "Couldn't load prices. Try again.")) || "",
        };
    }

    /** The size they left with, else saved views first, then the middle pack. */
    function chooseFirst() {
        const { saved, packs, pack, forAura } = view();
        const left = wanted && packs.find((item) => item.views === wanted);
        wanted = null;
        if (left) choice = left.product_id;
        else if (!pack && !(choice === "saved" && saved) && !(choice === "aura" && forAura)) {
            choice = saved ? "saved" : packs[Math.floor(packs.length / 2)]?.product_id || (forAura ? "aura" : null);
        }
    }

    /** Keeps what is shown when the read fails. */
    async function refresh() {
        const read = ++reads;
        const fresh = await api.request(`${base}/options?post_id=${encodeURIComponent(post.id)}`).catch(() => null);
        if (!fresh || read !== reads || !mine()) return;
        // A new boost: its own result, not the packs.
        if (fresh.latest?.id !== options?.latest?.id) {
            again = false;
            if (fresh.latest && LIVE.includes(fresh.latest.state)) paying = null;
        }
        options = fresh;
        readAt = Date.now();
        if (!paying) soon = false;
        chooseFirst();
        boost.changed();
    }

    /** Whether the page they went to was paid. True once: the boost is next. */
    async function settle() {
        const asked = paying;
        if (!asked) return false;
        try {
            const order = await send("/web-purchase", { checkout_session_id: asked });
            if (paying !== asked) return false;
            if (order.state === "unpaid") { soon = returned = false; return false; }
        } catch (error) {
            if (paying !== asked) return false;
            // Refused for good (a refunded payment): nothing to wait for.
            if ([400, 404, 409, 422].includes(error.status)) {
                paying = null;
                return true;
            }
            soon = returned;
            return false;
        }
        paying = null;
        returned = false;
        return (soon = true);
    }

    async function work(action) {
        if (working) return;
        working = true;
        message = "";
        boost.changed();
        try {
            await action();
            stopping = false;
        } catch (error) {
            if (mine()) message = userMessage(error, FAILED);
        }
        if (mine()) await refresh();
        working = false;
        boost.changed();
    }

    const boost = {
        post, mine, view, refresh,
        /** Set by the sheet while it is open. */
        changed: () => null,
        get stale() { return Date.now() - readAt > REFRESH_MS; },

        /** Back from Stripe's page in this tab. */
        cameBack({ paid, views }) {
            wanted = views || null;
            if (!paid) return;
            paying = paid;
            returned = true;
            askUntil = Date.now() + ASK_FOR_MS;
        },

        /** The sheet opened: a fresh start. */
        async opened() {
            message = "";
            stopping = again = false;
            checking = true;
            boost.changed();
            await settle();
            boost.changed();
            await refresh();
            if (!options) message = NOT_LOADED;
            checking = false;
            boost.changed();
        },

        /** While the sheet is open: the payment, then the views coming in. `back`: they just returned to this tab. */
        async check(back = false) {
            if (working || checking || document.hidden || !mine()) return;
            checking = true;
            const paid = (back || Date.now() < askUntil) && await settle();
            if (paid || !options || ((soon || view().live) && boost.stale)) await refresh();
            if (options && message === NOT_LOADED) message = "";
            boost.changed();
            checking = false;
        },

        choose(id) {
            if (working) return;
            choice = id;
            boost.changed();
        },
        boostAgain() {
            message = "";
            again = true;
            boost.changed();
        },
        askToStop(asks) {
            if (working) return;
            message = "";
            stopping = asks;
            boost.changed();
        },
        stop() {
            const { last } = view();
            return work(() => send(`/${encodeURIComponent(last.id)}/stop`));
        },

        /** Buys the chosen pack on Stripe's page, or spends the saved views or the aura. */
        async start() {
            const { pack, aura } = view();
            if (working || !choice) return;
            // The price they were shown goes along: another one is refused, never taken.
            const pay = pack ? { pay: "stripe", views: pack.views } : choice === "aura" ? { pay: "aura", aura: aura.price } : { pay: "balance" };
            const tab = pack && navigator.onLine !== false ? window.open(WAIT_PAGE, "_blank") : null;
            await work(async () => {
                let order;
                try {
                    order = await send("", { post_id: post.id, from_web: true, ...pay });
                    if (!mine() || (order.checkout_url && new URL(order.checkout_url).protocol !== "https:")) throw new Error("checkout");
                } catch (error) {
                    tab?.close();
                    throw error;
                }
                if (pay.pay === "aura") dispatchEvent(new Event("valid:aura-spent"));
                // Started: from saved views or aura, or by a page they had paid already.
                if (!order.checkout_url) return tab?.close();
                paying = order.checkout_session_id;
                returned = false;
                askUntil = Date.now() + ASK_FOR_MS;
                if (!tab) location.assign(order.checkout_url);
                else if (!tab.closed) tab.location.replace(order.checkout_url);
            });
        },
    };
    return boost;
}

/** Above the creator's name, while the server says the post can be boosted or has been. */
function drawButton(boost, page, open) {
    const info = page?.querySelector(".fy-info");
    const drawn = info?.querySelector("[data-fy-boost]");
    if (!boost.view().offered) return void drawn?.remove();
    if (!info || drawn) return;
    const button = document.createElement("button");
    button.type = "button";
    button.className = "fy-boost";
    button.dataset.fyBoost = "";
    button.setAttribute("aria-haspopup", "dialog");
    button.innerHTML = `<span>${uiIcon("send", "fy-icon")}Boost</span>`;
    button.addEventListener("click", open);
    const name = info.querySelector(".fy-owner-row");
    if (name) name.before(button);
    else info.prepend(button);
}

/**
 * Asks once the owner's post is on screen (ForYouBoostButton), and opens the
 * sheet by itself for somebody coming back from Stripe's page.
 * @param {() => HTMLElement|null} page the post's page, if it is drawn
 * @param {(open: () => Promise) => Promise} withSheet the player's own count of open sheets
 * @param {() => boolean} active the post is still the one on screen
 */
export async function showBoost({ api, post, page, withSheet, active }) {
    // Stripe's page returns to the post on its own (post-route.js), which can also be in the feed under it.
    const back = page()?.closest(".fy-post-route") ? returnedTo(post.id) : null;
    let boost = boosts.get(post.id);
    if (!boost?.mine()) boosts.set(post.id, (boost = createBoost({ api, post })));
    let opening = false;
    const draw = () => drawButton(boost, page(), open);
    const open = async () => {
        if (opening) return;
        opening = true;
        try {
            await withSheet(async () => {
                const sheet = await import("./boost-sheet.js").catch(() => null);
                if (!active() || !boost.mine()) return;
                if (sheet) await sheet.boostSheet(boost);
                else showToast(NOT_LOADED);
            });
        } finally { opening = false; }
        draw();
    };
    await ensureStylesheet();
    if (back) {
        boost.cameBack(back);
        return void open();
    }
    draw();
    if (boost.stale) await boost.refresh();
    draw();
}
