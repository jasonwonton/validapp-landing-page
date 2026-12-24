import assert from "node:assert/strict";
import test from "node:test";
import { qrMatrix } from "../../app/computer-sign-in/qr.js";

const TEXT = "https://validapp.lol/computer#abcdefghijkmnopqrstuvwxyz-abcdefghijk_mnopq";
// The same text drawn by Apple's own generator (CIQRCodeGenerator, correction Q),
// one row a word: hex with a leading 1. It chose mask 4.
const APPLE = `
    3fcfca6387f 304fb700641 375c3620c5d 37449f9f45d 3753e9af45d 305e9accb41 3fd5555557f 200f25d5900 29506680ab4
    2694688b479 20c14a6bd41 3e9ee636f59 39d9f130980 2787cd4f071 3351a2ce0d1 26158a96813 38505973829 3c000c738f9
    2a50d5ee029 28bb6046868 36ccd1f0a8b 34a2d96b4fd 2a6b5e62925 3b3fa393d89 2afb8bd0b89 269f41eb575 3b7085a6151
    362db013bb9 2f5a6ef2d83 37af0f17471 21d0ec7219d 21026da0fa8 3d7c2b03bfa 201853eb919 3fcbdd33355 30460262f1b
    37554e303fb 374b9a6b82c 374d3bf2f8d 30557bb1beb 3fc8d71493a`;

const rows = (matrix) => matrix.map((row) => row.map(Number).join(""));

test("a code is drawn square for square as Apple draws it", () => {
    const expected = APPLE.trim().split(/\s+/).map((word) => BigInt(`0x${word}`).toString(2).slice(1));
    assert.deepEqual(rows(qrMatrix(TEXT, { mask: 4 })), expected);
});

test("every length a code can have gives a square of the right size, with its three corners", () => {
    for (const [length, size] of [[1, 21], [11, 21], [12, 25], [73, 41], [74, 41], [75, 45], [130, 53]]) {
        const matrix = qrMatrix("a".repeat(length));
        assert.equal(matrix.length, size, `${length} characters`);
        assert.ok(matrix.every((row) => row.length === size));
        for (const [x, y] of [[0, 0], [size - 7, 0], [0, size - 7]]) {
            assert.deepEqual(matrix[y + 3].slice(x, x + 7), [true, false, true, true, true, false, true]);
            assert.deepEqual(matrix[y].slice(x, x + 7), Array(7).fill(true));
        }
    }
    assert.throws(() => qrMatrix("a".repeat(131)));
});
