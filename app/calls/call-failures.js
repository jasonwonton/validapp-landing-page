// A call that stopped without the person choosing to end it, after the
// server already knew of it (start-blocked.js covers the taps that never
// reach the server). These left no trace: on 2026-12-07 a browser caller was
// "kicked out" of eight calls within seconds and diagnostics held only the
// end-of-call summaries. The event names are the iOS app's, so one query
// reads both clients; the step that failed is the stage. Reported once per
// event, stage and call, at most 24 a page load. Best effort: never throws, never sends names, URLs
// or raw error messages.
import { callDiagnosticContext, sendCallDiagnostic } from './call-diagnostics.js';

const CONNECT_STAGES = ['livekit_load', 'join_credentials', 'room_connect', 'microphone_publish', 'camera_publish'];

export const CALL_FAILURE_EVENTS = {
    'call.start_failed': { stages: ['start_request'], message: 'The server did not start a call from the browser.' },
    'call.accept_failed': { stages: ['accept_request'], message: 'The server did not accept a call answered in the browser.' },
    'call.media_connect_failed': { stages: CONNECT_STAGES, message: 'A call in the browser could not connect its media.' },
    'call.unexpected_disconnect': { stages: ['room_disconnected', 'page_closed', 'session_expired'], message: 'A call in the browser ended without a hang-up.' },
};

const CALL_STATES = new Set(['ringing', 'active', 'ended', 'declined', 'missed', 'cancelled', 'failed']);
const ROOM_STATES = new Set(['disconnected', 'connecting', 'reconnecting', 'connected', 'disconnecting']);
const MAX_REPORTS_PER_PAGE = 24;
const reported = new Set();
let sent = 0;

// The event a failed step belongs to, or null for a step that is reported
// elsewhere (the microphone check) or not at all (looking a call up).
export function callFailureEvent(stage) {
    if (stage === 'start_request') return 'call.start_failed';
    if (stage === 'accept_request') return 'call.accept_failed';
    return CONNECT_STAGES.includes(stage) ? 'call.media_connect_failed' : null;
}

function wholeNumber(value, minimum, maximum) {
    return Number.isInteger(value) && value >= minimum && value <= maximum ? value : null;
}

// LiveKit's DisconnectReason arrives as a number; `names` is the SDK's own
// enum, which maps the number back to its name.
export function disconnectReasonLabel(reason, names = null) {
    const name = typeof reason === 'string' ? reason : names?.[reason];
    if (typeof name === 'string' && /^[A-Za-z_]{1,48}$/.test(name)) return name.toLowerCase();
    const number = wholeNumber(reason, 0, 999);
    return number === null ? null : `reason_${number}`;
}

export function reportCallFailure(event, stage, {
    callId = null, callState = null, direction = 'outgoing', mediaType = 'audio',
    error = null, connectedSeconds = null, roomState = null, disconnectReason = null,
} = {}) {
    try {
        const definition = CALL_FAILURE_EVENTS[event];
        if (!definition?.stages.includes(stage)) return;
        const id = /^[0-9a-f-]{36}$/i.test(String(callId || '')) ? String(callId) : null;
        // Once per step of a call the server knows; a failure with no call
        // yet (the start request) has nothing to repeat for. Capped per page
        // load either way.
        if (sent >= MAX_REPORTS_PER_PAGE) return;
        const key = id ? `${event}:${stage}:${id}` : null;
        if (key && reported.has(key)) return;
        if (key) reported.add(key);
        sent += 1;
        const context = callDiagnosticContext({ stage, direction, mediaType });
        if (id) context.call_id = id;
        if (CALL_STATES.has(callState)) context.call_state = callState;
        if (ROOM_STATES.has(roomState)) context.livekit_connection_state = roomState;
        const seconds = wholeNumber(Math.floor(Number(connectedSeconds)), 0, 86_400);
        if (connectedSeconds !== null && seconds !== null) context.call_connected_seconds = String(seconds);
        if (/^[A-Za-z]{1,48}$/.test(error?.name || '')) context.error_code = error.name;
        const status = wholeNumber(error?.status, 100, 599);
        if (status !== null) context.http_status = String(status);
        // The server's own refusal code (call_conflict, call_capacity…), else
        // LiveKit's ConnectionErrorReason number.
        const serverCode = error?.detail?.code || error?.code;
        const liveKitReason = wholeNumber(error?.reason, 0, 999);
        if (typeof serverCode === 'string' && /^[a-z_]{1,48}$/.test(serverCode)) context.underlying_error_code = `api.${serverCode}`;
        else if (liveKitReason !== null) context.underlying_error_code = `livekit.${liveKitReason}`;
        if (disconnectReason) context.call_end_reason = disconnectReason;
        void sendCallDiagnostic(event, definition.message, context);
    } catch (_) { /* Diagnostics must never get in the way of a call. */ }
}
