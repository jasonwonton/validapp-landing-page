// POST /users/{id}/contacts in chunks (the server answers a browser once it
// has processed up to 250). A dropped connection is tried once more; the rest
// still upload, until `current` says stop. Answers the rows it stored, their hashes ([phoneKey, hash]) and
// the error of what it didn't.

import { acceptedHashes } from "./model.js";

const CHUNK = 250;

export async function uploadContacts(api, userId, contacts, { current = () => true, wait = 1000 } = {}) {
    const accepted = [];
    let error = null;
    for (let offset = 0; offset < contacts.length && current(); offset += CHUNK) {
        const chunk = contacts.slice(offset, offset + CHUNK);
        for (let attempt = 0; ; attempt += 1) {
            try {
                const rows = await api.addContacts(userId, chunk);
                if (Array.isArray(rows)) accepted.push(...rows);
                break;
            } catch (failure) {
                const again = attempt === 0 && current() && !(failure?.status >= 400 && failure.status < 500 && failure.status !== 408);
                if (!again) { error = failure; break; }
                await new Promise((resolve) => setTimeout(resolve, wait));
                if (!current()) { error = failure; break; }
            }
        }
    }
    return { accepted, hashes: acceptedHashes(accepted), error };
}
