// The parent's own requests. Separate from ValidAPI on purpose: no cookie
// (credentials: "omit"), no Authorization header, no diagnostics report, and
// the parent capability only as X-Parent-Access-Token. Answers are never
// kept: `no-store`, and the service worker leaves /api/ to the network.
//
// Server: six7 app/api/parent_approval.py and app/api/for_you_chats.py.

import { APIError } from "../api.js";
import { fetchSessionRequest } from "../session-recovery.js";
import { errorText, isSessionOver } from "./model.js";

/** An answer that came back after its session ended: never shown, never an error to read out. */
export const isStale = (error) => error?.staleParentSession === true;
const stale = () => Object.assign(new Error("The parent session changed"), { staleParentSession: true });

/**
 * @param {object} options
 * @param {{ baseURL?: string }} options.api ValidAPI (its base URL only), or DemoAPI on the localhost demo
 * @param {ReturnType<import("./session.js").createParentSession>} options.session
 * @param {() => void} [options.onSessionOver] the server says this session has ended
 */
export function createParentClient({ api, session, onSessionOver = () => null }) {
    const demo = typeof api.demoLogin === "function" ? import("./demo.js").then((module) => module.createParentDemo()) : null;

    function headers(token, body) {
        const version = document.querySelector('meta[name="valid-app-version"]')?.content || "";
        return {
            Accept: "application/json",
            ...(body ? { "Content-Type": "application/json" } : {}),
            ...(/^web-v\d{1,6}$/.test(version) ? { "X-Client-Version": version } : {}),
            ...(token ? { "X-Parent-Access-Token": token } : {}),
        };
    }

    function failure(status, detail) {
        const error = new APIError("", status, detail);
        error.message = errorText(error, "Unable to complete this request. Please try again.");
        return error;
    }

    async function send(path, { method = "GET", body = null, token = null } = {}) {
        if (demo) return (await demo).request(path, { method, body, token });
        const init = { method, headers: headers(token, body), credentials: "omit", referrerPolicy: "no-referrer", ...(body ? { body: JSON.stringify(body) } : {}) };
        let answer;
        try {
            answer = await fetchSessionRequest(`${api.baseURL}${path}`, init, { retry: method === "GET" });
        } catch (error) {
            throw failure(["AbortError", "TimeoutError"].includes(error?.name) ? 408 : 0, null);
        }
        if (!answer.response.ok) throw failure(answer.response.status, answer.payload?.detail ?? null);
        return answer.payload;
    }

    /** A request in the current parent session. Rejects as stale once that session has ended. */
    async function inSession(run) {
        const { token, revision } = session;
        if (!token) throw stale();
        try {
            const answer = await run(token);
            if (session.revision !== revision) throw stale();
            return answer;
        } catch (error) {
            if (session.revision !== revision) throw stale();
            if (isSessionOver(error)) {
                onSessionOver();
                throw stale();
            }
            throw error;
        }
    }

    const child = (id) => `/parent-access/children/${encodeURIComponent(id)}`;
    const get = (path) => inSession((token) => send(path, { token }));
    const write = (method, path, body = null) => inSession((token) => send(path, { method, body, token }));
    const page = (path, query) => {
        const text = new URLSearchParams(Object.entries(query).filter(([, value]) => value != null)).toString();
        return get(text ? `${path}?${text}` : path);
    };

    return {
        // Before a session.
        policy: () => send("/parent-approvals/policy"),
        config: () => (demo ? api.getConfig() : send("/config")),
        requestCode: (phone, turnstileToken = null) => send("/parent-access/request", { method: "POST", body: { phone_number: phone, ...(turnstileToken ? { turnstile_token: turnstileToken } : {}) } }),
        confirmCode: (phone, code) => send("/parent-access/confirm", { method: "POST", body: { phone_number: phone, code } }),
        /** Ends a token on the server, whatever this tab does next. */
        revoke: (token) => send("/parent-access/logout", { method: "POST", token }).catch(() => null),

        children: () => get("/parent-access/children"),
        feed: (id, { scope, beforeTs = null, beforeId = null }) => page(`${child(id)}/feed`, { scope, before_ts: beforeTs, before_id: beforeId }),
        chats: (id) => get(`${child(id)}/chats`),
        messages: (id, chatId, before = null) => page(`${child(id)}/chats/${encodeURIComponent(chatId)}/messages`, { before }),
        forYouChats: (id) => get(`${child(id)}/for-you-chats`),
        forYouMessages: (id, chatId, before = null) => page(`${child(id)}/for-you-chats/${encodeURIComponent(chatId)}/messages`, { before }),
        profile: (id) => get(`${child(id)}/profile`),
        posts: (id, cursor = null) => page(`${child(id)}/posts`, { cursor }),
        forYouProfiles: (id) => get(`${child(id)}/for-you-profiles`),
        forYouPosts: (id, identityId, cursor = null) => page(`${child(id)}/for-you-profiles/${encodeURIComponent(identityId)}/posts`, { cursor }),
        report: (id, { kind, itemId, reason, note }) => write("POST", `${child(id)}/reports`, { kind, item_id: String(itemId), reason, ...(note ? { note } : {}) }),
        saveSetting: (id, path, body) => write("PUT", `${child(id)}/${path}`, body),
        answerUnlink: (id, approve) => write("POST", `${child(id)}/unlink`, { approve }),
        unlink: (id) => write("DELETE", `${child(id)}/link`),
        withdraw: (id, requestDeletion) => write("POST", `${child(id)}/withdraw`, { request_deletion: requestDeletion }),

        /** A For You profile's photo as bytes; null when it has none. */
        avatar: (id, identityId) => inSession(async (token) => {
            const path = `${child(id)}/for-you-profiles/${encodeURIComponent(identityId)}/avatar`;
            if (demo) return (await demo).avatar(path, { token });
            const response = await fetch(`${api.baseURL}${path}`, { headers: headers(token), credentials: "omit", cache: "no-store", redirect: "error", referrerPolicy: "no-referrer" });
            if (response.status === 404) return null;
            if (!response.ok) throw failure(response.status, null);
            return response.blob();
        }),

        /**
         * A post's file whose link needs its media key as a header (For You
         * profiles). Read here, into memory: the key and the bytes are never
         * handed to the service worker, which keeps keys across restarts.
         */
        keyedMedia: (url, requestHeaders) => inSession(async () => {
            const key = Object.fromEntries(Object.entries(requestHeaders).filter(([name]) => /^x-valid-media-key$/i.test(name)));
            const response = await fetch(url, { headers: key, mode: "cors", credentials: "omit", cache: "no-store", referrerPolicy: "no-referrer" });
            // The media edge's refusal says nothing about the parent's session.
            if (!response.ok) throw new Error("media");
            return response.blob();
        }),
    };
}
