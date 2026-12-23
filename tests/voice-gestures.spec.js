import { test, expect } from '@playwright/test';

async function openRoom(page) {
    await page.addInitScript(() => {
        window.voiceStops = 0;
        const stream = {getTracks: () => [{stop() { voiceStops++; }}]};
        Object.defineProperty(navigator, 'mediaDevices', {configurable:true,value:{getUserMedia: async () => stream}});
        class Recorder extends EventTarget {
            static isTypeSupported(type) { return type.startsWith('audio/mp4'); }
            constructor(stream) { super(); this.stream = stream; this.state = 'inactive'; }
            start() { this.state = 'recording'; }
            stop() { this.state = 'inactive'; this.dispatchEvent(new MessageEvent('dataavailable', {data:new Blob(['voice'], {type:'audio/mp4'})})); this.dispatchEvent(new Event('stop')); }
        }
        Object.defineProperty(window, 'MediaRecorder', {value:Recorder,configurable:true});
    });
    await page.goto('/app/?demo=1&signin=1');
    await page.getByRole('button', {name:/^sign in$/i}).click();
    await page.getByRole('button', {name:'Chats',exact:true}).click();
    await page.getByRole('button', {name:/Noah Williams/}).click();
}
async function hold(page) {
    const mic = page.locator('.chat-mic-button');
    await expect(mic).toBeVisible();
    await expect(mic).toBeEnabled();
    const box = await mic.boundingBox();
    expect(box).not.toBeNull();
    const point = {x:box.x + box.width / 2,y:box.y + box.height / 2};
    await page.mouse.move(point.x,point.y); await page.mouse.down();
    await expect(page.getByRole('button', {name:'Stop recording and preview'})).toBeVisible();
    return point;
}
test('hold release creates an unsent preview with a custom player and waveform', async ({page}) => {
    await openRoom(page); await hold(page); await page.mouse.up();
    await expect(page.locator('.chat-voice-player')).toBeVisible();
    await expect(page.locator('.chat-voice-player .chat-voice-wave')).toBeVisible();
    await expect(page.locator('[data-send-voice]')).toBeEnabled();
    // The preview card's labeled row (ChatVoicePreviewComposer).
    await expect(page.locator('.chat-voice-preview-actions')).toContainText('Delete');
    await expect(page.locator('.chat-voice-preview-actions')).toContainText('Record again');
    await page.screenshot({path: test.info().outputPath('voice-preview.png')});
    await page.getByRole('button', {name:'Delete', exact:true}).click();
    await expect(page.locator('.chat-voice-inline')).toBeHidden();
});
test('slide left discards without sending and releases microphone tracks', async ({page}) => {
    await openRoom(page); const point = await hold(page);
    await page.mouse.move(point.x - 100,point.y); await page.mouse.up();
    await expect(page.locator('.chat-voice-inline')).toBeHidden();
    expect(await page.evaluate(() => voiceStops)).toBeGreaterThan(0);
    await expect(page.locator('.chat-voice-player')).toBeHidden();
});
test('slide up locks recording until explicit stop; keyboard toggle remains available', async ({page}) => {
    await openRoom(page); const point = await hold(page);
    await page.mouse.move(point.x,point.y - 90); await page.mouse.up();
    await expect(page.locator('.chat-voice-hint')).toHaveText("Locked · tap stop when you're done");
    await page.screenshot({path: test.info().outputPath('voice-locked.png')});
    await expect(page.getByRole('button', {name:'Stop recording and preview'})).toBeVisible();
    await page.getByRole('button', {name:'Stop recording and preview'}).click();
    await expect(page.locator('.chat-voice-player')).toBeVisible();
    await page.getByRole('button', {name:'Delete', exact:true}).click();
    await page.locator('.chat-mic-button').press('Enter');
    await expect(page.getByRole('button', {name:'Stop recording and preview'})).toBeVisible();
});

function wav(seconds) {
    const rate = 8000, frames = rate * seconds, file = Buffer.alloc(44 + frames * 2);
    file.write('RIFF', 0); file.writeUInt32LE(36 + frames * 2, 4); file.write('WAVEfmt ', 8); file.writeUInt32LE(16, 16); file.writeUInt16LE(1, 20); file.writeUInt16LE(1, 22);
    file.writeUInt32LE(rate, 24); file.writeUInt32LE(rate * 2, 28); file.writeUInt16LE(2, 32); file.writeUInt16LE(16, 34); file.write('data', 36); file.writeUInt32LE(frames * 2, 40);
    for (let i = 0; i < frames; i++) file.writeInt16LE(Math.round(Math.sin(i / 3) * 20000 * (i / frames)), 44 + i * 2);
    return file;
}
test('a note draws its real sound while it plays, one speed serves every note, and a note that will not play says so', async ({page}) => {
    await page.route('**/note.wav', route => route.fulfill({contentType:'audio/wav', body:wav(6)}));
    await page.route('**/gone.wav', route => route.fulfill({status:404}));
    await page.goto('/app/?demo=1&signin=1');
    await page.evaluate(async () => {
        const {DemoAPI} = await import('/app/demo-api.js');
        const get = DemoAPI.prototype.getChatMessages;
        DemoAPI.prototype.getChatMessages = async function(...args) {
            const page = await get.apply(this, args);
            const note = {...page.items[0], kind:'audio', body:null, audio_duration_ms:6000, viewer_is_sender:false, created_at:new Date().toISOString()};
            page.items.push({...note, id:'3f2a7c10-9b1e-4d55-8a77-0c1d2e3f4a5b', room_sequence:900, audio_url:'/note.wav'}, {...note, id:'aa0a7c10-9b1e-4d55-8a77-0c1d2e3f4a99', room_sequence:901, audio_url:'/gone.wav'});
            return page;
        };
    });
    await page.getByRole('button', {name:/^sign in$/i}).click();
    await page.getByRole('button', {name:'Chats',exact:true}).click();
    await page.getByRole('button', {name:/Noah Williams/}).click();
    const notes = page.locator('.chat-audio-message');
    await expect(notes).toHaveCount(2);
    const bars = notes.first().locator('.is-played path');
    const before = await bars.getAttribute('d');
    await notes.first().getByRole('button', {name:'Play voice message'}).click();
    await expect(notes.first().getByRole('button', {name:'Pause voice message'})).toBeVisible();
    await expect.poll(() => bars.getAttribute('d')).not.toBe(before);
    await notes.first().getByRole('button', {name:/Playback speed/}).click();
    await expect(notes.last().getByRole('button', {name:'Playback speed 1.5×'})).toBeVisible();
    await notes.last().locator('[data-voice-toggle]').click();
    await expect(notes.last()).toContainText('Playback failed. Tap to retry.');
});

const setHidden = (page, hidden) => page.evaluate(value => {
    Object.defineProperty(document, 'hidden', {configurable:true, get:() => value});
    document.dispatchEvent(new Event('visibilitychange'));
}, hidden);
test('leaving the app turns a running recording into its preview and keeps a finished one', async ({page}) => {
    await openRoom(page); await hold(page); await page.waitForTimeout(300);
    await setHidden(page, true);
    await setHidden(page, false);
    await page.mouse.up();
    await expect(page.locator('.chat-voice-player')).toBeVisible();
    expect(await page.evaluate(() => voiceStops)).toBeGreaterThan(0);
    await setHidden(page, true);
    await setHidden(page, false);
    await expect(page.locator('.chat-voice-player')).toBeVisible();
    await expect(page.locator('[data-send-voice]')).toBeEnabled();
});
test('leaving the app while the microphone is still being asked for gives the recording up', async ({page}) => {
    await openRoom(page);
    await page.evaluate(() => {
        const grant = navigator.mediaDevices.getUserMedia;
        navigator.mediaDevices.getUserMedia = () => new Promise(resolve => { window.grantMic = () => resolve(grant()); });
    });
    await page.locator('.chat-mic-button').press('Enter');
    await setHidden(page, true);
    await setHidden(page, false);
    await page.evaluate(() => grantMic());
    await expect(page.locator('.chat-composer textarea')).toBeVisible();
    await expect(page.locator('.chat-voice-inline')).toBeHidden();
    await expect.poll(() => page.evaluate(() => voiceStops)).toBe(1);
});
test('a recording that cannot start turns the microphone off again', async ({page}) => {
    await openRoom(page);
    await page.evaluate(() => { MediaRecorder.prototype.start = () => { throw new DOMException('no', 'NotSupportedError'); }; });
    await page.locator('.chat-mic-button').focus();
    await page.keyboard.press('Enter');
    await expect(page.locator('.chat-voice-status')).toHaveText('This browser doesn’t support that yet.');
    expect(await page.evaluate(() => voiceStops)).toBe(1);
});
async function openNotes(page, url) {
    await openRoom(page);
    await page.getByRole('button', {name:'Back to chats'}).click();
    await page.evaluate(async first => {
        const {DemoAPI} = await import('/app/demo-api.js');
        const get = DemoAPI.prototype.getChatMessages;
        window.noteURL = first; window.noteReads = 0;
        DemoAPI.prototype.getChatMessages = async function(...args) {
            const page = await get.apply(this, args);
            if (args[2]?.limit === 1) window.noteReads++;
            page.items.push({...page.items[0], id:'3f2a7c10-9b1e-4d55-8a77-0c1d2e3f4a5b', room_sequence:900, kind:'audio', body:null, audio_url:window.noteURL, audio_duration_ms:20000, viewer_is_sender:false, created_at:new Date().toISOString()});
            return page;
        };
    }, url);
    await page.getByRole('button', {name:/Noah Williams/}).click();
    await expect(page.locator('.chat-audio-message')).toHaveCount(1);
}
test('an expired note plays from a fresh link on every tap that needs one, and a dead one asks once per tap', async ({page}) => {
    const dead = new Set(['one']);
    await page.route('**/note.wav?*', route => dead.has(new URL(route.request().url()).searchParams.get('link'))
        ? route.fulfill({status:403}) : route.fulfill({contentType:'audio/wav', headers:{'cache-control':'no-store'}, body:wav(20)}));
    await openNotes(page, '/note.wav?link=one');
    const note = page.locator('.chat-audio-message');
    const reads = () => page.evaluate(() => noteReads);
    await page.evaluate(() => { noteURL = '/note.wav?link=two'; });
    await note.locator('[data-voice-toggle]').click();
    await expect(note.getByRole('button', {name:'Pause voice message'})).toBeVisible();
    expect(await reads()).toBe(1);
    // Another quarter of an hour later the second link is gone too.
    dead.add('two');
    await page.evaluate(() => { noteURL = '/note.wav?link=three'; const audio = document.querySelector('.chat-audio-message audio'); audio.pause(); audio.load(); });
    await note.locator('[data-voice-toggle]').click();
    await expect(note.getByRole('button', {name:'Pause voice message'})).toBeVisible();
    expect(await reads()).toBe(2);
    dead.add('three');
    await page.evaluate(() => { const audio = document.querySelector('.chat-audio-message audio'); audio.pause(); audio.load(); });
    await note.locator('[data-voice-toggle]').click();
    await expect(note).toContainText('Playback failed. Tap to retry.');
    await page.waitForTimeout(500);
    expect(await reads()).toBe(3);
});
for (const [name, leave] of [
    ['leaving the room', page => page.getByRole('button', {name:'Back to chats'}).click()],
    ['starting to record', page => page.locator('.chat-mic-button').press('Enter')],
    ['joining a call', page => page.evaluate(() => { window.dispatchEvent(new Event('valid:call-joining')); })],
]) test(`${name} stops a playing note`, async ({page}) => {
    await page.route('**/note.wav?*', route => route.fulfill({contentType:'audio/wav', body:wav(20)}));
    await openNotes(page, '/note.wav?link=one');
    await page.locator('[data-voice-toggle]').click();
    await expect(page.getByRole('button', {name:'Pause voice message'})).toBeVisible();
    await page.evaluate(() => { window.playing = document.querySelector('.chat-audio-message audio'); });
    await leave(page);
    await expect.poll(() => page.evaluate(() => window.playing?.paused ?? true).catch(() => false)).toBe(true);
});
