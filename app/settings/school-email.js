// School email verification on the web, as on the iPhone: the row under the
// school on your own profile, the row in Settings, the sheet that sends and
// checks a code, the badge's explanation, and removing it. Loaded on demand by
// app.js once /config or the profile says this account may have it. Rules and
// words: ./school-email-model.js.
import { createFeatureRequest } from "../feature-request.js";
import { serverClock } from "../server-clock.js";
import { alertSheet, confirmSheet } from "../ui-dialogs.js";
import { COPY, createVerification, entryPoints, schoolEmailRoutes } from "./school-email-model.js";
import { explanationMarkup, profileRowMarkup, requestMarkup, settingsRowMarkup, stepMarkup } from "./school-email-view.js";

// "Tap to verify" shows until it is dismissed or used, once per device (iOS @AppStorage).
const HINT_KEY = "valid:school-email.hint-dismissed";
const VERIFIED_CLOSE_MS = 1_500;

function loadStylesheet() {
    return new Promise((resolve, reject) => {
        const link = document.createElement("link");
        link.rel = "stylesheet";
        link.href = new URL("./school-email.css", import.meta.url).href;
        link.onload = resolve;
        link.onerror = () => { link.remove(); reject(new Error("School email styles did not load.")); };
        document.head.append(link);
    });
}

/**
 * @param {object} options
 * @param {() => object|null} options.getProfile the signed-in account's own profile
 * @param {() => (() => boolean)} options.accountScope a check that the same account is still signed in
 * @param {() => Promise<void>} options.refreshProfile reads and redraws the own profile
 */
export async function loadSchoolEmail({ getAPI, demoMode, getConfig, getProfile, accountScope, refreshProfile }) {
    await loadStylesheet();
    const request = createFeatureRequest({ getAPI, demoMode, loadDemo: () => import("./school-email-demo.js") });
    const userId = () => getAPI()?.user?.id;
    const routes = () => schoolEmailRoutes(request, userId());
    let unavailable = false; // the server's answer for this account
    let removing = false;
    let hintDismissed = false;
    let sheet = null;

    const ownProfile = () => {
        const profile = getProfile();
        return profile && String(profile.user_id) === String(userId()) ? profile : null;
    };

    function showsHint() {
        try { return !hintDismissed && localStorage.getItem(HINT_KEY) !== "1"; }
        catch { return !hintDismissed; }
    }
    function dismissHint() {
        hintDismissed = true;
        try { localStorage.setItem(HINT_KEY, "1"); } catch { /* storage blocked: this page remembers */ }
    }

    // MARK: - The two rows

    function render() {
        const shows = entryPoints({ config: getConfig(), profile: ownProfile(), unavailable });
        renderProfileRow(shows.profile);
        renderSettingsRow(shows.settings);
    }

    function renderProfileRow(kind) {
        const card = document.querySelector("#profileCard .full-profile-card");
        const current = card?.querySelector(".school-email-slot");
        if (!card || kind === "hidden") return void current?.remove();
        const markup = profileRowMarkup(kind, { hint: showsHint() });
        if (current?.schoolEmailMarkup === markup) return;
        const slot = document.createElement("div");
        slot.className = "school-email-slot";
        slot.innerHTML = slot.schoolEmailMarkup = markup;
        slot.addEventListener("click", (event) => {
            const action = event.target.closest("[data-school-email]")?.dataset.schoolEmail;
            if (action === "explain") openExplanation();
            if (action === "dismiss-hint") { dismissHint(); render(); focusRow("profile"); }
            if (action === "open") {
                dismissHint();
                void routes().record("entry_tap");
                openSheet("profile");
            }
        });
        current?.remove();
        // Its own row, apart from the school name; shown even when Privacy hides the school.
        (card.querySelector(".profile-school-meta") || card.querySelector(".profile-bio-button")).after(slot);
    }

    function renderSettingsRow(kind) {
        let row = document.querySelector("#privacySettings [data-school-email-settings]");
        if (kind === "hidden") return void row?.remove();
        if (!row) {
            row = document.createElement("button");
            row.type = "button";
            row.className = "settings-row";
            row.dataset.schoolEmailSettings = "";
            row.setAttribute("aria-haspopup", "dialog");
            row.addEventListener("click", () => {
                if (ownProfile()?.school_email_verified === true) void remove();
                else openSheet("settings");
            });
            // SchoolEmailSettingsRow sits above the For You feed switch (settings/screen.js puts that in this card).
            const card = document.querySelector("#privacySettings");
            card.insertBefore(row, card.querySelector("#forYouSettings"));
        }
        row.innerHTML = settingsRowMarkup(kind);
        row.disabled = removing;
    }

    const focusRow = (from) => document.querySelector(from === "settings" ? "[data-school-email-settings]" : ".school-email-slot button")?.focus({ preventScroll: true });

    /** The profile as the server has it now; its own answer stands if that read fails. */
    async function showVerified(verified, current) {
        await refreshProfile();
        const profile = current() ? ownProfile() : null;
        if (!profile) return;
        profile.school_email_verified = verified;
        render();
    }

    async function remove() {
        const current = accountScope();
        if (removing || !await confirmSheet({ title: COPY.removeTitle, message: COPY.removeMessage, confirmLabel: COPY.remove, cancelLabel: COPY.cancel, destructive: true })) return;
        if (!current() || removing) return;
        removing = true;
        render();
        try {
            await routes().remove();
            if (current()) await showVerified(false, current);
        } catch {
            if (current()) void alertSheet({ title: COPY.removeFailed, message: COPY.removeFailedDetail, confirmLabel: COPY.ok });
        } finally {
            if (current()) { removing = false; render(); }
        }
    }

    // MARK: - The sheets

    // Unchanged text stays put, so a screen reader hears an error once, not per key.
    const setText = (node, text) => { if (node.textContent !== text) node.textContent = text; };

    function present(dialog, from, closed) {
        dialog.className = "modal school-email-sheet";
        dialog.setAttribute("aria-labelledby", "schoolEmailTitle");
        dialog.addEventListener("close", () => {
            dialog.remove();
            sheet = null;
            closed?.();
            render();
            focusRow(from);
        }, { once: true });
        document.body.append(dialog);
        sheet = dialog;
        dialog.showModal();
    }

    function openExplanation() {
        if (sheet) return;
        const dialog = document.createElement("dialog");
        dialog.id = "schoolEmailExplanation";
        dialog.innerHTML = explanationMarkup();
        dialog.addEventListener("click", (event) => { if (event.target.closest("[data-school-email=close]")) dialog.close(); });
        present(dialog, "profile");
        void routes().record("badge_explanation_opened");
    }

    function openSheet(from) {
        if (sheet) return;
        const current = accountScope();
        const account = routes();
        const dialog = document.createElement("dialog");
        dialog.id = "schoolEmailDialog";
        const find = (selector) => dialog.querySelector(selector);
        let drawn = null;
        let noSchoolEmail = false;
        let countdown = null;

        const run = createVerification({
            routes: account, personalProviders: getConfig()?.school_email_personal_providers, alive: current, now: () => serverClock.now(),
            onChange: draw,
            // Already verified elsewhere: the sheet stays until it is closed, as on the iPhone.
            onVerified: ({ justNow }) => void showVerified(true, current).then(() => {
                if (justNow) setTimeout(() => dialog.close(), VERIFIED_CLOSE_MS);
            }),
        });

        function draw() {
            if (!dialog.open) return;
            const { state } = run;
            if (state.step === "unavailable") unavailable = true;
            const step = noSchoolEmail && state.step === "email" ? "none" : state.step;
            if (step !== drawn) {
                drawn = step;
                clearInterval(countdown);
                dialog.innerHTML = stepMarkup(step);
                if (step === "email") find("[data-email]").value = state.email;
                if (step === "code") countdown = setInterval(drawResend, 1_000);
                if (step === "code") find("[data-code]").focus();
                else if (step !== "loading") find("#schoolEmailTitle").focus({ preventScroll: true });
            }
            dialog.setAttribute("aria-busy", String(step === "loading" || state.working));
            if (step !== "email" && step !== "code") return;
            setText(find("[data-error]"), state.error);
            const submit = find("[type=submit]");
            submit.disabled = !(step === "email" ? run.canSend() : run.canVerify());
            submit.classList.toggle("is-working", state.working);
            if (step === "email") {
                find("[data-request]").innerHTML = state.offersRequest ? requestMarkup(state.requested) : "";
                return;
            }
            const field = find("[data-code]");
            if (field.value !== state.code) field.value = state.code;
            setText(find("[data-code-detail]"), COPY.codeDetail(state.challenge.codeLength, state.challenge.maskedEmail));
            setText(find("[data-spam-hint]"), COPY.spamHint(state.challenge.senderAddress));
            setText(find("[data-help-body]"), COPY.didntGetItBody(state.challenge.senderAddress));
            find("[data-help]").hidden = !run.showsDidntGetIt();
            find("[data-spam-hint]").hidden = run.showsDidntGetIt();
            drawResend();
        }

        function drawResend() {
            const wait = run.resendWait();
            for (const button of dialog.querySelectorAll("[data-school-email=resend]")) {
                setText(button, wait > 0 ? COPY.resendIn(wait) : COPY.resend);
                button.disabled = wait > 0 || run.state.working;
            }
        }

        async function send() {
            await run.sendCode();
            // Keep the text and the focus so the address can be corrected.
            if (run.state.error) find("[data-email]")?.focus();
        }

        function showEmailStep() {
            noSchoolEmail = false;
            draw();
        }

        dialog.addEventListener("submit", (event) => {
            event.preventDefault();
            if (event.target.dataset.schoolEmailForm === "send") void send();
            else void run.verify();
        });
        dialog.addEventListener("input", (event) => {
            if (event.target.matches("[data-email]")) run.setEmail(event.target.value);
            if (event.target.matches("[data-code]")) run.setCode(event.target.value);
            draw();
        });
        dialog.addEventListener("click", (event) => {
            switch (event.target.closest("[data-school-email]")?.dataset.schoolEmail) {
            case "close": return dialog.close();
            case "back": return showEmailStep();
            case "resend": return void run.resend();
            case "change": return run.changeEmail();
            case "request": return run.requestSchool();
            case "none":
                noSchoolEmail = true;
                draw();
                return void account.record("no_school_email_opened");
            default:
            }
        });
        // Back on "No school email?" returns to the address.
        dialog.addEventListener("cancel", (event) => {
            if (!noSchoolEmail) return;
            event.preventDefault();
            showEmailStep();
        });
        present(dialog, from, () => {
            clearInterval(countdown);
            run.dispose();
        });
        draw();
        void run.load();
    }

    /** Another account, or none: nothing of this one stays. */
    function reset() {
        unavailable = removing = false;
        sheet?.close();
        document.querySelectorAll(".school-email-slot, [data-school-email-settings]").forEach((row) => row.remove());
    }

    return { render, reset };
}

/** The badge's explanation over any screen (SchoolEmailExplanationSheet), from a For You profile's pill. */
export async function showSchoolEmailExplanation() {
    await loadStylesheet();
    if (document.querySelector("#schoolEmailExplanation")) return;
    const dialog = document.createElement("dialog");
    dialog.id = "schoolEmailExplanation";
    dialog.className = "modal school-email-sheet";
    dialog.setAttribute("aria-labelledby", "schoolEmailTitle");
    dialog.innerHTML = explanationMarkup();
    dialog.addEventListener("click", (event) => { if (event.target.closest("[data-school-email=close]")) dialog.close(); });
    dialog.addEventListener("close", () => dialog.remove(), { once: true });
    document.body.append(dialog);
    dialog.showModal();
}
