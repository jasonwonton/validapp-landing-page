import { expect, test } from "@playwright/test";
import { modulePath } from "./fixtures/app-modules.js";

// The app's own server clock. Against the release bundle the module lives in a
// shared chunk (its exports minified), and /app/server-clock.js is a separate
// unbundled copy the app never uses: find the clock in the app's chunk by shape.
const SERVER_CLOCK_PATH = modulePath("server-clock.js");

async function installToneProbe(page) {
    await page.evaluate(()=>{
        window.__toneLog=[];
        window.AudioContext=class {
            constructor(){this.state='running';__toneLog.push('prepare');}
            async resume(){if(window.__blockTone)throw new DOMException('Tap required','NotAllowedError');}
            async close(){__toneLog.push('close');}
            createBuffer(){return {copyToChannel(){}};}
            createGain(){return {gain:{value:0},connect(){},disconnect(){}};}
            createBufferSource(){return {connect(gain){return gain;},start(){__toneLog.push('start');},stop(){__toneLog.push('stop');},disconnect(){}};}
        };
    });
}

test('outgoing native ringback loops once, stops on answer and never restarts',async({page})=>{
    await installCallHarness(page);await installToneProbe(page);
    await page.evaluate(()=>__calls.start('audio',{id:'chat-1',accepted_count:2}));
    await expect(page.locator('[data-call-status]')).toHaveText('Calling…');
    await page.evaluate(()=>__fakeRoom.handlers.get('localTrackPublished')());
    expect(await page.evaluate(()=>__toneLog.filter(v=>v==='start').length)).toBe(1);
    await page.evaluate(async()=>{
        __callAPI.getCall=async()=>({id:'call-1',state:'active'});
        await __calls.handleRealtimeEvent({type:'call_updated',call_id:'call-1'});
        __fakeRoom.remoteParticipants.set('peer',{name:'Peer',trackPublications:new Map()});
        __fakeRoom.handlers.get('participantConnected')();
    });
    await expect(page.locator('[data-call-status]')).toHaveText('Connected');
    await page.evaluate(()=>{__fakeRoom.remoteParticipants.clear();__fakeRoom.handlers.get('participantDisconnected')();});
    expect(await page.evaluate(()=>__toneLog)).toEqual(['prepare','start','stop']);
    await page.locator('[data-call-hangup]').click();
    expect(await page.evaluate(()=>__toneLog.at(-1))).toBe('close');
});

test('no-answer result remains visible and releases ringback',async({page})=>{
    await installCallHarness(page);await installToneProbe(page);
    await page.evaluate(async()=>{
        await __calls.start('audio',{id:'chat-1',accepted_count:2});
        __callAPI.getCall=async()=>({id:'call-1',state:'missed'});
        await __calls.handleRealtimeEvent({type:'call_ended',call_id:'call-1'});
    });
    await expect(page.locator('[data-call-status]')).toHaveText('No answer');
    await expect(page.locator('[data-call-dismiss]')).toBeVisible();
    await expect(page.locator('.call-note')).not.toBeVisible();
    await page.screenshot({path:test.info().outputPath('no-answer.png')});
    expect(await page.evaluate(()=>__toneLog)).toEqual(['prepare','start','stop','close']);
    await page.locator('[data-call-dismiss]').click();
    await expect(page.locator('.call-overlay')).not.toBeVisible();
});

for(const [state,message] of [['declined','Call declined'],['failed','Could not connect'],['ended','Call ended']]) {
    test(`server ${state} stops the tone and explains the outcome`,async({page})=>{
        await installCallHarness(page);await installToneProbe(page);
        await page.evaluate(async state=>{
            await __calls.start('audio',{id:'chat-1',accepted_count:2});
            __callAPI.getCall=async()=>({id:'call-1',state});
            await __calls.handleRealtimeEvent({type:'call_ended',call_id:'call-1'});
        },state);
        await expect(page.locator('[data-call-status]')).toHaveText(message);
        expect(await page.evaluate(()=>__toneLog)).toEqual(['prepare','start','stop','close']);
    });
}

test('blocked ringback offers a tap; incoming calls do not play outgoing tone',async({page})=>{
    await installCallHarness(page);await installToneProbe(page);
    await page.evaluate(async()=>{window.__blockTone=true;await __calls.start('audio',{id:'chat-1',accepted_count:2});});
    await expect(page.locator('[data-call-enable-sound]')).toBeVisible();
    await page.evaluate(()=>{window.__blockTone=false;});
    await page.locator('[data-call-enable-sound]').click();
    await expect(page.locator('[data-call-enable-sound]')).not.toBeVisible();
    await page.locator('[data-call-hangup]').click();
    await page.evaluate(async()=>{__toneLog.length=0;await __calls.open('incoming-1');});
    await page.locator('[data-call-accept]').click();
    expect(await page.evaluate(()=>__toneLog)).toEqual([]);
    await page.locator('[data-call-hangup]').click();
});

async function installCallHarness(page, { chatUI = false } = {}) {
    await page.goto(chatUI ? '/app/?demo=1&signin=1&calls=1' : "/app/?demo=1");
    await page.evaluate(async () => {
        window.__callLog = [];
        const log = window.__callLog;
        class FakeTrack {
            constructor(kind) { this.kind = kind; }
            attach() { const element = document.createElement(this.kind === "audio" ? "audio" : "video"); element.play = async () => {}; return element; }
            detach() {}
        }
        class FakeRoom {
            constructor() {
                window.__fakeRoom = this;
                this.handlers = new Map();
                this.remoteParticipants = new Map();
                this.localParticipant = {
                    name: "You",
                    trackPublications: new Map(),
                    setMicrophoneEnabled: async (enabled) => {
                        log.push(["microphone", enabled]);
                        const mic = this.localParticipant.trackPublications.get("mic");
                        if (mic) mic.isMuted = !enabled;
                    },
                    setCameraEnabled: async (enabled) => {
                        log.push(["camera", enabled]);
                        if (enabled) this.localParticipant.trackPublications.set("camera", { track: new FakeTrack("video") });
                        else this.localParticipant.trackPublications.delete("camera");
                    },
                };
            }
            on(name, handler) { this.handlers.set(name, handler); return this; }
            async connect(url, token) { log.push(["connect", url, token]); if (window.__delayConnect) await new Promise(resolve => { window.__resolveConnect = resolve; }); }
            async disconnect() { log.push(["disconnect"]); }
            async startAudio() { log.push(["startAudio"]); }
        }
        const RoomEvent = {
            TrackSubscribed: "trackSubscribed", TrackUnsubscribed: "trackUnsubscribed",
            TrackMuted: "trackMuted", TrackUnmuted: "trackUnmuted",
            LocalTrackPublished: "localTrackPublished", LocalTrackUnpublished: "localTrackUnpublished",
            ParticipantConnected: "participantConnected", ParticipantDisconnected: "participantDisconnected",
            Reconnecting: "reconnecting", Reconnected: "reconnected", Disconnected: "disconnected",
        };
        window.__VALID_LIVEKIT_LOADER__ = async () => ({ Room: FakeRoom, RoomEvent });
        window.__FakeTrack = FakeTrack;
        Object.defineProperty(navigator, "mediaDevices", { configurable: true, value: {
            getUserMedia: async (constraints) => {
                log.push(["permission", constraints]);
                return { getTracks: () => [{ stop: () => log.push(["permissionStopped"]) }] };
            },
        } });
        const makeCall = (overrides = {}) => ({
            id: "call-1", chat_id: "chat-1", initiated_by_user_id: "user-1",
            media_type: "audio", state: "ringing", caller_name: "Maya",
            viewer_invitation_state: "accepted", ...overrides,
        });
        const calls = new Map([["incoming-1", makeCall({ id: "incoming-1", initiated_by_user_id: "user-2", viewer_invitation_state: "invited" })]]);
        window.__callAPI = {
            startCall: async (_user, chat, media, request) => { log.push(["start", chat, media, request]); const call = makeCall({ media_type: media }); calls.set(call.id, call); return call; },
            getCall: async (_user, callId) => { log.push(["get", callId]); return structuredClone(calls.get(callId)); },
            acceptCall: async (_user, callId) => { log.push(["accept", callId]); const call = calls.get(callId); Object.assign(call, { state: "active", viewer_invitation_state: "accepted" }); return structuredClone(call); },
            declineCall: async (_user, callId) => { log.push(["decline", callId]); return makeCall({ id: callId, state: "declined" }); },
            joinCall: async (_user, callId) => { log.push(["join", callId]); return { call: structuredClone(calls.get(callId) || makeCall({ id: callId })), server_url: "wss://livekit.test", access_token: "token", room_name: callId, camera_slot_reserved: false, camera_slot_reservation_id: null }; },
            enableCallCamera: async (_user, callId, request) => { log.push(["enableCamera", callId, request]); return { call: calls.get(callId), camera_slot_reserved: true, camera_slot_reservation_id: "slot-1" }; },
            disableCallCamera: async (_user, callId, slot) => { log.push(["disableCamera", callId, slot]); return { call: calls.get(callId), camera_slot_reserved: false }; },
            endCall: async (_user, callId) => { log.push(["end", callId]); return makeCall({ id: callId, state: "ended" }); },
            leaveCall: async (_user, callId) => { log.push(["leave", callId]); return makeCall({ id: callId, state: "ended" }); },
        };
        const { createCallsController } = await import("/app/calls/index.js");
        window.__calls = createCallsController({
            api: window.__callAPI,
            getUser: () => ({ id: "user-1" }),
            getConfig: () => ({ enable_calls: true, enable_web_calls: true }),
            showToast: (message) => log.push(["toast", message]),
            onCallChanged: (call) => log.push(['history', call.chat_id]),
        });
    });
    await page.evaluate((path) => {
        window.__appServerClock = async () => Object.values(await import(path))
            .find((value) => value && typeof value.record === 'function' && typeof value.correction === 'function');
    }, SERVER_CLOCK_PATH);
}

test('reconnection pauses waiting tone and cannot restart it after answer',async({page})=>{
    await installCallHarness(page);await installToneProbe(page);
    await page.evaluate(async()=>{
        await __calls.start('audio',{id:'chat-1',accepted_count:2});
        __fakeRoom.handlers.get('reconnecting')();
    });
    await expect(page.locator('[data-call-status]')).toHaveText('Reconnecting…');
    expect(await page.evaluate(()=>__toneLog)).toEqual(['prepare','start','stop']);
    await page.evaluate(async()=>{
        __fakeRoom.handlers.get('reconnected')();
        __callAPI.getCall=async()=>({id:'call-1',state:'active'});
        await __calls.handleRealtimeEvent({type:'call_updated',call_id:'call-1'});
        __fakeRoom.handlers.get('reconnecting')();__fakeRoom.handlers.get('reconnected')();
    });
    expect(await page.evaluate(()=>__toneLog)).toEqual(['prepare','start','stop','start','stop']);
    await page.locator('[data-call-hangup]').click();
});

test('ringback stops at server deadline even when the status request hangs',async({page})=>{
    await installCallHarness(page);await installToneProbe(page);await page.clock.install();
    await page.evaluate(async()=>{
        const original=__callAPI.joinCall;
        __callAPI.joinCall=async(...args)=>{
            const response=await original(...args);
            response.call.ringing_expires_at=new Date(Date.now()+1000).toISOString();return response;
        };
        __callAPI.getCall=()=>new Promise(()=>{});
        await __calls.start('audio',{id:'chat-1',accepted_count:2});
    });
    await page.clock.fastForward(5001);
    expect(await page.evaluate(()=>__toneLog)).toEqual(['prepare','start','stop']);
    await expect(page.locator('[data-call-status]')).toHaveText('Checking call status…');
    await page.locator('[data-call-hangup]').click();
});

test("open-app voice calls preflight media, use idempotent server state, and end cleanly", async ({ page }) => {
    await installCallHarness(page);
    await page.evaluate(() => window.__calls.start("audio", { id: "chat-1", display_name: "Maya", accepted_count: 2 }));
    await expect(page.locator(".call-overlay")).toBeVisible();
    await expect(page.locator("[data-call-title]")).toHaveText("Maya");
    await page.screenshot({path: test.info().outputPath('voice-call.png')});
    const log = await page.evaluate(() => window.__callLog);
    expect(log.findIndex(([name]) => name === "permissionStopped")).toBeLessThan(log.findIndex(([name]) => name === "start"));
    expect(log.map(([name]) => name)).toEqual(expect.arrayContaining(["start", "join", "connect", "microphone"]));
    await page.locator("[data-call-audio]").click();
    await expect(page.locator("[data-call-audio]")).toHaveAttribute('aria-label', 'Unmute');
    await page.locator("[data-call-hangup]").click();
    await expect(page.locator(".call-overlay")).not.toBeVisible();
    expect(await page.evaluate(() => window.__callLog.some(([name, id]) => name === "end" && id === "call-1"))).toBe(true);
});

test("video calls reserve and release the authoritative camera slot", async ({ page }) => {
    await installCallHarness(page);
    await page.evaluate(() => window.__calls.start("video", { id: "chat-1", display_name: "Maya", accepted_count: 2 }));
    await expect(page.locator("[data-call-video]")).toHaveAttribute('aria-label', 'Turn camera off');
    await page.locator("[data-call-video]").click();
    await expect(page.locator("[data-call-video]")).toHaveAttribute('aria-label', 'Turn camera on');
    const names = await page.evaluate(() => window.__callLog.map(([name]) => name));
    expect(names).toEqual(expect.arrayContaining(["enableCamera", "camera", "disableCamera"]));
    await page.locator("[data-call-hangup]").click();
});

test("foreground call events show an accept/decline surface and accept before joining", async ({ page }) => {
    await installCallHarness(page);
    await page.evaluate(() => window.__calls.handleRealtimeEvent({ type: "call_started", call_id: "incoming-1", actor_user_id: "user-2" }));
    await expect(page.locator("[data-call-status]")).toContainText("Incoming voice call");
    await page.locator("[data-call-accept]").click();
    await expect(page.locator("[data-call-active-actions]")).toBeVisible();
    const names = await page.evaluate(() => window.__callLog.map(([name]) => name));
    expect(names.indexOf("accept")).toBeLessThan(names.indexOf("join"));
    await page.locator("[data-call-hangup]").click();
});

test("web call adapter matches the released call-control contract", async ({ page }) => {
    await page.goto("/app/");
    const requests = await page.evaluate(async () => {
        const { ValidAPI } = await import("/app/api.js");
        const api = new ValidAPI();
        const seen = [];
        api.request = async (path, options = {}) => { seen.push([path, options.method || "GET", options.body ? JSON.parse(options.body) : null]); return {}; };
        await api.startCall("u", "c", "video", "request-1");
        await api.getCall("u", "call");
        await api.acceptCall("u", "call");
        await api.declineCall("u", "call");
        await api.joinCall("u", "call");
        await api.enableCallCamera("u", "call", "camera-request");
        await api.disableCallCamera("u", "call", "slot");
        await api.leaveCall("u", "call");
        await api.endCall("u", "call");
        return seen;
    });
    expect(requests).toEqual([
        ["/users/u/chats/c/calls", "POST", { client_request_id: "request-1", media_type: "video" }],
        ["/users/u/calls/call", "GET", null],
        ["/users/u/calls/call/accept", "POST", null],
        ["/users/u/calls/call/decline", "POST", null],
        ["/users/u/calls/call/join", "POST", { camera_slot_protocol_version: 1 }],
        ["/users/u/calls/call/camera/enable", "POST", { client_request_id: "camera-request" }],
        ["/users/u/calls/call/camera/disable", "POST", { reservation_id: "slot" }],
        ["/users/u/calls/call/leave", "POST", null],
        ["/users/u/calls/call/end", "POST", null],
    ]);
});

test('hanging up during microphone permission prevents a late outgoing call', async ({ page }) => {
    await installCallHarness(page);
    await page.evaluate(() => {
        navigator.mediaDevices.getUserMedia = () => new Promise(resolve => { window.__grant = () => resolve({getTracks: () => [{stop() { __callLog.push(['lateTrackStopped']); }}]}); });
        window.__pendingStart = __calls.start('audio', {id:'chat-1',accepted_count:2});
    });
    await page.getByRole('button', {name:'End call',exact:true}).click();
    await page.evaluate(async () => { __grant(); await __pendingStart; });
    expect(await page.evaluate(() => __callLog.map(([name]) => name))).toContain('lateTrackStopped');
    expect(await page.evaluate(() => __callLog.some(([name]) => name === 'start'))).toBe(false);
    await expect(page.locator('.call-overlay')).toBeHidden();
});

test('hangup while start is in flight refreshes history after the late call is cancelled', async ({ page }) => {
    await installCallHarness(page);
    await page.evaluate(() => {
        const start = __callAPI.startCall;
        __callAPI.startCall = async (...args) => { await new Promise(resolve => { window.__releaseStart = resolve; }); return start(...args); };
        window.__pendingStart = __calls.start('audio', { id: 'chat-1', accepted_count: 2 });
    });
    await expect.poll(() => page.evaluate(() => typeof window.__releaseStart)).toBe('function');
    await page.locator('[data-call-hangup]').click();
    await page.evaluate(async () => { __releaseStart(); await __pendingStart; });
    expect(await page.evaluate(() => __callLog.filter(([name]) => name === 'end'))).toHaveLength(1);
    expect(await page.evaluate(() => __callLog.filter(([name]) => name === 'history'))).toEqual([['history', 'chat-1']]);
});

test('hangup during connection prevents late microphone publication', async ({ page }) => {
    await installCallHarness(page);
    await page.evaluate(() => { window.__delayConnect = true; window.__pendingStart = __calls.start('audio', {id:'chat-1',accepted_count:2}); });
    await expect.poll(() => page.evaluate(() => typeof window.__resolveConnect)).toBe('function');
    await page.getByRole('button', {name:'End call',exact:true}).click();
    await page.evaluate(async () => { __resolveConnect(); await __pendingStart; });
    expect(await page.evaluate(() => __callLog.some(([name]) => name === 'microphone'))).toBe(false);
    await expect(page.locator('.call-overlay')).toBeHidden();
});

test('double initiation sends once and an ambiguous explicit retry keeps its identity', async ({ page }) => {
    await installCallHarness(page);
    const result = await page.evaluate(async () => {
        const original = __callAPI.startCall, ids = []; let fail = true;
        __callAPI.startCall = async (...args) => { ids.push(args[3]); if (fail) { fail = false; throw Object.assign(new Error('Network interrupted'), {status:0}); } return original(...args); };
        const chat = {id:'chat-1',accepted_count:2};
        await __calls.start('audio', chat);
        const failureExplained = document.querySelector('.call-overlay').open && document.querySelector('[data-call-status]').textContent === 'Could not connect' && !__calls.isActive();
        await Promise.all([__calls.start('audio', chat), __calls.start('audio', chat)]);
        return {ids, failureExplained};
    });
    expect(result.failureExplained).toBe(true); expect(result.ids).toHaveLength(2); expect(result.ids[0]).toBe(result.ids[1]);
    await page.getByRole('button', {name:'End call',exact:true}).click();
});

test('the chat header initiates one voice call and preserves compact native controls', async ({page}) => {
    await installCallHarness(page, {chatUI:true});
    await page.evaluate(async () => {
        const {DemoAPI} = await import('/app/demo-api.js');
        const start = __callAPI.startCall, end = __callAPI.endCall;
        let history;
        __callAPI.startCall = async (...args) => {
            const call = await start(...args); call.chat_id = args[1];
            history = { id: 'authoritative-call', chat_id: args[1], room_sequence: 999, kind: 'system', status: 'active',
                call_id: call.id, call_state: 'ringing', call_media_type: 'audio', viewer_is_sender: true, created_at: new Date().toISOString() };
            return call;
        };
        __callAPI.endCall = async (...args) => { const call = await end(...args); history.call_state = 'cancelled'; return { ...call, chat_id: history.chat_id, state: 'cancelled' }; };
        const messages = DemoAPI.prototype.getChatMessages;
        DemoAPI.prototype.getChatMessages = async function(...args) {
            const response = await messages.apply(this, args);
            if (history && history.chat_id === args[1]) response.items.push({ ...history });
            return response;
        };
        Object.assign(DemoAPI.prototype, __callAPI);
    });
    await page.getByRole('button', {name:/^sign in$/i}).click();
    await page.getByRole('button', {name:'Chats',exact:true}).click();
    await page.getByRole('button', {name:/Noah Williams/}).click();
    await expect(page.getByRole('button', {name:'Start voice call'})).toBeVisible();
    await expect(page.getByRole('button', {name:'Start video call'})).toHaveCount(0);
    await page.screenshot({path:test.info().outputPath('call-enabled-chat.png')});
    await page.getByRole('button', {name:'Start voice call'}).click();
    await expect(page.locator('.call-overlay[open]')).toBeVisible();
    await expect.poll(() => page.evaluate(() => __callLog.filter(([name]) => name === 'start').length)).toBe(1);
    expect(await page.evaluate(() => __callLog.find(([name]) => name === 'start').slice(1,3))).toEqual(['chat-noah','audio']);
    await page.getByRole('button', {name:'End call',exact:true}).click();
    // No SSE event is emitted: the acknowledged end must still refresh history.
    await expect(page.locator('.chat-call-history')).toHaveCount(1);
    await expect(page.locator('.chat-call-history')).toContainText('Cancelled voice call');
});

test('available browser audio-output picker applies to remote audio without storing device identifiers', async ({page}) => {
    await installCallHarness(page);
    await page.evaluate(async () => {
        navigator.mediaDevices.selectAudioOutput = async () => ({deviceId:'headphones-fixture'});
        HTMLMediaElement.prototype.setSinkId = async function(id) { __callLog.push(['output',id]); };
        await __calls.start('audio', {id:'chat-1',accepted_count:2});
        __fakeRoom.remoteParticipants.set('user-2', {name:'Maya',trackPublications:new Map([['audio',{track:new __FakeTrack('audio')}]])});
        __fakeRoom.handlers.get('participantConnected')();
    });
    await page.getByRole('button', {name:'Audio output',exact:true}).click();
    await expect.poll(() => page.evaluate(() => __callLog.some(([name,id]) => name === 'output' && id === 'headphones-fixture'))).toBe(true);
    expect(await page.evaluate(() => JSON.stringify(localStorage).includes('headphones-fixture'))).toBe(false);
    await page.getByRole('button', {name:'End call',exact:true}).click();
});

test("leaving the page asks for confirmation only while a call is in progress", async ({ page }) => {
    await installCallHarness(page);
    const leaveBlocked = () => page.evaluate(() => {
        const event = new Event("beforeunload", { cancelable: true });
        window.dispatchEvent(event);
        return event.defaultPrevented;
    });
    expect(await leaveBlocked()).toBe(false);
    await page.evaluate(() => window.__calls.start("audio", { id: "chat-1", display_name: "Maya", accepted_count: 2 }));
    await expect(page.locator(".call-overlay")).toBeVisible();
    expect(await leaveBlocked()).toBe(true);
    await page.locator("[data-call-hangup]").click();
    await expect(page.locator(".call-overlay")).not.toBeVisible();
    expect(await leaveBlocked()).toBe(false);
});

test('Answer from a call notification accepts and joins without ringing again', async ({ page }) => {
    await installCallHarness(page); await installToneProbe(page);
    await page.evaluate(() => __calls.open('incoming-1', { answer: true }));
    await expect(page.locator('[data-call-active-actions]')).toBeVisible();
    await expect(page.locator('.call-overlay')).not.toHaveClass(/is-ringing/);
    const names = await page.evaluate(() => __callLog.map(([name]) => name));
    expect(names.indexOf('get')).toBeLessThan(names.indexOf('accept'));
    expect(names.indexOf('accept')).toBeLessThan(names.indexOf('join'));
    await page.locator('[data-call-hangup]').click();
});

test('Answer while the page already rings for that call accepts it', async ({ page }) => {
    await installCallHarness(page);
    await page.evaluate(() => __calls.handleRealtimeEvent({ type: 'call_started', call_id: 'incoming-1', actor_user_id: 'user-2' }));
    await expect(page.locator('.call-overlay')).toHaveClass(/is-ringing/);
    await page.evaluate(() => __calls.open('incoming-1', { answer: true }));
    await expect(page.locator('[data-call-active-actions]')).toBeVisible();
    expect(await page.evaluate(() => __callLog.filter(([name]) => name === 'accept').length)).toBe(1);
    await page.locator('[data-call-hangup]').click();
});

for (const [state, outcome] of [['accepted', 'Answered on another device'], ['declined', 'Call declined']]) {
    test(`ringing stops when the call is ${state} on another device`, async ({ page }) => {
        await installCallHarness(page);
        await page.evaluate(() => __calls.handleRealtimeEvent({ type: 'call_started', call_id: 'incoming-1', actor_user_id: 'user-2' }));
        await expect(page.locator('.call-overlay')).toHaveClass(/is-ringing/);
        await page.evaluate(async (viewerState) => {
            __callAPI.getCall = async () => ({ id: 'incoming-1', chat_id: 'chat-1', state: viewerState === 'accepted' ? 'active' : 'ringing', viewer_invitation_state: viewerState, media_type: 'audio', caller_name: 'Maya' });
            await __calls.handleRealtimeEvent({ type: 'call_ended', call_id: 'incoming-1' });
        }, state);
        await expect(page.locator('[data-call-status]')).toHaveText(outcome);
        await expect(page.locator('.call-overlay')).not.toHaveClass(/is-ringing/);
        expect(await page.evaluate(() => __callLog.some(([name]) => ['join', 'end', 'leave', 'decline'].includes(name)))).toBe(false);
    });
}

// `tapped`: the call whose notification's Answer opened this page, as its worker remembers it.
async function signInToIncomingCall(page, search, { tapped = null } = {}) {
    await page.addInitScript((tapped) => {
        let left = tapped;
        const worker = { postMessage(message, ports) {
            if (message?.type !== 'VALID_TAKE_CALL_ANSWER') return;
            const answer = Boolean(left) && message.callId === left;
            if (answer) left = null;
            ports[0].postMessage(answer);
        } };
        Object.defineProperty(navigator.serviceWorker, 'controller', { configurable: true, get: () => worker });
    }, tapped);
    await installCallHarness(page, { chatUI: true });
    await page.evaluate(async () => {
        const { DemoAPI } = await import('/app/demo-api.js');
        Object.assign(DemoAPI.prototype, __callAPI);
    });
    await page.evaluate((query) => history.replaceState(null, '', `/app/?${query}`), search);
    await page.getByRole('button', { name: /^sign in$/i }).click();
}

test('Answer on the notification with the app closed joins the call once', async ({ page }) => {
    await signInToIncomingCall(page, 'demo=1&signin=1&calls=1&tab=chats&chat=chat-noah&call=incoming-1', { tapped: 'incoming-1' });
    await expect(page.locator('.call-overlay[open] [data-call-active-actions]')).toBeVisible();
    await expect.poll(() => page.evaluate(() => __callLog.filter(([name]) => name === 'accept').length)).toBe(1);
    expect(await page.evaluate(() => __callLog.some(([name]) => name === 'join'))).toBe(true);
    await page.screenshot({ path: test.info().outputPath('answered-from-notification.png') });
    await page.locator('.call-overlay[open] [data-call-hangup]').click();
});

test('a call address with an old answer flag rings', async ({ page }) => {
    await signInToIncomingCall(page, 'demo=1&signin=1&calls=1&tab=chats&chat=chat-noah&call=incoming-1&answer=1');
    await expect(page.locator('.call-overlay[open] [data-call-accept]')).toBeVisible();
    // The Chats route opens the same call after its room: still no answer.
    await expect(page.locator('#chatsPanel .chat-composer-input, #chatsPanel textarea').first()).toBeAttached();
    await page.waitForTimeout(1_200);
    expect(await page.evaluate(() => __callLog.some(([name]) => name === 'accept' || name === 'join'))).toBe(false);
    await page.locator('.call-overlay[open] [data-call-decline]').click();
});

test('the ?call= deep link without answer shows the ringer to accept or decline', async ({ page }) => {
    await signInToIncomingCall(page, 'demo=1&signin=1&calls=1&tab=chats&chat=chat-noah&call=incoming-1');
    await expect(page.locator('.call-overlay[open] [data-call-accept]')).toBeVisible();
    await expect(page.locator('.call-overlay[open] [data-call-status]')).toContainText('Incoming voice call');
    expect(await page.evaluate(() => __callLog.some(([name]) => name === 'accept'))).toBe(false);
    await page.locator('.call-overlay[open] [data-call-decline]').click();
    await expect.poll(() => page.evaluate(() => __callLog.some(([name, id]) => name === 'decline' && id === 'incoming-1'))).toBe(true);
});

test('the service worker hands a call to the visible app and retires it there', async ({ page }) => {
    await signInToIncomingCall(page, 'demo=1&signin=1&calls=1&tab=feed');
    await expect(page.locator('body.authenticated')).toBeVisible();
    const post = (data) => page.evaluate((message) => navigator.serviceWorker.dispatchEvent(new MessageEvent('message', { data: message })), data);
    // The app takes worker call messages once its call listener has started,
    // which can trail the signed-in screen under load: post until it rings
    // (a second open of the same call is ignored).
    await expect.poll(async () => {
        await post({ type: 'VALID_INCOMING_CALL', callId: 'incoming-1', chatId: 'chat-1' });
        return page.locator('.call-overlay[open] [data-call-accept]').isVisible();
    }, { timeout: 10_000 }).toBe(true);
    await page.evaluate(() => { __callAPI.getCall = async () => ({ id: 'incoming-1', chat_id: 'chat-1', state: 'cancelled', viewer_invitation_state: 'missed', media_type: 'audio' }); });
    await page.evaluate(async () => { const { DemoAPI } = await import('/app/demo-api.js'); DemoAPI.prototype.getCall = __callAPI.getCall; });
    await post({ type: 'VALID_CALL_ENDED', callId: 'incoming-1', chatId: 'chat-1', reason: 'missed' });
    await expect(page.locator('.call-overlay[open] [data-call-status]')).toHaveText('Call cancelled');
    await expect(page.getByRole('button', { name: 'Accept call' })).toHaveCount(0);
});

// call.start_blocked: a tap that stops in the browser before the server hears
// of the call is reported, so a "dead" call button is visible in diagnostics.
async function captureStartBlocked(page) {
    const reports = [];
    await page.route('**/api/v1/client-logs', async route => {
        const body = route.request().postDataJSON();
        if (body?.event === 'call.start_blocked') reports.push(body);
        await route.fulfill({ status: 201, contentType: 'application/json', body: '{}' });
    });
    return reports;
}

test('a denied microphone reports call.start_blocked and never starts the call', async ({ page }) => {
    const reports = await captureStartBlocked(page);
    await installCallHarness(page);
    await page.evaluate(async () => {
        navigator.mediaDevices.getUserMedia = async () => { throw new DOMException('Permission denied', 'NotAllowedError'); };
        await __calls.start('audio', { id: 'chat-1', accepted_count: 2 });
        await __calls.start('audio', { id: 'chat-1', accepted_count: 2 });
    });
    const log = await page.evaluate(() => __callLog);
    expect(log.some(([name]) => name === 'start')).toBe(false);
    expect(log).toContainEqual(['toast', 'Allow microphone access in your browser settings, then try again.']);
    await expect.poll(() => reports.length).toBe(1);
    const [report] = reports;
    expect(report.severity).toBe('warning');
    expect(report.context).toMatchObject({
        flow: 'voice_video_call', stage: 'microphone_denied', distribution_channel: 'web_pwa',
        call_direction: 'outgoing', call_media_type: 'audio', error_code: 'NotAllowedError',
    });
    expect(report.context.client_instance_id).toMatch(/^[a-f0-9]{64}$/);
    expect(JSON.stringify(report)).not.toContain('chat-1');
});

test('a microphone prompt that never answers times out, explains, and reports', async ({ page }) => {
    const reports = await captureStartBlocked(page);
    await installCallHarness(page);
    await page.evaluate(async () => {
        window.__VALID_MICROPHONE_CHECK_TIMEOUT_MS__ = 50;
        navigator.mediaDevices.getUserMedia = () => new Promise(resolve => {
            window.__lateGrant = () => resolve({ getTracks: () => [{ stop() { __callLog.push(['lateTrackStopped']); } }] });
        });
        await __calls.start('audio', { id: 'chat-1', accepted_count: 2 });
        __lateGrant();
    });
    await expect.poll(() => page.evaluate(() => __callLog.map(([name]) => name))).toContain('lateTrackStopped');
    const log = await page.evaluate(() => __callLog);
    expect(log.some(([name]) => name === 'start')).toBe(false);
    expect(log).toContainEqual(['toast', 'Your browser didn’t answer the microphone request. Allow the microphone for Valid in your browser settings, then try again.']);
    await expect.poll(() => reports.map(report => report.context.stage)).toEqual(['microphone_timeout']);
});

test('taps stopped before the microphone check report their reason', async ({ page }) => {
    const reports = await captureStartBlocked(page);
    await installCallHarness(page);
    await page.evaluate(async () => {
        await __calls.start('audio', { id: 'chat-2', accepted_count: 1 });
        delete navigator.mediaDevices;
        Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: undefined });
        await __calls.start('audio', { id: 'chat-3', accepted_count: 2 });
    });
    expect(await page.evaluate(() => __callLog.some(([name]) => name === 'start'))).toBe(false);
    await expect.poll(() => reports.map(report => report.context.stage).sort()).toEqual(['chat_unavailable', 'unsupported_browser']);
});

// call-failures.js: a call the server knows of that stops without a hang-up
// reports which step failed, under the iOS app's event names.
const CALL_FAILURE_EVENTS = ['call.start_failed', 'call.accept_failed', 'call.media_connect_failed', 'call.unexpected_disconnect'];
const REAL_CALL_ID = '0b6f6a52-3c1d-4f7e-9a51-2f6f0d9c7e11';

async function captureCallFailures(page) {
    const reports = [];
    await page.route('**/api/v1/client-logs', async route => {
        const body = route.request().postDataJSON();
        if (CALL_FAILURE_EVENTS.includes(body?.event)) reports.push(body);
        await route.fulfill({ status: 201, contentType: 'application/json', body: '{}' });
    });
    return reports;
}

// The harness's calls are named "call-1"; real ids are UUIDs, and only those are sent.
async function useRealCallId(page, id = REAL_CALL_ID) {
    await page.evaluate(id => {
        const start = __callAPI.startCall, join = __callAPI.joinCall;
        __callAPI.startCall = async (...args) => ({ ...(await start(...args)), id });
        __callAPI.joinCall = async (user, callId) => { const joined = await join(user, callId); return { ...joined, call: { ...joined.call, id } }; };
    }, id);
}

test('a room that will not connect reports call.media_connect_failed at room_connect', async ({ page }) => {
    const reports = await captureCallFailures(page);
    await installCallHarness(page);
    await useRealCallId(page);
    await page.evaluate(async () => {
        const loader = window.__VALID_LIVEKIT_LOADER__;
        window.__VALID_LIVEKIT_LOADER__ = async () => {
            const kit = await loader();
            class UnreachableRoom extends kit.Room {
                async connect() { throw Object.assign(new Error('could not establish signal connection: wss://livekit.test secret-token'), { name: 'ConnectionError', reason: 1, status: 503 }); }
            }
            return { ...kit, Room: UnreachableRoom };
        };
        await __calls.start('audio', { id: 'chat-1', accepted_count: 2 });
    });
    await expect(page.locator('[data-call-status]')).toHaveText('Could not connect');
    await expect.poll(() => reports.length).toBe(1);
    const [report] = reports;
    expect(report.event).toBe('call.media_connect_failed');
    expect(report.severity).toBe('warning');
    expect(report.context).toMatchObject({
        flow: 'voice_video_call', stage: 'room_connect', distribution_channel: 'web_pwa',
        call_direction: 'outgoing', call_media_type: 'audio', call_id: REAL_CALL_ID, call_state: 'ringing',
        error_code: 'ConnectionError', http_status: '503', underlying_error_code: 'livekit.1',
    });
    expect(report.context).not.toHaveProperty('call_connected_seconds');
    const sent = JSON.stringify(report);
    for (const secret of ['livekit.test', 'secret-token', 'chat-1', 'could not establish']) expect(sent).not.toContain(secret);
    expect(await page.evaluate(() => __callLog.some(([name]) => name === 'end'))).toBe(true);
});

test('a microphone that will not publish reports microphone_publish, once per call', async ({ page }) => {
    const reports = await captureCallFailures(page);
    await installCallHarness(page);
    await useRealCallId(page);
    await page.evaluate(async () => {
        const loader = window.__VALID_LIVEKIT_LOADER__;
        window.__VALID_LIVEKIT_LOADER__ = async () => {
            const kit = await loader();
            class MutedRoom extends kit.Room {
                constructor() { super(); this.state = 'connected'; this.localParticipant.setMicrophoneEnabled = async () => { throw new DOMException('Permission denied', 'NotAllowedError'); }; }
            }
            return { ...kit, Room: MutedRoom };
        };
        await __calls.start('audio', { id: 'chat-1', accepted_count: 2 });
        await __calls.start('audio', { id: 'chat-1', accepted_count: 2 });
    });
    await expect.poll(() => reports.length).toBe(1);
    expect(reports[0].event).toBe('call.media_connect_failed');
    expect(reports[0].context).toMatchObject({ stage: 'microphone_publish', error_code: 'NotAllowedError', livekit_connection_state: 'connected' });
    expect(await page.evaluate(() => __callLog)).toContainEqual(['toast', 'Allow microphone access in your browser settings, then try again.']);
});

test('a start the server refuses reports call.start_failed with its status and code', async ({ page }) => {
    const reports = await captureCallFailures(page);
    await installCallHarness(page);
    await page.evaluate(async () => {
        __callAPI.startCall = async () => { throw Object.assign(new Error('There is already an active call in this chat'), { name: 'APIError', status: 409, detail: { code: 'call_conflict', message: 'There is already an active call in this chat' } }); };
        await __calls.start('video', { id: 'chat-1', accepted_count: 2 });
    });
    await expect.poll(() => reports.length).toBe(1);
    expect(reports[0].event).toBe('call.start_failed');
    expect(reports[0].context).toMatchObject({ stage: 'start_request', call_media_type: 'video', error_code: 'APIError', http_status: '409', underlying_error_code: 'api.call_conflict' });
    expect(reports[0].context).not.toHaveProperty('call_id');
    expect(JSON.stringify(reports[0])).not.toContain('already an active call');
});

test('an answer the server refuses reports call.accept_failed as an incoming call', async ({ page }) => {
    const reports = await captureCallFailures(page);
    await installCallHarness(page);
    await page.evaluate(async () => {
        __callAPI.acceptCall = async () => { throw Object.assign(new Error('gone'), { name: 'APIError', status: 410 }); };
        await __calls.open('incoming-1');
    });
    await page.locator('[data-call-accept]').click();
    await expect.poll(() => reports.length).toBe(1);
    expect(reports[0].event).toBe('call.accept_failed');
    expect(reports[0].context).toMatchObject({ stage: 'accept_request', call_direction: 'incoming', http_status: '410' });
});

test('a room that drops mid-call reports call.unexpected_disconnect with LiveKit\'s reason', async ({ page }) => {
    const reports = await captureCallFailures(page);
    await installCallHarness(page);
    await useRealCallId(page);
    await page.evaluate(async () => {
        const loader = window.__VALID_LIVEKIT_LOADER__;
        window.__VALID_LIVEKIT_LOADER__ = async () => ({ ...(await loader()), DisconnectReason: { 2: 'DUPLICATE_IDENTITY', DUPLICATE_IDENTITY: 2 } });
        await __calls.start('audio', { id: 'chat-1', accepted_count: 2 });
        __fakeRoom.state = 'disconnected';
        __fakeRoom.handlers.get('disconnected')(2);
    });
    // Displaced by the same account on another device: leaves quietly.
    await expect(page.locator('[data-call-status]')).toHaveText('Answered on another device');
    expect(await page.evaluate(() => __callLog.some(([name]) => ['end', 'leave'].includes(name)))).toBe(false);
    await expect.poll(() => reports.length).toBe(1);
    expect(reports[0].event).toBe('call.unexpected_disconnect');
    expect(reports[0].context).toMatchObject({
        stage: 'room_disconnected', call_end_reason: 'duplicate_identity', call_id: REAL_CALL_ID,
        livekit_connection_state: 'disconnected',
    });
    expect(reports[0].context.call_connected_seconds).toMatch(/^[0-9]+$/);
});

test('hanging up, a declined call and a failed microphone check report no call failure', async ({ page }) => {
    const reports = await captureCallFailures(page);
    await installCallHarness(page);
    await useRealCallId(page);
    await page.evaluate(() => __calls.start('audio', { id: 'chat-1', accepted_count: 2 }));
    await page.locator('[data-call-hangup]').click();
    await expect(page.locator('.call-overlay')).not.toBeVisible();
    await page.evaluate(async id => {
        await __calls.start('audio', { id: 'chat-1', accepted_count: 2 });
        __callAPI.getCall = async () => ({ id, state: 'declined' });
        await __calls.handleRealtimeEvent({ type: 'call_ended', call_id: id });
    }, REAL_CALL_ID);
    await expect(page.locator('[data-call-status]')).toHaveText('Call declined');
    await page.locator('[data-call-dismiss]').click();
    await page.evaluate(async () => {
        navigator.mediaDevices.getUserMedia = async () => { throw new DOMException('Permission denied', 'NotAllowedError'); };
        await __calls.start('audio', { id: 'chat-2', accepted_count: 2 });
    });
    await page.waitForTimeout(300);
    expect(reports).toEqual([]);
});

test('closing the page during a call reports page_closed', async ({ page }) => {
    const reports = await captureCallFailures(page);
    await installCallHarness(page);
    await useRealCallId(page);
    await page.evaluate(async () => {
        await __calls.start('audio', { id: 'chat-1', accepted_count: 2 });
        window.dispatchEvent(new Event('pagehide'));
    });
    await expect.poll(() => reports.map(report => [report.event, report.context.stage])).toEqual([['call.unexpected_disconnect', 'page_closed']]);
});

// In-call audio checks (audio-health.js): a silent mic or blocked sound shows
// a warning, and every connected call sends call.quality_summary at the end.
async function captureCallReports(page, { rejectWebKeys = false } = {}) {
    const reports = [];
    await page.route('**/api/v1/client-logs', async route => {
        const body = route.request().postDataJSON();
        reports.push(body);
        const rejected = rejectWebKeys && body?.event === 'call.quality_summary' && 'cq_mic_on_s' in body.context;
        await route.fulfill({ status: rejected ? 422 : 201, contentType: 'application/json', body: '{}' });
    });
    return reports;
}

// A published microphone whose capture level is zero until it restarts.
// held: restarts that still get a silent mic (another app holds it).
async function installFakeMicrophone(page, { silent, held = 0 }) {
    await page.evaluate(({ silent, held }) => {
        Object.assign(window, { __micEnergy: 0, __micDuration: 0, __micSilent: silent, __micHeld: held });
        const track = {
            kind: 'audio', sid: 'TR_MIC', mediaStreamTrack: { muted: false, readyState: 'live' },
            attach() { const element = document.createElement('audio'); element.play = async () => {}; return element; },
            detach() {},
            async getRTCStatsReport() {
                __micDuration += 2;
                if (!__micSilent) __micEnergy += 0.01;
                return new Map([['S', { id: 'S', type: 'media-source', kind: 'audio', totalAudioEnergy: __micEnergy, totalSamplesDuration: __micDuration }]]);
            },
            async restartTrack() { __callLog.push(['restartMic']); if (__micHeld-- <= 0) { __micSilent = false; track.mediaStreamTrack.readyState = 'live'; } },
        };
        __fakeRoom.localParticipant.trackPublications.set('mic', { kind: 'audio', source: 'microphone', track, isMuted: false });
    }, { silent, held });
}

test('a silent microphone warns, restarts, and the call reports its audio', async ({ page }) => {
    const reports = await captureCallReports(page);
    await installCallHarness(page); await page.clock.install();
    await page.evaluate(() => __calls.start('audio', { id: 'chat-1', accepted_count: 2 }));
    // Another app holds the mic: the automatic restart does not help.
    await installFakeMicrophone(page, { silent: true, held: 1 });
    const warning = page.locator('[data-call-audio-warning]');
    await page.clock.runFor(10000);
    await expect(warning).toBeHidden();
    expect(await page.evaluate(() => __callLog.filter(([name]) => name === 'restartMic'))).toHaveLength(1);
    await page.clock.runFor(8000);
    await expect(warning).toBeHidden();
    await page.clock.runFor(2000);
    await expect(warning).toBeVisible();
    await expect(warning).toContainText('Your mic isn’t picking up any sound.');
    await expect(page.locator('[data-call-enable-sound]')).toBeHidden();
    await page.screenshot({ path: test.info().outputPath('mic-silent.png') });
    // Muting hides it; unmuting brings back what the mic still does.
    await page.locator('[data-call-audio]').click();
    await expect(warning).toBeHidden();
    await page.locator('[data-call-audio]').click();
    await expect(warning).toBeVisible();
    await page.getByRole('button', { name: 'Restart mic' }).click();
    await expect(warning).toBeHidden();
    expect(await page.evaluate(() => __callLog.filter(([name]) => name === 'restartMic'))).toHaveLength(2);
    await page.clock.runFor(10000);
    await expect(warning).toBeHidden();
    await page.locator('[data-call-hangup]').click();
    await expect.poll(() => reports.filter(report => report.event === 'call.quality_summary').length).toBe(1);
    const summary = reports.find(report => report.event === 'call.quality_summary');
    expect(summary.severity).toBe('warning');
    expect(summary.context).toMatchObject({
        flow: 'voice_video_call', stage: 'quality_summary', distribution_channel: 'web_pwa',
        call_direction: 'outgoing', call_media_type: 'audio', call_participant_count: '1',
        cq_mic_warnings: '2', cq_sound_warnings: '0', cq_playback_blocked_s: '0', cq_audio_route: 'unknown',
    });
    expect(Number(summary.context.cq_mic_silent_s)).toBeGreaterThanOrEqual(8);
    expect(Number(summary.context.cq_mic_on_s)).toBeGreaterThan(Number(summary.context.cq_mic_silent_s));
    expect(summary.context.client_instance_id).toMatch(/^[a-f0-9]{64}$/);
    for (const value of Object.values(summary.context)) expect(value).toEqual(expect.any(String));
    expect(JSON.stringify(summary)).not.toContain('chat-1');
});

test('blocked call sound explains itself and one tap turns it on', async ({ page }) => {
    const reports = await captureCallReports(page);
    await installCallHarness(page); await installToneProbe(page);
    await page.evaluate(async () => {
        await __calls.start('audio', { id: 'chat-1', accepted_count: 2 });
        // Autoplay stays refused until the person taps.
        window.__playBlocked = true;
        const track = new __FakeTrack('audio');
        track.attach = () => {
            const element = document.createElement('audio');
            element.play = async () => { if (window.__playBlocked) throw new DOMException('Tap required', 'NotAllowedError'); };
            return element;
        };
        __fakeRoom.remoteParticipants.set('peer', { name: 'Peer', trackPublications: new Map([['a', { kind: 'audio', track }]]) });
        __fakeRoom.handlers.get('trackSubscribed')();
    });
    const warning = page.locator('[data-call-audio-warning]');
    await expect(warning).toBeVisible();
    await expect(warning).toContainText('Your browser is blocking call sound.');
    await expect(page.locator('[data-call-restart-mic]')).toBeHidden();
    await page.screenshot({ path: test.info().outputPath('sound-blocked.png') });
    await page.evaluate(() => { window.__playBlocked = false; });
    await page.getByRole('button', { name: 'Tap to enable sound' }).click();
    await expect(warning).toBeHidden();
    await page.locator('[data-call-hangup]').click();
    await expect.poll(() => reports.find(report => report.event === 'call.quality_summary')?.context.cq_sound_warnings).toBe('1');
});

test('a server without the web audio fields still gets the shared summary', async ({ page }) => {
    const reports = await captureCallReports(page, { rejectWebKeys: true });
    await installCallHarness(page);
    await page.evaluate(() => __calls.start('audio', { id: 'chat-1', accepted_count: 2 }));
    await page.locator('[data-call-hangup]').click();
    await expect.poll(() => reports.filter(report => report.event === 'call.quality_summary').length).toBe(2);
    const [first, second] = reports.filter(report => report.event === 'call.quality_summary');
    expect(first.context.cq_mic_on_s).toBe('0');
    expect(Object.keys(second.context).filter(key => key.startsWith('cq_')).sort()).toEqual([
        'cq_audio_route', 'cq_camera_pauses', 'cq_candidate', 'cq_lost_s', 'cq_poor_s',
        'cq_reconnect_s', 'cq_reconnects', 'cq_remote_poor_s', 'cq_samples', 'cq_transport',
    ]);
    expect(second.id).not.toBe(first.id);
});

test('a call that never connects sends no summary', async ({ page }) => {
    const reports = await captureCallReports(page);
    await installCallHarness(page);
    await page.evaluate(() => { window.__delayConnect = true; window.__pendingStart = __calls.start('audio', { id: 'chat-1', accepted_count: 2 }); });
    await expect.poll(() => page.evaluate(() => typeof window.__resolveConnect)).toBe('function');
    await page.locator('[data-call-hangup]').click();
    await page.evaluate(async () => { __resolveConnect(); await __pendingStart; });
    await page.waitForTimeout(300);
    expect(reports.filter(report => report.event === 'call.quality_summary')).toHaveLength(0);
});

// Call deadlines are on the server's clock. These shift the browser's clock
// against the "server" (page.clock fakes Date, timers and performance.now
// together) and feed the estimate the way an API round trip would.
async function measureClock(page, deviceAheadMs) {
    await page.evaluate(async (ahead) => {
        const serverClock = await __appServerClock();
        serverClock.reset();
        const receivedAt = performance.now();
        serverClock.record({ serverTime: Date.now() - ahead - 40, sentAt: receivedAt - 80, receivedAt });
        window.__serverNow = () => Date.now() + serverClock.correction();
    }, deviceAheadMs);
}

async function ringIncoming(page, { deviceAheadMs = 0, ringMs = 45_000, hangRefresh = false } = {}) {
    await page.evaluate(({ ahead, ringMs, hangRefresh }) => {
        const server = Date.now() - ahead;
        const call = { id: 'incoming-1', chat_id: 'chat-1', initiated_by_user_id: 'user-2', media_type: 'audio', state: 'ringing',
            caller_name: 'Maya', viewer_invitation_state: 'invited',
            created_at: new Date(server).toISOString(), ringing_expires_at: new Date(server + ringMs).toISOString() };
        let reads = 0;
        __callAPI.getCall = async () => { __callLog.push(['get', call.id]); if (hangRefresh && reads++ > 0) return new Promise(() => {}); return structuredClone(call); };
    }, { ahead: deviceAheadMs, ringMs, hangRefresh });
    await page.evaluate(() => __calls.handleRealtimeEvent({ type: 'call_started', call_id: 'incoming-1', actor_user_id: 'user-2' }));
    await expect(page.locator('.call-overlay')).toHaveClass(/is-ringing/);
}

test('an incoming ring on a clock 47 s fast rings for the server\'s whole ring window', async ({ page }) => {
    await installCallHarness(page); await page.clock.install();
    await measureClock(page, 47_000);
    await ringIncoming(page, { deviceAheadMs: 47_000 });
    await page.clock.runFor(30_000);
    await expect(page.locator('.call-overlay')).toHaveClass(/is-ringing/);
    await expect(page.locator('[data-call-status]')).toHaveText('Incoming voice call');
    await expect(page.locator('[data-call-accept]')).toBeVisible();
    await page.clock.runFor(16_000);
    await expect(page.locator('.call-overlay')).not.toHaveClass(/is-ringing/);
});

test('a ringing call opened from a notification on a clock 47 s fast can still be answered', async ({ page }) => {
    await installCallHarness(page); await page.clock.install();
    await measureClock(page, 47_000);
    await page.evaluate(() => {
        const server = __serverNow();
        __callAPI.getCall = async () => ({ id: 'incoming-1', chat_id: 'chat-1', initiated_by_user_id: 'user-2', media_type: 'audio', state: 'ringing',
            caller_name: 'Maya', viewer_invitation_state: 'invited', created_at: new Date(server - 10_000).toISOString(),
            ringing_expires_at: new Date(server + 35_000).toISOString() });
    });
    await page.evaluate(() => __calls.open('incoming-1'));
    await page.clock.runFor(20_000);
    await expect(page.locator('[data-call-accept]')).toBeVisible();
    await expect(page.locator('[data-call-status]')).toHaveText('Incoming voice call');
    await page.locator('[data-call-accept]').click();
    await expect(page.locator('[data-call-active-actions]')).toBeVisible();
    await page.locator('[data-call-hangup]').click();
});

test('the caller on a clock 47 s fast hears ringback until the server deadline', async ({ page }) => {
    await installCallHarness(page); await installToneProbe(page); await page.clock.install();
    await measureClock(page, 47_000);
    await page.evaluate(async () => {
        const original = __callAPI.joinCall;
        __callAPI.joinCall = async (...args) => {
            const response = await original(...args);
            response.call.ringing_expires_at = new Date(__serverNow() + 45_000).toISOString();
            return response;
        };
        __callAPI.getCall = () => new Promise(() => {});
        await __calls.start('audio', { id: 'chat-1', accepted_count: 2 });
    });
    await page.clock.runFor(30_000);
    expect(await page.evaluate(() => __toneLog)).toEqual(['prepare', 'start']);
    await expect(page.locator('[data-call-status]')).toHaveText('Calling…');
    await page.clock.runFor(16_000);
    expect(await page.evaluate(() => __toneLog)).toEqual(['prepare', 'start', 'stop']);
    await page.locator('[data-call-hangup]').click();
});

test('on a correct clock the ring check runs at the server deadline as before, and the ring stops there even if the read hangs', async ({ page }) => {
    await installCallHarness(page); await page.clock.install();
    await measureClock(page, 0);
    await ringIncoming(page, { hangRefresh: true });
    await page.clock.runFor(44_000);
    await expect(page.locator('.call-overlay')).toHaveClass(/is-ringing/);
    await page.clock.runFor(2_000);
    await expect(page.locator('.call-overlay')).not.toHaveClass(/is-ringing/);
    await expect(page.locator('[data-call-status]')).toHaveText('Checking call status…');
});

test('before the clock is measured a ring never ends on the device clock, only at the hard bound', async ({ page }) => {
    await installCallHarness(page); await page.clock.install();
    await page.evaluate(async () => (await __appServerClock()).reset());
    // The device is 47 s fast and has no sample: by its own clock the call
    // expired two seconds ago, and every status read hangs (no network).
    await ringIncoming(page, { deviceAheadMs: 47_000, hangRefresh: true });
    await page.clock.runFor(30_000);
    await expect(page.locator('.call-overlay')).toHaveClass(/is-ringing/);
    await expect(page.locator('[data-call-status]')).toHaveText('Incoming voice call');
    // The ring window (45 s) after it began ringing here, at the latest.
    await page.clock.runFor(16_000);
    await expect(page.locator('.call-overlay')).not.toHaveClass(/is-ringing/);
});

test('API responses measure the clock; reads that could be cached do not', async ({ page }) => {
    await page.goto('/app/?demo=1');
    const serverNow = () => String((Date.now() - 47_000) / 1000);
    await page.route('**/api/v1/clock-probe', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: '{}', headers: { 'X-Server-Now': serverNow() } }));
    const offset = await page.evaluate(async () => {
        const [{ ValidAPI }, { serverClock }] = await Promise.all([import('/app/api.js'), import('/app/server-clock.js')]);
        serverClock.reset();
        const api = new ValidAPI();
        api.baseURL = `${location.origin}/api/v1`;
        await api.request('/clock-probe');
        return serverClock.offset();
    });
    expect(Math.abs(offset + 47_000)).toBeLessThan(1_500);
    const unmeasured = await page.evaluate(async () => {
        const { serverClock, measuringFetch } = await import('/app/server-clock.js');
        serverClock.reset();
        await measuringFetch(fetch)('/api/v1/clock-probe');
        return serverClock.measured();
    });
    expect(unmeasured).toBe(false);
});

// One account, two devices: the server's invitation state is per person, so a
// call answered on the iPhone reads as "accepted" here too. Joining it from the
// browser would take the room from the iPhone (same LiveKit identity) and its
// hang-up would end a 1:1 call for both people.
async function answeredOnIPhone(page) {
    await page.evaluate(() => {
        __callAPI.getCall = async (_user, callId) => { __callLog.push(['get', callId]); return { id: callId, chat_id: 'chat-1', initiated_by_user_id: 'user-2', media_type: 'audio', state: 'active', caller_name: 'Maya', viewer_invitation_state: 'accepted' }; };
    });
}
const joinedOrAccepted = (page) => page.evaluate(() => __callLog.filter(([name]) => ['accept', 'join', 'connect', 'end', 'leave'].includes(name)).map(([name]) => name));

for (const answer of [false, true]) {
    test(`a leftover call notification ${answer ? 'Answer' : 'tap'} for a call answered on another device never joins`, async ({ page }) => {
        await installCallHarness(page);
        await answeredOnIPhone(page);
        await page.evaluate((answer) => __calls.open('incoming-1', { answer }), answer);
        await expect(page.locator('[data-call-status]')).toHaveText('Answered on another device');
        await expect(page.locator('[data-call-dismiss]')).toBeVisible();
        expect(await joinedOrAccepted(page)).toEqual([]);
    });
}

test('a realtime call_started for a call already answered on another device does not ring', async ({ page }) => {
    await installCallHarness(page);
    await answeredOnIPhone(page);
    await page.evaluate(() => __calls.handleRealtimeEvent({ type: 'call_started', call_id: 'incoming-1', actor_user_id: 'user-2' }));
    await expect(page.locator('.call-overlay')).not.toBeVisible();
    expect(await joinedOrAccepted(page)).toEqual([]);
});

test('Accept on a ringer the iPhone already answered shows that and never joins', async ({ page }) => {
    await installCallHarness(page);
    await page.evaluate(() => __calls.handleRealtimeEvent({ type: 'call_started', call_id: 'incoming-1', actor_user_id: 'user-2' }));
    await expect(page.locator('.call-overlay')).toHaveClass(/is-ringing/);
    await answeredOnIPhone(page);
    await page.locator('[data-call-accept]').click();
    await expect(page.locator('[data-call-status]')).toHaveText('Answered on another device');
    expect(await joinedOrAccepted(page)).toEqual([]);
});

test('a call answered in this tab rejoins after a reload of the tab', async ({ page }) => {
    await installCallHarness(page);
    await page.evaluate(() => __calls.open('incoming-1', { answer: true }));
    await expect(page.locator('[data-call-active-actions]')).toBeVisible();
    expect(await page.evaluate(() => JSON.parse(sessionStorage.getItem('valid:calls-joined-here')))).toEqual(['incoming-1']);
    // The same tab loads again (sessionStorage survives); the call is still on.
    await installCallHarness(page);
    await answeredOnIPhone(page);
    await page.evaluate(() => __calls.open('incoming-1'));
    await expect(page.locator('[data-call-active-actions]')).toBeVisible();
    expect(await joinedOrAccepted(page)).toEqual(['join', 'connect']);
    await page.locator('[data-call-hangup]').click();
});

test('this tab displaced by the same account on another device leaves quietly and will not rejoin', async ({ page }) => {
    await installCallHarness(page);
    await page.evaluate(() => __calls.open('incoming-1', { answer: true }));
    await expect(page.locator('[data-call-active-actions]')).toBeVisible();
    await page.evaluate(() => { __callLog.length = 0; __fakeRoom.handlers.get('disconnected')(2); });
    await expect(page.locator('[data-call-status]')).toHaveText('Answered on another device');
    await answeredOnIPhone(page);
    await page.evaluate(() => __calls.open('incoming-1'));
    expect(await joinedOrAccepted(page)).toEqual([]);
});

// Timers on a correct clock and on small offsets keep today's timing.
async function ringUntilServerMisses(page, { ringMs = 45_000 } = {}) {
    await page.evaluate((ringMs) => {
        const server = () => window.__serverNow ? __serverNow() : Date.now();
        const started = server();
        const call = (state) => ({ id: 'incoming-1', chat_id: 'chat-1', initiated_by_user_id: 'user-2', media_type: 'audio', state,
            caller_name: 'Maya', viewer_invitation_state: state === 'missed' ? 'missed' : 'invited',
            created_at: new Date(started).toISOString(), ringing_expires_at: new Date(started + ringMs).toISOString() });
        __callAPI.getCall = async () => { __callLog.push(['get', server() - started]); return call(server() >= started + ringMs ? 'missed' : 'ringing'); };
    }, ringMs);
    await page.evaluate(() => __calls.handleRealtimeEvent({ type: 'call_started', call_id: 'incoming-1', actor_user_id: 'user-2' }));
    await expect(page.locator('.call-overlay')).toHaveClass(/is-ringing/);
}

test('a correct clock with no sample gets the server\'s answer at the deadline, as before', async ({ page }) => {
    await installCallHarness(page); await page.clock.install();
    await page.evaluate(async () => (await __appServerClock()).reset());
    await ringUntilServerMisses(page);
    await page.clock.runFor(44_500);
    await expect(page.locator('.call-overlay')).toHaveClass(/is-ringing/);
    await page.clock.runFor(1_000);
    await expect(page.locator('[data-call-status]')).toHaveText('No answer');
    // Read at the device-clock deadline (+250 ms), not 15–20 s later.
    const reads = await page.evaluate(() => __callLog.filter(([name]) => name === 'get').map(([, at]) => at));
    expect(reads.at(-1)).toBeGreaterThanOrEqual(45_000);
    expect(reads.at(-1)).toBeLessThan(45_500);
});

for (const ahead of [0, 3_000, -4_000]) {
    test(`a measured offset of ${ahead} ms keeps the ring and ringback timing of a correct clock`, async ({ page }) => {
        await installCallHarness(page); await installToneProbe(page); await page.clock.install();
        await measureClock(page, ahead);
        expect(await page.evaluate(async () => (await __appServerClock()).correction())).toBe(0);
        await ringUntilServerMisses(page);
        await page.clock.runFor(44_500);
        await expect(page.locator('.call-overlay')).toHaveClass(/is-ringing/);
        await page.clock.runFor(1_000);
        await expect(page.locator('[data-call-status]')).toHaveText('No answer');
        // Read at the deadline on the device clock (+250 ms): the small offset is not applied.
        const reads = await page.evaluate(() => __callLog.filter(([name]) => name === 'get').map(([, at]) => at));
        expect(reads.at(-1)).toBeGreaterThanOrEqual(45_000);
        expect(reads.at(-1)).toBeLessThan(45_500);
        await page.locator('[data-call-dismiss]').click();
        // Outgoing: ringback stops at the deadline as on a correct clock.
        await page.evaluate(async () => {
            const original = __callAPI.joinCall;
            __callAPI.joinCall = async (...args) => { const r = await original(...args); r.call.ringing_expires_at = new Date(Date.now() + 45_000).toISOString(); return r; };
            __callAPI.getCall = () => new Promise(() => {});
            __toneLog.length = 0;
            await __calls.start('audio', { id: 'chat-1', accepted_count: 2 });
        });
        await page.clock.runFor(45_000);
        expect(await page.evaluate(() => __toneLog)).toEqual(['prepare', 'start']);
        await page.clock.runFor(500);
        expect(await page.evaluate(() => __toneLog)).toEqual(['prepare', 'start', 'stop']);
        await page.locator('[data-call-hangup]').click();
    });
}

for (const failure of ['fails', 'never answers']) {
    test(`a status read that ${failure} at the deadline is retried, then the silent ringer closes`, async ({ page }) => {
        await installCallHarness(page); await page.clock.install();
        await page.evaluate(async () => (await __appServerClock()).reset());
        await ringIncoming(page, { deviceAheadMs: 47_000 });
        await page.evaluate((failure) => {
            const read = __callAPI.getCall;
            let reads = 0;
            __callAPI.getCall = async (...args) => {
                if (reads++ === 0) return read(...args);
                __callLog.push(['failedGet']);
                if (failure === 'fails') throw Object.assign(new Error('offline'), { status: 0 });
                return new Promise(() => {});
            };
        }, failure);
        // The hard bound (45 s from the ring): silenced, the ringer still up.
        await page.clock.runFor(46_000);
        await expect(page.locator('.call-overlay')).not.toHaveClass(/is-ringing/);
        await expect(page.locator('[data-call-accept]')).toBeVisible();
        // Retried every 15 s; after four reads past the bound it closes.
        await page.clock.runFor(60_000);
        await expect(page.locator('.call-overlay')).not.toBeVisible();
        expect(await page.evaluate(() => __callLog.filter(([name]) => name === 'failedGet').length)).toBeGreaterThanOrEqual(4);
    });
}

// Catching up on a ring the page missed (realtime is closed while hidden).
async function signInWithLiveCall(page, { viewerState = 'invited', search = 'demo=1&signin=1&calls=1&tab=feed', clock = false } = {}) {
    await installCallHarness(page, { chatUI: true });
    if (clock) await page.clock.install();
    await page.evaluate(async (viewerState) => {
        const { DemoAPI } = await import('/app/demo-api.js');
        Object.assign(DemoAPI.prototype, __callAPI);
        const expires = new Date(Date.now() + 40_000).toISOString();
        window.__liveChats = [{ id: 'chat-1', display_name: 'Maya', active_call_id: 'live-1', active_call_media_type: 'audio', active_call_expires_at: expires }];
        window.__chatReads = 0;
        DemoAPI.prototype.getChats = async function () { __chatReads++; return { items: window.__liveChats }; };
        DemoAPI.prototype.getCall = async (_user, callId) => { __callLog.push(['get', callId]); return { id: callId, chat_id: 'chat-1', initiated_by_user_id: 'user-2', media_type: 'audio', state: viewerState === 'accepted' ? 'active' : 'ringing', caller_name: 'Maya', viewer_invitation_state: viewerState, created_at: new Date().toISOString(), ringing_expires_at: expires }; };
    }, viewerState);
    await page.evaluate((query) => history.replaceState(null, '', `/app/?${query}`), search);
    await page.getByRole('button', { name: /^sign in$/i }).click();
    await expect(page.locator('body.authenticated')).toBeVisible();
}

test('opening the app rings for a call still ringing for this person', async ({ page }) => {
    await signInWithLiveCall(page);
    await expect(page.locator('.call-overlay[open] [data-call-accept]')).toBeVisible();
    await expect(page.locator('.call-overlay[open] [data-call-status]')).toHaveText('Incoming voice call');
    expect(await page.evaluate(() => __callLog.some(([name]) => ['accept', 'join'].includes(name)))).toBe(false);
});

test('opening the app does not ring for a call answered on another device', async ({ page }) => {
    await signInWithLiveCall(page, { viewerState: 'accepted' });
    await expect.poll(() => page.evaluate(() => __callLog.some(([name, id]) => name === 'get' && id === 'live-1'))).toBe(true);
    await expect(page.locator('.call-overlay[open]')).toHaveCount(0);
    expect(await page.evaluate(() => __callLog.some(([name]) => ['accept', 'join', 'connect'].includes(name)))).toBe(false);
});

test('returning to a hidden page rings for a call that started meanwhile, at most every 30 s', async ({ page }) => {
    await signInWithLiveCall(page, { clock: true });
    await expect(page.locator('.call-overlay[open] [data-call-accept]')).toBeVisible();
    await page.locator('.call-overlay[open] [data-call-decline]').click();
    await expect(page.locator('.call-overlay[open]')).toHaveCount(0);
    const setHidden = (hidden) => page.evaluate((hidden) => {
        Object.defineProperty(document, 'hidden', { configurable: true, get: () => hidden });
        Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => hidden ? 'hidden' : 'visible' });
        document.dispatchEvent(new Event('visibilitychange'));
    }, hidden);
    const reads = () => page.evaluate(() => __chatReads);
    const before = await reads();
    // A short switch away (under 2 s) reads nothing.
    await setHidden(true); await page.clock.runFor(1_000); await setHidden(false);
    expect(await reads()).toBe(before);
    // Within 30 s of the last catch-up: nothing either.
    await setHidden(true); await page.clock.runFor(5_000); await setHidden(false);
    expect(await reads()).toBe(before);
    // Later, a new call rings on return.
    await page.evaluate(() => { window.__liveChats = [{ ...window.__liveChats[0], active_call_id: 'live-2', active_call_expires_at: new Date(Date.now() + 40_000).toISOString() }]; });
    await setHidden(true); await page.clock.runFor(30_000); await setHidden(false);
    await expect.poll(reads).toBe(before + 1);
    await expect(page.locator('.call-overlay[open] [data-call-accept]')).toBeVisible();
    expect(await page.evaluate(() => __callLog.some(([name, id]) => name === 'get' && id === 'live-2'))).toBe(true);
});

test('a live call past its server deadline is not read on return', async ({ page }) => {
    await signInWithLiveCall(page, { clock: true });
    await page.locator('.call-overlay[open] [data-call-decline]').click();
    await measureClock(page, 0);
    await page.evaluate(() => { __callLog.length = 0; window.__liveChats = [{ ...window.__liveChats[0], active_call_id: 'old-1', active_call_expires_at: new Date(Date.now() - 1_000).toISOString() }]; });
    await page.evaluate(() => { Object.defineProperty(document, 'hidden', { configurable: true, get: () => true }); document.dispatchEvent(new Event('visibilitychange')); });
    await page.clock.runFor(31_000);
    await page.evaluate(() => { Object.defineProperty(document, 'hidden', { configurable: true, get: () => false }); document.dispatchEvent(new Event('visibilitychange')); });
    await expect.poll(() => page.evaluate(() => __chatReads)).toBeGreaterThan(1);
    expect(await page.evaluate(() => __callLog.some(([name, id]) => name === 'get' && id === 'old-1'))).toBe(false);
});

test('a ring starts loading the call SDK before Accept', async ({ page }) => {
    await installCallHarness(page);
    await page.evaluate(() => {
        const loader = window.__VALID_LIVEKIT_LOADER__;
        window.__VALID_LIVEKIT_LOADER__ = () => { __callLog.push(['loadLiveKit']); return loader(); };
    });
    await page.evaluate(() => __calls.handleRealtimeEvent({ type: 'call_started', call_id: 'incoming-1', actor_user_id: 'user-2' }));
    await expect(page.locator('.call-overlay')).toHaveClass(/is-ringing/);
    await expect.poll(() => page.evaluate(() => __callLog.filter(([name]) => name === 'loadLiveKit').length)).toBe(1);
    await page.locator('[data-call-accept]').click();
    await expect(page.locator('[data-call-active-actions]')).toBeVisible();
    expect(await page.evaluate(() => __callLog.filter(([name]) => name === 'loadLiveKit').length)).toBe(1);
    await page.locator('[data-call-hangup]').click();
});

test('past the hard bound with no clock sample, a call the server still rings is read at most every 5 s', async ({ page }) => {
    await installCallHarness(page); await page.clock.install();
    await page.evaluate(async () => (await __appServerClock()).reset());
    await ringIncoming(page, { deviceAheadMs: 47_000 });
    await page.evaluate(() => {
        const read = __callAPI.getCall;
        window.__readTimes = [];
        __callAPI.getCall = async (...args) => { __readTimes.push(performance.now()); return read(...args); };
    });
    await page.clock.runFor(46_000); // past the 45 s bound
    await page.clock.runFor(30_000);
    const times = await page.evaluate(() => __readTimes);
    const afterBound = times.filter((at, index) => index > 0 && at >= times[0] + 40_000);
    expect(afterBound.length).toBeGreaterThanOrEqual(2);
    for (let index = 1; index < times.length; index++) expect(times[index] - times[index - 1]).toBeGreaterThanOrEqual(4_900);
});

for (const [how, leave] of [
    ['closing the tab', (page) => page.evaluate(() => window.dispatchEvent(new PageTransitionEvent('pagehide')))],
    ['signing out', (page) => page.evaluate(() => __calls.beforeSessionEnd())],
]) {
    test(`${how} while a call rings here declines it and never ends it`, async ({ page }) => {
        await installCallHarness(page);
        await page.evaluate(() => {
            const decline = __callAPI.declineCall;
            __callAPI.declineCall = async (user, callId, options) => { __callLog.push(['declineOptions', options?.keepalive === true]); return decline(user, callId); };
        });
        await page.evaluate(() => __calls.handleRealtimeEvent({ type: 'call_started', call_id: 'incoming-1', actor_user_id: 'user-2' }));
        await expect(page.locator('.call-overlay')).toHaveClass(/is-ringing/);
        await leave(page);
        await expect.poll(() => page.evaluate(() => __callLog.some(([name]) => name === 'decline'))).toBe(true);
        const names = await page.evaluate(() => __callLog.map(([name]) => name));
        expect(names).not.toContain('end');
        expect(names).not.toContain('leave');
        if (how === 'closing the tab') expect(await page.evaluate(() => __callLog.find(([name]) => name === 'declineOptions')[1])).toBe(true);
    });
}

test('a caller closing the tab while the call still rings cancels it', async ({ page }) => {
    await installCallHarness(page);
    await page.evaluate(() => __calls.start('audio', { id: 'chat-1', accepted_count: 2 }));
    await expect(page.locator('[data-call-status]')).toHaveText('Calling…');
    await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent('pagehide')));
    await expect.poll(() => page.evaluate(() => __callLog.some(([name]) => name === 'end'))).toBe(true);
    expect(await page.evaluate(() => __callLog.some(([name]) => name === 'decline'))).toBe(false);
});

for (const group of [true, false]) {
    test(`after a decline, the route's later open of the same ${group ? 'group' : '1:1'} call stays quiet`, async ({ page }) => {
        await installCallHarness(page);
        await page.evaluate(() => __calls.open('incoming-1'));
        await expect(page.locator('.call-overlay')).toHaveClass(/is-ringing/);
        await page.locator('[data-call-decline]').click();
        await expect(page.locator('.call-overlay')).not.toBeVisible();
        await page.evaluate((group) => {
            __callAPI.getCall = async (_user, callId) => { __callLog.push(['get', callId]); return { id: callId, chat_id: 'chat-1', initiated_by_user_id: 'user-2', media_type: 'audio', caller_name: 'Maya',
                state: group ? 'ringing' : 'declined', viewer_invitation_state: 'declined' }; };
        }, group);
        await page.evaluate(() => __calls.open('incoming-1'));
        await expect(page.locator('.call-overlay')).not.toBeVisible();
        expect(await page.evaluate(() => __callLog.filter(([name]) => name === 'toast').length)).toBe(0);
    });
}

test('a declined invitation in a group call that still rings does not ring when opened by a new page', async ({ page }) => {
    await installCallHarness(page);
    await page.evaluate(() => {
        __callAPI.getCall = async (_user, callId) => ({ id: callId, chat_id: 'chat-1', initiated_by_user_id: 'user-2', media_type: 'audio', caller_name: 'Maya', state: 'ringing', viewer_invitation_state: 'declined' });
    });
    await page.evaluate(() => __calls.open('incoming-1'));
    await expect(page.locator('.call-overlay')).not.toBeVisible();
    expect(await page.evaluate(() => __callLog.some(([name]) => ['accept', 'join'].includes(name)))).toBe(false);
});

// Call sound: the remote voice must start from the person's own tap.
async function addRemoteAudio(page, { refuse = false } = {}) {
    await page.evaluate((refuse) => {
        window.__playRefused = refuse;
        const track = new __FakeTrack('audio');
        track.attach = (element) => {
            __callLog.push(['attachAudio', element ? element.dataset.callAudioUnlock : null]);
            const audio = element || document.createElement('audio');
            audio.play = async () => { __callLog.push(['playRemote']); if (window.__playRefused) throw new DOMException('Tap required', 'NotAllowedError'); };
            return audio;
        };
        __fakeRoom.remoteParticipants.set('peer', { name: 'Peer', trackPublications: new Map([['a', { kind: 'audio', track }]]) });
        __fakeRoom.handlers.get('trackSubscribed')();
    }, refuse);
}
const withPlaybackEvent = (page) => page.evaluate(() => {
    const loader = window.__VALID_LIVEKIT_LOADER__;
    window.__VALID_LIVEKIT_LOADER__ = async () => { const module = await loader(); return { ...module, RoomEvent: { ...module.RoomEvent, AudioPlaybackStatusChanged: 'audioPlaybackChanged' } }; };
});

test('the Accept tap readies the element that plays the other person\'s voice', async ({ page }) => {
    await installCallHarness(page);
    await page.evaluate(() => __calls.handleRealtimeEvent({ type: 'call_started', call_id: 'incoming-1', actor_user_id: 'user-2' }));
    await page.locator('[data-call-accept]').click();
    await expect(page.locator('[data-call-active-actions]')).toBeVisible();
    await addRemoteAudio(page);
    // LiveKit attaches the voice to an element already played inside the tap.
    expect(await page.evaluate(() => __callLog.find(([name]) => name === 'attachAudio')[1])).toBe('ready');
    await expect(page.locator('[data-call-audio-warning]')).toBeHidden();
    await page.locator('[data-call-hangup]').click();
});

test('the Call tap readies the voice element too', async ({ page }) => {
    await installCallHarness(page);
    await page.evaluate(() => __calls.start('audio', { id: 'chat-1', accepted_count: 2 }));
    await expect(page.locator('[data-call-status]')).toHaveText('Calling…');
    await addRemoteAudio(page);
    expect(await page.evaluate(() => __callLog.find(([name]) => name === 'attachAudio')[1])).toBe('ready');
    await page.locator('[data-call-hangup]').click();
});

test('LiveKit reporting a suspended audio context is not "sound blocked" while the voice plays', async ({ page }) => {
    const reports = await captureCallReports(page);
    await installCallHarness(page); await withPlaybackEvent(page);
    await page.evaluate(() => __calls.start('audio', { id: 'chat-1', accepted_count: 2 }));
    await addRemoteAudio(page);
    await page.evaluate(() => { __fakeRoom.canPlaybackAudio = false; __fakeRoom.handlers.get('audioPlaybackChanged')(false); });
    await expect.poll(() => page.evaluate(() => __callLog.filter(([name]) => name === 'playRemote').length)).toBeGreaterThanOrEqual(2);
    await expect(page.locator('[data-call-audio-warning]')).toBeHidden();
    await page.locator('[data-call-hangup]').click();
    await expect.poll(() => reports.find(report => report.event === 'call.quality_summary')?.context.cq_playback_blocked_s).toBe('0');
});

test('a call answered from a notification with sound refused starts it on the first tap anywhere', async ({ page }) => {
    await installCallHarness(page); await withPlaybackEvent(page); await page.clock.install();
    const reports = await captureCallReports(page);
    // No tap at all: the Answer action opened the page and joined.
    await page.evaluate(() => __calls.open('incoming-1', { answer: true }));
    await expect(page.locator('[data-call-active-actions]')).toBeVisible();
    await addRemoteAudio(page, { refuse: true });
    const warning = page.locator('[data-call-audio-warning]');
    await expect(warning).toContainText('Your browser is blocking call sound.');
    await expect(page.getByRole('button', { name: 'Tap to enable sound' })).toBeVisible();
    await page.clock.runFor(6_000);
    // The person taps somewhere else on the page.
    await page.evaluate(() => { window.__playRefused = false; __callLog.length = 0; });
    await page.locator('[data-call-title]').click();
    await expect(warning).toBeHidden();
    expect(await page.evaluate(() => __callLog.map(([name]) => name))).toEqual(expect.arrayContaining(['startAudio', 'playRemote']));
    await page.locator('[data-call-hangup]').click();
    await expect.poll(() => reports.find(report => report.event === 'call.quality_summary')?.context.cq_playback_blocked_s).toBeDefined();
    expect(Number(reports.find(report => report.event === 'call.quality_summary').context.cq_playback_blocked_s)).toBeGreaterThanOrEqual(4);
});

test('a microphone capture that ends on screen is restarted without asking', async ({ page }) => {
    await installCallHarness(page); await page.clock.install();
    await page.evaluate(() => __calls.start('audio', { id: 'chat-1', accepted_count: 2 }));
    await installFakeMicrophone(page, { silent: false });
    await page.clock.runFor(4_000);
    await page.evaluate(() => { __fakeRoom.localParticipant.trackPublications.get('mic').track.mediaStreamTrack.readyState = 'ended'; });
    // One sample for LiveKit to bring it back itself, then the page restarts it.
    await page.clock.runFor(2_500);
    expect(await page.evaluate(() => __callLog.filter(([name]) => name === 'restartMic').length)).toBe(0);
    await page.clock.runFor(2_000);
    expect(await page.evaluate(() => __callLog.filter(([name]) => name === 'restartMic').length)).toBe(1);
    await page.clock.runFor(20_000);
    await expect(page.locator('[data-call-audio-warning]')).toBeHidden();
    expect(await page.evaluate(() => __callLog.filter(([name]) => name === 'restartMic').length)).toBe(1);
    await page.locator('[data-call-hangup]').click();
});

test('a silent microphone that one restart fixes never shows the warning', async ({ page }) => {
    await installCallHarness(page); await page.clock.install();
    await page.evaluate(() => __calls.start('audio', { id: 'chat-1', accepted_count: 2 }));
    await installFakeMicrophone(page, { silent: true });
    await page.clock.runFor(30_000);
    await expect(page.locator('[data-call-audio-warning]')).toBeHidden();
    expect(await page.evaluate(() => __callLog.filter(([name]) => name === 'restartMic').length)).toBe(1);
    await page.locator('[data-call-hangup]').click();
});

const restarts = (page) => page.evaluate(() => __callLog.filter(([name]) => name === 'restartMic').length);
const endMic = (page) => page.evaluate(() => { __fakeRoom.localParticipant.trackPublications.get('mic').track.mediaStreamTrack.readyState = 'ended'; });

test('an ended mic LiveKit brings back by itself is not restarted again', async ({ page }) => {
    await installCallHarness(page); await page.clock.install();
    await page.evaluate(() => __calls.start('audio', { id: 'chat-1', accepted_count: 2 }));
    await installFakeMicrophone(page, { silent: false });
    await page.clock.runFor(4_000);
    await endMic(page);
    await page.clock.runFor(1_000);
    // LiveKit's handleTrackEnded: a new live capture on the same track.
    await page.evaluate(() => { __fakeRoom.localParticipant.trackPublications.get('mic').track.mediaStreamTrack = { muted: false, readyState: 'live' }; });
    await page.clock.runFor(20_000);
    expect(await restarts(page)).toBe(0);
    await page.locator('[data-call-hangup]').click();
});

for (const [when, setup] of [
    ['muted', (page) => page.locator('[data-call-audio]').click()],
    ['hidden', (page) => page.evaluate(() => { Object.defineProperty(document, 'hidden', { configurable: true, get: () => true }); })],
]) {
    test(`no automatic mic restart while ${when}`, async ({ page }) => {
        await installCallHarness(page); await page.clock.install();
        await page.evaluate(() => __calls.start('audio', { id: 'chat-1', accepted_count: 2 }));
        await installFakeMicrophone(page, { silent: true });
        await setup(page);
        await endMic(page);
        await page.clock.runFor(30_000);
        expect(await restarts(page)).toBe(0);
        await page.evaluate(() => { Object.defineProperty(document, 'hidden', { configurable: true, get: () => false }); });
        await page.locator('[data-call-hangup]').click();
    });
}

test('automatic mic restarts start again with each call', async ({ page }) => {
    await installCallHarness(page); await page.clock.install();
    for (let call = 1; call <= 2; call++) {
        await page.evaluate(() => __calls.start('audio', { id: 'chat-1', accepted_count: 2 }));
        await installFakeMicrophone(page, { silent: true, held: 5 });
        await page.clock.runFor(30_000);
        expect(await restarts(page)).toBe(call);
        await page.locator('[data-call-hangup]').click();
        await expect(page.locator('.call-overlay')).not.toBeVisible();
    }
});

test('a mute tap during an automatic mic restart is applied when it finishes', async ({ page }) => {
    await installCallHarness(page); await page.clock.install();
    await page.evaluate(() => __calls.start('audio', { id: 'chat-1', accepted_count: 2 }));
    await installFakeMicrophone(page, { silent: true });
    await page.evaluate(() => {
        const track = __fakeRoom.localParticipant.trackPublications.get('mic').track;
        const restart = track.restartTrack;
        track.restartTrack = () => new Promise((resolve) => { window.__finishRestart = () => resolve(restart()); });
    });
    await page.clock.runFor(10_000);
    await expect.poll(() => page.evaluate(() => typeof window.__finishRestart)).toBe('function');
    const mute = page.locator('[data-call-audio]');
    await expect(mute).toBeEnabled();
    await mute.click();
    await expect(mute).toHaveAttribute('aria-label', 'Mute');
    await page.evaluate(() => __finishRestart());
    await expect(mute).toHaveAttribute('aria-label', 'Unmute');
    expect(await page.evaluate(() => __callLog.filter(([name, on]) => name === 'microphone' && on === false).length)).toBe(1);
    await page.locator('[data-call-hangup]').click();
});

test('more than four voices all play through elements readied by the tap, and elements are reused', async ({ page }) => {
    await installCallHarness(page);
    await page.evaluate(() => __calls.start('audio', { id: 'chat-1', accepted_count: 8 }));
    await expect(page.locator('[data-call-status]')).toHaveText('Calling…');
    const join = (count, prefix) => page.evaluate(({ count, prefix }) => {
        for (let index = 0; index < count; index++) {
            const track = new __FakeTrack('audio');
            track.attach = (element) => { __callLog.push(['attachAudio', element ? element.dataset.callAudioUnlock : null]); const audio = element || document.createElement('audio'); audio.play = async () => {}; return audio; };
            __fakeRoom.remoteParticipants.set(`${prefix}${index}`, { name: `P${index}`, identity: `${prefix}${index}`, trackPublications: new Map([['a', { kind: 'audio', track }]]) });
        }
        __fakeRoom.handlers.get('trackSubscribed')();
    }, { count, prefix });
    await join(7, 'a');
    expect(await page.evaluate(() => __callLog.filter(([name]) => name === 'attachAudio').map(([, ready]) => ready))).toEqual(Array(7).fill('ready'));
    // Everyone leaves; seven others join on the returned elements.
    await page.evaluate(() => { __fakeRoom.remoteParticipants.clear(); __fakeRoom.handlers.get('participantDisconnected')(); __callLog.length = 0; });
    await join(7, 'b');
    expect(await page.evaluate(() => __callLog.filter(([name]) => name === 'attachAudio').map(([, ready]) => ready))).toEqual(Array(7).fill('ready'));
    await page.locator('[data-call-hangup]').click();
});

test('a refused waiting tone stops counting as blocked once the voice plays', async ({ page }) => {
    await installCallHarness(page); await installToneProbe(page);
    await page.evaluate(async () => { window.__blockTone = true; await __calls.start('audio', { id: 'chat-1', accepted_count: 2 }); });
    await expect(page.locator('[data-call-enable-sound]')).toBeVisible();
    await addRemoteAudio(page);
    await expect(page.locator('[data-call-audio-warning]')).toBeHidden();
    await page.locator('[data-call-hangup]').click();
});

test('answering, declining or ending in the page closes the call\'s system notification', async ({ page }) => {
    await installCallHarness(page);
    await page.evaluate(() => {
        window.__workerMessages = [];
        Object.defineProperty(navigator, 'serviceWorker', { configurable: true, value: { controller: { postMessage: (message) => __workerMessages.push(message) } } });
    });
    const closes = () => page.evaluate(() => __workerMessages.filter((message) => message.type === 'VALID_CLOSE_CALL_NOTIFICATION').map((message) => message.callId));
    await page.evaluate(() => __calls.handleRealtimeEvent({ type: 'call_started', call_id: 'incoming-1', actor_user_id: 'user-2' }));
    await page.locator('[data-call-accept]').click();
    await expect(page.locator('[data-call-active-actions]')).toBeVisible();
    expect(await closes()).toEqual(['incoming-1']);
    await page.locator('[data-call-hangup]').click();
    await expect.poll(closes).toEqual(['incoming-1', 'incoming-1']);
    await page.evaluate(() => { __workerMessages.length = 0; __callAPI.getCall = async (_user, callId) => ({ id: callId, chat_id: 'chat-1', initiated_by_user_id: 'user-2', media_type: 'audio', state: 'ringing', caller_name: 'Maya', viewer_invitation_state: 'invited' }); });
    await page.evaluate(() => __calls.handleRealtimeEvent({ type: 'call_started', call_id: 'incoming-2', actor_user_id: 'user-2' }));
    await page.locator('[data-call-decline]').click();
    await expect.poll(closes).toEqual(['incoming-2']);
});

// Active calls have a separate server deadline from the invitation's ring.
// Keep the Playwright clock still for the exact warning and cutoff edges.
async function startTimedCall(page, { left = 305_000, ahead = 47_000, media = "audio" } = {}) {
    await installCallHarness(page);
    const now = new Date("2026-12-23T17:00:00Z");
    await page.clock.install({ time: now });
    await page.clock.pauseAt(new Date(+now + 10_000));
    await measureClock(page, ahead);
    await page.evaluate(async ({ left, ahead, media }) => {
        const join = __callAPI.joinCall;
        __callAPI.joinCall = async (...args) => {
            const answer = await join(...args);
            answer.call.state = "active";
            answer.call.max_ends_at = new Date(Date.now() - ahead + left).toISOString();
            window.__timedCall = { ...answer.call };
            return answer;
        };
        await __calls.start(media, { id: "chat-1", display_name: "Maya", accepted_count: 2 });
        __fakeRoom.remoteParticipants.set("user-2", { name:"Maya", identity:"user-2", trackPublications:new Map() });
        __fakeRoom.handlers.get("participantConnected")();
    }, { left, ahead, media });
}

for (const theme of ["light","dark"]) test("active deadline warns once on server time and ends through a stalled read, " + theme, async ({ page }, info) => {
    await page.emulateMedia({ colorScheme: theme });
    await page.setViewportSize({ width: theme === "light" ? 320 : 390, height: 780 });
    await startTimedCall(page, { ahead: theme === "light" ? 47_000 : -60_000 });
    const notice = page.locator("[data-call-deadline]");
    await page.clock.fastForward(4_999);
    await expect(notice).toBeHidden();
    await page.clock.runFor(1);
    await expect(notice).toContainText("Call ending soon", { timeout: 1200 });
    await expect(notice).toContainText("5:00");
    await page.screenshot({ path: info.outputPath("call-deadline-" + theme + ".png"), animations: "disabled", scale: "css" });
    await page.evaluate(() => {
        __callAPI.getCall = () => new Promise(resolve => { window.__resumeRead = resolve; });
        void __calls.handleRealtimeEvent({ type: "call_updated", call_id: "call-1" });
        document.querySelector("[data-call-minimize]").click();
    });
    await page.clock.fastForward(299_000);
    await expect(page.locator("[data-call-compact-status]")).toHaveText("Ends in 0:01");
    expect(await page.evaluate(() => __calls.isActive())).toBe(true);
    await page.clock.runFor(1_000);
    await expect(page.locator(".call-compact-bar")).toBeHidden();
    expect(await page.evaluate(() => __calls.isActive())).toBe(false);
    await page.evaluate(() => __resumeRead(__timedCall));
    await page.clock.fastForward(20_000);
    expect(await page.evaluate(() => __callLog.filter(([op]) => ["disconnect", "leave", "end"].includes(op)))).toEqual([["disconnect"]]);
    await expect(notice).toBeHidden();
});

test("active deadline uses the remaining time for a late join and clears on hangup", async ({ page }) => {
    await startTimedCall(page, { left: 46_000 });
    const notice = page.locator("[data-call-deadline]");
    await expect(notice).toContainText("0:46");
    await page.evaluate(() => document.querySelector("[data-call-hangup]").click());
    await expect(notice).toBeHidden();
    await page.evaluate(async () => {
        __callAPI.joinCall = async () => ({ call: { ...__timedCall, id:"next", max_ends_at:null } });
        await __calls.start("audio", { id:"chat-2", accepted_count:2 });
    });
    await page.clock.fastForward(65_000);
    expect(await page.evaluate(() => __calls.isActive())).toBe(true);
    await expect(notice).toBeHidden();
    expect(await page.evaluate(() => __callLog.filter(([op]) => op === "disconnect"))).toHaveLength(1);
    await page.evaluate(() => __calls.beforeSessionEnd());
});

test("active deadline replaces the prior limit after a refresh and closes a pending leave prompt", async ({ page }) => {
    await startTimedCall(page, { left: 2_000 });
    await page.evaluate(async () => {
        __callAPI.getCall = async () => ({ ...__timedCall, max_ends_at:new Date(__serverNow() + 302_000).toISOString() });
        await __calls.handleRealtimeEvent({ type:"call_updated", call_id:"call-1" });
    });
    const notice = page.locator("[data-call-deadline]");
    await expect(notice).toBeHidden();
    await page.clock.fastForward(2_000);
    await expect(notice).toContainText("5:00");
    await page.evaluate(() => {
        document.querySelector(".call-overlay").dispatchEvent(new Event("cancel", { cancelable:true }));
    });
    const leave = page.getByRole("dialog", { name:"Leave call?" });
    await expect(leave).toBeVisible();
    await page.clock.fastForward(300_000);
    await expect(leave).toBeHidden();
    await expect(page.locator("[data-call-status]")).toHaveText("Call ended");
    expect(await page.evaluate(() => __callLog.filter(([op]) => ["disconnect", "leave", "end"].includes(op)))).toEqual([["disconnect"]]);
});

test("active deadline expires before a suspended camera can resume", async ({ page }) => {
    await startTimedCall(page, { left: 40_000, ahead:0, media:"video" });
    await page.evaluate(async () => {
        const visibility = hidden => {
            Object.defineProperty(document, "hidden", { configurable:true, get:() => hidden });
            document.dispatchEvent(new Event("visibilitychange"));
        };
        visibility(true);
        // The host resumed after the server cutoff, before a timer ran.
        const clock = await __appServerClock();
        clock.reset();
        clock.record({ serverTime:Date.now() + 50_000, sentAt:performance.now(), receivedAt:performance.now() });
        visibility(false);
    });
    expect(await page.evaluate(() => __callLog.filter(([op]) => ["camera","disconnect"].includes(op))))
        .toEqual([["camera",true],["camera",false],["disconnect"]]);
    await expect(page.locator("[data-call-deadline]")).toBeHidden();
});

test("active deadline belongs to a joined call and still cuts off stalled join credentials", async ({ page }) => {
    await installCallHarness(page);
    await page.clock.install({ time: new Date("2026-12-23T17:00:00Z") });
    await page.clock.pauseAt(new Date("2026-12-23T17:00:10Z"));
    await measureClock(page, 0);
    await page.evaluate(async () => {
        const call = { id:"group", chat_id:"chat-1", initiated_by_user_id:"user-2", media_type:"audio",
            state:"active", caller_name:"Maya", viewer_invitation_state:"invited", max_ends_at:new Date(__serverNow() + 20_000).toISOString() };
        __callAPI.getCall = async () => call;
        __callAPI.acceptCall = async () => ({ ...call, viewer_invitation_state:"accepted" });
        __callAPI.joinCall = async () => new Promise(resolve => { window.__completeJoin = () => resolve({ call }); });
        await __calls.open(call.id);
    });
    const notice = page.locator("[data-call-deadline]");
    await expect(notice).toBeHidden();
    await page.evaluate(() => document.querySelector("[data-call-accept]").click());
    await expect(notice).toContainText("0:20");
    await page.clock.fastForward(20_000);
    await page.evaluate(() => __completeJoin());
    expect(await page.evaluate(() => __calls.isActive())).toBe(false);
    expect(await page.evaluate(() => __callLog.filter(([op]) => ["connect","microphone","leave","end"].includes(op)))).toEqual([]);
});

for (const told of [true, false]) test("a group call others answered stops ringing here once it is missed, " + (told ? "when the server says so" : "with no event"), async ({ page }) => {
    await installCallHarness(page);
    await page.clock.install({ time: new Date("2026-12-23T17:00:00Z") });
    await page.clock.pauseAt(new Date("2026-12-23T17:00:10Z"));
    await measureClock(page, 0);
    await page.evaluate(async () => {
        window.__group = { id:"group", chat_id:"chat-1", initiated_by_user_id:"user-2", media_type:"audio", state:"active", caller_name:"Maya",
            viewer_invitation_state:"invited", ringing_expires_at:new Date(__serverNow() + 20_000).toISOString(), max_ends_at:new Date(__serverNow() + 14_400_000).toISOString() };
        __callAPI.getCall = async () => ({ ...__group });
        await __calls.open("group");
    });
    await expect(page.locator("[data-call-accept]")).toBeVisible();
    // Still ringing before its time is up, though others are talking.
    await page.clock.fastForward(10_000);
    await expect(page.locator("[data-call-accept]")).toBeVisible();
    await page.evaluate(() => { __group.viewer_invitation_state = "missed"; });
    if (told) await page.evaluate(() => __calls.handleRealtimeEvent({ type:"call_invitation_missed", call_id:"group" }));
    else await page.clock.fastForward(11_000);
    await expect.poll(() => page.evaluate(() => __calls.isActive())).toBe(false);
    await expect(page.locator("[data-call-accept]")).toBeHidden();
    expect(await page.evaluate(() => __callLog.filter(([op]) => ["accept","decline","leave","end"].includes(op)))).toEqual([]);
});

test("active deadline survives a delayed ringing snapshot after a realtime answer", async ({ page }) => {
    await installCallHarness(page);
    await page.clock.install();
    await measureClock(page, 0);
    await page.evaluate(() => {
        const join = __callAPI.joinCall;
        __callAPI.joinCall = async (...args) => {
            const ringing = await join(...args);
            return new Promise(resolve => { window.__releaseRingingJoin = () => resolve(ringing); });
        };
        window.__starting = __calls.start("audio", { id:"chat-1", accepted_count:2 });
    });
    await page.waitForFunction(() => typeof __releaseRingingJoin === "function");
    await page.evaluate(async () => {
        const call = await __callAPI.getCall("user-1", "call-1");
        __callAPI.getCall = async () => ({ ...call, state:"active", max_ends_at:new Date(__serverNow() + 15_000).toISOString() });
        await __calls.handleRealtimeEvent({type:"call_updated",call_id:call.id});
        __releaseRingingJoin();
        await __starting;
    });
    await expect(page.locator("[data-call-deadline]")).toBeVisible();
    await page.clock.fastForward(15_001);
    expect(await page.evaluate(() => __calls.isActive())).toBe(false);
});

for (const source of ["realtime", "join"]) test("active deadline rejects pre-accept group state from " + source, async ({ page }) => {
    await installCallHarness(page);
    const now = new Date("2026-12-23T17:00:00Z");
    await page.clock.install({ time: now });
    await page.clock.pauseAt(new Date(+now + 10_000));
    await measureClock(page, 0);
    await page.evaluate(async source => {
        // Another person has already answered, so both snapshots are active.
        const invited = { id:"group", chat_id:"chat-1", initiated_by_user_id:"user-2", media_type:"audio",
            state:"active", caller_name:"Maya", viewer_invitation_state:"invited", max_ends_at:new Date(Date.now() + 15_000).toISOString() };
        const accepted = { ...invited, viewer_invitation_state:"accepted" };
        __callAPI.getCall = async () => invited;
        __callAPI.acceptCall = async () => accepted;
        __callAPI.joinCall = async () => ({ call:source === "join" ? invited : accepted });
        await __calls.open(invited.id);
        let release;
        __callAPI.getCall = () => new Promise(resolve => { release = () => resolve(invited); });
        const refresh = source === "realtime" && __calls.handleRealtimeEvent({ type:"call_updated", call_id:invited.id });
        await __calls.open(invited.id, {answer:true});
        release?.();
        await refresh;
    }, source);
    await page.clock.fastForward(15_000);
    expect(await page.evaluate(() => __calls.isActive())).toBe(false);
    expect(await page.evaluate(() => __callLog.filter(([op]) => ["microphone","disconnect","decline","leave","end"].includes(op))))
        .toEqual([["microphone",true],["disconnect"]]);
});

for (const ahead of [3000, -4000]) test("active deadline honors a small measured offset of " + ahead, async ({ page }) => {
    await startTimedCall(page, { left:10_000, ahead });
    await page.clock.fastForward(9_999);
    expect(await page.evaluate(() => __calls.isActive())).toBe(true);
    await page.clock.runFor(1);
    expect(await page.evaluate(() => __calls.isActive())).toBe(false);
});

for (const jump of [-60_000, 60_000]) test("active deadline keeps monotonic time through a wall clock jump of " + jump, async ({ page }) => {
    await startTimedCall(page, { left:12_000 });
    await page.clock.fastForward(2_000);
    await page.evaluate(async jump => {
        const wall = Date.now;
        Date.now = () => wall() + jump;
        // The response has no server timestamp and must keep the same cutoff.
        __callAPI.getCall = async () => ({ ...__timedCall });
        await __calls.handleRealtimeEvent({type:"call_updated",call_id:"call-1"});
    }, jump);
    await page.clock.fastForward(9_999);
    expect(await page.evaluate(() => __calls.isActive())).toBe(true);
    await page.clock.runFor(1);
    expect(await page.evaluate(() => __calls.isActive())).toBe(false);
});

test("active deadline accepts a new server measurement after a clock jump", async ({ page }) => {
    await startTimedCall(page, { left:10_000, ahead:0 });
    await page.evaluate(() => {
        const wall = Date.now;
        Date.now = () => wall() - 60_000;
    });
    await page.clock.fastForward(2_000);
    // The new sample says the actual server time is three seconds earlier.
    await measureClock(page, -57_000);
    await page.clock.fastForward(10_999);
    expect(await page.evaluate(() => __calls.isActive())).toBe(true);
    await page.clock.runFor(1);
    expect(await page.evaluate(() => __calls.isActive())).toBe(false);
});

const micChanges = page => page.evaluate(() => __callLog.filter(([name]) => name === "microphone").map(([, enabled]) => enabled));

for (const colorScheme of ["light", "dark"]) test("mute safety during delayed camera setup from full and compact controls in " + colorScheme, async ({ page }) => {
    await page.emulateMedia({ colorScheme, reducedMotion: "reduce" });
    await installCallHarness(page, { chatUI: true });
    await page.getByRole("button", { name: /^sign in$/i }).click();
    await expect(page.locator("#signInDialog")).toBeHidden();
    await page.evaluate(() => {
        const enable = __callAPI.enableCallCamera;
        __callAPI.enableCallCamera = (...args) => new Promise(resolve => { window.finishCamera = () => resolve(enable(...args)); });
        window.starting = __calls.start("video", { id: "chat-1", display_name: "Maya", accepted_count: 2 });
    });
    await expect.poll(() => page.evaluate(() => typeof window.finishCamera)).toBe("function");
    const mute = page.locator("[data-call-audio]:visible");
    const compact = page.locator("[data-call-compact-mute]:visible");
    await expect(mute).toBeEnabled({ timeout: 1200 });
    await mute.click();
    await expect(mute).toHaveAttribute("aria-label", "Unmute");
    expect(await micChanges(page)).toEqual([true, false]);
    await page.screenshot({ path: test.info().outputPath("call-mute-full-" + colorScheme + ".png"), animations: "disabled", scale: "css" });
    await page.locator("[data-call-minimize]:visible").click();
    await expect(compact).toHaveAttribute("aria-label", "Unmute");
    await compact.click({ timeout: 2000 });
    await expect(compact).toHaveAttribute("aria-label", "Mute");
    await compact.click({ timeout: 2000 });
    await expect(compact).toHaveAttribute("aria-label", "Unmute");
    await page.evaluate(async () => { finishCamera(); await starting; });
    await page.screenshot({ path: test.info().outputPath("call-mute-compact-" + colorScheme + ".png"), animations: "disabled", scale: "css" });
    await page.locator(".call-float").click();
    await expect(mute).toHaveAttribute("aria-label", "Unmute");
    expect(await micChanges(page)).toEqual([true, false, true, false]);
});

for (const incoming of [true, false]) test("mute safety before publish on " + (incoming ? "answer" : "start"), async ({ page }) => {
    await installCallHarness(page);
    await page.evaluate(async incoming => {
        window.__delayConnect = true;
        if (incoming) await __calls.open("incoming-1");
        else window.starting = __calls.start("audio", { id: "chat-1", accepted_count: 2 });
    }, incoming);
    if (incoming) await page.locator("[data-call-accept]").click();
    await expect.poll(() => page.evaluate(() => typeof window.__resolveConnect)).toBe("function");
    const mute = page.locator("[data-call-audio]");
    await expect(mute).toBeEnabled({ timeout: 1200 });
    await mute.click();
    await expect(mute).toHaveAttribute("aria-label", "Unmute");
    await page.evaluate(() => __resolveConnect());
    await expect(page.locator("[data-call-video]")).toBeEnabled();
    expect(await micChanges(page)).not.toContain(true);
    await mute.click();
    await expect(mute).toHaveAttribute("aria-label", "Mute");
    expect(await micChanges(page)).toEqual([true]);
});

test("mute safety while unmute is pending honors the latest choice and recovers from failure", async ({ page }) => {
    await installCallHarness(page);
    await page.evaluate(async () => {
        await __calls.start("audio", { id: "chat-1", accepted_count: 2 });
        const local = __fakeRoom.localParticipant;
        const apply = local.setMicrophoneEnabled;
        local.setMicrophoneEnabled = async enabled => {
            await apply(enabled);
            if (enabled) await new Promise(resolve => { window.completeUnmute = resolve; });
        };
    });
    const mute = page.locator("[data-call-audio]");
    await mute.click();
    await mute.click();
    await expect.poll(() => page.evaluate(() => typeof window.completeUnmute)).toBe("function");
    await expect(mute).toBeEnabled({ timeout: 1200 });
    await mute.click();
    await page.evaluate(() => completeUnmute());
    await expect.poll(() => micChanges(page)).toEqual([true, false, true, false]);
    await expect(mute).toHaveAttribute("aria-label", "Unmute");
    await page.evaluate(() => {
        __fakeRoom.localParticipant.setMicrophoneEnabled = async () => { throw new Error("offline"); };
    });
    await mute.click();
    await expect.poll(() => page.evaluate(() => __callLog.some(([name]) => name === "toast"))).toBe(true);
    await expect(mute).toHaveAttribute("aria-label", "Unmute");
});

for (const leave of [false, true]) test("mute safety never reopens a fallback restart after " + (leave ? "leave" : "mute"), async ({ page }) => {
    await installCallHarness(page);
    await page.clock.install();
    await page.evaluate(() => __calls.start("audio", { id: "chat-1", accepted_count: 2 }));
    await installFakeMicrophone(page, { silent: true });
    await page.evaluate(() => {
        const local = __fakeRoom.localParticipant;
        delete local.trackPublications.get("mic").track.restartTrack;
        const apply = local.setMicrophoneEnabled;
        local.setMicrophoneEnabled = async enabled => {
            await apply(enabled);
            if (!enabled) await new Promise(resolve => { window.closedMic = resolve; });
        };
    });
    await page.clock.runFor(10_000);
    await expect.poll(() => page.evaluate(() => typeof window.closedMic)).toBe("function");
    if (leave) {
        await page.locator("[data-call-hangup]").click();
        await expect(page.locator(".call-overlay")).toBeHidden();
        await page.evaluate(() => __calls.start("audio", { id: "chat-2", accepted_count: 2 }));
    }
    const mute = page.locator("[data-call-audio]");
    await mute.click();
    await page.evaluate(() => closedMic());
    await expect(mute).toHaveAttribute("aria-label", "Unmute", { timeout: 1200 });
    expect(await micChanges(page)).toEqual(leave ? [true, false, true, false] : [true, false]);
});

test("mute safety retires a late unmute against its original participant only", async ({ page }) => {
    await installCallHarness(page);
    await page.evaluate(async () => {
        await __calls.start("audio", { id: "chat-1", accepted_count: 2 });
        const first = __fakeRoom.localParticipant;
        window.firstChanges = [];
        first.setMicrophoneEnabled = async enabled => {
            if (enabled) await new Promise(resolve => { window.lateMic = resolve; });
            firstChanges.push(enabled);
        };
    });
    const mute = page.locator("[data-call-audio]");
    await mute.click();
    await mute.click();
    await expect.poll(() => page.evaluate(() => typeof window.lateMic)).toBe("function");
    await page.locator("[data-call-hangup]").click();
    await expect(page.locator(".call-overlay")).toBeHidden();
    await page.evaluate(() => __calls.start("audio", { id: "chat-2", accepted_count: 2 }));
    await page.evaluate(() => lateMic());
    await expect.poll(() => page.evaluate(() => firstChanges)).toEqual([false, true, false]);
    expect(await micChanges(page)).toEqual([true, true]);
    await expect(mute).toHaveAttribute("aria-label", "Mute");
});

test("mute safety reports a rejected mute and keeps both repeat taps from queuing an unmute", async ({ page }) => {
    await installCallHarness(page);
    await page.evaluate(async () => {
        await __calls.start("audio", { id: "chat-1", accepted_count: 2 });
        const local = __fakeRoom.localParticipant;
        const apply = local.setMicrophoneEnabled;
        local.setMicrophoneEnabled = async enabled => {
            await apply(enabled);
            await new Promise((_, reject) => { window.failMute = () => reject(new Error("offline")); });
        };
    });
    const mute = page.locator("[data-call-audio]");
    await mute.click();
    await expect(mute).toHaveAttribute("aria-busy", "true");
    await mute.click();
    await page.evaluate(() => failMute());
    await expect(mute).toHaveAttribute("aria-busy", "false");
    await expect(mute).toHaveAttribute("aria-label", "Mute");
    expect(await micChanges(page)).toEqual([true, false]);
    expect(await page.evaluate(() => __callLog.some(([name]) => name === "toast"))).toBe(true);
});

// LiveKit emits LocalTrackPublished before setMicrophoneEnabled resolves.
// A remote may already be present when the local camera prompt appears.
async function publishLocalMicrophone(page, { video = false } = {}) {
    await page.evaluate(video => {
        window.__delayConnect = true;
        if (video) {
            const enable = __callAPI.enableCallCamera;
            __callAPI.enableCallCamera = (...args) => new Promise(resolve => { window.finishVideo = () => resolve(enable(...args)); });
        }
        window.starting = __calls.start(video ? "video" : "audio", { id: "chat-1", display_name: "Maya", accepted_count: 2 });
    }, video);
    await page.waitForFunction(() => typeof window.__resolveConnect === "function");
    await page.evaluate(() => {
        const room = __fakeRoom, local = room.localParticipant;
        room.remoteParticipants.set("maya", { name: "Maya", trackPublications: new Map() });
        const mic = window.localMic = { source: "microphone", kind: "audio", isMuted: false, track: new __FakeTrack("audio") };
        mic.track.mediaStreamTrack = { readyState: "live" };
        const apply = local.setMicrophoneEnabled;
        local.setMicrophoneEnabled = async enabled => {
            await apply(enabled);
            const published = local.trackPublications.has("mic");
            local.trackPublications.set("mic", mic);
            mic.isMuted = !enabled;
            mic.track.mediaStreamTrack.readyState = "live";
            room.handlers.get(!published ? "localTrackPublished" : enabled ? "trackUnmuted" : "trackMuted")(mic, local);
        };
        __resolveConnect();
    });
    if (video) await page.waitForFunction(() => typeof window.finishVideo === "function");
    else await page.evaluate(() => starting);
}

const ownTile = page => page.locator(".call-participant.is-local");
for (const theme of ["light", "dark"]) test("mic tile reflects live publication before camera permission in " + theme, async ({page}, info) => {
    await page.emulateMedia({ colorScheme: theme, reducedMotion: "reduce" });
    await installCallHarness(page, { chatUI: true });
    await page.getByRole("button", { name: /^sign in$/i }).click();
    await expect(page.locator("#signInDialog")).toBeHidden();
    await publishLocalMicrophone(page, { video: true });
    await expect(ownTile(page)).toHaveAttribute("aria-label", /You, Mic on/, { timeout: 1100 });
    await expect(ownTile(page)).not.toHaveClass(/is-muted/);
    await expect(page.locator("[data-call-status]:visible")).toHaveText("Connected");
    await page.screenshot({ path: info.outputPath("mic-tile-" + theme + ".png"), scale: "css", animations: "disabled" });
    await page.locator("[data-call-audio]:visible").click();
    await expect(ownTile(page)).toHaveAttribute("aria-label", /You, Muted/);
    await page.evaluate(async () => { finishVideo(); await starting; });
    await expect(ownTile(page)).toHaveClass(/is-muted/);
    expect(await micChanges(page)).toEqual([true, false]);
});

test("mic tile and both controls reflect a provider interruption until explicit retry", async ({page}) => {
    await installCallHarness(page);
    await publishLocalMicrophone(page);
    await page.evaluate(() => {
        localMic.track.mediaStreamTrack.readyState = "ended";
        localMic.isMuted = true;
        __fakeRoom.handlers.get("trackMuted")(localMic, __fakeRoom.localParticipant);
        __fakeRoom.handlers.get("reconnecting")();
        __fakeRoom.handlers.get("reconnected")();
    });
    await expect(ownTile(page)).toHaveAttribute("aria-label", /You, Muted/);
    const mute = page.locator("[data-call-audio]");
    await expect(mute).toHaveAttribute("aria-label", "Unmute", { timeout: 1100 });
    await expect(page.locator("[data-call-compact-mute]")).toHaveAttribute("aria-label", "Unmute");
    expect(await micChanges(page)).toEqual([true]);
    await mute.click();
    await expect(ownTile(page)).toHaveAttribute("aria-label", /You, Mic on/);
    expect(await micChanges(page)).toEqual([true, true]);
});

test("mic tile re-applies explicit mute when a provider reconnect republishes a live mic", async ({page}) => {
    await installCallHarness(page);
    await publishLocalMicrophone(page);
    await page.locator("[data-call-audio]").click();
    await page.evaluate(() => {
        __fakeRoom.handlers.get("reconnecting")();
        localMic.isMuted = false;
        __fakeRoom.handlers.get("reconnected")();
    });
    await expect.poll(() => micChanges(page), { timeout: 1100 }).toEqual([true, false, false]);
    await expect(ownTile(page)).toHaveAttribute("aria-label", /You, Muted/);
});

for (const enabled of [false, true]) test("mic tile fallback flip retires the old camera after delayed " + (enabled ? "enable" : "disable"), async ({page}) => {
    await installCallHarness(page);
    await page.evaluate(async hold => {
        await __calls.start("video", { id: "chat-1", accepted_count: 2 });
        const local = __fakeRoom.localParticipant, apply = local.setCameraEnabled;
        window.oldCamera = local;
        local.setCameraEnabled = async next => {
            if (hold === next) await new Promise(resolve => { window.finishFlip = resolve; });
            await apply(next);
        };
    }, enabled);
    await page.locator("[data-call-flip]").click();
    await page.waitForFunction(() => typeof window.finishFlip === "function");
    await page.locator("[data-call-hangup]").click();
    await expect(page.locator(".call-overlay")).toBeHidden();
    await page.evaluate(() => __calls.start("audio", { id: "chat-2", accepted_count: 2 }));
    await page.evaluate(() => finishFlip());
    const cameras = await page.evaluate(() => [oldCamera, __fakeRoom.localParticipant].map(person => person.trackPublications.has("camera")));
    expect(cameras).toEqual([false, false]);
});

test("mic tile honors a newer mute when the live unmute later rejects", async ({ page }) => {
    await installCallHarness(page);
    await publishLocalMicrophone(page);
    const mute = page.locator("[data-call-audio]");
    await mute.click();
    await page.evaluate(() => {
        const local = __fakeRoom.localParticipant;
        const apply = local.setMicrophoneEnabled;
        local.setMicrophoneEnabled = async enabled => {
            await apply(enabled);
            if (enabled) await new Promise((_, reject) => { window.rejectUnmute = () => reject(new Error("offline")); });
        };
    });
    await mute.click();
    await expect(ownTile(page)).toHaveAttribute("aria-label", /You, Mic on/);
    await mute.click();
    await page.evaluate(() => rejectUnmute());
    await expect.poll(() => micChanges(page), { timeout: 1100 }).toEqual([true, false, true, false]);
    await expect(ownTile(page)).toHaveAttribute("aria-label", /You, Muted/);
    await expect(mute).toHaveAttribute("aria-label", "Unmute");
});

async function activeGroupCall(page) {
    await installCallHarness(page);
    await page.evaluate(() => {
        window.__chat = { id: "chat-1", status: "active", membership_status: "accepted", accepted_count: 4, display_name: "Group" };
        window.__existing = {
            id: "call-group", chat_id: __chat.id, media_type: "video", state: "active", initiated_by_user_id: "user-2",
            viewer_invitation_state: "left", viewer_can_join: true, max_ends_at: new Date(Date.now() + 600_000).toISOString(),
        };
        window.__stillHere = true;
        window.__joinExisting = () => __calls.joinActive(__existing, __chat, () => __stillHere);
        window.__actions = () => __callLog.map(([key]) => key);
        const credentials = __callAPI.joinCall;
        __callAPI.sessionRevision = 1;
        __callAPI.getActiveChatCall = async (uid, id) => {
            __callLog.push(["active", uid, id]);
            return { ...__existing, ...window.__lookup };
        };
        __callAPI.acceptCall = async (uid, id, request) => {
            __callLog.push(["accept", uid, id, request]);
            return { ...__existing, viewer_invitation_state: "accepted", ...window.__admission };
        };
        __callAPI.joinCall = async (...args) => args[1] !== __existing.id ? credentials(...args) : ({
            ...await credentials(...args),
            call: { ...__existing, viewer_invitation_state: "accepted", ...window.__credentialCall },
            camera_slot_reserved: true, camera_slot_reservation_id: "reserved",
        });
    });
}

test("active rejoin API uses an explicit chat join ID and preserves ordinary answers", async ({ page }) => {
    await page.goto("/app/?demo=1");
    const calls = await page.evaluate(async () => {
        const { ValidAPI } = await import("/app/api.js");
        const api = Object.create(ValidAPI.prototype);
        const requests = [];
        api.request = (path, options) => requests.push([path, options?.method || "GET", options?.body || null]);
        await api.getActiveChatCall("user", "group");
        await api.acceptCall("user", "call", "join-1");
        await api.acceptCall("user", "call");
        return requests;
    });
    expect(calls).toEqual([
        ["/users/user/chats/group/calls/active", "GET", null],
        ["/users/user/calls/call/accept", "POST", JSON.stringify({ client_join_request_id: "join-1" })],
        ["/users/user/calls/call/accept", "POST", null],
    ]);
});

test("active rejoin restores a minimized call and leaves without redialing or turning on video", async ({ page }) => {
    await activeGroupCall(page);
    expect(await page.evaluate(() => __joinExisting())).toBe(true);
    expect(await page.evaluate(() => __calls.current()?.id)).toBe("call-group");
    await page.locator("[data-call-minimize]").click();
    expect(await page.evaluate(() => __joinExisting())).toBe(true);
    await expect(page.locator(".call-overlay")).toBeVisible();
    await expect(page.locator("[data-call-video]")).toHaveAttribute("aria-label", "Turn camera on");
    await page.locator("[data-call-hangup]").click();
    await expect(page.locator(".call-overlay")).toBeHidden();
    const log = await page.evaluate(() => __callLog);
    expect(log.filter(([key]) => key === "accept")).toEqual([["accept", "user-1", "call-group", expect.stringMatching(/^[0-9a-f-]{36}$/)]]);
    expect(log.filter(([key]) => key === "active")).toEqual([["active", "user-1", "chat-1"]]);
    expect(log.filter(([key]) => key === "history")).toHaveLength(2);
    expect(log).toContainEqual(["disableCamera", "call-group", "reserved"]);
    expect(log).toContainEqual(["leave", "call-group"]);
    expect(log.filter(([key]) => ["start", "camera", "enableCamera", "end", "decline"].includes(key))).toEqual([]);
    expect(await page.evaluate(() => __calls.current())).toBeNull();
});

test("active rejoin rejects unavailable, expired, replaced and unauthorized rooms before admission", async ({ page }) => {
    await activeGroupCall(page);
    await page.evaluate(async () => {
        for (const change of [
            { id: "swapped" }, { chat_id: "wrong" }, { state: "ended" }, { viewer_can_join: false },
            { setup_pending: true }, { max_ends_at: new Date(Date.now() - 1000).toISOString() },
            { state: "ringing", ringing_expires_at: new Date(Date.now() - 1000).toISOString() },
        ]) {
            window.__lookup = change;
            if (await __joinExisting()) throw new Error("Unexpected admission");
        }
        window.__lookup = {};
        __chat.membership_status = "invited";
        await __joinExisting();
        Object.assign(__chat, { membership_status: "accepted", accepted_count: 2, has_viewer_blocked_member: true });
        await __joinExisting();
    });
    expect(await page.evaluate(() => __actions().filter(name => ["start", "accept", "join", "camera", "connect"].includes(name)))).toEqual([]);
});

for (const during of ["permission", "accept", "end", "session", "credentials"]) test("active rejoin aborts stale " + during, async ({ page }) => {
    await activeGroupCall(page);
    const log = await page.evaluate(async during => {
        const [target, method] = during === "permission" ? [navigator.mediaDevices, "getUserMedia"]
            : [__callAPI, during === "credentials" ? "joinCall" : "acceptCall"];
        const original = target[method];
        let resume;
        const held = new Promise(resolve => {
            target[method] = (...args) => new Promise(release => {
                resume = () => release(original(...args));
                resolve();
            });
        });
        const pending = __joinExisting();
        await held;
        if (await __joinExisting()) throw new Error("Double admission");
        if (during === "session") __callAPI.sessionRevision++;
        else if (during === "end") await __calls.handleRealtimeEvent({ type: "call_ended", call_id: __existing.id });
        else window.__stillHere = false;
        resume();
        if (await pending) throw new Error("Stale admission");
        return __actions();
    }, during);
    expect(log).not.toContain("connect");
    expect(log).not.toContain("microphone");
    expect(log).not.toContain("end");
    if (during === "permission") expect(log).not.toContain("accept");
    if (["accept", "credentials"].includes(during)) expect(log.filter(name => name === "leave")).toHaveLength(1);
    if (during === "session") expect(log).not.toContain("leave");
});

test("active rejoin rechecks returned IDs and eligibility after acceptance and after credentials", async ({ page }) => {
    await activeGroupCall(page);
    await page.evaluate(async () => {
        for (const change of [{ id: "other" }, { viewer_invitation_state: "left" }, { state: "ended" }]) {
            window.__admission = change;
            if (await __joinExisting()) throw new Error("Unexpected admission");
        }
        window.__admission = {};
        window.__credentialCall = { chat_id: "wrong" };
        if (await __joinExisting()) throw new Error("Wrong room credentials");
    });
    const actions = await page.evaluate(() => __actions());
    expect(actions.filter(key => key === "join")).toHaveLength(1);
    expect(actions).not.toContain("connect");
    expect(actions).not.toContain("start");
});

test("active rejoin leaves an already accepted ringing group with no second acceptance or end", async ({ page }) => {
    await activeGroupCall(page);
    expect(await page.evaluate(async () => {
        Object.assign(__existing, { state: "ringing", viewer_invitation_state: "accepted", ringing_expires_at: new Date(Date.now() + 30_000).toISOString() });
        return __joinExisting();
    })).toBe(true);
    await page.locator("[data-call-hangup]").click();
    await expect(page.locator(".call-overlay")).toBeHidden();
    expect(await page.evaluate(() => __actions().filter(key => ["start","accept","leave","end"].includes(key)))).toEqual(["leave"]);
});

test("active rejoin service restores an incoming invitation on audio and waits out a held leave", async ({ page }) => {
    await activeGroupCall(page);
    const result = await page.evaluate(async () => {
        const { callService } = await import("/app/calls/service.js");
        const service = callService({
            api: __callAPI, getUser: () => ({ id: "user-1" }),
            getConfig: () => ({ enable_calls: true, enable_web_calls: true }),
        });
        const changes = [];
        service.onCallChanged(call => changes.push(call.chat_id));
        const { calls } = service;
        const before = calls.current();
        Object.assign(__existing, { id: "incoming-1", viewer_invitation_state: "invited" });
        await calls.open(__existing.id);
        const ring = calls.current()?.id;
        const join = () => calls.joinActive(__existing, __chat, () => true);
        const joined = await join();
        const leave = __callAPI.leaveCall;
        let release;
        const held = new Promise(resolve => {
            __callAPI.leaveCall = (...args) => new Promise(done => { release = () => done(leave(...args)); resolve(); });
        });
        const changed = new Promise(resolve => service.onCallChanged(resolve));
        document.querySelector(".call-overlay[open] [data-call-hangup]").click();
        await held;
        const overlap = await join();
        release();
        await changed;
        return { before, ring, joined, overlap, after: calls.current(), actions: __actions(), changes };
    });
    expect(result).toMatchObject({ before: null, ring: "incoming-1", joined: true, overlap: false, after: null });
    expect(result.actions).not.toContain("camera");
    expect(result.actions.filter(key => ["start", "active", "accept", "leave", "decline", "end"].includes(key))).toEqual(["active", "accept", "leave"]);
    expect(result.changes.at(-1)).toBe("chat-1");
});

test("active rejoin skips acceptance on a different live call and never takes over its room", async ({ page }) => {
    await activeGroupCall(page);
    await page.evaluate(() => __calls.start("audio", { id: "other", accepted_count: 2 }));
    expect(await page.evaluate(() => __joinExisting())).toBe(false);
    expect(await page.evaluate(() => __calls.current().id)).toBe("call-1");
    expect(await page.evaluate(() => __actions().filter(name => ["accept", "active", "leave", "end"].includes(name)))).toEqual([]);
});

test("active rejoin disconnects a removed member even when the group continues", async ({ page }) => {
    await activeGroupCall(page);
    const result = await page.evaluate(async () => {
        await __joinExisting();
        __callAPI.getCall = async () => ({ ...__existing, viewer_can_join: false, viewer_invitation_state: "left" });
        await __calls.handleRealtimeEvent({ type: "call_updated", call_id: __existing.id });
        return { current: __calls.current(), actions: __actions() };
    });
    expect(result.current).toBeNull();
    expect(result.actions).toContain("disconnect");
    expect(result.actions).not.toContain("end");
    expect(result.actions).not.toContain("leave");
});

test("the real chat banner rejoins and restores without calling the group again", async ({ page }) => {
    await installCallHarness(page, { chatUI: true });
    await page.evaluate(async path => {
        const { DemoAPI } = await import(path);
        const proto = DemoAPI.prototype;
        const original = proto.getChat;
        const record = { id: "ongoing", state: "active", media_type: "video", chat_id: "chat-friends",
            viewer_invitation_state: "left", viewer_can_join: true, initiated_by_user_id: "classmate-1",
            max_ends_at: new Date(Date.now() + 90000).toISOString(), accepted_count: 2 };
        proto.getChat = async function (...args) {
            const detail = await original.apply(this, args);
            if (args[1] === "chat-friends" && args[2]?.activeCall) {
                detail.included = ["active_call"];
                detail.active_call = structuredClone(record);
            }
            return detail;
        };
        proto.getActiveChatCall = async () => { __callLog.push(["recheck"]); return structuredClone(record); };
        proto.getCall = async () => structuredClone(record);
        proto.startCall = __callAPI.startCall;
        proto.acceptCall = async (viewer, id, key) => {
            __callLog.push(["accept", viewer, id, key]);
            record.viewer_invitation_state = "accepted";
            return structuredClone(record);
        };
        proto.joinCall = async () => {
            __callLog.push(["join"]);
            return { call: structuredClone(record), server_url: "wss://demo.invalid", access_token: "demo", room_name: "demo" };
        };
        proto.leaveCall = async () => {
            __callLog.push(["leave"]);
            record.viewer_invitation_state = "left";
            return structuredClone(record);
        };
        history.replaceState(null, "", "/app/?demo=1&signin=1&calls=1&tab=chats&chat=chat-friends");
    }, modulePath("demo-api.js"));
    await page.getByRole("button", { name: /^sign in$/i }).click();
    const button = page.locator("[data-active-chat-call] button");
    await expect(button).toBeVisible();
    await button.click();
    await expect(page.locator(".call-overlay[open] [data-call-active-actions]")).toBeVisible();
    await expect.poll(() => page.evaluate(() => __callLog.some(([name, on]) => name === "microphone" && on))).toBe(true);
    await page.locator("[data-call-minimize]:visible").click();
    await expect(button).toHaveText("Return to call");
    await button.click();
    await expect(page.locator(".call-overlay[open]")).toBeVisible();
    await page.locator("[data-call-hangup]:visible").click();
    await expect(button).toHaveText("Join call");
    const logs = await page.evaluate(() => __callLog);
    expect(logs.filter(([name]) => ["start", "accept", "join", "camera", "leave"].includes(name))).toEqual([
        ["accept", "demo-user", "ongoing", expect.stringMatching(/^[0-9a-f-]{36}$/)], ["join"], ["leave"],
    ]);
    expect(logs.findIndex(([name]) => name === "recheck")).toBeLessThan(logs.findIndex(([name]) => name === "accept"));
});

for (const result of ["removed", "denied", "transient", "superseded"]) test("active rejoin ringing deadline handles " + result + " access", async ({ page }) => {
    await activeGroupCall(page);
    await page.clock.install();
    expect(await page.evaluate(async result => {
        Object.assign(__existing, { state: "ringing", viewer_invitation_state: "accepted", ringing_expires_at: new Date(Date.now() + 30_000).toISOString() });
        __callAPI.getCall = async () => {
            __callLog.push(["deadline"]);
            if (result === "removed") return { ...__existing, state: "active", viewer_invitation_state: "left" };
            if (result === "superseded") await new Promise(resolve => { window.__resumeDenial = resolve; });
            throw Object.assign(new Error(), { status: result === "transient" ? 503 : 403 });
        };
        return __joinExisting();
    }, result)).toBe(true);
    await page.clock.fastForward(30_500);
    expect(await page.evaluate(() => __actions().includes("deadline"))).toBe(true);
    if (result === "superseded") await page.evaluate(async () => {
        __callAPI.getCall = async () => ({ ...__existing, state: "active" });
        await __calls.handleRealtimeEvent({ type: "call_answered", call_id: __existing.id });
        __resumeDenial();
    });
    const revoked = result === "removed" || result === "denied";
    await page.clock.fastForward(16_000);
    const { current, actions } = await page.evaluate(() => ({ current: __calls.current(), actions: __actions() }));
    if (revoked) expect(current).toBeNull();
    else expect(current?.viewer_invitation_state).toBe("accepted");
    expect(actions.filter(name => name === "disconnect")).toHaveLength(revoked ? 1 : 0);
    expect(actions.filter(name => name === "deadline")).toHaveLength(result === "transient" ? 2 : 1);
    expect(actions).not.toContain("end");
    expect(actions).not.toContain("leave");
});

test("a voice call shows the other person's photo, then shrinks to the bar and goes away when it ends", async ({ page }) => {
    await installCallHarness(page);
    await page.evaluate(async () => {
        const photo = "data:image/svg+xml,<svg xmlns='http://www.w3.org/2000/svg' width='9' height='9'/>";
        __callAPI.request = async (path, { body }) => { __callLog.push([path, JSON.parse(body).user_ids]); return { profiles: [{ user_id: "user-2", profile_picture_url_medium: photo }] }; };
        const start = __callAPI.startCall;
        __callAPI.startCall = async (...args) => Object.assign(await start(...args), { participant_user_ids: ["user-1", "user-2"] });
        await __calls.start("audio", { id: "chat-1", display_name: "Maya", accepted_count: 2 });
    });
    await expect(page.locator(".call-identity img")).toBeVisible();
    await expect(page.locator("[data-call-status]")).toHaveText("Calling…");
    expect(await page.evaluate(() => __callLog.find(([name]) => name === "/users/profiles/lookup")[1])).toEqual(["user-1", "user-2"]);
    await page.evaluate(() => { __fakeRoom.remoteParticipants.set("user-2", { identity: "user-2", name: "Maya", trackPublications: new Map() }); __fakeRoom.handlers.get("participantConnected")(); });
    await expect(page.locator("[data-call-count]")).toHaveText("2 connected");
    await expect(page.locator(".call-media-grid")).toBeHidden();
    await page.locator("[data-call-minimize]").click();
    await expect(page.locator(".call-compact-bar img")).toBeVisible();
    await page.evaluate(async () => { __callAPI.getCall = async () => ({ id: "call-1", chat_id: "chat-1", state: "ended", viewer_invitation_state: "accepted" }); await __calls.handleRealtimeEvent({ type: "call_ended", call_id: "call-1" }); });
    await expect(page.locator(".call-compact-bar")).toBeHidden();
    await expect(page.locator(".call-overlay")).toBeHidden();
});

test("a video call floats over the app, follows a drag to a corner and returns on a tap", async ({ page }) => {
    await installCallHarness(page);
    await page.evaluate(async () => {
        document.querySelectorAll("dialog[open]").forEach(dialog => dialog.close());
        await __calls.start("video", { id: "chat-1", display_name: "Maya", accepted_count: 2 });
        __fakeRoom.remoteParticipants.set("user-2", { identity: "user-2", name: "Maya", trackPublications: new Map([["camera", { source: "camera", track: new __FakeTrack("video") }]]) });
        __fakeRoom.handlers.get("participantConnected")();
    });
    await page.locator("[data-call-minimize]").click();
    const float = page.locator(".call-float");
    await expect(float.locator("video")).toBeVisible();
    await expect(page.locator(".call-compact-bar")).toBeHidden();
    const box = await float.boundingBox();
    await page.mouse.move(box.x + 40, box.y + 40); await page.mouse.down();
    await page.mouse.move(60, 120, { steps: 5 }); await page.mouse.up();
    await expect(float).toHaveClass(/at-left/); await expect(float).toHaveClass(/at-top/);
    await expect(page.locator(".call-overlay")).toBeHidden();
    // The last camera turns off: the picture becomes the bar.
    await page.evaluate(() => { __fakeRoom.localParticipant.trackPublications.delete("camera"); __fakeRoom.remoteParticipants.get("user-2").trackPublications.delete("camera"); __fakeRoom.handlers.get("trackUnsubscribed")(); });
    await expect(float).toBeHidden();
    await page.locator("[data-call-restore]").click();
    await expect(page.locator(".call-overlay")).toBeVisible();
    await page.locator("[data-call-hangup]").click();
});

// The browser's side of the system's small window, which no headless browser
// opens by itself. `asks`: Chrome's "enterpictureinpicture".
async function fakeSystemWindow(page, { asks, android }) {
    await page.addInitScript(({ asks, android }) => {
        const agent = android ? "Mozilla/5.0 (Linux; Android 16; Pixel 7) Chrome/143.0 Mobile" : "Mozilla/5.0 (X11; Linux x86_64) Chrome/143.0";
        Object.defineProperty(Navigator.prototype, "userAgent", { configurable: true, get: () => agent });
        let shown = null;
        const put = video => {
            const before = shown;
            shown = video;
            if (before && before !== video) before.dispatchEvent(new Event("leavepictureinpicture"));
        };
        Object.defineProperty(document, "pictureInPictureEnabled", { configurable: true, get: () => true });
        Object.defineProperty(document, "pictureInPictureElement", { configurable: true, get: () => shown });
        document.exitPictureInPicture = async () => put(null);
        HTMLVideoElement.prototype.requestPictureInPicture = async function () { put(this); };
        window.__shutWindow = () => put(null);
        window.__systemHandlers = {};
        navigator.mediaSession.setActionHandler = (action, handler) => {
            if (!asks) throw new TypeError("unknown action");
            window.__systemHandlers[action] = handler;
        };
    }, { asks, android });
}

async function videoCallWithMaya(page) {
    await installCallHarness(page);
    await page.evaluate(async () => {
        document.querySelectorAll("dialog[open]").forEach(dialog => dialog.close());
        // A picture that has started, and an element that can show the next one.
        const attach = __FakeTrack.prototype.attach;
        __FakeTrack.prototype.attach = function (element) {
            element ||= attach.call(this);
            Object.defineProperty(element, "readyState", { configurable: true, value: 4 });
            return element;
        };
        await __calls.start("video", { id: "chat-1", display_name: "Maya", accepted_count: 2 });
        __fakeRoom.remoteParticipants.set("user-2", { identity: "user-2", name: "Maya", trackPublications: new Map([["camera", { source: "camera", track: new __FakeTrack("video") }]]) });
        __fakeRoom.handlers.get("participantConnected")();
    });
    await expect(page.locator("[data-call-status]")).toHaveText("Connected");
}

const cameraChanges = page => page.evaluate(() => __callLog.filter(([name]) => name === "camera").map(([, enabled]) => enabled));
const hidePage = (page, hidden) => page.evaluate(hidden => {
    Object.defineProperty(document, "hidden", { configurable: true, get: () => hidden });
    document.dispatchEvent(new Event("visibilitychange"));
}, hidden);

test("leaving the tab during a video call keeps the other person in a small window and your camera on", async ({ page }) => {
    await fakeSystemWindow(page, { asks: true, android: false });
    await videoCallWithMaya(page);
    await hidePage(page, true);
    await page.evaluate(() => __systemHandlers.enterpictureinpicture());
    expect(await page.evaluate(() => document.pictureInPictureElement.closest(".call-participant").textContent)).toContain("Maya");
    await page.waitForTimeout(900);
    expect(await cameraChanges(page)).toEqual([true]);
    // Closing the window there: the camera stops as it did without one.
    await page.evaluate(() => __shutWindow());
    await expect.poll(() => cameraChanges(page)).toEqual([true, false]);
    await hidePage(page, false);
    await expect.poll(() => cameraChanges(page)).toEqual([true, false, true]);
    await expect(page.locator(".call-overlay")).toBeVisible();
    await page.locator("[data-call-hangup]").click();
    await expect.poll(() => page.evaluate(() => __systemHandlers.enterpictureinpicture)).toBeNull();
});

test("a browser without that window turns the camera off at once, as before", async ({ page }) => {
    await fakeSystemWindow(page, { asks: false, android: false });
    await videoCallWithMaya(page);
    await hidePage(page, true);
    expect(await cameraChanges(page)).toEqual([true, false]);
    await hidePage(page, false);
    await expect.poll(() => cameraChanges(page)).toEqual([true, false, true]);
    await page.locator("[data-call-minimize]").click();
    await expect(page.locator(".call-float video")).toBeVisible();
    expect(await page.evaluate(() => document.pictureInPictureElement)).toBeNull();
});

test("on Android Minimize opens the system window; closing it brings the call back", async ({ page }) => {
    await fakeSystemWindow(page, { asks: true, android: true });
    await videoCallWithMaya(page);
    await page.locator("[data-call-minimize]").click();
    await expect.poll(() => page.evaluate(() => Boolean(document.pictureInPictureElement?.closest(".call-float")))).toBe(true);
    await expect(page.locator(".call-float")).toBeHidden();
    await expect(page.locator(".call-overlay")).toBeHidden();
    // Over other apps the camera goes on.
    await hidePage(page, true);
    await hidePage(page, false);
    expect(await cameraChanges(page)).toEqual([true]);
    await page.evaluate(() => __shutWindow());
    await expect(page.locator(".call-overlay")).toBeVisible();
    await page.locator("[data-call-minimize]").click();
    await expect.poll(() => page.evaluate(() => Boolean(document.pictureInPictureElement))).toBe(true);
    // The last camera turns off: the window goes and the bar stands in.
    await page.evaluate(() => { __fakeRoom.localParticipant.trackPublications.delete("camera"); __fakeRoom.remoteParticipants.get("user-2").trackPublications.delete("camera"); __fakeRoom.handlers.get("trackUnsubscribed")(); });
    await expect.poll(() => page.evaluate(() => Boolean(document.pictureInPictureElement))).toBe(false);
    await expect(page.locator(".call-compact-bar")).toBeVisible();
    await page.locator("[data-call-compact-end]").click();
    await expect(page.locator(".call-compact-bar")).toBeHidden();
});

test("on Android a tapped video call fills the screen, which its Home window needs, until it shrinks or ends", async ({ page }, info) => {
    await fakeSystemWindow(page, { asks: true, android: true });
    await installCallHarness(page);
    await page.evaluate(() => {
        document.querySelectorAll("dialog[open]").forEach(dialog => dialog.close());
        const button = document.createElement("button");
        button.id = "startVideo";
        button.textContent = "Start video";
        Object.assign(button.style, { position: "fixed", top: "80px", left: "80px", zIndex: 9999 });
        button.addEventListener("click", () => { button.remove(); void __calls.start("video", { id: "chat-1", display_name: "Maya", accepted_count: 2 }); });
        document.body.append(button);
    });
    const filled = () => page.evaluate(() => document.fullscreenElement?.className || "");
    await page.locator("#startVideo").click();
    await expect.poll(filled).toBe("call-card");
    await expect(page.locator("[data-call-video]")).toHaveAttribute("aria-label", "Turn camera off");
    await expect(page.locator("[data-call-hangup]")).toBeInViewport({ ratio: 1 });
    await page.screenshot({ path: info.outputPath("video-call-full-screen.png"), scale: "css", animations: "disabled" });
    await page.locator("[data-call-minimize]").click();
    await expect.poll(filled).toBe("");
    await page.locator(".call-float").click();
    await expect.poll(filled).toBe("call-card");
    await page.locator("[data-call-hangup]").click();
    await expect.poll(filled).toBe("");
    await expect(page.locator(".call-overlay")).toBeHidden();
});

test("a phone whose clock is days ahead keeps its call: only the server ends it", async ({ page }) => {
    await installCallHarness(page);
    await page.clock.install();
    await page.evaluate(async () => {
        const start = __callAPI.startCall;
        __callAPI.startCall = async (...args) => Object.assign(await start(...args), { state: "active", max_ends_at: new Date(Date.now() - 2 * 86_400_000).toISOString() });
        await __calls.start("audio", { id: "chat-1", display_name: "Maya", accepted_count: 2 });
    });
    await page.clock.runFor(50_000);
    await expect(page.locator(".call-overlay")).toBeVisible();
    await expect(page.locator("[data-call-deadline]")).toBeHidden();
    await page.evaluate(() => { const get = __callAPI.getCall; __callAPI.getCall = async (...args) => ({ ...await get(...args), state: "ended" }); });
    await page.clock.runFor(15_000);
    await expect(page.locator("[data-call-status]")).toHaveText("Call ended");
    await page.clock.runFor(3000);
    await expect(page.locator(".call-overlay")).toBeHidden();
});

test('answering or starting a call quiets the chat first', async ({ page }) => {
    await installCallHarness(page);
    await page.evaluate(() => { window.quiet = 0; addEventListener('valid:call-joining', () => { window.quiet++; }); return __calls.open('incoming-1', { answer: true }); });
    await expect(page.locator('[data-call-active-actions]')).toBeVisible();
    expect(await page.evaluate(() => window.quiet)).toBe(1);
});
