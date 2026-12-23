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
