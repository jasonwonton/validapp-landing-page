import { expect, test } from "@playwright/test";

// The small path (straight to storage) only for MP4s every iPhone plays as
// stored: fast-start, video avc1 or hvc1, audio mp4a or none. Everything else
// goes through /media-ingests. Synthetic MP4 headers, built in the page.
test("only H.264/HEVC with AAC or no audio takes the small path; the rest goes to the ingest", async ({ page }) => {
    await page.goto("/app/?signin=1");
    const results = await page.evaluate(async () => {
        const media = await import("/app/chat/media.js");
        const ascii = (text) => [...text].map((c) => c.charCodeAt(0));
        const u32 = (n) => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
        const box = (type, ...children) => { const body = children.flat(); return [...u32(8 + body.length), ...ascii(type), ...body]; };
        const full = (type, ...children) => box(type, [0, 0, 0, 0], ...children);
        const big = (type, payload) => [...u32(1), ...ascii(type), ...u32(0), ...u32(16 + payload.length), ...payload];
        const trak = (handler, codec, { stsd = true, shortHdlr = false, pastParent = false } = {}) => box("trak",
            box("mdia",
                shortHdlr ? full("hdlr", [0, 0]) : full("hdlr", [0, 0, 0, 0], ascii(handler), new Array(12).fill(0), [0]),
                box("minf", box("stbl", stsd ? full("stsd", u32(1), box(codec, new Array(8).fill(0))) : box("stts", u32(0)),
                    pastParent ? [...u32(4096), ...ascii("stco"), 0, 0, 0, 0] : []))));
        const mp4 = (tracks, { fragmented = false, moovLast = false, extra = [], truncate = 0, leading = [] } = {}) => {
            let moov = box("moov", ...leading, full("mvhd", new Array(96).fill(0)), ...tracks, fragmented ? box("mvex", []) : [], ...extra);
            if (truncate) moov = [...u32(moov.length + truncate), ...moov.slice(4)];
            const mdat = box("mdat", new Array(64).fill(0));
            const bytes = [...box("ftyp", ascii("isom"), u32(512), ascii("isomavc1")), ...(moovLast ? [...mdat, ...moov] : [...moov, ...mdat])];
            return new File([new Uint8Array(bytes)], "clip.mp4", { type: "video/mp4" });
        };
        const cases = {
            avc1_mp4a: mp4([trak("vide", "avc1"), trak("soun", "mp4a")]),
            avc1_silent: mp4([trak("vide", "avc1")]),
            hvc1_mp4a: mp4([trak("vide", "hvc1"), trak("soun", "mp4a")]),
            vp09: mp4([trak("vide", "vp09"), trak("soun", "mp4a")]),
            av01: mp4([trak("vide", "av01")]),
            avc1_opus: mp4([trak("vide", "avc1"), trak("soun", "Opus")]),
            unreadable_stsd: mp4([trak("vide", "avc1", { stsd: false })]),
            no_video: mp4([trak("soun", "mp4a")]),
            fragmented: mp4([trak("vide", "avc1")], { fragmented: true }),
            moov_last: mp4([trak("vide", "avc1")], { moovLast: true }),
            truncated_moov: mp4([trak("vide", "avc1")], { truncate: 64 }),
            zero_size_first: mp4([trak("vide", "avc1")], { leading: [[...u32(0), ...ascii("free")]] }),
            largesize_box: mp4([trak("vide", "avc1"), trak("soun", "mp4a")], { extra: [big("free", new Array(8).fill(0))] }),
            past_parent: mp4([trak("vide", "avc1", { pastParent: true })]),
            short_audio_hdlr: mp4([trak("vide", "avc1"), trak("soun", "mp4a", { shortHdlr: true })]),
            second_video_vp09: mp4([trak("vide", "avc1"), trak("vide", "vp09")]),
            second_audio_opus: mp4([trak("vide", "avc1"), trak("soun", "mp4a"), trak("soun", "Opus")]),
            two_allowed: mp4([trak("vide", "avc1"), trak("vide", "hvc1"), trak("soun", "mp4a"), trak("soun", "mp4a")]),
        };
        const poster = new Blob([new Uint8Array([255, 216, 255])], { type: "image/jpeg" });
        const out = {};
        for (const [name, file] of Object.entries(cases)) {
            const info = await media.mp4SmallPathInfo(file);
            const prepared = await media.prepareChatMedia(file, { durationMsHint: 5_000, poster, config: { enable_web_media_ingest: true } });
            out[name] = { video: info.video, audio: info.audio, direct: media.mp4PlaysAsStored(info), ingest: prepared.ingest };
        }
        return out;
    });
    expect(results.avc1_mp4a).toEqual({ video: "avc1", audio: "mp4a", direct: true, ingest: false });
    expect(results.avc1_silent).toMatchObject({ video: "avc1", audio: null, direct: true, ingest: false });
    expect(results.hvc1_mp4a).toMatchObject({ video: "hvc1", direct: true, ingest: false });
    expect(results.vp09).toMatchObject({ video: "vp09", direct: false, ingest: true });
    expect(results.av01).toMatchObject({ video: "av01", direct: false, ingest: true });
    expect(results.avc1_opus).toMatchObject({ video: "avc1", audio: "Opus", direct: false, ingest: true });
    expect(results.unreadable_stsd).toMatchObject({ video: null, direct: false, ingest: true });
    expect(results.no_video).toMatchObject({ direct: false, ingest: true });
    expect(results.fragmented).toMatchObject({ direct: false, ingest: true });
    expect(results.moov_last).toMatchObject({ direct: false, ingest: true });
    // Cannot tell always means the ingest.
    for (const name of ["truncated_moov", "zero_size_first", "past_parent", "short_audio_hdlr", "second_video_vp09", "second_audio_opus"]) {
        expect(results[name], name).toMatchObject({ direct: false, ingest: true });
    }
    // A well-formed largesize box is read; every track allowed goes direct.
    expect(results.largesize_box).toMatchObject({ video: "avc1", audio: "mp4a", direct: true, ingest: false });
    expect(results.two_allowed).toMatchObject({ direct: true, ingest: false });
});
