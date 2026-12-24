// Localhost demo of signing in on a computer: the server's shapes and refusals.
// ?computercode=1       a code that waits; codes last a minute
// ?computercode=number  a phone scans it after 2 s, then says yes 4 s later
// ?computercode=no      the phone scans it, then says no
// ?computercode=out     codes last 3 s
// ?computercode=busy    no code can be made
// ?computercode=off     codes are off; the "Shared computer" box stays
// On the phone: ?computercode=wrong (the number is refused), ?computercode=late (the code is over),
// ?computercode=lost (no answer to "Sign in", and "No, stop" finds the computer signed in),
// ?computercode=stays ("Log it out" ends nothing)

import { demoError } from "../feature-request.js";

const QR_TEXT = "https://validapp.lol/computer#";

export function createDemo(api) {
    const mode = new URLSearchParams(location.search).get("computercode");
    const calls = (window.__demoComputerCalls ||= []);
    const lasts = mode === "out" ? 3 : 60;
    let made = 0;
    let startedAt = 0;
    const refuse = (status, code, message) => demoError(status, { code, message });
    const status = () => {
        const age = (Date.now() - startedAt) / 1000;
        const left = Math.max(0, Math.ceil(lasts - age));
        const answered = { number: "approved", no: "stopped" }[mode];
        const state = answered && age > 6 ? answered : answered && age > 2 ? "scanned" : left ? "waiting" : "expired";
        return { state, number: state === "scanned" ? "47" : null, expires_in: left };
    };

    return {
        async request(path, options = {}) {
            const step = path.split("/").pop();
            const body = JSON.parse(options.body || "{}");
            calls.push({ step, body });
            await new Promise((resolve) => setTimeout(resolve, 60));
            if (step === "start") {
                if (mode === "busy") throw refuse(503, "try_again", "That didn't work. Try again.");
                made += 1;
                startedAt = Date.now();
                const code = Array.from({ length: 43 }, (_, index) => "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789-_"[(index * 17 + made * 7 + index * index) % 59]).join("");
                return { id: `demo-code-${made}`, qr_text: QR_TEXT + code, expires_in: lasts, ask_every: 2 };
            }
            if (step === "status") return status();
            if (step === "finish") return api.demoLogin();
            if (step === "scan") {
                if (mode === "late") throw refuse(410, "code_expired", "That code ran out.");
                return { id: "demo-code", name: "Chrome on Windows", browser: "Chrome", computer: "Windows", place: mode === "noplace" ? null : "Austin, Texas", asked_at: new Date().toISOString(), expires_in: 60 };
            }
            if (step === "approve") {
                if (mode === "wrong") throw refuse(409, "wrong_number", "That's not the number. Scan the new code.");
                if (mode === "lost") throw refuse(503, "try_again", "That didn't work. Try again.");
                return { state: "approved" };
            }
            if (step === "refuse") return { state: mode === "lost" ? "approved" : "stopped" };
            if (step === "undo") return { state: mode === "stays" ? "nothing" : "stopped" };
            throw demoError(404, "Not Found");
        },
    };
}
