// The parent's sign-in, drawn like the ordinary one (LoginView.swift): the
// phone number, the code, then "You’re signing in as a parent" before
// anything of the child is read. The number and the unopened session stay in
// this page's memory: leaving before "Open parent view" ends it on the server.

import { SIGN_IN_COPY as COPY } from "./copy.js";
import { button, ensureStyles, h, icon, present } from "./dom.js";
import { errorText, formatPhone, phoneDigits, resendSeconds } from "./model.js";

/**
 * @param {object} options
 * @param {ReturnType<import("./client.js").createParentClient>} options.client
 * @param {string} [options.message] shown under the number, e.g. why the last session ended
 * @param {(slot: Element) => Promise<string|null>} [options.botCheck] app.js parentCodeCheck
 * @param {(token: string) => Promise<void>} options.onOpen "Open parent view"
 */
export async function openParentSignIn({ client, botCheck = null, message = "", onOpen }) {
    if (document.querySelector("#parentSignInDialog")) return;
    await ensureStyles();
    if (document.querySelector("#parentSignInDialog")) return;

    const state = { phone: "", session: null, sentAt: 0, busy: false, token: null, opening: false };
    let timer = null;

    const phoneField = h("input", {
        id: "parentPhone", class: "sign-in-field", type: "tel", inputmode: "numeric", autocomplete: "tel-national", maxlength: 14,
        placeholder: COPY.phonePlaceholder, "aria-label": COPY.phoneLabel, "aria-describedby": "parentPhoneStatus",
    });
    const phoneStatus = h("p", { id: "parentPhoneStatus", class: "status-message", role: "alert", text: message });
    const sendButton = button({ class: "primary-button", disabled: true, text: COPY.sendCode, on: { click: () => sendCode() } });
    const link = (text, href) => h("a", { href, target: "_blank", rel: "noopener", text });

    const codeField = h("input", {
        id: "parentCode", class: "sign-in-field sign-in-code-field", type: "text", inputmode: "numeric", autocomplete: "one-time-code", maxlength: 6,
        placeholder: COPY.codePlaceholder, "aria-label": COPY.codeLabel, "aria-describedby": "parentCodeStatus",
    });
    const codeStatus = h("p", { id: "parentCodeStatus", class: "status-message", role: "alert" });
    const verifyButton = button({ class: "primary-button", disabled: true, text: COPY.verify, on: { click: () => verify() } });
    const resendButton = button({ class: "text-button sign-in-secondary", disabled: true, on: { click: () => sendCode({ again: true }) } });

    const sections = {
        phone: h("section", { class: "sign-in-section" },
            h("h2", { id: "parentSignInTitle", text: COPY.phoneTitle }),
            h("p", { class: "sign-in-subtitle", text: COPY.phoneSubtitle }),
            phoneField, sendButton,
            h("p", { class: "sign-in-disclosure" }, COPY.disclosure, link(COPY.privacyPolicy, "../privacy-policy.html"), " · ", link(COPY.terms, "../terms.html"), "."),
            phoneStatus),
        code: h("section", { class: "sign-in-section" },
            h("h2", { text: COPY.codeTitle }),
            h("p", { class: "sign-in-subtitle", text: COPY.codeSubtitle }),
            codeField, verifyButton, resendButton,
            button({ class: "text-button sign-in-secondary", text: COPY.changePhone, on: { click: () => changeNumber() } }),
            codeStatus),
        welcome: h("section", { class: "sign-in-section" },
            h("h2", { tabindex: -1, text: COPY.welcomeTitle }),
            h("p", { class: "sign-in-subtitle", text: COPY.welcomeSubtitle }),
            h("span", { class: "sign-in-face-icon", "aria-hidden": "true" }, icon("parentKey")),
            h("ul", { class: "parents-points", role: "list" }, COPY.points.map((point) => h("li", {}, icon(point.icon), h("span", { text: point.text })))),
            button({ class: "primary-button", data: { openParentView: "" }, text: COPY.open, on: { click: (event) => open(event.currentTarget) } }),
            button({ class: "text-button sign-in-secondary", text: COPY.changeNumber, on: { click: () => changeNumber() } })),
    };
    const content = h("div", { class: "sign-in-content" });
    // Empty, and not shown, unless the bot check needs a tap.
    const check = h("div", { class: "signup-turnstile", "aria-label": "Security verification" });
    const dialog = h("dialog", { id: "parentSignInDialog", class: "modal sign-in-sheet parents-sign-in", "aria-labelledby": "parentSignInTitle" },
        h("div", { class: "sheet-heading sign-in-heading" },
            button({ class: "sheet-heading-control", text: COPY.cancel, on: { click: () => dialog.close() } }), h("span", { "aria-hidden": "true" }), h("span", { "aria-hidden": "true" })),
        content);

    function show(name) {
        clearInterval(timer);
        content.replaceChildren(sections[name], check);
        // The dialog is named by the step it shows.
        dialog.querySelectorAll("#parentSignInTitle").forEach((title) => title.removeAttribute("id"));
        sections[name].querySelector("h2").id = "parentSignInTitle";
        dialog.dataset.step = name;
        if (name === "code") countDown();
        ({ phone: phoneField, code: codeField, welcome: sections.welcome.querySelector("h2") })[name].focus({ preventScroll: true });
    }

    function countDown() {
        clearInterval(timer);
        const tick = () => {
            const left = resendSeconds(state.session, Date.now(), state.sentAt);
            resendButton.disabled = left > 0 || state.busy;
            resendButton.textContent = left > 0 ? COPY.resendIn(left) : COPY.resendCode;
        };
        tick();
        timer = setInterval(tick, 1000);
    }

    const refresh = () => {
        sendButton.disabled = state.busy || phoneDigits(phoneField.value).length !== 10;
        sendButton.textContent = state.busy ? COPY.sending : COPY.sendCode;
        verifyButton.disabled = state.busy || codeField.value.length !== 6;
        verifyButton.textContent = state.busy ? COPY.signingIn : COPY.verify;
    };

    async function busy(run, status, fallback) {
        if (state.busy) return false;
        state.busy = true;
        status.textContent = "";
        refresh();
        try {
            await run();
            return dialog.isConnected;
        } catch (error) {
            status.textContent = errorText(error, fallback);
            return false;
        } finally {
            state.busy = false;
            refresh();
        }
    }

    async function sendCode({ again = false } = {}) {
        const phone = again ? state.phone : phoneDigits(phoneField.value);
        if (phone.length !== 10) return;
        const sent = await busy(async () => {
            const token = await botCheck?.(check);
            // Cancelled during the check: no code is texted.
            if (!dialog.isConnected) return;
            state.session = await client.requestCode(phone, token);
            Object.assign(state, { phone, sentAt: Date.now() });
        }, again ? codeStatus : phoneStatus, COPY.sendFailed);
        if (!sent) return;
        codeField.value = "";
        codeStatus.textContent = "";
        refresh();
        show("code");
    }

    async function verify() {
        const code = codeField.value;
        if (code.length !== 6) return;
        const verified = await busy(async () => {
            const answer = await client.confirmCode(state.phone, code);
            if (!answer?.access_token) throw Object.assign(new Error("answer"), { status: 500 });
            state.token = answer.access_token;
            // Cancelled while the code was being checked: nothing stays open.
            if (!dialog.isConnected) discard();
        }, codeStatus, COPY.verifyFailed);
        if (verified && state.token) show("welcome");
        else codeField.select?.();
    }

    /** ParentLogin’s discard: a session nobody opened is ended on the server. */
    function discard() {
        if (state.token && !state.opening) void client.revoke(state.token);
        state.token = null;
    }

    function changeNumber() {
        discard();
        Object.assign(state, { phone: "", session: null });
        phoneField.value = "";
        phoneStatus.textContent = "";
        refresh();
        show("phone");
    }

    async function open(control) {
        if (!state.token || state.opening) return;
        state.opening = true;
        control.disabled = true;
        const token = state.token;
        dialog.close();
        await onOpen(token);
    }

    phoneField.addEventListener("input", () => {
        phoneField.value = formatPhone(phoneField.value);
        phoneStatus.textContent = "";
        refresh();
    });
    codeField.addEventListener("input", () => {
        codeField.value = codeField.value.replace(/\D/g, "").slice(0, 6);
        codeStatus.textContent = "";
        refresh();
    });
    const onEnter = (run) => (event) => { if (event.key === "Enter") { event.preventDefault(); void run(); } };
    phoneField.addEventListener("keydown", onEnter(sendCode));
    codeField.addEventListener("keydown", onEnter(verify));

    const closed = present(dialog, { onClose: () => { clearInterval(timer); discard(); } });
    show("phone");
    await closed;
}
