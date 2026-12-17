import { test } from "node:test";
import assert from "node:assert/strict";
import { labelledOptics, selectedStopIndex, zoomControl, zoomLabel } from "../../app/camera/zoom-stops.js";

test("chip labels read as the iPhone's (CameraZoomStops.label)", () => {
    assert.equal(zoomLabel(0.5), ".5");
    assert.equal(zoomLabel(0.6), ".6");
    assert.equal(zoomLabel(1), "1");
    assert.equal(zoomLabel(1.3), "1.3");
    assert.equal(zoomLabel(1.98), "2");
    assert.equal(zoomLabel(10), "10");
    assert.equal(zoomLabel(Number.NaN), "1");
});

test("the lit chip is the highest stop at or below the live value", () => {
    const stops = [{ display: 0.5 }, { display: 1 }];
    assert.equal(selectedStopIndex(0.5, stops), 0);
    assert.equal(selectedStopIndex(0.9, stops), 0);
    assert.equal(selectedStopIndex(1.3, stops), 1);
    assert.equal(selectedStopIndex(0.3, stops), 0);
});

test("Safari's labelled ultra-wide cameras are found; Android's unlabelled ones are not guessed", () => {
    const optics = labelledOptics([
        { kind: "videoinput", deviceId: "a", label: "Back Camera" },
        { kind: "videoinput", deviceId: "b", label: "Back Ultra Wide Camera" },
        { kind: "videoinput", deviceId: "c", label: "Front Camera" },
        { kind: "audioinput", deviceId: "d", label: "Ultra Wide Mic, back" },
    ]);
    assert.equal(optics.backUltraWide.deviceId, "b");
    assert.equal(optics.frontUltraWide, null);
    const android = labelledOptics([
        { kind: "videoinput", deviceId: "0", label: "camera2 0, facing back" },
        { kind: "videoinput", deviceId: "2", label: "camera2 2, facing back" },
    ]);
    assert.equal(android.backUltraWide, null);
});

test("the control: stops for two rear cameras, the wide toggle on a wide selfie camera, else one chip or none", () => {
    const none = { backUltraWide: null, frontUltraWide: null };
    assert.deepEqual(zoomControl({ facing: "environment", capabilities: { zoom: { min: 0.5, max: 10 } }, optics: none }).stops.map((stop) => stop.label), [".5", "1"]);
    assert.deepEqual(zoomControl({ facing: "environment", capabilities: {}, optics: { ...none, backUltraWide: { deviceId: "b" } } }).stops.map((stop) => stop.label), [".5", "1"]);
    assert.equal(zoomControl({ facing: "environment", capabilities: { zoom: { min: 1, max: 8 } }, optics: none }).kind, "toggle");
    assert.equal(zoomControl({ facing: "environment", capabilities: {}, optics: none }).kind, "none");
    assert.equal(zoomControl({ facing: "user", capabilities: { zoom: { min: 0.6, max: 4 } }, optics: none }).kind, "wide");
    assert.equal(zoomControl({ facing: "user", capabilities: { zoom: { min: 1, max: 4 } }, optics: none }).kind, "toggle");
    assert.equal(zoomControl({ facing: "user", capabilities: {}, optics: none }).kind, "none");
});
