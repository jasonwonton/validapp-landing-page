// For You profiles' photos, as the iPhone keeps them (ForYouProfilePhotos.swift):
// one copy of each profile's newest photo, whichever post, comment or list asked
// for it, so a creator's photo is fetched once a session and is there at once
// the next time. In memory only, and gone at sign-out.
//
// view.js writes <valid-photo>, which draws itself when it reaches the page:
// - a photo already held is drawn at once, with no request;
// - one on screen is fetched when the page has stopped moving;
// - the next posts' (`photosFor`) once the clip on screen plays and its
//   neighbours have their opening, so a photo never takes the link from a clip;
// - a photo that fails is tried once more with a fresh link. Then the person icon
//   stands in until it is next looked at, after a wait that grows. Nothing polls.

import { serverClock } from "../server-clock.js";
import { readCards } from "./api.js";
import { createMediaKeys, linkExpiry } from "./contract.js";
import { isAltOwner } from "./model.js";

const TAG = "valid-photo";
const HOST = "https://stories.validappcdn.com";
const MOST_PHOTOS = 200;
const MOST_BYTES = 6 * 1024 * 1024;
const MOST_PEOPLE = 1000;
const READS = 3;
const READ_MS = 10_000;
// Still for this long: a swipe or a fling is over.
const STILL_MS = 150;
// The neighbours' clips go first, but not for longer than this.
const CLIPS_FIRST_MS = 3000;
// One call asks for the photos of this many posts (the server's most is 10),
// those whose link ends within a minute included.
const BATCH = 10;
const SOON_MS = 60_000;
const AGAIN_MS = 1000;
const WAIT_MS = 2000;
const LONGEST_WAIT_MS = 120_000;

// By profile, least recently drawn first: { id, link, copy, ended, doubted, reading, faces }.
const people = new Map();
// Failures in a row, by profile or address: { count, until }.
const waits = new Map();
// What to fetch next: a profile, and whether it is on screen.
const line = new Map();
const near = new Set();
const asked = new Set();
// Public pictures that loaded: the browser has them, so they are drawn at once.
const loaded = new Set();
const feeds = new Map();
const places = new Map();
const keys = createMediaKeys();
let viewer = null, headers = null;
let held = 0, bytes = 0, reads = 0, visit = 0;
let readProfile = null;
let blank = "";
let timer = null, frame = null, movedAt = -Infinity;
let onPage, inList;

const wait = ms => new Promise(resolve => setTimeout(resolve, ms));

// ---- what the server says ----------------------------------------------------

function linkOf(owner) {
    let url;
    try { url = new URL(owner?.avatar_url); } catch { return null; }
    const id = url.searchParams.get("i"), tag = url.searchParams.get("v");
    if (url.origin !== HOST || !id || !tag) return null;
    const key = Object.entries(owner.avatar_request_headers || {}).find(([name]) => /^x-valid-media-key$/i.test(name))?.[1];
    const ends = linkExpiry(url.href);
    if (!ends) return null;
    return { id, tag, url: url.href, path: url.pathname, ends, version: owner.avatar_version,
        headers: typeof key === "string" && key ? { "x-valid-media-key": key } : null };
}

const endsWithin = (link, ms = 0) => link.ends - serverClock.now() <= ms;
/** Its photo isn't here: never fetched, changed, or to be asked for again. */
const lacks = person => person.link ? person.copy?.path !== person.link.path : person.doubted;

/**
 * Notes a profile's link. The one that ends last is the newest, whatever order
 * they are drawn in; of two that end together, the server's latest answer (`fresh`).
 */
function note(owner, fresh = false) {
    const link = linkOf(owner);
    if (!link) return null;
    // Links name their viewer: another account's never share a page.
    if (viewer !== link.tag) {
        clearPhotos();
        viewer = link.tag;
    }
    headers = link.headers || headers;
    let person = people.get(link.id);
    if (!person) {
        people.set(link.id, person = { id: link.id, link: null, copy: null, ended: 0, doubted: false, reading: false, faces: new Set() });
        for (const [id, { copy, faces, reading }] of people) {
            if (people.size <= MOST_PEOPLE) break;
            if (!copy && !faces.size && !reading) people.delete(id);
        }
    }
    const last = person.link?.ends || 0;
    if (link.ends > person.ended && link.url !== person.link?.url && (link.ends > last || (fresh && link.ends === last))) {
        if (person.link?.path !== link.path) waits.delete(person.id);
        person.link = link;
        person.doubted = false;
    }
    return person;
}

/**
 * A fresh answer about a profile: its new link, or that it has no photo now.
 * `held` is the post kept in a list, which gets the new photo fields.
 */
export function photoAnswered(owner, held = null) {
    if (!owner) return;
    if (held?.owner && (owner.avatar_url || owner.has_avatar === false)) {
        const { has_avatar, avatar_version, avatar_url, avatar_request_headers } = owner;
        held.owner = { ...held.owner, has_avatar, avatar_version, avatar_url, avatar_request_headers };
    }
    if (owner.has_avatar === false && !owner.avatar_url) return end(owner.user_id ?? owner.id);
    const person = note(owner, true);
    // One that failed waits to be looked at again, unless this is another photo.
    if (person && lacks(person) && !person.reading && !waits.has(person.id)) look(person.faces);
}

/** This profile's photo is over: removed, or its owner blocked. Links from before stay dead. */
function end(id, doubted = false) {
    const person = people.get(id);
    if (!person) return;
    person.ended = Math.max(person.ended, person.link?.ends || 0);
    person.link = null;
    person.doubted = doubted;
    line.delete(person);
    drop(person);
    for (const face of person.faces) draw(face);
}

/** A post of theirs is gone: the server is asked again before their photo is next shown. */
export function photoDoubted(owner) {
    end(owner?.user_id, true);
    look(people.get(owner?.user_id)?.faces || []);
}

/** Sign-out, or another account. */
export function clearPhotos() {
    visit++;
    const gone = [...people.values()];
    people.clear();
    for (const store of [waits, line, asked, loaded]) store.clear();
    for (const person of gone) {
        person.stop?.abort();
        drop(person);
        for (const face of person.faces) draw(face);
    }
    viewer = headers = null;
    keys.reset();
}

/** The photo itself where it is already held (the full-screen viewer), else nothing. */
export const heldPhoto = owner => people.get(linkOf(owner)?.id)?.copy?.src || null;

// ---- markup ------------------------------------------------------------------

/** What a <valid-photo> of this owner carries: a profile's id, or a public picture's own address. */
export function photoOf(owner) {
    const url = owner?.avatar_url || owner?.profile_picture_url;
    if (url) {
        const person = note(owner);
        return person ? { name: "data-photo", value: person.id } : { name: "data-src", value: url };
    }
    // Some lists name only the photo's version: shown where it is already here.
    const person = owner?.has_avatar && people.get(owner.user_id ?? owner.id);
    return person?.copy && person.link?.version === owner.avatar_version ? { name: "data-photo", value: person.id } : null;
}

export function photoBlank(markup) { blank = markup; }

// ---- drawing -----------------------------------------------------------------

function picture(src) {
    const image = new Image(96, 96);
    image.className = "fy-avatar-image";
    image.alt = "";
    image.decoding = "async";
    image.referrerPolicy = "no-referrer";
    image.src = src;
    return image;
}

function draw(face) {
    const person = people.get(face.dataset.photo);
    if (person?.copy) {
        const { copy } = person;
        people.delete(person.id);
        people.set(person.id, person);
        const shown = face.querySelector("img");
        if (shown?.src === copy.src) return;
        const image = picture(copy.src);
        if (!shown) return face.replaceChildren(image);
        // The picture on screen stays until the new one can take its place.
        return image.decode().catch(() => null).then(() => {
            if (person.copy === copy && face.isConnected) face.replaceChildren(image);
        });
    }
    if (face.dataset.src) {
        if (loaded.has(face.dataset.src)) drawPublic(face);
        else if (!face.firstChild && waits.has(face.dataset.src)) face.innerHTML = blank;
    } else if (!person?.link && !person?.doubted) face.innerHTML = blank;
    else if (waits.has(person.id) && (person.doubted || !face.querySelector("img"))) face.innerHTML = blank;
}

/** A public picture (a classmate's) is the browser's and the worker's to keep, so its <img> asks for it. */
function drawPublic(face) {
    const { src } = face.dataset;
    if (face.querySelector("img")) return;
    const image = picture(src);
    let tries = 0;
    image.onload = () => {
        waits.delete(src);
        if (loaded.size >= MOST_PEOPLE) loaded.clear();
        loaded.add(src);
    };
    image.onerror = () => {
        if (!face.contains(image)) return;
        if (!tries++) return void setTimeout(() => { if (face.contains(image)) image.src = src; }, AGAIN_MS);
        loaded.delete(src);
        failed(src);
        face.innerHTML = blank;
    };
    face.replaceChildren(image);
}

function connected(face) {
    start();
    people.get(face.dataset.photo)?.faces.add(face);
    draw(face);
    const page = face.closest("[data-fy-page]");
    (page ? onPage : inList).observe(face);
    if (page) turn();
}

function disconnected(face) {
    onPage.unobserve(face);
    inList.unobserve(face);
    near.delete(face);
    asked.delete(face);
    people.get(face.dataset.photo)?.faces.delete(face);
}

// ---- whose turn it is --------------------------------------------------------

function start() {
    if (onPage) return;
    const seen = entries => {
        for (const { target, isIntersecting } of entries) {
            if (!isIntersecting) near.delete(target);
            else if (target.isConnected) {
                near.add(target);
                asked.add(target);
            }
        }
        if (asked.size) turn();
    };
    onPage = new IntersectionObserver(seen);
    // scrollMargin: a list inside a scrolling sheet starts a little ahead too.
    inList = new IntersectionObserver(seen, { rootMargin: "200px 0px", scrollMargin: "200px 0px" });
    document.addEventListener("scroll", () => { movedAt = performance.now(); }, { capture: true, passive: true });
    // Back in the app, or online again: what is on screen gets another look.
    const back = () => { if (!document.hidden) look(near); };
    document.addEventListener("visibilitychange", back);
    window.addEventListener("online", back);
    window.addEventListener("valid:for-you-owner-blocked", ({ detail }) => end(detail?.profileId));
}

function look(faces) {
    for (const face of faces) if (near.has(face)) asked.add(face);
    if (faces.size) turn();
}

function turn(ms = 0) {
    clearTimeout(timer);
    // On a slow phone the news that it still moves comes with the next frame.
    timer = setTimeout(() => {
        frame ||= requestAnimationFrame(() => {
            frame = null;
            takeTurns();
        });
    }, ms);
}

function takeTurns() {
    const now = performance.now();
    if (movedAt + STILL_MS > now) return turn(movedAt + STILL_MS - now);
    let next = Infinity;
    for (const face of asked) {
        const until = waits.get(face.dataset.photo || face.dataset.src)?.until || 0;
        // Looked at before its wait is over: once, when it is.
        if (until > now) { next = Math.min(next, until - now); continue; }
        asked.delete(face);
        if (near.has(face)) want(face, true);
    }
    for (const [root, feed] of feeds) next = Math.min(next, takeAhead(root, feed, now));
    if (next < Infinity) turn(next);
    pump();
}

function want(face, onScreen) {
    if (face.dataset.src) return drawPublic(face);
    const person = people.get(face.dataset.photo);
    if (!person || person.reading || !lacks(person)) return;
    line.set(person, onScreen || line.get(person) || false);
}

/** The next posts' photos: how long until it is worth asking again, or Infinity. */
function takeAhead(root, feed, now) {
    const post = feed.active();
    const page = post && !document.hidden && root.querySelector(`[data-fy-page="${CSS.escape(post.id)}"]`);
    if (!page) return Infinity;
    const faces = [...root.querySelectorAll(TAG)].filter(face => {
        if (!(page.compareDocumentPosition(face) & Node.DOCUMENT_POSITION_FOLLOWING)) return false;
        if (near.has(face) || waits.has(face.dataset.photo || face.dataset.src)) return false;
        const person = people.get(face.dataset.photo);
        return face.dataset.src ? !face.firstChild : person && !person.reading && !line.has(person) && lacks(person);
    });
    if (!faces.length) return Infinity;
    if (page.querySelector(".fy-media-video")) {
        const clip = page.querySelector("video");
        if (!clip || clip.paused || clip.readyState < 3) { feed.playing = null; return Infinity; }
        if (feed.playing?.post !== post) feed.playing = { post, since: now };
        const starting = [...root.querySelectorAll("video")].some(video => video.networkState === 2 && video.readyState < 2);
        const left = feed.playing.since + CLIPS_FIRST_MS - now;
        if (starting && left > 0) return left;
    }
    for (const face of faces) want(face, false);
    return Infinity;
}

function pump() {
    while (reads < READS && line.size) {
        const [person] = [...line].find(([, onScreen]) => onScreen) || line.entries().next().value;
        line.delete(person);
        // Swiped past before its turn came.
        if (!person.faces.size) continue;
        reads++;
        person.reading = true;
        const path = person.link?.path;
        void read(person).finally(() => {
            reads--;
            person.reading = false;
            // Changed while it was read.
            if (person.link?.path !== path) look(person.faces);
            pump();
        });
    }
}

// ---- fetching ----------------------------------------------------------------

async function read(person) {
    const started = visit;
    const current = () => started === visit && lacks(person);
    let renewed = false;
    for (let tries = 0; tries < 2; tries++) {
        // Nobody is looking any more.
        if (!person.faces.size) return;
        const before = person.link;
        if (renewed) await wait(AGAIN_MS);
        else if (tries || !before || endsWithin(before)) {
            renewed = true;
            await renew(person);
            const { link } = person;
            if (current() && (!link || (link === before && endsWithin(link)))) break;
        }
        if (!current()) return;
        const { link } = person;
        const blob = link && await fetchPhoto(person, link, tries > 0);
        if (!current()) return;
        if (blob) return keep(person, link, blob);
    }
    failed(person.id);
    for (const face of person.faces) {
        // Whoever looked while it was tried has their answer.
        asked.delete(face);
        draw(face);
    }
}

/** The bytes, or null. It goes through the service worker, which has the viewer's key or passes this one on. */
async function fetchPhoto(person, link, again) {
    const stop = person.stop = new AbortController();
    const late = setTimeout(() => stop.abort(), READ_MS);
    try {
        const own = link.headers || headers;
        keys.handHeaders(link.url, own, again);
        await keys.ready();
        const answer = await fetch(link.url, {
            headers: own || {}, credentials: "omit", redirect: "error", referrerPolicy: "no-referrer", priority: "low", signal: stop.signal,
        });
        const blob = answer.ok ? await answer.blob() : null;
        return blob?.size && /^image\//.test(blob.type) ? blob : null;
    } catch {
        return null;
    } finally {
        clearTimeout(late);
    }
}

function keep(person, link, blob) {
    drop(person);
    person.copy = { src: URL.createObjectURL(blob), size: blob.size, path: link.path };
    held++;
    bytes += blob.size;
    waits.delete(person.id);
    for (const face of person.faces) draw(face);
    for (const old of people.values()) {
        if (held <= MOST_PHOTOS && bytes <= MOST_BYTES) break;
        if (!old.faces.size) drop(old);
    }
}

function drop(person) {
    if (!person.copy) return;
    URL.revokeObjectURL(person.copy.src);
    held--;
    bytes -= person.copy.size;
    person.copy = null;
}

function failed(id) {
    const count = (waits.get(id)?.count || 0) + 1;
    waits.delete(id);
    waits.set(id, { count, until: performance.now() + Math.min(LONGEST_WAIT_MS, WAIT_MS * 2 ** (count - 1)) });
    if (waits.size > MOST_PEOPLE) waits.delete(waits.keys().next().value);
}

// ---- fresh links -------------------------------------------------------------

/**
 * Asks once for this photo's link and for every other one its place needs soon.
 * A place is a feed (`photosFor`) or a list that can read its rows again
 * (`photoPlace`). Whoever it doesn't answer for is read as a profile.
 */
async function renew(person) {
    let place = null;
    for (const face of person.faces) {
        for (let node = face; node && !place; node = node.parentElement) place = places.get(node);
    }
    if (!place) return readAlone(person);
    place.wanted.add(person);
    while (place.wanted.has(person)) {
        // Photos that fail together are asked for together.
        place.asking ||= wait(50).then(async () => {
            const wanted = new Set(place.wanted), left = new Set(wanted);
            try { await place.read(left); } catch { left.clear(); }
            await Promise.all([...left].map(readAlone));
            for (const one of wanted) place.wanted.delete(one);
            place.asking = null;
        });
        await place.asking;
    }
}

const readAlone = person => Promise.resolve(readProfile?.(person.id)).then(owner => photoAnswered(owner), () => {});

/** `read(wanted)` answers through `photoAnswered` for as many as one call can, and takes those out of `wanted`. */
export function photoPlace(root, read, signal) {
    places.set(root, { read, wanted: new Set(), asking: null });
    signal.addEventListener("abort", () => places.delete(root));
}

/** Where profiles are read on their own: (id) => the profile. */
export function photoProfiles(read) { readProfile = read; }

/**
 * A player's creators. `active`: the post on screen; `posts`: them all, in order;
 * `gone(id)`: a post the server no longer has.
 */
export function photosFor(root, { active, posts, api, gone, signal }) {
    feeds.set(root, { active, playing: null });
    for (const type of ["playing", "canplay", "loadeddata"]) root.addEventListener(type, () => turn(), { capture: true, signal });
    signal.addEventListener("abort", () => feeds.delete(root));
    photoPlace(root, async wanted => {
        const all = posts();
        const from = Math.max(0, all.indexOf(active()));
        const chosen = new Map();
        for (const [ahead, post] of [...all.slice(from), ...all.slice(0, from)].entries()) {
            const person = isAltOwner(post) && note(post.owner);
            // One post is enough for a creator, and none for a photo already here.
            if (!person || chosen.has(person) || !lacks(person)) continue;
            if (wanted.has(person) || (ahead < BATCH && from + ahead < all.length && person.link && endsWithin(person.link, SOON_MS))) chosen.set(person, post);
        }
        const asking = [...chosen].sort(([a], [b]) => wanted.has(b) - wanted.has(a)).slice(0, BATCH);
        if (!asking.length) return;
        const cards = await readCards(api, asking.map(([, post]) => post), signal);
        for (const [person, post] of asking) {
            wanted.delete(person);
            const card = cards.get(post.id);
            if (card) photoAnswered(card.owner, post);
            else {
                photoDoubted(post.owner);
                gone(post.id);
            }
        }
    }, signal);
}

if (globalThis.customElements && !customElements.get(TAG)) {
    customElements.define(TAG, class extends HTMLElement {
        connectedCallback() { connected(this); }
        disconnectedCallback() { disconnected(this); }
    });
}
