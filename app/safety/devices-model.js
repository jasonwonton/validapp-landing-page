// Privacy > Devices: where the account is logged in, and logging a device out
// (iOS DevicesModel.swift, DevicesCopy word for word). A login that never
// entered a text code is asked for one first, once; the server decides, for
// all others (`needs_code`) and for each device: a computer this very phone
// signed in needs none. No DOM here (node tests).
//
// Server: GET /auth/devices, POST /auth/devices/code, POST /auth/devices/logout
// (six7 app/api/signed_in_devices.py, docs/signed-in-devices.md). It names the devices.

export const ALL_OTHERS = "all";

export const DEVICES_COPY = Object.freeze({
    title: "Devices",
    rowSubtitle: "See where you’re logged in",
    thisDevice: "This device",
    logOut: "Log out",
    logOutAll: "Log out all other devices",
    footer: "Don’t know a device? Log it out.",
    onlyHere: "You’re only logged in here.",
    scan: "Sign in on a computer",
    loadFailed: "Couldn’t load your devices.",
    logOutFailed: "Couldn’t log it out. Try again.",
    codeFailed: "Couldn’t text you a code. Try again.",
    textMe: "Text me a code",
    codeTitle: "Enter your code",
    codeField: "Code",
    alertTitle: "Couldn’t log out",
    tryAgain: "Try again",
});

const sameDay = (a, b) => a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();

/** "Last used today", "Last used yesterday", "Last used Dec 3" (with the year when it is another one). */
export function lastUsed(value, now = new Date(), locale = undefined) {
    const date = value ? new Date(value) : null;
    if (!date || Number.isNaN(date.getTime())) return "Not used lately";
    if (sameDay(date, now) || date > now) return "Last used today";
    if (sameDay(date, new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1))) return "Last used yesterday";
    const year = date.getFullYear() === now.getFullYear() ? {} : { year: "numeric" };
    return `Last used ${date.toLocaleDateString(locale, { month: "short", day: "numeric", ...year })}`;
}

export function confirmTitle(target) {
    if (target === ALL_OTHERS) return "Log out all other devices?";
    return target.kind === "older" ? "Log out older logins?" : "Log out this device?";
}

/** The computers this device signed in by scanning their code are logged out with it. */
const takesAlong = (target) => (!target.computers ? "" : ` This also logs out the ${target.computers === 1 ? "computer" : "computers"} it let in.`);

export function confirmMessage(target, { needsCode, last4, now = new Date(), locale = undefined }) {
    const what = target === ALL_OTHERS ? "Only this device stays logged in."
        : (target.kind === "older" ? "Phones and browsers you haven’t used lately."
            : `${target.name}. ${lastUsed(target.last_used_at, now, locale)}.`) + takesAlong(target);
    if (!needsCode) return what;
    return `${what}\n\n${last4 ? `First, we’ll text a code to your number ending in ${last4}.` : "First, we’ll text you a code."}`;
}

export const codeMessage = (last4) => (last4 ? `We texted it to your number ending in ${last4}.` : "We texted it to your number.");
export const resendLabel = (wait) => (wait > 0 ? `Text me again in ${wait}s` : "Text me again");

/**
 * @param {object} options
 * @param {(path: string, options?: object) => Promise<any>} options.request
 * @param {() => boolean} options.current the same account is still signed in
 * @param {() => void} options.changed
 * @param {() => void} [options.loggedOut] a device was just logged out
 */
export function createDevices({ request, current, changed, loggedOut = () => {} }) {
    const model = {
        /** The server's answer; null until it has loaded. */
        page: null,
        loadFailed: false,
        /** What is being logged out right now (or texted a code for): a device, or ALL_OTHERS. */
        working: null,
        /** A code was texted for this: the code screen is open. */
        codeTarget: null,
        resendAt: 0,
        error: "",
        get thisDevice() { return model.page?.devices.find((device) => device.this_device) || null; },
        get others() { return model.page?.devices.filter((device) => !device.this_device) || []; },
        /** One other device already has its own Log out. */
        get offersAllOthers() { return model.others.length > 1; },
        needsCode: (target) => ((target === ALL_OTHERS ? null : target.needs_code) ?? model.page?.needs_code) !== false,
        get last4() { return model.page?.phone_last4 || null; },
        canSubmit: (code) => !model.working && code.length >= 4,
        resendWait: (now = Date.now()) => Math.max(0, Math.ceil((model.resendAt - now) / 1000)),
        load, logOut, submitCode, resendCode, closeCode,
    };

    const post = (path, body) => request(path, { method: "POST", ...(body ? { body: JSON.stringify(body) } : {}) });

    /** The page as the server sends it. Anything else is a failed request. */
    function pageOf(answer) {
        if (!Array.isArray(answer?.devices) || !answer.devices.some((device) => device?.this_device)) throw new Error("devices");
        return answer;
    }

    async function load() {
        try {
            const page = pageOf(await request("/auth/devices"));
            if (!current()) return;
            Object.assign(model, { page, loadFailed: false });
        } catch {
            if (!current()) return;
            model.loadFailed = !model.page;
        }
        changed();
    }

    async function sendCode() {
        const sent = await post("/auth/devices/code");
        model.resendAt = Date.parse(sent?.resend_at) || 0;
    }

    async function finish(target, code) {
        const page = pageOf(await post("/auth/devices/logout", {
            ...(target === ALL_OTHERS ? { all_others: true } : { device_id: target.id }), ...(code ? { code } : {}),
        }));
        if (!current()) return;
        model.page = page;
        loggedOut();
    }

    /** One request at a time. */
    async function work(target, failure, run) {
        if (model.working) return;
        Object.assign(model, { working: target, error: "" });
        changed();
        try {
            await run();
        } catch (error) {
            // The server words its own refusals; anything else is a failed request.
            model.error = (error?.detail?.code && error.detail.message) || failure;
        }
        model.working = null;
        if (current()) changed();
    }

    /** Confirmed on the list: logs out, or texts the code that comes first. */
    async function logOut(target) {
        const needsCode = model.needsCode(target);
        await work(target, needsCode ? DEVICES_COPY.codeFailed : DEVICES_COPY.logOutFailed, async () => {
            if (!needsCode) {
                try {
                    return await finish(target);
                } catch (error) {
                    // The list on screen was from before; ask as usual.
                    if (error?.detail?.code !== "text_code_needed") throw error;
                }
            }
            await sendCode();
            model.codeTarget = target;
        });
    }

    async function submitCode(code) {
        const target = model.codeTarget;
        if (!target || !model.canSubmit(code)) return;
        await work(target, DEVICES_COPY.logOutFailed, async () => {
            await finish(target, code);
            if (model.codeTarget === target) closeCode();
        });
    }

    async function resendCode() {
        if (model.codeTarget) await work(model.codeTarget, DEVICES_COPY.codeFailed, sendCode);
    }

    function closeCode() { Object.assign(model, { codeTarget: null, error: "" }); }

    return model;
}
