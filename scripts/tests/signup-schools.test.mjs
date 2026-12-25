import assert from "node:assert/strict";
import test from "node:test";
import { isSchoolSearch, isZip, looksLikeCollege, matchingSchools, memberCountText, schoolInitials, schoolName, schoolPlace, schoolQuery } from "../../app/signup/schools.js";

const school = (id, name, extra = {}) => ({ id, name, city: "Denver", state: "CO", ...extra });
const ids = (schools) => schools.map(({ id }) => id);

test("two characters search, five digits are a ZIP, long text is cut", () => {
    assert.equal(schoolQuery("  West   View "), "west view");
    assert.equal(schoolQuery("x".repeat(200)).length, 80);
    assert.deepEqual(["", "w", "we", "9021", "90210", "902101"].map(isSchoolSearch), [false, false, true, true, false, true]);
    assert.ok(isZip("90210") && !isZip("9021a"));
});

test("names that start with the words come first, then the nearer school, then the server's order", () => {
    const nearby = [school(1, "Old Westview", { distance_miles: 0.4 }), school(2, "Westview High", { distance_miles: 9 }), school(3, "Lincoln High", { distance_miles: 1 }), school(4, "Westview Middle", { distance_miles: 2 })];
    const found = [school(8, "Westview Far"), school(2, "Westview High"), school(9, "Westview Farther"), school(7, "North Westview")];
    const rows = matchingSchools("westview", nearby, found);
    assert.deepEqual(ids(rows), [4, 2, 8, 9, 1, 7]);
    // The row near the ZIP keeps its distance.
    assert.equal(rows[1].distance_miles, 9);
    assert.deepEqual(ids(matchingSchools("", nearby, found)), [1, 2, 3, 4]);
    assert.deepEqual(ids(matchingSchools("90210", nearby)), [1, 2, 3, 4]);
    assert.deepEqual(ids(matchingSchools("denver", nearby)), [1, 3, 4, 2]);
    assert.deepEqual(matchingSchools("nothing", nearby, []), []);
});

test("a row reads as on the iPhone", () => {
    assert.equal(schoolName({ name: "ST. MARY'S HIGH SCHOOL" }), "St. Mary's High School");
    assert.equal(schoolName({ name: "McKinley High" }), "McKinley High");
    assert.equal(schoolInitials({ name: "Carmichael (Bessie)/FEC" }), "CF");
    assert.equal(schoolInitials({ name: "Westview" }), "WE");
    assert.equal(schoolInitials({ name: "" }), "?");
    assert.equal(schoolPlace({ city: "san francisco", state: "ca", distance_miles: 0.84 }), "San Francisco, CA · 0.8 mi");
    assert.equal(schoolPlace({ city: "ITHACA", state: "new york", distance_miles: 12.4 }), "Ithaca, New York · 12 mi");
    assert.equal(schoolPlace({ city: null, state: "NY", distance_miles: null }), "NY");
    assert.deepEqual([0, 999, 1000, 1240].map(memberCountText), ["0", "999", "1.0k", "1.2k"]);
});

test("a name that says college is one, unless it is a K-12 school's", () => {
    for (const name of ["Cornell University", "Ithaca College", "Albany Law School", "Rensselaer Polytechnic Institute", "Yale School of Medicine"]) assert.equal(looksLikeCollege(name), true, name);
    for (const name of ["College Park High School", "University Prep", "Cornell", "Collegiate Academy", "Westview High School", ""]) assert.equal(looksLikeCollege(name), false, name);
});
