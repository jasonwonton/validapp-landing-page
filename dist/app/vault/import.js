// Photos and videos added to Memories from this device (iOS VaultStore.save,
// VaultSaver). Loaded the first time someone taps Camera Roll. Each pick is
// prepared like any other upload (a photo is redrawn as a JPEG, which drops
// its location and camera data; the server strips a video's), sent through the
// Story uploads, then filed with POST /users/{id}/vault.
import { prepareChatMedia } from "../chat/media.js";
import { deliverMemory } from "../media-delivery.js";

const newId = () => crypto.randomUUID();

export function createMemorySaves({ api, client, getConfig, onChange, onSaved }) {
    // One entry per pick: { userId, record, controller, failed }.
    let saves = [];
    const mine = (userId, failed) => saves.filter((save) => save.userId === userId && save.failed === failed);

    async function run(save) {
        save.failed = false;
        save.controller = new AbortController();
        const { signal } = save.controller;
        onChange();
        try {
            await deliverMemory(api, client, save.userId, save.record, { signal });
            if (signal.aborted) return;
            saves = saves.filter((entry) => entry !== save);
            onChange();
            onSaved(save.userId);
        } catch (_) {
            if (signal.aborted) return;
            save.failed = true;
            onChange();
        }
    }

    return {
        saving: (userId) => mine(userId, false).length,
        failed: (userId) => mine(userId, true).length,
        /** Rejects with the reason when the file can't be used; the upload itself reports through onChange. */
        async add(userId, file, isCurrent) {
            const media = await prepareChatMedia(file, { config: getConfig() });
            if (!isCurrent()) return;
            const save = {
                userId, failed: false, controller: null,
                record: {
                    file: media.file, thumbnail: media.thumbnail, duration_ms: media.durationMs,
                    content_type: media.contentType || media.file.type, ingest: media.ingest === true,
                    upload_request_id: newId(), save_request_id: newId(), captured_at: new Date().toISOString(),
                },
            };
            saves.push(save);
            void run(save);
        },
        retry(userId) { mine(userId, true).forEach((save) => void run(save)); },
        discard(userId) {
            saves = saves.filter((save) => save.userId !== userId || !save.failed);
            onChange();
        },
        /** Another account is signed in: nothing of the last one's goes on. */
        stop() {
            saves.forEach((save) => save.controller?.abort());
            saves = [];
        },
    };
}
