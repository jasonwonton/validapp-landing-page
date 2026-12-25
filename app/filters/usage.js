// How people use the filters people made (iPhone CameraFilterUsageEvents):
// a photo or video taken with one that was really sent, posted or saved, and
// a filter's link shared. Nothing waits for it: a failed event is tried once
// more after a moment, then dropped. The server keeps one a day of each.
//
//   const usage = createFilterUsage({ api });          one for each account
//   usage.report(filterId, uses({ video, places: ["chat", "story"] }));
//   usage.end();                                       at sign-out

export const SHARED = Object.freeze({ kind: "shared" });
export const PLACES = Object.freeze(["post", "chat", "story", "saved"]);
/** The events of one capture: one for each place that took it. */
export const uses = ({ video = false, places = [] }) => places.filter((where) => PLACES.includes(where)).map((where) => ({ kind: video ? "used_video" : "used_photo", where }));

/** @param {{ api: { event(filterId: string, kind: string, where?: string): Promise<unknown> }, retryDelay?: number }} options */
export function createFilterUsage({ api, retryDelay = 3000 }) {
    const waiting = new Map();
    let ended = false;
    const pause = () => new Promise((resolve) => {
        const timer = setTimeout(() => { waiting.delete(timer); resolve(); }, retryDelay);
        waiting.set(timer, resolve);
    });
    return {
        async report(filterId, events) {
            if (!filterId) return;
            for (const { kind, where } of events || []) {
                for (let attempt = 0; attempt < 2 && !ended; attempt++) {
                    if (attempt) { await pause(); if (ended) return; }
                    try { await api.event(filterId, kind, where); break; } catch (_) { /* Once more, then dropped. */ }
                }
            }
        },
        /** The account has gone: what waits is dropped, and nothing more is sent. */
        end() {
            ended = true;
            for (const [timer, resolve] of waiting) { clearTimeout(timer); resolve(); }
            waiting.clear();
        },
    };
}
