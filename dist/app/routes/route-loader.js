const routes = new Map(Object.entries({
    feed: () => import("./feed.js"),
    play: () => import("./play.js"),
    chats: () => import("./chats.js"),
    profile: () => import("./profile.js"),
}));
let attempt = 0;

// Browsers remember a failed module URL for this document. A new fragment
// retries the exact same HTTP resource, including its offline cache entry.
function retryRoute(name) {
    const file = document.documentElement.getAttribute("data-route-" + name);
    const path = file && /^chunk-[A-Z0-9]+\.js$/.test(file) ? file : name + ".js";
    const target = "./" + path + "#" + ++attempt;
    return import(target);
}

export function preloadRoute(name) {
    const load = routes.get(name);
    if (!load) return Promise.resolve(null);
    if (typeof load !== "function") return load;
    // A preload, a tap and a reconnect all share one import and one view.
    const pending = load();
    routes.set(name, pending);
    pending.catch(() => routes.set(name, () => retryRoute(name)));
    return pending;
}

export async function activateRoute(name, context) {
    const route = await preloadRoute(name);
    if (!route || context.isCurrent?.() === false) return;
    return route.activate(context);
}
