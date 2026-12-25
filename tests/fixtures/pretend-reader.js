/** A resting face and one hand, as the camera games' reader reports them, and a note of every camera stream. A test that needs
 *  two hands says where they are with `window.pairAt`. */
export async function pretendReader(page) {
    await page.addInitScript(() => {
        const Native = window.Worker; window.readers = 0;
        const points = () => { const p = new Float32Array(956).fill(.5), tall = 9 / 16, put = (i, x, y) => { p[i * 2] = x; p[i * 2 + 1] = y; }, eye = (ids, at) => ids.forEach((id, k) => { const a = k / 16 * Math.PI * 2; put(id, at - Math.cos(a) * .04, .4 + Math.sin(a) * .012 * tall); }); eye([33, 7, 163, 144, 145, 153, 154, 155, 133, 173, 157, 158, 159, 160, 161, 246], .42); eye([362, 382, 381, 380, 374, 373, 390, 249, 263, 466, 388, 387, 386, 385, 384, 398], .58); put(10, .5, .4 - .12 * tall); put(2, .5, .4 + .12 * tall); put(1, .5, .4 + .09 * tall); return p; };
        window.Worker = class {
            constructor(url, options) { if (!String(url).includes('/assets/weekly-game/tracker-')) return new Native(url, options); window.readers++; }
            postMessage(data) { if (this.closed) return; if (data.type === 'init') { this.asks = data; setTimeout(() => this.onmessage?.({ data: { type: 'ready' } }), 0); return; } data.image.close(); const x = .5 + .3 * Math.sin(data.timestamp / 200); setTimeout(() => { if (!this.closed) this.onmessage?.({ data: { type: 'sample', timestamp: data.timestamp, pair: window.pairAt?.(data.timestamp) ?? null, hands: window.pairAt?.(data.timestamp) ?? (this.asks.hands ? [x, .5] : []), face: this.asks.face ? { points: points(), jaw: 0 } : undefined } }); }, 4); }
            terminate() { this.closed = true; }
        };
        window.streams = []; window.asked = []; const original = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
        navigator.mediaDevices.getUserMedia = async c => { window.asked.push(c); const s = await original(c); window.streams.push(s); return s; };
    });
}
