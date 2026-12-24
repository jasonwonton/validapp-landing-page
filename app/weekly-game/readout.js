// One small line about the reader after a round, on the private test address only (or with
// ?readout=1): how often it looked, with which chip, and how the two chips did side by side.
import { middle } from './reader-chip.js';

export const wantsReadout = () => location.hostname.startsWith('staging.') || new URLSearchParams(location.search).has('readout');

const ms = value => `${Math.round(value)} ms`;

export class Readout {
    constructor(tracker, now, size) { this.tracker = tracker; this.size = size; this.from = now; this.looks = tracker?.total ?? 0; this.pictures = 0; }
    drew() { this.pictures++; }
    line(now) {
        const seconds = (now - this.from) / 1000, { tracker } = this, said = [`${Math.round(this.pictures / seconds)} pictures a second`];
        if (tracker) {
            const looks = tracker.total - this.looks, mine = tracker.looks, { cpu, gpu, apart } = tracker.tried ?? {};
            said.unshift(`${(looks / seconds).toFixed(1)} looks a second`, tracker.chip === 'GPU' ? 'graphics chip' : 'processor', `${mine.length ? ms(middle(mine)) : '?'} a look`);
            if (gpu) said.push(`side by side: processor ${ms(cpu)}, graphics ${ms(gpu)}, ${(apart * 100).toFixed(1)}% apart`);
        }
        said.push(`video ${Math.round(this.size * 720)} wide`);
        return said.join(' · ');
    }
}
