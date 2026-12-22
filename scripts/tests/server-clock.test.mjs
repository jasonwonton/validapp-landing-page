import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServerClock, measuringFetch, TOLERANCE_MS } from '../../app/server-clock.js';

// A device whose wall clock is `skew` ms off the server's, with controllable
// wall and monotonic clocks.
function device(skew = 0) {
    const state = { server: Date.UTC(2026, 11, 16, 18, 0, 0), mono: 1_000 };
    const clock = createServerClock({ wall: () => state.server + skew, monotonic: () => state.mono });
    const advance = (ms) => { state.server += ms; state.mono += ms; };
    // A round trip of `rtt` ms whose server stamp is taken at its midpoint.
    const roundTrip = (rtt, extra = {}) => {
        const sentAt = state.mono;
        advance(rtt / 2);
        const serverTime = state.server;
        advance(rtt / 2);
        return clock.record({ serverTime, sentAt, receivedAt: state.mono, ...extra });
    };
    return { state, clock, advance, roundTrip };
}

const headers = (values) => ({ headers: new Headers(values) });

test('a clock 60 s fast is corrected to the server time', () => {
    const { state, clock, roundTrip } = device(60_000);
    assert.equal(clock.measured(), false);
    assert.equal(clock.correction(), 0);
    assert.equal(roundTrip(200), true);
    assert.equal(Math.round(clock.offset()), -60_000);
    assert.equal(Math.round(clock.now()), state.server);
    // A deadline 45 s ahead on the server is 45 s ahead here too.
    assert.equal(Math.round(clock.measuredMillisecondsUntil(state.server + 45_000)), 45_000);
});

test('a clock 60 s slow is corrected to the server time', () => {
    const { state, clock, roundTrip } = device(-60_000);
    roundTrip(120);
    assert.equal(Math.round(clock.offset()), 60_000);
    assert.equal(Math.round(clock.now()), state.server);
});

test('an offset under the tolerance is measured but not applied', () => {
    const { state, clock, roundTrip } = device(3_000);
    roundTrip(100);
    assert.equal(clock.measured(), true);
    assert.equal(Math.round(clock.offset()), -3_000);
    assert.equal(clock.correction(), 0);
    assert.equal(clock.now(), state.server + 3_000);
    assert.ok(TOLERANCE_MS === 5_000);
});

test('a round trip over 4 s is discarded, and a worse sample never replaces a better one', () => {
    const { clock, roundTrip, state } = device(30_000);
    assert.equal(roundTrip(4_500), false);
    assert.equal(clock.measured(), false);
    assert.equal(roundTrip(1_000), true);
    // A slower trip whose stamp is 400 ms late: kept out by its uncertainty.
    const sentAt = state.mono; state.mono += 3_000; state.server += 3_000;
    assert.equal(clock.record({ serverTime: state.server - 1_100, sentAt, receivedAt: state.mono }), false);
    assert.equal(Math.round(clock.offset()), -30_000);
    // A faster one replaces it.
    assert.equal(roundTrip(50), true);
});

test('an offset over a day is distrusted', () => {
    const { clock, roundTrip } = device(2 * 86_400_000);
    assert.equal(roundTrip(100), false);
    assert.equal(clock.measured(), false);
});

test('changing the clock or sleeping (clocks drift apart) drops the sample', () => {
    const { clock, roundTrip, state } = device(60_000);
    roundTrip(100);
    state.server += 10_000; // wall moves, monotonic does not (paused during sleep)
    assert.equal(clock.measured(), false);
    assert.equal(clock.correction(), 0);
});

test('only responses fresh from the server are sampled', () => {
    const { clock, state } = device(47_000);
    const stamp = String(state.server / 1000);
    const at = { sentAt: state.mono - 100, receivedAt: state.mono };
    // A read that may have come from the HTTP cache.
    assert.equal(clock.observe(headers({ 'x-server-now': stamp }), { method: 'GET', ...at }), false);
    // Served by a shared cache (Age > 0), even with no-store on our side.
    assert.equal(clock.observe(headers({ 'x-server-now': stamp, age: '30' }), { method: 'GET', cache: 'no-store', ...at }), false);
    // Opaque responses have no readable headers.
    assert.equal(clock.observe({ type: 'opaque', headers: new Headers() }, { method: 'POST', ...at }), false);
    assert.equal(clock.measured(), false);
    // A write always reached the server.
    assert.equal(clock.observe(headers({ 'x-server-now': stamp }), { method: 'POST', ...at }), true);
    assert.ok(Math.abs(clock.offset() + 47_000) <= 50, String(clock.offset()));
});

test('a no-store read with only a Date header (0–2 s behind) measures to within a second', () => {
    const { clock, state } = device(-47_000);
    for (const behind of [0, 999, 1_500, 1_999]) {
        clock.reset();
        const date = new Date(Math.floor((state.server - behind) / 1000) * 1000).toUTCString();
        assert.equal(clock.observe(headers({ date }), { method: 'GET', cache: 'no-store', sentAt: state.mono - 80, receivedAt: state.mono }), true);
        assert.ok(Math.abs(clock.offset() - 47_000) <= 1_050, `${behind}: ${clock.offset()}`);
    }
    // A Date sample counts as a 2 s window: an X-Server-Now one on a slower trip still wins.
    clock.observe(headers({ 'x-server-now': String(state.server / 1000) }), { method: 'POST', sentAt: state.mono - 1_800, receivedAt: state.mono });
    assert.ok(Math.abs(clock.offset() - 47_000 - 900) <= 50, String(clock.offset()));
    // X-Server-Now wins over Date when both are sent.
    clock.reset();
    clock.observe(headers({ date: 'Wed, 16 Dec 2026 00:00:00 GMT', 'x-server-now': String(state.server / 1000) }), { method: 'POST', sentAt: state.mono - 80, receivedAt: state.mono });
    assert.ok(Math.abs(clock.offset() - 47_000) <= 50, String(clock.offset()));
    // Nothing usable: no sample.
    clock.reset();
    assert.equal(clock.observe(headers({}), { method: 'POST', sentAt: 0, receivedAt: 1 }), false);
});

test('measuringFetch records the response and returns it untouched', async () => {
    const recorded = [];
    const clock = { observe: (response, details) => { recorded.push(details); return true; } };
    const response = new Response('{}', { headers: { 'x-server-now': '1800000000' } });
    const fetcher = measuringFetch(async () => response, clock);
    assert.equal(await fetcher('/api/v1/x', { method: 'POST', cache: 'no-store' }), response);
    assert.equal(recorded.length, 1);
    assert.equal(recorded[0].method, 'POST');
    assert.equal(recorded[0].cache, 'no-store');
    assert.ok(recorded[0].receivedAt >= recorded[0].sentAt);
    const failing = measuringFetch(async () => response, { observe() { throw new Error('boom'); } });
    assert.equal(await failing('/x'), response);
});
