// Under-13 parent approval on the web, at parity with iOS ParentApprovalView
// and ParentApprovalModel. In order: the child hands the phone over (intro),
// the server's notice with the consent tick, the approval photo (a live
// camera, never a file picker), the parent's phone when the server asks for
// it, then the child's own number and its code. Nothing here creates an
// account: the approved request's token and the child's number go back to
// sign-up, which sends them with the account. Once that exists, sign-up opens
// this again for the last, optional step: a parent's number for the read-only
// view, unless one was confirmed on the way.
//
// Loaded only when the under-13 switch is on (app.js UNDER_13_WEB_SIGNUP,
// OFF; or the localhost demo with ?under13=1). With the switch off this
// module is never imported and no /parent-approvals request is ever made.

import { createFeatureRequest } from "../../feature-request.js";
import {
    cancelApproval, childNumber, fetchApprovalStatus, fetchPolicy, parentNumber, startApproval, uploadApprovalPhoto, viewNumber,
} from "./api.js";
import { createApprovalCamera } from "./camera.js";
import {
    COPY, UNDER_THIRTEEN_AGE, errorMessage, formatPhone, isOpen, isSameNumberRefusal, isSettledRefusal,
    newApprovalToken, noticeCards, numberRefusal, phoneDigits, photoOutcome, previousStep, statusStepFor, stepForStatus,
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

/** The phone screens: whose number, and the screen its code goes on. */
const NUMBERS = {
    parentPhone: { code: "parentCode", routes: parentNumber },
    childPhone: { code: "childCode", routes: childNumber },
    monitoring: { code: "monitoringCode", routes: viewNumber },
};
const PHONE_OF = Object.fromEntries(Object.entries(NUMBERS).map(([phone, { code }]) => [code, phone]));

/**
 * @param {object} options
 * @param {() => object} options.getAPI
 * @param {boolean} options.demoMode
 * @param {() => string} options.getInstallId the same device installation id sign-up sends
 * @param {(slot: Element) => Promise<string|null>} [options.botCheck] app.js parentCodeCheck
 * @param {(phone: string) => Promise<{ exists?: boolean, vote_count?: number }>} options.checkNumber sign-up's own check of a number (how many votes wait for it)
 * @param {() => void} options.onHasAccount the child's number already has an account
 * @param {(approval: { token: string, age: number, phone: string, votes: number, monitoring: boolean }) => void} options.onApproved
 * @param {() => void} options.onViewDone the last step is over, with or without a number
 * @param {() => void} options.onBackToAge
 */
export function createParentApproval({ getAPI, demoMode, getInstallId, botCheck = null, checkNumber, onHasAccount, onApproved, onViewDone, onBackToAge }) {
    const request = createFeatureRequest({ getAPI, demoMode, loadDemo: () => import("./demo.js") });
    const camera = createApprovalCamera();
    const receipt = createReceipt();
    let dialog = null;
    let state = null;
    let resendTimer = null;
    let shown = false;
    let opening = false;

    /** A new request, or the one this browser already opened (`saved`). */
    function fresh({ saved = null, childTyped = "", policy = state?.policy || null } = {}) {
        if (state?.photoURL) URL.revokeObjectURL(state.photoURL);
        state = {
            copy: COPY, step: saved ? "loading" : "intro", token: saved?.token || newApprovalToken(), age: saved?.age || UNDER_THIRTEEN_AGE,
            policy, open: isOpen(policy), cards: noticeCards(policy), consent: false, hasRequest: Boolean(saved),
            phone: "", phoneDisplay: "", code: "", codeSession: null, resendSeconds: 0,
            confirmedForPhoto: false, childPhone: saved?.childPhone || null, childTyped, votes: 0,
            photoBlob: null, photoURL: null, cameraOpen: false, cameraReady: false,
            monitoring: false, reason: null, error: null, parentAgain: false, busy: false, visit: 0,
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
            // The field, or the new screen's title for a screen reader.
            (dialog.querySelector("#parentApprovalPhone, #parentApprovalCode") || dialog.querySelector("#parentApprovalTitle"))?.focus({ preventScroll: true });
        } else if (focused) dialog.querySelector(`[data-pa-action="${focused}"], #${focused}`)?.focus({ preventScroll: true });
        if (state.cameraOpen && !state.photoURL) {
            const video = dialog.querySelector("[data-pa-video]");
            if (video && !camera.live) void startCamera(video);
        }
    }

    /** Shows a step. An answer still on its way to the last one no longer moves the screen. */
    function go(step) {
        state.visit += 1;
        state.busy = false;
        state.error = null;
        state.parentAgain = false;
        if (NUMBERS[step]) {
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
            if (isSameNumberRefusal(error)) return go("sameNumber");
            const refused = numberRefusal(error);
            // Back to the number, where the way on is: another one, a parent, or Skip.
            if (refused && PHONE_OF[state.step]) go(PHONE_OF[state.step]);
            if (refused) state.parentAgain = refused === "otherNumber";
            state.error = errorMessage(error);
            if (refused) return render();
            // Refused because the request moved on (approved, expired): show that instead.
            if (state.hasRequest && isSettledRefusal(error) && !state.step.startsWith("monitoring")) {
                const result = await fetchApprovalStatus(request, state.token).catch(() => null);
                if (here() && result && stepForStatus(result.status) !== statusStepFor(state.step)) go(applyStatus(result));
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
        state.monitoring = result?.monitoring === true;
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

    async function sendCode(here, phoneStep) {
        const asked = state;
        const check = await checked(here);
        const session = await NUMBERS[phoneStep].routes.request(request, state.token, state.phone, check);
        if (!here()) return null;
        // Confirmed on this approval before (another tab, or this one closed since): no text is coming.
        if (session?.is_approved === true && phoneStep !== "parentPhone") {
            if (phoneStep === "childPhone") await askVotes();
            return numberConfirmed(asked, phoneStep, asked.phone, here);
        }
        state.codeSession = session;
        state.code = "";
        startResendCountdown(session?.resend_available_at);
        return NUMBERS[phoneStep].code;
    }

    /** The server has this number on the approval: on to sign-up, or to the app after the last step. */
    function numberConfirmed(asked, phoneStep, phone, here) {
        // Started over or signed in meanwhile: nothing of it is kept.
        if (state !== asked) return null;
        clearInterval(resendTimer);
        if (phoneStep === "childPhone") {
            receipt.saveChildPhone(state.token, phone);
            state.childPhone = phone;
            if (here()) finish();
        } else if (here()) viewDone();
        return null;
    }

    /** How many votes wait for the child's number, for sign-up's banner. */
    async function askVotes() {
        const asked = state;
        const known = await checkNumber(asked.phone).catch(() => null);
        asked.votes = Math.max(0, Number(known?.vote_count || 0));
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

    /** The child's own number, confirmed or the one they asked for; never what was typed on the parent's screens. */
    function showChildPhone() {
        state.phone = state.childPhone || state.childTyped;
        state.phoneDisplay = formatPhone(state.phone);
        return "childPhone";
    }

    /** The child's number is confirmed: on to sign-up. Back from there comes here again. */
    function finish() {
        const { token, age, childPhone, votes, monitoring } = state;
        state.step = showChildPhone();
        state.parentAgain = false;
        close();
        onApproved({ token, age, phone: childPhone, votes, monitoring });
    }

    function viewDone() {
        close();
        onViewDone();
    }

    /** Reads a request opened here before: its screen, or a new request once it is over. */
    async function resume(known = null) {
        await run(async (here) => {
            const [result] = await Promise.all([known || fetchApprovalStatus(request, state.token), state.policy || loadPolicy()]);
            if (!here()) return null;
            const step = applyStatus(result);
            if (step === "declined") {
                fresh();
                render({ focus: true });
                return null;
            }
            if (step === "approved" && state.childPhone) return showChildPhone();
            return step;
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
                state.confirmedForPhoto = false;
                const outcome = photoOutcome(result);
                if (outcome === "status") return applyStatus(result);
                state.reason = result.reason || null;
                return outcome === "parentCode" ? "parentPhone" : "needsPhoto";
            });
        case "send-code": {
            if (state.phone.length !== 10) {
                state.error = COPY.tenDigits;
                return render();
            }
            const phoneStep = state.step;
            if (phoneStep !== "childPhone") return run((here) => sendCode(here, phoneStep));
            // Back from sign-up with the number already confirmed: no second code.
            if (state.childPhone === state.phone) return finish();
            return run(async (here) => {
                try {
                    const step = await sendCode(here, phoneStep);
                    if (step) void askVotes();
                    return step;
                } catch (error) {
                    if (Number(error?.status) !== 409 || !here()) throw error;
                    onHasAccount();
                    return null;
                }
            });
        }
        case "resend": return run(async (here) => { await sendCode(here, PHONE_OF[state.step]); return null; });
        case "change-phone": return go(PHONE_OF[state.step]);
        case "confirm-code": {
            if (state.code.length < 4 || state.code.length > 10) {
                state.error = COPY.enterCode;
                return render();
            }
            const phoneStep = PHONE_OF[state.step];
            const phone = state.phone;
            return run(async (here) => {
                const asked = state;
                const result = await NUMBERS[phoneStep].routes.confirm(request, state.token, phone, state.code);
                if (phoneStep !== "parentPhone") return numberConfirmed(asked, phoneStep, phone, here);
                clearInterval(resendTimer);
                state.phone = "";
                state.phoneDisplay = "";
                state.code = "";
                const step = applyStatus(result);
                state.confirmedForPhoto = step === "photo";
                return step;
            });
        }
        case "approved":
            return go(showChildPhone());
        case "different-number":
            state.phone = "";
            state.phoneDisplay = "";
            return go("childPhone");
        case "approve-again":
            // The parent is here: this approval is over, and a new request
            // starts at the notice. The number stays for the child's step.
            return run(async (here) => {
                if (!state.policy) await loadPolicy();
                await cancelApproval(request, state.token).catch((error) => { if (!isSettledRefusal(error)) throw error; });
                receipt.forget();
                if (!here()) return null;
                fresh({ childTyped: state.phone });
                go(state.open ? "notice" : "intro");
                return null;
            });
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
         * `refused`: why the account was refused (the number, or the approval).
         * `account`: the approval of the account just made, for the last step.
         */
        async open({ still = null, refused = null, account = null } = {}) {
            if (dialog?.open || opening || (still && !still())) return;
            ensureDialog();
            if (account) {
                fresh({ saved: account });
                state.step = "monitoring";
                return show();
            }
            if (!state || state.step === "declined") fresh({ saved: receipt.read() });
            let result = null;
            if (still || refused) {
                opening = true;
                result = await fetchApprovalStatus(request, state.token).catch(() => null);
                opening = false;
                if (!state) return;
                const step = result && applyStatus(result);
                if (still && (!result || step === "declined" || !still())) {
                    state = null;
                    return;
                }
                if (still && step === "approved" && state.childPhone) return finish();
                if (refused) {
                    state.childPhone = null;
                    state.step = isSameNumberRefusal(refused) ? "sameNumber" : step === "declined" ? step : "childPhone";
                    // Not for want of a code (428), and the approval reads as good: why, and a parent can approve again.
                    state.parentAgain = state.step === "childPhone" && Number(refused.status) === 400;
                    if (state.parentAgain) state.error = errorMessage(refused);
                }
            }
            show();
            if (state.step === "loading") return resume(result);
            if (!state.policy && !refused) await run(async () => { await loadPolicy(); return null; });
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
