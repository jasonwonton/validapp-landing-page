// Under-13 parent approval on the web, at parity with iOS ParentApprovalView
// and ParentApprovalModel: intro, the server's notice with the consent tick,
// the optional parent number and its code, the approval photo (a live
// camera, never a file picker), and the outcomes. Nothing here creates an
// account: an approved request's token goes back to sign-up, which sends it
// as `parental_approval_token`.
//
// Loaded only when the under-13 switch is on (app.js UNDER_13_WEB_SIGNUP,
// OFF; or the localhost demo with ?under13=1). With the switch off this
// module is never imported and no /parent-approvals request is ever made.

import { createFeatureRequest } from "../../feature-request.js";
import {
    confirmParentCode, fetchApprovalStatus, fetchPolicy, requestParentCode, startApproval, uploadApprovalPhoto,
} from "./api.js";
import { createApprovalCamera } from "./camera.js";
import {
    COPY, UNDER_THIRTEEN_AGE, errorMessage, isExpiredRefusal, newApprovalToken, noticeCards, phoneDigits,
    photoOutcome, stepForStatus,
} from "./model.js";
import { frameMarkup, stepMarkup } from "./view.js";

function ensureStylesheet() {
    const existing = document.querySelector("link[data-parent-approval-styles]");
    if (existing) return existing.sheet ? Promise.resolve() : new Promise((resolve) => existing.addEventListener("load", resolve, { once: true }));
    const link = document.createElement("link");
    link.rel = "stylesheet";
    link.href = new URL("./styles.css", import.meta.url).href;
    link.dataset.parentApprovalStyles = "";
    const loaded = new Promise((resolve) => {
        link.addEventListener("load", resolve, { once: true });
        link.addEventListener("error", resolve, { once: true });
    });
    document.head.append(link);
    return loaded;
}

function formatPhone(value) {
    const digits = phoneDigits(value);
    if (digits.length < 4) return digits;
    if (digits.length < 7) return `(${digits.slice(0, 3)}) ${digits.slice(3)}`;
    return `(${digits.slice(0, 3)}) ${digits.slice(3, 6)}-${digits.slice(6)}`;
}

/**
 * @param {object} options
 * @param {() => object} options.getAPI
 * @param {boolean} options.demoMode
 * @param {() => string} options.getInstallId the same device installation id sign-up sends
 * @param {(slot: Element) => Promise<string|null>} [options.botCheck] app.js parentCodeCheck
 * @param {(approval: { token: string, age: number, parentDigits: string|null }) => void} options.onApproved
 * @param {() => void} options.onBackToAge
 */
export function createParentApproval({ getAPI, demoMode, getInstallId, botCheck = null, onApproved, onBackToAge }) {
    const request = createFeatureRequest({ getAPI, demoMode, loadDemo: () => import("./demo.js") });
    const camera = createApprovalCamera();
    let dialog = null;
    let state = null;
    let resendTimer = null;

    function fresh() {
        if (state?.photoURL) URL.revokeObjectURL(state.photoURL);
        state = {
            copy: COPY, step: "intro", token: newApprovalToken(), age: UNDER_THIRTEEN_AGE,
            policy: null, cards: [], consent: false, hasRequest: false,
            phone: "", phoneDisplay: "", code: "", codeSession: null, resendSeconds: 0,
            codeForPhoto: false, confirmedForPhoto: false, verifiedParentDigits: null,
            photoBlob: null, photoURL: null, cameraOpen: false, cameraReady: false,
            monitoring: false, reason: null, error: null, busy: false,
        };
    }

    function ensureDialog() {
        if (dialog) return dialog;
        dialog = document.createElement("dialog");
        dialog.id = "parentApprovalDialog";
        dialog.className = "signup-flow parent-approval-flow";
        dialog.setAttribute("aria-labelledby", "parentApprovalTitle");
        dialog.innerHTML = frameMarkup(COPY);
        document.body.append(dialog);
        dialog.addEventListener("cancel", (event) => { event.preventDefault(); back(); });
        dialog.addEventListener("click", (event) => {
            const target = event.target.closest("[data-pa-action]");
            if (!target || target.disabled) return;
            void act(target.dataset.paAction, target);
        });
        dialog.addEventListener("input", (event) => {
            if (event.target.id === "parentApprovalPhone") {
                state.phoneDisplay = formatPhone(event.target.value);
                state.phone = phoneDigits(event.target.value);
                if (event.target.value !== state.phoneDisplay) event.target.value = state.phoneDisplay;
            } else if (event.target.id === "parentApprovalCode") {
                state.code = event.target.value.replace(/\D/g, "").slice(0, 10);
                if (event.target.value !== state.code) event.target.value = state.code;
            }
        });
        dialog.addEventListener("keydown", (event) => {
            if (event.key !== "Enter" || !event.target.matches("input")) return;
            event.preventDefault();
            void act(event.target.id === "parentApprovalCode" ? "confirm-code" : "send-code");
        });
        return dialog;
    }

    function render({ focus = false } = {}) {
        const { body, actions } = stepMarkup(state);
        const bodyElement = dialog.querySelector("[data-pa-body]");
        bodyElement.innerHTML = body;
        dialog.querySelector("[data-pa-actions]").innerHTML = actions;
        dialog.dataset.step = state.step;
        if (focus) {
            bodyElement.scrollTop = 0;
            dialog.querySelector("#parentApprovalPhone, #parentApprovalCode")?.focus({ preventScroll: true });
        }
        if (state.cameraOpen && !state.photoURL) {
            const video = dialog.querySelector("[data-pa-video]");
            if (video && !camera.live) void startCamera(video);
        }
    }

    function go(step) {
        state.step = step;
        state.error = null;
        render({ focus: true });
    }

    /** One request at a time; a failure shows iOS's words under the step. */
    async function run(action, fallback) {
        if (state.busy) return;
        const asked = state;
        state.busy = true;
        state.error = null;
        render();
        try {
            await action();
        } catch (error) {
            // Started over during the bot check (up to 30 s): not this request's screen any more.
            if (state !== asked) return;
            state.error = errorMessage(error, fallback);
            if (isExpiredRefusal(error)) {
                try { applyStatus(await fetchApprovalStatus(request, state.token)); } catch (_) { /* Keep the error. */ }
            }
        } finally {
            if (state === asked) {
                state.busy = false;
                render();
            }
        }
    }

    function applyStatus(result) {
        state.monitoring = result?.monitoring === true;
        state.reason = result?.reason || null;
        const step = stepForStatus(result?.status);
        if (step === "needsPhoto" || step === "photo") state.consent = true;
        state.step = step;
        if (step !== "photo") state.error = null;
    }

    async function openRequestIfNeeded() {
        if (state.hasRequest) return;
        await startApproval(request, state.token, { age: state.age, deviceInstallationId: getInstallId(), noticeVersion: state.policy.version });
        state.hasRequest = true;
    }

    async function sendParentCode() {
        const { token, phone } = state;
        const check = await botCheck?.(dialog.querySelector("[data-pa-check]"));
        // Left during the check: no code is texted.
        if (!dialog.open || state.token !== token) throw new Error("Left");
        return requestParentCode(request, token, phone, check);
    }

    function startResendCountdown(availableAt) {
        clearInterval(resendTimer);
        const parsed = Date.parse(availableAt || "");
        const readyAt = Number.isFinite(parsed) ? parsed : Date.now() + 60_000;
        const tick = () => {
            state.resendSeconds = Math.max(0, Math.ceil((readyAt - Date.now()) / 1000));
            const button = dialog?.querySelector('[data-pa-action="resend"]');
            if (button) {
                button.disabled = state.busy || state.resendSeconds > 0;
                button.textContent = state.resendSeconds > 0 ? COPY.resendIn(state.resendSeconds) : COPY.resendCode;
            }
            if (!state.resendSeconds) clearInterval(resendTimer);
        };
        tick();
        resendTimer = setInterval(tick, 1000);
    }

    async function startCamera(video) {
        state.cameraReady = false;
        try {
            await camera.start(video);
            if (!state.cameraOpen) return camera.stop();
            state.cameraReady = true;
            const shutter = dialog.querySelector('[data-pa-action="shutter"]');
            if (shutter) shutter.disabled = false;
        } catch (error) {
            state.cameraOpen = false;
            state.error = error.message || COPY.cameraUnavailable;
            render();
        }
    }

    function openCamera() {
        if (!navigator.mediaDevices?.getUserMedia) {
            state.error = COPY.cameraUnavailable;
            render();
            return;
        }
        if (state.photoURL) URL.revokeObjectURL(state.photoURL);
        state.photoBlob = null;
        state.photoURL = null;
        state.error = null;
        state.cameraOpen = true;
        state.step = "photo";
        render();
    }

    function closeCamera() {
        camera.stop();
        state.cameraOpen = false;
        state.cameraReady = false;
    }

    function back() {
        if (state.cameraOpen) {
            closeCamera();
            render();
            return;
        }
        close();
        onBackToAge();
    }

    async function act(action, target) {
        switch (action) {
        case "back": return back();
        case "back-to-age": close(); return onBackToAge();
        case "parent-here": if (state.policy?.enabled === true) go("notice"); return;
        case "consent":
            state.consent = target.checked;
            dialog.querySelector('[data-pa-action="agree"]').disabled = !state.consent;
            return;
        case "agree":
            if (!state.consent || state.policy?.enabled !== true) return;
            return run(async () => {
                await openRequestIfNeeded();
                state.step = "monitoring";
            });
        case "send-code":
            if (state.phone.length !== 10) {
                state.error = COPY.tenDigits;
                return render();
            }
            return run(async () => {
                state.codeSession = await sendParentCode();
                state.code = "";
                state.step = "code";
                startResendCountdown(state.codeSession?.resend_available_at);
            });
        case "resend":
            return run(async () => {
                state.codeSession = await sendParentCode();
                state.code = "";
                startResendCountdown(state.codeSession?.resend_available_at);
            });
        case "confirm-code":
            if (state.code.length < 4 || state.code.length > 10) {
                state.error = COPY.enterCode;
                return render();
            }
            return run(async () => {
                await confirmParentCode(request, state.token, state.phone, state.code);
                clearInterval(resendTimer);
                state.monitoring = true;
                state.verifiedParentDigits = state.phone.slice(-10);
                state.phone = "";
                state.phoneDisplay = "";
                state.code = "";
                state.confirmedForPhoto = state.codeForPhoto;
                state.codeForPhoto = false;
                state.step = "photo";
            });
        case "change-phone":
            clearInterval(resendTimer);
            return go(state.codeForPhoto ? "parentPhone" : "monitoring");
        case "skip":
            state.monitoring = false;
            return go("photo");
        case "open-camera": return openCamera();
        case "shutter":
            try {
                const photo = await camera.capture();
                state.photoBlob = photo.blob;
                state.photoURL = photo.url;
                state.cameraOpen = false;
                state.cameraReady = false;
                state.error = null;
            } catch (error) {
                closeCamera();
                state.error = error.message || COPY.cameraUnavailable;
            }
            return render();
        case "use-photo":
            if (!state.photoBlob || !state.consent || state.policy?.enabled !== true) return;
            return run(async () => {
                await openRequestIfNeeded();
                const result = await uploadApprovalPhoto(request, state.token, state.photoBlob);
                if (state.photoURL) URL.revokeObjectURL(state.photoURL);
                state.photoBlob = null;
                state.photoURL = null;
                state.confirmedForPhoto = false;
                const outcome = photoOutcome(result);
                if (outcome === "parentCode") state.step = "needsParentCode";
                else if (outcome === "retake") {
                    state.reason = result.reason || null;
                    state.step = "needsPhoto";
                } else applyStatus(result);
            });
        case "retake":
            state.codeForPhoto = false;
            return openCamera();
        case "retake-instead":
            state.codeForPhoto = false;
            return openCamera();
        case "confirm-parent":
            state.codeForPhoto = true;
            state.code = "";
            return go("parentPhone");
        case "approved": {
            const approval = { token: state.token, age: state.age, parentDigits: state.verifiedParentDigits };
            close();
            return onApproved(approval);
        }
        case "start-over":
            close();
            fresh();
            return onBackToAge();
        default:
        }
    }

    function close() {
        closeCamera();
        clearInterval(resendTimer);
        if (dialog?.open) dialog.close();
    }

    return {
        /** Opens the flow over sign-up (a fresh request each time it isn't already approved). */
        async open() {
            ensureDialog();
            if (!state || state.step === "declined") fresh();
            dialog.showModal();
            render({ focus: true });
            if (!state.policy) {
                await run(async () => {
                    state.policy = await fetchPolicy(request);
                    state.cards = noticeCards(state.policy);
                });
            }
        },
        close,
        /** Forget the request (sign-up started over or signed out). */
        reset() {
            close();
            if (state?.photoURL) URL.revokeObjectURL(state.photoURL);
            state = null;
        },
    };
}

export async function loadParentApproval(options) {
    await ensureStylesheet();
    return createParentApproval(options);
}
