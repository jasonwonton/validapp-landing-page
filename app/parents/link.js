// The child's side of parent access: Privacy's last row, Link a parent, and
// the linked detail with Ask to unlink (six7 ParentAccessSection.swift,
// ParentLinkView.swift, ParentLinkModel.swift). It uses the signed-in
// account's own requests; the parent's session never comes near it.

import { confirmSheet } from "../ui-dialogs.js";
import { LINK_COPY as COPY, SUPPORT_MAILTO } from "./copy.js";
import { button, ensureStyles, errorLine, h, icon, present } from "./dom.js";
import {
    awaitsUnlink, errorText, formatPhone, isParentLinked, opensLinking, phoneDigits, resendSeconds, rowSubtitle, scopeOf, showsParentAccess,
    unlinkKeepsPermission,
} from "./model.js";

const readStatus = (api) => api.request("/parent-approvals/my-status");

/**
 * Privacy's Parent access row (safety/privacy.js): `row()` is null until the
 * server has said this account has it, so it never flashes for an adult.
 *
 * @param {object} options
 * @param {() => boolean} options.current the same account is signed in and Privacy is open
 * @param {() => void} options.draw
 * @param {(slot: Element) => Promise<string|null>} [options.botCheck] app.js parentCodeCheck
 * @param {() => void} options.linked a parent was linked: the server set Add me and Message me
 */
export function parentAccessRow({ api, userId, current, draw, linked, botCheck = null }) {
    let status = null;
    let open = false;

    async function load() {
        // An older server, or a failed read: no row (as on the iPhone).
        const answer = await readStatus(api).catch(() => null);
        if (!current() || !answer) return;
        status = answer;
        draw();
    }

    async function openAccess(returnFocus) {
        if (open || !showsParentAccess(status)) return;
        open = true;
        const context = { api, userId, status, current, botCheck, changed(next) { status = this.status = next; draw(); } };
        try {
            await ensureStyles();
            if (!current()) return;
            if (opensLinking(status)) {
                if (await openLinking(context)) linked();
            } else await openDetail(context);
            returnFocus();
            if (current()) await load();
        } finally {
            open = false;
            returnFocus();
        }
    }

    return { load, open: openAccess, row: () => (showsParentAccess(status) ? { title: COPY.title, subtitle: rowSubtitle(status) } : null) };
}

const itemTiles = (items) => items.map((item) => h("li", { class: "privacy-row parents-fact" },
    h("span", { class: "privacy-row-icon" }, icon(item.icon)),
    h("span", { class: "privacy-row-text" }, h("strong", { text: item.title }), h("small", { text: item.detail }))));

/** A full screen like Privacy’s. Without a title of its own it is named by `label`. */
function screen({ title = "", label = "", leading, body }) {
    return h("dialog", { class: "privacy-screen parents-access", "aria-labelledby": title ? "parentAccessTitle" : null, "aria-label": label || null },
        h("div", { class: "privacy-screen-frame" },
            h("header", { class: `privacy-screen-header${title ? "" : " parents-bare-header"}` }, leading,
                title && h("h2", { id: "parentAccessTitle", tabindex: -1, "data-first-focus": true, text: title }), title && h("span", { "aria-hidden": "true" })),
            h("div", { class: "privacy-screen-body" }, body)));
}

// Link a parent --------------------------------------------------------------------

/** Resolves true once a parent was linked. */
async function openLinking(context) {
    const { api, current, botCheck } = context;
    const scope = scopeOf(context.status.parent_scope);
    const state = { step: "explain", phone: "", session: null, sentAt: 0, busy: false, error: "", done: false };
    let timer = null;
    const body = h("div", { class: "parents-link-flow" });
    // Empty, and not shown, unless the bot check needs a tap.
    const check = h("div", { class: "signup-turnstile", "aria-label": "Security verification" });
    const close = button({ class: "parents-text-button", text: COPY.close, on: { click: () => dialog.close() } });
    const dialog = screen({ label: COPY.phoneTitle, leading: close, body });

    const phone = h("input", { id: "parentLinkPhone", class: "sign-in-field", type: "tel", inputmode: "numeric", autocomplete: "off", maxlength: 14, placeholder: COPY.phonePlaceholder, "aria-label": COPY.phoneLabel, "aria-describedby": "parentLinkError" });
    const code = h("input", { id: "parentLinkCode", class: "sign-in-field sign-in-code-field", type: "text", inputmode: "numeric", autocomplete: "one-time-code", maxlength: 10, placeholder: COPY.codePlaceholder, "aria-label": COPY.codeLabel, "aria-describedby": "parentLinkError" });
    const agree = h("input", { type: "checkbox", id: "parentLinkAgree" });
    const error = h("p", { id: "parentLinkError", class: "parents-error-line", role: "alert" });
    const sendButton = button({ class: "primary-button", on: { click: () => void send() } });
    const linkButton = button({ class: "primary-button", on: { click: () => void confirm() } });
    const resend = button({ class: "parents-text-button", on: { click: () => void send({ again: true }) } });
    const attempts = h("p", { class: "parents-muted" });

    const heading = (title, subtitle) => h("div", { class: "parents-link-heading" }, h("h2", { tabindex: -1, text: title }), h("p", { text: subtitle }));
    const logo = () => h("img", { class: "parents-logo", src: "../assets/valid_logo.webp", alt: "", width: 964, height: 372, decoding: "async" });
    const steps = {
        explain: () => [
            logo(), heading(COPY.explainerTitle, COPY.phoneSubtitle(scope)),
            h("section", { class: "privacy-card parents-sees", "aria-labelledby": "parentsSees" }, h("h3", { id: "parentsSees", text: COPY.theySee }), h("ul", { class: "parents-list", role: "list" }, itemTiles(COPY.items(scope, { linking: true })))),
            h("p", { class: "parents-muted parents-centered", text: COPY.cannot(scope) }), h("p", { class: "parents-muted parents-centered", text: COPY.unlinkAnytime }),
            button({ class: "primary-button", text: COPY.continue, on: { click: () => go("phone") } }),
            button({ class: "parents-text-button is-quiet", text: COPY.notNow, on: { click: () => dialog.close() } }),
        ],
        phone: () => [logo(), heading(COPY.phoneTitle, COPY.phoneSubtitle(scope)), phone, h("p", { class: "parents-muted parents-centered", text: COPY.phoneNote }), sendButton, error],
        code: () => [
            heading(COPY.codeTitle, COPY.codeSubtitle(state.phone.slice(-4))), code,
            h("label", { class: "parents-check" }, agree, h("span", { text: COPY.acknowledgement })),
            linkButton, attempts, error, resend,
            button({ class: "parents-text-button", text: COPY.changePhone, on: { click: () => reset() } }),
        ],
    };

    function go(step) {
        clearInterval(timer);
        state.step = step;
        setError("");
        body.dataset.step = step;
        body.replaceChildren(...steps[step](), check);
        body.closest(".privacy-screen-body")?.scrollTo(0, 0);
        refresh();
        if (step === "code") countDown();
        ({ explain: body.querySelector("h2"), phone, code })[step].focus({ preventScroll: true });
    }

    function setError(text) { state.error = error.textContent = text; }

    function refresh() {
        sendButton.disabled = state.busy || phoneDigits(phone.value).length !== 10;
        sendButton.textContent = state.busy ? COPY.sending : COPY.sendCode;
        linkButton.disabled = state.busy || code.value.length < 4 || !agree.checked;
        linkButton.textContent = state.busy ? COPY.verifying : COPY.linkParent;
        agree.disabled = close.disabled = state.busy;
        const left = Number(state.session?.attempts_remaining);
        attempts.textContent = Number.isFinite(left) ? COPY.attemptsRemaining(left) : "";
    }

    function countDown() {
        const tick = () => {
            const left = resendSeconds(state.session, Date.now(), state.sentAt);
            resend.disabled = left > 0 || state.busy;
            resend.textContent = left > 0 ? COPY.resendIn(left) : COPY.resendCode;
        };
        tick();
        timer = setInterval(tick, 1000);
    }

    /** One request at a time. Null when the account changed or this closed meanwhile. */
    async function run(request, fallback) {
        if (state.busy) return null;
        state.busy = true;
        setError("");
        refresh();
        try {
            const answer = await request();
            return current() ? answer : null;
        } catch (failure) {
            if (current()) setError(errorText(failure, fallback));
            return null;
        } finally {
            state.busy = false;
            refresh();
        }
    }

    const post = (path, payload) => api.request(path, { method: "POST", body: JSON.stringify(payload) });

    async function send({ again = false } = {}) {
        const digits = again ? state.phone : phoneDigits(phone.value);
        if (digits.length !== 10) return;
        const session = await run(async () => {
            const token = await botCheck?.(check);
            // Closed, or another account signed in, during the check: no code is texted.
            if (!current() || !dialog.isConnected) return null;
            return post("/parent-links/phone/request", { phone_number: digits, ...(token ? { turnstile_token: token } : {}) });
        }, COPY.sendFailed);
        if (!session || !dialog.isConnected) return;
        Object.assign(state, { phone: digits, session, sentAt: Date.now() });
        code.value = "";
        go("code");
    }

    async function confirm() {
        if (linkButton.disabled) return;
        const next = await run(() => post("/parent-links/phone/confirm", { phone_number: state.phone, code: code.value, monitoring_acknowledged: true }), COPY.linkFailed);
        if (!next) return;
        state.done = true;
        context.changed(next);
        dialog.close();
    }

    function reset() {
        Object.assign(state, { phone: "", session: null });
        phone.value = code.value = "";
        agree.checked = false;
        go("phone");
    }

    phone.addEventListener("input", () => { phone.value = formatPhone(phone.value); setError(""); refresh(); });
    code.addEventListener("input", () => { code.value = code.value.replace(/\D/g, "").slice(0, 10); setError(""); refresh(); });
    agree.addEventListener("change", refresh);
    phone.addEventListener("keydown", (event) => { if (event.key === "Enter") void send(); });
    code.addEventListener("keydown", (event) => { if (event.key === "Enter") void confirm(); });
    dialog.addEventListener("cancel", (event) => { if (state.busy) event.preventDefault(); });

    const closed = present(dialog, { onClose: () => clearInterval(timer) });
    go("explain");
    await closed;
    return state.done;
}

// Linked, or an under-13 permission on file --------------------------------------------

async function openDetail(context) {
    const { api, current } = context;
    const state = { busy: false, error: "" };
    const body = h("div", { class: "parents-access-detail" });
    const dialog = screen({ title: COPY.title, leading: button({ class: "privacy-back", "aria-label": COPY.back, on: { click: () => dialog.close() } }, icon("back")), body });

    const action = (label, drawing, key, run) => button({ class: "privacy-row", data: { key }, disabled: state.busy, on: { click: run } },
        h("span", { class: "privacy-row-icon" }, icon(drawing)), h("span", { class: "privacy-row-text" }, h("strong", { text: label })),
        state.busy && h("span", { class: "feed-load-more-spinner", "aria-hidden": "true" }));

    function render() {
        const { status } = context;
        const linked = isParentLinked(status);
        const scope = scopeOf(status.parent_scope);
        const focused = body.contains(document.activeElement);
        body.replaceChildren(...[
            h("div", { class: "parents-access-who" },
                h("h3", {}, h("span", { class: "privacy-row-icon" }, icon("parent")), linked ? COPY.linkedSubtitle(status.phone_last4) : COPY.permission),
                h("p", { class: "parents-muted", text: linked ? COPY.whatTheySee : COPY.whatAParentSees })),
            h("ul", { class: "privacy-card parents-list", role: "list" }, itemTiles(COPY.items(scope))),
            h("p", { class: "privacy-footer", text: COPY.cannot(scope) }),
            awaitsUnlink(status) ? h("div", { class: "privacy-card" },
                h("p", { class: "parents-waiting", role: "status" }, h("span", { class: "privacy-row-icon" }, icon("hourglass")), COPY.waiting),
                action(COPY.cancelRequest, "cancel", "cancel", () => void change("DELETE", COPY.cancelFailed)))
                : status.can_unlink && h("div", { class: "privacy-card" }, action(COPY.askToUnlink, "personMinus", "ask", () => void ask())),
            state.error && errorLine(state.error),
            status.permission_status && unlinkKeepsPermission(status) && h("p", { class: "privacy-footer", text: COPY.keepsPermission }),
            status.permission_status && h("a", { class: "parents-link", href: SUPPORT_MAILTO, text: COPY.permissionHelp }),
        ].filter(Boolean));
        if (focused) body.querySelector("button")?.focus({ preventScroll: true });
    }

    async function ask() {
        if (await confirmSheet({ title: COPY.askTitle, message: COPY.askMessage, confirmLabel: COPY.ask, className: "privacy-confirm" }) && current()) await change("POST", COPY.askFailed);
    }

    async function change(method, fallback) {
        if (state.busy) return;
        Object.assign(state, { busy: true, error: "" });
        render();
        try {
            const next = await api.request("/parent-links/unlink-request", { method });
            if (current()) context.changed(next);
        } catch (failure) {
            state.error = errorText(failure, fallback);
        } finally {
            state.busy = false;
            if (current() && dialog.isConnected) render();
        }
    }

    render();
    await present(dialog);
}

// The Settings card's Privacy row -------------------------------------------------------

let labelledFor = null;

/**
 * ", parent access" on the profile's Privacy row, once per account and only
 * when the server offers it (SettingsPreferencesCard.privacySubtitle). app.js
 * rewrites that line with every /config, so it is put back each time.
 */
export async function labelPrivacyRow(api, userId) {
    if (labelledFor === userId) return;
    labelledFor = userId;
    const line = document.getElementById("privacyStatusText");
    const status = await readStatus(api).catch(() => null);
    if (!line || api.user?.id !== userId || !showsParentAccess(status)) return;
    const add = () => {
        if (api.user?.id !== userId) {
            labelledFor = null;
            return watcher.disconnect();
        }
        if (!line.querySelector("[data-parent-access]")) line.append(h("span", { data: { parentAccess: "" }, text: COPY.settingsSubtitle }));
    };
    const watcher = new MutationObserver(add);
    watcher.observe(line, { childList: true });
    add();
}
