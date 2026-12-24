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
            return true;
        } catch (_) {
            if (signal.aborted) return;
            save.failed = true;
            onChange();
        }
    }

    function begin(userId, media, extra) {
        const save = {
            userId, failed: false, controller: null,
            record: {
                file: media.file, thumbnail: media.thumbnail, duration_ms: media.durationMs,
                content_type: media.contentType || media.file.type, ingest: media.ingest === true,
                upload_request_id: newId(), save_request_id: newId(), captured_at: new Date().toISOString(), ...extra,
            },
        };
        saves.push(save);
        return save;
    }

    return {
        saving: (userId) => mine(userId, false).length,
        failed: (userId) => mine(userId, true).length,
        /** Rejects with the reason when the file can't be used; the upload itself reports through onChange. */
        async add(userId, file, isCurrent) {
            const media = await prepareChatMedia(file, { config: getConfig() });
            if (!isCurrent()) return;
            void run(begin(userId, media));
        },
        /**
         * A capture already prepared by a camera: true once it is in Memories.
         * One that fails while its review is still open is the review's to
         * say; after that it waits here, with Memories' own Retry.
         */
        async keep(userId, media, isCurrent) {
            const save = begin(userId, media, { capture_id: media.captureId || null, text_overlays: media.textOverlays || null });
            if (await run(save)) return true;
            if (isCurrent()) { saves = saves.filter((entry) => entry !== save); onChange(); }
            return false;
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
