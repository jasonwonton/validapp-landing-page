// Localhost demo (?demo=1) fixtures for the one-time Ask Me prompt
// (app/asks/prompt.js): the same paths as the server, answered from DemoAPI's
// own link and access (`api.askLink`, `api.askAccess`), so the prompt and the
// Ask Me settings card share one state.
//
// URL params:
//   ?askprompt=due      the demo account signed up yesterday (else today: never due)
//   ?askprompt=off      as due, with the link off (a Story tap turns it on)
//   ?askprompt=fail     as off, and turning the link on fails (500)
//   ?askprompt=slow     as due, and the link read waits for window.__askPromptRelease()
//   ?askrestriction=timeout|ban  DemoAPI's restricted access (Story buttons stay off)
// Every call is logged to window.__askPromptRequests ("GET /users/…").

import { demoError } from "../feature-request.js";

const DAY = 86_400_000;

/** The demo account's sign-up time: yesterday with ?askprompt=, else now. */
export function accountCreatedAt() {
    const mode = new URLSearchParams(location.search).get("askprompt");
    return new Date(Date.now() - (mode ? DAY : 0)).toISOString();
}

export function createDemo(api) {
    const mode = new URLSearchParams(location.search).get("askprompt");
    if ((mode === "off" || mode === "fail") && api.askLink) api.askLink.is_active = false;
    return {
        async request(path, options = {}) {
            const method = (options.method || "GET").toUpperCase();
            (globalThis.__askPromptRequests ||= []).push(`${method} ${path}`);
            const parts = new URL(path, "https://demo.invalid").pathname.split("/").filter(Boolean);
            if (parts[0] !== "users" || parts[1] !== String(api.user?.id)) throw demoError(403, "Cannot access resources for another user.");
            const route = parts.slice(2).join("/");
            if (route === "ask-link" && method === "GET") {
                if (mode === "slow") await new Promise((resolve) => { globalThis.__askPromptRelease = resolve; });
                return api.getAskLink(api.user.id);
            }
            if (route === "ask-link" && method === "PATCH") {
                if (mode === "fail") throw demoError(500, "Something went wrong. Please try again.");
                return api.setAskLinkActive(api.user.id, JSON.parse(options.body || "{}").is_active === true);
            }
            if (route === "ask-sender-access" && method === "GET") return api.getAnonymousAskAccess(api.user.id);
            throw demoError(404, "Not found");
        },
    };
}
