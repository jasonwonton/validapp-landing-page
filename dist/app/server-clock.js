// The page's one estimate of the server's time, for reading call deadlines.
//
// Call deadlines (`ringing_expires_at`, `max_ends_at`) are instants on the
// server's clock. Compared with Date.now() on a computer or phone whose clock is
// set wrong, they come out early or late: on 2026-12-16 a phone 47 s fast saw
// every call as already expired. Call code compares them with
// `serverClock.millisecondsUntil()` instead.
//
// Same estimator as the iPhone app (Six7Core ServerClock): the estimate comes
// only from API round trips, never from when a push or event arrived, so a late
// delivery is never mistaken for a wrong clock:
//     offset = server time − (sent + received) / 2
// wrong by at most half the round trip. The server's time is `X-Server-Now`
// (epoch seconds) when the API sends it, else the standard `Date` header: whole
// seconds, and the server (uvicorn) refreshes it about once a second, so it runs
// 0–2 s behind; it counts as a 2 s window (one more second of uncertainty).
// The sample with the least uncertainty (half its round trip plus a drift
// allowance for its age) is kept, anchored to performance.now(), which a manual clock change does not move.
//
// Only responses that certainly came from the server just now count: api.js
// sends every request with `cache: "no-store"`, the service worker never
// answers /api/, and a response carrying a non-zero `Age` (a shared cache
// served it) is ignored. Round trips over 4 s are ignored.
//
// Browsers may pause performance.now() while the computer sleeps, and the
// person may change the clock; either shows as the two clocks drifting apart
// since the sample. Then the sample is dropped until the next API response.
//
// Offsets under 5 s are not applied (a right clock behaves exactly as before);
// offsets over 24 h are distrusted. Nothing is stored: each page measures on its
// first API request (the session check).

export const TOLERANCE_MS = 5_000;
export const MAXIMUM_CORRECTION_MS = 86_400_000;
export const MAXIMUM_ROUND_TRIP_MS = 4_000;
export const MAXIMUM_AGE_MS = 86_400_000;
// Disagreement between Date.now() and performance.now() since the sample beyond
// which it no longer holds (sleep, or the clock was changed).
export const CLOCK_JUMP_MS = 2_000;
const DRIFT_PER_MS = 1e-4;
const DATE_HEADER_RESOLUTION_MS = 2_000;

export function createServerClock({ wall = () => Date.now(), monotonic = () => performance.now() } = {}) {
    // { serverMinusMonotonic, wallMinusMonotonic, uncertainty, measuredAt }
    let sample = null;

    const uncertainty = (candidate, at) => candidate.uncertainty + Math.max(0, at - candidate.measuredAt) * DRIFT_PER_MS;

    function current() {
        if (!sample) return null;
        const at = monotonic();
        const age = at - sample.measuredAt;
        const jump = Math.abs(wall() - at - sample.wallMinusMonotonic);
        if (age < 0 || age > MAXIMUM_AGE_MS || jump > CLOCK_JUMP_MS) { sample = null; return null; }
        return sample;
    }

    /** One round trip: `serverTime` (epoch ms) stamped between `sentAt` and `receivedAt` (performance.now()). */
    function record({ serverTime, sentAt, receivedAt, resolution = 0 }) {
        const roundTrip = receivedAt - sentAt;
        if (!Number.isFinite(serverTime) || !Number.isFinite(roundTrip) || roundTrip < 0 || roundTrip > MAXIMUM_ROUND_TRIP_MS) return false;
        const midpoint = (sentAt + receivedAt) / 2;
        const candidate = {
            serverMinusMonotonic: serverTime + resolution / 2 - midpoint,
            wallMinusMonotonic: wall() - receivedAt,
            uncertainty: roundTrip / 2 + resolution / 2,
            measuredAt: receivedAt,
        };
        // Distrust, rather than apply, a correction over a day.
        if (Math.abs(candidate.serverMinusMonotonic - candidate.wallMinusMonotonic) > MAXIMUM_CORRECTION_MS) return false;
        const kept = current();
        if (kept && uncertainty(kept, receivedAt) < uncertainty(candidate, receivedAt)) return false;
        sample = candidate;
        return true;
    }

    /** Server time minus this device's time in ms, or null with no usable sample. */
    function offset() {
        const kept = current();
        return kept ? kept.serverMinusMonotonic + monotonic() - wall() : null;
    }

    /** The offset applied: 0 without a sample, within the tolerance or beyond the maximum. */
    function correction() {
        const value = offset();
        return value === null || Math.abs(value) < TOLERANCE_MS || Math.abs(value) > MAXIMUM_CORRECTION_MS ? 0 : value;
    }

    return {
        record,
        offset,
        correction,
        measured: () => offset() !== null,
        /** The server's time now, as best known (Date.now() before any sample). */
        now: () => wall() + correction(),
        /** Milliseconds until a server instant (epoch ms), or null before any sample. */
        measuredMillisecondsUntil: (serverInstant) => offset() === null ? null : serverInstant - (wall() + correction()),
        /** Records an API response if it certainly came from the server just now. */
        observe(response, { method = "GET", cache, sentAt, receivedAt } = {}) {
            const headers = response?.headers;
            if (!headers?.get || response.type === "opaque") return false;
            const reading = !["POST", "PUT", "PATCH", "DELETE"].includes(String(method).toUpperCase());
            if (reading && cache !== "no-store") return false;
            if (Number(headers.get("age")) > 0) return false;
            const stamp = Number(headers.get("x-server-now"));
            if (Number.isFinite(stamp) && stamp > 1_000_000_000) return record({ serverTime: stamp * 1000, sentAt, receivedAt });
            const date = Date.parse(headers.get("date") || "");
            if (!Number.isFinite(date)) return false;
            return record({ serverTime: date, sentAt, receivedAt, resolution: DATE_HEADER_RESOLUTION_MS });
        },
        reset() { sample = null; },
    };
}

export const serverClock = createServerClock();

/** Wraps a fetch so each API response it returns can measure the clock. */
export function measuringFetch(fetcher, clock = serverClock) {
    return async (url, init = {}) => {
        const sentAt = performance.now();
        const response = await fetcher(url, init);
        try { clock.observe(response, { method: init.method || "GET", cache: init.cache, sentAt, receivedAt: performance.now() }); }
        catch (_) { /* Measuring never affects the request. */ }
        return response;
    };
}
