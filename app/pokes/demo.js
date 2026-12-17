// Localhost demo fixtures for pokes (loaded only with ?demo=1 on a local
// host, through app/feature-request.js). Answers the server's paths with
// its shapes and refusals (six7 app/api/pokes.py, app/repositories/postgres/
// pokes.py) and keeps state across calls: one open poke per direction, a
// poke back answers theirs, the pair rule.
//
// The demo classmates, as the server would answer for the demo account:
//   classmate-1 Maya   may be poked (Poke)
//   classmate-2 Noah   poked you (Poke back; on the list)
//   classmate-3 Ava    poked you (Poke back; on the list)
//   classmate-4 Eli    your poke waits (the grey tick)
//   classmate-5 Sofia  not allowed (a block, or outside an under-13's reach): nothing shows
//
// URL params:
//   ?pokes=full     (default) as above
//   ?pokes=off      /config pokes_enabled false; every route 404s
//   ?pokes=empty    nobody poked you (the empty list)
//   ?pokes=fail     the list read fails (500)
//   ?pokes=limit    a new poke answers 429 poke_daily_limit
//   ?pokes=refused  every send answers 403 poke_unavailable
//   ?pokes=gone     a poke back answers 404 poke_not_found
//   ?pokes=taken    every send answers 409 poke_already_sent
//   ?pokes=rate     every send answers 429 people_rate_limited
//   ?pokes=markup   a sender whose name is markup (escaping)
//   &pokehold=1     every send waits until the test calls
//                   window.__validPokesDemo.release(); a list of
//                   send,state,list holds those requests instead
//
// Every request is kept in window.__validPokesDemo.requests ({method, path, body}).

import { demoError } from "../feature-request.js";

function params() {
    return new URLSearchParams(globalThis.location?.search || "");
}

const MODES = ["full", "off", "empty", "fail", "limit", "refused", "gone", "taken", "rate", "markup"];

function mode() {
    const value = params().get("pokes");
    return MODES.includes(value) ? value : "full";
}

/** The /config key pokes read, as this demo state sets it. */
export function demoConfig() {
    return { pokes_enabled: mode() !== "off" };
}

const MINUTE = 60_000;

const PEOPLE = {
    "classmate-1": { first_name: "Maya", last_name: "Chen", username: "maya_c", avatar: "../assets/app/anonymous.webp" },
    "classmate-2": { first_name: "Noah", last_name: "Williams", username: "noahw", avatar: "../assets/app/lock.webp" },
    "classmate-3": { first_name: "Ava", last_name: "Patel", username: "avap", avatar: null },
    "classmate-4": { first_name: "Eli", last_name: "Brooks", username: "elib", avatar: "../assets/AppIconV2.png" },
    "classmate-5": { first_name: "Sofia", last_name: "Kim", username: "sofiak", avatar: "../assets/app/aura.webp" },
    "poker-markup": { first_name: "<img src=x onerror=\"window.__pokeXSS=1\">", last_name: "<b>Bold</b>", username: "x\"><script>", avatar: null },
};

const NOT_ALLOWED = new Set(["classmate-5"]);

function person(userId) {
    const row = PEOPLE[userId] || {};
    const first = (row.first_name || "").trim();
    const last = (row.last_name || "").trim();
    return {
        user_id: userId,
        first_name: first || "Friend",
        display_name: [first, last].filter(Boolean).join(" ") || "Friend",
        username: row.username || null,
        avatar_url: row.avatar || null,
    };
}

function seed(viewer, now) {
    const at = (minutes) => new Date(now - minutes * MINUTE).toISOString();
    const poke = (id, sender, recipient, minutes) => ({ id, sender, recipient, created_at: at(minutes), answered_at: null });
    if (mode() === "empty") return [poke("poke-eli", viewer, "classmate-4", 30)];
    const rows = [
        poke("poke-noah", "classmate-2", viewer, 7 * 60),
        poke("poke-ava", "classmate-3", viewer, 26 * 60),
        poke("poke-eli", viewer, "classmate-4", 30),
    ];
    if (mode() === "markup") rows.unshift(poke("poke-markup", "poker-markup", viewer, 2));
    return rows;
}

export function createDemo(api) {
    const viewer = api?.user?.id || "demo-user";
    let pokes = null;
    let counter = 0;
    const record = { requests: [], held: [], release() { for (const resolve of record.held.splice(0)) resolve(); } };
    globalThis.window && (window.__validPokesDemo = record);
    const rows = () => (pokes ||= seed(viewer, Date.now()));
    const open = (sender, recipient) => rows().find((row) => row.sender === sender && row.recipient === recipient && !row.answered_at);
    // poke_pair_allowed: never across a block (DemoAPI.blockUser keeps the viewer's).
    const blocked = (other) => (api?.blockedUsers || []).some((profile) => String(profile.user_id) === String(other));
    const allowed = (other) => other !== viewer && Boolean(PEOPLE[other]) && !NOT_ALLOWED.has(other) && !blocked(other);

    function stateFor(other) {
        if (!allowed(other)) return { can_poke: false, waiting: false, incoming_poke_id: null };
        return { can_poke: true, waiting: Boolean(open(viewer, other)), incoming_poke_id: open(other, viewer)?.id || null };
    }

    function refusal() {
        switch (mode()) {
        case "refused": return demoError(403, { code: "poke_unavailable", message: "You can't poke this person." });
        case "taken": return demoError(409, { code: "poke_already_sent", message: "You already poked them. Wait for a poke back." });
        case "rate": return demoError(429, { code: "people_rate_limited", message: "Too many tries. Wait a moment and try again." }, { retryAfterSeconds: 30 });
        default: return null;
        }
    }

    const holds = () => (params().get("pokehold") || "").split(",").map((value) => (value === "1" ? "send" : value));
    const hold = (kind) => (holds().includes(kind) ? new Promise((resolve) => record.held.push(resolve)) : null);

    async function send(body) {
        await hold("send");
        const early = refusal();
        if (early) throw early;
        let recipient = body.recipient_user_id || null;
        const replyTo = body.poke_id || null;
        if (Boolean(recipient) === Boolean(replyTo)) throw demoError(422, [{ loc: ["body"], msg: "Value error, Send recipient_user_id or poke_id, not both.", type: "value_error" }]);
        if (replyTo) {
            if (mode() === "gone") throw demoError(404, { code: "poke_not_found", message: "That poke is gone." });
            const found = rows().find((row) => row.id === replyTo && row.recipient === viewer);
            if (!found) throw demoError(404, { code: "poke_not_found", message: "That poke is gone." });
            recipient = found.sender;
        }
        if (!allowed(recipient)) throw demoError(403, { code: "poke_unavailable", message: "You can't poke this person." });
        const incoming = open(recipient, viewer);
        if (replyTo && incoming?.id !== replyTo) throw demoError(409, { code: "poke_already_sent", message: "You already poked them. Wait for a poke back." });
        if (!incoming) {
            if (open(viewer, recipient)) throw demoError(409, { code: "poke_already_sent", message: "You already poked them. Wait for a poke back." });
            if (mode() === "limit") throw demoError(429, { code: "poke_daily_limit", message: "That's all your pokes for today." });
        } else {
            incoming.answered_at = new Date().toISOString();
        }
        const id = `poke-sent-${++counter}`;
        rows().push({ id, sender: viewer, recipient, created_at: new Date().toISOString(), answered_at: null });
        return { poke_id: id, poked_back: Boolean(incoming), person: person(recipient), state: { can_poke: true, waiting: true, incoming_poke_id: null } };
    }

    return {
        async request(path, options = {}) {
            const method = (options.method || "GET").toUpperCase();
            const body = options.body ? JSON.parse(options.body) : null;
            record.requests.push({ method, path, body });
            await new Promise((resolve) => setTimeout(resolve, 40));
            if (mode() === "off") throw demoError(404, "Not found");
            const url = new URL(path, "https://demo.invalid");
            const match = url.pathname.match(/^\/users\/([^/]+)\/pokes(?:\/state\/([^/]+))?$/);
            if (!match || decodeURIComponent(match[1]) !== viewer) throw demoError(403, "Cannot access resources for another user.");
            const other = match[2] ? decodeURIComponent(match[2]) : null;
            // A held answer is the one the server gave when asked (an answer in flight).
            if (method === "GET" && other) { const answer = stateFor(other); await hold("state"); return answer; }
            if (method === "GET") {
                if (mode() === "fail") { await hold("list"); throw demoError(500, "Internal Server Error"); }
                const answer = {
                    pokes: rows()
                        .filter((row) => row.recipient === viewer && !row.answered_at && allowed(row.sender))
                        .sort((left, right) => right.created_at.localeCompare(left.created_at))
                        .slice(0, 50)
                        .map((row) => ({ poke_id: row.id, created_at: row.created_at, sender: person(row.sender) })),
                };
                await hold("list");
                return answer;
            }
            if (method === "POST" && !other) return send(body || {});
            throw demoError(405, "Method Not Allowed");
        },
    };
}
