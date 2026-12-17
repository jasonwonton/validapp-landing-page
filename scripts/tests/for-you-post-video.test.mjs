// The direct-path byte rules for a For You video from a browser
// (docs/web-media-contract.md "Posting to For You from a browser"), on
// synthetic MP4 heads: app/for-you/post-video.js inspectMP4.
import assert from "node:assert/strict";
import test from "node:test";
import { directLimits, inspectMP4 } from "../../app/for-you/post-video.js";

const ascii = (text) => [...text].map((char) => char.charCodeAt(0));
const u32 = (value) => [(value >>> 24) & 255, (value >>> 16) & 255, (value >>> 8) & 255, value & 255];
const u16 = (value) => [(value >>> 8) & 255, value & 255];
const box = (type, ...children) => {
    const body = children.flat();
    return [...u32(body.length + 8), ...ascii(type), ...body];
};
const fullBox = (type, ...children) => box(type, [0, 0, 0, 0], ...children);
const hdlr = (handler) => fullBox("hdlr", [0, 0, 0, 0], ascii(handler), new Array(12).fill(0), [0]);
const colr = (transfer) => box("colr", ascii("nclx"), u16(9), u16(transfer), u16(9), [0]);
const visualEntry = (format, ...children) => box(format, new Array(78).fill(0), ...children);
const audioEntry = (format) => box(format, new Array(28).fill(0));
const stsd = (entry) => fullBox("stsd", u32(1), entry);
const track = (handler, entry) => box("trak", box("mdia", hdlr(handler), box("minf", box("stbl", stsd(entry)))));
const ftyp = box("ftyp", ascii("isom"), u32(512), ascii("isomiso2avc1mp41"));
const mdat = box("mdat", new Array(64).fill(1));
const mp4 = (...parts) => new Blob([new Uint8Array(parts.flat())]);

test("a regular H.264 or HEVC MP4 with AAC or no audio goes direct", async () => {
    assert.deepEqual(await inspectMP4(mp4(ftyp, box("moov", track("vide", visualEntry("avc1")), track("soun", audioEntry("mp4a"))), mdat)), { direct: true });
    assert.deepEqual(await inspectMP4(mp4(ftyp, box("moov", track("vide", visualEntry("hvc1", colr(1)))), mdat)), { direct: true });
});

test("anything else takes the ingest: not an MP4, moov after mdat, fragmented, other codecs, HDR, Dolby Vision", async () => {
    const reason = async (blob) => (await inspectMP4(blob)).reason;
    assert.equal(await reason(mp4(box("moov", track("vide", visualEntry("avc1"))))), "not_mp4");
    assert.equal(await reason(mp4(ftyp, mdat, box("moov", track("vide", visualEntry("avc1"))))), "not_fast_start");
    assert.equal(await reason(mp4(ftyp, box("moov", track("vide", visualEntry("avc1")), box("mvex")), mdat)), "not_fast_start");
    assert.equal(await reason(mp4(ftyp, box("moov", track("vide", visualEntry("vp09"))), mdat)), "codec");
    assert.equal(await reason(mp4(ftyp, box("moov", track("vide", visualEntry("dvh1"))), mdat)), "codec");
    assert.equal(await reason(mp4(ftyp, box("moov", track("vide", visualEntry("avc1")), track("soun", audioEntry("Opus"))), mdat)), "codec");
    assert.equal(await reason(mp4(ftyp, box("moov", track("vide", visualEntry("hvc1", colr(16)))), mdat)), "hdr");
    assert.equal(await reason(mp4(ftyp, box("moov", track("vide", visualEntry("hvc1", colr(18)))), mdat)), "hdr");
    assert.equal(await reason(new Blob([new Uint8Array([1, 2, 3])])), "not_mp4");
});

test("the direct limit follows the long-video switch, as the iPhone's recorder does", () => {
    assert.deepEqual(directLimits({}), { maxDurationMs: 60_000, maxBytes: 40 * 1024 * 1024 });
    assert.deepEqual(directLimits({ for_you_long_video_enabled: true }), { maxDurationMs: 180_000, maxBytes: 128 * 1024 * 1024 });
});

test("every track counts, as the chats' check (chat/media.js mp4PlaysAsStored): a second Opus audio, a second AV1 video or an unreadable track take the ingest", async () => {
    const reason = async (blob) => (await inspectMP4(blob)).reason;
    assert.equal(await reason(mp4(ftyp, box("moov", track("vide", visualEntry("avc1")), track("soun", audioEntry("mp4a")), track("soun", audioEntry("Opus"))), mdat)), "codec");
    assert.equal(await reason(mp4(ftyp, box("moov", track("vide", visualEntry("avc1")), track("vide", visualEntry("av01"))), mdat)), "codec");
    const broken = [...u32(16), ...ascii("trak"), ...u32(4), ...ascii("mdia")]; // a box that doesn't fit its parent
    assert.equal((await inspectMP4(mp4(ftyp, box("moov", track("vide", visualEntry("avc1")), broken), mdat))).direct, false);
    // HDR in a second video track too.
    assert.equal(await reason(mp4(ftyp, box("moov", track("vide", visualEntry("avc1")), track("vide", visualEntry("hvc1", colr(16)))), mdat)), "hdr");
});
