// Sign-up at parity with iOS onboarding: the words and the small rules for
// the age wheel, the grade or graduation-year step and the optional major,
// kept free of the DOM so node can test them. Every user-facing string is
// the iOS app's, word for word (six7 ios/Six7/Six7/...).

export const COPY = Object.freeze({
    // Views/Onboarding/AgeWheelPicker.swift:11-18, GettingStartedView.swift:60
    selectYourAge: "Select your age",
    underThirteen: "< 13",
    fiftyFivePlus: "55+",
    howOldAreYou: "How old are you?",
    // ViewModels/OnboardingViewModel/OnboardingFlowModel.swift:552
    ageRequired: "Choose your age and complete parent approval if required.",

    // Views/Onboarding/GradeSelectionView.swift:28-30,62,69-70,115,174
    gradeTitle: "What grade are you in?",
    collegeTitle: "When do you graduate?",
    checkingTitle: "Your school",
    gradeHint: "This will affect who shows up in your polls!",
    collegeHint: "Pick your class year.",
    checkingHint: "Making sure we show the right list.",
    checkingSchool: "Checking your school…",
    checkFailed: "Couldn't check your school",
    tryAgain: "Try again",
    inCollege: "In college? Choose your college",
    changeSchool: "Change school",
    continue: "Continue",
    classOf: "Class of",

    // OnboardingFlowModel+GradeStep.swift:44,63; OnboardingFlowModel.swift:36
    graduationYearMessage: "Select a graduation year from the list.",
    collegeGradeMessage: "Choose your graduation year for this college.",
    schoolGradeMessage: "Choose a grade for this school. If you're in college, go back and select your college.",

    // Views/Onboarding/MajorSelectionView.swift:39,46,61,76,85,106
    majorTitle: "What are you studying?",
    majorHint: "Optional. Helps you see people in your classes!",
    searchMajors: "Search majors",
    noMajorMatch: "No match. Try \"Other\".",
    skip: "Skip",
    clearSearch: "Clear search",
    // WEB-ONLY COPY (needs Jason's OK): iOS bundles the list, so it never fails.
    majorsFailed: "Couldn't load majors.",
});

// MARK: - Age (AgeWheelPicker.ages = [0] + 12...55)

/** The wheel's ages, in order: 0 is unanswered, 12 is "< 13", 55 is "55+". */
export function ageWheelValues({ underThirteen = false } = {}) {
    const ages = [0];
    if (underThirteen) ages.push(12);
    for (let age = 13; age <= 55; age += 1) ages.push(age);
    return ages;
}

/** AgeWheelPicker.title(for:). */
export function ageLabel(age) {
    const value = Number(age);
    if (!Number.isFinite(value) || value <= 0) return COPY.selectYourAge;
    if (value <= 12) return COPY.underThirteen;
    if (value >= 55) return COPY.fiftyFivePlus;
    return String(value);
}

/** The headline over the wheel: the question until an age is picked. */
export function ageHeadline(age) {
    return Number(age) > 0 ? ageLabel(age) : COPY.howOldAreYou;
}

/**
 * The date of birth sign-up sends for a wheel age: January 1 of (this year
 * − age), as iOS encodes it (OnboardingFlowModel.dateOfBirth(forAge:now:)).
 * The web has always sent the same day as an ISO datetime at UTC midnight,
 * which the server reads to the same date; that shape is kept. 55+ is 55,
 * "< 13" is 12 (only with parent approval). Null for any other value.
 */
export function dateOfBirthForAge(age, now = new Date(), { allowUnderThirteen = false } = {}) {
    const value = Number(age);
    const allowed = (Number.isInteger(value) && value >= 13 && value <= 55) || (allowUnderThirteen && value === 12);
    if (!allowed) return null;
    return `${now.getFullYear() - value}-01-01T00:00:00Z`;
}

// MARK: - Grades (Models/AcademicGradeOption.swift, six7 app/utils/school_grades.py)

export const HIGH_SCHOOL_GRADES = Object.freeze([
    { gradeNumber: 6, name: "6th Grade" },
    { gradeNumber: 7, name: "7th Grade" },
    { gradeNumber: 8, name: "8th Grade" },
    { gradeNumber: 9, name: "Freshman" },
    { gradeNumber: 10, name: "Sophomore" },
    { gradeNumber: 11, name: "Junior" },
    { gradeNumber: 12, name: "Senior" },
]);

export const COLLEGE_YEARS_AHEAD = 7;

/** This school year's class until June; from July, next spring's. */
export function firstCollegeClassYear(now = new Date()) {
    return now.getMonth() >= 6 ? now.getFullYear() + 1 : now.getFullYear();
}

/** A high-school grade's class year, by the same July rule. */
export function highSchoolClassYear(gradeNumber, now = new Date()) {
    return firstCollegeClassYear(now) + (12 - gradeNumber);
}

/** The grades a school lists: its min_grade…max_grade, 9–12 when either is unknown. */
export function availableGradeNumbers(school) {
    const min = Number.isInteger(Number(school?.min_grade)) && school?.min_grade !== null && school?.min_grade !== undefined && school?.min_grade !== "" ? Number(school.min_grade) : null;
    const max = Number.isInteger(Number(school?.max_grade)) && school?.max_grade !== null && school?.max_grade !== undefined && school?.max_grade !== "" ? Number(school.max_grade) : null;
    if (min === null || max === null) return [9, 10, 11, 12];
    const grades = [];
    for (let grade = Math.max(6, min); grade <= Math.min(12, max); grade += 1) grades.push(grade);
    return grades.length ? grades : [9, 10, 11, 12];
}

/** "Freshman" over "C/O 2030", sent as "Freshman (C/O 2030)". */
export function highSchoolOptions(school, now = new Date()) {
    const numbers = new Set(availableGradeNumbers(school));
    return HIGH_SCHOOL_GRADES.filter(({ gradeNumber }) => numbers.has(gradeNumber)).map(({ gradeNumber, name }) => {
        const classYear = highSchoolClassYear(gradeNumber, now);
        return { value: `${name} (C/O ${classYear})`, top: name, bottom: `C/O ${classYear}`, label: name, classYear };
    });
}

/** "2027" over "Class of", sent as "Class of 2027 (C/O 2027)": eight years. */
export function collegeYearOptions(now = new Date()) {
    const first = firstCollegeClassYear(now);
    return Array.from({ length: COLLEGE_YEARS_AHEAD + 1 }, (_, index) => {
        const year = first + index;
        return { value: `Class of ${year} (C/O ${year})`, top: String(year), bottom: COPY.classOf, label: `Class of ${year}`, classYear: year };
    });
}

/** A college graduation-year grade (school_grades.is_class_of_grade). */
export function isGraduationYearGrade(grade) {
    const match = /^Class of (\d{4}) \(C\/O (\d{4})\)$/.exec(String(grade || "").split(/\s+/).filter(Boolean).join(" "));
    return Boolean(match) && match[1] === match[2];
}

/**
 * What the grade step shows (OnboardingFlowModel.GradeList): the kind decides,
 * and while it is unknown the step waits or offers Try again; it never guesses.
 * @param {{ status: "pending"|"failed"|"done", isCollege?: boolean }|null} kind
 */
export function gradeListFor(kind) {
    if (kind?.status === "done") return kind.isCollege ? "college" : "highSchool";
    if (kind?.status === "failed") return "failed";
    return "checking";
}

/** The step's words and options for a grade list. */
export function gradeStepContent(list, school, now = new Date()) {
    if (list === "college") {
        return { title: COPY.collegeTitle, hint: COPY.collegeHint, options: collegeYearOptions(now), otherKind: COPY.changeSchool };
    }
    if (list === "highSchool") {
        return { title: COPY.gradeTitle, hint: COPY.gradeHint, options: highSchoolOptions(school, now), otherKind: COPY.inCollege };
    }
    // The link reads by the kind iOS falls back to while unknown (not a college).
    return { title: COPY.checkingTitle, hint: COPY.checkingHint, options: [], otherKind: COPY.inCollege };
}

/**
 * Why a picked grade can't go on, before the account is created
 * (OnboardingFlowModel.refusesGrade / createAccount): null when it can.
 */
export function localGradeProblem(list, grade) {
    if (!grade) return null;
    if (list === "college" && !isGraduationYearGrade(grade)) return COPY.collegeGradeMessage;
    if (list === "highSchool" && isGraduationYearGrade(grade)) return COPY.schoolGradeMessage;
    return null;
}

/**
 * The server's grade refusals at account creation, as iOS words them
 * (OnboardingFlowModel.swift:683-700); null for any other error.
 */
export function serverGradeRefusal(error) {
    const status = Number(error?.status);
    const detail = String(typeof error?.detail === "string" ? error.detail : error?.message || "");
    if (status !== 400) return null;
    if (detail.startsWith("Graduation years are only for colleges")) return { message: COPY.schoolGradeMessage, isCollege: false };
    if (detail === COPY.collegeGradeMessage) return { message: COPY.collegeGradeMessage, isCollege: true };
    if (detail === COPY.graduationYearMessage) return { message: COPY.graduationYearMessage, isCollege: null };
    return null;
}

// MARK: - Majors (Six7Core CollegeMajor.swift matching(_:))

function folded(text) {
    return String(text || "").normalize("NFD").replace(/\p{Diacritic}/gu, "").toLocaleLowerCase();
}

/**
 * The picker's search: majors whose name contains the query first, then
 * majors whose area's label does; case- and accent-insensitive; every
 * major for a blank query. Rows are labels only.
 */
export function matchMajors(catalog, query) {
    const majors = Array.isArray(catalog?.majors) ? catalog.majors : [];
    const trimmed = folded(String(query || "").trim());
    if (!trimmed) return majors;
    const areaLabels = new Map((catalog?.areas || []).map((area) => [area.key, folded(area.label)]));
    const byName = [];
    const byArea = [];
    for (const major of majors) {
        if (folded(major.label).includes(trimmed)) byName.push(major);
        else if (areaLabels.get(major.area)?.includes(trimmed)) byArea.push(major);
    }
    return [...byName, ...byArea];
}

/** A catalog answer the picker can use (labels and keys present). */
export function usableCatalog(payload) {
    const majors = Array.isArray(payload?.majors) ? payload.majors.filter((major) => major?.key && major?.label) : [];
    if (!majors.length) return null;
    const areas = Array.isArray(payload?.areas) ? payload.areas.filter((area) => area?.key && area?.label) : [];
    return { version: payload.version ?? null, areas, majors };
}
