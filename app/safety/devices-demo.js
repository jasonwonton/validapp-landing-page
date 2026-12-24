// Localhost demo of Privacy > Devices: the server's shapes and refusals.
// ?devices=1      three others; this login has entered a text code
// ?devices=code   the same, and logging one out needs a code first (123456)
// ?devices=one    one other device
// ?devices=only   none
// ?devices=fail   the first read fails
// ?devices=refuse a logout is refused
// ?devices=let-in the iPhone let two computers in, which are logged out with it
// ?devices=short  a logout is refused with words from the server

import { demoError } from "../feature-request.js";

const daysAgo = (days) => new Date(Date.now() - days * 86_400_000).toISOString();

export function createDemo() {
    const mode = new URLSearchParams(location.search).get("devices");
    const calls = (window.__demoDevicesCalls ||= []);
    let devices = [
        { id: "d-this", name: "Web · Chrome", kind: "web", last_used_at: daysAgo(0), this_device: true },
        { id: "d-phone", name: "iPhone", kind: "phone", last_used_at: daysAgo(0), this_device: false },
        { id: "d-laptop", name: "Web · Safari", kind: "web", last_used_at: daysAgo(1), this_device: false },
        { id: "older", name: "Older logins", kind: "older", last_used_at: null, this_device: false },
    ].slice(0, { only: 1, one: 2 }[mode] || 4);
    if (mode === "let-in") {
        devices.find((device) => device.id === "d-phone").computers = 2;
        for (const id of ["d-laptop", "older"]) devices.find((device) => device.id === id).letInBy = "d-phone";
    }
    let needsCode = mode === "code";
    let failing = mode === "fail";
    const page = () => structuredClone({ devices, needs_code: needsCode, phone_last4: "0100" });
    const refuse = (status, code, message) => demoError(status, { code, message });

    return {
        async request(path, options = {}) {
            const body = options.body ? JSON.parse(options.body) : null;
            calls.push({ path, method: options.method || "GET", ...(body && { body }) });
            await new Promise((resolve) => setTimeout(resolve, 60));
            if (path === "/auth/devices") {
                if (failing) { failing = false; throw demoError(500, "Internal Server Error"); }
                return page();
            }
            if (path === "/auth/devices/code") return { phone_last4: "0100", resend_at: new Date(Date.now() + 30_000).toISOString() };
            if (path !== "/auth/devices/logout") throw demoError(404, "Not Found");
            if (mode === "refuse") throw demoError(500, "Internal Server Error");
            if (mode === "short") throw refuse(403, "short_sign_in", "Sign in here again with a text code to log out other devices, or use your phone.");
            if (body.code && body.code !== "123456") throw refuse(400, "wrong_code", "That code didn't work. Check it, or get a new one.");
            if (needsCode && !body.code) throw refuse(403, "text_code_needed", "Enter the code we text you first.");
            needsCode = false;
            devices = devices.filter((device) => device.this_device || (!body.all_others && ![device.id, device.letInBy].includes(body.device_id)));
            return page();
        },
    };
}
