// Privacy's Texts as this tab last had them. Play's question after a vote
// (play-extras/text-question.js) and the Privacy screen share them, so an
// answer to one shows in the other at once.

let known = null; // { userId, settings }
let saving = null;
let changes = 0; // a read that started before one is out of date

/** What the server last said, or null: not read yet, or a change is on its way. */
export const knownTextSettings = (userId) => (!saving && known?.userId === userId ? known.settings : null);

/** An older server has no such setting: this rejects. */
export async function readTextSettings(api, userId) {
    await saving;
    const since = changes;
    const settings = await api.getTextSettings(userId);
    if (since !== changes) return readTextSettings(api, userId);
    known = { userId, settings };
    return settings;
}

/** Saves the choices given. Rejects, with nothing changed here, when the server didn't. */
export async function saveTextSettings(api, userId, choices) {
    changes += 1;
    const save = api.setTextSettings(userId, choices);
    const own = saving = save.then(() => null, () => null);
    try {
        const settings = await save;
        const before = known?.userId === userId ? known.settings : null;
        // The answer to a save has only the choices. One made about picks, here or in Privacy, isn't asked for again.
        known = { userId, settings: { ...before, ...settings, ...("pick_texts" in choices && { ask_pick_texts: false }) } };
        return known.settings;
    } finally { if (saving === own) saving = null; }
}
