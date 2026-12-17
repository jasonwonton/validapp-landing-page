const routeImports = {
    feed: () => import("./feed.js"),
    play: () => import("./play.js"),
    chats: () => import("./chats.js"),
    profile: () => import("./profile.js"),
};

const routeModules = new Map();

export function preloadRoute(name) {
    if (!routeImports[name]) return Promise.resolve(null);
    if (!routeModules.has(name)) {
        // A failed import (offline, a flaky first open) is forgotten, so the
        // next visit or reconnect fetches the route again.
        const loading = routeImports[name]();
        routeModules.set(name, loading);
        loading.catch(() => { if (routeModules.get(name) === loading) routeModules.delete(name); });
    }
    return routeModules.get(name);
}

export async function activateRoute(name, context) {
    const route = await preloadRoute(name);
    if (!route || context.isCurrent?.() === false) return;
    return route.activate(context);
}
