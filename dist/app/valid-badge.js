// The Valid badge on a picture that leaves the app (ValidBadge.layout and .draw): the logo and validapp.lol in a pill,
// with a name over the address on a person's own.
const SITE = "validapp.lol", INK = "33,29,26", MAX_WIDTH = 0.45, SMALLEST_NAME = 0.65;
const jua = (size) => `${size}px Jua, system-ui, sans-serif`;

/**
 * @param {CanvasRenderingContext2D} context
 * @param {{ width: number, height: number } | null} logo the wordmark, in its own proportions
 * @param {string | null} handle "@name", or null for none
 * @param {object} at
 * @param {number} at.unit the picture's short side: everything is sized from it
 * @param {number} [at.maxWidth]
 * @param {number} [at.right] where the pill ends, or
 * @param {number} [at.center] where its middle is
 * @param {number} at.centerY
 * @param {boolean} [at.light] light glass with dark words
 */
export function drawValidBadge(context, logo, handle, { unit, maxWidth = unit * MAX_WIDTH, right, center, centerY, light = false }) {
    const line = unit * 0.075, height = Math.round(unit * (handle ? 0.105 : 0.075)), side = line * 0.34, gap = line * 0.18, cap = Math.floor(maxWidth);
    const aspect = logo ? logo.width / Math.max(1, logo.height) : 0, siteSize = line * (handle ? 0.3 : 0.4), nameSize = line * 0.42;
    const wide = (text, size) => { context.font = jua(size); return context.measureText(text).width; };
    const siteWidth = wide(SITE, siteSize), inlineLogo = line * 0.56 * aspect, inlineFixed = side + inlineLogo + (logo ? gap : 0) + side * 1.3;
    // A name too long to go beside the logo has the top row to itself.
    const stacked = Boolean(handle) && inlineFixed + Math.max(wide(handle, nameSize), siteWidth) > cap;
    const rowLogoHeight = line * 0.36, rowLogo = rowLogoHeight * aspect, bottomRow = rowLogo + (logo ? gap * 0.8 : 0) + siteWidth;
    const fixed = stacked ? side * 2.6 : inlineFixed;
    let name = handle || "";
    if (stacked) while (name.length > 4 && fixed + wide(name, nameSize) * SMALLEST_NAME > cap) name = `${name.slice(0, -2)}…`;
    const full = name ? wide(name, nameSize) : 0, scale = full ? Math.min(1, Math.max(SMALLEST_NAME, (cap - fixed) / full)) : 1;
    const content = stacked ? Math.max(full * scale, bottomRow) : Math.max(full, siteWidth), width = Math.min(cap, Math.ceil(fixed + content));
    const x = Math.round(center === undefined ? right - width : center - width / 2), y = Math.round(centerY - height / 2), outline = Math.max(1, unit * 0.0025), middle = y + height / 2;

    context.save();
    const pill = new Path2D();
    pill.roundRect(x + outline / 2, y + outline / 2, width - outline, height - outline, Math.min(height / 2, unit * 0.04));
    context.fillStyle = light ? "rgba(255,255,255,.7)" : `rgba(${INK},.55)`;
    context.fill(pill);
    context.strokeStyle = light ? `rgba(${INK},.14)` : "rgba(255,255,255,.22)";
    context.lineWidth = outline;
    context.stroke(pill);
    context.imageSmoothingQuality = "high";
    context.textAlign = "center"; context.textBaseline = "middle";
    const write = (text, size, at, row, faint) => {
        context.font = jua(size); context.fillStyle = light ? `rgb(${INK})` : "#fff"; context.globalAlpha = faint ? (light ? 0.7 : 0.8) : 1;
        context.fillText(text, at, row); context.globalAlpha = 1;
    };
    const tall = (size) => size * 1.25;
    if (stacked) {
        const names = tall(nameSize) * scale, row = Math.max(tall(siteSize), rowLogoHeight), top = middle - (names + row) / 2, left = x + width / 2 - bottomRow / 2;
        write(name, nameSize * scale, x + width / 2, top + names / 2);
        if (logo) context.drawImage(logo, left, top + names + (row - rowLogoHeight) / 2, rowLogo, rowLogoHeight);
        write(SITE, siteSize, left + bottomRow - siteWidth / 2, top + names + row / 2, true);
    } else {
        if (logo) context.drawImage(logo, x + side, middle - line * 0.28, inlineLogo, line * 0.56);
        const column = x + side + inlineLogo + (logo ? gap : 0) + content / 2, names = name ? tall(nameSize) : 0, top = middle - (names + tall(siteSize)) / 2;
        if (name) write(name, nameSize, column, top + names / 2);
        write(SITE, siteSize, column, top + names + tall(siteSize) / 2, Boolean(name));
    }
    context.restore();
}
