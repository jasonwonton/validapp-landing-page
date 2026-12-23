export async function serveVideoRanges(page) {
    // The local server ignores Range. Chrome can treat the clip as unseekable,
    // and WebKit can restart it on a speed change, clearing the controls.
    await page.route("**/tests/fixtures/for-you/*.mp4", async route => {
        const source = await route.fetch({ headers: { range: "bytes=0-" } });
        const bytes = await source.body();
        const range = /^bytes=(\d+)-(\d*)$/.exec(route.request().headers().range || "");
        const start = Number(range?.[1] || 0);
        const end = Math.min(bytes.length - 1, Number(range?.[2] || bytes.length - 1));
        await route.fulfill({ status: range ? 206 : 200, contentType: "video/mp4",
            headers: { "accept-ranges": "bytes", ...(range ? { "content-range": `bytes ${start}-${end}/${bytes.length}` } : {}) },
            body: bytes.subarray(start, end + 1) });
    });
}
