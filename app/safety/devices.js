// Settings > Privacy > Devices (iOS DevicesView): where the account is logged
// in, this device first, and logging a device out. This device has no Log out
// here; it keeps the one in Settings. The code screen opens over the list.

import { canScan } from "../computer-sign-in/shared.js";
import { alertSheet, confirmSheet } from "../ui-dialogs.js";
import {
    ALL_OTHERS, DEVICES_COPY as COPY, codeMessage, confirmMessage, confirmTitle, createDevices, lastUsed, resendLabel,
} from "./devices-model.js";
import { PRIVACY_COPY } from "./privacy-model.js";
import { escapeHTML, svg } from "./privacy-shared.js";
import { ROW_ICONS, TIER_ICONS } from "./privacy-view.js";

const KIND_ICONS = {
    phone: svg('<rect x="6.5" y="2.5" width="11" height="19" rx="2.8"/><path d="M10.5 5.5h3"/>'),
    web: TIER_ICONS.everyone,
    older: svg('<path d="M3.5 12.5A8.5 8.5 0 1 0 5.6 6.6L3.5 9"/><path d="M3.5 4.5V9H8"/><path d="M12 7.5V12l3 2"/>'),
};
const SPINNER = '<span class="feed-load-more-spinner" aria-hidden="true"></span>';

const screenMarkup = ({ titleId, title, back, body = "" }) => `<div class="privacy-screen-frame">
    <header class="privacy-screen-header">
        <button class="privacy-back" type="button" data-devices-back aria-label="${back}">${ROW_ICONS.back}</button>
        <h2 id="${titleId}" tabindex="-1">${escapeHTML(title)}</h2>
        <span class="privacy-header-spacer" aria-hidden="true"></span>
    </header>
    <div class="privacy-screen-body">${body}</div>
</div>`;

function deviceMarkup(device, model) {
    const action = device.this_device ? ""
        : model.working === device ? `<span class="device-working">${SPINNER}</span>`
        : `<button class="device-log-out" type="button" data-device="${escapeHTML(device.id)}" aria-label="${escapeHTML(`${COPY.logOut}, ${device.name}`)}"${model.working ? " disabled" : ""}>${escapeHTML(COPY.logOut)}</button>`;
    return `<li class="privacy-row device-row" data-device-kind="${escapeHTML(device.kind)}">
        <span class="privacy-row-icon">${KIND_ICONS[device.kind] || KIND_ICONS.web}</span>
        <span class="privacy-row-text"><strong>${escapeHTML(device.name)}</strong><small>${escapeHTML(device.this_device ? COPY.thisDevice : lastUsed(device.last_used_at))}</small></span>
        ${action}
    </li>`;
}

function listMarkup(model, scans) {
    if (!model.page) {
        return model.loadFailed
            ? `<div class="privacy-card"><p class="privacy-error" role="alert">${escapeHTML(COPY.loadFailed)}</p><button class="secondary-button" type="button" data-devices-retry>${escapeHTML(COPY.tryAgain)}</button></div>`
            : `<p class="devices-loading" role="status">${SPINNER}<span class="visually-hidden">${escapeHTML(PRIVACY_COPY.loading)}</span></p>`;
    }
    return `<ul class="privacy-card devices-list" role="list"${model.working ? ' aria-busy="true"' : ""}>${[model.thisDevice, ...model.others].map((device) => deviceMarkup(device, model)).join("")}</ul>
        ${model.offersAllOthers ? `<button class="secondary-button" type="button" data-devices-all${model.working ? " disabled" : ""}>${escapeHTML(COPY.logOutAll)}</button>` : ""}
        <p class="privacy-footer">${escapeHTML(model.others.length ? COPY.footer : COPY.onlyHere)}</p>
        ${scans ? `<button class="primary-button" type="button" data-devices-scan>${escapeHTML(COPY.scan)}</button>` : ""}`;
}

/** @param {{ api: object, userId: string, returnFocus?: () => void }} options */
export function openDevices({ api, userId, returnFocus = () => {} }) {
    const open = document.querySelector("dialog.devices-screen");
    if (open) return void open.focus();
    const revision = api.sessionRevision;
    const dialog = document.createElement("dialog");
    dialog.className = "privacy-screen devices-screen";
    dialog.setAttribute("aria-labelledby", "devicesTitle");
    dialog.innerHTML = screenMarkup({ titleId: "devicesTitle", title: COPY.title, back: "Back to Privacy" });
    const body = dialog.querySelector(".privacy-screen-body");
    let codeScreen = null;

    const model = createDevices({
        request: (path, options) => api.request(path, options),
        current: () => api.user?.id === userId && api.sessionRevision === revision,
        changed,
        loggedOut: () => window.ValidPreferences?.haptic?.("success"),
    });

    function draw() {
        const focused = body.contains(document.activeElement);
        body.innerHTML = listMarkup(model, canScan(api));
        // The tapped Log out is a spinner now, or its device is gone.
        if (focused) dialog.querySelector("#devicesTitle").focus({ preventScroll: true });
    }

    function changed() {
        if (!dialog.open) return;
        draw();
        if (model.codeTarget && !codeScreen) {
            codeScreen = openCodeScreen(model, () => {
                codeScreen = null;
                if (dialog.open) dialog.querySelector("#devicesTitle").focus({ preventScroll: true });
            });
        }
        else if (!model.codeTarget) codeScreen?.close();
        codeScreen?.refresh();
        // On the code screen it is a line under the field instead.
        if (model.error && !model.codeTarget) {
            void alertSheet({ title: COPY.alertTitle, message: model.error });
            model.error = "";
        }
    }

    /** Log out this device?, or that a text code comes first. */
    async function confirm(target) {
        const { last4 } = model;
        const needsCode = model.needsCode(target);
        if (await confirmSheet({
            title: confirmTitle(target), message: confirmMessage(target, { needsCode, last4 }),
            confirmLabel: needsCode ? COPY.textMe : COPY.logOut, destructive: !needsCode, className: "privacy-confirm devices-confirm",
        }) && dialog.open) await model.logOut(target);
    }

    /** The computer that just signed in is in the list when the scanner closes. */
    async function scan() {
        try {
            const { openScanner } = await import("../computer-sign-in/scanner.js");
            if (dialog.open) await openScanner({ api, returnFocus: () => { if (dialog.open) void model.load(); } });
        } catch (_) { /* Offline: the next tap tries again. */ }
    }

    dialog.addEventListener("click", (event) => {
        const { target } = event;
        if (target.closest("[data-devices-scan]")) return void scan();
        if (target.closest("[data-devices-back]")) return void dialog.close();
        if (target.closest("[data-devices-retry]")) return void model.load();
        if (target.closest("[data-devices-all]")) return void confirm(ALL_OTHERS);
        const id = target.closest("[data-device]")?.dataset.device;
        const device = id && model.others.find((other) => String(other.id) === id);
        if (device) void confirm(device);
    });
    dialog.addEventListener("close", () => {
        codeScreen?.close();
        dialog.remove();
        returnFocus();
    }, { once: true });

    draw();
    document.body.append(dialog);
    dialog.showModal();
    dialog.querySelector("#devicesTitle").focus({ preventScroll: true });
    void model.load();
}

/** The code we texted, then Log out (iOS DeviceCodeScreen). Closing it forgets the code. */
function openCodeScreen(model, closed) {
    const dialog = document.createElement("dialog");
    dialog.className = "privacy-screen devices-code-screen";
    dialog.setAttribute("aria-labelledby", "devicesCodeTitle");
    dialog.innerHTML = screenMarkup({
        titleId: "devicesCodeTitle", title: COPY.codeTitle, back: "Back to Devices",
        body: `<form class="devices-code">
            <p class="devices-code-message">${escapeHTML(codeMessage(model.last4))}</p>
            <input type="text" inputmode="numeric" autocomplete="one-time-code" maxlength="10" placeholder="${COPY.codeField}" aria-label="${COPY.codeField}" aria-describedby="devicesCodeError">
            <p class="privacy-error" id="devicesCodeError" role="alert"></p>
            <button class="danger-button" type="submit"></button>
            <button class="devices-resend" type="button"></button>
        </form>`,
    });
    const code = dialog.querySelector("input");
    const error = dialog.querySelector("#devicesCodeError");
    const submit = dialog.querySelector(".danger-button");
    const resend = dialog.querySelector(".devices-resend");

    /** Counts down until another code can be texted. */
    function countDown() {
        const wait = model.resendWait();
        resend.textContent = resendLabel(wait);
        resend.disabled = wait > 0 || Boolean(model.working);
    }
    function refresh() {
        error.textContent = model.error;
        submit.disabled = !model.canSubmit(code.value);
        if (model.working) submit.innerHTML = SPINNER;
        else submit.textContent = COPY.logOut;
        submit.setAttribute("aria-label", COPY.logOut);
        countDown();
    }

    code.addEventListener("input", () => {
        code.value = code.value.replace(/\D/g, "").slice(0, 10);
        refresh();
    });
    dialog.querySelector("form").addEventListener("submit", (event) => {
        event.preventDefault();
        void model.submitCode(code.value);
    });
    resend.addEventListener("click", () => void model.resendCode());
    dialog.querySelector("[data-devices-back]").addEventListener("click", () => dialog.close());
    const timer = setInterval(countDown, 1000);
    dialog.addEventListener("close", () => {
        clearInterval(timer);
        model.closeCode();
        dialog.remove();
        closed();
    }, { once: true });

    refresh();
    document.body.append(dialog);
    dialog.showModal();
    code.focus({ preventScroll: true });
    return { refresh, close: () => { if (dialog.open) dialog.close(); } };
}
