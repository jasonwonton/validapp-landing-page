import { unlockProgress } from "./asks/classmates-model.js";

// The profile preview is capped. Search needs the authorized school list.
// Check the response too: eligibility may have changed during the read.
export async function schoolPeople(api, viewer, signal) {
    const access = await api.getClassmatesStatus(viewer);
    if (signal.aborted || access?.is_unlocked !== true) return [];
    const { classmates, headers } = await api.getClassmatesWithMetadata(viewer, "", null, { signal });
    if (signal.aborted || !unlockProgress(headers).isUnlocked) return [];
    if (!Array.isArray(classmates)) throw new Error("Roster unavailable");
    return classmates;
}
