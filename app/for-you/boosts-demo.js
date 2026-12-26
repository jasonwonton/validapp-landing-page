// Localhost demo only: boosts of the viewer's own post (`?fysetup=mine&fyboost=`):
// pick, saved, running, finished, soldout (the packs), or refused (it can't
// start); without it, the server's switch is off. `&fyaura=` is what aura buys:
// ready, short (not enough), used (this week) or sold_out; without it, aura
// boosts are off. Paying is made up: `window.__validBoostPayment` is what Stripe
// says of the page (paid unless a test says unpaid, or down).
export function createBoostsDemo({ params, error }) {
    const state = params.get("fyboost");
    const dayIn = (days) => new Date(Date.now() + days * 86_400_000).toLocaleDateString("en-CA");
    const offer = params.get("fyaura");
    const aura = {
        views: 100, price: 2000, state: offer, balance: offer === "short" ? 1240 : 3240, again_on: offer === "used" ? dayIn(5) : null,
    };
    const packs = [[400, "$4.69"], [1000, "$9.29"], [3000, "$22.99"]]
        .map(([views, web_price]) => ({ product_id: `boost.${views}`, views, web_price }));
    const inDays = (days) => new Date(Date.now() + days * 86_400_000).toISOString();
    const made = (over) => ({
        id: `b0000000-0000-4000-8000-00000000000${orders += 1}`, state: "running", views: 1000, delivered: 0, returned: 0, likes: 0,
        starts_at: inDays(0), ends_at: inDays(7), finished_at: null, ...over,
    });
    let orders = 0, ordered = null, opened = 0;
    let balance = state === "saved" ? 360 : 0;
    let latest = state === "running" ? made({ delivered: 640, likes: 19, ends_at: inDays(4) })
        : state === "finished" ? made({ state: "finished", delivered: 1000, likes: 31, finished_at: inDays(0) }) : null;
    const running = () => latest?.state === "running";
    const start = (views) => { latest = made({ views }); return { id: latest.id, state: "running" }; };

    /** The answer, or undefined when the call is about something else. */
    return function boosts(path, method, body) {
        const what = path.match(/^\/users\/[^/]+\/post-boosts(\/.*)?$/)?.[1] ?? (path.endsWith("/post-boosts") ? "" : null);
        if (what === null) return undefined;
        if (navigator.onLine === false) throw error(0, null, "");
        if (what === "/options") {
            if (!state) return { available: false, reason: "Boosts aren't available right now.", latest: null, balance: 0, packs: [], aura: null };
            const soldOut = state === "soldout";
            return structuredClone({
                available: !running() && !soldOut, reason: soldOut ? "Boosts are sold out right now. Try again tomorrow." : null,
                latest, balance, packs: soldOut ? [] : packs, aura: offer && !running() ? aura : null,
            });
        }
        if (method !== "POST") throw error(404);
        if (what === "/web-purchase") {
            const payment = window.__validBoostPayment || "paid";
            if (payment === "down") throw error(502);
            if (payment !== "paid") return { id: null, state: "unpaid" };
            const views = ordered || 1000;
            ordered = null;
            return running() ? { id: latest.id, state: "running" } : start(views);
        }
        if (what.endsWith("/stop")) {
            Object.assign(latest, { state: "finished", returned: latest.views - latest.delivered, finished_at: inDays(0) });
            balance += latest.returned;
            return { boosts: [latest], balance };
        }
        if (state === "refused") throw error(409, null, "Boosts aren't available right now.");
        if (running()) throw error(409, null, "This post already has a boost.");
        if (body.pay === "aura") {
            if (body.aura !== aura.price) throw error(409, null, "The price changed. Try again.");
            Object.assign(aura, { balance: aura.balance - aura.price, state: "used", again_on: dayIn(7) });
            return start(aura.views);
        }
        if (body.pay === "balance") {
            const views = balance;
            balance = 0;
            return start(views);
        }
        ordered = body.views;
        opened += 1;
        return { id: null, state: "created", checkout_url: `https://checkout.stripe.com/demo/${opened}`, checkout_session_id: `cs_test_demo${opened}` };
    };
}
