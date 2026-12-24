// The system's small window for a video call (app/calls/system-window.js),
// with the browser's side of it faked: what each kind of browser offers.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createSystemWindow } from "../../app/calls/system-window.js";

const DESKTOP = "Mozilla/5.0 (X11; Linux x86_64) Chrome/143.0";
const ANDROID = "Mozilla/5.0 (Linux; Android 16; Pixel 7) Chrome/143.0 Mobile";
const settle = () => new Promise(resolve => setImmediate(resolve));

function browser(t, { agent = DESKTOP, windows = true, asks = true, tap = false } = {}) {
    const log = [];
    const state = { log, handler: undefined, refuse: false, tap };
    class FakeVideo extends EventTarget {
        constructor(name) { super(); this.name = name; this.readyState = 4; }
        async requestPictureInPicture() {
            log.push(["open", this.name]);
            if (state.refuse) throw new Error("NotAllowedError");
            const before = document.pictureInPictureElement;
            document.pictureInPictureElement = this;
            if (before && before !== this) before.dispatchEvent(new Event("leavepictureinpicture"));
        }
    }
    if (!windows) delete FakeVideo.prototype.requestPictureInPicture;
    const document = {
        pictureInPictureEnabled: windows, pictureInPictureElement: null, fullscreenEnabled: true, fullscreenElement: null,
        async exitPictureInPicture() {
            const before = document.pictureInPictureElement;
            log.push(["exit", before?.name]);
            document.pictureInPictureElement = null;
            before?.dispatchEvent(new Event("leavepictureinpicture"));
        },
        async exitFullscreen() { log.push(["leave screen"]); document.fullscreenElement = null; },
    };
    const navigator = {
        userAgent: agent, userActivation: { get isActive() { return state.tap; } },
        mediaSession: { setActionHandler(action, handler) {
            assert.equal(action, "enterpictureinpicture");
            if (!asks) throw new TypeError("not a valid enum value");
            state.handler = handler;
        } },
    };
    for (const [name, value] of Object.entries({ document, navigator, HTMLVideoElement: FakeVideo })) {
        const before = Object.getOwnPropertyDescriptor(globalThis, name);
        Object.defineProperty(globalThis, name, { configurable: true, value });
        t.after(() => before ? Object.defineProperty(globalThis, name, before) : delete globalThis[name]);
    }
    const events = [];
    state.video = new FakeVideo("maya");
    state.make = name => new FakeVideo(name);
    state.events = events;
    state.window = createSystemWindow({
        getVideo: () => state.video, onOpen: () => events.push("open"), onClose: how => events.push(["close", how]),
    });
    /** The person or the browser closes it. */
    state.shut = () => {
        const before = document.pictureInPictureElement;
        document.pictureInPictureElement = null;
        before.dispatchEvent(new Event("leavepictureinpicture"));
    };
    return state;
}

test("Chrome on a computer: leaving the tab opens the window, and the call counts as in sight", async t => {
    const b = browser(t);
    assert.equal(b.window.mayCover(), false);
    b.window.follow();
    assert.equal(typeof b.handler, "function");
    assert.equal(b.window.mayCover(), true);
    const covers = b.window.covers();
    b.handler();
    assert.equal(await covers, true);
    assert.deepEqual(b.events, ["open"]);
    b.shut();
    assert.equal(b.window.isOpen(), false);
    assert.deepEqual(b.events, ["open", ["close", { tapped: false }]]);
});

test("a tab the browser opens no window for stops counting as in sight", async t => {
    const b = browser(t);
    b.window.follow();
    t.mock.timers.enable({ apis: ["setTimeout"] });
    const covers = b.window.covers();
    t.mock.timers.tick(600);
    assert.equal(await covers, false);
    b.refuse = true;
    b.handler();
    await settle();
    assert.equal(b.window.isOpen(), false);
    assert.deepEqual(b.events, []);
});

test("the window follows the picture, without a second tap, and goes with the last camera", async t => {
    const b = browser(t);
    b.window.follow();
    b.handler();
    await settle();
    b.video = b.make("noah");
    b.window.follow();
    await settle();
    assert.equal(b.window.isOpen(), true);
    b.window.follow();
    await settle();
    b.video = null;
    b.window.follow();
    await settle();
    assert.deepEqual(b.log, [["open", "maya"], ["open", "noah"], ["exit", "noah"]]);
    assert.equal(b.handler, null);
    // Never mistaken for the person closing it.
    assert.deepEqual(b.events, ["open", "open"]);
});

test("a picture that cannot take over leaves the open window as it was", async t => {
    const b = browser(t);
    b.window.follow();
    b.handler();
    await settle();
    b.refuse = true;
    b.video = b.make("noah");
    b.window.follow();
    await settle();
    assert.equal(b.window.isOpen(), true);
    b.window.close();
    await settle();
    assert.deepEqual(b.log.at(-1), ["exit", "maya"]);
});

test("a call that ends while the window opens closes it again", async t => {
    const b = browser(t);
    b.window.follow();
    b.handler();
    b.window.close();
    await settle();
    assert.deepEqual(b.log, [["open", "maya"], ["exit", "maya"]]);
    assert.deepEqual(b.events, []);
});

test("Android: Minimize opens it once the picture is there, and closing it says a tap had opened it", async t => {
    const b = browser(t, { agent: ANDROID });
    b.window.follow();
    // Home does not ask the page there: nothing to wait for.
    assert.equal(b.window.mayCover(), false);
    b.video.readyState = 0;
    b.window.openOnTap();
    await settle();
    assert.deepEqual(b.log, []);
    b.video.dispatchEvent(new Event("loadedmetadata"));
    await settle();
    assert.equal(b.window.isOpen(), true);
    assert.equal(b.window.mayCover(), true);
    assert.equal(await b.window.covers(), true);
    b.shut();
    assert.deepEqual(b.events, ["open", ["close", { tapped: true }]]);
});

test("Android: a tap fills the screen, once, and only a tap", async t => {
    const b = browser(t, { agent: ANDROID });
    const card = { async requestFullscreen(options) { b.log.push(["fill", options]); document.fullscreenElement = card; } };
    b.window.fillScreen(card);
    assert.deepEqual(b.log, []);
    b.tap = true;
    b.window.fillScreen(card);
    b.window.fillScreen(card);
    assert.deepEqual(b.log, [["fill", { navigationUI: "hide" }]]);
    b.window.leaveScreen({});
    b.window.leaveScreen(card);
    assert.deepEqual(b.log.at(-1), ["leave screen"]);
});

for (const [name, options] of [["never asks (Safari)", { asks: false }], ["has no such window (Firefox)", { windows: false }]]) {
    test("a browser that " + name + " keeps today's behaviour", async t => {
        const b = browser(t, { ...options, tap: true });
        b.window.follow();
        assert.equal(b.window.mayCover(), false);
        b.window.openOnTap();
        b.window.fillScreen({ requestFullscreen: () => assert.fail("full screen") });
        await settle();
        assert.deepEqual(b.log, []);
        assert.equal(b.window.isOpen(), false);
    });
}
