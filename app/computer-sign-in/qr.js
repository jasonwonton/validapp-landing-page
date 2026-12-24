// The sign-in code as a QR code in Valid's look, drawn as the iPhone app draws
// its own (AddLinkQRRenderer): rounded dots, rounded corner squares and the
// logo in the middle. Always black on white, so any camera reads it.
//
// The encoder writes bytes only, in the sizes a sign-in link can need, at error
// correction level Q: enough for the logo, with bigger dots than level H, which
// read worse from the side and from far away.
const LEVEL_Q = 3;
const CHECK_LENGTH = [0, 13, 22, 18, 26, 18, 24, 18, 22, 20];
const BLOCKS = [0, 1, 1, 2, 2, 4, 4, 6, 6, 8];
const ALIGNMENT = [[], [], [6, 18], [6, 22], [6, 26], [6, 30], [6, 34], [6, 22, 38], [6, 24, 42], [6, 26, 46]];

// Reed-Solomon over GF(256), the field QR codes use.
const EXP = new Uint8Array(512);
const LOG = new Uint8Array(256);
for (let power = 0, value = 1; power < 255; power++) {
    EXP[power] = EXP[power + 255] = value;
    LOG[value] = power;
    value = (value << 1) ^ (value & 128 ? 0x11d : 0);
}
const multiply = (a, b) => (a && b ? EXP[LOG[a] + LOG[b]] : 0);

function correction(data, length) {
    let divisor = [1];
    for (let power = 0; power < length; power++) {
        const next = [...divisor, 0];
        divisor.forEach((value, index) => { next[index + 1] ^= multiply(value, EXP[power]); });
        divisor = next;
    }
    const rest = new Uint8Array(length);
    for (const byte of data) {
        const factor = byte ^ rest[0];
        rest.copyWithin(0, 1);
        rest[length - 1] = 0;
        for (let index = 0; index < length; index++) rest[index] ^= multiply(divisor[index + 1], factor);
    }
    return rest;
}

// Every bit that isn't part of the fixed patterns, in bytes.
function totalCodewords(version) {
    let bits = (16 * version + 128) * version + 64;
    if (version > 1) {
        const marks = Math.floor(version / 7) + 2;
        bits -= (25 * marks - 10) * marks - 55;
        if (version > 6) bits -= 36;
    }
    return bits >> 3;
}
const dataCodewords = (version) => totalCodewords(version) - CHECK_LENGTH[version] * BLOCKS[version];

function codewords(bytes, version) {
    const count = BLOCKS[version];
    const capacity = dataCodewords(version);
    const bits = [];
    const push = (value, length) => { for (let index = length - 1; index >= 0; index--) bits.push((value >> index) & 1); };
    push(4, 4);
    push(bytes.length, 8);
    bytes.forEach((byte) => push(byte, 8));
    push(0, Math.min(4, capacity * 8 - bits.length));
    push(0, (8 - bits.length % 8) % 8);
    for (let pad = 0xec; bits.length < capacity * 8; pad ^= 0xec ^ 0x11) push(pad, 8);
    const data = Uint8Array.from({ length: capacity }, (_, index) => bits.slice(index * 8, index * 8 + 8).reduce((value, bit) => value * 2 + bit, 0));
    // The data is split into blocks, and the blocks are woven together.
    const short = Math.floor(capacity / count);
    const long = capacity % count;
    let offset = 0;
    const parts = Array.from({ length: count }, (_, index) => {
        const part = data.subarray(offset, offset += short + (index >= count - long ? 1 : 0));
        return { part, check: correction(part, CHECK_LENGTH[version]) };
    });
    const woven = [];
    for (let index = 0; index <= short; index++) for (const { part } of parts) if (index < part.length) woven.push(part[index]);
    for (let index = 0; index < CHECK_LENGTH[version]; index++) for (const { check } of parts) woven.push(check[index]);
    return woven;
}

const MASKS = [
    (x, y) => (x + y) % 2 === 0,
    (x, y) => y % 2 === 0,
    (x) => x % 3 === 0,
    (x, y) => (x + y) % 3 === 0,
    (x, y) => (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0,
    (x, y) => (x * y) % 2 + (x * y) % 3 === 0,
    (x, y) => ((x * y) % 2 + (x * y) % 3) % 2 === 0,
    (x, y) => ((x + y) % 2 + (x * y) % 3) % 2 === 0,
];

function remainder(value, length, polynomial) {
    let rest = value << length;
    for (let bit = 31; bit >= length; bit--) if ((rest >>> bit) & 1) rest ^= polynomial << (bit - length);
    return (value << length) | rest;
}

function build(words, version, mask) {
    const size = version * 4 + 17;
    const dark = Array.from({ length: size }, () => new Array(size).fill(false));
    const fixed = Array.from({ length: size }, () => new Array(size).fill(false));
    const set = (x, y, value) => {
        if (x < 0 || y < 0 || x >= size || y >= size) return;
        dark[y][x] = value;
        fixed[y][x] = true;
    };
    for (let index = 0; index < size; index++) {
        set(6, index, index % 2 === 0);
        set(index, 6, index % 2 === 0);
    }
    for (const [cx, cy] of [[3, 3], [size - 4, 3], [3, size - 4]]) {
        for (let y = -4; y <= 4; y++) for (let x = -4; x <= 4; x++) {
            const ring = Math.max(Math.abs(x), Math.abs(y));
            set(cx + x, cy + y, ring !== 2 && ring !== 4);
        }
    }
    const marks = ALIGNMENT[version];
    const last = marks[marks.length - 1];
    for (const cy of marks) for (const cx of marks) {
        if ((cx === 6 && cy === 6) || (cx === 6 && cy === last) || (cx === last && cy === 6)) continue;
        for (let y = -2; y <= 2; y++) for (let x = -2; x <= 2; x++) set(cx + x, cy + y, Math.max(Math.abs(x), Math.abs(y)) !== 1);
    }
    const format = remainder((LEVEL_Q << 3) | mask, 10, 0x537) ^ 0x5412;
    const bit = (value, index) => ((value >>> index) & 1) === 1;
    for (let index = 0; index < 15; index++) {
        const value = bit(format, index);
        if (index < 6) set(8, index, value);
        else if (index < 8) set(8, index + 1, value);
        else if (index === 8) set(7, 8, value);
        else set(14 - index, 8, value);
        if (index < 8) set(size - 1 - index, 8, value);
        else set(8, size - 15 + index, value);
    }
    set(8, size - 8, true);
    if (version > 6) {
        const number = remainder(version, 12, 0x1f25);
        for (let index = 0; index < 18; index++) {
            const [far, near] = [size - 11 + index % 3, Math.floor(index / 3)];
            set(far, near, bit(number, index));
            set(near, far, bit(number, index));
        }
    }
    // The data runs up and down in two-wide columns from the right.
    let index = 0;
    for (let right = size - 1; right > 0; right -= 2) {
        if (right === 6) right = 5;
        for (let step = 0; step < size; step++) {
            const y = (right + 1) & 2 ? step : size - 1 - step;
            for (const x of [right, right - 1]) {
                if (fixed[y][x]) continue;
                const value = index < words.length * 8 && bit(words[index >> 3], 7 - (index & 7));
                dark[y][x] = value !== MASKS[mask](x, y);
                index++;
            }
        }
    }
    return dark;
}

// The standard's penalties: long runs, 2x2 blocks, corner look-alikes and too much of one shade.
function penalty(dark) {
    const size = dark.length;
    let score = 0;
    let total = 0;
    const lines = [...dark, ...dark.map((_, x) => dark.map((row) => row[x]))];
    for (const line of lines) {
        for (let start = 0; start < size;) {
            let end = start + 1;
            while (end < size && line[end] === line[start]) end++;
            if (end - start >= 5) score += end - start - 2;
            start = end;
        }
        const text = `0000${line.map(Number).join("")}0000`;
        for (const mark of ["10111010000", "00001011101"]) for (let at = text.indexOf(mark); at >= 0; at = text.indexOf(mark, at + 1)) score += 40;
    }
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
        if (dark[y][x]) total++;
        if (x && y && dark[y][x] === dark[y - 1][x] && dark[y][x] === dark[y][x - 1] && dark[y][x] === dark[y - 1][x - 1]) score += 3;
    }
    return score + Math.floor(Math.abs(total * 20 - size * size * 10) / (size * size)) * 10;
}

/** The code for `text`: rows of booleans, true for a dark square. */
export function qrMatrix(text, { mask = null } = {}) {
    const bytes = new TextEncoder().encode(text);
    let version = 1;
    while (version < BLOCKS.length && dataCodewords(version) < bytes.length + 2) version++;
    if (version === BLOCKS.length) throw new Error("The link is too long for the code.");
    const words = codewords(bytes, version);
    if (mask !== null) return build(words, version, mask);
    return MASKS.map((_, index) => build(words, version, index))
        .reduce((best, next) => (penalty(next) < penalty(best) ? next : best));
}

// The logo's clear area (the wordmark is wide), as shares of the code's width.
const LOGO = { width: .3, height: .13 };

const roundedRect = (x, y, width, height, radius) => `M${x + radius} ${y}h${width - 2 * radius}a${radius} ${radius} 0 0 1 ${radius} ${radius}v${height - 2 * radius}a${radius} ${radius} 0 0 1 ${-radius} ${radius}h${2 * radius - width}a${radius} ${radius} 0 0 1 ${-radius} ${-radius}v${2 * radius - height}a${radius} ${radius} 0 0 1 ${radius} ${-radius}z`;

/** The code as an SVG element. Its white border is part of the picture. */
export function qrPicture(text, { label, logo }) {
    const dark = qrMatrix(text);
    const size = dark.length;
    const quiet = 4;
    const logoWidth = size * LOGO.width;
    const logoHeight = size * LOGO.height;
    const left = (size - logoWidth) / 2;
    const top = (size - logoHeight) / 2;
    const covered = (x, y) => x + 1 > left - .5 && x < left + logoWidth + .5 && y + 1 > top - .5 && y < top + logoHeight + .5;
    const corner = (x, y) => (x < 7 && y < 7) || (x >= size - 7 && y < 7) || (x < 7 && y >= size - 7);
    let dots = "";
    dark.forEach((row, y) => row.forEach((on, x) => {
        if (on && !corner(x, y) && !covered(x, y)) dots += roundedRect(x + .05, y + .05, .9, .9, .32);
    }));
    let corners = "";
    for (const [x, y] of [[0, 0], [size - 7, 0], [0, size - 7]]) {
        corners += roundedRect(x, y, 7, 7, 2) + roundedRect(x + 1, y + 1, 5, 5, 1.2) + roundedRect(x + 2, y + 2, 3, 3, .9);
    }
    const make = (name, attributes) => {
        const node = document.createElementNS("http://www.w3.org/2000/svg", name);
        for (const [key, value] of Object.entries(attributes)) node.setAttribute(key, value);
        return node;
    };
    const svg = make("svg", { viewBox: `${-quiet} ${-quiet} ${size + 2 * quiet} ${size + 2 * quiet}`, role: "img", "aria-label": label });
    svg.append(
        make("rect", { x: -quiet, y: -quiet, width: size + 2 * quiet, height: size + 2 * quiet, fill: "#fff" }),
        make("path", { d: dots + corners, fill: "#000", "fill-rule": "evenodd" }),
        make("image", { href: logo, x: left, y: top, width: logoWidth, height: logoHeight, preserveAspectRatio: "xMidYMid meet" }),
    );
    return svg;
}
