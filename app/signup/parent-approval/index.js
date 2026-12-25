// Under-13 parent approval on the web, at parity with iOS ParentApprovalView,
// ParentApprovalModel and ParentViewOfferView. In order: the child hands the
// phone over (intro), the server's notice with the consent tick, and a photo
// that clearly shows an adult (a live camera, never a file picker), or a
// retake. Nothing here creates an account: the approved request's token goes
// back to sign-up, which goes on as for everyone, with the child's own number.
// Once the account exists, sign-up opens this again for the last, optional
// step: a parent's own number for the read-only view.
//
// Loaded only when the under-13 switch is on (app.js UNDER_13_WEB_SIGNUP,
// OFF; or the localhost demo with ?under13=1). With the switch off this
// module is never imported and no /parent-approvals request is ever made.

import { createFeatureRequest } from "../../feature-request.js";
import { confirmViewCode, fetchApprovalStatus, fetchPolicy, requestViewCode, startApproval, uploadApprovalPhoto } from "./api.js";
import { createApprovalCamera } from "./camera.js";
import {
    COPY, UNDER_THIRTEEN_AGE, errorMessage, formatPhone, isOpen, isSettledRefusal, isWholeCode, isWholeNumber,
    newApprovalToken, noticeCards, phoneDigits, previousStep, stepForStatus,
} from "./model.js";
import { createReceipt } from "./receipt.js";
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

/**
 * @param {object} options
 * @param {() => object} options.getAPI
 * @param {boolean} options.demoMode
 * @param {() => string} options.getInstallId the same device installation id sign-up sends
 * @param {(slot: Element) => Promise<string|null>} [options.botCheck] app.js parentCodeCheck
 * @param {(approval: { token: string, age: number }) => void} options.onApproved
 * @param {() => void} options.onViewDone the last step is over, with or without a number
 * @param {() => void} options.onBackToAge
 */
export function createParentApproval({ getAPI, demoMode, getInstallId, botCheck = null, onApproved, onViewDone, onBackToAge }) {
    const request = createFeatureRequest({ getAPI, demoMode, loadDemo: () => import("./demo.js") });
    const camera = createApprovalCamera();
    const receipt = createReceipt();
    let dialog = null;
    let state = null;
    let resendTimer = null;
    let shown = false;
    let opening = false;

    /** A new request, the one this browser already opened (`saved`), or the approval of the account just made (`child`). */
    function fresh({ saved = null, child = null, during = false, policy = state?.policy || null } = {}) {
        if (state?.photoURL) URL.revokeObjectURL(state.photoURL);
        const known = saved || child;
        state = {
            copy: COPY, step: child ? "monitoring" : saved ? "loading" : "intro", token: known?.token || newApprovalToken(), age: saved?.age || UNDER_THIRTEEN_AGE,
            policy, open: isOpen(policy), cards: noticeCards(policy), consent: false, hasRequest: Boolean(known), during,
            childPhone: child?.phone || null, phone: "", phoneDisplay: "", code: "", codeSession: null, resendSeconds: 0,
            photoBlob: null, photoURL: null, cameraOpen: false, cameraReady: false,
            reason: null, error: null, busy: false, visit: 0,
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
        // Android's Back closes a dialog the second time in a row, whatever
        // cancel says: come back one step earlier, never to a blank sign-up.
        dialog.addEventListener("close", () => {
            if (!shown || dialog.open) return;
            dialog.showModal();
            back();
        });
        dialog.addEventListener("click", (event) => {
            const target = event.target.closest("[data-pa-action]");
            if (!target || target.disabled) return;
            void act(target.dataset.paAction, target);
        });
        dialog.addEventListener("input", (event) => {
            const field = event.target;
            if (field.id === "parentApprovalPhone") {
                const digits = phoneDigits(field.value);
                // What was wrong was about the number before.
                if (digits !== state.phone) clearError();
                state.phone = digits;
                state.phoneDisplay = formatPhone(digits);
                if (field.value !== state.phoneDisplay) field.value = state.phoneDisplay;
                setReady("send-code", isWholeNumber(state));
                // The keypad covers the button (PhoneNumberEntryForm puts it away too).
                if (isWholeNumber(state) && matchMedia("(pointer: coarse)").matches) field.blur();
            } else if (field.id === "parentApprovalCode") {
                state.code = field.value.replace(/\D/g, "").slice(0, 10);
                if (field.value !== state.code) field.value = state.code;
                setReady("confirm-code", isWholeCode(state));
            }
        });
        dialog.addEventListener("keydown", (event) => {
            if (event.key !== "Enter" || !event.target.matches("#parentApprovalPhone, #parentApprovalCode")) return;
            event.preventDefault();
            void act(event.target.id === "parentApprovalCode" ? "confirm-code" : "send-code");
        });
        // The keyboard covers half the screen: keep the field above it.
        window.visualViewport?.addEventListener("resize", () => {
            if (dialog.open) dialog.querySelector("input:focus")?.scrollIntoView({ block: "center" });
        });
        return dialog;
    }

    function setReady(action, ready) {
        const button = dialog.querySelector(`[data-pa-action="${action}"]`);
        if (button) button.disabled = state.busy || !ready;
    }

    function clearError() {
        state.error = null;
        dialog.querySelector("#parentApprovalError")?.setAttribute("hidden", "");
        dialog.querySelector("#parentApprovalPhone")?.removeAttribute("aria-invalid");
    }

    function render({ focus = false } = {}) {
        const { body, actions } = stepMarkup(state);
        const bodyElement = dialog.querySelector("[data-pa-body]");
        const focused = document.activeElement?.dataset?.paAction || document.activeElement?.id;
        bodyElement.innerHTML = body;
        dialog.querySelector("[data-pa-actions]").innerHTML = actions;
        dialog.dataset.step = state.step;
        // No Back once the account exists, as in the rest of sign-up.
        dialog.querySelector(".signup-back-button").classList.toggle("hidden", state.step === "monitoring");
        dialog.querySelector(".signup-back-button").setAttribute("aria-label", previousStep(state.step) || state.cameraOpen || state.photoURL ? COPY.back : COPY.backToAge);
        if (focus) {
            bodyElement.scrollTop = 0;
            // The code's field, or the new screen's title for a screen reader. Not the
            // optional number's: the keypad would come up over it (ParentViewOfferForm).
            (dialog.querySelector("#parentApprovalCode") || dialog.querySelector("#parentApprovalTitle"))?.focus({ preventScroll: true });
        } else if (focused) dialog.querySelector(`[data-pa-action="${focused}"], #${focused}`)?.focus({ preventScroll: true });
        if (state.cameraOpen && !state.photoURL) {
            const video = dialog.querySelector("[data-pa-video]");
            if (video && !camera.live) void startCamera(video);
        }
        // Larger text can push what went wrong under the docked buttons.
        if (state.error) dialog.querySelector("#parentApprovalError")?.scrollIntoView({ block: "nearest" });
    }

    /** Shows a step. An answer still on its way to the last one no longer moves the screen. */
    function go(step) {
        state.visit += 1;
        state.busy = false;
        state.error = null;
        if (step === "monitoring") {
            clearInterval(resendTimer);
            state.code = "";
        }
        state.step = step;
        render({ focus: true });
    }

    /**
     * One request at a time. `action` answers the next step (or nothing to
     * stay); a failure shows iOS's words under this one.
     */
    async function run(action) {
        if (state.busy) return;
        const asked = state;
        const visit = state.visit += 1;
        const here = () => state === asked && state.visit === visit;
        state.busy = true;
        state.error = null;
        render();
        try {
            const step = await action(here);
            if (here() && step) go(step);
        } catch (error) {
            // Left during the request: not that screen any more.
            if (!here()) return;
            state.error = errorMessage(error);
            // Refused because the request is over (approved, expired): show that instead.
            if (!state.childPhone && state.hasRequest && isSettledRefusal(error)) {
                const result = await fetchApprovalStatus(request, state.token).catch(() => null);
                if (here() && result && stepForStatus(result.status) !== "photo") go(applyStatus(result));
            }
        } finally {
            if (here()) {
                state.busy = false;
                render();
            }
        }
    }

    /** What the server says of the request, and the step for it. */
    function applyStatus(result) {
        state.reason = result?.reason || null;
        const step = stepForStatus(result?.status);
        if (step === "needsPhoto" || step === "photo") state.consent = true;
        if (step === "declined") receipt.forget();
        return step;
    }

    async function loadPolicy() {
        state.policy = await fetchPolicy(request);
        state.open = isOpen(state.policy);
        state.cards = noticeCards(state.policy);
    }

    async function openRequestIfNeeded(here) {
        if (state.hasRequest) return;
        const check = await checked(here);
        await startApproval(request, state.token, { age: state.age, deviceInstallationId: getInstallId(), noticeVersion: state.policy.version }, check);
        state.hasRequest = true;
        receipt.save(state);
    }

    /** The bot check on this screen. Left during it: nothing is sent. */
    async function checked(here) {
        const check = await botCheck?.(dialog.querySelector("[data-pa-check]"));
        if (!dialog.open || !here()) throw new Error("Left");
        return check || null;
    }

    /** Texts the parent a code, unless the number was confirmed before (another tab, an answer that was lost). */
    async function sendCode(here) {
        const check = await checked(here);
        const session = await requestViewCode(request, state.token, state.phone, check);
        if (!here()) return null;
        if (session?.is_approved === true) {
            viewDone();
            return null;
        }
        state.codeSession = session;
        state.code = "";
        startResendCountdown(session?.resend_available_at);
        return state.step === "monitoringCode" ? null : "monitoringCode";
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
            if (!state?.cameraOpen) return camera.stop();
            state.cameraReady = true;
            const shutter = dialog.querySelector('[data-pa-action="shutter"]');
            if (shutter) shutter.disabled = false;
        } catch (error) {
            if (!state?.cameraOpen) return;
            state.cameraOpen = false;
            state.error = error.message || COPY.cameraUnavailable;
            render();
        }
    }

    function dropPhoto() {
        if (state.photoURL) URL.revokeObjectURL(state.photoURL);
        state.photoBlob = null;
        state.photoURL = null;
    }

    function openCamera() {
        dropPhoto();
        go("photo");
        if (!navigator.mediaDevices?.getUserMedia) state.error = COPY.cameraUnavailable;
        else state.cameraOpen = true;
        render();
    }

    function closeCamera() {
        camera.stop();
        if (!state) return;
        state.cameraOpen = false;
        state.cameraReady = false;
    }

    function back() {
        if (state.cameraOpen || state.photoURL) {
            closeCamera();
            dropPhoto();
            return go("photo");
        }
        const step = previousStep(state.step);
        if (step) return go(step);
        leave();
    }

    /** Back to the age step; the request is kept. After the account: on to its welcome. */
    function leave() {
        if (state.step === "monitoring") return viewDone();
        close();
        state.visit += 1;
        state.busy = false;
        onBackToAge();
    }

    /** The phone is the child's again: on with sign-up. */
    function finish() {
        close();
        onApproved({ token: state.token, age: state.age });
    }

    /** The last step is over, with or without a number. */
    function viewDone() {
        state.visit += 1;
        close();
        onViewDone();
    }

    /** Reads a request opened here before: its screen, or a new request once it is over. */
    async function resume(known = null) {
        await run(async (here) => {
            const [result] = await Promise.all([known || fetchApprovalStatus(request, state.token), state.policy || loadPolicy()]);
            if (!here()) return null;
            const step = applyStatus(result);
            // From a later step of sign-up, one that is over says so.
            if (step !== "declined" || state.during) return step;
            fresh();
            render({ focus: true });
            return null;
        });
    }

    async function act(action, target) {
        switch (action) {
        case "back": return back();
        case "back-to-age": return leave();
        case "resume": return resume();
        case "parent-here":
            // The notice didn't load the first time (offline): again.
            if (!state.policy) return run(async () => { await loadPolicy(); return state.open ? "notice" : null; });
            if (state.open) go("notice");
            return;
        case "consent":
            state.consent = target.checked;
            dialog.querySelector('[data-pa-action="agree"]').disabled = !state.consent;
            return;
        case "agree":
            if (!state.consent || !state.open) return;
            return run(async (here) => { await openRequestIfNeeded(here); return "photo"; });
        case "open-camera": case "retake": return openCamera();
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
            return render({ focus: true });
        case "use-photo":
            if (!state.photoBlob || !state.consent || !state.open) return;
            return run(async (here) => {
                await openRequestIfNeeded(here);
                const check = await checked(here);
                const result = await uploadApprovalPhoto(request, state.token, state.photoBlob, check);
                if (!here()) return null;
                dropPhoto();
                if (result?.check !== "retake") return applyStatus(result);
                state.reason = result.reason || null;
                return "needsPhoto";
            });
        case "send-code":
            if (!isWholeNumber(state)) return;
            if (state.phone === state.childPhone) {
                state.error = COPY.childNumber;
                return render();
            }
            return run(sendCode);
        case "resend": return run(sendCode);
        case "change-phone": return go("monitoring");
        case "confirm-code":
            if (!isWholeCode(state)) return;
            return run(async (here) => {
                await confirmViewCode(request, state.token, state.phone, state.code);
                if (here()) viewDone();
                return null;
            });
        case "approved": return finish();
        case "skip": return viewDone();
        case "start-over":
            receipt.forget();
            fresh();
            return leave();
        default:
        }
    }

    function show() {
        shown = true;
        dialog.showModal();
        render({ focus: true });
    }

    function close() {
        closeCamera();
        clearInterval(resendTimer);
        shown = false;
        if (dialog?.open) dialog.close();
    }

    return {
        /**
         * Opens the flow over sign-up, at the step it was left on.
         * `still`: nobody asked; a request this browser kept comes back by
         * itself while that holds, unless it is over or the server can't say.
         * `ended`: the approval sign-up holds, refused with the account: its state now.
         * `child`: { token, phone } of the account just made, for the last step.
         */
        async open({ still = null, ended = null, child = null } = {}) {
            if (dialog?.open || opening || (still && !still())) return;
            ensureDialog();
            if (child) {
                fresh({ child });
                return show();
            }
            if (ended) fresh({ saved: ended, during: true });
            else if (!state || state.step === "declined") fresh({ saved: receipt.read() });
            let result = null;
            if (still) {
                opening = true;
                result = await fetchApprovalStatus(request, state.token).catch(() => null);
                opening = false;
                if (!state) return;
                if (!result || applyStatus(result) === "declined" || !still()) {
                    state = null;
                    return;
                }
            }
            show();
            if (state.step === "loading") return resume(result);
            if (!state.policy) await run(async () => { await loadPolicy(); return null; });
        },
        close,
        /** Forget the request on screen (sign-up started over or signed out). `receipt`: also what this browser keeps of it. */
        reset({ receipt: kept = false } = {}) {
            close();
            if (state?.photoURL) URL.revokeObjectURL(state.photoURL);
            state = null;
            if (kept) receipt.forget();
        },
    };
}

export async function loadParentApproval(options) {
    await ensureStylesheet();
    return createParentApproval(options);
}
