// The sign-up school picker's list, as iOS builds it (SchoolSelectionViewModel,
// SchoolPickerRow): what the typed words ask for, the order of the answers and
// how a row reads. iOS searches its own copy of every school; here the server
// does (GET /highschools/search), and the schools near a ZIP are known already.

/** The server drops shorter words and cuts longer text (app/config/school_search.py). */
const MIN_CHARACTERS = 2;
const MAX_CHARACTERS = 80;

export const schoolQuery = (text) => String(text || "").trim().replace(/\s+/g, " ").toLowerCase().slice(0, MAX_CHARACTERS);
export const isZip = (query) => /^\d{5}$/.test(query);
export const isSchoolSearch = (query) => query.length >= MIN_CHARACTERS && !isZip(query);

/** iOS memberCountText: "412", "1.2k". */
export const memberCountText = (count) => (count < 1000 ? String(count) : `${(count / 1000).toFixed(1)}k`);

const capitalized = (text) => text.toLowerCase().replace(/(^|[^\p{L}'’])\p{L}/gu, (start) => start.toUpperCase());

/** iOS normalizedSchoolName: only a name in capitals is changed. */
export function schoolName(school) {
    const name = String(school?.name || "").trim();
    return /\p{L}/u.test(name) && name === name.toUpperCase() ? capitalized(name) : name;
}

/** First letters of the first and last words: "Carmichael (Bessie)/FEC" is "CF". */
export function schoolInitials(school) {
    const words = schoolName(school).match(/[\p{L}\p{N}]+/gu) || [];
    if (words.length < 2) return (words[0] || "?").slice(0, 2).toUpperCase();
    return (words[0][0] + words.at(-1)[0]).toUpperCase();
}

/** "Ithaca, NY · 0.8 mi". */
export function schoolPlace(school) {
    const city = capitalized(String(school?.city || "").trim());
    const state = String(school?.state || "").trim();
    const place = [city, state.length <= 3 ? state.toUpperCase() : capitalized(state)].filter(Boolean).join(", ");
    const miles = school?.distance_miles;
    if (!Number.isFinite(miles)) return place;
    return [place, `${miles < 10 ? miles.toFixed(1) : Math.round(miles)} mi`].filter(Boolean).join(" · ");
}

/**
 * The rows for a query: schools near the ZIP that match and the server's
 * answer, each once. Names that start with the words come first, then the
 * nearer school; the rest keep the server's order.
 */
export function matchingSchools(query, nearby, found = []) {
    if (!query || isZip(query)) return nearby;
    const near = new Map(nearby.map((school) => [String(school.id), school]));
    const matches = nearby.filter((school) => `${school.name} ${school.city || ""} ${school.state || ""}`.toLowerCase().includes(query));
    const rows = new Map([...found, ...matches].map((school) => [String(school.id), near.get(String(school.id)) || school]));
    const starts = (school) => Number(!String(school.name).toLowerCase().startsWith(query));
    const miles = (school) => (Number.isFinite(school.distance_miles) ? school.distance_miles : Infinity);
    // Two schools with no distance: Infinity − Infinity is NaN, so neither moves.
    return [...rows.values()].sort((a, b) => starts(a) - starts(b) || miles(a) - miles(b) || 0);
}

/** SchoolRequestModel.looksLikeCollege: the server lists a school with such a name as a college (the same words). */
export function looksLikeCollege(name) {
    const says = (words) => new RegExp(`\\b(?:${words})\\b`, "i").test(name);
    return says("university|universidad|college|institute|polytechnic|conservatory|seminary|school of (?:medicine|law|nursing|pharmacy|dentistry|business|public health|social work|theology)|medical school|law school")
        && !says("high|middle|elementary|junior high|primary|prep|preparatory|hs|ms|k-?8|k-?12|grade school|intermediate|charter school|montessori");
}
