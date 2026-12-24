import { callIcon, createCallLayout, createCallTile } from "./layout.js";
import { createCallFaces } from "./faces.js";
import { createCallFloat } from "./float.js";
import { createSystemWindow } from "./system-window.js";
import { uiIcon } from '../ui-icons-more.js';
import { userMessage } from '../user-message.js';
import { confirmSheet } from '../ui-dialogs.js';
import { openConnectedPeople } from "./participants.js";
import { createRingback, createRingtone } from './ringback.js';
import { createAudioUnlock } from './audio-unlock.js';
import { reportCallStartBlocked } from './start-blocked.js';
import { AUDIO_SAMPLE_INTERVAL_MS, CallAudioHealth, readIncomingAudioStats, readOutgoingAudioStats } from './audio-health.js';
import { sendCallQualitySummary } from './call-diagnostics.js';
import { callFailureEvent, disconnectReasonLabel, reportCallFailure } from './call-failures.js';
import { remaining } from "./active.js";
import { isGroupChatSummary } from "../chat/models.js";
import { serverClock } from '../server-clock.js';
const TERMINAL_STATES = new Set(["ended", "declined", "missed", "cancelled", "failed"]);
// The server's ring window when a call does not show it (CALL_RINGING_SECONDS)
// and the longest it can be configured to.
const DEFAULT_RING_MS = 45_000, MAXIMUM_RING_MS = 120_000;
// LiveKit's DisconnectReason.DUPLICATE_IDENTITY: the same account joined the
// room from another device (the identity is the user id).
const DUPLICATE_IDENTITY = 2;

// Calls this tab started or answered. The server's invitation state is per
// person, not per device: joining a call already answered on another device
// would take the room from that device (same LiveKit identity), and its
// hang-up would end a 1:1 call for both people. Kept in sessionStorage so a
// reload of this tab still counts as here.
const JOINED_HERE_KEY = 'valid:calls-joined-here';
function readJoinedHere() {
    try { return new Set((JSON.parse(sessionStorage.getItem(JOINED_HERE_KEY) || '[]') || []).map(String)); }
    catch (_) { return new Set(); }
}
function writeJoinedHere(ids) {
    try { sessionStorage.setItem(JOINED_HERE_KEY, JSON.stringify([...ids].slice(-16))); } catch (_) { /* Memory still holds it. */ }
}
// How long an ended call says why before its screen closes.
const OUTCOME_MS = 2500;
const POOR_CONNECTION = new Set(['poor', 'lost']);

// CallParticipantSummaryPolicy.connectedTitle.
function connectedTitle(people) {
    const names = people.map(person => person.name?.trim() || 'Student');
    if (!names.length) return 'Waiting for others…';
    if (names.length < 3) return names.join(' and ');
    return `${names[0]}, ${names[1]} + ${names.length - 2}`;
}

const callOutcome = state => ({ declined: 'Call declined', missed: 'No answer', cancelled: 'Call cancelled', failed: 'Could not connect' }[state] || 'Call ended');

async function loadLiveKit() {
    if (typeof globalThis.__VALID_LIVEKIT_LOADER__ === "function") {
        return globalThis.__VALID_LIVEKIT_LOADER__();
    }
    return import("./livekit.bundle.js");
}

// A permission prompt the browser never answers (hidden, quieted, or behind
// another window) would otherwise leave "Connecting…" up with nothing sent.
export const MICROPHONE_CHECK_TIMEOUT_MS = 30000;

function permissionMessage(error, mediaType) {
    if (error?.name === "MicrophoneTimeoutError") {
        return "Your browser didn’t answer the microphone request. Allow the microphone for Valid in your browser settings, then try again.";
    }
    if (error?.name === "NotAllowedError" || error?.name === "SecurityError") {
        return `Allow ${mediaType === "video" ? "camera and microphone" : "microphone"} access in your browser settings, then try again.`;
    }
    if (error?.name === "NotFoundError") return "No usable microphone was found on this device.";
    return userMessage(error, "This device could not start the call.");
}

export function createCallsController({ api, getUser, getConfig, getFriends, showToast, onCallChanged }) {
    // History refresh is independent of media cleanup and cannot fail a call.
    function notifyHistory(call) {
        if (call?.chat_id) void Promise.resolve().then(() => onCallChanged?.(call)).catch(() => {});
    }
    let currentCall = null;
    let pendingJoin = null, joinedExisting = null;
    let participantSheet = null;
    let room = null;
    let liveKit = null;
    let cameraReservationId = null;
    let cameraRequestId = null;
    let cameraEnabled = false;
    // The mic starts unpublished. Only an explicit unmuted intent can publish
    // it, including after connecting or recovering a silent microphone.
    let muted = true, muteRequested = false, changingMic = false;
    let operationInFlight = false;
    let ending = false;
    let lifecycleTimer = null;
    let generation = 0;
    let outputDeviceId = '';
    let outgoing = false;
    let ringbackFinished = false;
    let mediaReady = false;
    let reconnecting = false;
    // For call-failures.js: the step a call is on while it sets up, and when
    // its media became ready.
    let callStage = null, mediaReadyAt = 0;
    let facingMode = 'user';
    let cameraPausedForBackground = false;
    let wakeLock = null, wantWakeLock = false;
    let leavePrompt = null;
    let minimized = false;
    let vibrationTimer = null;
    // When this page began ringing for an incoming call (performance.now()).
    let ringStarted = null;
    // The last read of a call (open()), reused by an Accept right after it.
    let lastRead = null;
    // Calls this page already finished (declined, ended, answered elsewhere):
    // a later open() of the same call (the Chats route's, after the ring was
    // opened early) stays quiet instead of ringing or toasting again.
    const handledHere = new Set();
    const joinedHere = readJoinedHere();
    const markJoinedHere = (callId) => { joinedHere.delete(String(callId)); joinedHere.add(String(callId)); writeJoinedHere(joinedHere); };
    const forgetJoinedHere = (callId) => { if (joinedHere.delete(String(callId))) writeJoinedHere(joinedHere); };
    const answeredElsewhere = (call) => call?.viewer_invitation_state === 'accepted' && !joinedHere.has(String(call.id));
    // Shows the state the web already uses for a call answered on another
    // device, and stops: never joins.
    function showAnsweredElsewhere(call) {
        currentCall = call;
        setTitle(call.caller_name || "Valid call");
        return finish({ notifyBackend: false, outcome: "Answered on another device" });
    }
    // The name the call was opened with. The screen shows the first person who
    // joined instead, as ActiveCallView does.
    let callTitle = '', endTimer = null;
    const faces = createCallFaces({ api, viewer: () => getUser()?.id, onChange: () => { if (currentCall || outgoing) renderParticipants(); } });
    // In-call audio checks (audio-health.js): sampled while connected.
    let audioHealth = null, audioTimer = null, audioSampling = false, audioCall = null;
    let soundBlocked = false, micSilent = false, audioWarning = null, autoMicRestarts = { ended: 0, silent: 0 };
    let micRestarting = false;
    // A capture seen ended at the last sample: LiveKit restarts an ended mic
    // itself (LocalParticipant handleTrackEnded), so the page restarts it only
    // if it is still the same ended capture one sample later.
    let endedCapture = null;
    const isCurrent = token => token === generation && !ending;
    const startRequestIds = new Map();
    const attachedMedia = new Map();
    // Participant tiles are keyed and diffed, never rebuilt, so media keeps
    // playing and "Tap to enable sound" does not reappear on every event.
    const tiles = new Map();

    const dialog = document.createElement("dialog");
    dialog.className = "call-overlay";
    dialog.setAttribute("aria-label", "Valid call");
    dialog.innerHTML = `
        <section class="call-card">
            <header><button class="call-round" type="button" data-call-minimize aria-label="Minimize call" hidden></button><button class="call-people" data-call-people aria-label="Participants" type="button" hidden>${uiIcon('person-2-fill')}<span><strong></strong><small></small></span></button><button class="call-round" type="button" data-call-flip aria-label="Switch camera" hidden>${uiIcon('flip')}</button></header>
            <div class="call-network" data-call-network hidden></div>
            <div class="call-deadline" data-call-deadline hidden>
                ${uiIcon("clock")}<span role="alert">Call ending soon</span><span role="timer"></span>
            </div>
            <div class="call-media-grid" data-call-media aria-live="polite"></div>
            <div class="call-identity"><b class="call-participant-avatar" aria-hidden="true"></b><strong data-call-title>Valid call</strong><small data-call-count hidden></small><small data-call-status>Connecting…</small></div>
            <div class="call-incoming-actions hidden" data-call-incoming-actions>
                <button class="call-decline" type="button" data-call-decline aria-label="Decline call">${uiIcon('hangup')}<span aria-hidden="true">Decline</span></button>
                <button class="call-accept" type="button" data-call-accept aria-label="Accept call">${uiIcon('phone')}<span aria-hidden="true">Accept</span></button>
            </div>
            <div class="call-active-actions hidden" data-call-active-actions>
                <button type="button" data-call-audio aria-label="Mute" aria-pressed="false">${uiIcon('mic-filled')}</button>
                <button type="button" data-call-output aria-label="Audio output" hidden>${uiIcon('speaker')}</button>
                <button type="button" data-call-video aria-label="Turn camera on" aria-pressed="false">${uiIcon('video-off')}</button>
                <button class="call-hangup" type="button" data-call-hangup aria-label="End call">${uiIcon('hangup')}</button>
            </div>
            <div class="call-audio-warning" role="alert" data-call-audio-warning hidden>
                <p data-call-audio-warning-text></p>
                <button class="call-enable-sound hidden" type="button" data-call-enable-sound>Tap to enable sound</button>
                <button class="call-enable-sound hidden" type="button" data-call-restart-mic>Restart mic</button>
            </div>
            <button class="call-enable-sound hidden" type="button" data-call-dismiss>Close</button>
            <p class="call-note">Keep Valid open during your call.</p>
        </section>`;
    document.body.append(dialog);

    // iOS CompactAudioCallBar: the call keeps going while the app is used.
    const compactBar = document.createElement('div');
    compactBar.className = 'call-compact-bar';
    compactBar.hidden = true;
    compactBar.setAttribute('role', 'region');
    compactBar.setAttribute('aria-label', 'Ongoing call');
    compactBar.innerHTML = `<button type="button" class="call-compact-return" data-call-restore aria-describedby="callCompactStatus"><b class="call-participant-avatar" aria-hidden="true"></b><span><strong data-call-compact-title></strong><small id="callCompactStatus" data-call-compact-status></small></span>${callIcon('chevron-up')}</button><button type="button" class="call-compact-mute" data-call-compact-mute aria-label="Mute">${uiIcon('mic-filled')}</button><button type="button" class="call-compact-end" data-call-compact-end aria-label="End call">${uiIcon('hangup')}</button>`;
    document.body.append(compactBar);

    const callFloat = createCallFloat({ onReturn: () => restoreCall() });
    const callCard = dialog.querySelector(".call-card");
    const systemWindow = createSystemWindow({
        getVideo: () => callFloat.video() || pictured()?.[1] || null,
        onOpen() {
            if (minimized) showMinimized();
            void resumeCamera();
        },
        onClose({ tapped }) {
            // CallOverlayWindowController.didStopPictureInPicture: back to the call screen.
            if (minimized) (tapped ? restoreCall : showMinimized)();
            if (document.hidden) void handleVisibility();
        },
    });
    const deadlineNotice = dialog.querySelector("[data-call-deadline]");
    const countdown = deadlineNotice.querySelector('[role="timer"]');
    const compactStatus = compactBar.querySelector("[data-call-compact-status]");
    const titleNode = dialog.querySelector("[data-call-title]");
    const statusNode = dialog.querySelector("[data-call-status]");
    const countNode = dialog.querySelector("[data-call-count]");
    const networkNode = dialog.querySelector("[data-call-network]");
    const faceNode = dialog.querySelector(".call-identity > b");
    statusNode.setAttribute('role', 'status');
    statusNode.setAttribute('aria-live', 'polite');
    const mediaNode = dialog.querySelector("[data-call-media]");
    const layout = createCallLayout(mediaNode);
    const incomingActions = dialog.querySelector("[data-call-incoming-actions]");
    const activeActions = dialog.querySelector("[data-call-active-actions]");
    const soundButton = dialog.querySelector("[data-call-enable-sound]");
    const dismissButton = dialog.querySelector('[data-call-dismiss]');
    const audioWarningNode = dialog.querySelector('[data-call-audio-warning]');
    const audioWarningText = dialog.querySelector('[data-call-audio-warning-text]');
    const restartMicButton = dialog.querySelector('[data-call-restart-mic]');
    // The caller's waiting tone refused to start: also "sound blocked".
    let toneBlocked = false;
    const ringback = createRingback({ onBlocked: () => { toneBlocked = true; refreshSoundBlocked(); } });
    const microphoneButton = dialog.querySelector("[data-call-audio]");
    const cameraButton = dialog.querySelector("[data-call-video]");
    const flipButton = dialog.querySelector("[data-call-flip]");
    const minimizeButton = dialog.querySelector("[data-call-minimize]");
    const ringtone = createRingtone();
    // Elements for the remote voice, played inside the Accept or Call tap.
    const audioUnlock = createAudioUnlock();
    // Remote audio elements the browser refused to play (autoplay). This,
    // not LiveKit's AudioContext state, is "call sound blocked": with
    // webAudioMix off the voice plays through these elements, and LiveKit
    // reports a suspended AudioContext (always the case at first on iPhone)
    // as blocked even while they play.
    const refusedAudio = new Set();
    function refreshSoundBlocked() { setSoundBlocked(toneBlocked || refusedAudio.size > 0); }
    function playRemoteAudio(element) {
        const playing = element.play?.();
        if (!playing?.then) return;
        playing.then(() => {
            // A voice is playing: a waiting tone refused earlier no longer matters.
            const changed = refusedAudio.delete(element) || toneBlocked;
            toneBlocked = false;
            if (changed) refreshSoundBlocked();
        }, (error) => {
            if (error?.name !== 'NotAllowedError' || !attachedMedia.has(element)) return;
            refusedAudio.add(element);
            refreshSoundBlocked();
        });
    }
    // While sound is blocked, the person's next tap anywhere in the page
    // (a call answered from a notification has had none) starts it.
    // Asks the worker to close this call's system notification.
    function closeSystemRinger(callId) {
        if (callId) try { navigator.serviceWorker?.controller?.postMessage({ type: 'VALID_CLOSE_CALL_NOTIFICATION', callId: String(callId) }); } catch (_) { /* No worker. */ }
    }
    function soundTap() { if (soundBlocked && room) void enableAudioPlayback(); }
    for (const type of ['click', 'keydown', 'touchend']) document.addEventListener(type, soundTap, true);

    const enabled = () => getConfig()?.enable_calls === true && getConfig()?.enable_web_calls === true;
    const userId = () => getUser()?.id;

    function setTitle(value) {
        callTitle = value;
        titleNode.textContent = value;
    }

    // The person a one-to-one call is with, before and after they join.
    function primaryPerson() {
        const [person] = room?.remoteParticipants.values() || [];
        if (person) return person.identity;
        const others = (currentCall?.participant_user_ids || []).filter(id => String(id) !== String(userId()));
        if (others.length === 1) return others[0];
        return currentCall?.viewer_invitation_state === 'invited' ? currentCall.initiated_by_user_id : null;
    }

    function setStatus(value) {
        statusNode.textContent = value;
        if (deadlineNotice.hidden) compactStatus.textContent = value;
    }

    async function acquireWakeLock() {
        wantWakeLock = true;
        if (wakeLock || document.hidden || !navigator.wakeLock?.request) return;
        try {
            const lock = await navigator.wakeLock.request('screen');
            if (!wantWakeLock) { void lock.release?.().catch(() => {}); return; }
            wakeLock = lock;
            lock.addEventListener?.('release', () => { if (wakeLock === lock) wakeLock = null; });
        } catch (_) { /* Battery saver or an unsupported browser: the call still works. */ }
    }

    function releaseWakeLock() {
        wantWakeLock = false;
        const lock = wakeLock;
        wakeLock = null;
        void lock?.release?.().catch(() => {});
    }

    // Incoming ring: always visual; a tone and Android vibration when the browser allows.
    function startIncomingAlert() {
        dialog.classList.add('is-ringing');
        ringtone.play();
        const vibrate = () => { try { navigator.vibrate?.([450, 250, 450]); } catch (_) { /* Needs a prior tap. */ } };
        vibrate();
        clearInterval(vibrationTimer);
        vibrationTimer = setInterval(vibrate, 2600);
    }

    function stopIncomingAlert() {
        dialog.classList.remove('is-ringing');
        ringtone.stop();
        clearInterval(vibrationTimer);
        vibrationTimer = null;
        try { navigator.vibrate?.(0); } catch (_) { /* Nothing to cancel. */ }
    }

    // A video call shrinks to a floating picture, a voice call to a bar
    // (iOS CallOverlayWindowController). When the last camera turns off the
    // picture becomes the bar.
    function minimizeCall() {
        if (!currentCall || currentCall.viewer_invitation_state === 'invited') return;
        minimized = true;
        showMinimized();
        systemWindow.leaveScreen(callCard);
        if (dialog.open) dialog.close();
        systemWindow.openOnTap();
    }

    // CallPictureInPictureVideoPolicy: the large picture, else anyone's, else your own.
    function pictured() {
        const live = [...tiles.values()].filter(tile => tile.avatar.hidden);
        const tile = live.find(item => item.card.classList.contains('is-stage')) || live.find(item => !item.isLocal) || live[0];
        return tile && [...tile.tracks].find(([track, element]) => track.kind === 'video' && !element.hidden);
    }

    function showMinimized() {
        const video = pictured();
        if (video) callFloat.show(video[0], { mirrored: video[1].classList.contains('mirrored'), title: callTitle });
        else callFloat.hide();
        callFloat.away(systemWindow.isOpen());
        compactBar.querySelector('[data-call-compact-title]').textContent = callTitle;
        faces.paint(compactBar.querySelector('.call-participant-avatar'), primaryPerson(), callTitle);
        if (deadlineNotice.hidden) compactStatus.textContent = statusNode.textContent;
        compactBar.querySelector('[data-call-restore]').setAttribute('aria-label', `Return to call with ${callTitle}`);
        compactBar.hidden = Boolean(video);
        document.body.classList.toggle('call-minimized', !video);
    }

    function hideCompactBar() {
        minimized = false;
        systemWindow.close();
        callFloat.hide();
        compactBar.hidden = true;
        document.body.classList.remove('call-minimized');
    }

    function restoreCall() {
        hideCompactBar();
        showDialog();
        if (pictured()) systemWindow.fillScreen(callCard);
    }

    // Deadlines are instants on the server's clock: read them through
    // serverClock, never Date.now() alone (a clock set fast made every call look
    // expired). An incoming ring never ends on this device's own clock before the
    // clock is measured: only the server's answer, or a hard bound (the ring
    // window from when this page began ringing), stops it. Other calls fall back
    // to the device clock until measured, as before.
    function ringBound(call) {
        if (!ringStarted || String(ringStarted.callId) !== String(call.id)) return null;
        const window = Date.parse(call.ringing_expires_at || "") - Date.parse(call.created_at || "");
        return ringStarted.at + (Number.isFinite(window) ? Math.min(MAXIMUM_RING_MS, Math.max(15_000, window)) : DEFAULT_RING_MS);
    }

    // A group may already be active while this viewer is still invited.
    // An older read or join response must not undo their own acceptance.
    function predatesAnswer(snapshot) {
        if (currentCall?.state !== "active" || currentCall.id !== snapshot.id) return false;
        return snapshot.state === "ringing" || (snapshot.state === "active" &&
            currentCall.viewer_invitation_state === "accepted" && snapshot.viewer_invitation_state === "invited");
    }

    // A group can remain active after our removal. Both the deadline read
    // and realtime refresh must retire our media without ending that group.
    const rejoinRevoked = call => joinedExisting && (!joinedExisting.sameViewer() ||
        call.id !== currentCall.id || call.chat_id !== currentCall.chat_id ||
        call.viewer_can_join === false || call.viewer_invitation_state !== 'accepted');
    const rejoinDenied = error => joinedExisting && [401, 403, 404, 410].includes(error?.status);

    const DURATION_WARNING_MS = 5 * 60_000;
    let durationClock = null;

    function durationLeft(call, deadline) {
        // Unlike ringing, the hard cutoff needs even sub-five-second offsets.
        // A wall clock adjustment invalidates the shared measurement. Keep
        // advancing the last server instant until a fresh measurement arrives.
        const offset = serverClock.offset();
        const now = performance.now();
        if (offset !== null || durationClock?.id !== call.id) {
            durationClock = { id: call.id, server: Date.now() + (offset ?? 0), at: now, measured: offset !== null };
        }
        return deadline - durationClock.server - (now - durationClock.at);
    }

    function showRemaining(ms) {
        const warning = ms > 0 && ms <= DURATION_WARNING_MS;
        deadlineNotice.hidden = !warning;
        if (!warning) {
            if (compactStatus.textContent !== statusNode.textContent) compactStatus.textContent = statusNode.textContent;
            return;
        }
        const seconds = Math.ceil(ms / 1000);
        const time = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
        countdown.textContent = time;
        compactStatus.textContent = `Ends in ${time}`;
    }

    // Like CallCoordinator.scheduleDurationLimit, wake to recheck the server
    // clock, never to poll the API. A hanging read must not keep the mic live.
    function scheduleDurationLimit(call, deadline) {
        if (ending || currentCall !== call) return;
        const left = durationLeft(call, deadline);
        // A device clock a day or more off is never measured (server-clock.js),
        // and would call every call finished. Only the server ends those.
        if (!durationClock.measured && left <= 0) {
            showRemaining(null);
            lifecycleTimer = setTimeout(() => checkUnmeasuredCall(call, deadline), UNMEASURED_CHECK_MS);
            return;
        }
        if (left <= 0) {
            const compact = minimized;
            void finish({ notifyBackend: false, outcome: compact ? null : "Call ended" });
            if (compact) showToast?.("Call ended");
            return;
        }
        showRemaining(left);
        const next = left > DURATION_WARNING_MS ? Math.min(5000, left - DURATION_WARNING_MS)
            : left % 1000 || 1000;
        lifecycleTimer = setTimeout(() => scheduleDurationLimit(call, deadline), Math.ceil(next));
    }

    const UNMEASURED_CHECK_MS = 60_000;
    async function checkUnmeasuredCall(call, deadline) {
        if (ending || currentCall !== call) return;
        lifecycleTimer = setTimeout(() => scheduleDurationLimit(call, deadline), UNMEASURED_CHECK_MS);
        const token = generation;
        const latest = await api.getCall(userId(), call.id).catch(() => null);
        if (!latest || !isCurrent(token) || currentCall !== call) return;
        if (TERMINAL_STATES.has(latest.state)) return finish({ notifyBackend: false, outcome: callOutcome(latest.state) });
        // This read may have measured the clock.
        clearTimeout(lifecycleTimer);
        scheduleDurationLimit(call, deadline);
    }

    // Past a deadline, a status read that fails or never answers is retried
    // every 15 s; an incoming ringer closes after this many.
    const STATUS_RETRY_MS = 15_000, MAX_STATUS_FAILURES = 4;

    // Still ringing here, but the server has marked this person's invitation
    // missed: a group call goes on without them, so the ringer closes.
    const missedHere = (call) => currentCall?.viewer_invitation_state === "invited" && !operationInFlight
        && call.viewer_invitation_state === "missed" && !TERMINAL_STATES.has(call.state);

    function scheduleLifecycleCheck(call, { failures = 0 } = {}) {
        clearTimeout(lifecycleTimer);
        lifecycleTimer = null;
        // Others may have answered a group call that still rings here: the ring ends on its own time.
        const stillInvited = call?.viewer_invitation_state === "invited" && call.ringing_expires_at;
        const deadline = call?.state === "active" && !stillInvited ? call.max_ends_at : call?.ringing_expires_at;
        const deadlineTime = Date.parse(deadline || "");
        if (call?.state === "active" && call.viewer_invitation_state === "accepted" && Number.isFinite(deadlineTime)) {
            return scheduleDurationLimit(call, deadlineTime);
        }
        showRemaining(null);
        if (!Number.isFinite(deadlineTime)) return;
        const ringingHere = call.state !== "active" && call.viewer_invitation_state === "invited";
        const measured = serverClock.measuredMillisecondsUntil(deadlineTime);
        const bound = ringingHere && measured === null ? ringBound(call) : null;
        const untilBound = bound === null ? null : bound - performance.now();
        let wait, floor = 5000;
        if (measured !== null) wait = measured;
        else if (!ringingHere) wait = deadlineTime - Date.now();
        else {
            // Unmeasured ring: look again every 15 s (each read measures the
            // clock) and at the device-clock deadline, where a right clock gets
            // the server's answer at once; only the hard bound ends it here.
            const untilDevice = deadlineTime - Date.now();
            wait = Math.min(15_000, untilBound ?? DEFAULT_RING_MS, untilDevice > 0 ? untilDevice : Infinity);
            // Up to the bound, fire on time; past it, never faster than 5 s
            // (the server may still say ringing while its sweeper lags).
            if (untilBound !== null && untilBound > 0) floor = Math.min(floor, untilBound);
        }
        if (failures > 0) wait = Math.max(wait, STATUS_RETRY_MS);
        lifecycleTimer = setTimeout(async () => {
            lifecycleTimer = null;
            if (!currentCall || String(currentCall.id) !== String(call.id)) return;
            const token = generation;
            const due = !ringingHere || measured !== null || (untilBound !== null && performance.now() >= bound);
            // Never leave a silent ringer up for good: past the deadline, after
            // this many failed or unanswered reads, it closes.
            if (due && failures >= MAX_STATUS_FAILURES && currentCall.viewer_invitation_state === 'invited') return finish({ notifyBackend: false });
            if (currentCall.state !== 'active' && due) {
                // Stop local waiting audio at the authoritative deadline even
                // when the status request hangs or the network disappears.
                ringbackFinished = true; ringback.stop();
                if (currentCall.viewer_invitation_state === 'invited') stopIncomingAlert();
                setStatus('Checking call status…');
            }
            // Keep the next check (the hard bound, or a retry) armed even if
            // this read never answers; an answer reschedules.
            scheduleLifecycleCheck(currentCall, due ? { failures: failures + 1 } : {});
            try {
                const refreshed = await api.getCall(userId(), call.id);
                if (!isCurrent(token) || currentCall !== call || predatesAnswer(refreshed)) return;
                if (rejoinRevoked(refreshed)) return finish({ notifyBackend: false });
                if (missedHere(refreshed)) return finish({ notifyBackend: false, outcome: callOutcome("missed") });
                currentCall = refreshed;
                if (TERMINAL_STATES.has(refreshed.state)) await finish({ notifyBackend: false, outcome: callOutcome(refreshed.state) });
                else { scheduleLifecycleCheck(refreshed); renderParticipants(); }
            } catch (error) {
                if (!isCurrent(token) || currentCall !== call) return;
                if (rejoinDenied(error)) return finish({ notifyBackend: false });
                if (due) setStatus("Call status unavailable");
            }
        }, Math.max(floor, Math.min(12 * 60 * 60_000, wait + 250)));
    }

    function showDialog() {
        if (minimized) return;
        clearTimeout(endTimer);
        if (!dialog.open) dialog.showModal();
    }

    function setIncomingMode(incoming) {
        dismissButton.classList.add('hidden');
        dialog.querySelector('.call-note').hidden = false;
        incomingActions.classList.toggle("hidden", !incoming);
        activeActions.classList.toggle("hidden", incoming);
        minimizeButton.hidden = incoming;
        dialog.classList.toggle('is-incoming', incoming);
        if (!incoming) stopIncomingAlert();
        updateControls();
    }

    // Never claim a live mic is muted until the provider confirms it.
    const confirmedMute = () => muted && muteRequested && !changingMic;
    const canToggleMute = () => !ending && (currentCall || outgoing) && currentCall?.viewer_invitation_state !== 'invited';

    function updateControls() {
        const showMuted = confirmedMute();
        for (const button of [microphoneButton, compactBar.querySelector('[data-call-compact-mute]')]) {
            button.innerHTML = uiIcon(showMuted ? 'mic-off' : 'mic-filled');
            button.setAttribute('aria-label', showMuted ? 'Unmute' : 'Mute');
            button.setAttribute('aria-pressed', String(showMuted));
            button.setAttribute('aria-busy', String(changingMic || micRestarting));
            button.disabled = !canToggleMute();
        }
        cameraButton.innerHTML = uiIcon(cameraEnabled ? 'video' : 'video-off');
        cameraButton.setAttribute('aria-label', cameraEnabled ? 'Turn camera off' : 'Turn camera on');
        cameraButton.setAttribute("aria-pressed", String(cameraEnabled));
        cameraButton.disabled = operationInFlight || !room;
        incomingActions.querySelectorAll('button').forEach(button => { button.disabled = operationInFlight; });
        const output = dialog.querySelector('[data-call-output]');
        output.hidden = !(navigator.mediaDevices?.selectAudioOutput && HTMLMediaElement.prototype.setSinkId);
        output.disabled = operationInFlight || !room;
        flipButton.hidden = !cameraEnabled;
        flipButton.disabled = operationInFlight || !room;
        restartMicButton.disabled = operationInFlight || changingMic || !room;
        renderAudioWarning();
    }

    // Every way this fails is before the server hears of the call, so each one
    // reports call.start_blocked (start-blocked.js).
    async function preflightPermissions(mediaType, { chatId = null, direction = 'outgoing' } = {}) {
        const blocked = (reason, error) => {
            reportCallStartBlocked(reason, { chatId, mediaType, direction, errorName: error?.name });
            return error;
        };
        if (!navigator.mediaDevices?.getUserMedia) {
            throw blocked('unsupported_browser', Object.assign(new Error("Calling is not supported by this browser."), { name: 'NotSupportedError' }));
        }
        let timer;
        const request = navigator.mediaDevices.getUserMedia({
            audio: true,
            // Camera is progressive: a video call can still connect safely as
            // audio-only when camera permission or publisher capacity is absent.
            video: false,
        });
        const timeout = new Promise((_, reject) => {
            timer = setTimeout(() => reject(Object.assign(
                new Error("Your browser didn’t answer the microphone request."), { name: 'MicrophoneTimeoutError' },
            )), globalThis.__VALID_MICROPHONE_CHECK_TIMEOUT_MS__ ?? MICROPHONE_CHECK_TIMEOUT_MS);
        });
        try {
            const stream = await Promise.race([request, timeout]);
            for (const track of stream.getTracks()) track.stop();
        } catch (error) {
            if (error?.name === 'MicrophoneTimeoutError') {
                // A late answer must not leave the microphone open.
                void request.then(stream => stream.getTracks().forEach(track => track.stop()), () => null);
                throw blocked('microphone_timeout', error);
            }
            const denied = error?.name === 'NotAllowedError' || error?.name === 'SecurityError';
            throw blocked(denied ? 'microphone_denied' : 'microphone_unavailable', error);
        } finally {
            clearTimeout(timer);
        }
    }

    function detachElement(element) {
        if (refusedAudio.delete(element)) refreshSoundBlocked();
        const track = attachedMedia.get(element);
        try { track?.detach?.(element); } catch (_) { /* The room is already closing. */ }
        element.remove();
        attachedMedia.delete(element);
        audioUnlock.release(element);
    }

    function removeTile(key) {
        const tile = tiles.get(key);
        if (!tile) return;
        for (const element of tile.tracks.values()) detachElement(element);
        tile.card.remove();
        tiles.delete(key);
    }

    function clearAttachedMedia() {
        layout.reset();
        for (const key of [...tiles.keys()]) removeTile(key);
        for (const element of [...attachedMedia.keys()]) detachElement(element);
        mediaNode.replaceChildren();
        systemWindow.follow();
    }

    function attachTrack(track, card, mutedElement = false) {
        const unlocked = track.kind === 'audio' && !mutedElement ? audioUnlock.take() : null;
        const element = unlocked ? track.attach(unlocked) || unlocked : track.attach();
        element.autoplay = true;
        element.playsInline = true;
        if (mutedElement) element.muted = true;
        if (track.kind === "audio") element.className = "call-audio-track";
        else element.className = "call-video-track";
        card.append(element);
        attachedMedia.set(element, track);
        if (outputDeviceId && element.setSinkId) void element.setSinkId(outputDeviceId).catch(() => { outputDeviceId = ''; });
        if (track.kind === 'audio' && !mutedElement) playRemoteAudio(element);
        else void element.play?.()?.catch?.(() => {});
        return element;
    }

    function syncTile(key, participant, isLocal) {
        let tile = tiles.get(key);
        if (!tile) {
            tile = createCallTile(isLocal);
            tiles.set(key, tile);
        }
        const name = isLocal ? "You" : participant.name || "Student";
        if (tile.label.textContent !== name) tile.label.textContent = name;
        faces.paint(tile.avatar, isLocal ? userId() : participant.identity, name);
        tile.person = participant;
        // LiveKit publishes before its enable promise resolves. An open camera
        // prompt can then delay the next redraw indefinitely.
        tile.muted = isLocal ? (microphonePublication()?.isMuted ?? muted) : participant.isMicrophoneEnabled === false;
        tile.hasCamera = tile.cameraOn = false;
        let showsVideo = false;
        const present = new Set();
        for (const publication of participant.trackPublications?.values?.() || []) {
            const track = publication.track;
            if (publication.source === "microphone" && publication.isMuted) tile.muted = true;
            if (publication.source === "camera" || track?.kind === "video") {
                tile.hasCamera = true;
                tile.cameraOn ||= !publication.isMuted && !track?.isMuted;
            }
            if (!track) continue;
            present.add(track);
            if (!tile.tracks.has(track)) tile.tracks.set(track, attachTrack(track, tile.card, isLocal));
            if (track.kind === "video") {
                const element = tile.tracks.get(track);
                element.hidden = Boolean(publication.isMuted || track.isMuted);
                element.classList.toggle("mirrored", isLocal && facingMode === "user");
                showsVideo ||= !element.hidden;
            }
        }
        for (const [track, element] of [...tile.tracks]) {
            if (present.has(track)) continue;
            detachElement(element);
            tile.tracks.delete(track);
        }
        tile.avatar.hidden = showsVideo;
        tile.card.classList.toggle("is-camera-off", !tile.cameraOn);
        tile.card.classList.toggle("is-poor", POOR_CONNECTION.has(participant.connectionQuality));
        return tile;
    }

    const peopleButton = dialog.querySelector("[data-call-people]");
    function showParticipants() {
        if (!room || !currentCall || !mediaReady || reconnecting || ending || participantSheet?.open()) return;
        const token = generation, activeRoom = room, callId = currentCall.id;
        const viewer = userId(), revision = api.sessionRevision;
        const current = () => isCurrent(token) && room === activeRoom && currentCall?.id === callId
            && viewer && userId() === viewer && api.sessionRevision === revision;
        if (!current()) return;
        participantSheet = openConnectedPeople({
            api, viewer, callId, room, current, getConfig, getFriends, faces, pins: layout.pins,
            isPoor: person => POOR_CONNECTION.has(person.connectionQuality),
            onClose: sheet => { if (participantSheet?.sheet === sheet) participantSheet = null; },
            canRemove: () => currentCall?.initiated_by_user_id === viewer,
            leave: () => { if (current()) void finish(); },
            removed: result => {
                if (!current() || result?.id !== callId) return;
                if (TERMINAL_STATES.has(result.state)) void finish({ notifyBackend: false });
                else notifyHistory(result);
            },
        });
    }

    function renderParticipants() {
        peopleButton.hidden = !mediaReady || !room || !currentCall || reconnecting || ending;
        if (peopleButton.hidden) participantSheet?.close();
        else {
            const total = room.remoteParticipants.size + 1;
            const [title, count] = peopleButton.querySelector("span").children;
            title.textContent = connectedTitle([...room.remoteParticipants.values()]);
            count.textContent = `${total} connected`;
            peopleButton.setAttribute("aria-label", `Participants, ${total} connected`);
        }
        if (currentCall?.state === 'active' || room?.remoteParticipants.size > 0) ringbackFinished = true;
        if (outgoing && currentCall && mediaReady && !reconnecting && !ending && !ringbackFinished && !TERMINAL_STATES.has(currentCall.state)) ringback.play();
        else ringback.stop();
        if (currentCall) void faces.load([...(currentCall?.participant_user_ids || []), userId()]);
        const count = room?.remoteParticipants.size || 0;
        // CallConnectionStatusPolicy.
        const connectionStatus = reconnecting ? 'Reconnecting…' : !mediaReady ? 'Connecting…' : count > 0 ? 'Connected' : outgoing ? 'Calling…' : 'Waiting for others…';
        const order = [];
        if (!room || (!count && !cameraEnabled)) {
            layout.reset();
            for (const key of [...tiles.keys()]) removeTile(key);
        } else {
            order.push(syncTile('local', room.localParticipant, true));
            const keys = new Set(['local']);
            for (const [key, participant] of room.remoteParticipants.entries()) {
                const tileKey = `remote:${participant.identity || participant.sid || key}`;
                keys.add(tileKey);
                order.push(syncTile(tileKey, participant, false));
            }
            for (const key of [...tiles.keys()]) if (!keys.has(key)) removeTile(key);
            layout.sync(order);
        }
        // After the tiles: a seventh person brings the pins, a pinned one may have left.
        if (!peopleButton.hidden) participantSheet?.refresh();
        renderIdentity(order, count);
        if (room || outgoing) setStatus(connectionStatus);
        const network = !room || !mediaReady || ending ? null : reconnecting ? 'Reconnecting…'
            : POOR_CONNECTION.has(room.localParticipant?.connectionQuality) ? 'Poor connection' : null;
        networkNode.hidden = !network;
        if (networkNode.dataset.kind !== String(network)) {
            networkNode.dataset.kind = String(network);
            networkNode.innerHTML = network ? `${callIcon(reconnecting ? 'reconnect' : 'poor')}${network}` : '';
        }
        if (minimized) showMinimized();
        systemWindow.follow();
    }

    // ActiveCallView.callContent: a call with no camera on is one large
    // picture of the other person; tiles start with the first camera. The
    // tiles stay in the page either way, since they hold the voices.
    function renderIdentity(order, count) {
        const cameras = order.some(tile => tile.cameraOn);
        const voice = !cameras && (order.length < 2 || currentCall?.media_type !== 'video');
        const stage = voice ? 'voice' : order.length < 2 ? 'waiting' : 'video';
        dialog.dataset.stage = stage;
        const [person] = room?.remoteParticipants.values() || [];
        const name = person?.name?.trim() || callTitle;
        const title = stage === 'waiting' ? `Calling ${callTitle}` : name;
        if (titleNode.textContent !== title) titleNode.textContent = title;
        faces.paint(faceNode, primaryPerson(), name);
        countNode.hidden = !voice || !room || !mediaReady;
        countNode.textContent = `${count + 1} connected`;
        const icon = cameras ? 'pip' : 'chevron-down';
        if (minimizeButton.dataset.icon !== icon) {
            minimizeButton.dataset.icon = icon;
            minimizeButton.innerHTML = callIcon(icon);
        }
    }

    // Call inside a tap: everything that plays starts before the first await
    // (Safari allows sound only inside the tap itself).
    async function enableAudioPlayback() {
        const token = generation;
        const toneReady = ringback.resume();
        // LiveKit resumes its AudioContext and plays its elements.
        const roomReady = Promise.resolve(room?.startAudio?.()).catch(() => {});
        const elements = [...attachedMedia.entries()].filter(([element, track]) => track?.kind === 'audio' && !element.muted).map(([element]) => element);
        const plays = elements.map(element => Promise.resolve(element.play?.()).then(() => { refusedAudio.delete(element); }, (error) => {
            if (error?.name === 'NotAllowedError' && attachedMedia.has(element)) refusedAudio.add(element);
        }));
        try {
            await toneReady;
            toneBlocked = false;
        } catch (_) {
            if (isCurrent(token) && currentCall) { toneBlocked = true; refreshSoundBlocked(); }
            return;
        }
        await Promise.all([roomReady, ...plays]);
        if (isCurrent(token)) refreshSoundBlocked();
    }

    // One warning at a time; blocked sound first, since one tap fixes it.
    function renderAudioWarning() {
        const next = soundBlocked ? 'sound' : micSilent && !muted && room ? 'mic' : null;
        if (next && next !== audioWarning) audioHealth?.warningShown(next);
        audioWarning = next;
        audioWarningNode.hidden = !next;
        soundButton.classList.toggle('hidden', next !== 'sound');
        restartMicButton.classList.toggle('hidden', next !== 'mic');
        audioWarningText.textContent = next === 'sound' ? 'Your browser is blocking call sound.'
            : next === 'mic' ? 'Your mic isn’t picking up any sound. End any other call or app using it, then restart your mic.' : '';
    }

    function setSoundBlocked(value) {
        if (soundBlocked === value) return;
        soundBlocked = value;
        renderAudioWarning();
    }

    function setMicSilent(value) {
        if (micSilent === value) return;
        micSilent = value;
        renderAudioWarning();
    }

    function microphonePublication() {
        for (const publication of room?.localParticipant?.trackPublications?.values?.() || []) {
            const kind = publication.kind || publication.track?.kind;
            if (kind === 'audio' && (!publication.source || publication.source === 'microphone')) return publication;
        }
        return null;
    }

    function startAudioChecks(token) {
        autoMicRestarts = { ended: 0, silent: 0 };
        endedCapture = null;
        audioHealth = new CallAudioHealth(Date.now());
        audioCall = { id: currentCall?.id, direction: outgoing ? 'outgoing' : 'incoming', mediaType: currentCall?.media_type };
        audioTimer = setInterval(() => { void sampleAudio(token); }, AUDIO_SAMPLE_INTERVAL_MS);
        void sampleAudio(token);
    }

    // Sends the summary once, for a call that connected.
    function stopAudioChecks() {
        clearInterval(audioTimer);
        audioTimer = null;
        if (audioHealth && audioCall) sendCallQualitySummary({ callId: audioCall.id, direction: audioCall.direction, mediaType: audioCall.mediaType, summary: audioHealth.summary(Date.now()) });
        audioHealth = null;
        audioCall = null;
        refusedAudio.clear();
        toneBlocked = false;
        soundBlocked = false;
        micSilent = false;
        renderAudioWarning();
    }

    async function sampleAudio(token) {
        if (audioSampling || !isCurrent(token) || !room || !audioHealth) return;
        audioSampling = true;
        const sampleRoom = room, health = audioHealth;
        try {
            const micPublication = microphonePublication();
            const micTrack = micPublication?.track;
            const micOn = Boolean(micTrack) && !muted && !micPublication.isMuted;
            const statsOf = async track => { try { return await track?.getRTCStatsReport?.(); } catch (_) { return null; } };
            const outgoingAudio = micOn ? readOutgoingAudioStats(await statsOf(micTrack)) : null;
            let path = outgoingAudio?.path || null;
            const incoming = [];
            for (const participant of sampleRoom.remoteParticipants.values()) {
                for (const publication of participant.trackPublications?.values?.() || []) {
                    if ((publication.kind || publication.track?.kind) !== 'audio' || !publication.track || publication.isMuted) continue;
                    const stats = readIncomingAudioStats(await statsOf(publication.track));
                    if (!stats) continue;
                    incoming.push({ id: publication.trackSid || publication.track.sid || participant.identity, ...stats });
                    path ||= stats.path;
                }
            }
            if (!isCurrent(token) || room !== sampleRoom || audioHealth !== health) return;
            const capture = micTrack?.mediaStreamTrack;
            const remotes = [...sampleRoom.remoteParticipants.values()];
            const result = health.record({
                at: Date.now(),
                micOn,
                mic: micOn ? { energy: outgoingAudio?.energy, duration: outgoingAudio?.duration, trackMuted: capture?.muted === true, ended: capture?.readyState === 'ended' } : null,
                incoming,
                playbackBlocked: soundBlocked,
                quality: sampleRoom.localParticipant?.connectionQuality,
                remoteDegraded: remotes.some(participant => participant.connectionQuality === 'poor' || participant.connectionQuality === 'lost'),
                participants: remotes.length + 1,
                rttMs: path?.rttMs, candidate: path?.candidate, transport: path?.transport,
            });
            // Recover by itself before asking the person: a capture that ended
            // (a Bluetooth headset went away, Android took the mic back), or
            // the first time the mic goes silent long enough to warn, gets one
            // fresh microphone; the warning shows only if that did not help.
            // Only on screen (LiveKit already re-acquires an ended mic when a
            // phone brings the page back); an ended mic twice a call at most,
            // a silent one once.
            const endedNow = micOn && capture?.readyState === 'ended';
            // Ended at two samples in a row: LiveKit did not bring it back.
            const ended = endedNow && endedCapture === capture;
            endedCapture = endedNow ? capture : null;
            const retry = ended ? autoMicRestarts.ended < 2 : !endedNow && result.micSilent && autoMicRestarts.silent < 1;
            if (retry && !document.hidden && !operationInFlight && !changingMic && !muteRequested) {
                autoMicRestarts[ended ? 'ended' : 'silent'] += 1;
                void restartMicrophone({ quiet: true });
                return;
            }
            setMicSilent(result.micSilent);
        } finally {
            audioSampling = false;
        }
    }

    // Another app may have let go of the mic: ask the browser for it again.
    async function restartMicrophone({ quiet = false } = {}) {
        if (!room || operationInFlight || changingMic || muteRequested) return;
        const token = generation;
        operationInFlight = true;
        micRestarting = true;
        updateControls();
        try {
            const track = microphonePublication()?.track;
            if (track?.restartTrack) await track.restartTrack();
            else {
                await room.localParticipant.setMicrophoneEnabled(false);
                if (!isCurrent(token)) return;
                muted = true;
            }
            if (!isCurrent(token)) return;
            audioHealth?.micRestarted();
            setMicSilent(false);
        } catch (error) {
            if (isCurrent(token) && !quiet) showToast?.(permissionMessage(error, 'audio'));
        } finally {
            if (isCurrent(token)) {
                micRestarting = false;
                operationInFlight = false;
                updateControls();
                void applyMicrophoneIntent();
            }
        }
    }

    async function chooseAudioOutput() {
        if (!room || !navigator.mediaDevices?.selectAudioOutput) return;
        const token = generation;
        try {
            const device = await navigator.mediaDevices.selectAudioOutput();
            if (!isCurrent(token)) return;
            for (const element of attachedMedia.keys()) if (element.setSinkId) await element.setSinkId(device.deviceId);
            outputDeviceId = device.deviceId;
        } catch (error) { if (error?.name !== 'NotAllowedError') showToast?.('Could not change audio output. Use your device’s audio controls.'); }
    }

    // Reports a call that stopped without a hang-up (call-failures.js). Call
    // it before finish(), which forgets the call.
    function reportFailure(event, stage, { call = currentCall, direction = outgoing ? 'outgoing' : 'incoming', mediaType = call?.media_type, error = null, disconnectReason = null } = {}) {
        reportCallFailure(event, stage, {
            callId: call?.id, callState: call?.state, direction, mediaType, error, disconnectReason,
            connectedSeconds: mediaReadyAt ? (Date.now() - mediaReadyAt) / 1000 : null, roomState: room?.state,
        });
    }

    // A failed step of starting, answering or joining a call. The microphone
    // check reports itself as call.start_blocked.
    function reportSetupFailure(error, options = {}) {
        const event = callFailureEvent(callStage);
        if (event) reportFailure(event, callStage, { ...options, error });
    }

    function bindRoomEvents() {
        const token = generation;
        const rerender = () => { if (isCurrent(token)) renderParticipants(); };
        room.on(liveKit.RoomEvent.TrackSubscribed, rerender);
        room.on(liveKit.RoomEvent.TrackUnsubscribed, rerender);
        const syncPublication = (publication, participant) => {
            if (!isCurrent(token)) return;
            const mic = microphonePublication();
            if ((!participant || participant === room.localParticipant) && (!publication || publication === mic)
                && !changingMic && typeof mic?.isMuted === "boolean" && muted !== mic.isMuted) {
                muted = mic.isMuted;
                // After failed device recovery, wait for an explicit Unmute.
                // Conversely, a restored track must respect a prior Mute.
                if (muted) muteRequested = true;
                else if (muteRequested) void applyMicrophoneIntent();
                updateControls();
            }
            renderParticipants();
        };
        room.on(liveKit.RoomEvent.TrackMuted, syncPublication);
        room.on(liveKit.RoomEvent.TrackUnmuted, syncPublication);
        room.on(liveKit.RoomEvent.LocalTrackPublished, syncPublication);
        room.on(liveKit.RoomEvent.LocalTrackUnpublished, rerender);
        if (liveKit.RoomEvent.ActiveSpeakersChanged) {
            room.on(liveKit.RoomEvent.ActiveSpeakersChanged, active => {
                if (!isCurrent(token)) return;
                layout.speakers(active);
                participantSheet?.refresh();
                if (systemWindow.isOpen()) {
                    if (minimized) showMinimized();
                    systemWindow.follow();
                }
            });
        }
        room.on(liveKit.RoomEvent.ParticipantConnected, rerender);
        room.on(liveKit.RoomEvent.ParticipantDisconnected, rerender);
        if (liveKit.RoomEvent.ConnectionQualityChanged) room.on(liveKit.RoomEvent.ConnectionQualityChanged, rerender);
        room.on(liveKit.RoomEvent.Reconnecting, () => { if (isCurrent(token)) { reconnecting = true; audioHealth?.reconnectStarted(Date.now()); renderParticipants(); } });
        room.on(liveKit.RoomEvent.Reconnected, () => { if (isCurrent(token)) { reconnecting = false; audioHealth?.reconnectFinished(Date.now()); syncPublication(); } });
        // LiveKit could not start remote audio without a tap.
        const playbackRoom = room;
        // LiveKit also reports its AudioContext being suspended, which does not
        // silence the voice here: check the elements themselves.
        if (liveKit.RoomEvent.AudioPlaybackStatusChanged) room.on(liveKit.RoomEvent.AudioPlaybackStatusChanged, () => {
            if (!isCurrent(token) || playbackRoom.canPlaybackAudio !== false) return;
            for (const [element, track] of attachedMedia) if (track?.kind === 'audio' && !element.muted) playRemoteAudio(element);
        });
        room.on(liveKit.RoomEvent.Disconnected, (reason) => {
            if (!isCurrent(token) || !currentCall || TERMINAL_STATES.has(currentCall.state)) return;
            reportFailure('call.unexpected_disconnect', 'room_disconnected', { disconnectReason: disconnectReasonLabel(reason, liveKit.DisconnectReason) });
            // This account joined from another device and took the room: leave
            // quietly. Telling the server would end a 1:1 call for both people.
            if (reason === DUPLICATE_IDENTITY || disconnectReasonLabel(reason, liveKit.DisconnectReason) === 'duplicate_identity') {
                forgetJoinedHere(currentCall.id);
                return void finish({ notifyBackend: false, outcome: 'Answered on another device' });
            }
            void finish({ notifyBackend: true, outcome: 'Call disconnected' });
        });
    }

    async function connectToCall(call, token, rejoin = null) {
        const current = () => isCurrent(token) && (!rejoin || (rejoin.active() && rejoin.accepted(currentCall)));
        callStage = 'livekit_load';
        liveKit ||= await loadLiveKit();
        if (!current()) return;
        callStage = 'join_credentials';
        const credentials = await api.joinCall(userId(), call.id);
        if (!current()) return;
        if (rejoin && !rejoin.accepted(credentials.call)) throw new Error();
        if (!predatesAnswer(credentials.call)) currentCall = credentials.call;
        scheduleLifecycleCheck(currentCall);
        if (!current()) return;
        cameraReservationId = credentials.camera_slot_reservation_id || null;
        room = new liveKit.Room({ adaptiveStream: true, dynacast: true });
        const connectingRoom = room;
        bindRoomEvents();
        callStage = 'room_connect';
        await room.connect(credentials.server_url, credentials.access_token, { autoSubscribe: true });
        if (!current()) { await connectingRoom.disconnect(); return; }
        if (rejoin) joinedExisting.ownsLeave = true;
        // Accepting a video invitation may pre-reserve capacity. Chat Join
        // asks for audio only. Release that slot before enabling camera taps.
        if (rejoin && cameraReservationId) {
            await api.disableCallCamera(userId(), call.id, cameraReservationId).catch(() => null);
            if (!current()) return;
            cameraReservationId = null;
        }
        callStage = 'microphone_publish';
        await applyMicrophoneIntent({ connecting: true });
        if (!current()) { await connectingRoom.disconnect(); return; }
        mediaReady = true;
        mediaReadyAt = Date.now();
        outputDeviceId = '';
        callStage = 'camera_publish';
        if (!rejoin && currentCall.media_type === "video") {
            renderParticipants();
            await setCamera(true, { insideOperation: true });
        }
        if (!current()) { await connectingRoom.disconnect(); return; }
        callStage = null;
        updateControls();
        renderParticipants();
        void enableAudioPlayback();
        void acquireWakeLock();
        startAudioChecks(token);
    }

    // A room banner is a hint. Permission, discovery, admission and media
    // credentials can each finish after a different call or chat has opened.
    async function joinActive(call, chat, stillHere) {
        const viewer = userId(), revision = api.sessionRevision, id = call?.id, chatId = chat?.id;
        const sameViewer = () => viewer && userId() === viewer && api.sessionRevision === revision;
        const eligible = () => sameViewer() && enabled() && stillHere() && chat.id === chatId
            && chat.membership_status === 'accepted' && chat.status === 'active' && !chat.is_for_you_profile_chat
            && (!chat.has_viewer_blocked_member || isGroupChatSummary(chat));
        if (!id || !chatId || call.chat_id !== chatId || !eligible() || ending || pendingJoin?.sameViewer()) return false;
        if (currentCall) {
            if (currentCall.id !== id || currentCall.chat_id !== chatId || (joinedExisting && !joinedExisting.sameViewer())) return false;
            if (currentCall.viewer_invitation_state !== 'invited') {
                restoreCall();
                return true;
            }
            // Retire the same ring locally. An explicit Join checks /active
            // and comes in on audio, unlike Answer on a video invitation.
            if (operationInFlight) return false;
            await finish({ notifyBackend: false });
            if (!eligible() || currentCall) return false;
        }
        if (operationInFlight || ending) return false;
        const token = ++generation;
        operationInFlight = true;
        quietRoom();
        const joinable = row => row?.id === id && remaining(row, chatId) > 0;
        const attempt = pendingJoin = {
            id, sameViewer, ended: false, ownsLeave: false,
            active: () => isCurrent(token) && !attempt.ended && eligible(),
            accepted: row => joinable(row) && row.viewer_invitation_state === 'accepted',
        };
        let attached = false, connected = false;
        try {
            audioUnlock.prime();
            await preflightPermissions("audio", { chatId });
            if (!attempt.active()) return false;
            const latest = await api.getActiveChatCall(viewer, chatId);
            if (!attempt.active()) return false;
            if (!joinable(latest)) throw new Error();
            let accepted = latest;
            if (latest.viewer_invitation_state !== 'accepted') {
                attempt.ownsLeave = true;
                accepted = await api.acceptCall(viewer, id, latest.viewer_can_join ? crypto.randomUUID() : undefined);
                attempt.ownsLeave = accepted?.id === id && accepted.chat_id === chatId && accepted.viewer_invitation_state === 'accepted';
            }
            if (!attempt.active()) return false;
            if (!attempt.accepted(accepted)) throw new Error();
            attached = true;
            joinedExisting = { sameViewer, ownsLeave: attempt.ownsLeave };
            currentCall = accepted;
            closeSystemRinger(id);
            scheduleLifecycleCheck(currentCall);
            if (!attempt.active()) return false;
            setTitle(chat.display_name || accepted.caller_name || 'Call');
            setIncomingMode(false);
            setStatus('Connecting…');
            showDialog();
            await connectToCall(accepted, token, attempt);
            if (!attempt.active() || !attempt.accepted(currentCall) || !mediaReady) return false;
            connected = true;
            // A stale notification after reload must not auto-enable video
            // on a call the viewer explicitly joined with audio only.
            if (currentCall.media_type === 'video') forgetJoinedHere(id);
            else markJoinedHere(id);
            notifyHistory(currentCall);
            return true;
        } catch (error) {
            if (!attached && error?.status >= 400 && error.status < 500 && error.status !== 408) attempt.ownsLeave = false;
            if (attempt.active()) {
                const denied = ['MicrophoneTimeoutError', 'NotAllowedError', 'SecurityError', 'NotFoundError', 'NotSupportedError'].includes(error?.name);
                showToast?.(denied ? permissionMessage(error, 'audio') : userMessage(error, 'That call is no longer available.'));
            }
            return false;
        } finally {
            // Late acceptance is ours to release, never to end for the group.
            // Keep the next Join out until its predecessor's leave has settled.
            if (!attached && attempt.ownsLeave && sameViewer() && !attempt.ended) {
                await api.leaveCall(viewer, id).catch(() => null);
                if (sameViewer()) notifyHistory(call);
            }
            if (attached && !connected && isCurrent(token)) {
                await finish({ notifyBackend: !attempt.ended });
            }
            if (pendingJoin === attempt) pendingJoin = null;
            if (isCurrent(token)) { operationInFlight = false; updateControls(); }
        }
    }

    async function start(mediaType, chat) {
        const blocked = reason => reportCallStartBlocked(reason, { chatId: chat?.id, mediaType });
        if (!enabled()) { blocked('calls_unavailable'); return showToast?.("Calls are not available in this web release."); }
        if (currentCall || operationInFlight || ending) {
            blocked(currentCall ? 'already_in_call' : 'start_in_flight');
            return showToast?.("You’re already in a call.");
        }
        if (Number(chat?.accepted_count || 0) < 2 || chat?.has_viewer_blocked_member === true) {
            blocked('chat_unavailable');
            return showToast?.("This chat isn’t available for calls.");
        }
        operationInFlight = true;
        quietRoom();
        outgoing = true; ringbackFinished = false; mediaReady = false; reconnecting = false; ringback.prepare();
        audioUnlock.prime();
        const token = ++generation, callerId = userId();
        setTitle(chat.display_name || 'Call');
        setStatus('Connecting…'); setIncomingMode(false); renderParticipants(); showDialog();
        if (mediaType === 'video') systemWindow.fillScreen(callCard);
        void acquireWakeLock();
        const key = `${chat.id}:${mediaType}`;
        const requestId = startRequestIds.get(key) || crypto.randomUUID();
        startRequestIds.set(key, requestId);
        if (startRequestIds.size > 32) startRequestIds.delete(startRequestIds.keys().next().value);
        try {
            callStage = 'preflight';
            await preflightPermissions(mediaType, { chatId: chat.id });
            if (!isCurrent(token)) return;
            callStage = 'start_request';
            const call = await api.startCall(callerId, chat.id, mediaType, requestId);
            if (!isCurrent(token)) {
                await api.endCall(callerId, call.id, { keepalive: true });
                notifyHistory(call);
                return;
            }
            startRequestIds.delete(key);
            markJoinedHere(call.id);
            currentCall = call;
            scheduleLifecycleCheck(call);
            if (!isCurrent(token)) return;
            setTitle(chat.display_name || call.caller_name || "Valid call");
            notifyHistory(call);
            setStatus("Calling…");
            setIncomingMode(false);
            showDialog();
            renderParticipants();
            await connectToCall(call, token);
        } catch (error) {
            if (!isCurrent(token)) return;
            if (error?.status && error.status !== 408 && error.status < 500) startRequestIds.delete(key);
            reportSetupFailure(error, { direction: 'outgoing', mediaType });
            await finish({ notifyBackend: true, outcome: 'Could not connect' });
            showToast?.(permissionMessage(error, mediaType));
        } finally {
            if (isCurrent(token)) { operationInFlight = false; updateControls(); }
        }
    }

    function presentIncoming(call, { ring = true } = {}) {
        if (!enabled() || currentCall || operationInFlight || TERMINAL_STATES.has(call.state)) return;
        // Only an invitation still waiting for this person rings (not one
        // declined, missed or answered elsewhere).
        if (call.viewer_invitation_state !== 'invited') return;
        generation++;
        currentCall = call;
        ringStarted = { callId: call.id, at: performance.now() };
        scheduleLifecycleCheck(call);
        setTitle(call.caller_name || "Incoming call");
        setStatus(`Incoming ${call.media_type === "video" ? "video" : "voice"} call`);
        hideCompactBar();
        setIncomingMode(true);
        renderParticipants();
        showDialog();
        if (ring) startIncomingAlert();
        void acquireWakeLock();
        // Answering needs the call SDK (≈550 KB): start loading it once the
        // ringer has painted.
        if (!liveKit) requestAnimationFrame(() => setTimeout(() => {
            if (!liveKit) void loadLiveKit().then((module) => { liveKit ||= module; }).catch(() => {});
        }, 0));
    }

    // A ring the page may have missed (calls/service.js catch-up): rings only
    // if this person is still invited and the server still rings; never joins.
    async function ringIfInvited(callId) {
        if (!enabled() || !callId || currentCall || operationInFlight || ending) return;
        const token = generation;
        const call = await api.getCall(userId(), callId).catch(() => null);
        if (!call || token !== generation || currentCall || operationInFlight || ending) return;
        if (call.viewer_invitation_state !== 'invited' || !['ringing', 'active'].includes(call.state)) return;
        if (String(call.initiated_by_user_id) === String(userId())) return;
        const left = serverClock.measuredMillisecondsUntil(Date.parse(call.ringing_expires_at || ""));
        if (left !== null && !(left > 0)) return;
        presentIncoming(call);
    }

    // ?call=<id> (a call notification or chat link). `answer` comes from the
    // notification's Answer action: accept at once instead of ringing again.
    async function open(callId, { answer = false } = {}) {
        // Answer tapped while this page already rings for the same call.
        if (answer && currentCall && String(currentCall.id) === String(callId) && currentCall.viewer_invitation_state === "invited" && !operationInFlight && !ending) return accept();
        if (!enabled() || !callId || currentCall || operationInFlight || ending || handledHere.has(String(callId))) return;
        const token = ++generation;
        operationInFlight = true;
        try {
            callStage = 'call_lookup';
            const call = await api.getCall(userId(), callId);
            lastRead = { call, at: performance.now() };
            if (!isCurrent(token)) return;
            if (TERMINAL_STATES.has(call.state)) return showToast?.("That call has ended.");
            // Answered on another device (a leftover notification, or its Answer).
            if (answeredElsewhere(call)) return showAnsweredElsewhere(call);
            if (call.viewer_invitation_state === "accepted") {
                outgoing = String(call.initiated_by_user_id) === String(userId());
                ringbackFinished = call.state === 'active';
                if (outgoing) ringback.prepare();
                currentCall = call;
                setTitle(call.caller_name || "Valid call");
                scheduleLifecycleCheck(call);
                if (!isCurrent(token)) return;
                setIncomingMode(false);
                showDialog();
                callStage = 'preflight';
                await preflightPermissions(call.media_type, { chatId: call.chat_id });
                if (!isCurrent(token)) return;
                await connectToCall(call, token);
            } else {
                operationInFlight = false;
                const answerNow = answer && call.viewer_invitation_state === "invited";
                presentIncoming(call, { ring: !answerNow });
                if (answerNow && currentCall && String(currentCall.id) === String(call.id)) await accept();
            }
        } catch (error) {
            if (!isCurrent(token)) return;
            if (currentCall) { reportSetupFailure(error); await finish({ notifyBackend: true }); }
            const permission = ["MicrophoneTimeoutError", "NotAllowedError", "SecurityError", "NotFoundError", "NotSupportedError"].includes(error?.name);
            showToast?.(permission ? permissionMessage(error, currentCall?.media_type || "audio") : userMessage(error, "That call is no longer available."));
        } finally { if (isCurrent(token)) { operationInFlight = false; updateControls(); } }
    }

    // A voice note playing in the chat stops before the call has the sound.
    function quietRoom() { window.dispatchEvent(new Event('valid:call-joining')); }

    async function accept() {
        if (!currentCall || operationInFlight) return;
        stopIncomingAlert();
        operationInFlight = true;
        quietRoom();
        const token = generation, call = currentCall;
        updateControls();
        // The server answers /accept for an invitation already accepted (on
        // another device) as if this tap did it: look first, alongside the
        // microphone check, and again if that check took a while.
        const recent = lastRead && String(lastRead.call.id) === String(call.id) && performance.now() - lastRead.at < 2000 ? lastRead : null;
        let readAt = recent ? recent.at : performance.now();
        let latestRead = recent ? Promise.resolve(recent.call) : api.getCall(userId(), call.id);
        latestRead.catch(() => null);
        try {
            callStage = 'preflight';
            await preflightPermissions(call.media_type, { chatId: call.chat_id, direction: 'incoming' });
            if (!isCurrent(token)) return;
            callStage = 'accept_request';
            if (performance.now() - readAt > 2000) { readAt = performance.now(); latestRead = api.getCall(userId(), call.id); }
            const latest = await latestRead;
            if (!isCurrent(token)) return;
            if (answeredElsewhere(latest)) return void await showAnsweredElsewhere(latest);
            if (TERMINAL_STATES.has(latest.state)) return void await finish({ notifyBackend: false, outcome: callOutcome(latest.state) });
            // Recorded before the request, so a lost response still counts as here.
            markJoinedHere(call.id);
            closeSystemRinger(call.id);
            const accepted = await api.acceptCall(userId(), call.id);
            if (!isCurrent(token)) return;
            currentCall = accepted;
            scheduleLifecycleCheck(accepted);
            if (!isCurrent(token)) return;
            notifyHistory(accepted);
            setIncomingMode(false);
            setStatus("Connecting…");
            await connectToCall(currentCall, token);
        } catch (error) {
            if (!isCurrent(token)) return;
            if (callStage === 'accept_request' && error?.status >= 400 && error.status < 500) forgetJoinedHere(call.id);
            reportSetupFailure(error, { call: currentCall || call, direction: 'incoming' });
            showToast?.(permissionMessage(error, currentCall?.media_type || "audio"));
            if (currentCall?.state === "active") await finish({ notifyBackend: true });
            else if ([404, 410].includes(error?.status)) await finish({ notifyBackend: false });
        } finally {
            if (isCurrent(token)) { operationInFlight = false; updateControls(); }
        }
    }

    async function decline() {
        if (!currentCall || operationInFlight) return;
        stopIncomingAlert();
        closeSystemRinger(currentCall.id);
        const token = generation;
        operationInFlight = true;
        let declined = false;
        try {
            await api.declineCall(userId(), currentCall.id);
            declined = true;
        }
        catch (error) { showToast?.(userMessage(error, "Could not decline the call.")); }
        finally {
            if (isCurrent(token)) {
                operationInFlight = false;
                if (declined) await finish({ notifyBackend: false });
                else updateControls();
            }
        }
    }

    async function setCamera(enabledValue, { quiet = false, insideOperation = false } = {}) {
        if (!room || !currentCall || (operationInFlight && !insideOperation)) return;
        const token = generation, callId = currentCall.id, cameraRoom = room, callerId = userId();
        const ownsOperation = !operationInFlight;
        if (ownsOperation) operationInFlight = true;
        try {
            if (enabledValue) {
                cameraRequestId ||= crypto.randomUUID();
                const slot = await api.enableCallCamera(callerId, callId, cameraRequestId);
                if (!isCurrent(token)) {
                    if (slot.camera_slot_reservation_id) await api.disableCallCamera(callerId, callId, slot.camera_slot_reservation_id).catch(() => {});
                    return;
                }
                if (!slot.camera_slot_reserved || !slot.camera_slot_reservation_id) throw new Error("Video is full. Try again when someone turns off their camera.");
                cameraReservationId = slot.camera_slot_reservation_id;
                await room.localParticipant.setCameraEnabled(true, { facingMode });
                if (!isCurrent(token)) { await cameraRoom.localParticipant.setCameraEnabled(false); return; }
                cameraEnabled = true;
                cameraRequestId = null;
            } else {
                await room.localParticipant.setCameraEnabled(false);
                if (!isCurrent(token)) return;
                cameraEnabled = false;
                if (cameraReservationId) {
                    const reservationId = cameraReservationId;
                    await api.disableCallCamera(userId(), currentCall.id, reservationId);
                    cameraReservationId = null;
                }
            }
            renderParticipants();
        } catch (error) {
            if (!isCurrent(token)) return;
            if (enabledValue && cameraReservationId) {
                await api.disableCallCamera(userId(), currentCall.id, cameraReservationId).catch(() => null);
                cameraReservationId = null;
            }
            cameraEnabled = false;
            if (!quiet) showToast?.(permissionMessage(error, "video"));
        } finally {
            if (isCurrent(token)) { if (ownsOperation) operationInFlight = false; updateControls(); }
        }
    }

    function localCameraTrack() {
        for (const publication of room?.localParticipant?.trackPublications?.values?.() || []) {
            if (publication.track?.kind === 'video' && (!publication.source || publication.source === 'camera')) return publication.track;
        }
        return null;
    }

    async function flipCamera() {
        if (!room || !cameraEnabled || operationInFlight) return;
        const token = generation, next = facingMode === 'user' ? 'environment' : 'user';
        operationInFlight = true;
        updateControls();
        try {
            const track = localCameraTrack();
            if (track?.restartTrack) await track.restartTrack({ facingMode: next });
            else {
                const participant = room.localParticipant;
                await participant.setCameraEnabled(false);
                if (!isCurrent(token)) return;
                await participant.setCameraEnabled(true, { facingMode: next });
                if (!isCurrent(token)) { await participant.setCameraEnabled(false); return; }
            }
            if (!isCurrent(token)) return;
            facingMode = next;
            renderParticipants();
        } catch (_) {
            if (isCurrent(token)) showToast?.('Could not switch cameras.');
        } finally {
            if (isCurrent(token)) { operationInFlight = false; updateControls(); }
        }
    }

    async function resumeCamera() {
        if (!cameraPausedForBackground || !room) return;
        cameraPausedForBackground = false;
        try { await room.localParticipant.setCameraEnabled(true, { facingMode }); } catch (_) { /* Permission revoked meanwhile. */ }
        renderParticipants();
    }

    // A hidden page cannot keep the camera running on most phones; release it
    // (keeping the server's video slot) and bring it back on return.
    async function handleVisibility() {
        if (!currentCall) return;
        if (document.hidden) {
            // In the system's window the call is still in sight, and the camera stays on as on the iPhone.
            if (systemWindow.mayCover() && (await systemWindow.covers() || !document.hidden || !currentCall)) return;
            if (cameraEnabled && room && !operationInFlight) {
                cameraPausedForBackground = true;
                audioHealth?.cameraPaused();
                try { await room.localParticipant.setCameraEnabled(false); } catch (_) { /* Already stopped. */ }
            }
            return;
        }
        // Background timers can be frozen. Check before resuming capture.
        if (currentCall.state === "active" && currentCall.viewer_invitation_state === "accepted") {
            scheduleLifecycleCheck(currentCall);
            if (!currentCall || ending) return;
        }
        if (wantWakeLock) void acquireWakeLock();
        await resumeCamera();
        if (room) void enableAudioPlayback();
    }
    document.addEventListener('visibilitychange', () => { void handleVisibility(); });

    async function confirmLeave() {
        if (leavePrompt || !currentCall) return;
        const prompt = leavePrompt = new AbortController();
        try {
            const leave = await confirmSheet({
                signal: prompt.signal,
                title: 'Leave call?',
                message: 'Everyone else can keep talking. To keep the call going while you use Valid, minimize it instead.',
                confirmLabel: 'Leave', cancelLabel: 'Stay', destructive: true,
            });
            if (leave && !prompt.signal.aborted && currentCall) void finish();
        } finally {
            if (leavePrompt === prompt) leavePrompt = null;
        }
    }

    function toggleMute() {
        if (!canToggleMute()) return;
        // A repeat tap on a still-pending Mute must never queue an unmute.
        muteRequested = !confirmedMute();
        updateControls();
        void applyMicrophoneIntent();
    }

    async function applyMicrophoneIntent({ connecting = false } = {}) {
        if (!room || (!mediaReady && !connecting) || changingMic || micRestarting || muted === muteRequested) return;
        const token = generation, participant = room.localParticipant;
        changingMic = true;
        updateControls();
        try {
            while (muted !== muteRequested) {
                const next = muteRequested;
                try {
                    await participant.setMicrophoneEnabled(!next);
                } catch (error) {
                    // Publication can precede a failed acknowledgement. A newer
                    // Mute must still run if the microphone is already live.
                    if (isCurrent(token) && !next && muteRequested && microphonePublication()?.isMuted === false) {
                        muted = false;
                        continue;
                    }
                    throw error;
                }
                if (!isCurrent(token)) {
                    // An unmute may have completed after disconnect. Never touch
                    // the room of a subsequent call while retiring this capture.
                    if (!next) await participant.setMicrophoneEnabled(false);
                    return;
                }
                muted = microphonePublication()?.isMuted ?? next;
                if (muted !== next) {
                    // A device interruption can land during an outstanding
                    // command. Never keep retrying an unmute on its own.
                    if (muted) muteRequested = true;
                    else throw new Error("Could not change the microphone.");
                }
            }
        } catch (error) {
            if (!isCurrent(token)) return;
            if (connecting) throw error;
            muted = microphonePublication()?.isMuted ?? muted;
            muteRequested = muted;
            showToast?.(userMessage(error, "Could not change the microphone."));
        } finally {
            if (isCurrent(token)) {
                changingMic = false;
                updateControls();
                if (!connecting) renderParticipants();
            }
        }
    }

    async function finish({ notifyBackend = true, keepalive = false, outcome = null } = {}) {
        const call = currentCall;
        if (ending) return;
        // A small call simply goes away when it ends, as on iPhone.
        if (minimized) outcome = null;
        const existing = joinedExisting;
        joinedExisting = null;
        if (existing && (!existing.sameViewer() || !existing.ownsLeave)) notifyBackend = false;
        const viewer = userId(), revision = api.sessionRevision;
        const sameViewer = () => viewer && viewer === userId() && revision === api.sessionRevision;
        leavePrompt?.abort();
        leavePrompt = null;
        participantSheet?.close();
        participantSheet = null;
        peopleButton.hidden = true;
        if (call?.id) handledHere.add(String(call.id));
        generation++;
        ending = true;
        stopIncomingAlert();
        releaseWakeLock();
        hideCompactBar();
        systemWindow.leaveScreen(callCard);
        facingMode = 'user';
        cameraPausedForBackground = false;
        ringback.dispose(); outgoing = false; ringbackFinished = false;
        mediaReady = false; reconnecting = false;
        callStage = null; mediaReadyAt = 0;
        stopAudioChecks();
        currentCall = null;
        clearTimeout(lifecycleTimer);
        lifecycleTimer = null;
        durationClock = null;
        showRemaining(null);
        clearAttachedMedia();
        try { await room?.disconnect(); } catch (_) { /* Provider cleanup is best effort. */ }
        room = null;
        if (call && notifyBackend) closeSystemRinger(call.id);
        if (call && notifyBackend && sameViewer()) {
            // A ring this tab never answered is declined, not ended: if the
            // person answered on another device meanwhile, the server ignores
            // the decline, while /end would take them out of that call.
            const method = existing ? "leaveCall" : call.viewer_invitation_state === "invited" ? "declineCall"
                : call.state === "active" ? "leaveCall" : "endCall";
            let lastError = null;
            const attempts = keepalive ? 1 : 3;
            for (let attempt = 0; attempt < attempts; attempt += 1) {
                try {
                    if (!sameViewer()) break;
                    const updated = await api[method](viewer, call.id, { keepalive });
                    if (!sameViewer()) break;
                    if (!keepalive) notifyHistory(updated?.chat_id ? updated : call);
                    lastError = null;
                    break;
                } catch (error) {
                    lastError = error;
                    if (attempt + 1 < attempts) await new Promise((resolve) => setTimeout(resolve, 250 * (attempt + 1)));
                }
            }
            if (lastError && !keepalive && sameViewer()) {
                notifyHistory(call);
                showToast?.(userMessage(lastError, "The server could not confirm that you left."));
            }
        }
        if (call && !notifyBackend && !keepalive && sameViewer() && (!existing || existing.sameViewer())) notifyHistory(call);
        currentCall = null;
        cameraReservationId = null;
        cameraRequestId = null;
        cameraEnabled = false;
        muted = true;
        muteRequested = changingMic = micRestarting = false;
        outputDeviceId = '';
        operationInFlight = false;
        if (outcome && sameViewer()) {
            renderParticipants(); setStatus(outcome);
            incomingActions.classList.add('hidden'); activeActions.classList.add('hidden');
            dismissButton.classList.remove('hidden'); showDialog();
            dialog.querySelector('.call-note').hidden = true;
            // The iPhone leaves the call screen by itself. Say why, then go.
            endTimer = setTimeout(() => { if (!currentCall && !operationInFlight && !ending) dialog.close(); }, OUTCOME_MS);
        } else if (dialog.open) dialog.close();
        ending = false;
        updateControls();
    }

    async function handleRealtimeEvent(event) {
        if (!enabled() || !String(event?.type || "").startsWith("call_")) return;
        const callId = event.call_id;
        if (!callId) return;
        if (event.type === 'call_ended' && pendingJoin?.id === callId) pendingJoin.ended = true;
        if (!currentCall && (event.type !== "call_started" || operationInFlight)) return;
        if (currentCall && String(currentCall.id) !== String(callId)) return;
        const token = generation;
        try {
            const call = await api.getCall(userId(), callId);
            if (!isCurrent(token)) return;
            if (!currentCall && event.type === "call_started" && String(event.actor_user_id) !== String(userId())) return presentIncoming(call);
            // Still ringing here but answered or declined on another device.
            const ringingHere = currentCall.viewer_invitation_state === "invited" && !operationInFlight;
            if (ringingHere && ["accepted", "declined"].includes(call.viewer_invitation_state)) {
                return finish({ notifyBackend: false, outcome: call.viewer_invitation_state === "accepted" ? "Answered on another device" : "Call declined" });
            }
            if (missedHere(call)) return finish({ notifyBackend: false, outcome: callOutcome("missed") });
            if (predatesAnswer(call)) return;
            if (rejoinRevoked(call)) return finish({ notifyBackend: false });
            currentCall = call;
            scheduleLifecycleCheck(call);
            if (!isCurrent(token)) return;
            if (TERMINAL_STATES.has(call.state)) return finish({ notifyBackend: false, outcome: callOutcome(call.state) });
            renderParticipants();
        } catch (error) {
            if (isCurrent(token) && rejoinDenied(error)) return finish({ notifyBackend: false });
            if (isCurrent(token) && currentCall) setStatus('Reconnecting…');
        }
    }

    compactBar.addEventListener('click', (event) => {
        const button = event.target.closest('button');
        if (!button) return;
        if (button.matches('[data-call-restore]')) restoreCall();
        if (button.matches('[data-call-compact-mute]')) void toggleMute();
        if (button.matches('[data-call-compact-end]')) void finish();
    });
    dialog.addEventListener("click", (event) => {
        const button = event.target.closest("button");
        if (!button) return;
        if (button.matches('[data-call-dismiss]')) { dialog.close(); return; }
        if (button.matches("[data-call-people]")) return showParticipants();
        if (button.matches('[data-call-minimize]')) { minimizeCall(); return; }
        if (button.matches('[data-call-flip]')) { void flipCamera(); return; }
        if (button.matches("[data-call-accept]")) audioUnlock.prime();
        if (button.matches("[data-call-accept]") && currentCall?.media_type === "video" || button.matches("[data-call-video]") && !cameraEnabled) systemWindow.fillScreen(callCard);
        void enableAudioPlayback();
        if (button.matches("[data-call-accept]")) void accept();
        if (button.matches("[data-call-decline]")) void decline();
        if (button.matches("[data-call-hangup]")) void finish();
        if (button.matches("[data-call-audio]")) void toggleMute();
        if (button.matches("[data-call-video]")) void setCamera(!cameraEnabled);
        if (button.matches('[data-call-output]')) void chooseAudioOutput();
        if (button.matches("[data-call-enable-sound]")) void enableAudioPlayback();
        if (button.matches('[data-call-restart-mic]')) void restartMicrophone();
    });
    // Esc and Android Back never hang up by themselves.
    dialog.addEventListener("cancel", (event) => {
        event.preventDefault();
        if (!currentCall) { if (!operationInFlight && !ending) dialog.close(); return; }
        if (currentCall.viewer_invitation_state === "invited") void decline();
        else void confirmLeave();
    });
    window.addEventListener("pagehide", (event) => {
        // A reload, a closed tab or a navigation ends the call; a ringing
        // prompt that was never answered is not a call the person was in.
        if (currentCall && currentCall.viewer_invitation_state !== 'invited') reportFailure('call.unexpected_disconnect', 'page_closed');
        if (currentCall || operationInFlight) void finish({ notifyBackend: true, keepalive: true });
    });
    window.addEventListener("valid:session-expired", () => {
        if (currentCall && currentCall.viewer_invitation_state !== 'invited') reportFailure('call.unexpected_disconnect', 'session_expired');
        if (currentCall || operationInFlight) void finish({ notifyBackend: false });
    });
    // Reloading or closing the tab ends the call: ask first, but only during one.
    window.addEventListener("beforeunload", (event) => {
        if (!currentCall || TERMINAL_STATES.has(currentCall.state)) return;
        event.preventDefault();
        event.returnValue = "";
    });

    return {
        enabled, start, open, joinActive, ringIfInvited, handleRealtimeEvent,
        current: () => joinedExisting && !joinedExisting.sameViewer() ? null : currentCall,
        isActive: () => Boolean(currentCall || operationInFlight || ending),
        beforeSessionEnd: () => finish({ notifyBackend: true }),
    };
}
