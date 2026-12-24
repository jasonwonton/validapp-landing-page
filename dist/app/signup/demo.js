// Localhost demo fixtures for sign-up's own paths (?demo=1&signup=1), with
// the server's exact shapes (six7 app/api/highschools.py).
//
// URL params:
//   signupKind=college   every school answers is_college: true
//   signupKind=fail      the kind lookup always fails (503)
//   signupKind=failonce  the first kind lookup fails, Try again then succeeds
//   signupKind=pending   the kind lookup never answers (the checking state)
//   (default)            a school added during sign-up whose name says college
//                        ("… University", "… College") is a college, as the
//                        server decides; every other school is not
//   signupMajors=fail    GET /majors fails (503)
//   signupMajors=pending GET /majors never answers

import { demoError } from "../feature-request.js";
import { DEMO_MAJOR_CATALOG } from "./demo-majors.js";

const COLLEGE_WORDS = /\b(?:university|college|institute|polytechnic|conservatory|seminary)\b/i;
const K12_WORDS = /\b(?:high|middle|elementary|primary|prep|preparatory|academy)\b/i;

export function createDemo(api) {
    const params = new URLSearchParams(location.search);
    const kindMode = params.get("signupKind");
    const majorsMode = params.get("signupMajors");
    let kindFailures = 0;

    function schoolName(id) {
        if (String(api.profile?.school_id) === String(id)) return api.profile.school_name;
        const all = [...(api.resolvedSchools || []), ...(api.nearbySchools || [])];
        return all.find((school) => String(school.id) === String(id))?.name || "";
    }

    return {
        async request(path, options = {}) {
            const method = String(options.method || "GET").toUpperCase();
            const kind = /^\/highschools\/(\d+)\/kind$/.exec(path);
            if (kind && method === "GET") {
                await new Promise((resolve) => setTimeout(resolve, 250));
                if (kindMode === "pending") return new Promise(() => {});
                if (kindMode === "fail" || (kindMode === "failonce" && kindFailures++ === 0)) {
                    throw demoError(503, "Valid is temporarily unavailable. Please try again in a moment.");
                }
                const id = Number(kind[1]);
                const name = schoolName(id);
                if (!name && kindMode !== "college") throw demoError(404, "School not found");
                const isCollege = kindMode === "college" || (COLLEGE_WORDS.test(name) && !K12_WORDS.test(name));
                return { school_id: id, is_college: isCollege };
            }
            if (path === "/majors" && method === "GET") {
                await new Promise((resolve) => setTimeout(resolve, 200));
                if (majorsMode === "pending") return new Promise(() => {});
                if (majorsMode === "fail") throw demoError(503, "Valid is temporarily unavailable. Please try again in a moment.");
                return structuredClone(DEMO_MAJOR_CATALOG);
            }
            throw demoError(404, `No sign-up demo route for ${method} ${path}`);
        },
    };
}

// GET /highschools/search over the demo's own list: every word must match the
// name or city; names that start with the query first, then more members.
export async function searchDemoSchools(api, query, limit) {
    await new Promise((resolve) => setTimeout(resolve, 150));
    const phrase = String(query).toLowerCase();
    const words = phrase.split(" ").filter((word) => word.length > 1);
    const nearby = (await api.getNearbySchools("90210")).schools.map((school) => ({ ...school, distance_miles: undefined }));
    api.nearbySchools = [...nearby, ...(api.resolvedSchools || []),
        { id: 901, name: "Westbrook High School", city: "Portland", state: "OR", logo_url: "", member_count: 1240, min_grade: 9, max_grade: 12 },
        { id: 902, name: "WESTFIELD MIDDLE SCHOOL", city: "AUSTIN", state: "tx", logo_url: "", member_count: 38, min_grade: 6, max_grade: 8 },
        { id: 903, name: "North Westview Academy", city: "Denver", state: "CO", logo_url: "", member_count: 0, min_grade: 9, max_grade: 12 },
    ];
    const later = (school) => Number(!school.name.toLowerCase().startsWith(phrase));
    const schools = api.nearbySchools
        .filter((school) => words.length && words.every((word) => `${school.name} ${school.city}`.toLowerCase().includes(word)))
        .sort((a, b) => later(a) - later(b) || (b.member_count || 0) - (a.member_count || 0));
    return { query: phrase, schools: schools.slice(0, limit) };
}
