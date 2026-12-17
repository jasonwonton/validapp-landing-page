// Localhost demo (?demo=1) fixtures for Ask a classmate (app/asks/classmates.js):
// the same paths as the server, with its shapes. People are DemoAPI's
// classmates; Ask Me is on for Maya, Noah, Ava and Eli (Eli is blocked), off
// for Sofia and Mateo. Friends: Maya (also a classmate), Theo (on, not a
// classmate) and Zoe (off).
//
// URL params:
//   ?askclassmates=locked     the roster is vote-locked (X-Classmates-* headers)
//   ?askclassmates=invite     locked for joined users (no Vote now)
//   ?askclassmates=error      the roster read fails (500)
//   ?askclassmates=blockfail  the block list read fails: nobody is offered
//   ?askclassmates=nofriends  the friends read fails (the section is left out)
//   ?asktarget=null|404|500   Noah's ask-target: null token, the old 404, or a failure
//   ?askcontext=gone|paused   the link's context: 404, or is_active false
//   ?asksend=fail|nocredit    the send: 400 with the server's words, or accepted with no aura
//   ?askrestriction=timeout|ban   DemoAPI's restricted access (the composer's notice)
// Every call is logged to window.__askClassmatesRequests ("GET /users/…"), and
// each POST body to window.__askClassmatesBodies, for tests/asks-classmates.spec.js.

import { demoError } from "../feature-request.js";

const ASK_ON = new Set(["classmate-1", "classmate-2", "classmate-3", "classmate-4"]);
const FRIENDS = [
    { user_id: "classmate-1", first_name: "Maya", last_name: "Chen", username: "maya_c", profile_picture_url: "../assets/app/anonymous.webp", ask_link_active: true },
    { user_id: "friend-theo", first_name: "Theo", last_name: "Grant", username: "theog", profile_picture_url: "../assets/app/rocket.webp", ask_link_active: true },
    { user_id: "friend-zoe", first_name: "Zoe", last_name: "Park", username: "zoep", profile_picture_url: "", ask_link_active: false },
];

export function createDemo(api) {
    const params = new URLSearchParams(location.search);
    const mode = params.get("askclassmates");
    const targetMode = params.get("asktarget");
    const contextMode = params.get("askcontext");
    const sendMode = params.get("asksend");
    const people = () => [...(api.classmates || []).map((entry) => ({ ...entry, ask_link_active: ASK_ON.has(String(entry.user_id)) })), ...FRIENDS];

    function classmatesResponse() {
        const headers = new Headers({ "X-Total-Classmates": String((api.classmates || []).length) });
        if (mode === "locked") {
            headers.set("X-Classmates-Unlocked", "false");
            headers.set("X-Classmates-Lock-Reasons", "votes");
            headers.set("X-Classmates-Votes-Cast", "2");
            headers.set("X-Classmates-Required-Votes", "5");
        } else if (mode === "invite") {
            headers.set("X-Classmates-Unlocked", "false");
            headers.set("X-Classmates-Lock-Reasons", "joined_users");
            headers.set("X-Classmates-Joined-Users", "3");
            headers.set("X-Classmates-Required-Joined-Users", "8");
        } else {
            headers.set("X-Classmates-Unlocked", "true");
        }
        const locked = mode === "locked" || mode === "invite";
        const classmates = (api.classmates || []).map((entry) => ({ ...entry, ask_link_active: ASK_ON.has(String(entry.user_id)) }));
        return { data: locked ? [] : structuredClone(classmates), headers };
    }

    return {
        async request(path, options = {}) {
            const method = (options.method || "GET").toUpperCase();
            (globalThis.__askClassmatesRequests ||= []).push(`${method} ${path}`);
            if (options.body) (globalThis.__askClassmatesBodies ||= []).push(JSON.parse(options.body));
            const url = new URL(path, "https://demo.invalid");
            const parts = url.pathname.split("/").filter(Boolean).map(decodeURIComponent);
            const me = String(api.user?.id);
            if (parts[0] === "a") {
                const username = String(parts[1] || "").replace(/^demo-/, "");
                const entry = people().find((candidate) => candidate.username === username);
                if (!entry || contextMode === "gone") throw demoError(404, "This ask link is unavailable");
                if (method === "GET" && parts[2] === "context") {
                    return {
                        recipient_display_name: entry.first_name, recipient_username: entry.username,
                        recipient_profile_picture_url: entry.profile_picture_url || "", is_active: contextMode !== "paused",
                        max_length: 500, privacy_notice: "",
                    };
                }
                if (method === "POST" && parts.length === 2) {
                    if (sendMode === "fail") throw demoError(400, "Remove contact information before sending.");
                    if (["timed_out", "banned"].includes(api.askAccess?.status)) throw demoError(403, api.askAccess.message);
                    return { accepted: true, message: "Your message was sent.", aura_points_earned: sendMode === "nocredit" ? 0 : 5 };
                }
            }
            if (parts[0] !== "users") throw demoError(404, "Not found");
            const route = parts.slice(2).join("/");
            if (parts[1] !== me) {
                if (method !== "GET" || route !== "ask-target") throw demoError(403, "Cannot access resources for another user.");
                if (parts[1] === "classmate-2" && targetMode === "null") return { public_token: null };
                if (parts[1] === "classmate-2" && targetMode === "404") throw demoError(404, "This ask link is unavailable");
                if (parts[1] === "classmate-2" && targetMode === "500") throw demoError(500, "Something went wrong. Please try again.");
                const entry = people().find((candidate) => String(candidate.user_id) === parts[1]);
                return { public_token: entry?.ask_link_active ? `demo-${entry.username}` : null };
            }
            if (route === "classmates") {
                if (mode === "error") throw demoError(500, "Couldn't load classmates right now.");
                return classmatesResponse();
            }
            if (route === "friends") {
                if (mode === "nofriends") throw demoError(500, "Something went wrong. Please try again.");
                return { friends: structuredClone(FRIENDS), total: FRIENDS.length, next_cursor: null };
            }
            if (route === "blocks") {
                if (mode === "blockfail") throw demoError(500, "Couldn't load your blocked list.");
                return { blocked_user_ids: ["classmate-4"] };
            }
            if (route === "ask-sender-access") return api.getAnonymousAskAccess(me);
            throw demoError(404, "Not found");
        },
    };
}
