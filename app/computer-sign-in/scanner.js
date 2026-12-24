// Sign in on a computer, on the phone that is signed in: read the code on the
// computer's screen, see which computer asks, and type the number it shows.
//
// It opens from Devices only. A code read anywhere else leads to directions.
//
// Server: POST /auth/computer-sign-in/scan, /approve, /refuse and /undo. It names the computer.
import { cameraStreamRequest, releaseStreamRequest, startCameraPreview } from "../camera/stream-request.js";
import { userMessage } from "../user-message.js";
import { canScan, icon, ICONS, loadStyles, post, refusal, roundIcon } from "./shared.js";

export const COPY = Object.freeze({
    title: "Sign in on a computer",
    where: "Open Settings, Privacy, Devices, then Sign in on a computer.",
    point: "Point at the code on your computer",
    cancel: "Cancel",
    notValid: "That's not a Valid code",
    cameraOff: "Camera access is off",
    allowCamera: "Allow it in your browser settings, then try again.",
    cameraFailed: "The camera could not start",
    otherApps: "Close other camera apps and try again.",
    tryAgain: "Try again",
    noReader: "This browser can’t scan",
    useText: "Use “Text me a code” on your computer.",
    ask: "Sign in on this computer?",
    near: (place) => `Near ${place}`,
    now: "Just now",
    careful: "Only if it’s in front of you. Never for a code someone sent you.",
    number: "Number on the computer",
    no: "No, stop",
    yes: "Sign in",
    doneTitle: "Your computer is signed in",
    doneText: "Log it out any time in Settings, Privacy, Devices.",
    done: "Done",
    logItOut: "Log it out",
    loggedOut: "Your computer is logged out",
    stopped: "Sign-in stopped",
    wrongNumber: "That’s not the number. Scan the new code.",
    ranOut: "That code ran out",
    scanNew: "Scan the new one on your computer.",
    scanAgain: "Scan again",
    failed: "That didn’t work. Try again.",
});

const READ_EVERY_MS = 180;

/** The part after # in a code Valid drew, or null for any other code. */
export function codeFrom(text) {
    return /^https:\/\/validapp\.lol\/computer#([A-Za-z0-9_-]{43})$/.exec(String(text || ""))?.[1] || null;
}

const markup = `<div class="computer-phone">
    <header class="computer-phone-header"><button class="sheet-heading-control" type="button" data-close>${COPY.cancel}</button></header>
    <section class="computer-screen" data-screen="scan">
        <h2 id="computerScanTitle" tabindex="-1">${COPY.title}</h2>
        <div class="computer-camera"><video playsinline muted aria-hidden="true"></video><span class="computer-frame" aria-hidden="true"></span></div>
        <p class="sign-in-subtitle" data-hint role="status">${COPY.point}</p>
    </section>
    <form class="computer-screen" data-screen="ask" novalidate>
        <h2 tabindex="-1">${COPY.ask}</h2>
        <div class="computer-card">${icon(ICONS.laptop)}<p><strong data-name></strong><span data-place></span><span>${COPY.now}</span></p></div>
        <p class="computer-careful">${COPY.careful}</p>
        <label class="computer-digits"><span class="computer-boxes" aria-hidden="true"><b></b><b></b></span><input type="text" inputmode="numeric" autocomplete="off" maxlength="2" aria-label="${COPY.number}"><small aria-hidden="true">${COPY.number}</small></label>
        <p class="status-message sign-in-error" data-ask-status role="alert"></p>
        <div class="computer-choice"><button class="secondary-button" type="button" data-no>${COPY.no}</button><button class="primary-button" type="submit" disabled>${COPY.yes}</button></div>
    </form>
    <section class="computer-screen computer-centered" data-screen="message">
        <span data-message-icon></span>
        <h2 tabindex="-1" data-message-title></h2>
        <p class="sign-in-subtitle" data-message-text></p>
        <button class="primary-button" type="button" data-message-action></button>
        <button class="text-button" type="button" data-undo>${COPY.logItOut}</button>
    </section>
</div>`;

/** @param {{ api: object, returnFocus?: () => void, directions?: boolean }} options `directions`: only say where to scan. */
export async function openScanner({ api, returnFocus = () => {}, directions = false }) {
    if (document.querySelector("dialog.computer-scan")) return;
    await loadStyles();
    const revision = api.sessionRevision;
    const dialog = document.createElement("dialog");
    dialog.className = "computer-scan";
    dialog.setAttribute("aria-labelledby", "computerScanTitle");
    dialog.innerHTML = markup;
    const find = (selector) => dialog.querySelector(selector);
    const video = find("video");
    const digits = find(".computer-digits input");
    const submit = find('[type="submit"]');

    let camera = null; // { abort, request } while the camera is on
    let asked = null; // the computer waiting for an answer
    let busy = false;
    let lost = false; // a "Sign in" was sent and its answer never came
    let checked = false; // and asking what came of it failed too
    let next = null; // what the message's button does
    let letIn = null; // the computer this phone just signed in, while its message shows

    const current = () => dialog.open && api.sessionRevision === revision;

    function draw(name) {
        for (const part of dialog.querySelectorAll("[data-screen]")) part.classList.toggle("hidden", part.dataset.screen !== name);
        find("[data-close]").classList.toggle("computer-unseen", name === "message");
        find(`[data-screen="${name}"] h2`).focus({ preventScroll: true });
    }

    function say({ symbol, tone = "", title, text = "", action, then, undo = null }) {
        stopCamera();
        letIn = undo;
        find("[data-undo]").classList.toggle("hidden", !undo);
        find("[data-message-icon]").innerHTML = roundIcon(symbol, tone);
        find("[data-message-title]").textContent = title;
        find("[data-message-text]").textContent = text;
        find("[data-message-action]").textContent = action;
        next = then;
        draw("message");
    }

    const close = () => dialog.close();
    const again = { action: COPY.scanAgain, then: scan };

    /** What the person sees for a refusal. */
    function refused(error) {
        const code = refusal(error);
        if (code === "code_expired") return say({ symbol: "clock", title: COPY.ranOut, text: COPY.scanNew, ...again });
        if (code === "wrong_number") return say({ symbol: "cross", title: COPY.stopped, text: COPY.wrongNumber, ...again });
        if (error?.status === 422) return say({ symbol: "cross", title: COPY.notValid, ...again });
        if (error?.status === 401) return close();
        if (error?.status === 404) {
            api.config = { ...api.config, computer_sign_in_enabled: false };
            return say({ symbol: "cross", title: COPY.stopped, text: COPY.useText, action: COPY.done, then: close });
        }
        // The server's own sentence where it has one.
        const final = code === "too_many_tries";
        const text = (code && error.detail.message) || userMessage(error, COPY.failed);
        say({ symbol: "cross", title: COPY.stopped, text, ...(final || error?.status === 403 ? { action: COPY.done, then: close } : again) });
    }

    function stopCamera() {
        if (!camera) return;
        camera.abort.abort();
        releaseStreamRequest(camera.request);
        video.srcObject = null;
        camera = null;
    }

    async function scan() {
        asked = null;
        lost = checked = false;
        stopCamera();
        const formats = await window.BarcodeDetector?.getSupportedFormats().catch(() => null);
        if (!dialog.open) return;
        if (!formats?.includes("qr_code")) {
            return say({ symbol: "camera", title: COPY.noReader, text: COPY.useText, action: COPY.done, then: close });
        }
        find("[data-hint]").textContent = COPY.point;
        draw("scan");
        if (document.hidden) return; // starts when the page is back
        const mine = camera = { abort: new AbortController(), request: cameraStreamRequest("environment") };
        try {
            if (!mine.request) throw new DOMException("No camera", "NotFoundError");
            const stream = await mine.request;
            await startCameraPreview(video, stream, mine.abort.signal);
            const reader = new BarcodeDetector({ formats: ["qr_code"] });
            while (camera === mine) {
                const found = await reader.detect(video).catch(() => []);
                if (camera !== mine) return;
                const code = found.map((item) => codeFrom(item.rawValue)).find(Boolean);
                if (code) return void read(code);
                if (found.length) notValid();
                await new Promise((resolve) => setTimeout(resolve, READ_EVERY_MS));
            }
        } catch (error) {
            if (camera !== mine || !dialog.open) return;
            const off = error?.name === "NotAllowedError";
            say({ symbol: "camera", title: off ? COPY.cameraOff : COPY.cameraFailed, text: off ? COPY.allowCamera : COPY.otherApps, action: COPY.tryAgain, then: scan });
        }
    }

    let notValidTimer = null;
    function notValid() {
        find("[data-hint]").textContent = COPY.notValid;
        clearTimeout(notValidTimer);
        notValidTimer = setTimeout(() => { find("[data-hint]").textContent = COPY.point; }, 2_000);
    }

    async function read(code) {
        clearTimeout(notValidTimer);
        video.pause();
        camera?.abort.abort();
        find(".computer-camera").setAttribute("aria-busy", "true");
        let answer = null;
        let failure = null;
        try { answer = await post(api, "scan", { code }); }
        catch (error) { failure = error; }
        find(".computer-camera").removeAttribute("aria-busy");
        stopCamera();
        if (!current()) {
            if (answer) void refuse(answer.id);
            return;
        }
        if (failure) return refused(failure);
        asked = answer;
        find("[data-name]").textContent = answer.name || "";
        find("[data-place]").textContent = answer.place ? COPY.near(answer.place) : "";
        find("[data-place]").classList.toggle("hidden", !answer.place);
        find("[data-ask-status]").textContent = "";
        digits.value = "";
        typed();
        draw("ask");
        digits.focus({ preventScroll: true });
    }

    function typed() {
        digits.value = digits.value.replace(/\D/g, "").slice(0, 2);
        const boxes = [...dialog.querySelectorAll(".computer-boxes b")];
        boxes.forEach((box, index) => {
            box.textContent = digits.value[index] || "";
            box.classList.toggle("is-next", index === Math.min(digits.value.length, 1));
        });
        submit.disabled = busy || digits.value.length !== 2;
    }

    /** What the server says came of it: "stopped", "approved", or null without an answer. */
    const refuse = (id) => post(api, "refuse", { id }).then((answer) => answer?.state ?? null, () => null);

    function signedIn(id) {
        window.ValidPreferences?.haptic?.("success");
        say({ symbol: "check", tone: "is-good", title: COPY.doneTitle, text: COPY.doneText, action: COPY.done, then: close, undo: id });
    }

    /** One tap logs that computer out again. Only the server's "stopped" means it is out. */
    async function undo(button) {
        const id = letIn;
        button.disabled = true;
        let state = null;
        let failure = null;
        try { state = (await post(api, "undo", { id }))?.state; }
        catch (error) { failure = error; }
        button.disabled = false;
        if (!current() || letIn !== id) return;
        if (state === "stopped") say({ symbol: "cross", title: COPY.loggedOut, action: COPY.done, then: close });
        else find("[data-message-text]").textContent = failure?.status === 0 ? failure.message : COPY.failed;
    }

    /** Ends the question as `otherwise` says, unless the computer is signed in after all. */
    async function settle(otherwise) {
        busy = true;
        typed();
        find("[data-ask-status]").textContent = "";
        const state = await refuse(asked.id);
        busy = false;
        if (!current()) return;
        if (lost && !["approved", "stopped"].includes(state)) {
            checked = true;
            typed();
            find("[data-ask-status]").textContent = COPY.failed;
            return;
        }
        const { id } = asked;
        asked = null;
        if (state === "approved") signedIn(id);
        else otherwise();
    }

    const stop = () => settle(() => say({ symbol: "cross", title: COPY.stopped, action: COPY.done, then: close }));

    /** Closing the question is a no as well. After a lost answer, say what came of it first. */
    function leave() {
        if (asked && lost && !busy && !checked) void stop();
        else close();
    }

    async function approve() {
        if (busy || !asked || digits.value.length !== 2) return;
        busy = true;
        typed();
        find("[data-ask-status]").textContent = "";
        const { id } = asked;
        let failure = null;
        try { await post(api, "approve", { id, number: digits.value }); }
        catch (error) { failure = error; }
        busy = false;
        if (!failure) asked = null;
        if (!current()) return;
        if (!failure) return signedIn(id);
        if (!failure.status || failure.status === 408 || failure.status >= 500) {
            lost = true;
            checked = false;
            typed();
            find("[data-ask-status]").textContent = failure.status === 0 ? failure.message : COPY.failed;
            return;
        }
        if (lost && failure.status !== 401) return settle(() => refused(failure));
        asked = null;
        refused(failure);
    }

    dialog.addEventListener("click", (event) => {
        if (event.target.closest("[data-close]")) leave();
        if (event.target.closest("[data-no]") && asked && !busy) void stop();
        if (event.target.closest("[data-message-action]")) next?.();
        if (event.target.closest("[data-undo]") && letIn) void undo(event.target);
    });
    dialog.addEventListener("cancel", (event) => { event.preventDefault(); leave(); });
    digits.addEventListener("input", typed);
    find("form").addEventListener("submit", (event) => { event.preventDefault(); void approve(); });
    const seen = () => {
        if (document.hidden) { if (camera && !camera.abort.signal.aborted) stopCamera(); }
        else if (!camera && !asked && !find('[data-screen="scan"]').classList.contains("hidden")) void scan();
    };
    const ended = () => close();
    document.addEventListener("visibilitychange", seen);
    addEventListener("valid:session-expired", ended);
    dialog.addEventListener("close", () => {
        document.removeEventListener("visibilitychange", seen);
        removeEventListener("valid:session-expired", ended);
        clearTimeout(notValidTimer);
        stopCamera();
        // Closing the question is a no.
        if (asked && !busy) void refuse(asked.id);
        dialog.remove();
        returnFocus();
    }, { once: true });

    document.body.append(dialog);
    dialog.showModal();
    if (directions) say({ symbol: "laptop", title: COPY.title, text: canScan(api) ? COPY.where : COPY.useText, action: COPY.done, then: close });
    else void scan();
}
