// The sign-in sheet on a computer: a code to scan with a phone that is signed
// in to Valid, and the number to type there. When the server can't make one,
// "Text me a code" comes first. While codes are off (web_computer_code_enabled)
// the ordinary sheet stays, with only the "Shared computer" box added.
//
// Server: POST /auth/computer-sign-in/start, /status and /finish. The page draws
// the server's `qr_text` as it is.
import { qrPicture } from "./qr.js";
import { loadStyles, post, refusal, roundIcon } from "./shared.js";

export const COPY = Object.freeze({
    title: "Welcome Back",
    scan: "Scan this with your phone.",
    qrLabel: "QR code. Scan it with your phone to sign in.",
    newCodeIn: (seconds) => `New code in ${seconds}s`,
    shared: "Shared computer: sign me out after 12 hours",
    createAccount: "Create account",
    nextTime: "Next time, sign in with a text code.",
    textMe: "Text me a code",
    passkey: "Passkey on this computer",
    signingIn: "Signing in...",
    number: "Type this on your phone",
    cancel: "Cancel",
    ranOut: "That code ran out",
    showNew: "Show a new code",
    stopped: "Sign-in stopped",
    saidNo: "Your phone said no.",
    again: "Start again",
    back: "Back",
});

// A page left open stops asking for codes until someone taps.
const CODES_IN_A_ROW = 5;
const SLOW_DOWN_MS = 5_000;
const SHARED_HOURS = 12;
const LOGO = "../assets/valid_logo.webp";

const markup = `<div id="computerSignIn" class="sign-in-section computer-sign-in hidden">
    <div class="computer-screen" data-screen="main">
        <h2>${COPY.title}</h2>
        <div class="computer-code" data-code-part>
            <p class="sign-in-subtitle">${COPY.scan}</p>
            <div class="computer-qr" data-qr><span class="feed-load-more-spinner" aria-hidden="true"></span></div>
            <p class="computer-countdown" data-countdown>&nbsp;</p>
        </div>
        <div class="computer-text-first" data-text-part>
            ${roundIcon("phone")}
        </div>
        <p class="status-message sign-in-error" data-status role="status"></p>
        <div id="computerTurnstile" class="signup-turnstile"></div>
        <button class="primary-button" type="button" data-text-me data-text-part>${COPY.textMe}</button>
        <div class="computer-links">
            <button class="text-button" type="button" data-text-me data-code-part>${COPY.textMe}</button>
            <button class="text-button computer-small-link" type="button" data-passkey>${COPY.passkey}</button>
        </div>
    </div>
    <div class="computer-screen computer-centered" data-screen="number">
        <h2 tabindex="-1">${COPY.number}</h2>
        <p class="computer-number" data-number role="status"></p>
        <button class="text-button" type="button" data-cancel-number>${COPY.cancel}</button>
    </div>
    <div class="computer-screen computer-centered" data-screen="ranOut">
        ${roundIcon("clock")}
        <h2 tabindex="-1">${COPY.ranOut}</h2>
        <button class="primary-button" type="button" data-new-code>${COPY.showNew}</button>
        <button class="text-button" type="button" data-text-me>${COPY.textMe}</button>
    </div>
    <div class="computer-screen computer-centered" data-screen="stopped">
        ${roundIcon("cross")}
        <h2 tabindex="-1">${COPY.stopped}</h2>
        <p class="sign-in-subtitle">${COPY.saidNo}</p>
        <button class="primary-button" type="button" data-new-code>${COPY.again}</button>
        <button class="text-button" type="button" data-text-me>${COPY.textMe}</button>
    </div>
</div>`;

const sharedMarkup = `<label class="computer-shared"><input type="checkbox"><span>${COPY.shared}</span></label>`;

/**
 * The same box on sign-up's last step. Ticked, the account is made without a
 * passkey, and the step says so.
 * @param {HTMLElement} panel the passkey step
 * @returns {() => boolean} whether it is ticked
 */
function addSignUpBox(panel) {
    const button = panel.querySelector("[type=submit]");
    const about = panel.querySelector(".signup-passkey-copy");
    const words = [button, about].map((element) => element.textContent);
    button.insertAdjacentHTML("beforebegin", sharedMarkup);
    const box = panel.querySelector(".computer-shared input");
    const draw = () => {
        panel.classList.toggle("is-shared", box.checked);
        [button.textContent, about.textContent] = box.checked ? [COPY.createAccount, COPY.nextTime] : words;
        button.dataset.label = button.textContent;
    };
    box.addEventListener("change", draw);
    // The form is emptied after an account is made: the fields change once the event is over.
    panel.closest("form").addEventListener("reset", () => queueMicrotask(draw));
    return () => box.checked;
}

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * @param {object} options
 * @param {HTMLDialogElement} options.dialog the sign-in sheet
 * @param {HTMLElement} options.signUpStep sign-up's last step, where the passkey is made
 * @param {() => object} options.getAPI
 * @param {object} options.config
 * @param {() => boolean} options.textCodeOn text-code sign-in is offered
 * @param {boolean} options.passkeysOn this browser can use a passkey
 * @param {() => boolean} options.signOutPending the last account here is still being signed out
 * @param {(section: "phone"|"passkey") => void} options.show another part of the sheet
 * @param {(slot: string) => Promise<string>} options.robotCheck the same check as before a text code
 * @param {(ask: () => Promise<object>) => Promise<void>} options.signIn takes the server's answer and opens the app
 * @param {() => Promise<void>} options.passkeySignIn
 * @param {(error: Error) => string} options.passkeyMessage
 * @param {(error: Error) => string} options.message what text-code sign-in says for the same answer
 */
export async function createComputerSheet({ dialog, signUpStep, getAPI, config, textCodeOn, passkeysOn, signOutPending, show, robotCheck, signIn, passkeySignIn, passkeyMessage, message }) {
    await loadStyles();
    dialog.querySelector(".sign-in-content").insertAdjacentHTML("afterbegin", markup);
    const root = dialog.querySelector("#computerSignIn");
    const find = (name) => root.querySelector(`[data-${name}]`);
    const screens = [...root.querySelectorAll("[data-screen]")];
    const codeOn = config.web_computer_code_enabled === true;
    const sharedOn = config.web_shared_computer_hours === SHARED_HOURS;
    if (sharedOn) {
        if (codeOn) root.querySelector(".computer-links").insertAdjacentHTML("beforebegin", sharedMarkup);
        else dialog.querySelector("#signInPhoneOption").insertAdjacentHTML("beforebegin", sharedMarkup);
    }
    const box = dialog.querySelector(".computer-shared input");
    // Without a passkey a text code is the only way back in.
    const sharedAtSignUp = sharedOn && textCodeOn() ? addSignUpBox(signUpStep) : () => false;
    if (codeOn) dialog.querySelector("#signInPhoneSection [data-sign-in-passkey]").textContent = COPY.back;
    if (!passkeysOn) find("passkey").classList.add("hidden");

    // One code at a time. `turn` changes when the screen moves on, so a late answer is ignored.
    let turn = null;
    let code = null; // { id, every, endsAt, askAt }
    let codes = 0;
    let screen = "main";
    let timer = null;
    let passkeyRunning = false;

    const sharedComputer = () => box?.checked === true;
    const secondsLeft = () => Math.max(0, Math.ceil((code.endsAt - Date.now()) / 1000));

    function draw(name, { withCode = true, status = "" } = {}) {
        screen = name;
        for (const part of screens) part.classList.toggle("hidden", part.dataset.screen !== name);
        for (const part of root.querySelectorAll("[data-code-part]")) part.classList.toggle("hidden", !withCode);
        for (const part of root.querySelectorAll("[data-text-part]")) part.classList.toggle("hidden", withCode);
        for (const button of root.querySelectorAll("[data-text-me]")) if (!textCodeOn()) button.classList.add("hidden");
        find("status").textContent = status;
        if (name !== "main") root.querySelector(`[data-screen="${name}"] h2`).focus({ preventScroll: true });
    }

    function stop() {
        turn = null;
        clearTimeout(timer);
    }

    function ranOut() {
        stop();
        draw("ranOut");
    }

    /** No code: the text code comes first (or, without it, the ordinary sheet). */
    function textFirst(status = "") {
        stop();
        code = null;
        if (!textCodeOn()) return show("passkey");
        draw("main", { withCode: false, status });
    }

    async function askForCode() {
        const api = getAPI();
        const start = (token) => post(api, "start", token ? { turnstile_token: token } : {}, { auth: false });
        for (let checks = 0, token = null; ; checks++) {
            try { return await start(token); }
            catch (error) {
                if (checks > 1 || !["robot_check_needed", "robot_check_failed"].includes(refusal(error))) throw error;
                token = await robotCheck("#computerTurnstile");
            }
        }
    }

    async function newCode({ tapped = false } = {}) {
        stop();
        const mine = turn = {};
        codes = tapped ? 1 : codes + 1;
        if (codes > CODES_IN_A_ROW) return ranOut();
        draw("main");
        find("qr").setAttribute("aria-busy", "true");
        let made;
        try { made = await askForCode(); }
        catch (error) {
            if (turn !== mine) return;
            // A dropped connection while the code renews itself: one tap asks again.
            return !tapped && [0, 408].includes(error?.status) ? ranOut() : textFirst();
        }
        if (turn !== mine) return;
        const every = Math.max(1, Number(made.ask_every) || 2) * 1000;
        code = { id: made.id, every, endsAt: Date.now() + (Number(made.expires_in) || 60) * 1000, askAt: Date.now() + every };
        try { find("qr").replaceChildren(qrPicture(made.qr_text, { label: COPY.qrLabel, logo: LOGO })); }
        catch (_) { return textFirst(); }
        find("qr").removeAttribute("aria-busy");
        tick(mine);
    }

    // Once a second while the page is visible: the countdown, and a question to the server when one is due.
    function tick(mine) {
        clearTimeout(timer);
        if (turn !== mine || document.hidden) return;
        const left = secondsLeft();
        if (screen === "main") find("countdown").textContent = COPY.newCodeIn(left);
        if (!code.asking && (Date.now() >= code.askAt || !left)) void ask(mine);
        timer = setTimeout(tick, 1000, mine);
    }

    async function ask(mine) {
        const asked = code;
        asked.asking = true;
        let answer = null;
        let failure = null;
        try { answer = await post(getAPI(), "status", { id: asked.id }, { auth: false, timeoutMs: 8_000 }); }
        catch (error) { failure = error; }
        asked.asking = false;
        if (turn !== mine) return;
        asked.askAt = Date.now() + (failure ? SLOW_DOWN_MS : asked.every);
        if (failure) {
            if ([403, 404].includes(failure.status)) return textFirst();
            // Too fast, or no connection: ask again in a moment, until the code is over.
            if (!secondsLeft()) ranOut();
            return;
        }
        if (Number.isFinite(answer.expires_in)) asked.endsAt = Date.now() + answer.expires_in * 1000;
        if (answer.state === "scanned") return showNumber(answer.number);
        if (answer.state === "approved") return finish(mine);
        if (answer.state === "stopped") { stop(); return draw("stopped"); }
        if (answer.state !== "expired" && secondsLeft()) return;
        if (screen !== "main") return ranOut();
        // Nobody is looking: the next code waits until they are.
        if (!document.hidden) void newCode();
    }

    function showNumber(number) {
        if (screen === "number") return;
        find("number").textContent = String(number || "");
        find("cancel-number").disabled = false;
        find("cancel-number").textContent = COPY.cancel;
        draw("number");
    }

    async function finish(mine) {
        clearTimeout(timer);
        const { id } = code;
        find("cancel-number").disabled = true;
        find("cancel-number").textContent = COPY.signingIn;
        const body = { id, ...(sharedComputer() ? { shared_computer: true } : {}) };
        for (let tries = 0; ; tries++) {
            try { return await signIn(() => finishOnce(body)); }
            catch (error) {
                if (turn !== mine) return;
                if (error?.code === "auth_superseded") return ranOut();
                if (refusal(error) === "slow_down" && tries < 3) {
                    await wait(SLOW_DOWN_MS);
                    if (turn !== mine) return;
                    continue;
                }
                if (refusal(error) === "code_expired") return ranOut();
                return textFirst(["try_again", "wrong_site"].includes(refusal(error)) || error?.status === 404 ? "" : message(error));
            }
        }
    }

    async function finishOnce(body) {
        const api = getAPI();
        try { return await post(api, "finish", body, { auth: false }); }
        catch (error) {
            // The answer was lost, not the sign-in: the cookie may be here already.
            if (signOutPending() || ![0, 408, 502, 504].includes(error?.status)) throw error;
            const session = await api.restoreSession().catch(() => null);
            if (session?.user?.id) return session;
            throw error;
        }
    }

    async function usePasskey(button) {
        if (passkeyRunning) return;
        passkeyRunning = true;
        const hadCode = Boolean(turn);
        stop();
        button.disabled = true;
        button.textContent = COPY.signingIn;
        find("status").textContent = "";
        let failure = null;
        try { await passkeySignIn(); }
        catch (error) { failure = error; }
        passkeyRunning = false;
        button.disabled = false;
        button.textContent = COPY.passkey;
        if (!failure || failure.code === "auth_superseded" || !dialog.open) return;
        if (hadCode) resume();
        find("status").textContent = passkeyMessage(failure);
    }

    /** The code already on screen if it still has time, else a new one. */
    function resume() {
        if (!code || screen !== "main" || secondsLeft() < 10) return void newCode({ tapped: true });
        const mine = turn = {};
        draw("main");
        tick(mine);
    }

    root.addEventListener("click", (event) => {
        const button = event.target.closest("button");
        if (!button) return;
        if ("textMe" in button.dataset) show("phone");
        if ("passkey" in button.dataset) void usePasskey(button);
        if ("newCode" in button.dataset || "cancelNumber" in button.dataset) void newCode({ tapped: true });
    });
    document.addEventListener("visibilitychange", () => { if (!document.hidden && turn && code) tick(turn); });
    dialog.addEventListener("close", () => {
        stop();
        code = null;
        if (box) box.checked = false;
        find("qr").replaceChildren();
    });

    return {
        sharedComputer,
        sharedAtSignUp,
        /** This part of the sheet is on screen (or another one is, and no code is asked for). */
        visible(on) {
            root.classList.toggle("hidden", !on);
            if (!on) stop();
            else if (!turn) resume();
        },
        status(text) { find("status").textContent = text; },
    };
}
