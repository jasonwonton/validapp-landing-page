// Sign-up's own server calls, by path (app/feature-request.js). Both are
// public: onboarding asks before an account exists.

/** GET /api/v1/highschools/{school_id}/kind → { school_id, is_college }; 404 "School not found". */
export function fetchSchoolKind(request, schoolId) {
    return request(`/highschools/${encodeURIComponent(schoolId)}/kind`, { auth: false });
}

/** GET /api/v1/majors → { version, areas[{key,label,emoji}], majors[{key,label,emoji,area}] }. */
export function fetchMajorCatalog(request) {
    return request("/majors", { auth: false });
}
