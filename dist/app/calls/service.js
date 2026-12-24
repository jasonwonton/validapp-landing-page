// The call listener lives outside the Chats UI so an incoming call rings as
// soon as the person signs in, not only after Chats has been opened. Chats
// reuses the same controller and event stream. The controller itself (and its
// dialog) loads on first use: the room preloads it when it shows a call button.
import { chatRealtime } from "../chat/realtime.js";
import { serverClock } from "../server-clock.js";

const services = new WeakMap();

export function callService({ api, getUser, getConfig, getFriends, showToast }) {
    let service = services.get(api);
    if (service) return service;
    const historyListeners = new Set();
    let controller = null, loading = null;
    const load = () => loading ||= import("./index.js").then(({ createCallsController }) => {
        controller = createCallsController({
            api, getUser, getConfig, getFriends, showToast,
            onCallChanged: (call) => { for (const listener of [...historyListeners]) listener(call); },
        });
        return controller;
    });
    const enabled = () => getConfig()?.enable_calls === true && getConfig()?.enable_web_calls === true;
    // Calls made after the module loaded stay synchronous, inside the tap that
    // started them (audio unlock and permission prompts need the gesture).
    const run = (method) => (...args) => controller ? controller[method](...args) : load().then((loaded) => loaded[method](...args));
    const calls = {
        enabled,
        preload: () => { if (enabled()) void load().catch(() => null); },
        isActive: () => Boolean(controller?.isActive()),
        current: () => controller?.current() ?? null,
        joinActive: run("joinActive"),
        start: run("start"),
        open: run("open"),
        ringIfInvited: run("ringIfInvited"),
        handleRealtimeEvent(event) {
            if (!enabled() || !String(event?.type || "").startsWith("call_")) return;
            if (!controller && event.type !== "call_started") return;
            return run("handleRealtimeEvent")(event);
        },
        beforeSessionEnd: () => controller?.beforeSessionEnd() ?? Promise.resolve(),
    };
    const realtime = chatRealtime({ api, getUser });
    realtime.keepAliveWhile(() => calls.isActive());
    realtime.subscribe((event) => { void calls.handleRealtimeEvent(event)?.catch?.(() => null); });
    // Catch up on a ring the page missed: the realtime stream is closed while
    // the page is hidden and does not replay, so on opening, and on returning
    // after more than 2 s hidden, the inbox's live call ids (active_call_id,
    // first 20 rows) are checked and one still ringing for this person rings.
    // At most once per 30 s; the deadline is read on the server's clock.
    let lastCatchUp = -Infinity, hiddenAt = null, listening = false;
    async function catchUp() {
        const user = getUser()?.id;
        if (!enabled() || !user || calls.isActive() || performance.now() - lastCatchUp < 30_000) return;
        lastCatchUp = performance.now();
        const response = await api.getChats(user, 20, 0).catch(() => null);
        for (const chat of response?.items || (Array.isArray(response) ? response : [])) {
            if (!chat?.active_call_id || calls.isActive()) continue;
            const left = serverClock.measuredMillisecondsUntil(Date.parse(chat.active_call_expires_at || ""));
            if (left !== null && !(left > 0)) continue;
            await calls.ringIfInvited(String(chat.active_call_id)).catch(() => null);
        }
    }
    document.addEventListener("visibilitychange", () => {
        if (document.hidden) { hiddenAt = performance.now(); return; }
        const away = hiddenAt === null ? 0 : performance.now() - hiddenAt;
        hiddenAt = null;
        if (away > 2000 && listening) void catchUp().catch(() => null);
    });
    service = {
        calls,
        realtime,
        catchUp,
        setListening(value) { listening = value; },
        onCallChanged(listener) { historyListeners.add(listener); return () => historyListeners.delete(listener); },
    };
    services.set(api, service);
    return service;
}

// Whether Answer was tapped on this call's notification, which the worker saw.
// Asked once per page, so the listener and the Chats route get one reply.
let notificationTap = null;
export function answeredOnNotification(callId) {
    if (notificationTap?.callId !== callId) notificationTap = { callId, answer: askWorker(callId).catch(() => false) };
    return notificationTap.answer;
}

async function askWorker(callId) {
    const workers = navigator.serviceWorker;
    const worker = workers?.controller || (await workers?.getRegistration())?.active;
    if (!worker) return false;
    return new Promise((resolve) => {
        const { port1, port2 } = new MessageChannel();
        // An older worker does not know the question: ring.
        const timer = setTimeout(() => resolve(false), 1_000);
        port1.onmessage = ({ data }) => { clearTimeout(timer); resolve(data === true); };
        worker.postMessage({ type: "VALID_TAKE_CALL_ANSWER", callId }, [port2]);
    });
}

/** Starts the lightweight listener at sign-in when web calls are enabled. */
export function startCallListener(context) {
    const service = callService(context);
    if (!service.calls.enabled()) return service;
    service.realtime.start();
    service.setListening(true);
    // Opened from a call notification (?call=): ring now, or join if its Answer
    // was tapped, alongside the Chats route, which opens the same call after
    // its room loads (the controller ignores the second open).
    const params = new URLSearchParams(location.search);
    const callId = params.get("call");
    if (callId) {
        void answeredOnNotification(callId).then((answer) => service.calls.open(callId, { answer })).catch(() => null);
    } else void service.catchUp().catch(() => null);
    return service;
}

export async function stopCallListener(api) {
    const service = services.get(api);
    if (!service) return;
    service.realtime.stop();
    service.setListening(false);
    await service.calls.beforeSessionEnd();
}
