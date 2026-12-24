// The hand reader looks for each hand near where it last was. On a slow phone a moving
// hand has gone by the next look, so every other look finds nothing. The body reader is
// less exact but finds both hands in one go, so it takes over there.
export const LOOKS_TO_JUDGE = 5, SLOW_LOOK_MS = 100;

/** Tell it how long each look that found both hands took. True once, if the middle one of the first few was slow. */
export function slowPhone() {
    const looks = [];
    return ms => looks.length < LOOKS_TO_JUDGE && looks.push(ms) === LOOKS_TO_JUDGE
        && [...looks].sort((a, b) => a - b)[LOOKS_TO_JUDGE >> 1] > SLOW_LOOK_MS;
}
