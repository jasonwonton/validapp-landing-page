// Sign-up at parity with iOS onboarding (OnboardingFlowView step 3): the
// grade step asks the server whether the picked school is a college
// (GET /highschools/{id}/kind) and shows graduation years or the school's
// own grades, never guessing; a college then offers the optional major
// (GET /majors). app.js keeps the step, the hidden #signupGrade value, the
// Continue button and the account call; this module draws the list and the
// major picker and answers a few questions from small hooks in app.js.

import { fetchMajorCatalog, fetchSchoolKind } from "./api.js";
import {
    COPY, dateOfBirthForAge, gradeListFor, gradeStepContent, isGraduationYearGrade, localGradeProblem,
    matchMajors, serverGradeRefusal, usableCatalog,
} from "./model.js";
import { gradeOptionsMarkup, kindStateMarkup, majorFrameMarkup, majorListMarkup } from "./view.js";
import { createFeatureRequest } from "../feature-request.js";

/** Loaded with this module, on demand, so neither joins the startup shell. */
function ensureStylesheet() {
    const existing = document.querySelector("link[data-signup-parity-styles]");
    if (existing) return existing.sheet ? Promise.resolve() : new Promise((resolve) => existing.addEventListener("load", resolve, { once: true }));
    const link = document.createElement("link");
    link.rel = "stylesheet";
    link.href = new URL("./styles.css", import.meta.url).href;
    link.dataset.signupParityStyles = "";
    const loaded = new Promise((resolve) => {
        link.addEventListener("load", resolve, { once: true });
        link.addEventListener("error", resolve, { once: true });
    });
    document.head.append(link);
    return loaded;
}

/**
 * @param {object} options
 * @param {() => object} options.getAPI ValidAPI, or DemoAPI on the localhost demo
 * @param {boolean} options.demoMode
 * @param {() => object|null} options.getSchool the picked school ({ id, min_grade, max_grade })
 * @param {() => string} options.getGrade the hidden #signupGrade value
 * @param {(value: string) => void} options.setGrade app.js selectSignupGrade
 * @param {() => boolean} options.isGradeStepShowing
 * @param {() => void} options.goToSchool "Change school" / "In college? Choose your college"
 * @param {() => void} options.finishGradeStep on to the phone step
 * @param {(text: string) => void} options.setStatus the step's status line
 * @param {() => Date} [options.now]
 */
export function createSignupParity({ getAPI, demoMode, getSchool, getGrade, setGrade, isGradeStepShowing, goToSchool, finishGradeStep, setStatus, now = () => new Date() }) {
    const request = createFeatureRequest({ getAPI, demoMode, loadDemo: () => import("./demo.js") });
    const kinds = new Map();
    const major = { showing: false, selected: null, query: "", phase: "idle", catalog: null, framed: false };
    let shownList = null;
    let bound = false;

    const step = () => document.querySelector('[data-signup-step="3"]');
    const $ = (selector) => document.querySelector(selector);

    function schoolKey() {
        const id = getSchool()?.id;
        return id === undefined || id === null ? null : String(id);
    }

    function currentList() {
        const key = schoolKey();
        if (key === null) return "highSchool";
        return gradeListFor(kinds.get(key));
    }

    function lookUpKind(key) {
        const entry = { status: "pending" };
        kinds.set(key, entry);
        fetchSchoolKind(request, key).then((answer) => {
            if (kinds.get(key) !== entry) return;
            if (typeof answer?.is_college !== "boolean") throw new Error("No school kind");
            Object.assign(entry, { status: "done", isCollege: answer.is_college });
        }).catch(() => {
            if (kinds.get(key) === entry) entry.status = "failed";
        }).finally(() => {
            if (kinds.get(key) === entry && schoolKey() === key && isGradeStepShowing()) renderGrade();
        });
    }

    function bind() {
        if (bound) return;
        bound = true;
        const root = step();
        root.addEventListener("click", (event) => {
            if (event.target.closest("[data-signup-kind-retry]")) {
                const key = schoolKey();
                if (key !== null) lookUpKind(key);
                renderGrade();
                return;
            }
            if (event.target.closest("[data-signup-other-kind]")) {
                hideMajor();
                goToSchool();
                return;
            }
            const option = event.target.closest("[data-signup-major]");
            if (option) {
                major.selected = option.dataset.signupMajor;
                $("#signupMajorSearch")?.blur();
                renderMajorList();
                return;
            }
            if (event.target.closest("[data-signup-major-continue]")) {
                if (major.selected) finishGradeStep();
                return;
            }
            if (event.target.closest("[data-signup-major-skip]")) {
                major.selected = null;
                renderMajorList();
                finishGradeStep();
                return;
            }
            if (event.target.closest("[data-signup-major-clear]")) {
                const search = $("#signupMajorSearch");
                search.value = "";
                major.query = "";
                renderMajorList();
                search.focus({ preventScroll: true });
                return;
            }
            if (event.target.closest("[data-signup-majors-retry]")) void loadMajors({ retry: true });
        });
        root.addEventListener("input", (event) => {
            if (event.target.id !== "signupMajorSearch") return;
            major.query = event.target.value;
            renderMajorList();
        });
        root.addEventListener("keydown", (event) => {
            // Return in the search closes the keyboard (iOS .submitLabel(.search)), never submits.
            if (event.target.id === "signupMajorSearch" && event.key === "Enter") {
                event.preventDefault();
                event.target.blur();
            }
        });
    }

    /** Draws the step for the picked school's kind; starts the lookup on first sight. */
    function renderGrade() {
        bind();
        const key = schoolKey();
        if (key !== null && !kinds.has(key)) lookUpKind(key);
        const list = currentList();
        const school = getSchool();
        const content = gradeStepContent(list, school, now());
        const known = list === "college" || list === "highSchool";
        $("#signupGradeTitle").textContent = content.title;
        $("#signupGradeHint").textContent = content.hint;
        const options = $("#signupGradeOptions");
        const state = $("#signupGradeState");
        let grade = getGrade();
        // The kind arrived after a list showed, or the school changed: start over on the right list.
        if (!content.options.some((option) => option.value === grade) || (shownList && shownList !== list)) {
            if (grade) setGrade("");
            grade = "";
        }
        shownList = list;
        options.innerHTML = known ? gradeOptionsMarkup(content.options, grade) : "";
        options.classList.toggle("hidden", !known);
        state.innerHTML = known ? "" : kindStateMarkup(list, COPY);
        state.classList.toggle("hidden", known);
        const other = $("#signupGradeOtherKind");
        other.textContent = content.otherKind;
        $("#signupGradeContinue").classList.toggle("hidden", !known);
        $("#signupGradeContinue").disabled = !known || !grade;
        if (list !== "college") hideMajor();
    }

    /** Continue on the grade step: true when this module handled it (no move to the phone step). */
    function interceptGradeContinue() {
        const list = currentList();
        if (list !== "college" && list !== "highSchool") return true;
        const problem = localGradeProblem(list, getGrade());
        if (problem) {
            setGrade("");
            setStatus(problem);
            return true;
        }
        if (list === "college") {
            showMajor();
            return true;
        }
        return false;
    }

    function showMajor() {
        const root = step();
        const container = $("#signupMajorStep");
        if (!major.framed) {
            container.innerHTML = majorFrameMarkup(COPY);
            major.framed = true;
        }
        major.showing = true;
        root.classList.add("is-major");
        container.classList.remove("hidden");
        const search = $("#signupMajorSearch");
        search.value = major.query;
        renderMajorList();
        requestAnimationFrame(() => { root.scrollTop = 0; });
        if (!major.catalog) void loadMajors();
    }

    function hideMajor() {
        if (!major.showing) return false;
        major.showing = false;
        step().classList.remove("is-major");
        $("#signupMajorStep").classList.add("hidden");
        return true;
    }

    async function loadMajors({ retry = false } = {}) {
        if (major.phase === "loading") return;
        major.phase = "loading";
        if (major.showing) renderMajorList();
        try {
            const catalog = usableCatalog(await fetchMajorCatalog(request));
            if (!catalog) throw new Error("No majors");
            major.catalog = catalog;
            major.phase = "ready";
        } catch (_) {
            major.phase = "failed";
        }
        if (major.showing) renderMajorList();
        if (retry && major.phase === "ready") $("#signupMajorSearch")?.focus({ preventScroll: true });
    }

    function renderMajorList() {
        const list = $("#signupMajorList");
        if (!list) return;
        const phase = major.catalog ? "ready" : major.phase === "failed" ? "failed" : "loading";
        const majors = phase === "ready" ? matchMajors(major.catalog, major.query) : [];
        list.innerHTML = majorListMarkup({ phase, majors, selected: major.selected, copy: COPY });
        $("#signupMajorContinue").classList.toggle("hidden", !major.selected);
        $(".signup-major-clear")?.classList.toggle("hidden", !major.query);
        $("#signupMajorSearch").disabled = phase !== "ready";
    }

    return {
        renderGrade,
        interceptGradeContinue,
        /** Back on the grade step: the major picker returns to the years. */
        backFromMajor: () => {
            const hidden = hideMajor();
            if (hidden) renderGrade();
            return hidden;
        },
        /** A sign-up resumed after a reload: looks the school's kind up again, drawing nothing. */
        checkSchoolKind() {
            const key = schoolKey();
            if (key !== null && !kinds.has(key)) lookUpKind(key);
        },
        /** Checked before the account call (OnboardingFlowModel.createAccount). */
        gradeProblem: () => localGradeProblem(currentList(), getGrade()),
        /** The date of birth sign-up sends for the wheel's age, or null ("< 13" only with a parent's approval). */
        dateOfBirth: (age, { underThirteenApproved = false } = {}) => dateOfBirthForAge(age, now(), { allowUnderThirteen: underThirteenApproved }),
        /** The profile's extra keys: the major, only for a college graduation year. */
        profileExtras() {
            const grade = getGrade();
            return currentList() === "college" && isGraduationYearGrade(grade) && major.selected ? { major: major.selected } : {};
        },
        /**
         * A grade refusal from the account call: the iOS words, with the
         * school's kind adopted when the refusal tells it; null otherwise.
         */
        gradeRefusal(error) {
            const refusal = serverGradeRefusal(error);
            if (!refusal) return null;
            const key = schoolKey();
            if (key !== null && refusal.isCollege !== null) kinds.set(key, { status: "done", isCollege: refusal.isCollege });
            hideMajor();
            return refusal.message;
        },
        reset() {
            hideMajor();
            major.selected = null;
            major.query = "";
            shownList = null;
        },
    };
}

/** Loads the stylesheet before the first draw, so nothing flashes unstyled. */
export async function loadSignupParity(options) {
    await ensureStylesheet();
    return createSignupParity(options);
}
