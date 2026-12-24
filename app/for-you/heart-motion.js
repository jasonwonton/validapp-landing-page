import { setRuntimeStyles } from "../runtime-style.js";

// The like's hearts, the same on iPhone (ForYouHeartMotion.swift): one table of
// [ms, value, curve to the next], played by the browser's own animation engine,
// so nothing runs on the page's thread and every element leaves when it ends.
const OUT = "cubic-bezier(.16, .84, .3, 1)";
const SOFT = "cubic-bezier(.4, 0, .4, 1)";
const LIFT = "cubic-bezier(.5, 0, .78, .62)";

/** A double tap's heart: out of its own tip, past full size, squash, then away while it still settles. */
export const POP = Object.freeze({
    ms: 880,
    most: 6,
    leave: 120,
    above: 4,
    scale: [[0, [.3, .3], OUT], [95, [1.22, 1.22], SOFT], [185, [1.08, .9], SOFT], [280, [.98, 1.03], SOFT], [360, [1, 1], LIFT], [880, [1.18, 1.18]]],
    // Parts of the heart's own tilt, plus a last turn the same way.
    turn: [[0, .2, OUT], [95, 1.35, SOFT], [200, .85, SOFT], [300, 1, LIFT], [880, 1]],
    lastTurn: 7,
    rise: [[0, 0, "linear"], [170, 0, LIFT], [880, 1]],
    shown: [[0, 0, "linear"], [25, 1, "linear"], [560, 1, SOFT], [880, 0]],
    bitsAt: 80,
    bitsMs: 420,
});

/** The rail's heart (30 pt there): one shape all along, white in the dip and pink on the way up. */
export const LIKE = Object.freeze({
    ms: 460,
    popAt: 70,
    scale: [[0, 1, SOFT], [70, .66, OUT], [170, 1.26, SOFT], [265, .92, SOFT], [355, 1.04, SOFT], [440, 1]],
    ring: { at: 70, ms: 300, from: .35, size: 1.75, line: .15 },
    bits: { at: 100, ms: 360, from: .5, to: 1.02, size: .13 },
});
export const UNLIKE = Object.freeze({ ms: 200, scale: [[0, 1, SOFT], [80, .84, SOFT], [200, 1]] });

export const reducedMotion = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

const frames = (table, ms, write) => table.map(([at, value, easing = "linear"]) => ({ offset: at / ms, easing, ...write(value) }));
const random = (from, to) => from + Math.random() * (to - from);

const HEART = "M50 89C46 89 43 86.500 40 84C16 65.500 4 49.500 4 30C4 14 16 3 30 3C38.500 3 45.500 7 50 13.500C54.500 7 61.500 3 70 3C84 3 96 14 96 30C96 49.500 84 65.500 60 84C57 86.500 54 89 50 89Z";
let drawn = 0;
// Its own gradient each: hearts leave one by one, and a shared one could leave first.
function heart() {
    const fill = `fy-heart-fill-${drawn += 1}`;
    return `<svg class="fy-heart-shape" viewBox="0 0 100 92" aria-hidden="true" focusable="false"><linearGradient id="${fill}" x1=".35" y1="0" x2=".6" y2="1"><stop class="fy-heart-top"/><stop class="fy-heart-body" offset=".62"/></linearGradient><path d="${HEART}" fill="url(#${fill})"/></svg>`;
}

function add(host, className, html = "") {
    const element = document.createElement("span");
    element.className = className;
    element.innerHTML = html;
    host.append(element);
    return element;
}

/** Bits that fly from a middle, each a little different; `reach` is how far, in px. */
function fly(host, middle, { count, hearts, at, ms, from, to, size, fan = 360, spread = 1 }) {
    for (let index = 0; index < count; index += 1) {
        const angle = ((index + .5 + random(-.2, .2) * spread) / count * fan - 90 - fan / 2) * Math.PI / 180;
        const isHeart = index < hearts;
        const bit = add(host, isHeart ? "fy-heart-bit is-heart" : `fy-heart-bit${index % 2 ? " is-soft" : ""}`, isHeart ? heart() : "");
        const wide = size * (isHeart ? random(1.5, 1.9) : random(.8, 1.15));
        const reach = to * random(1 - .16 * spread, 1 + .08 * spread);
        setRuntimeStyles(bit, { left: `${middle.x - wide / 2}px`, top: `${middle.y - wide / 2}px`, width: `${wide}px`, height: `${wide}px` });
        const place = (distance, scale) => `translate(${Math.cos(angle) * distance}px, ${Math.sin(angle) * distance}px) rotate(${isHeart ? Math.cos(angle) * 24 : 0}deg) scale(${scale})`;
        const move = bit.animate([
            { transform: place(from, .3), opacity: 1, easing: OUT },
            { offset: .55, transform: place(from + (reach - from) * .88, 1), opacity: 1, easing: SOFT },
            { transform: place(reach, .1), opacity: 0 },
        ], { duration: ms, delay: at });
        move.onfinish = move.oncancel = () => bit.remove();
    }
}

/**
 * One more heart on the page, its tip just above `x`, `y`. Each has its own tilt
 * and drift; quick taps lean left and right in turn. Never touches the like.
 */
export function popHeart(host, x, y) {
    if (!host?.animate) return;
    const showing = [...host.querySelectorAll(".fy-heart:not(.is-leaving)")];
    for (const old of showing.slice(0, Math.max(0, showing.length - POP.most + 1))) {
        old.classList.add("is-leaving");
        old.animate({ opacity: 0 }, { duration: POP.leave, fill: "forwards" }).onfinish = () => old.remove();
    }
    const element = add(host, "fy-heart", heart());
    setRuntimeStyles(element, { left: `${Math.round(x)}px`, top: `${Math.round(y - POP.above)}px` });
    if (reducedMotion()) {
        element.animate([{ opacity: 0 }, { opacity: 1, offset: .2 }, { opacity: 1, offset: .65 }, { opacity: 0 }], { duration: 600 }).onfinish = () => element.remove();
        return;
    }
    const side = host.heartSide = -(host.heartSide || (Math.random() < .5 ? 1 : -1));
    const tilt = side * random(7, 18), drift = side * random(14, 32), rise = random(118, 146);
    const timing = { duration: POP.ms, fill: "both" };
    const shape = element.firstElementChild;
    shape.animate(frames(POP.scale, POP.ms, ([wide, tall]) => ({ scale: `${wide} ${tall}` })), timing);
    shape.animate(frames(POP.turn, POP.ms, part => ({ rotate: `${tilt * part}deg` })).map((frame, index, all) => index < all.length - 1 ? frame : { ...frame, rotate: `${tilt + side * POP.lastTurn}deg` }), timing);
    element.animate(frames(POP.rise, POP.ms, part => ({ translate: `${drift * part}px ${-rise * part}px` })), timing);
    element.animate(frames(POP.shown, POP.ms, opacity => ({ opacity })), timing).onfinish = () => element.remove();
    const first = !showing.length;
    fly(host, { x, y: y - POP.above - 44 }, { count: first ? 5 : 2, hearts: first ? 3 : 1, at: POP.bitsAt, ms: POP.bitsMs, from: 34, to: 86, size: 8, fan: 230 });
}

/** The rail's or a comment's heart, on the viewer's own tap: a small party for a like, a quiet dip for an unlike. */
export function likeHeart(icon, liked, { dots = 6, was = "#fff" } = {}) {
    if (!icon?.animate) return;
    for (const old of icon.getAnimations()) old.cancel();
    if (reducedMotion()) {
        icon.animate([{ opacity: .3 }, { opacity: 1 }], { duration: 160 });
        return;
    }
    const table = liked ? LIKE : UNLIKE;
    icon.animate(frames(table.scale, table.ms, scale => ({ scale: String(scale) })), { duration: table.ms });
    // The class has the new color already: the old one holds until the pop.
    const pink = "var(--heart-pink)", rest = liked ? was : pink;
    icon.animate([{ color: rest }, { color: rest, offset: .5 }, {}], { duration: 2 * LIKE.popAt });
    if (!liked) return;
    const size = icon.clientWidth || icon.getBoundingClientRect().width;
    const host = icon.parentElement;
    const at = icon.getBoundingClientRect(), box = host.getBoundingClientRect();
    const middle = { x: at.left - box.left + at.width / 2, y: at.top - box.top + at.height / 2 };
    const ring = add(host, "fy-heart-ring");
    const wide = size * LIKE.ring.size;
    setRuntimeStyles(ring, { left: `${middle.x - wide / 2}px`, top: `${middle.y - wide / 2}px`, width: `${wide}px`, height: `${wide}px` });
    ring.animate([{ transform: `scale(${LIKE.ring.from})`, opacity: 1, easing: OUT }, { transform: "scale(1)", opacity: 0 }],
        { duration: LIKE.ring.ms, delay: LIKE.ring.at }).onfinish = () => ring.remove();
    fly(host, middle, { count: dots, hearts: 0, at: LIKE.bits.at, ms: LIKE.bits.ms, from: size * LIKE.bits.from, to: size * LIKE.bits.to, size: size * LIKE.bits.size, spread: 0, fan: 270 });
}

/** A like's number, already changed: the old one leaves as the new one comes in, up for a like. */
export function rollCount(count, was, up) {
    const box = count?.parentElement;
    if (!count?.animate || reducedMotion() || was === count.textContent) return;
    box.querySelector(".fy-count-was")?.remove();
    for (const old of count.getAnimations()) old.cancel();
    const old = add(box, "fy-count-was");
    old.textContent = was;
    const side = up ? 14 : -14, timing = { duration: 220, delay: up ? LIKE.popAt : 0, fill: "both", easing: "cubic-bezier(.3,.7,.3,1)" };
    old.animate([{ translate: "0 0", opacity: 1 }, { translate: `0 ${-side}px`, opacity: 0 }], timing).onfinish = () => old.remove();
    const move = count.animate([{ translate: `0 ${side}px`, opacity: 0 }, { translate: "0 0", opacity: 1 }], timing);
    move.onfinish = () => move.cancel();
}

/** One light tick, exactly at the pop. */
export function likeTick() {
    setTimeout(() => window.ValidPreferences?.haptic?.("light"), LIKE.popAt);
}
