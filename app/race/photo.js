// A profile photo the way a game may have it (GamePhoto): small, and whole. The frame can't load anything
// itself, and never learns where a photo came from.
const MOST = 6_000_000;

/** Pictures on our file server can be shown, not read. Our own server has the same ones for reading. */
function readable(url, api) {
    const source = new URL(api.assetURL(url));
    const key = source.pathname.slice(1);
    return ['validappcdn.com', 'media.six7.lol'].includes(source.hostname) && key.startsWith('profile-pictures/') ? `${api.baseURL}/media/${key}` : source.href;
}

/** A 128 by 128 JPEG as text, or null. */
export async function smallPhoto(url, api) {
    if (!url) return null;
    let bitmap;
    try {
        const response = await fetch(readable(url, api), { credentials: 'same-origin', signal: AbortSignal.timeout(6000) });
        const file = response.ok && await response.blob();
        if (!file || file.size > MOST) return null;
        bitmap = await createImageBitmap(file);
        const canvas = document.createElement('canvas'); canvas.width = canvas.height = 128;
        canvas.getContext('2d').drawImage(bitmap, 0, 0, 128, 128);
        return canvas.toDataURL('image/jpeg', .8);
    } catch { return null; } finally { bitmap?.close(); }
}
