// The profile preview is capped; a people picker needs the whole school list.
// Like the iPhone's pickers (ChatPeopleDirectory), it offers everyone before
// the day's votes too: only Classmates and Target a classmate are locked, and
// they check for themselves (classmate-roster.js).
export async function schoolPeople(api, viewer, signal) {
    let answer;
    try { answer = await api.getClassmatesWithMetadata(viewer, "", null, { signal }); }
    catch (error) {
        // An account without a school has nobody to list, not a failed read.
        if (error?.status === 400) return [];
        throw error;
    }
    if (signal.aborted) return [];
    if (!Array.isArray(answer?.classmates)) throw new Error("Roster unavailable");
    return answer.classmates;
}
