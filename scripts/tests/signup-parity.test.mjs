import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { fetchMajorCatalog, fetchSchoolKind } from "../../app/signup/api.js";
import {
    COPY, ageHeadline, ageLabel, ageWheelValues, availableGradeNumbers, collegeYearOptions, dateOfBirthForAge,
    firstCollegeClassYear, gradeListFor, gradeStepContent, highSchoolOptions, isGraduationYearGrade,
    localGradeProblem, matchMajors, serverGradeRefusal, usableCatalog,
} from "../../app/signup/model.js";
import { DEMO_MAJOR_CATALOG } from "../../app/signup/demo-majors.js";

const at = (iso) => new Date(`${iso}T12:00:00`);

test("the age wheel is Select your age, 13 … 54 and 55+ (no < 13 unless asked)", () => {
    const ages = ageWheelValues();
    assert.equal(ages[0], 0);
    assert.equal(ages[1], 13);
    assert.equal(ages.at(-1), 55);
    assert.equal(ages.length, 44);
    assert.ok(!ages.includes(12));
    assert.deepEqual(ageWheelValues({ underThirteen: true }).slice(0, 3), [0, 12, 13]);
    assert.equal(ageLabel(0), "Select your age");
    assert.equal(ageLabel(12), "< 13");
    assert.equal(ageLabel(8), "< 13");
    assert.equal(ageLabel(30), "30");
    assert.equal(ageLabel(55), "55+");
    assert.equal(ageLabel(70), "55+");
    assert.equal(ageHeadline(0), "How old are you?");
    assert.equal(ageHeadline(55), "55+");
});

test("date of birth is January 1 of (this year − age), 55+ as 55, under 13 only when allowed", () => {
    const now = at("2026-12-16");
    assert.equal(dateOfBirthForAge(16, now), "2010-01-01T00:00:00Z");
    assert.equal(dateOfBirthForAge(55, now), "1971-01-01T00:00:00Z");
    assert.equal(dateOfBirthForAge(13, now), "2013-01-01T00:00:00Z");
    assert.equal(dateOfBirthForAge(0, now), null);
    assert.equal(dateOfBirthForAge(56, now), null);
    assert.equal(dateOfBirthForAge(12, now), null);
    assert.equal(dateOfBirthForAge(12, now, { allowUnderThirteen: true }), "2014-01-01T00:00:00Z");
    assert.equal(dateOfBirthForAge(11, now, { allowUnderThirteen: true }), null);
});

test("graduation years follow the server's July rule (school_grades.first_college_class_year)", () => {
    assert.equal(firstCollegeClassYear(at("2026-06-30")), 2026);
    assert.equal(firstCollegeClassYear(at("2026-07-01")), 2027);
    assert.equal(firstCollegeClassYear(at("2026-12-16")), 2027);
    const june = collegeYearOptions(at("2026-06-30"));
    assert.equal(june.length, 8);
    assert.equal(june[0].value, "Class of 2026 (C/O 2026)");
    assert.equal(june.at(-1).value, "Class of 2033 (C/O 2033)");
    const today = collegeYearOptions(at("2026-12-16"));
    assert.deepEqual(today.map((option) => option.classYear), [2027, 2028, 2029, 2030, 2031, 2032, 2033, 2034]);
    assert.deepEqual(today[0], { value: "Class of 2027 (C/O 2027)", top: "2027", bottom: "Class of", label: "Class of 2027", classYear: 2027 });
    assert.ok(today.every((option) => isGraduationYearGrade(option.value)));
});

test("a school's grades: its own range with iOS labels and class years, 9–12 when unknown", () => {
    const now = at("2026-12-16");
    assert.deepEqual(availableGradeNumbers({ min_grade: 9, max_grade: 12 }), [9, 10, 11, 12]);
    assert.deepEqual(availableGradeNumbers({ min_grade: 6, max_grade: 8 }), [6, 7, 8]);
    assert.deepEqual(availableGradeNumbers({ min_grade: null, max_grade: 12 }), [9, 10, 11, 12]);
    assert.deepEqual(availableGradeNumbers({}), [9, 10, 11, 12]);
    assert.deepEqual(availableGradeNumbers({ min_grade: 1, max_grade: 13 }), [6, 7, 8, 9, 10, 11, 12]);
    const all = highSchoolOptions({ min_grade: 6, max_grade: 12 }, now);
    // AcademicGradeOption.swift today: 6th Grade (C/O 2033) … Senior (C/O 2027).
    assert.deepEqual(all.map((option) => option.value), [
        "6th Grade (C/O 2033)", "7th Grade (C/O 2032)", "8th Grade (C/O 2031)", "Freshman (C/O 2030)",
        "Sophomore (C/O 2029)", "Junior (C/O 2028)", "Senior (C/O 2027)",
    ]);
    assert.deepEqual(all[3], { value: "Freshman (C/O 2030)", top: "Freshman", bottom: "C/O 2030", label: "Freshman", classYear: 2030 });
    assert.equal(highSchoolOptions({ min_grade: 9, max_grade: 12 }, at("2027-07-01"))[3].value, "Senior (C/O 2028)");
    assert.ok(all.every((option) => !isGraduationYearGrade(option.value)));
});

test("the grade step never guesses: checking, failed, then the kind's own list", () => {
    assert.equal(gradeListFor(undefined), "checking");
    assert.equal(gradeListFor({ status: "pending" }), "checking");
    assert.equal(gradeListFor({ status: "failed" }), "failed");
    assert.equal(gradeListFor({ status: "done", isCollege: true }), "college");
    assert.equal(gradeListFor({ status: "done", isCollege: false }), "highSchool");
    const now = at("2026-12-16");
    assert.deepEqual(
        (({ title, hint, otherKind, options }) => ({ title, hint, otherKind, count: options.length }))(gradeStepContent("checking", null, now)),
        { title: "Your school", hint: "Making sure we show the right list.", otherKind: "In college? Choose your college", count: 0 },
    );
    const college = gradeStepContent("college", { min_grade: 9, max_grade: 12 }, now);
    assert.equal(college.title, "When do you graduate?");
    assert.equal(college.hint, "Pick your class year.");
    assert.equal(college.otherKind, "Change school");
    assert.equal(college.options.length, 8);
    const school = gradeStepContent("highSchool", { min_grade: 9, max_grade: 12 }, now);
    assert.equal(school.title, "What grade are you in?");
    assert.equal(school.hint, "This will affect who shows up in your polls!");
    assert.equal(school.options.length, 4);
});

test("grade refusals use iOS's words, before and after the account call", () => {
    assert.equal(localGradeProblem("college", "Senior (C/O 2027)"), COPY.collegeGradeMessage);
    assert.equal(localGradeProblem("highSchool", "Class of 2028 (C/O 2028)"), COPY.schoolGradeMessage);
    assert.equal(localGradeProblem("college", "Class of 2028 (C/O 2028)"), null);
    assert.equal(localGradeProblem("highSchool", "Senior (C/O 2027)"), null);
    assert.deepEqual(serverGradeRefusal({ status: 400, detail: "Graduation years are only for colleges. Select a grade." }), { message: "Choose a grade for this school. If you're in college, go back and select your college.", isCollege: false });
    assert.deepEqual(serverGradeRefusal({ status: 400, detail: "Choose your graduation year for this college." }), { message: "Choose your graduation year for this college.", isCollege: true });
    assert.deepEqual(serverGradeRefusal({ status: 400, detail: "Select a graduation year from the list." }), { message: "Select a graduation year from the list.", isCollege: null });
    assert.equal(serverGradeRefusal({ status: 409, detail: "That username is already taken." }), null);
    assert.equal(serverGradeRefusal({ status: 400, detail: "Phone number is not verified." }), null);
    assert.equal(isGraduationYearGrade("Class of 2028  (C/O 2028)"), true);
    assert.equal(isGraduationYearGrade("Class of 2028 (C/O 2029)"), false);
    assert.equal(isGraduationYearGrade("Class of 2028"), false);
});

test("major search: names first, then area labels, case- and accent-insensitive", () => {
    const catalog = usableCatalog(DEMO_MAJOR_CATALOG);
    assert.equal(catalog.majors.length, 119);
    assert.equal(catalog.majors[0].label, "Undeclared");
    assert.equal(catalog.majors.at(-1).label, "Other");
    assert.equal(matchMajors(catalog, "").length, 119);
    assert.equal(matchMajors(catalog, "   ").length, 119);
    const engineering = matchMajors(catalog, "engineering").map((major) => major.label);
    assert.equal(engineering[0], "Aerospace Engineering");
    // Aviation has no "engineering" in its name, but its area does: after every name match.
    const aviation = engineering.indexOf("Aviation");
    assert.ok(aviation > engineering.lastIndexOf("Software Engineering"));
    assert.ok(engineering.slice(0, aviation).every((label) => /engineering/i.test(label)));
    assert.deepEqual(matchMajors(catalog, "NEURO").map((major) => major.label), ["Neuroscience"]);
    const accents = { areas: [{ key: "a", label: "Études" }], majors: [{ key: "x", label: "Café Studies", area: "b" }, { key: "y", label: "French", area: "a" }] };
    assert.deepEqual(matchMajors(accents, "cafe").map((major) => major.key), ["x"]);
    assert.deepEqual(matchMajors(accents, "etudes").map((major) => major.key), ["y"]);
    assert.deepEqual(matchMajors(catalog, "zzzz"), []);
    assert.equal(usableCatalog({ majors: [] }), null);
    assert.equal(usableCatalog(null), null);
});

test("the copy is iOS's, word for word, with no \"AI\"", () => {
    assert.equal(COPY.checkingSchool, "Checking your school…");
    assert.equal(COPY.checkFailed, "Couldn't check your school");
    assert.equal(COPY.noMajorMatch, "No match. Try \"Other\".");
    assert.equal(COPY.majorHint, "Optional. Helps you see people in your classes!");
    for (const value of Object.values(COPY)) assert.doesNotMatch(String(value), /\bAI\b/);
});

test("api.js asks the two public paths", async () => {
    const calls = [];
    const request = async (path, options) => { calls.push({ path, options }); return {}; };
    await fetchSchoolKind(request, 77);
    await fetchMajorCatalog(request);
    assert.deepEqual(calls, [
        { path: "/highschools/77/kind", options: { auth: false } },
        { path: "/majors", options: { auth: false } },
    ]);
});

test("the demo majors fixture is the server's catalog shape", () => {
    assert.match(DEMO_MAJOR_CATALOG.version, /^[0-9a-f]{16}$/);
    for (const major of DEMO_MAJOR_CATALOG.majors) assert.deepEqual(Object.keys(major).sort(), ["area", "emoji", "key", "label"]);
    const source = readFileSync(new URL("../../app/signup/demo.js", import.meta.url), "utf8");
    assert.match(source, /signupKind=college/);
});
