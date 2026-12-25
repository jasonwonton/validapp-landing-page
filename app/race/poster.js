// The picture of a round that leaves the app: the game's own, or the plain one for a game that draws none
// (EasterEggScoreCard), with the Valid badge and the player's own name on it (ValidBadge.stamped).
import { badgeHandle, loadImage } from '../memento/share.js';
import { drawValidBadge } from '../valid-badge.js';

const WIDTH = 1080, HEIGHT = 1920, ACROSS = 864, INK = '#143d33';
const HEART = 'M12 21C5.5 16 2 12.4 2 8.4 2 5.3 4.3 3 7.2 3 9.2 3 11 4.1 12 5.8 13 4.1 14.8 3 16.8 3 19.7 3 22 5.3 22 8.4 22 12.4 18.5 16 12 21Z';

/** At most two lines, smaller if it has to be. */
function lines(context, text, size) {
    for (let now = size; ; now -= 3) {
        context.font = `${now}px Jua, system-ui, sans-serif`;
        const rows = [];
        for (const word of text.split(/\s+/)) {
            const longer = rows.length ? `${rows.at(-1)} ${word}` : word;
            if (rows.length && context.measureText(longer).width <= ACROSS) rows[rows.length - 1] = longer; else rows.push(word);
        }
        const fits = rows.length <= 2 && rows.every(row => context.measureText(row).width <= ACROSS);
        if (fits || now <= size * .6) return { rows: rows.slice(0, 2), size: now };
    }
}
function drawPoster(context, { title, score }) {
    context.fillStyle = '#d6fae6'; context.fillRect(0, 0, WIDTH, HEIGHT);
    context.fillStyle = '#edffdb'; context.beginPath(); context.arc(WIDTH / 2, 900, 705, 0, Math.PI * 2); context.fill();
    context.textAlign = 'center'; context.textBaseline = 'middle';
    const name = lines(context, title, 96), big = score < 1000 ? 426 : 204;
    context.font = `${big}px Jua, system-ui, sans-serif`;
    const number = Math.max(big * .3, Math.min(big, big * ACROSS / context.measureText(String(score)).width));
    // One under another, 66 apart, around the middle of what the badge leaves.
    const rows = [...name.rows.map((text, at) => ({ text, size: name.size, gap: at ? 0 : 66 })), { text: 'MY SCORE', size: 48, gap: 66 }, { text: String(score), size: number, gap: 66 }, { text: 'YOUR TURN.', size: 102, gap: 66 }];
    const tall = (size) => size * 1.25;
    let y = 870 - (78 + rows.reduce((sum, { size, gap }) => sum + tall(size) + gap, 0)) / 2;
    context.save(); context.translate(WIDTH / 2 - 39, y); context.scale(3.25, 3.25); context.fillStyle = '#ff2d55'; context.fill(new Path2D(HEART)); context.restore();
    y += 78; context.fillStyle = INK;
    for (const { text, size, gap } of rows) {
        y += gap; context.font = `${size}px Jua, system-ui, sans-serif`;
        context.fillText(text, WIDTH / 2, y + tall(size) / 2, ACROSS); y += tall(size);
    }
}

/** Whether it is light where the badge goes (GreyCopy, over the pill's place). */
function isLight(context) {
    const { data } = context.getImageData(WIDTH / 2 - 200, HEIGHT * .875 - 56, 400, 112);
    let sum = 0;
    for (let at = 0; at < data.length; at += 64) sum += (.299 * data[at] + .587 * data[at + 1] + .114 * data[at + 2]) / 255;
    return sum / (data.length / 64) >= .5;
}

/**
 * @param {object} options
 * @param {string|false} options.image the game's picture, a PNG data URL, or false when it draws none
 * @param {string} options.title
 * @param {number} options.score
 * @param {string|null} [options.username] the player's own
 * @returns {Promise<Blob>} a PNG, 1080 by 1920
 */
export async function scorePicture({ image, title, score, username = null }) {
    const own = image === false ? null : await createImageBitmap(new Blob([Uint8Array.from(atob(image.split(',')[1]), char => char.charCodeAt(0))], { type: 'image/png' }));
    if (own && (own.width !== WIDTH || own.height !== HEIGHT)) throw Error('card');
    const [logo] = await Promise.all([loadImage(new URL('../assets/valid_logo.png', document.baseURI).href), document.fonts.load('96px Jua').catch(() => null)]);
    const canvas = Object.assign(document.createElement('canvas'), { width: WIDTH, height: HEIGHT }), context = canvas.getContext('2d', { willReadFrequently: true });
    if (own) context.drawImage(own, 0, 0); else drawPoster(context, { title, score });
    drawValidBadge(context, logo, badgeHandle(username), { unit: WIDTH, center: WIDTH / 2, centerY: HEIGHT * .875, light: isLight(context) });
    return new Promise((done, fail) => canvas.toBlob(blob => (blob ? done(blob) : fail(Error('card'))), 'image/png'));
}
