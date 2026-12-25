// How much a round asks of the phone. Drawing and recording the big picture take turns with
// reading the camera, so on a slow phone they leave too little for it, and hands go unseen.
export const FULL = { size: 1, drawEvery: 0, recordFps: 30, bitrate: 3000000 };
/** Three quarters the size, 30 drawings a second and 24 in the video. */
export const LIGHT = { size: .75, drawEvery: 30, recordFps: 24, bitrate: 2000000 };
/** Half the size: a softer video, on phones where the game would not work at all otherwise. */
export const LIGHTEST = { size: .5, drawEvery: 30, recordFps: 20, bitrate: 1200000 };
const SLOW_LOOK_MS = 45, SLOWEST_LOOK_MS = 250, SLOW_SCREEN_MS = 22;

/** `lookMs` is the processor's time for one look, and `screenMs` the time between two pictures on the screen. */
export const effortFor = ({ lookMs = 0, screenMs = 0 }) => lookMs > SLOWEST_LOOK_MS ? LIGHTEST : lookMs > SLOW_LOOK_MS || screenMs > SLOW_SCREEN_MS ? LIGHT : FULL;
