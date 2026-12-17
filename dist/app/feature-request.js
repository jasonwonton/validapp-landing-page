// How an on-demand feature module (friends/, activity/, asks/…) talks to the
// server: always by path, so the localhost demo and production run one code
// path and a feature never adds methods to api.js or demo-api.js.
//
// Production: ValidAPI.request (cookie session, JSON, APIError with .status,
// .detail and .retryAfterSeconds; 204 answers null). Localhost demo
// (?demo=1): the feature's own fixture router, loaded on demand, which
// answers the same paths with the server's shapes and throws errors shaped
// like APIError ({ status, detail }).

/**
 * @param {object} options
 * @param {() => object} options.getAPI ValidAPI, or DemoAPI on the localhost demo
 * @param {boolean} options.demoMode
 * @param {() => Promise<{ createDemo: (api: object) => { request: Function } }>} options.loadDemo
 *   the feature's demo.js, imported only on the localhost demo
 * @returns {(path: string, options?: { method?: string, body?: string, signal?: AbortSignal }) => Promise<any>}
 */
export function createFeatureRequest({ getAPI, demoMode, loadDemo }) {
    let demo = null;
    return async function request(path, options = {}) {
        const api = getAPI();
        if (!demoMode) return api.request(path, options);
        demo ||= loadDemo().then((module) => module.createDemo(api));
        return (await demo).request(path, options);
    };
}

/** An error shaped like APIError, for demo fixture routers. */
export function demoError(status, detail, { retryAfterSeconds = null } = {}) {
    const message = typeof detail === "string" ? detail : detail?.message || "Request failed.";
    return Object.assign(new Error(message), { name: "APIError", status, detail, retryAfterSeconds });
}
